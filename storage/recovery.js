/**
 * OriginFill — Answers to Restore
 * What a person typed into an application, kept for a day in case the site signs them out or
 * the page is lost. Encrypted, one copy per application, only the last few. Lives in the
 * background: pages hand their answers over and get back only those of the same application.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillRecovery = (() => {
  'use strict';

  const KEY = OriginFillStorageKeys.SESSION_RECOVERY;
  const MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const MAX_COPIES = 10;
  const MAX_LENGTH = 300000; // Characters in one copy; no application comes near it

  /**
   * @typedef {{ url: string, step?: string }} Page - `step` tells pages at the same address
   *   apart (Workday's "My Information", "My Experience")
   */

  const isCopyOf = (copy, page) => (copy.step || '') === (page.step || '') && OriginFillAddress.isSameApplication(copy.lastUrl, page.url);
  const newestFirst = (a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt);

  // ─── Storage ───────────────────────────────────────────────────

  async function read() {
    const { [KEY]: stored } = await chrome.storage.local.get(KEY);
    if (!stored) return [];
    let copies = stored;
    if (typeof stored === 'string') copies = await OriginFillEncryption.decryptObject(stored).catch(() => []);
    // Up to 1.5 there was one copy, not encrypted
    if (!Array.isArray(copies)) copies = [copies];
    return copies.filter(c => c && c.savedFields && c.lastUrl && Date.now() - Date.parse(c.savedAt) < MAX_AGE_MS);
  }

  /** Change the copies in one step; anything past its day goes at the same time. */
  function change(update) {
    return OriginFillEncryption.oneAtATime('originfill-recovery', async () => {
      const copies = update(await read()).filter(c => Object.keys(c.savedFields).length > 0);
      if (copies.length === 0) return chrome.storage.local.remove(KEY);
      const latest = copies.sort(newestFirst).slice(0, MAX_COPIES);
      return chrome.storage.local.set({ [KEY]: await OriginFillEncryption.encryptObject(latest) });
    });
  }

  // ─── Use ───────────────────────────────────────────────────────

  /**
   * Add what is on a page to its copy. An answer that isn't on the page any more stays: it was
   * on an earlier step, or the form came back blank after signing in. Only a box emptied by
   * hand, on the visit that filled it, drops out.
   * @param {Page & { portal?: string, fields: Object, blank?: string[], visit: string,
   *   timedOut?: boolean, tabId?: number }} page - `blank` lists the empty boxes on the page;
   *   `visit` changes when the page is loaded or signed in to again
   */
  function save(page) {
    const fields = page.fields || {};
    if (JSON.stringify(fields).length > MAX_LENGTH) return Promise.resolve();
    const typed = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, { ...field, visit: page.visit }]));
    const blank = new Set(page.blank || []);

    return change(copies => {
      const existing = copies.find(c => isCopyOf(c, page));
      const kept = Object.entries(existing ? existing.savedFields : {})
        .filter(([key, field]) => !(blank.has(key) && field.visit === page.visit));
      return [...copies.filter(c => c !== existing), {
        ...existing,
        ...(Object.keys(typed).length || !existing ? { lastUrl: page.url, savedAt: new Date().toISOString() } : {}),
        step: page.step || '',
        lastPortal: page.portal || '',
        tabId: page.tabId,
        timedOut: !!page.timedOut || !!(existing && existing.timedOut),
        savedFields: { ...Object.fromEntries(kept), ...typed }
      }];
    });
  }

  /**
   * The copy for a page, if there is one.
   * @param {Page} page
   * @returns {Promise<Object|null>}
   */
  async function find(page) {
    return (await read()).find(c => isCopyOf(c, page)) || null;
  }

  /**
   * After restoring: keep the answers that couldn't be put back yet (their boxes are on a later
   * step), or nothing.
   * @param {Page} page
   * @param {Object} savedFields
   */
  function keepRest(page, savedFields) {
    return change(copies => copies.map(c => (isCopyOf(c, page) ? { ...c, savedFields: savedFields || {}, timedOut: false } : c)));
  }

  /** Forget a page's copy. */
  const clear = (page) => keepRest(page, {});

  /**
   * Forget an application that was sent, all its steps. The page that says "Thank you" often
   * doesn't name the job, so what was last typed in the same tab goes too, unless the session
   * had ended there.
   * @param {string} url
   * @param {number} [tabId]
   */
  function clearApplication(url, tabId) {
    return change(copies => {
      const sent = copies.filter(c => c.tabId === tabId && !c.timedOut && OriginFillAddress.canContinue(c.lastUrl, url)).sort(newestFirst)[0];
      return copies.filter(c => ![url, sent && sent.lastUrl].some(u => u && OriginFillAddress.isSameApplication(c.lastUrl, u)));
    });
  }

  /** Forget what is older than a day. */
  async function purge() {
    const { [KEY]: stored } = await chrome.storage.local.get(KEY);
    if (stored) await change(copies => copies);
  }

  /** Forget everything (recovery was switched off). */
  const clearAll = () => change(() => []);

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({ save, find, keepRest, clear, clearApplication, purge, clearAll });
})();
