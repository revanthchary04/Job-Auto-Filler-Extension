/**
 * OriginFill — Session Guard
 * Hands what is typed into an application to the background as it's typed (never passwords,
 * files, payment or ID numbers), so it can be restored if the site signs the person out, and
 * notices those sign-outs.
 *
 * A sign-out is reported only on real evidence: a "session expired" message, or a sign-in form
 * taking the place of an application with answers in it. Workday's normal "Create Account/Sign
 * In" step is not one.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillSessionGuard = (() => {
  'use strict';

  let _active = false;

  /** @type {{ portal: string, isApplication: () => boolean, getStep: () => string }} */
  let _page = { portal: '', isApplication: () => false, getStep: () => '' };

  /** @type {string} Changes each time the form may have come back blank */
  let _visit = newVisit();

  /** @type {{ url: string, step: string }|null} The application page last saved */
  let _lastSaved = null;

  /** @type {boolean} Enough has been typed since the last sign-out to be worth a message */
  let _hasAnswers = false;

  /** @type {boolean} Signed out, and not yet back */
  let _signedOut = false;

  let _saveTimer = null;
  let _lookTimer = null;
  let _urlTimer = null;
  let _observer = null;

  /** Pages with fewer answers aren't treated as work in progress */
  const MIN_ANSWERS = 3;

  // ─── Signs of a Sign-Out ───────────────────────────────────────

  const SIGN_IN_URL = /\/(log-?in|sign-?in|log-?out|sign-?out|sso|session[-_]?(expired|timeout))\b/i;

  const EXPIRED = [
    /\bsession\s+(has\s+|is\s+|was\s+)?(expired|timed\s*-?\s*out|ended|no\s+longer\s+(valid|active))\b/i,
    /\byou\s+(have\s+|'ve\s+|were\s+|are\s+)?(been\s+)?(automatically\s+)?(signed|logged)\s+(out|off)\b/i,
    /\b(sign|log)\s*in\s+again\b/i
  ];
  // "Your session will expire in 2 minutes. Stay signed in?"
  const WARNING = /\b(will|would|about\s+to|going\s+to|soon|before)\b[^.]{0,60}\b(expires?|end|time\s*-?\s*out|timed\s*-?\s*out|(logged|signed)\s+(out|off))\b|\bexpir(es|ing)\s+(in|soon)\b|\b(stay|remain|keep\s+me|continue)\s+(signed|logged)\s+in\b/i;

  const MESSAGES = '[role="dialog"], [role="alertdialog"], [role="alert"], [aria-live="assertive"], dialog[open], ' +
    '[data-automation-id="wd-popup-content"], [data-automation-id="errorMessage"], .modal, .modal-dialog';

  function saysExpired() {
    return Array.from(document.querySelectorAll(MESSAGES))
      .filter(el => !el.closest('[data-originfill-ui]') && OriginFillDetector.isVisible(el))
      .map(el => (el.textContent || '').slice(0, 1000))
      .some(text => EXPIRED.some(p => p.test(text)) && !WARNING.test(text));
  }

  // ─── Start & Stop ──────────────────────────────────────────────

  /**
   * @param {Object} page
   * @param {string} page.portal - Portal type, for the message
   * @param {() => boolean} page.isApplication - Whether the page holds an application form
   * @param {() => string} page.getStep - Name of the step, on sites with several at one address
   */
  function start(page) {
    if (_active) return;
    _active = true;
    _page = page;

    let lastUrl = window.location.href;
    _urlTimer = setInterval(() => {
      if (window.location.href === lastUrl) return;
      const cameFrom = lastUrl;
      lastUrl = window.location.href;
      if (SIGN_IN_URL.test(lastUrl) && !SIGN_IN_URL.test(cameFrom)) onSignedOut('url_redirect');
    }, 3000);

    _observer = new MutationObserver(() => {
      if (!_lookTimer) _lookTimer = setTimeout(() => { _lookTimer = null; look(); }, 1000);
    });
    _observer.observe(document, { childList: true, subtree: true });

    document.addEventListener('input', onEdit, true);
    document.addEventListener('change', onEdit, true);
    window.addEventListener('beforeunload', save);
  }

  function stop() {
    _active = false;
    [_saveTimer, _lookTimer].forEach(clearTimeout);
    clearInterval(_urlTimer);
    _saveTimer = _lookTimer = _urlTimer = null;
    if (_observer) _observer.disconnect();
    _observer = null;
    document.removeEventListener('input', onEdit, true);
    document.removeEventListener('change', onEdit, true);
    window.removeEventListener('beforeunload', save);
  }

  function newVisit() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // ─── Saving ────────────────────────────────────────────────────

  function onEdit(event) {
    const [box] = event.composedPath();
    if (!box || !box.closest || box.closest('[data-originfill-ui]')) return;
    if (!_saveTimer) _saveTimer = setTimeout(() => { _saveTimer = null; save(); }, 1200);
  }

  function here() {
    return { url: window.location.href, step: _page.getStep() };
  }

  /**
   * Hand over what is on the page, if it's an application. A page that asks for a password is
   * for signing in: its boxes are nobody's business, and must not replace the application's.
   */
  function save() {
    try {
      if (!_page.isApplication() || SIGN_IN_URL.test(window.location.pathname) || OriginFillDetector.asksForPassword()) return;
      const { fields, blank } = OriginFillFiller.captureAnswers();
      if (Object.keys(fields).length === 0 && !_lastSaved) return;
      _lastSaved = here();
      _hasAnswers = Object.keys(fields).length >= MIN_ANSWERS;
      send(OriginFillMessages.SAVE_ANSWERS, { ..._lastSaved, portal: _page.portal, visit: _visit, fields, blank });
    } catch (err) {
      OriginFillLogger.debug('Answers not saved:', err.message);
    }
  }

  // ─── Sign-Outs ─────────────────────────────────────────────────

  function look() {
    const expired = saysExpired();
    const signIn = OriginFillDetector.asksForPassword();
    if (_signedOut) {
      if (!expired && !signIn) _signedOut = false; // Back in: the next one counts again
      return;
    }
    if (expired) onSignedOut('message');
    else if (signIn && !_page.isApplication()) onSignedOut('sign_in_form');
  }

  function onSignedOut(method) {
    if (_signedOut || !_hasAnswers || !_lastSaved) return;
    _signedOut = true;
    _hasAnswers = false;
    OriginFillLogger.warn(`Session ended (${method})`);

    // The form may still be there behind the message; else what was saved last counts
    save();
    send(OriginFillMessages.SAVE_ANSWERS, { ..._lastSaved, portal: _page.portal, visit: _visit, fields: {}, timedOut: true });
    send(OriginFillMessages.SESSION_TIMEOUT, { ..._lastSaved, portal: _page.portal, method });
    _hasAnswers = false;
    _visit = newVisit();
  }

  // ─── Restoring ─────────────────────────────────────────────────

  /**
   * Saved answers of this application that are missing from the page.
   * @returns {Promise<{ savedFields: Object, count: number, savedAt: string, timedOut: boolean }|null>}
   */
  async function findAnswers() {
    if (OriginFillDetector.asksForPassword()) return null;
    const reply = await send(OriginFillMessages.FIND_ANSWERS, here());
    const copy = reply && reply.copy;
    if (!copy) return null;
    const { count, missing } = OriginFillFiller.countRestorable(copy.savedFields);
    return missing > 0 ? { savedFields: copy.savedFields, count, savedAt: copy.savedAt, timedOut: !!copy.timedOut } : null;
  }

  /** Keep only these of the saved answers; none forgets them. */
  function keep(fields = {}) {
    return send(OriginFillMessages.KEEP_ANSWERS, { ...here(), fields });
  }

  /** The page says the application was sent: nothing left to restore. */
  function applicationSent() {
    clearTimeout(_saveTimer);
    _saveTimer = null;
    send(OriginFillMessages.APPLICATION_SENT, { url: (_lastSaved || here()).url });
    _lastSaved = null;
    _hasAnswers = false;
  }

  // ─── Utility ───────────────────────────────────────────────────

  function send(type, data) {
    try {
      return chrome.runtime.sendMessage({ type, data }).catch(() => null);
    } catch (err) {
      return Promise.resolve(null); // The extension was reloaded
    }
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    start,
    stop,
    save,
    findAnswers,
    keep,
    applicationSent
  });
})();
