/**
 * OriginFill — Background Service Worker
 * Holds everything stored (profiles, résumés, answers to restore) and hands pages only what they
 * need; finds the frame with the application and starts OriginFill there; badges, notifications,
 * stats and lifecycle.
 * Runs as a Manifest V3 service worker: it can be stopped at any time, so nothing important
 * lives in memory — per-tab state goes to chrome.storage.session.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

importScripts(
  '../utils/constants.js', '../utils/logger.js', '../utils/address.js',
  '../storage/encryption.js', '../storage/store.js', '../storage/recovery.js'
);

/** Content scripts in load order — the same list the manifest injects. */
const CONTENT_SCRIPTS = chrome.runtime.getManifest().content_scripts[0].js;

// Profiles are encrypted; content scripts can't read the storage that holds them and their key,
// and ask for the active profile with GET_PROFILE
if (chrome.storage.local.setAccessLevel) {
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});
}

// ─── Extension Lifecycle ─────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  console.log(`[OriginFill] Extension ${details.reason}: v${chrome.runtime.getManifest().version}`);

  if (details.reason === 'install') {
    await chrome.storage.local.set({ [OriginFillStorageKeys.FIRST_RUN]: true });
    // Onboarding: the profile is the only setup step
    openSettings('personal');
  }

  // Tabs opened before this install/update have no (or an orphaned) content script
  reinjectIntoOpenTabs();
  syncEverywhereScript();
  OriginFillRecovery.purge();
});

chrome.runtime.onStartup.addListener(() => {
  syncEverywhereScript();
  OriginFillRecovery.purge();
});

// ─── Message Router ──────────────────────────────────────────────

/** What each message does. Whatever it returns is the reply. */
const HANDLERS = {
  // ─── From pages ───
  [OriginFillMessages.PORTAL_DETECTED]: (data, sender) => updateBadge(sender.tab?.id, data?.type),

  // "Use on every website": the sniffer found an application form in this frame
  [OriginFillMessages.INJECT_RUNTIME]: async (data, sender) => {
    const settings = await OriginFillStore.getSettings();
    return settings.runEverywhere && sender.tab ? ensureRuntime(sender.tab.id, [sender.frameId || 0], { late: false }) : { ok: false };
  },

  [OriginFillMessages.GET_PROFILE]: getActiveProfileForTab,
  [OriginFillMessages.SAVE_FAQ_ANSWER]: saveFaqAnswer,
  [OriginFillMessages.GET_RESUME]: async (data) => {
    const resume = await getResume(data?.profileId, data?.resumeId);
    return resume ? { resume } : { resume: null, error: 'No résumé saved — add one in Settings → Resume' };
  },

  [OriginFillMessages.FILL_COMPLETE]: (data, sender) => saveLastReport(sender.tab?.id, data),
  [OriginFillMessages.FILL_ERROR]: (data, sender) => saveLastReport(sender.tab?.id, data),
  [OriginFillMessages.STATS_UPDATED]: async (data) => { await OriginFillStore.updateStats(data || {}); },
  [OriginFillMessages.OPEN_SETTINGS]: (data) => openSettings(data?.section || ''),

  [OriginFillMessages.SAVE_ANSWERS]: async (data, sender) => {
    const settings = await OriginFillStore.getSettings();
    if (settings.recoveryEnabled === false || sender.tab?.incognito) return;
    await OriginFillRecovery.save({
      ...pageOf(data, sender),
      portal: String(data.portal || ''), visit: String(data.visit || ''),
      fields: data.fields || {}, blank: data.blank || [], timedOut: !!data.timedOut, tabId: sender.tab?.id
    });
  },
  [OriginFillMessages.FIND_ANSWERS]: async (data, sender) => ({ copy: await OriginFillRecovery.find(pageOf(data, sender)) }),
  [OriginFillMessages.KEEP_ANSWERS]: (data, sender) => OriginFillRecovery.keepRest(pageOf(data, sender), data.fields),
  [OriginFillMessages.KEEP_TURNS]: (data, sender) => saveTurns(sender.tab?.id, pageOf(data, sender).url, data.turns),
  [OriginFillMessages.FIND_TURNS]: async (data, sender) => ({ turns: (await loadTurns(sender.tab?.id))[pageOf(data, sender).url] || null }),
  [OriginFillMessages.APPLICATION_SENT]: (data, sender) => OriginFillRecovery.clearApplication(pageOf(data, sender).url, sender.tab?.id),
  [OriginFillMessages.SESSION_TIMEOUT]: (data, sender) => handleSessionTimeout({ ...data, url: pageOf(data, sender).url }),

  // ─── From the popup ───
  [OriginFillMessages.FIND_FORM]: async (data, sender) => {
    if (!isOwnPage(sender)) return { ok: false };
    const { ok, frames, error, reason } = await ensureRuntime(data.tabId);
    return ok ? { ok, frameId: pickFrame(frames).frameId } : { ok, error, reason };
  },
  [OriginFillMessages.GET_LAST_REPORT]: (data, sender) => (isOwnPage(sender) ? loadLastReport(data?.tabId) : null),

  [OriginFillMessages.PING]: () => ({ type: OriginFillMessages.PONG, timestamp: Date.now() })
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { type, data } = message || {};
  const handler = HANDLERS[type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(data, sender))
    .then(result => sendResponse(result ?? null), error => sendResponse({ ok: false, error: error.message, reason: error.code }));
  return true;
});

