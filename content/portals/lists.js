/**
 * OriginFill — Lists
 * Drop-downs that aren't a plain <select>: type-ahead boxes (react-select, MUI, Google Places,
 * Lever's location box…), buttons with a pop-up list, and Select2 / Chosen. Each is used the
 * way a person does: open it, read what it offers, search if that isn't enough, pick, and check
 * that the box shows the choice. What isn't in the list is reported, never left half-typed.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillLists = (() => {
  'use strict';

  const Match = OriginFillFuzzyMatch;

  // ─── Any list ──────────────────────────────────────────────────

  // Long lists that only show part of themselves until you search
  const SEARCHED_TYPES = new Set(['institution', 'fieldOfStudy', 'company', 'jobTitle', 'skills', 'city', 'currentLocation',
    'workLocation', 'workCity', 'eduCity', 'country', 'workCountry', 'eduCountry', 'state', 'workState', 'eduState', 'address']);
  const BUSY = /^(loading|searching|please\s+wait|fetching)/i;
  const NOTHING = /^(no\s+(\w+\s+){0,2}(options?|results?|match(es)?|records?|data|items?|suggestions?|locations?)|nothing|0\s+results|not\s+found)/i;

  /**
   * Pick an entry of a list.
   *
   * @param {Object} list - `open()`; `read()` → { options, state }; `shown()`: what the box shows
   *   as its value; `search(text)` if it can be searched; `close()`; `lost()`: whether the page
   *   has moved on to another box, which closes the list
   * @param {string[]} candidates - The answer and its other wordings
   * @param {{ fieldType?: string, place?: Object, allowOther?: boolean, mayCreate?: boolean }} context -
   *   allowOther: take "Other" / "Not listed" when nothing matches (colleges and courses);
   *   mayCreate: take 'Create "Pandas"' from a list that lets you add to it (skills)
   * @returns {Promise<{ success: boolean, note: string, usedOther?: boolean, options?: number }>}
   */
  async function choose(list, candidates, { fieldType, place, allowOther, mayCreate } = {}) {
    const pick = (options) => Match.pickOption(options, candidates, { fieldType, place });
    // Forms put the cursor in their first box a moment after they open: do it over then
    const settled = async (action, options) => {
      for (let tries = 1; ; tries++) {
        await action();
        const found = await settle(list, options);
        if (found || tries === 3 || !list.lost || !list.lost()) return found;
      }
    };
    const first = await settled(() => list.open(), { timeout: 900 });
    let seen = first || [];
    let match = seen.length ? pick(seen) : null;

    // A long list may hold a better one than it shows; a short one is all there is
    const complete = seen.length > 0 && !SEARCHED_TYPES.has(fieldType) && seen.length < 60;
    let showing = signature(seen);
    const search = async (term, wanted, timeout = 3500) => {
      const found = await settled(() => list.search(term), { timeout, unlike: showing, wanted });
      showing = signature(found);
      if (found && found.length) seen = found;
      return found;
    };
    if (list.search && !complete && !(match && match.confidence === 'exact')) {
      let better = null;
      for (const term of searchTerms(fieldType, candidates, place)) {
        const found = await search(term, pick, first ? 3500 : 4500);
        if (!found) break; // No list at all: a text box after all
        better = pick(found);
        if (better) break;
      }
      if (better) match = better;
      else if (match) match = pick(await search('', pick, 1500) || []);
    }

    if (!match && mayCreate && list.search) {
      const creating = (options) => (options || []).find(option => creates(option.text, candidates[0]));
      const found = creating(seen) || creating(await search(candidates[0], creating, 1500));
      match = found ? { ...found, text: candidates[0], confidence: 'exact' } : null;
    }
    if (!match && allowOther) {
      // Seen before a search, it can be off the page by now
      const onPage = (option) => (option && option.el.isConnected && OriginFillDom.isVisible(option.el) ? option : null);
      match = onPage(Match.pickOtherOption(seen));
      for (const term of list.search && !complete ? ['Other', 'Not listed', ''] : []) {
        if (match) break;
        const found = await search(term, Match.pickOtherOption, 2000);
        if (!found) break;
        match = Match.pickOtherOption(found);
      }
    }
    if (!match) {
      await list.close(false);
      const sample = seen.slice(0, 4).map(o => o.text).join(', ');
      return { success: false, options: seen.length, note: `No option matches "${candidates[0]}"${sample ? ` (offers ${sample}${seen.length > 4 ? '…' : ''})` : ''}` };
    }

    if (!await take(list, match)) {
      await list.close(false);
      return { success: false, options: seen.length, note: `Could not select "${match.text}"` };
    }
    await list.close(true);
    if (match.confidence === 'other') return { success: true, usedOther: true, note: `"${candidates[0]}" isn't in the list — chose "${match.text}"` };
    return { success: true, text: match.text, note: match.confidence === 'exact' ? '' : `Selected "${match.text}"` };
  }

  /** Whether an option adds what is typed: 'Create "Pandas"', 'Add new: Pandas', 'Pandas (new)'. */
  function creates(option, typed) {
    const added = String(option).match(/^\W*(?:create|add|use|new|insert)\b(?:\s+(?:a|new|custom|option|tag|skill|item|value))*\s*[:\-–]?\s*["'“”‘’«»]*(.+?)["'“”‘’«»]*\s*$/i) || String(option).match(/^\s*(.+?)\s*\((?:new|create|add)[^)]*\)\s*$/i);
    return !!added && added[1].trim().toLowerCase() === String(typed).trim().toLowerCase();
  }

  /**
   * Pick several entries (skills, languages). Lists that hold one value get the first one offered.
   * `left`: the answers it didn't take; `offered`: whether it ever showed anything to pick.
   */
  async function chooseMany(list, values, context) {
    const missing = [];
    const left = [];
    const chosen = [];
    let offered = false;
    for (const wordings of values) {
      if (chosen.length && !list.isMulti()) break;
      if (chosen.length === 0 || !list.has || !wordings.some(w => list.has(w))) {
        const result = await choose(list, wordings, { ...context, allowOther: false, mayCreate: true });
        offered = offered || result.success || result.options > 0;
        if (!result.success) {
          missing.push(wordings[0]);
          left.push(wordings);
          continue;
        }
      }
      chosen.push(wordings[0]);
    }
    if (chosen.length === 0) return { success: false, note: `Not in the list: ${missing.join(', ')}`, left, offered };
    if (!list.isMulti()) return { success: true, note: values.length > 1 ? `Takes one: chose "${chosen[0]}"` : '' };
    return { success: true, note: missing.length ? `Not in the list: ${missing.join(', ')}` : '', left, offered };
  }

  /** Click an entry and make sure the box shows it. */
  async function take(list, match) {
    const before = list.mark ? list.mark() : null;
    const shows = () => says(list.shown(), match.text) || (!!list.mark && !!list.mark() && list.mark() !== before);
    OriginFillDom.scrollIntoView(match.el);
    OriginFillDom.click(match.el);
    if (await OriginFillDom.waitFor(shows, { timeout: 1500 })) return true;
    if (match.el.isConnected && OriginFillDom.isVisible(match.el) && list.confirm) {
      list.confirm(match.el);
      return !!(await OriginFillDom.waitFor(shows, { timeout: 1000 }));
    }
    return false;
  }

  /** Whether the text in a box stands for a chosen entry ("+91" for "India +91"). */
  function says(shown, text) {
    if (!shown) return false;
    const code = String(shown).match(/^\W*\+\s*(\d{1,4})\W*$/);
    if (code) return new RegExp(`\\+\\s*${code[1]}(?!\\d)`).test(text);
    const a = Match.normalize(shown);
    const b = Match.normalize(text);
    if (!a || !b) return String(shown).includes(text);
    return a === b || ` ${a} `.includes(` ${b} `) || (a.length > 1 && ` ${b} `.includes(` ${a} `));
  }

  const signature = (options) => (options || []).map(o => o.text).join('|');

  /**
   * Wait until a list has stopped changing.
   * @param {Object} list
   * @param {{ timeout: number, unlike?: string, wanted?: Function }} options - unlike: what it
   *   showed before a search, which may stay up until the new results arrive
   * @returns {Promise<Array|null>} [] when it says there is nothing; null when no list showed
   */
  async function settle(list, { timeout, unlike = '', wanted = () => null }) {
    const began = Date.now();
    let last = null;
    let emptySince = 0;
    let result = null;
    await OriginFillDom.waitFor(() => {
      const { options, state } = list.read();
      if (options.length === 0) {
        last = null;
        if (list.lost && list.lost()) return true;
        if (state !== 'empty') emptySince = 0;
        else emptySince = emptySince || Date.now();
        // Some lists say "No options" while they are still asking the server
        if (emptySince && Date.now() - emptySince >= 600) result = [];
        return !!result;
      }
      emptySince = 0;
      if (state === 'busy') return false;
      const now = signature(options);
      const stable = now === last;
      last = now;
      if (!stable) return false;
      if (unlike && now === unlike && Date.now() - began < 1500 && !wanted(options)) return false;
      result = options;
      return true;
    }, { timeout, interval: 70 });
    return result;
  }

  /**
   * What to type into a search, best first. Lists hold full names ("USA" finds nothing), a
   * college is also tried by its distinctive word ("Vaageshwari") in case the list spells the
   * rest differently, and a city by its other name and with its state.
   * @returns {string[]} At most four
   */
  function searchTerms(fieldType, candidates, place = null) {
    let terms;
    if (fieldType === 'address') {
      terms = [place && place.city ? `${candidates[0]}, ${place.city}` : '', candidates[0]];
    } else if (place && (place.city || place.anyCity)) {
      const cities = place.anyCity ? candidates : [place.city];
      const state = OriginFillFieldMapper.getValueAliases('state', place.state || '').sort((a, b) => b.length - a.length)[0];
      terms = cities.flatMap(city => Match.cityNames(city).slice(0, 2));
      if (state && place.city) terms.push(`${place.city}, ${state}`);
    } else if (/country$/i.test(fieldType || '')) {
      const known = OriginFillQuestions.countryOf(candidates[0]);
      terms = [known && known.name.replace(/^the /, ''), ...candidates.filter(c => c.length > 3)];
    } else if (/state$/i.test(fieldType || '')) {
      terms = [...candidates].sort((a, b) => b.length - a.length);
    } else if (fieldType === 'degree') {
      const level = { bachelor: 'Bachelor', master: 'Master', doctorate: 'Doctor', associate: 'Associate', school: 'High School', diploma: 'Diploma' }[Match.degreeLevel(candidates[0])];
      terms = [candidates[0], Match.degreeName(candidates[0]), level];
    } else {
      terms = [candidates[0], candidates[1]];
    }
    const distinctive = Match.distinctiveWord(candidates[0], fieldType);
    if (distinctive && distinctive !== candidates[0]) terms.push(distinctive);
    return [...new Set(terms.filter(Boolean).map(t => String(t).trim()))].slice(0, 4);
  }

  // ─── Type-ahead boxes ──────────────────────────────────────────

  // Suggestions of ARIA comboboxes and the common type-ahead libraries (typeahead.js,
  // jQuery UI, Google Places, Bootstrap typeahead, autoComplete.js, Awesomplete)
  const SUGGESTION = '[role="option"], .tt-suggestion, .ui-menu-item, .pac-item, .autocomplete-suggestion, ul.typeahead li, .awesomplete li';
  const NOTICE = '[class*="menu-notice"], [class*="no-options" i], [class*="noOptions"], [class*="no-results" i], [class*="noResults"], [class*="Autocomplete-loading"], .tt-empty, [class*="loading-results"]';
  // Text boxes with suggestions but no ARIA: libraries that mark the box…
  const MARKED_BOX = '.pac-target-input, .ui-autocomplete-input, .tt-input';
  // …and boxes with their own list next to them (Lever's location box)
  const LIST_NEARBY = /dropdown|suggest|autocomplete|typeahead|search-?results|listbox/i;

  const byId = (el, id) => {
    const root = el.getRootNode();
    return (root.getElementById && root.getElementById(id)) || document.getElementById(id);
  };
  const optionTextOf = (el) => OriginFillDom.cleanLabel(OriginFillDom.getText(el) || el.getAttribute('aria-label') || el.getAttribute('data-value') || '');

  /** The box a text input fills with suggestions, when it has one of its own. */
  function suggestionBox(input) {
    const near = [];
    for (let el = input.nextElementSibling, i = 0; el && i < 3; el = el.nextElementSibling, i++) near.push(el);
    if (input.parentElement && input.parentElement.nextElementSibling) near.push(input.parentElement.nextElementSibling);
    return near.find(el => LIST_NEARBY.test(`${el.id} ${el.getAttribute('class') || ''}`) && !el.matches('input, select, textarea, button, label, a') &&
      !el.querySelector('input:not([type="hidden"]), select, textarea')) || null;
  }

  /** Whether a type-ahead box is made for several answers. */
  function takesSeveral(input) {
    return !!comboBoxOf(input).querySelector('[class*="is-multi"], [class*="isMulti"]') || chipsOf(input).length > 0 ||
      !!input.closest('[aria-multiselectable="true"], .MuiAutocomplete-root[data-multiple]');
  }

  /** A drop-down with an input that takes the keyboard but no text (react-select, not searchable). */
  function isPickOnly(input) {
    return input.getAttribute('role') === 'combobox' && (input.getAttribute('aria-readonly') === 'true' || input.getAttribute('inputmode') === 'none');
  }

  /** Whether typing into a plain text box brings up suggestions to pick from. */
  function hasSuggestions(input) {
    return input.matches(MARKED_BOX) || !!suggestionBox(input);
  }

  /** The rows of a list drawn without roles: its innermost option-like elements. */
  function plainRows(box) {
    const ROW = 'li, [class*="option"], [class*="item"], [class*="result"], [class*="suggestion"], [class*="location"]';
    return Array.from(box.querySelectorAll(ROW)).filter(el => !el.querySelector(ROW));
  }

  /**
   * What a type-ahead box holds: its text, or the choice drawn next to the (empty) input, the
   * way react-select does.
   * @param {HTMLElement} input
   * @returns {string}
   */
  function comboValue(input) {
    if (input.value && input.value.trim()) return input.value.trim();
    const chips = chipsOf(input);
    if (chips.length) return chips.join(', ');
    // Its name can be drawn inside it, where the value will be
    const names = (input.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => `, [id="${CSS.escape(id)}"]`).join('');
    const skip = `label, legend, button, svg, script, style, [role="listbox"], [role="option"], [role="log"], [role="status"], [aria-live], [class*="placeholder" i], [id*="placeholder" i], [class*="error" i], [class*="menu-notice"], [class*="indicator" i]${names}`;
    let box = input.parentElement;
    for (let depth = 0; box && depth < 5; depth++, box = box.parentElement) {
      if (box.querySelector('label, legend') || box.matches('form, body')) break;
      if (Array.from(box.querySelectorAll('input:not([type="hidden"]):not([aria-hidden="true"]), select, textarea')).some(el => el !== input)) break;
      const text = OriginFillDetector.shownText(box, skip);
      if (text) return isPrompt(text) ? '' : text;
    }
    return '';
  }

  /** "Select…", "Choose an option", "--": no value yet. ("Search engine" is one.) */
  const isPrompt = (text) => /^[\s.…:–—-]*$/.test(text) ||
    /^[\s–—-]*(please\s+)?(select|choose|pick|enter|type|search|start\s+typing)(\s+(an?|the|your|one|from|for|to|here|options?|items?|values?|below)\b.*)?[\s.…:–—-]*$|^[\s–—-]+none[\s–—-]+$|^none\s+selected$|^nothing\s+selected$|^[–—-]+$/i.test(text);

  function comboBoxOf(input) {
    return input.closest('[class*="-control"], [class*="__control"], .MuiAutocomplete-root, [class*="combobox" i], [class*="multiselect" i]') || input.parentElement;
  }

  // What a picked entry is called in react-select, MUI, Ant Design, PrimeNG/PrimeReact, ng-select,
  // Element, Vuetify, vue-multiselect and react-bootstrap-typeahead
  const CHIPS = '[class*="multi-value__label"], [class*="multiValueLabel" i], .MuiChip-label, .ant-select-multiple .ant-select-selection-item-content, ' +
    '.p-chips-token-label, .p-autocomplete-token-label, .p-multiselect-token-label, .p-chip-label, .ng-select-multiple .ng-value-label, .el-select__tags-text, .v-chip__content, .multiselect__tag > span, .rbt-token-label';

  /** The values already picked in a box that takes several. */
  function chipsOf(input) {
    const box = input.closest('.ant-select-multiple, .p-chips, .p-autocomplete-multiple, .p-multiselect, .ng-select-multiple, .el-select, .v-autocomplete, .v-combobox, .rbt') || comboBoxOf(input);
    return box ? Array.from(box.querySelectorAll(CHIPS))
      .map(el => OriginFillDom.getText(el)).filter(Boolean) : [];
  }

  function comboList(input) {
    let outside = null; // Options on the page before this list was opened belong to others
    let others = null; // …and so do the boxes and buttons
    const before = input.value;
    const active = () => input.getRootNode().activeElement || document.activeElement;
    const owned = () => {
      const id = input.getAttribute('aria-controls') || input.getAttribute('aria-owns');
      return id ? byId(input, id.split(/\s+/)[0]) : null;
    };
    const elements = () => {
      const scope = owned();
      if (scope) return Array.from(scope.querySelectorAll(SUGGESTION));
      const box = suggestionBox(input);
      if (box) {
        const marked = Array.from(box.querySelectorAll(SUGGESTION));
        return marked.length ? marked : plainRows(box);
      }
      return OriginFillDom.deepQueryAll(document, SUGGESTION);
    };
    const usable = (el) => OriginFillDom.isVisible(el) && el.getAttribute('aria-disabled') !== 'true';
    const isMulti = () => {
      const list = owned();
      return (!!list && list.getAttribute('aria-multiselectable') === 'true') || !!comboBoxOf(input).querySelector('[class*="is-multi"]') || chipsOf(input).length > 0;
    };

    return {
      isMulti,
      has: (text) => chipsOf(input).some(chip => Match.isSameText(chip, text)),
      async open() {
        if (outside === null) {
          outside = new Set(OriginFillDom.deepQueryAll(document, SUGGESTION).filter(usable));
          others = new Set(OriginFillDom.deepQueryAll(document, 'input, select, textarea, button, a[href], [tabindex]').filter(el => el !== input && OriginFillDom.isVisible(el)));
        }
        OriginFillDom.scrollIntoView(input);
        OriginFillDom.click(input, { andFocus: true });
      },
      lost: () => !!others && others.has(active()),
      search: isPickOnly(input) ? null : async (text) => {
        if (active() !== input) OriginFillDom.focus(input); // Lists ignore what's typed without it
        OriginFillDom.searchText(input, text);
      },
      read() {
        const options = elements().filter(el => usable(el) && !(outside && outside.has(el)))
          .map(el => ({ el, text: optionTextOf(el) }))
          .filter(o => o.text && !BUSY.test(o.text) && !NOTHING.test(o.text));
        const notices = [owned(), suggestionBox(input), comboBoxOf(input).parentElement].filter(Boolean)
          .flatMap(scope => [scope, ...scope.querySelectorAll(NOTICE)]);
        const says = (pattern) => notices.some(el => OriginFillDom.isVisible(el) && pattern.test(OriginFillDom.getText(el).trim()));
        return { options, state: says(BUSY) ? 'busy' : options.length === 0 && says(NOTHING) ? 'empty' : '' };
      },
      shown: () => (isMulti() ? chipsOf(input).join(' | ') : comboValue(input)),
      confirm: () => OriginFillDom.pressKey(input, 'Enter'),
      async close(picked) {
        // Nothing picked: take the search text out again
        if (!picked && input.value !== before) OriginFillDom.searchText(input, before);
        // Leaving the box closes its list. (Escape would also close a dialog the form is in.)
        OriginFillDom.blur(input);
        await OriginFillDom.delay(60);
      }
    };
  }

  /**
   * Fill a type-ahead box: pick from its list, or, when it turns out to have none, leave the
   * answer typed if the box keeps it.
   * @param {Object} field
   * @param {string[]} candidates
   * @param {{ allowOther?: boolean, place?: Object, many?: string[][] }} [context] - many: the
   *   wordings of each answer, for boxes that take several
   */
  async function fillCombobox(field, candidates, context = {}) {
    const input = field.element;
    const list = comboList(input);
    const options = { fieldType: field.fieldType, place: context.place, allowOther: context.allowOther };
    const debug = () => OriginFillDom.sketch(field.wrapper || input.parentElement, 3);

    if (context.many && context.many.length) {
      const { left = [], offered, ...result } = await chooseMany(list, context.many, options);
      // A box that also takes what isn't in its list: type it and press Enter
      if (left.length && !isPickOnly(input) && (!offered || input.closest('.MuiAutocomplete-root:not(.MuiAutocomplete-hasPopupIcon)'))) {
        const typed = await OriginFillTags.fill(input, left);
        if (typed && typed.success) return typed;
      }
      return result.success ? result : { ...result, debug: debug() };
    }

    const result = await choose(list, candidates, options);
    if (result.success || result.options > 0) return result.success ? result : { ...result, debug: debug() };

    if (isPickOnly(input)) return { success: false, note: 'The list did not open', debug: debug() };

    // Never offered anything: a plain text box, if it keeps what is typed
    const text = context.text || candidates[0];
    OriginFillDom.focus(input);
    OriginFillDom.searchText(input, text);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    OriginFillDom.blur(input);
    await OriginFillDom.delay(200);
    return input.value.trim() === String(text).trim()
      ? { success: true, note: 'Typed — no suggestions appeared, please check' }
      : { success: false, note: `No option matches "${candidates[0]}"`, debug: debug() };
  }

  // ─── Buttons with a pop-up list ────────────────────────────────

  function buttonList(trigger) {
    let outside = null;
    const popup = () => {
      const id = trigger.getAttribute('aria-controls') || trigger.getAttribute('aria-owns');
      const owned = id ? byId(trigger, id.split(/\s+/)[0]) : null;
      if (owned && OriginFillDom.isVisible(owned)) return owned;
      return OriginFillDom.deepQueryAll(document, '[role="listbox"]')
        .find(list => OriginFillDom.isVisible(list) && !(outside && outside.has(list)) && list.querySelector('[role="option"]')) || null;
    };
    // The search box of a pop-up that has one (cmdk, Headless UI)
    const searchBox = () => {
      const list = popup();
      const frame = list && (list.closest('[role="dialog"], [data-radix-popper-content-wrapper], [cmdk-root], [class*="popover" i], [class*="menu" i]') || list.parentElement);
      const box = frame && frame !== document.body ? frame.querySelector('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])') : null;
      return box && OriginFillDom.isVisible(box) ? box : null;
    };
    const list = {
      isMulti: () => { const p = popup(); return !!p && p.getAttribute('aria-multiselectable') === 'true'; },
      async open() {
        if (outside === null) outside = new Set(OriginFillDom.deepQueryAll(document, '[role="listbox"]').filter(el => OriginFillDom.isVisible(el)));
        if (popup()) return;
        OriginFillDom.scrollIntoView(trigger);
        OriginFillDom.click(trigger, { andFocus: true });
        await OriginFillDom.waitFor(popup, { timeout: 1500 });
        list.search = searchBox() ? async (text) => OriginFillDom.searchText(searchBox(), text) : null;
      },
      read() {
        const shownList = popup();
        const options = shownList ? Array.from(shownList.querySelectorAll('[role="option"]'))
          .filter(el => el.getAttribute('aria-disabled') !== 'true' && OriginFillDom.isVisible(el))
          .map(el => ({ el, text: optionTextOf(el) }))
          .filter(o => o.text && !BUSY.test(o.text)) : [];
        const text = shownList ? OriginFillDom.getText(shownList) : '';
        return { options, state: options.length === 0 && NOTHING.test(text) ? 'empty' : BUSY.test(text) ? 'busy' : '' };
      },
      shown: () => buttonValue(trigger),
      async close() {
        if (!popup() || trigger.getAttribute('aria-expanded') === 'false') return;
        OriginFillDom.click(trigger); // Pressing it again closes it
        await OriginFillDom.waitFor(() => !popup(), { timeout: 500 });
        if (popup()) OriginFillDom.pressKey(trigger, 'Escape');
      }
    };
    return list;
  }

  /** What a drop-down button shows as its value ('' for "Select…"). */
  function buttonValue(trigger) {
    const text = OriginFillDom.cleanLabel(trigger.matches('input') ? trigger.value : OriginFillDom.getText(trigger));
    return isPrompt(text) ? '' : text;
  }

  /** A dropdown drawn as a button: open it, pick the matching option (or "Other") and check the button shows it. */
  async function fillListboxButton(field, candidates, context = {}) {
    const list = buttonList(field.element);
    const options = { fieldType: field.fieldType, place: context.place, allowOther: context.allowOther };
    const result = context.many && context.many.length
      ? await chooseMany(list, context.many, options)
      : await choose(list, candidates.map(String), options);
    if (!result.success && result.options === 0) result.note = 'The list did not open';
    return result.success ? result : { ...result, debug: OriginFillDom.sketch(field.element.parentElement, 3) };
  }

  // ─── Select2 and Chosen ────────────────────────────────────────

  const WIDGET = Object.freeze({
    container: '.select2-container, .select2, .chosen-container, .selectize-control, .ts-wrapper',
    // What to press to open the list
    opener: '.select2-selection, .select2-choice, .select2-choices, .chosen-single, .chosen-choices',
    // The search box of the open list (Select2 4 / Select2 3 / Chosen)
    search: '.select2-container--open .select2-search__field, .select2-drop-active .select2-input, .chosen-with-drop .chosen-search input, .chosen-with-drop .chosen-search-input',
    // Results that can be picked
    result: '.select2-container--open .select2-results__option[aria-selected], .select2-drop-active .select2-result-selectable, .chosen-with-drop .chosen-results li.active-result',
    // "Searching…" and "No results found"
    busy: '.select2-container--open .loading-results, .select2-drop-active .select2-searching',
    empty: '.select2-container--open .select2-results__message, .select2-drop-active .select2-no-results, .chosen-with-drop .chosen-results li.no-results',
    // What the closed list shows as its value
    shown: '.select2-selection__rendered, .select2-chosen, .chosen-single span',
    highlighted: '.select2-results__option--highlighted, .select2-highlighted, .highlighted'
  });

  /**
   * The visible replacement of a hidden <select> (Select2, Chosen, Selectize, Tom Select).
   * They keep the real <select> in the page and follow its change events. Select2 4 and
   * Chosen put their box after the <select>, Select2 3 before it (with id "s2id_<id>").
   */
  function enhancedWidget(select) {
    const candidates = [
      select.nextElementSibling,
      select.previousElementSibling,
      select.id ? document.getElementById(`s2id_${select.id}`) : null
    ];
    return candidates.find(el => el && el.matches(WIDGET.container) && OriginFillDom.isVisible(el)) || null;
  }

  /**
   * Whether a Select2 / Chosen list fetches its options as you type: the <select> holds no
   * more than a placeholder and the current value, or names its data source.
   */
  function loadsOptionsAsYouType(select) {
    if (select.matches('[data-ajax--url], [data-ajax-url], [data-url], [data-source], [data-remote]')) return true;
    return Array.from(select.options).filter(o => o.value !== '' && !o.disabled).length <= 1;
  }

  function widgetList(select, widget) {
    const isShown = (selector) => Array.from(document.querySelectorAll(selector)).some(el => OriginFillDom.isVisible(el));
    const searchBox = () => {
      // Multi-selects keep their search box inside the box itself
      const inline = widget.querySelector('.select2-search--inline .select2-search__field, .select2-search-field input, .chosen-choices input');
      if (inline && widget.matches('.select2-container--open, .select2-container-active, .chosen-with-drop')) return inline;
      return Array.from(document.querySelectorAll(WIDGET.search)).find(el => OriginFillDom.isVisible(el)) || null;
    };
    const list = {
      isMulti: () => !!select.multiple,
      has: (text) => Array.from(select.selectedOptions || []).some(o => Match.isSameText(o.textContent, text)),
      mark: () => (select.multiple ? String((select.selectedOptions || []).length) : select.value),
      async open() {
        if (searchBox() || isShown(WIDGET.result)) return;
        const opener = widget.querySelector(WIDGET.opener) || widget;
        OriginFillDom.scrollIntoView(opener);
        OriginFillDom.click(opener); // Opens on mousedown
        await OriginFillDom.waitFor(() => searchBox() || isShown(WIDGET.result), { timeout: 1500 });
        list.opened = !!searchBox() || isShown(WIDGET.result);
      },
      async search(text) {
        if (!searchBox()) await list.open();
        const box = searchBox();
        if (!box) return;
        OriginFillDom.focus(box);
        OriginFillDom.searchText(box, text); // Chosen searches on keyup
      },
      read() {
        const options = Array.from(document.querySelectorAll(WIDGET.result))
          .filter(el => OriginFillDom.isVisible(el) && el.getAttribute('aria-disabled') !== 'true' && !el.matches('.loading-results, .select2-results__message'))
          .map(el => ({ el, text: OriginFillDom.cleanLabel(OriginFillDom.getText(el)) }))
          .filter(o => o.text);
        return { options, state: isShown(WIDGET.busy) ? 'busy' : options.length === 0 && isShown(WIDGET.empty) ? 'empty' : '' };
      },
      shown: () => {
        const box = widget.querySelector(WIDGET.shown);
        return box ? OriginFillDom.cleanLabel(box.getAttribute('title') || OriginFillDom.getText(box)) : '';
      },
      confirm: (el) => {
        const box = searchBox();
        if (box && el.matches(WIDGET.highlighted)) OriginFillDom.pressKey(box, 'Enter'); // Picks the highlighted result
      },
      async close() {
        const box = searchBox();
        if (box) OriginFillDom.pressKey(box, 'Escape');
      }
    };
    return list;
  }

  /**
   * Fill a Select2 / Chosen list through its own search box.
   * @param {Object} field - Its element is the <select> holding the value
   * @param {HTMLElement} widget - The list's visible box
   * @param {string[]} candidates
   */
  async function fillWidgetList(field, widget, candidates, context = {}) {
    const list = widgetList(field.element, widget);
    const options = { fieldType: field.fieldType, place: context.place, allowOther: context.allowOther };
    const result = context.many && context.many.length
      ? await chooseMany(list, context.many, options)
      : await choose(list, candidates, options);
    if (!result.success && list.opened === false) result.note = 'The list did not open';
    return result.success ? result : { ...result, debug: OriginFillDom.sketch(widget, 3) };
  }

  // ─── Public API ────────────────────────────────────────────────
  return Object.freeze({
    CONTAINER: WIDGET.container,
    enhancedWidget,
    loadsOptionsAsYouType,
    hasSuggestions,
    isPickOnly,
    takesSeveral,
    comboValue,
    buttonValue,
    fillCombobox,
    fillListboxButton,
    fillWidgetList
  });
})();
