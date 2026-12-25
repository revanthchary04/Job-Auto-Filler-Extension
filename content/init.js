/**
 * OriginFill — Content Script Entry Point
 * Runs after all other content scripts: finds out what the page is, loads settings and the
 * active profile, and connects the page watcher, the session guard, the in-page panel and the
 * messages from the popup.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

(function OriginFillContentInit() {
  'use strict';

  // ─── One Copy per Page ─────────────────────────────────────────

  // Already running here: the popup can start it before Chrome gets round to it
  if (window.__originfillSummary) return;
  // A copy from before the extension was updated runs in a world of its own. It stops when it
  // hears this and finds that its extension is gone
  const STARTED = 'originfill:started';
  document.dispatchEvent(new CustomEvent(STARTED));

  // Held here, so that this copy keeps its own modules if the files are loaded again
  const Detector = OriginFillDetector;
  const Filler = OriginFillFiller;
  const Observer = OriginFillObserver;
  const Guard = OriginFillSessionGuard;
  const Panel = OriginFillPanel;
  const Messages = OriginFillMessages;

  let settings = { ...OriginFillDefaultSettings };
  let activeProfile = null;
  let profileError = '';
  let detection = Detector.detect();
  let running = true;

  function teardown() {
    if (!running) return;
    running = false;
    stopWaiting();
    clearTimeout(autoFillTimer);
    Observer.stop();
    Guard.stop();
    Filler.stopWatchingPerson();
    Filler.cancel();
    Panel.unmount();
    document.removeEventListener(STARTED, stopIfOrphaned);
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch (e) { /* extension gone */ }
    window.__originfillSummary = null;
  }

  /** After an extension update this copy can no longer reach the extension. */
  function isOrphaned() {
    try {
      return !chrome.runtime?.id;
    } catch (e) {
      return true;
    }
  }

  function stopIfOrphaned() {
    if (isOrphaned()) teardown();
    return !running;
  }

  // ─── What the Page Is ──────────────────────────────────────────

  const portalType = () => (detection.type === OriginFillPortals.NONE ? OriginFillPortals.GENERIC : detection.type);
  const isEmbedded = window !== window.top;

  /**
   * Whether the page holds an application form, as opposed to a job posting, a search, a
   * sign-in or the final review. Decides where the button shows, where automatic filling may
   * start and whose answers are saved.
   */
  function isApplicationPage() {
    if (isEmbedded && (window.innerWidth < 240 || window.innerHeight < 120)) return false;
    if (detection.type === OriginFillPortals.WORKDAY) {
      return Detector.isWorkdayApplication() && !/\b(sign\s*in|create\s+account|review)\b/i.test(Detector.getWorkdayStep().pageName || '');
    }
    return Detector.looksLikeApplication();
  }

  /** For the background, which looks into every frame to find the one with the form. */
  function summary() {
    return {
      filling: Filler.isFilling(),
      application: isApplicationPage(),
      fieldCount: Observer.getPageInfo(portalType()).fieldCount,
      width: window.innerWidth,
      height: window.innerHeight
    };
  }

  // ─── Messages ──────────────────────────────────────────────────

  function onMessage(message, sender, sendResponse) {
    const { type, data } = message || {};
    const reply = (promise) => {
      promise.then(sendResponse, err => sendResponse({ started: false, reason: 'error', error: err.message }));
      return true;
    };

    switch (type) {
      case Messages.PING:
        sendResponse({ type: Messages.PONG, timestamp: Date.now(), version: chrome.runtime.getManifest().version });
        return false;

      case Messages.GET_STATE:
        return reply(getState());

      case Messages.DESCRIBE_FIELDS:
        return reply(describeFields());

      case Messages.FILL_ALL:
      case Messages.FILL_SECTION:
        return reply(startFill(data?.section || OriginFillSections.ALL, { fillDelay: data?.fillDelay }));

      case Messages.CANCEL_FILL:
        Filler.cancel();
        sendResponse({ ok: true });
        return false;

      case Messages.SESSION_RESTORE:
        sendResponse({ started: true });
        startRestore();
        return false;

      case Messages.DISMISS_RESTORE:
        return reply(dismissRestore().then(() => ({ ok: true })));

      // Profiles and settings are edited in the settings page and popup; keep up with them
      case Messages.DATA_CHANGED:
        onDataChanged();
        return false;
    }
    return false;
  }

  function send(type, data) {
    try {
      return chrome.runtime.sendMessage({ type, data }).catch(() => null);
    } catch (e) {
      teardown(); // Extension updated or reloaded: this copy is orphaned
      return Promise.resolve(null);
    }
  }

  // ─── Settings & Profile ────────────────────────────────────────

  /**
   * Load settings and the active profile. Profiles are encrypted and the key never enters the
   * page, so the background decrypts and sends the active profile.
   */
  async function loadState() {
    const response = await send(Messages.GET_PROFILE);
    settings = { ...OriginFillDefaultSettings, ...(response?.settings || {}) };
    activeProfile = response?.profile || null;
    profileError = response?.error || '';

    OriginFillLogger.setEnabled(settings.debugLogging);
    if (activeProfile) OriginFillLogger.info(`Active profile loaded: ${activeProfile.label} (${activeProfile.id})`);
    else OriginFillLogger.warn('No profile available', profileError);
  }

  function hasProfileData(profile) {
    const p = profile && profile.personal;
    return !!(p && (p.firstName || p.lastName || p.email));
  }

  async function onDataChanged() {
    const wasAutomatic = settings.autoFillOnDetect;
    await loadState();
    if (!running) return;
    // "Each new page" doesn't mean the one that is open
    if (settings.autoFillOnDetect && !wasAutomatic) Filler.markVisited(activeProfile || {}, portalType());
    guardAnswers();
    updatePanel(Observer.getLastPageInfo(), { redraw: true });
  }

  function guardAnswers() {
    if (settings.recoveryEnabled === false) {
      Guard.stop();
      Panel.hideRecovery();
      return;
    }
    Guard.start({
      portal: detection.type,
      isApplication: isApplicationPage,
      getStep: () => (detection.type === OriginFillPortals.WORKDAY ? Detector.getWorkdayStep().pageName : '')
    });
  }

  async function getState() {
    await ready;
    detection = Detector.detect();
    const pageInfo = Observer.getPageInfo(portalType());
    const recovery = settings.recoveryEnabled === false ? null : await Guard.findAnswers();
    const { report } = Filler.getLastReport();
    const isApplication = isApplicationPage();

    return {
      ...detection,
      portalType: isApplication ? portalType() : detection.type,
      platformName: Detector.platformName(),
      ...pageInfo,
      filling: Filler.isFilling(),
      lastFillReport: report && report.url === window.location.href ? report : null,
      recovery: recovery ? { fieldCount: recovery.count, savedAt: recovery.savedAt, timedOut: recovery.timedOut } : null
    };
  }

  /**
   * A dry run of the fill: what OriginFill sees on this page and what it would put in each
   * field. Reads only.
   */
  async function describeFields() {
    await loadState();
    detection = Detector.detect();
    return {
      portalType: portalType(),
      portalName: Detector.getPortalDisplayName(portalType()),
      fields: Filler.describeFields(activeProfile || {}, portalType())
    };
  }

  // ─── Filling ───────────────────────────────────────────────────

  /**
   * Start filling the page. Resolves as soon as the fill has started (or was refused).
   * @param {string} section
   * @param {{ fillDelay?: number, automatic?: boolean }} [options]
   */
  async function startFill(section, { fillDelay, automatic = false } = {}) {
    if (Filler.isFilling()) return { started: false, reason: 'busy' };
    if (isOrphaned()) {
      Panel.showProblem('OriginFill was updated', 'Reload this page to use the new version here.');
      return { started: false, reason: 'updated' };
    }

    await loadState();
    const usePanel = settings.showFloatingButton !== false;
    if (usePanel) ensurePanel();

    if (!hasProfileData(activeProfile)) {
      const error = profileError || 'Your profile is empty. Add your details in OriginFill Settings first.';
      send(Messages.FILL_ERROR, { error, status: profileError ? 'unreadable' : 'no_profile' });
      if (usePanel) {
        Panel.resetDismissal();
        Panel.show({ needsSetup: true });
        if (profileError) Panel.showProblem('Your saved profiles can\'t be opened', 'Settings shows what happened and what you can do.', { section: 'profiles' });
      }
      return { started: false, reason: profileError ? 'unreadable' : 'no_profile', error };
    }

    detection = Detector.detect();
    if (usePanel) {
      if (!automatic) Panel.resetDismissal();
      Panel.show({});
    }

    Filler.fillAll(activeProfile, portalType(), {
      section,
      automatic,
      fillDelay: fillDelay ?? settings.fillDelay,
      overwriteExisting: settings.overwriteExisting !== false,
      onProgress: (current, total, name) => { if (usePanel) Panel.showProgress(current, total, name); },
      onComplete: (report) => {
        if (usePanel && report) {
          Panel.showReport(report, Filler.getLastReport().elements);
        } else if (usePanel) {
          Panel.finish();
          updatePanel(Observer.getLastPageInfo(), { redraw: true });
        }
        checkRecovery();
      }
    });

    return { started: true, portalType: portalType() };
  }

  /**
   * Save an answer given in the report ("Do you have a disability?" → No) for every future
   * application, then fill the questions on this page that it answers.
   * @returns {Promise<boolean>}
   */
  async function answerQuestion(id, answer, elements) {
    const saved = await send(Messages.SAVE_FAQ_ANSWER, { id, answer });
    if (!saved || !saved.ok) return false;

    await loadState();
    detection = Detector.detect();
    const report = await Filler.refillFields(elements, activeProfile, portalType());
    if (report) Panel.showReport(report, Filler.getLastReport().elements);
    return true;
  }

  /**
   * Put another job or school in a form that has room for one, as picked in the report.
   * @returns {Promise<boolean>}
   */
  async function pickEntry(section, index) {
    await loadState();
    detection = Detector.detect();
    const report = await Filler.fillTurn({ section, index }, activeProfile, portalType());
    if (report) Panel.showReport(report, Filler.getLastReport().elements);
    return !!report;
  }

  // ─── "Auto-fill Each New Page" ─────────────────────────────────

  let autoFillTimer = null;
  let stopWaiting = () => {};

  /**
   * Fill a form that just came up, when the person has asked for that: its empty fields, once,
   * and only an application they can see. A page in a background tab, or a frame that is hidden
   * or further down, waits until it's in view.
   */
  function fillWhenSeen() {
    clearTimeout(autoFillTimer);
    stopWaiting();
    if (!settings.autoFillOnDetect || !hasProfileData(activeProfile)) return;
    autoFillTimer = setTimeout(() => whenSeen(async () => {
      if (!running || Filler.isFilling() || !isApplicationPage() || Detector.asksForPassword()) return;
      if (!Filler.isNewForm(activeProfile, portalType())) return;
      if (await Guard.findAnswers()) return; // Their own answers come first: they're being offered
      startFill(OriginFillSections.ALL, { automatic: true });
    }), 800);
  }

  function whenSeen(action) {
    let observer = null;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', check);
      if (!isEmbedded) {
        action();
        return;
      }
      // Whether the page around a frame shows it, only the browser knows
      const box = OriginFillDom.deepQueryAll(document, 'input:not([type="hidden"]), select, textarea').find(OriginFillDom.isInSight);
      if (!box) return;
      observer = new IntersectionObserver((entries) => {
        if (!entries.some(entry => entry.isVisible)) return;
        observer.disconnect();
        action();
      }, { trackVisibility: true, delay: 200 });
      observer.observe(box);
    };
    stopWaiting = () => {
      document.removeEventListener('visibilitychange', check);
      if (observer) observer.disconnect();
    };
    document.addEventListener('visibilitychange', check);
    check();
  }

  // ─── Restoring Answers ─────────────────────────────────────────

  async function checkRecovery() {
    if (!running || settings.recoveryEnabled === false || Filler.isFilling()) return;
    const recovery = isApplicationPage() ? await Guard.findAnswers() : null;
    if (!running) return;
    if (recovery) Panel.showRecovery(recovery);
    else Panel.hideRecovery();
  }

  async function dismissRestore() {
    Panel.hideRecovery();
    await Guard.keep({});
    fillWhenSeen();
  }

  async function startRestore() {
    if (Filler.isFilling()) return;
    detection = Detector.detect();
    const found = await Guard.findAnswers();
    if (!found) {
      send(Messages.SESSION_RESTORED, { status: 'nothing_to_restore', url: window.location.href, results: [] });
      return;
    }

    const restored = await Filler.restoreAnswers(found.savedFields, portalType());
    if (!restored) return;
    const { report, elements, rest } = restored;
    await Guard.keep(rest);
    Guard.save();

    send(Messages.SESSION_RESTORED, report);
    if (report.successCount + report.attentionCount > 0) send(Messages.STATS_UPDATED, { totalRecoveries: 1 });
    Panel.hideRecovery();
    if (settings.showFloatingButton !== false && running) {
      ensurePanel();
      Panel.show({});
      Panel.showReport(report, elements);
    }
    fillWhenSeen();
  }

  // ─── In-Page Panel ─────────────────────────────────────────────

  function ensurePanel() {
    Panel.mount({
      onFill: () => startFill(OriginFillSections.ALL),
      onCancel: () => Filler.cancel(),
      onRestore: startRestore,
      onDismissRecovery: dismissRestore,
      onOpenSettings: (section) => send(Messages.OPEN_SETTINGS, { section: section || 'personal' }),
      onAnswer: answerQuestion,
      onPickEntry: pickEntry
    });
  }

  /**
   * Show the floating button on application pages only.
   * @param {Object} pageInfo
   * @param {{ redraw?: boolean }} [options] - Also when it's already there (new page, new settings)
   */
  function updatePanel(pageInfo, { redraw = false } = {}) {
    if (Filler.isFilling()) return;
    if (settings.showFloatingButton === false || pageInfo.fieldCount === 0 || !isApplicationPage()) {
      Panel.hide();
      return;
    }
    if (Panel.isVisible() && !redraw) return;

    ensurePanel();
    const name = pageInfo.pageName || '';
    Panel.show({
      label: detection.type === OriginFillPortals.WORKDAY && name.length <= 24 ? name : '',
      // Workday's "Autofill with Resume" step is just the upload
      text: /\bresume\b|\brésumé\b|\bcv\b/i.test(name) ? 'Upload my résumé' : '',
      needsSetup: !hasProfileData(activeProfile)
    });
  }

  // ─── Watching the Page ─────────────────────────────────────────

  let isLate = !!window.__originfillLate;
  let sentShown = false;

  function onLook(pageInfo, { isNewPage, fieldsChanged }) {
    if (stopIfOrphaned()) return;

    if (isNewPage) {
      detection = Detector.detect();
      if (detection.type !== OriginFillPortals.NONE) send(Messages.PORTAL_DETECTED, detection);
      Panel.resetDismissal();
      Panel.clearCard();
    } else if (fieldsChanged && Panel.hasReport() && !Filler.isFilling() && Filler.isNewForm(activeProfile || {}, portalType())) {
      Panel.clearCard(); // The next step, at the same address
    }

    const wasSent = Detector.applicationWasSent(pageInfo.fieldCount);
    if (wasSent && !sentShown) {
      Guard.applicationSent();
      OriginFillTurns.forget();
      send(Messages.KEEP_TURNS, { url: window.location.href, turns: null });
    }
    sentShown = wasSent;

    if (isLate) {
      Filler.markVisited(activeProfile || {}, portalType());
      isLate = false;
    }
    if (isNewPage || fieldsChanged || !Panel.isVisible()) updatePanel(pageInfo, { redraw: isNewPage });
    if (fieldsChanged && !wasSent) {
      checkRecovery();
      fillWhenSeen();
    }
  }

  // ─── Start ─────────────────────────────────────────────────────

  window.__originfillSummary = summary;
  document.addEventListener(STARTED, stopIfOrphaned);
  chrome.runtime.onMessage.addListener(onMessage);
  Filler.watchPerson();

  const ready = Promise.all([loadState(), send(Messages.FIND_TURNS, { url: window.location.href })]).then(([, found]) => {
    if (!running) return;
    OriginFillTurns.resume(found && found.turns);
    guardAnswers();
    Observer.start({ portalType: portalType(), onLook });
    OriginFillLogger.success(`Watching ${Detector.getPortalDisplayName(detection.type)} (${detection.confidence} confidence)`);
  });
})();
