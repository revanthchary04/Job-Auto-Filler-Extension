/**
 * OriginFill — Room for One
 * Some pages have room for one job or school, and only you can press what saves it: the boxes come
 * back empty for the next one, here or on a new page. This remembers which of yours went in at an
 * address, so the next fill puts in the one after it, and lets you say which one goes in.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillTurns = (() => {
  'use strict';

  const Entries = OriginFillEntries;

  const PLACES = Object.freeze({ work: 'company', education: 'institution' });
  const MORE = Object.freeze({ work: 'moreWork', education: 'moreEducation' }); // "Add another one? Yes / No"
  // "Current company", "Highest degree": a question about one of them, not a form for each
  const ABOUT_ONE = /\b(?:current(?:ly)?|present|latest|last|recent|highest)\b/i;

  /** What went in at each address: { [href]: { [section]: { last, taken, isSaved } } } */
  const _memory = new Map();

  /** The forms with room for one on the page now: { [section]: { entries, fields, turn } } */
  let _forms = {};

  /** Which entry goes in during the fill that is running */
  let _planned = {};

  const NAMES = ['firstName', 'lastName', 'fullName', 'email'];

  const here = () => window.location.href;
  const keyOf = (entry) => [entry.place, ...entry.titles, entry.start].join('|').toLowerCase();

  function recall(section) {
    const page = _memory.get(here()) || {};
    return page[section] || { last: null, taken: [], isSaved: false };
  }

  function remember(section, turn) {
    _memory.set(here(), { ..._memory.get(here()), [section]: turn });
  }

  /**
   * The boxes for a job or a school when the page has room for one only: a name and at least two
   * more things about it, and nothing that adds another.
   */
  function findForm(section, fields, profile) {
    const entries = Entries.entriesOf(section, profile);
    const addsMore = (field) => (field.control === 'entries' && field.section === section) || field.fieldType === MORE[section];
    if (entries.length < 2 || fields.some(addsMore)) return null;
    const own = fields.filter(field => field.section === section && field.fieldType && Number.isInteger(field.index) && !field.ignore);
    const kinds = new Set(own.map(field => field.fieldType));
    if (!kinds.has(PLACES[section]) || kinds.size < 3 || own.some(field => field.index !== 0)) return null; // "Education 2" says which one it is
    return own.some(field => field.isNamed || (ABOUT_ONE.test(field.label || '') && field.fieldType !== 'isCurrent')) ? null : { entries, fields: own };
  }

  /** Which entry a form is for: the one it holds, or the first that didn't go in here yet. */
  function nextTurn(section, { entries, fields }) {
    const memory = recall(section);
    const last = entries.findIndex(entry => keyOf(entry) === memory.last);
    const next = (taken) => {
      const free = entries.findIndex(entry => !taken.includes(keyOf(entry)));
      return free < 0 ? entries.length : free;
    };

    const fits = Entries.fitsOf(section, fields, entries);
    if (fits) {
      const best = Math.max(...fits);
      if (best > 0) return last >= 0 && fits[last] === best ? last : fits.indexOf(best);
      return last >= 0 ? last : next(memory.taken);
    }
    if (last >= 0 && !memory.isSaved) return last; // Emptied without anything pressed
    const taken = last >= 0 ? [...new Set([...memory.taken, memory.last])] : memory.taken;
    remember(section, { last: null, taken, isSaved: false });
    return next(taken);
  }

  /**
   * A new fill starts.
   * @param {{ section: string, index: number }} [turn] - The entry the person picked
   */
  function begin(turn) {
    _planned = turn ? { [turn.section]: turn.index } : {};
    _forms = {};
  }

  /**
   * Point the boxes of each form with room for one at the entry whose turn it is.
   * @param {Object[]} fields - As the adapter found them; their `index` is changed
   * @param {Object} profile
   * @returns {Object[]} The same fields
   */
  function assign(fields, profile) {
    // Saving a school doesn't empty your name: this is another application
    const names = fields.filter(field => NAMES.includes(field.fieldType));
    if (Object.keys(_planned).length === 0 && names.length > 0 && names.every(field => !OriginFillGeneric.readValue(field))) _memory.delete(here());

    const found = {};
    Object.keys(PLACES).forEach(section => {
      const form = findForm(section, fields, profile);
      if (!form) return;
      if (!(section in _planned)) _planned[section] = nextTurn(section, form);
      const turn = _planned[section];
      found[section] = { ...form, turn };
      form.fields.forEach(field => {
        field.index = turn;
        if (turn >= form.entries.length) field.ignore = true; // All of them went in
      });
    });
    _forms = found;
    return fields;
  }

  const isIn = (section, field) => !!_forms[section] && _forms[section].fields.some(({ element }) => element === field.element);

  /** After a fill: note what each form holds now. */
  function settle() {
    Object.entries(_forms).forEach(([section, { entries, fields, turn }]) => {
      const entry = entries[turn];
      if (!entry || !Entries.fitsOf(section, fields.filter(field => field.element.isConnected), entries)) return;
      remember(section, { ...recall(section), last: keyOf(entry), isSaved: false });
    });
  }

  /** Whether there is a form here that every entry went in already. */
  const isDone = () => Object.values(_forms).some(({ turn, entries }) => turn >= entries.length);

  const PRESSED = 'button, a, [role="button"], input[type="submit"], input[type="button"], input[type="image"]';
  const SAVES = /\b(?:save|next|continue|add|submit|done|ok|update|proceed|finish|confirm|apply)\b|^\W*\+\W*$/i;
  const LEAVES = /\b(?:back|cancel|previous|prev|close|discard|clear|reset|delete|remove|start\s+over|upload|browse|choose|select|menu|home)\b/i;

  /** Whether pressing this may have saved what is in the boxes. A link to another page only when it says so. */
  function maySave(el) {
    const words = OriginFillDom.getText(el) || el.getAttribute('aria-label') || el.title || el.value || '';
    if (SAVES.test(words)) return true;
    return !LEAVES.test(words) && !(el.tagName === 'A' && /^[^#]/.test(el.getAttribute('href') || '') && !/^javascript:/i.test(el.getAttribute('href')));
  }

  /**
   * The person pressed something on the page: boxes that are empty after it were saved.
   * @param {Element[]} path - What was pressed, from the inside out
   * @param {string} type - 'click', or 'keydown' for Enter in a text box
   * @returns {boolean} Whether that changes anything
   */
  function notePress(path, type) {
    const page = _memory.get(here());
    if (!page || !Object.values(page).some(turn => turn.last && !turn.isSaved)) return false;
    const pressed = type === 'click' ? path.find(el => el.matches(PRESSED)) : path[0];
    if (!pressed || !(type === 'click' ? maySave(pressed) : pressed.tagName === 'INPUT')) return false;
    Object.values(page).forEach(turn => { turn.isSaved = !!turn.last; });
    return true;
  }

  /**
   * For the report: each form with room for one, what is in it, and what else could be.
   * @returns {Array<{ section: string, turn: number, entries: Array<{ name: string, isIn: boolean }> }>}
   */
  function describe() {
    const isBefore = (a, b) => !!(a.fields[0].element.compareDocumentPosition(b.fields[0].element) & Node.DOCUMENT_POSITION_FOLLOWING); // eslint-disable-line no-bitwise
    return Object.entries(_forms).sort(([, a], [, b]) => (isBefore(a, b) ? -1 : 1)).map(([section, { entries, turn }]) => {
      const { taken } = recall(section);
      return { section, turn, entries: entries.map(entry => ({ name: entry.name, isIn: taken.includes(keyOf(entry)) })) };
    });
  }

  /** What to remember for this address when the page is left, or null. */
  const toKeep = () => _memory.get(here()) || null;

  /**
   * Take up what was remembered for this address when it was left.
   * @param {Object|null} page - From toKeep()
   */
  function resume(page) {
    if (!page || _memory.has(here())) return;
    const turns = Object.keys(PLACES).filter(section => page[section]).map(section => {
      const { last = null, taken = [], isSaved = false } = page[section];
      return [section, { last, taken: [...taken], isSaved }];
    });
    _memory.set(here(), Object.fromEntries(turns));
  }

  /** The application was sent: the next one starts with the first job and school again. */
  const forget = () => _memory.clear();

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({ begin, assign, isIn, isDone, settle, notePress, describe, toKeep, resume, forget });
})();
