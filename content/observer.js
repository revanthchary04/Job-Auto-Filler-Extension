/**
 * OriginFill — Page Watcher
 * Notices when an application moves to its next step or draws its form without loading a new
 * page, e.g. Workday going from "My Information" to "My Experience".
 *
 * Content scripts run in an isolated world, so wrapping history.pushState here would never see
 * the page's own calls. Instead every (debounced) DOM change re-checks the URL and current step.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillObserver = (() => {
  'use strict';

  /** @type {MutationObserver|null} */
  let _observer = null;

  /** @type {number|null} */
  let _timer = null;

  /** @type {number} When the page was first seen changing since the last look */
  let _changedSince = 0;

  /** @type {string} Address and step of the current page */
  let _pageKey = '';

  /** @type {Object|null} */
  let _pageInfo = null;

  let _portalType = OriginFillPortals.GENERIC;
  let _onLook = () => {};

  // ─── Watching ──────────────────────────────────────────────────

  /**
   * @param {Object} options
   * @param {string} options.portalType - Detected portal type
   * @param {(pageInfo: Object, change: { isNewPage: boolean, fieldsChanged: boolean }) => void} options.onLook -
   *   Called now, and whenever the page has changed
   */
  function start({ portalType, onLook }) {
    if (_observer) return;
    _portalType = portalType;
    _onLook = onLook;

    _observer = new MutationObserver(queueLook);
    // The document, not its body: some sites replace the whole body after loading
    _observer.observe(document, { childList: true, subtree: true });
    window.addEventListener('popstate', look);
    window.addEventListener('hashchange', look);
    window.addEventListener('resize', queueLook); // An embedded frame can start out with no height
    look();
  }

  function stop() {
    if (_observer) _observer.disconnect();
    _observer = null;
    clearTimeout(_timer);
    _timer = null;
    window.removeEventListener('popstate', look);
    window.removeEventListener('hashchange', look);
    window.removeEventListener('resize', queueLook);
  }

  /** Look when the page has settled, or after a while if it never does (a ticking clock). */
  function queueLook() {
    const now = Date.now();
    if (!_timer) _changedSince = now;
    clearTimeout(_timer);
    const left = _changedSince + OriginFillTiming.OBSERVER_MAX_WAIT - now;
    _timer = setTimeout(look, Math.max(0, Math.min(OriginFillTiming.OBSERVER_DEBOUNCE, left)));
  }

  function look() {
    clearTimeout(_timer);
    _timer = null;
    const pageInfo = getPageInfo(_portalType);
    const pageKey = keyOf(pageInfo);
    const isNewPage = pageKey !== _pageKey;
    const fieldsChanged = isNewPage || pageInfo.fieldCount !== _pageInfo.fieldCount;
    _pageKey = pageKey;
    _pageInfo = pageInfo;

    if (isNewPage) {
      OriginFillLogger.info(`Page: "${pageInfo.pageName}"`);
      sendMessage(OriginFillMessages.PAGE_CHANGED, pageInfo);
    }
    _onLook(pageInfo, { isNewPage, fieldsChanged });
  }

  // ─── The Page ──────────────────────────────────────────────────

  /**
   * What makes a page a new one: its address, and its step where the site names steps reliably.
   * Not its heading, which can change while the person fills the form.
   */
  function keyOf({ pageName }) {
    const { origin, pathname, hash, search } = window.location;
    const route = /^#!?\//.test(hash) ? hash : '';
    const step = _portalType === OriginFillPortals.WORKDAY ? pageName : new URLSearchParams(search).get('step') || new URLSearchParams(search).get('page') || '';
    return `${origin}${pathname}${route}|${step}`;
  }

  /**
   * Describe the current page.
   * @param {string} portalType
   * @returns {{ pageName: string, pageNumber: number, totalPages: number, fieldCount: number, url: string }}
   */
  function getPageInfo(portalType) {
    const step = portalType === OriginFillPortals.WORKDAY
      ? OriginFillDetector.getWorkdayStep()
      : { pageName: headingOf(), pageNumber: 1, totalPages: 1 };

    return {
      ...step,
      fieldCount: countFormFields(),
      url: window.location.href
    };
  }

  /** The page's main heading, else the last part of its address. */
  function headingOf() {
    for (const heading of document.querySelectorAll('h1, h2, h3')) {
      const text = heading.textContent.trim();
      if (text && text.length < 100 && OriginFillDetector.isVisible(heading)) return text;
    }
    const lastSegment = window.location.pathname.split('/').filter(Boolean).pop() || '';
    return lastSegment.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) || 'Application Form';
  }

  /** Count visible form fields on the page, and the buttons that add a job, school or skill. */
  function countFormFields() {
    return OriginFillEntries.findAdds().length + OriginFillDom.deepQueryAll(document,
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea, button[aria-haspopup="listbox"], ' +
      '[role="radiogroup"], [role="combobox"], [data-automation-id="file-upload-drop-zone"], ' + OriginFillOracle.ADD_BUTTONS
    ).filter(field => !field.closest('[data-originfill-ui]') && OriginFillDetector.isVisible(field)).length;
  }

  /** The page as last seen, or as it is now when nothing is being watched. */
  function getLastPageInfo() {
    return _pageInfo || getPageInfo(_portalType);
  }

  // ─── Utility ───────────────────────────────────────────────────

  function sendMessage(type, data) {
    try {
      chrome.runtime.sendMessage({ type, data }).catch(() => {});
    } catch (err) {
      OriginFillLogger.debug('Observer message failed:', err.message);
    }
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    start,
    stop,
    getPageInfo,
    getLastPageInfo
  });
})();
