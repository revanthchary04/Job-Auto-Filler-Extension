/**
 * OriginFill — Application Form Sniffer
 * Runs on every page only when the person turns on Settings → "Use on every website". Kept
 * tiny on purpose: it looks for a job application form (a résumé upload, or email with a name
 * or phone box, on a page about jobs) and only then asks the background to load OriginFill
 * into this page. It reads no values and sends nothing anywhere.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

(() => {
  'use strict';

  // Already running here (a known job platform, or an earlier check)
  if (window.__originfillSniffer || window.__originfillBootToken) return;
  window.__originfillSniffer = true;

  const JOB_PAGE = /\b(apply|application|career|careers|job|jobs|recruit\w*|candidate|hiring|vacanc\w*|position|opening)\b/i;
  const MAX_CHECKS = 20;
  let checks = 0;
  let timer = null;

  function looksLikeApplication() {
    const controls = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea'));
    if (controls.length < 3) return false;
    const words = controls.slice(0, 80).map(el =>
      `${el.name || ''} ${el.id || ''} ${el.getAttribute('autocomplete') || ''} ${el.placeholder || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase()
    ).join(' | ');

    let signals = 0;
    if (controls.some(el => el.type === 'file') || /\b(resume|cv)\b/.test(words)) signals += 2;
    if (controls.some(el => el.type === 'email') || /e-?mail/.test(words)) signals++;
    if (/\b(first|last|full|given|family|legal)[\s_-]*name\b|\bname\b/.test(words)) signals++;
    if (controls.some(el => el.type === 'tel') || /\b(phone|mobile)\b/.test(words)) signals++;
    if (JOB_PAGE.test(`${location.href} ${document.title}`)) signals++;
    return signals >= 3;
  }

  function check() {
    if (checks++ >= MAX_CHECKS) {
      observer.disconnect();
      return;
    }
    if (!looksLikeApplication()) return;
    observer.disconnect();
    try {
      chrome.runtime.sendMessage({ type: 'INJECT_RUNTIME', data: { fromSniffer: true } }).catch(() => {});
    } catch (e) { /* extension reloaded */ }
  }

  // Single-page apps draw their form after load
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(check, 800);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  check();
})();
