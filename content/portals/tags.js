/**
 * OriginFill — Boxes That Take One Answer at a Time
 * Skills often go in one by one: type a skill, press Enter, and it joins the others as a small
 * tag with a × of its own. Forms differ in what adds a tag (Enter, a comma, a button beside the
 * box, a pick from the suggestions), so the first skill finds out and the rest follow. Each new
 * tag is read back: a suggestion that isn't your skill is taken out again.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillTags = (() => {
  'use strict';

  const Dom = OriginFillDom;
  const Match = OriginFillFuzzyMatch;

  const attr = (el, name) => el.getAttribute(name) || '';
  /** What an element is called in the markup, as words: "skillTagInput" → "skill tag input". */
  const namesOf = (el) => ['class', 'id', 'data-role', 'data-action'].map(name => attr(el, name)).join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').toLowerCase();

  const isEditor = (box) => !('value' in box);
  const textIn = (box) => (isEditor(box) ? Dom.getText(box) : box.value).trim();

  // ─── The Tags Already There ────────────────────────────────────

  const CONTROLS = 'input:not([type="hidden"]), select, textarea, [contenteditable]:not([contenteditable="false"])';
  const TITLES = 'label, legend, h1, h2, h3, h4, h5, h6';

  /** The part of the form that is only for this box: its tags are in there. */
  function frameOf(box) {
    let frame = Dom.parentOf(box);
    for (let up = frame, depth = 0; up && depth < 6 && !up.matches('form, main, body, html'); up = Dom.parentOf(up), depth++) {
      if (Array.from(up.querySelectorAll(CONTROLS)).some(el => el !== box && !box.contains(el) && !el.contains(box) && Dom.isInSight(el))) break;
      frame = up;
      if (Array.from(up.querySelectorAll(TITLES)).some(title => !title.contains(box))) break;
    }
    return frame;
  }

  const REMOVES = /^\W*(?:remove|delete|clear|dismiss|unselect|deselect)\b/i;
  const REMOVES_ALL = /\b(?:all|everything|selection|input|search|text)\b/i;
  const CROSS = /^[×✕✖✗⨯╳✘x]$/i;
  const CLOSE_NAMES = /\b(?:close|remove|delete|cancel|cross|dismiss|times|xmark)\b/;

  /** Whether an element takes a tag out again: "×", "Remove Java", <i class="fa-times">. */
  function isCloser(el) {
    const own = Dom.getText(el);
    if (own.length > 60) return false;
    const names = [attr(el, 'aria-label'), attr(el, 'title')];
    if (names.some(name => REMOVES.test(name))) return !names.some(name => REMOVES_ALL.test(name));
    if (CROSS.test(own)) return true;
    return own ? /^\W*(?:remove|delete)\W*$/i.test(own) : CLOSE_NAMES.test(namesOf(el));
  }

  /** The text of an element without its × buttons. */
  function textWithout(el, closers) {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === 3) parts.push(node.textContent);
      if (node.nodeType !== 1 || (node !== el && closers.includes(node)) || !Dom.isVisible(node)) return;
      node.childNodes.forEach(walk);
    };
    walk(el);
    return Dom.cleanLabel(parts.join(' ').replace(/[×✕✖✗⨯╳✘]/g, ' '));
  }

  const TAG_NAMES = /\b(?:tag|chip|token|pill|badge)\b/;
  const SUGGESTED = '[class*="suggest" i], [class*="recommend" i], [class*="popular" i], [role="listbox"], [role="menu"]';

  /**
   * The tags a box has: what stands beside each ×, or what the markup calls a tag.
   * @param {HTMLElement} box
   * @returns {Array<{ el: HTMLElement, text: string, closer: HTMLElement|null }>}
   */
  function readTags(box) {
    const frame = frameOf(box);
    if (!frame) return [];
    const all = Array.from(frame.querySelectorAll('*')).filter(el => el !== box && !el.contains(box) && !box.contains(el) && !el.closest(SUGGESTED));
    const marked = all.filter(el => isCloser(el) && Dom.isVisible(el));
    const closers = marked.filter(el => !marked.some(other => other !== el && other.contains(el)));
    const found = closers.map(closer => {
      const own = Dom.cleanLabel(Dom.getText(closer).replace(/[×✕✖✗⨯╳✘]/g, ' '));
      if (/\p{L}/u.test(own) && !REMOVES.test(own) && own.length > 1) return { el: closer, text: own, closer }; // The whole tag is the button
      for (let el = closer.parentElement, depth = 0; el && el !== frame.parentElement && !el.contains(box) && depth < 4; el = el.parentElement, depth++) {
        if (closers.some(other => other !== closer && el.contains(other))) break;
        const text = textWithout(el, closers);
        if (text) return { el, text, closer };
      }
      const beside = closer.previousElementSibling;
      return beside && !beside.contains(box) ? { el: beside, text: textWithout(beside, closers), closer } : null;
    }).filter(tag => tag && tag.text && tag.text.length <= 80);
    if (found.length || closers.length) return found;

    const named = all.filter(el => TAG_NAMES.test(namesOf(el)) && !el.matches('label, button, a, svg, i, [role="option"], [role="button"]') && Dom.isVisible(el));
    return named.filter(el => !named.some(other => other !== el && el.contains(other)))
      .map(el => ({ el, text: Dom.cleanLabel(Dom.getText(el)), closer: null })).filter(tag => tag.text && tag.text.length <= 60 && !/^\s*[+＋]/.test(tag.text));
  }

  // ─── Is It Such a Box? ─────────────────────────────────────────

  // "Type a skill and press Enter", "Hit enter to add"
  const ASKS_FOR_ENTER = /\b(?:press|hit|use|tap|click|with)\s+(?:on\s+)?(?:the\s+)?["'“‘([]*(?:enter|return)\b(?!\s+(?:your|the|a|an|in)\b)|\b(?:enter|return)["'”’)\]]*\s+(?:key\s+)?to\s+(?:add|separate|create|insert|save)\b/i;
  // "Add a skill", "Search and add skills"
  const ASKS_TO_ADD = /^\W*(?:(?:search|type|start\s+typing|write|enter)\s+(?:and|&|or|to)\s+)?add\b/i;
  const BOX_NAMES = /\b(?:tags?|chips?|tokens?|pills?|tagify|taggle|tagsinput|taginput|tokenfield|chipinput|selectize)\b/;
  const NOT_TEXT = /^(?:number|date|month|time|email|tel|url|file|password|checkbox|radio|range|color)$/;

  /**
   * Whether a text box turns each answer into a tag, going by what it says, what the markup calls
   * it, or the tags it has.
   * @param {HTMLElement} box
   * @returns {boolean}
   */
  function isTagBox(box) {
    if (!box.matches('input, [contenteditable]') || NOT_TEXT.test(box.type || '') || box.getAttribute('role') === 'combobox') return false;
    const hints = [box.placeholder, attr(box, 'data-placeholder'), attr(box, 'aria-label'), attr(box, 'title')].map(hint => hint || '');
    if (hints.some(hint => ASKS_FOR_ENTER.test(hint)) || hints.slice(0, 2).some(hint => ASKS_TO_ADD.test(hint))) return true;
    const frame = frameOf(box);
    for (let el = box, depth = 0; el && depth < 4; el = Dom.parentOf(el), depth++) {
      if (BOX_NAMES.test(namesOf(el))) return true;
      if (el === frame) break;
    }
    return !!frame && (ASKS_FOR_ENTER.test(Dom.getText(frame).slice(0, 400)) || readTags(box).some(tag => tag.closer));
  }

  // ─── Adding Tags ───────────────────────────────────────────────

  const ROWS = '[role="option"], li, [class*="option" i], [class*="item" i], [class*="suggest" i], [class*="result" i]';
  const ADDS = /^\W*(?:add|insert|\+|＋|✓|✔|ok)\W*(?:skills?|tags?|new|item|it)?\W*$/i;
  const ADD_NAMES = /\b(?:add|plus|check|tick|submit|save)\b/;

  /** The button beside the box that takes what is typed in it: "Add", "+", "✓". */
  function addButton(box) {
    const frame = frameOf(box);
    const tags = readTags(box);
    return Array.from(frame ? frame.querySelectorAll('button, a, [role="button"], [onclick], i, svg, span') : []).filter(el => !el.contains(box) && Dom.isVisible(el) && !tags.some(tag => tag.el.contains(el) || el.contains(tag.el)))
      .find(el => {
        const text = Dom.getText(el);
        if ([text, attr(el, 'aria-label'), attr(el, 'title')].some(words => words && ADDS.test(words))) return true;
        return !text && (el.matches('button, a, [role="button"], [onclick]') || window.getComputedStyle(el).cursor === 'pointer') && ADD_NAMES.test(`${namesOf(el)} ${attr(el, 'onclick').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}`);
      }) || null;
  }

  function type(box, text) {
    const root = box.getRootNode();
    if ((root.activeElement || document.activeElement) !== box) Dom.focus(box);
    if (!isEditor(box)) {
      Dom.searchText(box, text);
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(box);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (document.execCommand && document.execCommand(text ? 'insertText' : 'delete', false, text)) return;
    box.textContent = text;
    box.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: text || null, inputType: text ? 'insertText' : 'deleteContentBackward' }));
  }

  /** What adding tags has shown about this box so far. */
  function newSession(box) {
    const isVisible = (el) => Dom.isVisible(el);
    return {
      others: new Set(Dom.deepQueryAll(document, ROWS).filter(isVisible)),
      ways: ['Enter', ',', 'button', 'leave'], known: false, suggests: false, patience: 900, stale: 1500,
      frame: frameOf(box)
    };
  }

  /**
   * The suggestions that come up for what is typed, once they stop changing. Those for the
   * skill before can still be there: wait for some that have to do with this one.
   */
  async function suggestionsFor(box, name, session) {
    const key = skillKey(name);
    const isAbout = (text) => !!key && !!skillKey(text) && (skillKey(text).includes(key) || key.includes(skillKey(text)));
    const rows = () => {
      const tags = readTags(box);
      const fresh = Dom.deepQueryAll(document, ROWS).filter(el => !session.others.has(el) && !el.contains(box) && !tags.some(tag => tag.el.contains(el) || el.contains(tag.el)) && Dom.isVisible(el));
      return fresh.filter(el => !fresh.some(other => other !== el && el.contains(other))).map(el => ({ el, text: Dom.cleanLabel(Dom.getText(el)) })).filter(row => row.text && row.text.length <= 120);
    };
    let last = null;
    let found = [];
    const isAnswered = await Dom.waitFor(() => {
      found = rows();
      const now = found.map(row => row.text).join('|');
      const isSettled = !!now && now === last && found.some(row => isAbout(row.text));
      last = now;
      return isSettled;
    }, { timeout: session.suggests ? session.stale : session.patience, interval: 70 });
    if (found.length) {
      session.suggests = true;
      session.stale = isAnswered ? 1500 : Math.max(500, session.stale / 2); // The same ones all the time, whatever is typed
    } else if (!session.suggests) session.patience = Math.max(150, session.patience / 2); // Nothing ever comes up: don't wait long
    return found;
  }

  const isSame = (text, wordings) => wordings.some(wording => skillKey(text) === skillKey(wording) && !!skillKey(wording));
  const skillKey = (text) => String(text || '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}+#]/gu, '');
  /** "JavaScript", also as "JavaScript ✓" or "JavaScript (3)", but not "JavaScript ES6". */
  const isRight = (tag, wordings) => isSame(tag.text, wordings) ||
    wordings.some(wording => tag.text.toLowerCase().startsWith(wording.toLowerCase()) && !/[\p{L}+#]/u.test(tag.text.slice(wording.length)));

  const timesSaid = (session, name) => {
    const text = session.frame && session.frame.isConnected ? Match.normalize(Dom.getText(session.frame)) : '';
    return text.split(Match.normalize(name) || '\u0000').length - 1;
  };

  /** Do what adds the typed text on some forms. Returns whether there was anything to do. */
  function press(box, name, way) {
    if (way === 'Enter') Dom.withoutSubmitting(box, () => Dom.pressKey(box, 'Enter'));
    else if (way === ',') {
      Dom.pressKey(box, ',');
      if (textIn(box) === name) type(box, `${name},`); // The page left the comma to the browser
    } else if (way === 'button') {
      const button = addButton(box);
      if (!button) return false;
      Dom.click(button);
    } else Dom.blur(box);
    return true;
  }

  async function takeOut(box, tag) {
    if (tag.closer) Dom.click(tag.closer);
    else Dom.pressKey(box, 'Backspace');
    return !!(await Dom.waitFor(() => !readTags(box).some(other => other.text === tag.text), { timeout: 900 }));
  }

  /**
   * Type one answer and turn it into a tag.
   * @returns {Promise<boolean>}
   */
  async function add(box, wordings, session) {
    const [name] = wordings;
    const before = readTags(box).map(tag => tag.text);
    const said = timesSaid(session, name);
    const fresh = () => readTags(box).filter(tag => !before.includes(tag.text));
    const waysNow = async () => {
      type(box, name);
      const offers = await suggestionsFor(box, name, session);
      const offered = wordings.map(wording => offers.find(row => isSame(row.text, [wording]))).find(Boolean); // "CSS" before "CSS3"
      return offered ? [offered.el, ...session.ways] : [...session.ways];
    };

    const ways = await waysNow();
    let mixUps = 0;
    while (ways.length) {
      const way = ways.shift();
      if (way.isConnected === false) continue;
      if (typeof way === 'string') {
        if (!press(box, name, way)) continue;
      } else {
        Dom.click(way);
      }
      const isTaken = await Dom.waitFor(() => fresh().length > 0 || (!textIn(box) && timesSaid(session, name) > said), { timeout: session.known ? 1500 : 700 });
      const [tag] = fresh();
      if (isTaken && (!tag || isRight(tag, wordings))) {
        if (typeof way === 'string') {
          session.ways = [way, ...session.ways.filter(other => other !== way)];
          session.known = true;
        }
        return true;
      }
      if (tag && !(await takeOut(box, tag))) session.stuck = tag.text; // Another skill's suggestion
      if (!box.isConnected) return false;
      if (tag && mixUps++ < 1) ways.splice(0, ways.length, ...await waysNow()); // It had come too early: once more
      else if (textIn(box) !== name) type(box, name);
    }
    return false;
  }

  /**
   * Fill a box that turns each answer into a tag. Tags already there are left alone, and an
   * answer that is one of them isn't added again.
   * @param {HTMLElement} box
   * @param {string[][]} answers - Each with its other wordings, best first
   * @returns {Promise<{ success: boolean, note: string }|null>} null when the box only keeps what
   *   is typed: it's an ordinary one
   */
  async function fill(box, answers) {
    const isThere = (wordings) => readTags(box).some(tag => isRight(tag, wordings));
    const todo = answers.filter(wordings => !isThere(wordings));
    const session = newSession(box);
    const left = [];
    let added = 0;
    let misses = 0;
    if (todo.length) Dom.scrollIntoView(box);
    for (const [i, wordings] of todo.entries()) {
      if (isThere(wordings)) continue; // "HTML5" stood for it
      if (await add(box, wordings, session)) {
        added++;
        misses = 0;
        continue;
      }
      const isPlain = i === 0 && !session.suggests && box.isConnected && textIn(box) === wordings[0];
      if (box.isConnected && textIn(box)) type(box, '');
      if (isPlain) return null;
      left.push(wordings[0]);
      if (++misses >= (session.suggests ? 6 : 3) || !box.isConnected) { // It takes no more, or none at all
        left.push(...todo.slice(i + 1).filter(other => !isThere(other)).map(([name]) => name));
        break;
      }
    }
    if (todo.length && box.isConnected) Dom.blur(box);
    const problem = [left.length && `${session.suggests ? 'Not in the list' : 'Not added'}: ${left.join(', ')}`, session.stuck && `please take out "${session.stuck}"`].filter(Boolean).join('; ');
    return { success: added > 0 || todo.length < answers.length, note: problem };
  }

  /** The answers a box holds, as text. */
  const valueOf = (box) => readTags(box).map(tag => tag.text).join(', ') || textIn(box);

  // ─── Public API ────────────────────────────────────────────────
  return Object.freeze({ isTagBox, readTags, valueOf, fill });
})();