/** Popup or settings page, as opposed to a content script. */
function isOwnPage(sender) {
  return String(sender.url || '').startsWith(chrome.runtime.getURL(''));
}

/** The page a content script speaks for. Its address has to be on the site it runs on. */
function pageOf(data, sender) {
  const url = new URL(String(data?.url || ''));
  if (url.origin !== sender.origin) throw new Error('Not the address of this page');
  return { url: url.href, step: String(data.step || '').slice(0, 80) };
}

// ─── Starting OriginFill in a Page ───────────────────────────────

/**
 * What OriginFill says about each frame of a tab it may access, the page itself first. Job
 * sites and company pages often embed the application form in a frame.
 * @param {number} tabId
 * @param {number[]} [frameIds] - Only these
 * @returns {Promise<Array<{ frameId: number, running: boolean, controls?: number }>>}
 */
async function lookIntoFrames(tabId, frameIds) {
  const results = await chrome.scripting.executeScript({
    target: frameIds ? { tabId, frameIds } : { tabId, allFrames: true },
    injectImmediately: true, // Don't wait for a slow advertisement to load
    func: () => (window.__originfillSummary
      ? { running: true, ...window.__originfillSummary() }
      : { running: false, controls: document.querySelectorAll('input, select, textarea').length })
  });
  return results.filter(r => r.result).map(r => ({ frameId: r.frameId, ...r.result })).sort((a, b) => a.frameId - b.frameId);
}

/** Tabs being worked on: two callers at once must not start OriginFill twice. */
const starting = new Map();

/**
 * Make sure OriginFill is running in a tab, injecting it where needed (pages opened before the
 * extension was installed or updated, sites outside the built-in list, frames).
 *
 * @param {number} tabId
 * @param {number[]} [frameIds] - Only in these frames; by default in every frame with a form
 * @param {{ late?: boolean }} [options] - late: the page was open before, so its form isn't new
 *   to the person and "Auto-fill each new page" leaves it alone
 * @returns {Promise<{ ok: boolean, frames?: Object[], error?: string, reason?: string }>}
 */
function ensureRuntime(tabId, frameIds, { late = true } = {}) {
  const run = (starting.get(tabId) || Promise.resolve()).then(() => startRuntime(tabId, frameIds, late));
  starting.set(tabId, run);
  run.finally(() => { if (starting.get(tabId) === run) starting.delete(tabId); });
  return run;
}

