/**
 * OriginFill — DOM Interaction Helpers
 * Simulates the input sequences that React-based portals (Workday, Greenhouse, …) listen for.
 *
 * Content scripts run in an isolated world: we cannot call the page's React handlers directly,
 * but every DOM event we dispatch reaches the page's listeners. These helpers dispatch the same
 * events a person's mouse and keyboard would, and provide small native-control fillers that the
 * portal adapters share.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillDom = (() => {
  'use strict';

  const KEY_CODES = Object.freeze({
    Enter: 13, Escape: 27, Tab: 9, Backspace: 8, ' ': 32,
    ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35
  });

  // ─── Timing ────────────────────────────────────────────────────

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Poll until predicate returns a truthy value.
   * @param {Function} predicate
   * @param {{ timeout?: number, interval?: number }} [options]
   * @returns {Promise<any>} The truthy value, or null on timeout
   */
  async function waitFor(predicate, { timeout = 3000, interval = 50 } = {}) {
    const start = Date.now();
    for (;;) {
      try {
        const result = predicate();
        if (result) return result;
      } catch (e) { /* element may be mid-render */ }
      if (Date.now() - start >= timeout) return null;
      await delay(interval);
    }
  }

  // ─── Visibility & Text ─────────────────────────────────────────

  /**
   * Wait until the page has stopped changing for a moment.
   * @param {{ still?: number, timeout?: number }} [options] - Milliseconds without a change, and
   *   how long to wait for them
   * @returns {Promise<void>}
   */
  function quiet({ still = 300, timeout = 2000 } = {}) {
    return new Promise(resolve => {
      let pause = null;
      let limit = null;
      let observer = null;
      const finish = () => {
        clearTimeout(pause);
        clearTimeout(limit);
        observer.disconnect();
        resolve();
      };
      const wait = () => {
        clearTimeout(pause);
        pause = setTimeout(finish, still);
      };
      observer = new MutationObserver(wait);
      observer.observe(document.documentElement, {
        childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-expanded', 'aria-busy']
      });
      limit = setTimeout(finish, timeout);
      wait();
    });
  }

  /**
   * Whether an element is rendered and visible to the user.
   * Opacity is deliberately ignored: portals often hide native checkboxes/radios behind styled
   * replacements, and those inputs still need to be filled.
   * @param {Element} el
   * @returns {boolean}
   */
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (typeof el.checkVisibility === 'function') {
      return el.checkVisibility({ visibilityProperty: true });
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return el.getClientRects().length > 0;
  }

  /**
   * Whether a person could actually see an element: rendered, not see-through, not shrunk to
   * nothing, clipped away or pushed off the page. Pages hide boxes for robots that way.
   * @param {Element} el
   * @returns {boolean}
   */
  function isInSight(el) {
    if (!isVisible(el)) return false;
    let opacity = 1;
    for (let node = el; node && node.nodeType === 1; node = parentOf(node)) {
      const style = window.getComputedStyle(node);
      if (style.opacity !== '') opacity *= Number(style.opacity);
      if (opacity < 0.1) return false;
      if (node !== el && /hidden|clip|scroll|auto/.test(style.overflow || '') && node.getClientRects().length) {
        const frame = node.getBoundingClientRect();
        if (frame.width < 2 || frame.height < 2) return false;
      }
    }
    if (el.getClientRects().length === 0) return true; // Laid out by its children (display: contents)
    const box = el.getBoundingClientRect();
    return box.width >= 2 && box.height >= 2 && box.right + window.scrollX > 0 && box.bottom + window.scrollY > 0;
  }

  /** The parent element, stepping out of a shadow root to its host. */
  function parentOf(node) {
    if (node.parentElement) return node.parentElement;
    const root = node.getRootNode && node.getRootNode();
    return root && root.host ? root.host : null;
  }

  /**
   * querySelectorAll that also looks inside open shadow roots (web components, such as
   * SmartRecruiters' form fields), in document order.
   * @param {Document|Element|ShadowRoot} root
   * @param {string} selector
   * @returns {Element[]}
   */
  function deepQueryAll(root, selector) {
    const found = Array.from(root.querySelectorAll(selector));
    if (!Array.from(root.querySelectorAll('*')).some(el => el.shadowRoot)) return found;
    const out = [];
    const walk = (node) => {
      for (let el = node.firstElementChild; el; el = el.nextElementSibling) {
        if (el.matches(selector)) out.push(el);
        if (el.shadowRoot) walk(el.shadowRoot);
        walk(el);
      }
    };
    walk(root.documentElement || root);
    return out;
  }

  /**
   * Visible text of an element with whitespace collapsed.
   * @param {Element} el
   * @returns {string}
   */
  function getText(el) {
    if (!el) return '';
    return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  /**
   * Strip required markers and trailing punctuation from a label ("First Name*" → "First Name").
   * @param {string} text
   * @returns {string}
   */
  function cleanLabel(text) {
    return (text || '')
      .replace(/[*✱∗]/g, ' ')
      // Markers and messages only: "required" can be part of the question ("Skills required…")
      .replace(/[([]\s*(required|optional)\s*[)\]]|\bthis\s+(field|question)\s+is\s+required\b\.?|^\s*required\s*[:–—-]|\brequired\s*$/gi, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[\s:]+$/, '')
      .trim();
  }

  function scrollIntoView(el) {
    try {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
    } catch (e) { /* detached */ }
  }

  // ─── Focus ─────────────────────────────────────────────────────

  /**
   * Focus an element. When the page itself isn't focused (e.g. the extension popup is open),
   * browsers skip focus events, so we dispatch them ourselves — React listens for focusin.
   * @param {HTMLElement} el
   */
  function focus(el) {
    try {
      el.focus({ preventScroll: true });
    } catch (e) { /* not focusable */ }
    if (document.activeElement !== el || !document.hasFocus()) {
      el.dispatchEvent(new FocusEvent('focus', { bubbles: false, composed: true }));
      el.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    }
  }

  /**
   * Blur an element (portals validate and commit values on blur; React listens for focusout).
   * @param {HTMLElement} el
   */
  function blur(el) {
    const nativeBlur = document.activeElement === el && document.hasFocus();
    try {
      el.blur();
    } catch (e) { /* not focusable */ }
    if (!nativeBlur) {
      el.dispatchEvent(new FocusEvent('blur', { bubbles: false, composed: true }));
      el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    }
  }

  // ─── Mouse ─────────────────────────────────────────────────────

  /**
   * Dispatch the full pointer → mouse → click sequence on an element.
   * Some widgets open on mousedown, others on click; this covers both.
   * @param {HTMLElement} el
   * @param {{ andFocus?: boolean }} [options] - andFocus: also focus it, between press and
   *   release as a browser does (react-select only opens when they come in that order)
   */
  function click(el, { andFocus = false } = {}) {
    withoutSubmitting(el, () => pressAndRelease(el, andFocus));
  }

  /**
   * Run a click that must not send the form. A <button> without a type submits: Yes / No
   * buttons are often written that way.
   */
  function withoutSubmitting(el, action) {
    const button = el.closest ? el.closest('button') : null;
    const sends = button && button.type === 'submit' && button.form ? button.getAttribute('type') : undefined;
    const block = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('submit', block, true);
    if (sends !== undefined) button.type = 'button';
    try {
      action();
    } finally {
      if (sends === null) button.removeAttribute('type');
      else if (sends !== undefined) button.setAttribute('type', sends);
      window.removeEventListener('submit', block, true);
    }
  }

  function pressAndRelease(el, andFocus) {
    const rect = el.getBoundingClientRect();
    const base = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
      button: 0
    };
    const Pointer = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
    const pointer = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true };

    el.dispatchEvent(new Pointer('pointerover', pointer));
    el.dispatchEvent(new MouseEvent('mouseover', base));
    el.dispatchEvent(new Pointer('pointerdown', { ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
    if (andFocus) focus(el);
    el.dispatchEvent(new Pointer('pointerup', pointer));
    el.dispatchEvent(new MouseEvent('mouseup', base));
    el.dispatchEvent(new MouseEvent('click', { ...base, detail: 1 }));
  }

  // ─── Keyboard ──────────────────────────────────────────────────

  function keyEvent(type, key) {
    const keyCode = KEY_CODES[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
    let code = key;
    if (/^[a-z]$/i.test(key)) code = `Key${key.toUpperCase()}`;
    else if (/^\d$/.test(key)) code = `Digit${key}`;
    else if (key === ' ') code = 'Space';

    return new KeyboardEvent(type, {
      key,
      code,
      keyCode,
      which: keyCode,
      charCode: type === 'keypress' ? keyCode : 0,
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window
    });
  }

  /**
   * Press and release a key on an element.
   * @param {HTMLElement} el
   * @param {string} key - KeyboardEvent.key value ("Enter", "ArrowUp", "a", …)
   * @returns {boolean} false if the page called preventDefault on keydown
   */
  function pressKey(el, key) {
    const notCancelled = el.dispatchEvent(keyEvent('keydown', key));
    if (key.length === 1 || key === 'Enter') {
      el.dispatchEvent(keyEvent('keypress', key));
    }
    el.dispatchEvent(keyEvent('keyup', key));
    return notCancelled;
  }

  /**
   * Type text one character at a time. If the page doesn't handle a key itself
   * (keydown not cancelled), we perform the browser's default insertion.
   * @param {HTMLInputElement|HTMLTextAreaElement} el
   * @param {string} text
   * @param {number} [perKeyDelay=10]
   */
  async function typeText(el, text, perKeyDelay = 10) {
    for (const ch of String(text)) {
      const notCancelled = el.dispatchEvent(keyEvent('keydown', ch));
      el.dispatchEvent(keyEvent('keypress', ch));
      if (notCancelled) {
        setNativeValue(el, (el.value || '') + ch);
        el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: ch, inputType: 'insertText' }));
      }
      el.dispatchEvent(keyEvent('keyup', ch));
      if (perKeyDelay) await delay(perKeyDelay);
    }
  }

  /**
   * Put text into a search box at once, with the key events typing gives (some lists search
   * on key down, some on key up, most on input).
   * @param {HTMLInputElement} el
   * @param {string} text - '' clears it, without a Backspace that would drop a picked value
   */
  function searchText(el, text) {
    if (!text && !el.value) return;
    const key = text.slice(-1);
    if (key) el.dispatchEvent(keyEvent('keydown', key));
    setNativeValue(el, text);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: text || null, inputType: text ? 'insertText' : 'deleteContentBackward' }));
    if (key) el.dispatchEvent(keyEvent('keyup', key));
  }

  // ─── Values ────────────────────────────────────────────────────

  /**
   * Set a form control's value through the native prototype setter so frameworks that track
   * values (React's value tracker) notice the change on the next input event.
   * @param {HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement} el
   * @param {string} value
   */
  function setNativeValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
  }

  // ─── Native Control Fillers ────────────────────────────────────

  /**
   * Fill a text input or textarea the way a person would: focus, set, input, change, blur.
   * @param {HTMLInputElement|HTMLTextAreaElement} el
   * @param {string} value
   * @returns {Promise<{ success: boolean, note: string }>}
   */
  async function fillText(el, value) {
    const text = String(value);
    if (el.value === text) return { success: true, note: '' };

    scrollIntoView(el);
    focus(el);
    setNativeValue(el, text);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: text, inputType: 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await delay(30);

    // Masked inputs (phone numbers) sometimes reject a bulk value; type it instead
    if (el.value !== text && !isReformatted(el.value, text)) {
      setNativeValue(el, '');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'deleteContentBackward' }));
      await typeText(el, text);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    blur(el);
    await delay(30);

    const current = el.value || '';
    if (current === text || isReformatted(current, text)) return { success: true, note: '' };
    if (current.trim()) return { success: true, note: `Portal changed the value to "${current}"` };
    return { success: false, note: 'Value did not stick' };
  }

  /**
   * Fill a contenteditable rich-text editor.
   * @param {HTMLElement} el
   * @param {string} value
   * @returns {Promise<{ success: boolean, note: string }>}
   */
  async function fillRichText(el, value) {
    const text = String(value);
    scrollIntoView(el);
    focus(el);

    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);

    // execCommand keeps editors (Draft.js, Quill, ProseMirror) in sync with their own models
    const inserted = document.execCommand && document.execCommand('insertText', false, text);
    if (!inserted) {
      el.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: text, inputType: 'insertText' }));
    }
    blur(el);
    await delay(30);

    const ok = getText(el).length > 0;
    return { success: ok, note: ok ? '' : 'Rich text editor stayed empty' };
  }

  /**
   * Check or uncheck a native or ARIA checkbox.
   * @param {HTMLElement} el
   * @param {boolean} shouldBeChecked
   * @returns {Promise<{ success: boolean, note: string }>}
   */
  async function setCheckbox(el, shouldBeChecked) {
    const isChecked = () => (el.getAttribute('role') === 'checkbox' && !('checked' in el))
      ? el.getAttribute('aria-checked') === 'true'
      : !!el.checked;

    if (isChecked() === shouldBeChecked) return { success: true, note: '' };

    scrollIntoView(el);
    el.click();
    await waitFor(() => isChecked() === shouldBeChecked, { timeout: 1000 });

    if (isChecked() !== shouldBeChecked) {
      // Styled checkboxes sometimes only react to their label
      const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
      if (label) {
        label.click();
        await waitFor(() => isChecked() === shouldBeChecked, { timeout: 1000 });
      }
    }

    const ok = isChecked() === shouldBeChecked;
    return { success: ok, note: ok ? '' : 'Checkbox did not change' };
  }

  /**
   * Pick a radio option whose label best matches the value.
   * @param {HTMLElement[]} radios - Radio inputs (or role="radio" elements) in one group
   * @param {string|string[]} values - The answer, or its wordings best first
   * @param {Function} labelOf - Returns the label text for a radio
   * @param {{ fieldType?: string, place?: Object, many?: string[][] }} [context] - many: several
   *   answers, best first; the first one offered is taken
   * @returns {Promise<{ success: boolean, note: string }>}
   */
  async function chooseRadio(radios, values, labelOf, { many, ...context } = {}) {
    const answers = many && many.length ? many : [(Array.isArray(values) ? values : [values]).map(String)];
    const options = radios.map(el => ({ el, text: labelOf(el) || el.value || '' }));
    const match = answers.map(wordings => OriginFillFuzzyMatch.pickOption(options, wordings, context)).find(Boolean);
    if (!match) return { success: false, note: noOption(answers[0][0], options) };
    if (isChecked(match.el)) return { success: true, note: '' };

    await pressOption(match.el);
    const ok = isChecked(match.el);
    return { success: ok, note: ok ? matchNote(match) : 'Radio selection did not stick' };
  }

  async function pressOption(el) {
    scrollIntoView(el);
    withoutSubmitting(el, () => el.click());
    await waitFor(() => isChecked(el), { timeout: 1000 });
    if (!isChecked(el) && !('checked' in el)) {
      // role="radio" widgets that listen for the pointer, not click()
      click(el);
      await waitFor(() => isChecked(el), { timeout: 1000 });
    }
  }

  const noOption = (wanted, options) => `No option matches "${wanted}" (options: ${options.map(o => o.text).join(', ').slice(0, 200)})`;
  const matchNote = (match) => (match.confidence === 'exact' || match.confidence === 'high' ? '' : `Selected "${match.text}"`);

  /**
   * Tick the box(es) in a group whose labels match the answer, e.g. "No, I do not have a
   * disability…" on a self-identification form.
   * @param {HTMLElement[]} boxes
   * @param {string[]} values - The answer, or its wordings best first
   * @param {Function} labelOf
   * @param {{ fieldType?: string, place?: Object, many?: string[][] }} [context] - many: the
   *   wordings of each of several answers (skills, languages)
   * @returns {Promise<{ success: boolean, note: string }>}
   */
  async function chooseCheckboxes(boxes, values, labelOf, { many, ...context } = {}) {
    const candidates = (Array.isArray(values) ? values : [values]).map(String);
    const options = boxes.map(el => ({ el, text: labelOf(el) || el.value || '' }));
    const pick = (wordings) => OriginFillFuzzyMatch.pickOption(options, wordings, context);

    let answers = many && many.length ? many : [candidates];
    // "Python, SQL" as one saved answer
    if (answers.length === 1 && !pick(answers[0]) && answers[0][0].includes(',')) {
      answers = answers[0][0].split(',').map(a => [a.trim()]).filter(a => a[0]);
    }

    const missing = [];
    const matches = [];
    for (const wordings of answers) {
      const match = pick(wordings);
      if (match && (isChecked(match.el) || (await setCheckbox(match.el, true)).success)) matches.push(match);
      else missing.push(wordings[0]);
    }
    if (matches.length === 0) return { success: false, note: noOption(missing.join(', '), options) };
    return { success: true, note: missing.length ? `Not in the list: ${missing.join(', ')}` : matches.map(matchNote).find(Boolean) || '' };
  }

  function isChecked(el) {
    return ('checked' in el) ? !!el.checked : el.getAttribute('aria-checked') === 'true';
  }

  /**
   * Select the <option> that best matches the value.
   * @param {HTMLSelectElement} select
   * @param {string|string[]} values - Value plus aliases, in priority order
   * @param {{ allowOther?: boolean, fieldType?: string, place?: Object, many?: string[][] }} [context] -
   *   allowOther: pick "Other" / "Not listed" when nothing matches (colleges and courses a form
   *   doesn't list); many: several answers, all taken by a multi-select, else the first offered
   * @returns {Promise<{ success: boolean, note: string, usedOther?: boolean }>}
   */
  async function selectNativeOption(select, values, { allowOther = false, many, ...context } = {}) {
    const candidates = (Array.isArray(values) ? values : [values]).map(String);
    const answers = many && many.length ? many : [candidates];
    const options = Array.from(select.options)
      .filter(o => !o.disabled && o.value !== '')
      .map(o => ({ el: o, text: o.textContent.trim() || o.label }));
    const found = answers.map(wordings => ({ wordings, match: OriginFillFuzzyMatch.pickOption(options, wordings, context) }));
    const matches = found.filter(f => f.match).map(f => f.match);

    if (select.multiple && matches.length) {
      if (matches.some(m => !m.el.selected)) {
        await commitSelect(select, () => matches.forEach(m => { m.el.selected = true; }));
        if (matches.some(m => !m.el.selected)) return { success: false, note: 'Selection did not stick' };
      }
      const missing = found.filter(f => !f.match).map(f => f.wordings[0]);
      return { success: true, note: missing.length ? `Not in the list: ${missing.join(', ')}` : '' };
    }

    const match = matches[0] || (allowOther ? OriginFillFuzzyMatch.pickOtherOption(options) : null);
    if (!match) return { success: false, note: `No option matches "${answers[0][0]}"` };
    const usedOther = match.confidence === 'other';
    const note = usedOther ? `"${answers[0][0]}" isn't in the list — chose "${match.text}"` : match.confidence === 'exact' ? '' : `Selected "${match.text}"`;
    if (match.el.selected && select.value === match.el.value) return usedOther ? { success: true, usedOther, note } : { success: true, note: '' };

    await commitSelect(select, () => {
      setNativeValue(select, match.el.value);
      // Options without values of their own
      if (select.options[select.selectedIndex] !== match.el) match.el.selected = true;
    });
    if (!match.el.isConnected ? select.value !== match.el.value : !match.el.selected) return { success: false, note: 'Selection did not stick' };
    return usedOther ? { success: true, usedOther, note } : { success: true, note };
  }

  /** Change what is selected in a native list the way picking an option does. */
  async function commitSelect(select, change) {
    scrollIntoView(select);
    focus(select);
    change();
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    blur(select);
    await delay(30);
  }

  // ─── Bug reports ───────────────────────────────────────────────

  // Attributes that can carry what the person typed or picked are left out
  const SKETCH_SKIP = new Set(['value', 'title', 'aria-label', 'aria-valuetext', 'aria-valuenow', 'alt', 'data-value', 'style']);

  /**
   * A value-free outline of an element's markup for bug reports, e.g.
   * span.select2[role=combobox]{ul.select2-results__options[role=listbox]{…}}. Tag names,
   * classes and structural attributes only: no text, no values.
   * @param {Element} el
   * @param {number} [depth=2]
   * @returns {string}
   */
  function sketch(el, depth = 2) {
    if (!el || !el.tagName) return '';
    const classes = Array.from(el.classList || []).slice(0, 3).map(c => `.${c}`).join('');
    const attrs = Array.from(el.attributes || [])
      .filter(a => !SKETCH_SKIP.has(a.name) && a.name !== 'class' && a.name !== 'id' && !a.name.startsWith('on'))
      .slice(0, 6)
      .map(a => `[${a.name}${/^(role|type|aria-[a-z]+|data-[a-z0-9-]+)$/.test(a.name) ? `=${a.value.slice(0, 30)}` : ''}]`)
      .join('');
    const kids = depth > 0 ? Array.from(el.children).slice(0, 6).map(child => sketch(child, depth - 1)).filter(Boolean) : [];
    const more = el.children.length > 6 ? ' …' : '';
    return `${el.tagName.toLowerCase()}${classes}${attrs}${kids.length ? `{${kids.join(' ')}${more}}` : ''}`;
  }

  // ─── Files ─────────────────────────────────────────────────────

  /**
   * Build a File from base64 data.
   * @param {{ fileName: string, fileData: string, mimeType?: string }} data
   * @returns {File}
   */
  function base64ToFile({ fileName, fileData, mimeType }) {
    const binary = atob(fileData);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], fileName, { type: mimeType || guessMimeType(fileName) });
  }

  function guessMimeType(fileName) {
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    return {
      pdf: 'application/pdf',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      rtf: 'application/rtf',
      txt: 'text/plain'
    }[ext] || 'application/octet-stream';
  }

  /**
   * Attach a file to a file input (or drop it on a drop zone when there's no input).
   * @param {HTMLInputElement|null} input
   * @param {HTMLElement|null} dropZone
   * @param {File} file
   */
  function attachFile(input, dropZone, file) {
    const dt = new DataTransfer();
    dt.items.add(file);

    if (input) {
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    for (const type of ['dragenter', 'dragover', 'drop']) {
      dropZone.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
    }
  }

  // ─── Utility ───────────────────────────────────────────────────

  /**
   * Whether a page only changed how a value is written: "9876543210" → "98765-43210",
   * "1200000" → "12,00,000". Not "12.5" → "125", nor "12 LPA" → "12".
   */
  function isReformatted(shown, typed) {
    const parts = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, '').replace(/\.(?!\d)|(?<!\d)\./g, '');
    const a = parts(shown);
    const b = parts(typed);
    if (!a || !b) return false;
    if (a === b) return true;
    // Dots between groups of digits ("555.123.4567") aren't decimals
    const dots = (s) => (s.match(/\./g) || []).length;
    const isNumber = (s) => /^\d+(\.\d+)?$/.test(s);
    if (isNumber(a) && isNumber(b)) return Number(a) === Number(b);
    return (dots(a) > 1 || dots(b) > 1) && a.replace(/\./g, '') === b.replace(/\./g, '');
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    delay,
    waitFor,
    quiet,
    isVisible,
    isInSight,
    getText,
    cleanLabel,
    scrollIntoView,
    focus,
    blur,
    click,
    pressKey,
    withoutSubmitting,
    typeText,
    searchText,
    setNativeValue,
    isReformatted,
    fillText,
    fillRichText,
    setCheckbox,
    chooseRadio,
    chooseCheckboxes,
    selectNativeOption,
    commitSelect,
    sketch,
    parentOf,
    deepQueryAll,
    base64ToFile,
    attachFile
  });
})();
