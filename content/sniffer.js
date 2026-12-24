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

  if (window.__originfillSniffer) return;
  window.__originfillSniffer = true;

  const CONTROLS = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea';
  const JOB_PAGE = /\b(apply|application|career|careers|job|jobs|recruit\w*|candidate|hiring|vacanc\w*|position|opening)\b/i;
  const MIN_WAIT = 800;    // ms between looks, growing on pages that never stop changing
  const MAX_WAIT = 10000;
  let wait = MIN_WAIT;
  let timer = null;

  /** What a control is called: its names in the page's code, and the text next to it. */
  function wordsFor(el) {
    const labels = [
      ...(el.labels || []),
      ...(el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => id && document.getElementById(id))
    ].filter(Boolean);
    if (labels.length === 0) {
      // Not linked: the text of the largest box around this control alone
      let box = el;
      for (let up = el.parentElement; up && up !== document.body && up.querySelectorAll(CONTROLS).length === 1; up = up.parentElement) box = up;
      if (box !== el) labels.push(box);
    }
    return [el.name, el.id, el.getAttribute('autocomplete'), el.placeholder, el.getAttribute('aria-label'), ...labels.map(label => label.textContent.slice(0, 200))].join(' ');
  }

  function looksLikeApplication() {
    const controls = Array.from(document.querySelectorAll(CONTROLS));
    if (controls.length < 3) return false;
    const words = controls.slice(0, 80).map(wordsFor).join(' | ').replace(/_/g, ' ').toLowerCase();

    let signals = 0;
    if (controls.some(el => el.type === 'file') || /\b(resume|résumé|cv)\b/.test(words)) signals += 2;
    if (controls.some(el => el.type === 'email') || /e-?mail/.test(words)) signals++;
    if (/\b(first|last|full|given|family|legal)[\s-]*name\b|\bname\b/.test(words)) signals++;
    if (controls.some(el => el.type === 'tel') || /\b(phone|mobile)\b/.test(words)) signals++;
    if (JOB_PAGE.test(`${location.href} ${document.title}`)) signals++;
    return signals >= 3;
  }

  function look() {
    timer = null;
    wait = Math.min(wait * 1.5, MAX_WAIT);
    const isRunning = !!window.__originfillSummary;
    if (!isRunning && !looksLikeApplication()) return;
    observer.disconnect();
    if (isRunning) return;
    try {
      chrome.runtime.sendMessage({ type: 'INJECT_RUNTIME' }).catch(() => {});
    } catch (e) { /* extension reloaded */ }
  }

  // Single-page apps draw their form after load, or when "Apply" is clicked
  const observer = new MutationObserver(() => {
    if (!timer) timer = setTimeout(look, wait);
  });
  observer.observe(document, { childList: true, subtree: true });
  document.addEventListener('click', () => { wait = MIN_WAIT; }, true);
  look();
})();