async function startRuntime(tabId, frameIds, late) {
  try {
    let frames = await lookIntoFrames(tabId, frameIds);
    const missing = frames.filter(f => !f.running && (frameIds || f.frameId === 0 || f.controls > 0)).map(f => f.frameId);
    if (missing.length > 0) {
      const target = { tabId, frameIds: missing };
      await chrome.scripting.executeScript({ target, injectImmediately: true, args: [late], func: (isLate) => { window.__originfillLate = isLate; } });
      await chrome.scripting.executeScript({ target, files: CONTENT_SCRIPTS, injectImmediately: true });
      frames = await lookIntoFrames(tabId, frameIds);
    }
    if (frames.some(f => f.running)) return { ok: true, frames };
    return { ok: false, error: 'OriginFill didn\'t start on this page. Reload it and try again.', reason: 'no_response' };
  } catch (err) {
    console.warn('[OriginFill][SW] Can\'t reach the page:', err.message);
    return { ok: false, error: 'OriginFill can\'t access this page. Reload it and try again.', reason: 'no_access' };
  }
}

/** The frame a person means by "this page": the one with the application in it. */
function pickFrame(frames) {
  const score = (f) => {
    if (!f.running) return -1;
    const inSight = f.width >= 200 && f.height >= 80;
    return (f.filling ? 1e6 : 0) + (inSight ? (f.application ? 1e4 : 0) + Math.min(f.fieldCount, 500) : 0) + (f.frameId === 0 ? 0.5 : 0);
  };
  return [...frames].sort((a, b) => score(b) - score(a))[0];
}

/** Start again in job portal tabs that were open before this install or update. */
async function reinjectIntoOpenTabs() {
  try {
    const patterns = chrome.runtime.getManifest().content_scripts.flatMap(entry => entry.matches);
    const tabs = await chrome.tabs.query({ url: patterns });
    tabs.filter(tab => tab.id && !tab.discarded).forEach(tab => ensureRuntime(tab.id));
  } catch (err) {
    console.debug('[OriginFill][SW] Re-inject skipped:', err.message);
  }
}

// ─── "Use on every website" ──────────────────────────────────────

const EVERYWHERE_SCRIPT_ID = 'originfill-everywhere';
const EVERYWHERE_ORIGINS = ['*://*/*'];

/**
 * Run the small application-form detector (content/sniffer.js) on every site, when the person
 * turned on "Use on every website" and Chrome granted the permission. Known job platforms are
 * left out: they get OriginFill directly.
 */
async function syncEverywhereScript() {
  try {
    const settings = await OriginFillStore.getSettings();
    const granted = await chrome.permissions.contains({ origins: EVERYWHERE_ORIGINS });
    const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [EVERYWHERE_SCRIPT_ID] });
    const wanted = !!settings.runEverywhere && granted;

    if (wanted && registered.length === 0) {
      await chrome.scripting.registerContentScripts([{
        id: EVERYWHERE_SCRIPT_ID,
        matches: EVERYWHERE_ORIGINS,
        excludeMatches: chrome.runtime.getManifest().content_scripts.flatMap(entry => entry.matches),
        js: ['content/sniffer.js'],
        runAt: 'document_idle',
        allFrames: true,
        persistAcrossSessions: true
      }]);
    } else if (!wanted && registered.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [EVERYWHERE_SCRIPT_ID] });
    }
  } catch (err) {
    console.warn('[OriginFill][SW] Every-website setting not applied:', err.message);
  }
}

chrome.permissions.onAdded.addListener(syncEverywhereScript);
chrome.permissions.onRemoved.addListener(syncEverywhereScript);

// ─── Changes to What's Stored ────────────────────────────────────

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  const settings = changes[OriginFillStorageKeys.SETTINGS];
  if (settings) {
    syncEverywhereScript();
    if (settings.newValue && settings.newValue.recoveryEnabled === false) OriginFillRecovery.clearAll();
  }
  if (settings || changes[OriginFillStorageKeys.PROFILES]) tellPages();
});

