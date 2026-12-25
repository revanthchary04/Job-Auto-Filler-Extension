/**
 * OriginFill — Oracle Recruiting Lists
 * Oracle's application takes jobs, schools and skills one at a time: "Add Experience" opens a
 * form, the form's own button saves it, and the entry joins a list. This finds those lists, says
 * which of your entries they are missing, and works their buttons; the filler fills the form in
 * between. Nothing here moves the application on or submits it.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillOracle = (() => {
  'use strict';

  const Match = OriginFillFuzzyMatch;
  const { contains, yearsIn, says, isOther } = OriginFillEntries;

  // ─── The Lists ─────────────────────────────────────────────────

  // Oracle numbers its kinds of entries: 129 jobs, 106 schools, 134 skills. Some companies use a
  // timeline instead, with jobs on its left and schools on its right
  const KINDS = [
    { section: 'work', label: 'Work experience', path: 'workExperience', add: '[data-qa="add129"], #timeline-add-experience-button', side: 'left' },
    { section: 'education', label: 'Education', path: 'education', add: '[data-qa="add106"], #timeline-add-education-button', side: 'right' },
    { section: 'skills', label: 'Skills', path: 'skills', add: '[data-qa="add134"]' }
  ];
  const ADD_BUTTONS = KINDS.map(kind => kind.add).join(', ');

  const TIMELINE = '.timeline-container';
  const BOX = `.profile-item-container, ${TIMELINE}`;
  const FORM = '.profile-item-content, .standard-apply-flow-timeline-form';
  const TILE = '.apply-flow-profile-item-tile';
  const TITLE = '.apply-flow-profile-item-tile__summary-title, .beautiful-timeline-item__title';
  // "Acme Corp 07/2022 - Present"; a timeline keeps the dates for screen readers
  const SUBTITLE = '.apply-flow-profile-item-tile__summary-subtitle, .beautiful-timeline-item__subtitle';
  const PERIOD = '.beautiful-timeline-item__info .oj-helper-hidden-accessible';
  const PROBLEM = '.input-row__validation, .profile-item-errors';
  const PENCIL = '.apply-flow-profile-item-tile__edit-item-icon, .beautiful-timeline-item__edit-icon';
  const INCOMPLETE = '[data-profile-item-invalid="true"]';

  /**
   * The lists for jobs, schools and skills in the step on show.
   * @returns {Array<{ site: Object, section: string, label: string, path: string, add: HTMLElement, box: HTMLElement }>}
   */
  function findLists() {
    return KINDS.flatMap(kind => {
      const add = Array.from(document.querySelectorAll(kind.add)).find(button => OriginFillDom.isVisible(button.closest(BOX)));
      return add ? [{ ...kind, site: OriginFillOracle, add, box: add.closest(BOX) }] : [];
    });
  }

  const isTimeline = (list) => list.box.matches(TIMELINE);

  /** Whether the step can't be left without an entry in this list. */
  function isRequired(list) {
    const block = list.box.closest('.apply-flow-block, [role="region"]');
    return !!block && !!block.querySelector('.apply-flow-block__title--required');
  }

  /** The form of the entry being added or changed, or null. */
  function formOf(list) {
    const form = list.box.querySelector(FORM);
    if (!form || !form.querySelector('input, select, textarea')) return null;
    // Jobs and schools share the timeline's one form
    const isJob = !!form.querySelector('[name="employerName"], [name="jobTitle"], [name="currentJobFlag"]');
    if (isTimeline(list) && isJob !== (list.section === 'work')) return null;
    OriginFillFieldMapper.markSection(form, list.section);
    return form;
  }

  /** Whether an entry of the other kind is open: a timeline takes one at a time. */
  const isBusy = (list) => isTimeline(list) && !!list.box.querySelector(FORM) && !formOf(list);

  /** Whether a box is part of an entry's form: it goes with its list, not with the page. */
  const isInForm = (list, element) => !!element.closest(FORM) && !!element.closest(BOX);

  const wordsOn = (button) => OriginFillDom.cleanLabel(button ? button.textContent : '');

  /** What the button that adds an entry says: "Add Experience". */
  const addText = (list) => wordsOn(list.add);

  /** What the button that keeps the entry says: "Add Experience" too, or "Save" for a change. */
  const saveText = (list) => wordsOn(list.box.querySelector('.save-btn'));

  /** Whether the open form is for a new entry. */
  const isNew = (list) => Match.isSameText(saveText(list), addText(list));

  // ─── What a List Holds ─────────────────────────────────────────

  /**
   * The entries a list shows. The timeline hides them while a form is open.
   * @returns {Array<{ el: HTMLElement, title: string, place: string, years: string[], isOpen: boolean,
   *   isIncomplete: boolean }>} place: the company or school; isIncomplete: "Fields to fix: 2"
   */
  function tilesOf(list) {
    const found = list.box.querySelectorAll(isTimeline(list) ? `.beautiful-timeline__column--${list.side} .beautiful-timeline-item` : TILE);
    return Array.from(found).map(el => {
      const [title, subtitle, period] = [TITLE, SUBTITLE, PERIOD].map(part => OriginFillDom.getText(el.querySelector(part)));
      return {
        el,
        title,
        place: subtitle.replace(/\s*(\b\d{1,2}\/)?\b(19|20)\d{2}\b[^]*$/, ''),
        years: yearsIn(`${subtitle} ${period}`),
        isOpen: el.matches(`${TILE}--active`),
        isIncomplete: el.matches(INCOMPLETE) || !!el.querySelector(INCOMPLETE)
      };
    });
  }

  /**
   * How well the years a tile shows go with an entry's: 0 when they contradict it, more when the
   * last one is the year it ended in. Oracle leaves out a date without its month.
   */
  function fitOfYears(shown, start, end) {
    const own = [...yearsIn(start), ...yearsIn(end)];
    if (!shown.length || !own.length) return 1;
    if (!shown.every(year => own.includes(year))) return 0;
    return shown[shown.length - 1] === own[own.length - 1] ? 3 : 2;
  }

  /** How well a tile shows a job of the profile; 0 when it is another one. */
  function fitOfJob(tile, job) {
    const years = fitOfYears(tile.years, job.startDate, job.isCurrent ? '' : job.endDate);
    const sameTitle = !job.jobTitle || Match.isSameText(tile.title, job.jobTitle);
    // A timeline has no room for the company of a job that was over in a few months
    const samePlace = !job.company || contains(tile.place, job.company) || contains(job.company, tile.place) || (!tile.place && years > 1);
    return sameTitle && samePlace ? years : 0;
  }

  /** How well a tile shows a school of the profile; 0 when it is another one. */
  function fitOfSchool({ title, place, years: shown, degree }, school) {
    const years = fitOfYears(shown, school.startYear, school.endYear);
    if (!years || (degree && school.degree && !says(degree, 'degree', school.degree))) return 0;
    const sameSchool = !school.institution || contains(place, school.institution) || says(place, 'institution', school.institution);
    const sameSubject = says(title, 'fieldOfStudy', school.fieldOfStudy) || says(title, 'degree', school.degree);
    if (sameSchool) return sameSubject ? 10 + years : years > 1 ? 5 : 0;
    // A college the form doesn't have is in the list as "Other"
    return sameSubject && (!place || isOther(place)) ? years : 0;
  }

  const fitOf = (entry, tile) => (entry.section === 'work' ? fitOfJob(tile, entry.data) : fitOfSchool(tile, entry.data));

  /** @type {Map<string, string>} The degree of entries that were looked into, by what their tile says */
  const _degrees = new Map();

  /** The tiles of a list, except the one that is open, with what is known about them. */
  function closedTiles(list) {
    const seen = {};
    return tilesOf(list).filter(tile => !tile.isOpen).map(tile => {
      const text = `${window.location.pathname}|${list.section}|${tile.title}|${tile.place}|${tile.years.join()}`;
      seen[text] = (seen[text] || 0) + 1;
      const key = `${text}|${seen[text]}`;
      return { ...tile, key, degree: _degrees.get(key) || '' };
    });
  }

  /**
   * A list beside the profile.
   * @returns {{ shown: Object[], left: Object[], doubtful: Object[], others: Object[] }} See
   *   OriginFillEntries.pairUp()
   */
  function compare(list, profile) {
    const entries = OriginFillEntries.entriesOf(list.section, profile);
    const tiles = closedTiles(list);
    return list.section === 'skills' ? OriginFillEntries.pairSkills(entries, tiles) : OriginFillEntries.pairUp(entries, tiles, fitOf);
  }

  /** The profile's entry that was opened for a change, or null when it isn't one of the profile's. */
  function openedEntry(list, profile) {
    const open = tilesOf(list).find(tile => tile.isOpen);
    const [best] = open ? OriginFillEntries.entriesOf(list.section, profile).map(entry => ({ entry, fit: list.section === 'skills' ? Number(says(open.title, 'skills', entry.name)) : fitOf(entry, open) }))
      .filter(({ fit }) => fit > 0).sort((a, b) => b.fit - a.fit) : [];
    return best ? best.entry : null;
  }

  // ─── Its Buttons ───────────────────────────────────────────────

  const dialogs = () => Array.from(document.querySelectorAll('dialog, [role="dialog"], [role="alertdialog"]')).filter(OriginFillDom.isVisible);

  /**
   * Close a hint the site shows before the form ("Check the graduated box if…"): one that came up
   * now, asks nothing and has an OK button.
   */
  function closeHint(before) {
    const hint = dialogs().find(dialog => !before.has(dialog) && !dialog.querySelector('input:not([type="hidden"]), select, textarea'));
    if (!hint) return;
    before.add(hint);
    const buttons = Array.from(hint.querySelectorAll('button, [role="button"]')).filter(OriginFillDom.isVisible);
    const reading = (words) => buttons.find(button => words.test(wordsOn(button) || button.getAttribute('aria-label') || ''));
    const button = reading(/^(ok|okay|got\s+it|i\s+understand)$/i) || reading(/^(close|dismiss|[×✕x])$/i);
    if (button) OriginFillDom.click(button);
  }

  /**
   * Open the form for a new entry, or for one in the list.
   * @param {Object} list
   * @param {Object} [tile] - From compare()
   * @returns {Promise<HTMLElement|null>}
   */
  async function open(list, tile) {
    if (!list.add.isConnected) Object.assign(list, findLists().find(other => other.section === list.section)); // Drawn again
    const before = new Set(dialogs());
    if (tile) tile.el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); // A timeline draws the pencil then
    const button = await OriginFillDom.waitFor(() => {
      const found = tile ? tile.el.querySelector(PENCIL) : list.add;
      return found && !found.disabled && (tile || OriginFillDom.isVisible(found)) ? found : null;
    }, { timeout: 2000 });
    if (!button) return null;
    OriginFillDom.scrollIntoView(button);
    OriginFillDom.click(button);
    const form = await OriginFillDom.waitFor(() => {
      closeHint(before);
      return formOf(list);
    }, { timeout: OriginFillTiming.SECTION_ADD_TIMEOUT });
    if (!form) return null;

    let count = 0;
    await OriginFillDom.waitFor(() => { // Its boxes are drawn one by one
      const last = count;
      count = form.querySelectorAll('input, select, textarea').length;
      return count === last;
    }, { timeout: 1500, interval: 100 });
    return form;
  }

  /** What the page says is wrong with the entry. */
  function problemOf(list) {
    const messages = Array.from(list.box.querySelectorAll(PROBLEM)).filter(OriginFillDom.isVisible).map(OriginFillDom.getText).filter(Boolean);
    const notice = document.querySelector('.notifications--active .notifications__item-message');
    return [...new Set(messages)].join(' ') || (notice ? OriginFillDom.getText(notice) : '');
  }

  /**
   * Keep the entry: Oracle checks it, closes the form and shows it in the list. It can turn an
   * entry down without a word when "Current Job" was ticked just before, and take it as it is a
   * moment later.
   * @returns {Promise<{ saved: boolean, problem: string }>}
   */
  async function save(list) {
    for (let press = 1; press <= 2; press++) {
      const button = list.box.querySelector('.save-btn');
      if (!button || button.disabled) return { saved: false, problem: problemOf(list) };
      OriginFillDom.click(button);
      let idle = 0;
      const outcome = await OriginFillDom.waitFor(() => {
        if (!formOf(list)) return 'saved';
        idle = button.disabled ? 0 : idle + 1; // Off while Oracle checks the entry
        return idle >= (problemOf(list) ? 10 : press === 1 ? 20 : 50) ? 'refused' : null;
      }, { timeout: 20000, interval: 50 });
      if (outcome === 'saved') return { saved: true, problem: '' };
      if (problemOf(list)) break;
    }
    return { saved: false, problem: problemOf(list) };
  }

  /** Close the entry's form without keeping what's in it. */
  async function cancel(list) {
    const button = list.box.querySelector('.cancel-btn');
    if (button) OriginFillDom.click(button);
    return !!(await OriginFillDom.waitFor(() => !formOf(list), { timeout: 2000 }));
  }

  /**
   * Find out which of your schools an entry is when its tile could be several of them
   * ("Computer Applications, Other"): open it, read its degree, and close it as it was.
   */
  async function lookInto(list, profile) {
    if (list.section !== 'education' || isTimeline(list) || formOf(list)) return;
    _degrees.clear();
    if (compare(list, profile).doubtful.length === 0) return;
    const entries = OriginFillEntries.entriesOf(list.section, profile);
    for (const tile of closedTiles(list)) {
      if (tile.degree || entries.filter(entry => fitOf(entry, tile) > 0 && fitOf(entry, tile) < 5).length < 2) continue;
      const form = await open(list, tile);
      if (!form) return;
      const field = OriginFillGeneric.getFields({ root: form, profile }).find(({ fieldType }) => fieldType === 'degree');
      const degree = field && await OriginFillDom.waitFor(() => OriginFillGeneric.readValue(field), { timeout: 1500 });
      if (degree) _degrees.set(tile.key, String(degree));
      if (!(await cancel(list))) return;
    }
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    ADD_BUTTONS,
    findLists,
    isTimeline,
    isRequired,
    formOf,
    isBusy,
    isInForm,
    isNew,
    addText,
    saveText,
    compare,
    openedEntry,
    lookInto,
    open,
    fieldsIn: (list, form, profile) => OriginFillGeneric.getFields({ root: form, profile }),
    save,
    cancel
  });
})();
