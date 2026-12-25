/**
 * OriginFill — Entries Added One at a Time
 * Most forms have room for one job or school, or none, and a button for the next: "Add another",
 * "+ Add", "Add Education". This finds those buttons, says which of your entries the form is
 * missing, and works them; the filler fills what opens. Forms do it in one of three ways: a new
 * block of boxes joins the page, a small form opens that has a "Save" of its own, or the boxes
 * stay and the button moves what you typed into a list. Buttons that move the application on or
 * send it are never pressed.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillEntries = (() => {
  'use strict';

  const Match = OriginFillFuzzyMatch;
  const Mapper = OriginFillFieldMapper;
  const Dom = OriginFillDom;

  const { parentOf } = Dom;
  /** Whether a box holds an element, also through web components. */
  const holds = (box, el) => {
    for (let node = el; node; node = parentOf(node)) if (node === box) return true;
    return false;
  };

  // ─── Your Entries ──────────────────────────────────────────────

  /**
   * The entries a profile has for a list.
   * @param {string} section - 'work', 'education' or 'skills'
   * @param {Object} profile
   * @returns {Array<{ index: number, section: string, name: string, short: string, place: string,
   *   titles: string[], start: string, end: string, data: Object|string }>}
   */
  function entriesOf(section, profile) {
    const text = (value) => String(value || '').trim();
    const joined = (...parts) => parts.map(text).filter(Boolean).join(', ');
    switch (section) {
      case 'work':
        return Mapper.getWorkEntries(profile).map((job, index) => ({
          index, section, data: job, place: text(job.company), titles: [text(job.jobTitle)].filter(Boolean),
          name: joined(job.jobTitle, job.company), short: joined(job.company || job.jobTitle),
          start: text(job.startDate), end: job.isCurrent ? '' : text(job.endDate)
        }));
      case 'education':
        return Mapper.getEducationEntries(profile).map((school, index) => ({
          index, section, data: school, place: text(school.institution), titles: [text(school.fieldOfStudy), text(school.degree)].filter(Boolean),
          name: joined(school.degree, school.fieldOfStudy, school.institution), short: joined(school.institution || school.degree || school.fieldOfStudy),
          start: text(school.startYear), end: text(school.endYear)
        }));
      default: {
        const skills = [...new Set([].concat(Mapper.resolveFieldValue(profile, 'skills') || []).map(text).filter(Boolean))];
        return skills.map((skill, index) => ({ index, section, data: skill, place: '', titles: [skill], name: skill, short: skill, start: '', end: '' }));
      }
    }
  }

  // ─── What a List Holds Already ─────────────────────────────────

  const contains = (text, part) => !!Match.normalize(part) && ` ${Match.normalize(text)} `.includes(` ${Match.normalize(part)} `);
  const yearsIn = (text) => String(text || '').match(/\b(19|20)\d{2}\b/g) || [];
  const says = (text, fieldType, value) => !!value &&
    !!Match.pickOption([{ text }], Mapper.getValueAliases(fieldType, value).map(String), { fieldType });
  const isOther = (text) => Match.otherOptionScore(text) > 0;

  // Words in the names of half of all companies, colleges and jobs
  const COMMON_WORDS = new Set(('the of and for in at a an pvt private ltd limited inc llc llp corp corporation co company gmbh plc group india technologies technology tech solutions ' +
    'services systems software labs consulting university college institute institution school engineering science sciences arts commerce management studies degree junior senior high ' +
    'public government govt national international bachelor bachelors master masters intern internship engineer developer manager analyst associate executive other').split(' '));

  /** Whether two names can stand for one company, college or subject: "TCS", "Numpy Labs Pvt Ltd". */
  function sharesName(a, b) {
    const wordsOf = (text) => Match.normalize(text).split(' ').filter(Boolean);
    const telling = (text) => wordsOf(text).filter(word => word.length > 1 && !/^\d+$/.test(word) && !COMMON_WORDS.has(word));
    const [first, second] = [telling(a), telling(b)];
    if (first.some(word => second.includes(word))) return true;
    const [x, y] = [first, second].map(words => words.join(''));
    if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return true;
    const initials = (text) => wordsOf(text).filter(word => !/^(of|and|the|for|in|at)$/.test(word)).map(word => word[0]).join('');
    return [[a, b], [b, a]].some(([short, long]) => initials(long).length > 1 && wordsOf(short).includes(initials(long)));
  }

  /** Whether an entry of the list that isn't in the profile may be one that is, in other words. */
  function couldBe(tile, entry) {
    if (tile.at !== undefined) return tile.at === entry.index; // A tab called "2": all it says is which one it is
    const [shown, own] = [tile.years, [...yearsIn(entry.start), ...yearsIn(entry.end)]];
    if (shown.length && own.length) {
      const [from, until] = [own[0], entry.end ? own[own.length - 1] : '9999'];
      if (shown[shown.length - 1] < from || shown[0] > until) return false;
      if (shown.length > 1 && own.length > 1 && shown.every((year, i) => year === own[i])) return true;
    }
    if (tile.place && entry.place && !isOther(tile.place)) return sharesName(tile.place, entry.place);
    return !tile.title || entry.titles.length === 0 || entry.titles.some(title => sharesName(tile.title, title));
  }

  /**
   * Your entries beside the ones a list shows, best fits first.
   * @param {Object[]} entries - From entriesOf()
   * @param {Array<{ el: HTMLElement, title: string, place: string, years: string[] }>} tiles
   * @param {(entry: Object, tile: Object) => number} fitOf - 0 when they are different ones
   * @returns {{ shown: Object[], left: Object[], doubtful: Object[], others: Object[] }} `shown`
   *   entries come with their `tile`; `doubtful` ones may be there in other words, or are one of
   *   two that look the same; `others` are tiles that aren't from the profile (added by hand, or
   *   read from a résumé)
   */
  function pairUp(entries, tiles, fitOf) {
    const pairs = entries.flatMap(entry => tiles.map(tile => ({ entry, tile, fit: fitOf(entry, tile) }))).filter(pair => pair.fit > 0)
      .sort((a, b) => b.fit - a.fit || a.entry.index - b.entry.index);
    const tileOf = new Map();
    const taken = new Map(); // tile → its pair
    pairs.forEach(pair => {
      if (tileOf.has(pair.entry) || taken.has(pair.tile)) return;
      tileOf.set(pair.entry, pair.tile);
      taken.set(pair.tile, pair);
    });
    const others = tiles.filter(tile => !taken.has(tile));
    const isDoubtful = (entry) => others.some(tile => couldBe(tile, entry)) ||
      pairs.some(pair => pair.entry === entry && taken.has(pair.tile) && taken.get(pair.tile).fit === pair.fit);
    const rest = entries.filter(entry => !tileOf.has(entry));
    return {
      shown: entries.filter(entry => tileOf.has(entry)).map(entry => ({ ...entry, tile: tileOf.get(entry) })),
      left: rest.filter(entry => !isDoubtful(entry)),
      doubtful: rest.filter(isDoubtful),
      others
    };
  }

  /** Skills beside a list of them: one entry can hold several ("HTML, CSS, JavaScript"). */
  function pairSkills(entries, tiles) {
    const partsOf = (tile) => String(tile.title).split(/\s*[,;|•\n]\s*/).filter(Boolean);
    const tileFor = (entry) => tiles.find(tile => partsOf(tile).some(part => says(part, 'skills', entry.name)));
    const shown = entries.filter(tileFor).map(entry => ({ ...entry, tile: tileFor(entry) }));
    return { shown, left: entries.filter(entry => !tileFor(entry)), doubtful: [], others: tiles.filter(tile => !shown.some(entry => entry.tile === tile)) };
  }

  // ─── The Buttons That Add ──────────────────────────────────────

  const LISTS = Object.freeze({
    work: { label: 'Work experience', path: 'workExperience', keys: ['company', 'jobTitle'],
      noun: /\b(work|jobs?|employments?|employers?|experiences?|careers?|positions?|compan(y|ies)|occupations?|internships?|roles?)\b/i, first: /\b(work|employments?|employers?|experiences?|jobs?)\b/i },
    education: { label: 'Education', path: 'education', keys: ['institution', 'degree', 'fieldOfStudy'],
      noun: /\b(education(al)?|schools?|colleges?|universit(y|ies)|institut(e|ion)s?|degrees?|qualifications?|academics?)\b/i, first: /\b(education(al)?|qualifications?)\b/i },
    skills: { label: 'Skills', path: 'skills', keys: ['skills'], noun: /\bskills?\b/i, first: /\bskills?\b/i }
  });

  const BUTTONS = 'button, a, [role="button"], input[type="button"], input[type="submit"]';
  // Some sites draw their buttons with plain elements
  const ADDERS = `${BUTTONS}, [class*="add" i]:not(input):not(select):not(textarea):not(form), [id*="add" i]:not(input):not(select):not(textarea):not(form)`;
  const ADDS = /^\W*(?:add|insert)\b(?!\s+to\b)|^\W*(?:new|create)\s+(?:(?:an?|work|job)\s+)?(?:education|experience|employment|entry|record|row)\b/i;
  const PLAIN_ADD = /^\W*(?:add|insert|new|create)(?:\s+(?:more|another|new|an?|one|the|your|item|entry|entries|row|section|record|block|details?|other))*\W*$/i;
  const PLUS = /^\s*[+＋➕⊕]\s*$/;
  const OTHER_THINGS = new RegExp(`\\b(${['files?', 'documents?', 'attachments?', 'resumes?', 'résumés?', 'cvs?', 'covers?', 'letters?', 'photos?', 'pictures?', 'images?', 'avatars?', 'videos?', 'notes?', 'comments?',
    'messages?', 'links?', 'urls?', 'websites?', 'profiles?', 'favou?rites?', 'cart', 'basket', 'calendar', 'contacts?', 'references?', 'referees?', 'referrals?', 'family', 'dependents?', 'nominees?', 'emergency', 'address(?:es)?',
    'phones?', 'numbers?', 'e-?mails?', 'languages?', 'certificat\\w*', 'licen[cs]es?', 'projects?', 'publications?', 'patents?', 'awards?', 'achievements?', 'honou?rs?', 'scores?', 'hobb\\w*', 'interests?', 'social',
    'alerts?', 'filters?', 'questions?', 'answers?', 'signatures?', 'accounts?', 'cards?', 'payments?', 'guests?', 'members?', 'users?', 'locations?', 'preferences?', 'preferred', 'bullets?', 'descriptions?',
    'responsibilit\\w*', 'dut(?:y|ies)', 'salary', 'bonus', 'allowances?', 'visas?', 'passports?', 'reasons?', 'samples?', 'authori[sz]\\w*', 'permits?', 'shifts?', 'hours', 'extension', 'tags?', 'keywords?'].join('|')})\\b`, 'i');
  // Headings of other parts of a form: what stands under them isn't your work or education
  const OTHER_PART = /^\W*(personal|contact|address|documents?|attachments?|uploads?|projects?|publications?|patents?|awards?|achievements?|training|courses?|additional|other|summary|about|questions?|disclosures?|voluntary|social|hobb|interests?|volunteer|memberships?|military|preferences?|availability|declarations?|consent|signature|responsibilit|key\s)/i;

  /** Everything a button says: its text, its name for screen readers, its tooltip. */
  const wordsOf = (el) => [Dom.getText(el) || (el.matches('input') ? el.value : ''), el.getAttribute('aria-label'), el.getAttribute('title')]
    .map(text => String(text || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const saysAny = (el, pattern) => wordsOf(el).some(text => pattern.test(text));

  const isUsable = (el) => !!el && el.isConnected && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && Dom.isVisible(el);
  /** Pressed again, a button whose part of the page is open closes it. */
  const isUnfolded = (el) => el.getAttribute('aria-expanded') === 'true';
  /** A link to another page isn't pressed. */
  const leadsAway = (el) => {
    const link = el.closest('a[href]');
    return !!link && !/^\s*(#|javascript:|$)/i.test(link.getAttribute('href'));
  };

  /**
   * The buttons that add a job, a school or a skill, in the order of the page.
   * @param {{ resting?: boolean }} [options] - Those that are switched off or hidden instead, as
   *   they are on many pages while an entry is open
   */
  function findAdds({ resting = false } = {}) {
    const found = [];
    Dom.deepQueryAll(document, ADDERS).forEach(el => {
      const isButton = el.matches(BUTTONS);
      if (!isButton && el.childElementCount > 3) return;
      const text = (el.textContent || '').trim();
      if (text.length > 90 || !/\b(add|insert|new|create)\b|[+＋➕⊕]/i.test(`${text} ${el.value || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`)) return;
      if (el.matches('input[type="submit"]') || (isUsable(el) && !isUnfolded(el)) === resting || leadsAway(el)) return;
      if (resting && !isButton) return;
      if (!isButton && window.getComputedStyle(el).cursor !== 'pointer' && !el.hasAttribute('onclick')) return;
      if (el.closest('#originfill-panel-host, [role="listbox"], [role="option"], [role="menu"], .select2-container') || OriginFillGeneric.isOutsideForm(el)) return;
      const section = whatItAdds(el);
      if (section) found.push({ add: el, section });
    });
    // <div class="add-row"><button>Add</button></div>: the button counts, not the box around it
    return found.filter(({ add }) => !found.some(other => other.add !== add && holds(add, other.add)));
  }

  /** What a button adds: 'work', 'education', 'skills' or null. */
  function whatItAdds(el) {
    const texts = wordsOf(el);
    const isPlain = (text) => PLAIN_ADD.test(text) || PLUS.test(text);
    if (!texts.some(text => ADDS.test(text) || isPlain(text))) return null;
    const all = texts.join(' ').slice(0, 250);
    if (OTHER_THINGS.test(all)) return null;
    const named = Object.keys(LISTS).filter(section => LISTS[section].noun.test(all));
    if (named.length === 1) return named[0];
    return named.length > 1 || texts.every(isPlain) ? sectionAround(el) : null;
  }

  const HEADING = 'h1, h2, h3, h4, h5, h6, legend, [role="heading"]';
  const TITLE = `${HEADING}, label, strong, b, dt`;

  /** What the part of the form around a button is about, going by its name or the nearest title above. */
  function sectionAround(button) {
    const known = (text) => (Mapper.sectionFromText(text) || {}).section;
    const answer = (section) => (section in LISTS ? section : null);
    for (let node = button, depth = 0; node && node !== document.body && depth < 8; node = parentOf(node), depth++) {
      if (depth > 0) {
        const labelledBy = (node.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => (document.getElementById(id) || {}).textContent || '').join(' ');
        const section = known(node.getAttribute('aria-label') || labelledBy) || Mapper.sectionFromMarkup(node);
        if (section) return answer(section);
      }
      for (let above = node.previousElementSibling, i = 0; above && i < 15; above = above.previousElementSibling, i++) {
        if (!Dom.isVisible(above)) continue;
        const titles = above.matches(TITLE) ? [above] : Array.from(above.querySelectorAll(HEADING));
        const texts = titles.map(Dom.getText).reverse();
        if (titles.length === 0 && !above.querySelector(CONTROLS)) texts.push(Dom.getText(above));
        for (const text of texts.filter(t => t && t.length <= 60)) {
          const section = known(text);
          if (section) return answer(section);
          if (OTHER_PART.test(text)) return null;
        }
      }
    }
    return null;
  }

  // ─── The Lists ─────────────────────────────────────────────────

  const CONTROLS = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea, [contenteditable="true"], [role="combobox"]:not(input)';
  const PERSONAL = 'input[type="email"], input[type="tel"], input[type="file"], input[type="password"]';

  /**
   * The part of the page that belongs to a list: the largest box around its button without
   * another list's button or the rest of the form.
   */
  function boxOf(add, others) {
    let box = null;
    for (let up = parentOf(add), depth = 0; up && depth < 8 && !up.matches('form, main, body, html'); up = parentOf(up), depth++) {
      if (others.some(other => holds(up, other)) || Dom.deepQueryAll(up, PERSONAL).length) break;
      box = up;
    }
    return box;
  }

  /** The button for each kind of entry: "Add work experience" before "Add internship". */
  function listsOf(adds) {
    return Object.keys(LISTS).flatMap(section => {
      const own = adds.filter(found => found.section === section);
      // "New experience" can also be the name of an empty entry that is folded up
      const rank = ({ add }) => 2 * !add.hasAttribute('aria-expanded') + (saysAny(add, LISTS[section].first) || !saysAny(add, LISTS[section].noun));
      const [best] = [...own].sort((a, b) => rank(b) - rank(a));
      if (!best) return [];
      const { label, path } = LISTS[section];
      return [{ site: api, section, label, path, add: best.add, box: boxOf(best.add, adds.filter(other => other.section !== section).map(other => other.add)) }];
    });
  }

  /**
   * The lists for jobs, schools and skills that take their entries one at a time. Boxes already
   * on show for some of them get the entry they are for.
   * @param {Object[]} fields - The fields of the page, in order
   * @param {Object|null} profile
   */
  function findLists(fields, profile) {
    const lists = listsOf(findAdds());
    return lists.concat(listsBehind(fields, lists)).filter(list => {
      list.blocks = blocksOf(list, fields);
      // A list to pick several skills from beside "Add a skill"
      if (list.section === 'skills' && list.blocks.some(block => block.fields.some(field => field.fieldType === 'skills' && takesSeveral(field)))) return false;
      takeOpenForm(list, profile);
      assignBlocks(list, profile);
      return true;
    });
  }

  /** The smallest box around some fields that has a "Save" and a "Cancel" of its own. */
  function entryForm(elements) {
    for (let box = commonBox(elements), depth = 0; box && box !== document.body && depth < 8; box = parentOf(box), depth++) {
      if (Dom.deepQueryAll(box, PERSONAL).length) return null;
      const keep = keepButton(Dom.deepQueryAll(box, BUTTONS).filter(isUsable), { needsCancel: true });
      if (keep) return { box, keep };
      if (box.matches('form')) return null;
    }
    return null;
  }

  /**
   * The lists whose button is switched off, hidden or gone because the person has an entry open.
   * Its "Save" belongs to the entry, not to the page, when the button rests somewhere, the form
   * is a pop-up, or the page has a button of its own to go on.
   */
  function listsBehind(fields, lists) {
    const missing = Object.keys(LISTS).filter(section => !lists.some(list => list.section === section));
    let resting = null;
    return missing.flatMap(section => {
      const own = fields.filter(field => LISTS[section].keys.includes(field.fieldType) && (!field.section || field.section === section) && !NAMES_ITSELF.test(field.label));
      if (own.length === 0 || new Set(own.map(field => field.fieldType)).size < own.length) return [];
      const form = entryForm(own.map(field => field.element));
      if (!form) return [];
      resting = resting || findAdds({ resting: true });
      const [rests] = resting.filter(found => found.section === section);
      const goesOn = (el) => !holds(form.box, el) && (el.matches('[type="submit"]') || saysAny(el, MOVES_ON));
      if (!rests && !form.box.closest(DIALOG) && !onShow(BUTTONS).some(goesOn)) return [];
      const add = rests ? rests.add : form.keep;
      const { label, path } = LISTS[section];
      return [{ site: api, section, label, path, add, standsIn: !rests, box: boxOf(add, lists.map(list => list.add)), around: form.box }];
    });
  }

  const takesSeveral = ({ control, element }) => ['textarea', 'richtext', 'checkboxGroup', 'ariaCheckbox'].includes(control) ||
    (control === 'select' && element.multiple) || (control === 'combobox' && OriginFillLists.takesSeveral(element)) || (control === 'text' && OriginFillTags.isTagBox(element));

  // eslint-disable-next-line no-bitwise
  const precedes = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  function commonBox(elements) {
    let box = parentOf(elements[0]);
    while (box && !elements.every(el => holds(box, el))) box = parentOf(box);
    return box;
  }

  // What opens a part of the page again, not a drop-down
  const FOLDED = '[aria-expanded="false"]:not([aria-haspopup]):not([role="combobox"]):not(input)';

  // "Current employer" beside a list of jobs is a question of its own
  const NAMES_ITSELF = /\b(current|present|latest|last|recent|previous|former|highest)\b/i;

  /**
   * The entries a list has open, each a block of boxes.
   * @returns {Array<{ el: HTMLElement|null, fields: Object[] }>}
   */
  function blocksOf(list, fields) {
    const { keys } = LISTS[list.section];
    const isKey = (field) => keys.includes(field.fieldType);
    let own = list.box ? fields.filter(field => holds(list.box, field.element) && (!field.section || field.section === list.section || isKey(field))) : [];
    const isInside = own.some(isKey);
    if (!isInside) {
      own = fields.filter(field => isKey(field) && field.section === list.section && !NAMES_ITSELF.test(field.label) && precedes(field.element, list.add));
    }
    const groups = keys.map(key => own.filter(field => field.fieldType === key)).filter(group => group.length);
    if (groups.length === 0) return [];
    const firsts = groups.reduce((least, group) => (group.length < least.length ? group : least));
    if (!isInside && list.section !== 'skills') return firsts.map(field => ({ el: null, fields: [field] }));
    if (!isInside) {
      // "Skill" and "Years of experience" in each row above the button
      const places = [...firsts.map(field => fields.indexOf(field)), fields.length];
      const isDetail = (field) => field.section === list.section && !isKey(field) && precedes(field.element, list.add);
      return firsts.map((field, i) => ({ el: null, fields: [field, ...fields.slice(places[i] + 1, places[i + 1]).filter(isDetail)] }));
    }

    const elements = own.map(field => field.element);
    if (firsts.length === 1) {
      const common = commonBox(elements);
      const folded = Dom.deepQueryAll(list.box, FOLDED).filter(el => !holds(common, el)); // The names of the entries before it
      return [{ el: largest(common, up => up !== list.box && !holds(up, list.add) && !folded.some(el => holds(up, el))), fields: own }];
    }

    // Several entries stand one after another: the box around each is what tells them apart
    const around = commonBox(firsts.map(field => field.element));
    const parts = firsts.map(({ element }) => largest(element, up => up !== around && !holds(up, list.add)));
    const isApart = new Set(parts).size === parts.length;
    const blocks = firsts.map((_, i) => ({ el: isApart ? parts[i] : null, fields: [] }));
    own.forEach(field => {
      let at = isApart ? parts.findIndex(part => holds(part, field.element)) : -1;
      if (at < 0) at = Math.max(0, firsts.filter(first => first === field || precedes(first.element, field.element)).length - 1);
      blocks[at].fields.push(field);
    });
    return blocks;
  }

  /** The largest box around an element that still fits; null when it doesn't fit itself. */
  function largest(el, fits) {
    let box = null;
    for (let up = el; up && up !== document.body && fits(up); up = parentOf(up)) box = up;
    return box;
  }

  const keyFields = (list, block) => block.fields.filter(field => LISTS[list.section].keys.includes(field.fieldType));
  const valuesOf = (list, block) => keyFields(list, block).map(field => OriginFillGeneric.readValue(field)).filter(value => typeof value === 'string' && value.trim());

  /** How many of its boxes say a block holds this entry. */
  function holdsEntry(list, block, entry) {
    const values = valuesOf(list, block);
    return values.length === 0 ? 0 : [entry.place, ...entry.titles].filter(own => own && values.some(value => Match.isSameText(value, own))).length;
  }

  /**
   * For boxes that no list looks after: how many of them say they hold each entry.
   * @returns {number[]|null} null while those with its name are empty
   */
  function fitsOf(section, fields, entries) {
    const [list, block] = [{ section }, { fields }];
    return valuesOf(list, block).length > 0 ? entries.map(entry => holdsEntry(list, block, entry)) : null;
  }

  /** A form the person opened that has a "Save" of its own: the list fills it and keeps it. */
  function takeOpenForm(list, profile) {
    const block = list.around ? { el: list.around, fields: list.blocks.flatMap(({ fields }) => fields) } : list.blocks.find(({ el, fields }) => {
      if (!el || fields.length === 0) return false;
      const near = largest(commonBox(fields.map(field => field.element)), up => !holds(up, list.add) && up !== parentOf(list.box)) || el;
      return !!keepButton(Dom.deepQueryAll(near, BUTTONS).filter(isUsable), { needsCancel: true });
    });
    if (!block) return;
    list.blocks = list.around ? [] : list.blocks.filter(other => other !== block);
    list.form = block.el;
    list.theirs = block;
    Mapper.markSection(list.form, list.section);
    const [best] = entriesOf(list.section, profile).map(entry => ({ entry, fit: holdsEntry(list, block, entry) })).filter(({ fit }) => fit > 0).sort((a, b) => b.fit - a.fit);
    list.opened = best ? best.entry : null;
  }

  /** Give each open block the entry it holds already, or else the next one the list doesn't show. */
  function assignBlocks(list, profile) {
    const entries = entriesOf(list.section, profile);
    const { left, doubtful, shown, others } = compareTiles(list, entries);
    const isBehindTab = (entry) => others.some(tile => tile.at === entry.index);
    const free = [...left, ...doubtful.filter(entry => !isBehindTab(entry))].sort((a, b) => a.index - b.index);
    const entryOf = new Map();
    list.blocks.forEach(block => {
      const [best] = free.map(entry => ({ entry, fit: holdsEntry(list, block, entry) })).filter(({ fit }) => fit > 0).sort((a, b) => b.fit - a.fit);
      if (!best) return;
      entryOf.set(block, best.entry.index);
      free.splice(free.indexOf(best.entry), 1);
    });
    let beyond = entries.length;
    list.blocks.forEach((block, i) => {
      if (!entryOf.has(block)) entryOf.set(block, free.length ? free.shift().index : beyond++);
      block.index = entryOf.get(block);
      if (!block.el && !list.box && list.section !== 'skills') return;
      // Everything is in the list already, and its form stays on show for more
      const isSpare = block.index >= entries.length && shown.length + doubtful.length > 0 && valuesOf(list, block).length === 0;
      block.fields.forEach(field => {
        if (field.section !== list.section && !keyFields(list, block).includes(field)) return;
        field.index = block.index;
        field.entry = `${list.section}-block-${i}`;
        if (field.fieldType === 'skills') field.oneOf = true;
        else if (list.section === 'skills') field.ofItem = true; // "Years of experience" is about this skill
        if (isSpare) field.ignore = true;
      });
    });
  }

  /** Whether a box belongs to the form the list fills itself. */
  const isInForm = (list, element) => !!list.theirs && holds(list.form, element);

  // ─── Entries Drawn as Text ─────────────────────────────────────

  const EDITS = /^\W*(edit|modify|change)\b/i;
  const REMOVES = /^\W*(delete|remove|trash|bin)\b/i;

  /**
   * The entries a list has kept and shows as text, each with a button to change or remove it, and
   * those whose boxes are folded up or behind another tab.
   * @returns {Array<{ el: HTMLElement, title: string, place: string, years: string[], text: string }>}
   */
  function tilesOf(list) {
    if (!list.box) return [];
    const buttons = Dom.deepQueryAll(list.box, `${BUTTONS}, [aria-label], [title]`).filter(Dom.isVisible);
    const innermost = (found) => found.filter(el => !found.some(other => other !== el && holds(el, other)));
    const [edits, removes] = [EDITS, REMOVES].map(words => innermost(buttons.filter(el => saysAny(el, words))));
    const marks = edits.length >= removes.length ? edits : removes;
    const stops = [list.add, ...Dom.deepQueryAll(list.box, CONTROLS).filter(Dom.isVisible)];
    const rows = marks.map(mark => largest(mark, up => up !== list.box && !stops.some(el => holds(up, el)) && !marks.some(other => other !== mark && holds(up, other))));
    return [...new Set(rows)].filter(el => el && !marks.includes(el)).map(el => tileFrom(el, OriginFillDetector.shownText(el, BUTTONS), piecesOf(el))).filter(tile => /\p{L}{2}/u.test(tile.text)).concat(outOfSight(list));
  }

  /** The entries whose boxes aren't on show, going by what they hold. */
  function outOfSight(list) {
    const groups = new Map();
    Dom.deepQueryAll(list.box, 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea').filter(el => !Dom.isVisible(el)).forEach(el => {
      const text = String((el.matches('select') ? el.value && el.selectedOptions[0] && el.selectedOptions[0].textContent : el.value) || '').trim();
      const group = largest(el, up => up !== list.box && !Dom.isVisible(up));
      if (text) groups.set(group, [...(groups.get(group) || []), text]);
    });
    const kept = [...groups].filter(([, texts]) => texts.length > 1).map(([el, texts]) => tileFrom(el, texts.join('\n'), texts));
    // Pages that take a tab's boxes away leave only its name
    const tabs = Dom.deepQueryAll(list.box, '[role="tab"]').filter(Dom.isVisible);
    const others = kept.length ? [] : tabs.filter(el => el.getAttribute('aria-selected') === 'false');
    return kept.concat(others.map(el => {
      const text = Dom.getText(el);
      const isNamed = /\p{L}{2}/u.test(text.replace(LISTS[list.section].noun, ''));
      return isNamed ? tileFrom(el, text) : { ...tileFrom(el, `tab ${text}`), title: '', place: '', at: tabs.indexOf(el) };
    }));
  }

  const tileFrom = (el, text, pieces = [text]) => ({ el, text, pieces, title: text, place: text, years: yearsIn(text) });

  /** The pieces of text an entry is made of: its title, its place, its dates. */
  function piecesOf(el) {
    const pieces = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const { textContent, parentElement } = walker.currentNode;
      if (textContent.trim() && !parentElement.closest(BUTTONS)) pieces.push(textContent.trim());
    }
    return pieces;
  }

  /** How well a tile's text goes with an entry; 0 when it is another one. */
  function fitOfText(entry, { text, pieces, years }) {
    const own = [...yearsIn(entry.start), ...yearsIn(entry.end)];
    const inYears = !years.length || !own.length ? 0 : years.every(year => own.includes(year)) ? 1 : -1;
    if (inYears < 0) return 0;
    const isPlace = !!entry.place && contains(text, entry.place);
    const types = entry.section === 'education' ? ['fieldOfStudy', 'degree'] : ['jobTitle'];
    const same = types.filter(type => Mapper.getValueAliases(type, entry.data[type]).some(wording => String(wording).length > 1 && contains(text, String(wording)))).length;
    // A college the form doesn't have stands there as "Other"
    if (entry.place && !isPlace) return same && pieces.flatMap(piece => piece.split(/\s*[\n,|•·/–—]\s*|\s{2,}/)).some(isOther) ? 1 + inYears : 0;
    return isPlace || same ? (isPlace ? 4 : 0) + 2 * same + inYears : 0;
  }

  /** Your entries beside the ones a list shows as text. */
  function compareTiles(list, entries) {
    const tiles = tilesOf(list);
    if (list.section === 'skills') return pairSkills(entries, tiles);
    const result = pairUp(entries, tiles, fitOfText);
    const blocks = list.blocks.map(block => block.el).concat(list.theirs ? list.form : []);
    if (tiles.length || !list.box || blocks.some(el => !el)) return result;
    // No buttons to go by: is it written there anyway?
    const written = textAround(list, blocks);
    const isWritten = (entry) => (entry.place || entry.titles[0] || '').length > 3 && contains(written, entry.place || entry.titles[0]);
    return {
      ...result,
      shown: entries.filter(isWritten).map(entry => ({ ...entry, tile: tileFrom(list.box, written) })),
      left: entries.filter(entry => !isWritten(entry))
    };
  }

  /** What a list's box says outside the open entries and their controls. */
  function textAround(list, blocks) {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === 3) parts.push(node.textContent);
      if (node.nodeType !== 1 || blocks.includes(node) || !Dom.isVisible(node) || node.matches(`${CONTROLS}, label, script, style, [role="listbox"]`)) return;
      if (node.matches(BUTTONS) && !node.hasAttribute('aria-expanded')) return; // The name of an entry that is folded up counts
      node.childNodes.forEach(walk);
    };
    list.box.childNodes.forEach(walk);
    return parts.join(' ');
  }

  /**
   * A list beside the profile.
   * @returns {{ shown: Object[], left: Object[], doubtful: Object[], others: Object[], open: Object[] }}
   *   See pairUp(); `open` are the entries in the blocks on show
   */
  function compare(list, profile) {
    const entries = entriesOf(list.section, profile);
    const result = compareTiles(list, entries);
    const open = new Set(list.blocks.map(block => block.index));
    const isOpen = (entry) => open.has(entry.index);
    const rest = (found) => found.filter(entry => !isOpen(entry));
    return { ...result, open: entries.filter(isOpen), shown: rest(result.shown), left: rest(result.left), doubtful: rest(result.doubtful) };
  }

  // ─── Working the Buttons ───────────────────────────────────────

  const onShow = (selector, root = document) => Dom.deepQueryAll(root, selector).filter(el => Dom.isVisible(el) && !el.closest('#originfill-panel-host'));
  const textIn = (el) => (el.matches('input[type="checkbox"], input[type="radio"]') ? '' : String(el.value === undefined ? '' : el.value).trim());

  /** The list's button as it is now: pages often draw it again, or hide it while an entry is open. */
  async function currentAdd(list) {
    const found = await Dom.waitFor(() => {
      if (isUsable(list.add) && !list.standsIn) return list;
      return listsOf(findAdds()).find(({ section }) => section === list.section);
    }, { timeout: 2500, interval: 100 });
    if (found && found !== list) Object.assign(list, { add: found.add, box: found.box, standsIn: false });
    return !!found;
  }

  /** The boxes of the entry on show, with what is typed in them. */
  function typedIn(list) {
    const boxes = list.form && list.form.isConnected ? fieldsIn(list, list.form).map(field => field.element) : list.blocks.flatMap(block => block.fields.map(field => field.element));
    return boxes.filter(el => el.isConnected && el.matches('input, textarea')).map(el => ({ el, text: textIn(el) })).filter(({ text }) => text);
  }

  /**
   * Whether the entry before is only folded up or behind another tab now, with its boxes taken
   * out of the page: the block they stood in is still there, or something to open it again is.
   * @param {HTMLElement[][]} stood - What each typed box stood in, innermost first
   */
  function isPutAside(list, stood, before, fresh) {
    const left = stood.map(around => around.find(el => el.isConnected)).filter(Boolean);
    if (left.some(el => !fresh.some(box => holds(el, box)))) return true;
    return !!list.box && onShow(`${FOLDED}, [role="tab"][aria-selected="false"]`, list.box).some(el => el !== list.add && !before.has(el));
  }

  /** Whether the button took what was typed into a list, and left its boxes empty for the next. */
  const wasTaken = (typed, fresh) => typed.length > 0 && typed.every(({ el }) => !el.isConnected || !textIn(el)) &&
    !fresh.some(el => typed.some(({ text }) => textIn(el) === text));

  /**
   * Press the button that adds an entry.
   * @param {Object} list
   * @returns {Promise<HTMLElement|null>} The box around what came up; null when nothing did
   */
  async function open(list) {
    list.isFull = !(await currentAdd(list));
    if (list.isFull) return null;
    const typed = typedIn(list);
    const boxesOf = (form) => (form ? onShow(CONTROLS, form) : []);
    const same = { form: list.form || (list.blocks[0] || {}).el || null, boxes: list.boxes || new Set(list.blocks.flatMap(block => block.fields.map(field => field.element))) };
    const before = new Set([...onShow(CONTROLS), ...onShow(BUTTONS)]);
    const stood = typed.map(({ el }) => { const around = []; for (let up = parentOf(el); up && up !== list.box && !up.matches('body, form'); up = parentOf(up)) around.push(up); return around; });
    Dom.scrollIntoView(list.add);
    Dom.click(list.add);
    const fresh = () => onShow(CONTROLS).filter(el => !before.has(el));
    let count = 0;
    const found = await Dom.waitFor(() => { // Its boxes are drawn one by one
      const last = count;
      const boxes = fresh();
      count = boxes.length;
      if (count > 0) return count === last ? boxes : null;
      return wasTaken(typed, []) ? [] : null;
    }, { timeout: OriginFillTiming.SECTION_ADD_TIMEOUT, interval: 120 });
    if (!found) return null;

    if (wasTaken(typed, found) && (typed.some(({ el }) => el.isConnected) || !isPutAside(list, stood, before, found))) list.commits = true;
    if (found.length === 0) { // The same boxes, empty again
      list.form = same.form && same.form.isConnected ? same.form : commonBox([...same.boxes]);
      list.boxes = same.boxes;
      return list.form;
    }
    list.before = before;
    list.boxes = null;
    list.form = formAround(list, found);
    // A page that draws the whole list again has the others in there too
    const again = blocksOf({ ...list, box: list.form }, OriginFillGeneric.getFields({ root: list.form }));
    if (again.length > 1 && again.every(block => block.el)) {
      list.form = ([...again].reverse().find(block => valuesOf(list, block).length === 0) || again[again.length - 1]).el;
    }
    if (boxesOf(list.form).every(el => !before.has(el))) Mapper.markSection(list.form, list.section);
    return list.form;
  }

  /** The largest box around the new boxes that holds nothing that was there before. */
  function formAround(list, fresh) {
    const old = [...list.before].filter(el => el.isConnected);
    const form = commonBox(fresh);
    return largest(form, up => up !== list.box && !up.matches('main, form') && !old.some(el => holds(up, el))) || form;
  }

  /** The fields of the entry that is open. */
  function fieldsIn(list, form, profile) {
    const isOwn = (el) => (list.boxes ? list.boxes.has(el) : !list.before || !list.before.has(el));
    return OriginFillGeneric.getFields({ root: form, profile }).filter(field => isOwn(field.element) || list.theirs);
  }

  /** Whether what came up is for a job, a school or a skill at all. */
  const isRightForm = (list, fields) => fields.some(field => LISTS[list.section].keys.includes(field.fieldType));

  const SAVES = /^\W*(?:save|update|done|ok(?:ay)?|confirm|finish(?:ed)?|keep)(?:\s+(?:this|the|my|your|an?|new|changes?|details?|entry|item|record|row|education(?:al)?|qualification|school|college|degree|work|professional|job|employment|experience|history|position|skills?|&|and\s+close))*\W*$/i;
  const ADDS_IT = /^\W*(?:add|insert)\b/i;
  const CANCELS = /^\W*(?:cancel|discard|close|never\s*mind|dismiss)\b|^\s*[×✕✖x]\s*$/i;
  const MOVES_ON = /\b(next|continue|submit|apply|proceed|send|review|another|more|draft|later|exit|upload|import)\b/i;

  /** The button among some that keeps an entry: "Save", or "Add" beside a "Cancel". */
  function keepButton(buttons, { needsCancel = false } = {}) {
    const usable = buttons.filter(el => !leadsAway(el) && !saysAny(el, MOVES_ON));
    const canCancel = usable.some(el => saysAny(el, CANCELS));
    if (needsCancel && !canCancel) return null;
    return usable.find(el => saysAny(el, SAVES)) || (canCancel && usable.find(el => saysAny(el, ADDS_IT))) || null;
  }

  /** The buttons that came up with the entry: those inside its box, then those beside it. */
  function ownButtons(list) {
    const found = onShow(BUTTONS).filter(el => (el !== list.add || list.standsIn) && !(list.before && list.before.has(el)));
    const inForm = found.filter(el => holds(list.form, el));
    return { inForm, all: inForm.concat(list.box ? found.filter(el => !inForm.includes(el) && holds(list.box, el)) : []) };
  }

  /** The entry's own button that keeps it, or null: many forms need none. */
  function saveButton(list) {
    if (list.boxes || !list.form || !list.form.isConnected) return null;
    const { inForm, all } = ownButtons(list);
    return keepButton(inForm) || keepButton(all);
  }

  const addText = (list) => wordsOf(list.add)[0] || 'Add';
  /** What the button that keeps the open entry says; '' when it needs none. */
  function saveText(list) {
    const button = saveButton(list);
    return button ? wordsOf(button)[0] || 'Save' : list.commits ? addText(list) : '';
  }

  const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  /** A pop-up without a button OriginFill may press: only the person can keep the entry. */
  const needsPerson = (list) => !saveButton(list) && !list.commits && !!(list.form.closest(DIALOG) || list.form.querySelector(DIALOG));

  const PROBLEM = '[role="alert"], [class*="error" i], [class*="invalid" i]:not(input):not(select):not(textarea), [class*="danger" i]';

  /** What the form says is wrong with the entry. */
  function problemOf(list) {
    const form = list.form && list.form.isConnected ? list.form : list.box;
    if (!form) return '';
    const texts = onShow(PROBLEM, form).filter(el => !el.querySelector(CONTROLS) && !el.matches(BUTTONS)).map(Dom.getText).filter(text => text && text.length < 200);
    return [...new Set(texts)].slice(0, 3).join(' ');
  }

  const isOpen = (list) => list.form.isConnected && onShow(CONTROLS, list.form).length > 0;

  /**
   * Keep the entry with its own button, when it has one.
   * @returns {Promise<{ saved: boolean, problem: string }>}
   */
  async function save(list) {
    const button = saveButton(list);
    if (!button) return { saved: true, problem: '' };
    if (!isUsable(button)) return { saved: false, problem: problemOf(list) };
    const before = problemOf(list);
    const typed = typedIn(list);
    Dom.click(button);
    let refused = 0;
    const outcome = await Dom.waitFor(() => {
      if (!isOpen(list) || wasTaken(typed, [])) return 'saved';
      const problem = problemOf(list);
      refused = problem && problem !== before ? refused + 1 : 0;
      return refused >= 6 ? 'refused' : null; // Messages can show for a moment while it saves
    }, { timeout: 8000, interval: 100 });
    if (outcome === 'saved') Object.assign(list, { theirs: null, opened: null });
    return { saved: outcome === 'saved', problem: outcome === 'saved' ? '' : problemOf(list) };
  }

  const EMPTY_LIST = /\bno\s+(?:\w+\s+){0,3}(?:added|records?|entries|found|data|available|yet)\b|\bnothing\s+(?:added|here|to\s+show)\b/i;

  /**
   * Whether the boxes on show feed a list below or above them: there is a table for the
   * entries, or a line saying it's still empty.
   */
  function feedsList(list) {
    if (!list.box || list.blocks.length !== 1 || /\b(another|more)\b/i.test(addText(list))) return false;
    const isTable = (el) => el.querySelectorAll('th, [role="columnheader"]').length > 1 && !el.querySelector(CONTROLS);
    return onShow('table, [role="table"], [role="grid"]', list.box).some(isTable) || EMPTY_LIST.test(textAround(list, [list.blocks[0].el]));
  }

  /**
   * Keep the last entry of a form whose boxes stay on show: its button only takes what is typed.
   * @returns {Promise<{ saved: boolean, problem: string }>}
   */
  async function finish(list) {
    if (list.commits === undefined) list.commits = !list.form && feedsList(list);
    const typed = list.commits ? typedIn(list) : [];
    if (typed.length === 0) return { saved: true, problem: '' };
    if (!(await currentAdd(list))) return { saved: false, problem: problemOf(list) };
    Dom.click(list.add);
    const taken = await Dom.waitFor(() => wasTaken(typed, []), { timeout: OriginFillTiming.SECTION_ADD_TIMEOUT, interval: 100 });
    return { saved: !!taken, problem: taken ? '' : problemOf(list) };
  }

  /** Take back an entry that was only just added. */
  async function cancel(list) {
    if (!list.form || list.boxes) return false;
    const { inForm } = ownButtons(list);
    const button = inForm.find(el => saysAny(el, CANCELS)) || inForm.find(el => saysAny(el, REMOVES));
    if (!button) return false;
    Dom.click(button);
    return !!(await Dom.waitFor(() => !isOpen(list), { timeout: 2000 }));
  }

  // ─── Public API ─────────────────────────────────────────────────
  const api = Object.freeze({
    // Shared with the sites that have lists of their own
    entriesOf, pairUp, pairSkills, contains, yearsIn, says, isOther,
    // A list, as the filler works it
    findLists,
    findAdds,
    isInForm,
    isRequired: () => false,
    isBusy: () => false,
    isTimeline: () => false,
    isNew: () => true,
    formOf: (list) => (list.theirs ? list.form : null),
    openedEntry: (list) => list.opened,
    fitsOf,
    addText,
    saveText,
    needsPerson,
    problemOf,
    compare,
    open,
    fieldsIn,
    isRightForm,
    save,
    finish,
    cancel
  });
  return api;
})();