/** Pages can't watch the storage themselves. */
async function tellPages() {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  tabs.forEach(tab => chrome.tabs.sendMessage(tab.id, { type: OriginFillMessages.DATA_CHANGED }).catch(() => {}));
}

// ─── Profile & Résumés ───────────────────────────────────────────

/**
 * The active profile and settings, for a content script about to fill a page.
 * @returns {Promise<{ profile: Object|null, settings: Object, error?: string }>}
 */
async function getActiveProfileForTab() {
  const settings = await OriginFillStore.getSettings();
  try {
    return { profile: await OriginFillStore.getActiveProfile(), settings };
  } catch (error) {
    return { profile: null, settings, error: error.message, reason: error.code };
  }
}

/**
 * Save a common-question answer given in a page's report ("Do you have a disability?" → No)
 * to the active profile, so every later application gets it too.
 * @param {{ id: string, answer: string }} data
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
async function saveFaqAnswer(data) {
  const id = String(data?.id || '');
  const answer = String(data?.answer || '').trim().slice(0, 2000);
  if (!/^[A-Za-z0-9]{1,40}$/.test(id) || !answer) return { ok: false, error: 'Invalid answer' };

  const profile = await OriginFillStore.getActiveProfile();
  if (!profile) return { ok: false, error: 'No profile' };
  await OriginFillStore.updateAnswers(profile.id, { faq: { [id]: answer } });
  return { ok: true };
}

/**
 * Get the résumé to upload for a profile: the chosen default, else the first uploaded.
 * Résumés live in the extension's IndexedDB, which job sites can't reach.
 *
 * @param {string} profileId
 * @param {string} [resumeId]
 * @returns {Promise<{ fileName: string, fileData: string, mimeType: string }|null>}
 */
async function getResume(profileId, resumeId) {
  if (!profileId) return null;
  const resumes = await OriginFillStore.getResumes(profileId);
  if (resumes.length === 0) return null;

  const sorted = resumes.sort((a, b) => String(a.uploadedAt || '').localeCompare(String(b.uploadedAt || '')));
  const chosen = sorted.find(r => r.id === resumeId) || sorted[0];
  return { fileName: chosen.fileName, fileData: chosen.fileData, mimeType: chosen.mimeType || '' };
}

// ─── Per-Tab Last Report ─────────────────────────────────────────

async function saveLastReport(tabId, report) {
  if (!tabId || !report) return;
  await chrome.storage.session.set({ [`lastReport_${tabId}`]: report }).catch(() => {}); // Full or unavailable
}

async function loadLastReport(tabId) {
  if (!tabId) return null;
  const key = `lastReport_${tabId}`;
  const result = await chrome.storage.session.get(key);
  return result[key] || null;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove([`lastReport_${tabId}`, `turns_${tabId}`]).catch(() => {});
});

// ─── Forms With Room for One Job or School ───────────────────────

const MAX_TURNS = 20; // Addresses per tab

/** Which entries went in at each address of a tab, for forms that are saved on a page of their own. */
async function loadTurns(tabId) {
  if (!tabId) return {};
  const key = `turns_${tabId}`;
  const result = await chrome.storage.session.get(key);
  return result[key] || {};
}

/** @param {Object|null} turns - null forgets them all: the application was sent */
async function saveTurns(tabId, url, turns) {
  if (!tabId) return;
  if (!turns) {
    await chrome.storage.session.remove(`turns_${tabId}`);
    return;
  }
  const { [url]: before, ...others } = await loadTurns(tabId);
  const kept = Object.entries(others).slice(1 - MAX_TURNS);
  await chrome.storage.session.set({ [`turns_${tabId}`]: Object.fromEntries([...kept, [url, turns]]) }).catch(() => {});
}

// ─── Badge Management ────────────────────────────────────────────

/**
 * Update the extension badge for a tab. Chrome clears tab badges on navigation.
 *
 * @param {number} tabId
 * @param {string|null} portalType
 */
function updateBadge(tabId, portalType) {
  if (!tabId || !portalType || portalType === OriginFillPortals.NONE) return;

  const badgeConfig = {
    [OriginFillPortals.WORKDAY]:    { text: 'W', color: '#2563EB' },
    [OriginFillPortals.GREENHOUSE]: { text: 'G', color: '#16A34A' },
    [OriginFillPortals.LEVER]:      { text: 'L', color: '#7C3AED' },
    [OriginFillPortals.ICIMS]:      { text: 'I', color: '#D97706' },
    [OriginFillPortals.TALEO]:      { text: 'T', color: '#0891B2' },
    [OriginFillPortals.GENERIC]:    { text: '•', color: '#6B7280' }
  };

  const config = badgeConfig[portalType] || badgeConfig[OriginFillPortals.GENERIC];

  chrome.action.setBadgeText({ text: config.text, tabId }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color: config.color, tabId }).catch(() => {});
}

// ─── Notifications ───────────────────────────────────────────────

/**
 * Show a Chrome notification.
 *
 * @param {{ title: string, message: string, url?: string }} data - `url` opens on a click
 */
async function showNotification(data) {
  const settings = await OriginFillStore.getSettings();
  if (settings.showNotifications === false) return;

  const notificationId = 'originfill_' + Date.now();

  try {
    await chrome.notifications.create(notificationId, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/icons/logo128.png'),
      title: data.title || 'OriginFill',
      message: data.message || '',
      priority: 1
    });
    if (data.url) {
      await chrome.storage.session.set({ [`notify_${notificationId}`]: data.url });
    }
  } catch (error) {
    console.warn('[OriginFill] Notification failed:', error.message);
  }
}

// Registered at top level so it works after the service worker restarts
chrome.notifications.onClicked.addListener(async (notificationId) => {
  const key = `notify_${notificationId}`;
  const result = await chrome.storage.session.get(key);
  if (result[key]) {
    chrome.tabs.create({ url: result[key] });
    chrome.storage.session.remove(key);
  }
  chrome.notifications.clear(notificationId);
});

/**
 * Tell the person their session ended and what they typed is safe.
 * @param {{ url: string, portal?: string, method?: string }} data
 */
function handleSessionTimeout({ url, portal, method }) {
  console.log('[OriginFill] Session timeout:', method);
  return showNotification({
    title: 'Session expired — your answers are saved',
    message: `Your ${getPortalName(portal)} session ended. Sign back in and open the application: OriginFill will offer to restore what you typed.`,
    url
  });
}

// ─── Settings Page ───────────────────────────────────────────────

/**
 * Open the settings page at a section, or go to it in the tab that has it open. That tab is
 * never reloaded: it can hold edits that aren't saved yet.
 * @param {string} [section]
 */
async function openSettings(section) {
  const page = chrome.runtime.getURL('settings/settings.html');
  const url = section ? `${page}#${section}` : page;
  try {
    const [existing] = await chrome.tabs.query({ url: `${page}*` });
    if (existing) {
      const move = section && url !== existing.url && existing.url.split('#')[0] === page;
      await chrome.tabs.update(existing.id, { active: true, ...(move ? { url } : {}) });
      await chrome.windows.update(existing.windowId, { focused: true });
      return;
    }
  } catch (e) { /* fall through to a new tab */ }
  await chrome.tabs.create({ url });
}

// ─── Helper Functions ────────────────────────────────────────────

/**
 * Get display name for a portal type.
 * @param {string} type
 * @returns {string}
 */
function getPortalName(type) {
  const names = {
    [OriginFillPortals.WORKDAY]: 'Workday',
    [OriginFillPortals.GREENHOUSE]: 'Greenhouse',
    [OriginFillPortals.LEVER]: 'Lever',
    [OriginFillPortals.ICIMS]: 'iCIMS',
    [OriginFillPortals.TALEO]: 'Taleo'
  };
  return names[type] || 'job portal';
}

console.log('[OriginFill] Service worker initialized');
