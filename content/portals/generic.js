/**
 * OriginFill — Generic Portal Field Mapper & Filler
 * Used for Greenhouse, Lever, iCIMS, Taleo and any other application form. Detects fields
 * from labels, placeholders, names and IDs, and fills native controls plus simple
 * type-to-search comboboxes.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillGeneric = (() => {
  'use strict';

  const Formats = OriginFillFormats;

  const CONTROL_SELECTOR =
    'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="search"]):not([type="password"]), ' +
    'select, ' +
    'textarea, ' +
    '[contenteditable="true"]';

  // ─── What isn't part of the application ────────────────────────

  // Menus, site search, cookie notices, page footers
  const PAGE_PARTS = 'nav, [role="navigation"], [role="search"], [role="banner"], [role="contentinfo"], footer, body > header, ' +
    '#onetrust-consent-sdk, #CybotCookiebotDialog, #usercentrics-root, .osano-cm-window, #truste-consent-track, ' +
    '[id*="cookie" i], [class*="cookie-" i], [class*="cookies" i], [aria-label*="cookie" i]';
  // Boxes that catch robots: filling them gets an application thrown away
  const TRAP = /\b(honey\s?pot|hp\s?field|leave\s+(this\s+)?(field\s+|box\s+)?(blank|empty|unchanged)|(do\s+not|don'?t)\s+(fill|enter|complete|write|type)|if\s+you\s+are\s+(a\s+)?human|bot\s?(field|trap|check)|anti\s?spam|(ro)?bots?\s+only)\b/i;

  function isOutsideForm(element) {
    const part = element.closest(PAGE_PARTS);
    if (part && !part.matches('html, body, main, form') && !part.querySelector('input[type="file"]') &&
      !(part.matches('[class*="cookie" i]') && part.querySelectorAll(CONTROL_SELECTOR).length > 12)) return true;
    const form = element.closest('form');
    return !!form && isSearchForm(form);
  }

  /** "Find jobs by keyword and location", not an application. */
  function isSearchForm(form) {
    if (form.querySelector('input[type="file"], input[type="email"], textarea')) return false;
    if (form.querySelectorAll(CONTROL_SELECTOR).length > 6) return false;
    if (form.getAttribute('role') === 'search' || form.querySelector('input[type="search"]')) return true;
    const names = ['id', 'name', 'class'].map(a => form.getAttribute(a) || '').join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    if (/\b(job\s?)?search\b/i.test(names) || /\/(job-?)?search([/?]|$)/i.test(form.getAttribute('action') || '')) return true;
    const button = form.querySelector('button:not([type="button"]), input[type="submit"]');
    return !!button && /^(search|find|filter|show)\b/i.test(OriginFillDom.getText(button) || button.value || '');
  }

  /**
   * Whether a person can see and use a control. Uploads and styled tick boxes hide the real
   * control behind their button or label; anything else out of sight is not for people.
   */
  function isShown(element) {
    if (element.type === 'file') {
      for (let el = element, i = 0; el && i < 4; el = el.parentElement, i++) if (OriginFillDom.isVisible(el)) return true;
      return false;
    }
    if (element.type === 'radio' || element.type === 'checkbox') {
      return OriginFillDom.isInSight(element) || labelsOf(element).some(OriginFillDom.isInSight) ||
        // Drawn over an invisible input of full size (Material, Bootstrap switches)
        (OriginFillDom.isVisible(element) && !!element.parentElement && OriginFillDom.isInSight(element.parentElement));
    }
    // A drop-down you can't type in keeps an invisible input inside the box you see (react-select)
    // …and one you can type in makes its input see-through once something is picked
    const isPicked = OriginFillLists.isPickOnly(element) || (element.getAttribute('role') === 'combobox' && !!OriginFillLists.comboValue(element));
    return OriginFillDom.isInSight(element) || (isPicked && !!element.parentElement && OriginFillDom.isInSight(element.parentElement));
  }

  function labelsOf(input) {
    const root = input.getRootNode();
    const linked = input.id && root.querySelectorAll ? Array.from(root.querySelectorAll(`label[for="${CSS.escape(input.id)}"]`)) : [];
    return [...linked, input.closest('label')].filter(Boolean);
  }

  // ─── Generic Field Discovery ───────────────────────────────────

  /**
   * Find all fillable fields on an unknown portal.
   * Returns descriptors in the same shape as the Workday adapter.
   *
   * @param {{ root?: ParentNode }} [options]
   * @returns {Array<Object>}
   */
  function getFields({ root = document, profile = null } = {}) {
    const results = collect(root, profile);
    if (root === document) placeLists(results, profile);
    results.forEach(field => placeLocation(field, results));
    results.forEach(field => placeTitle(field, results));
    placeSpans(results);
    placeBare(results);
    placeLinks(results, profile);
    placeSeries(results);
    placeTitleLists(results);
    placeRelatives(results);
    results.splice(0, results.length, ...results.filter(field => field.fieldType || !field.wasGuess || field.required));
    markPhoneCodes(results);
    markParts(results);
    markMoney(results);
    OriginFillFieldMapper.assignEntryIndexes(results, profile);
    lookAround(results);
    OriginFillLogger.info(`Generic: Found ${results.length} fillable fields`);
    return results;
  }

  /** The fields of a page or a part of it, each on its own, top to bottom. */
  function collect(root, profile) {
    OriginFillTables.refresh();
    const results = [];
    const seenRadioGroups = new Set();
    const seenCheckboxGroups = new Set();

    OriginFillDom.deepQueryAll(root, CONTROL_SELECTOR).forEach(element => {
      if (element.disabled) return;
      // Hidden helper inputs, but not the <select> behind a Select2 / Chosen box (also aria-hidden)
      if (element.getAttribute('aria-hidden') === 'true' && !(element.tagName === 'SELECT' && OriginFillLists.enhancedWidget(element))) return;
      // A read-only box that opens a list is a dropdown (handled with the button dropdowns)
      if (element.readOnly && !OriginFillCalendar.isPicker(element)) return;
      if (element.tagName !== 'SELECT' && element.closest(OriginFillLists.CONTAINER)) return;

      const isEnhancedSelect = element.tagName === 'SELECT' && OriginFillLists.enhancedWidget(element);
      if (!isEnhancedSelect && !isShown(element)) return;
      if (isOutsideForm(element) || isTrap(element) || isHelperBox(element)) return;

      // Radio buttons: one field per group
      if (element.type === 'radio') {
        const groupKey = element.name || element.closest('fieldset, [role="radiogroup"]');
        if (!groupKey || seenRadioGroups.has(groupKey)) return;
        seenRadioGroups.add(groupKey);
      }
      // Tick boxes that share a name are one question ("Pronouns": He/him, She/her…)
      if (element.type === 'checkbox') {
        const group = checkboxGroup(element);
        if (group.length > 1) {
          if (seenCheckboxGroups.has(group[0])) return;
          seenCheckboxGroups.add(group[0]);
        }
      }

      const field = describe(element, profile);
      if (field) results.push(field);
    });

    // Questions drawn without form controls: ARIA roles, Yes/No buttons, button dropdowns
    collectChoiceWidgets(root, profile, results);
    collectListboxButtons(root, profile, results);

    sortByPosition(results);
    return results;
  }

  function isTrap(element) {
    const names = [element.name, element.id, element.getAttribute('aria-label'), element.placeholder].filter(Boolean).join(' ').replace(/[_-]+/g, ' ');
    return TRAP.test(names) || (element.type !== 'radio' && TRAP.test(OriginFillDetector.getInputLabel(element)));
  }

  /** The hidden tick box behind a pair of Yes / No buttons (Ashby): the buttons are the question. */
  function isHelperBox(element) {
    return element.type === 'checkbox' && !!element.parentElement && !!yesNoButtons(element.parentElement);
  }

  /** The Yes and No buttons directly inside an element, when it holds such a pair. */
  function yesNoButtons(container) {
    const buttons = Array.from(container.children).filter(b => b.matches('button, [role="button"]') && OriginFillDom.isVisible(b));
    if (buttons.length < 2 || buttons.length > 4) return null;
    const texts = buttons.map(b => OriginFillDom.getText(b).toLowerCase());
    return texts.includes('yes') && texts.includes('no') ? buttons : null;
  }

  /** Top to bottom, as a person fills a form: a country before its states, an entry at a time. */
  function sortByPosition(fields) {
    const outer = (node) => {
      let el = node;
      while (el.getRootNode && el.getRootNode().host) el = el.getRootNode().host;
      return el;
    };
    const places = new Map(fields.map((f, i) => [f, { el: outer(f.element), i }]));
    fields.sort((a, b) => {
      const x = places.get(a);
      const y = places.get(b);
      if (x.el === y.el) return x.i - y.i;
      // eslint-disable-next-line no-bitwise
      return x.el.compareDocumentPosition(y.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  /** What a field means with the others there: is this the only place for the whole address? */
  function lookAround(fields) {
    const has = (types) => fields.some(f => types.includes(f.fieldType));
    const asked = new Map();
    fields.forEach((field, i) => {
      if (field.fieldType === 'address' && ['text', 'textarea'].includes(field.control)) {
        if (!/\b(street|line|1)\b/i.test(field.label) && !has(['address2', 'city', 'state', 'zipCode', 'country', 'currentLocation'])) field.fieldType = 'fullAddress';
        else if (!/\b(line|address)\s*1\b/i.test(field.label) && !has(['address2'])) field.fieldType = 'streetAddress';
      }
      if (field.fieldType === 'gpa') field.hasPercentBox = fields.some(f => f !== field && f.fieldType === 'gpa' && f.index === field.index && /\bpercent|%|\bmarks\b/i.test(f.asks || f.label));
      if (field.fieldType === 'workEndDate') {
        field.hasCurrentBox = fields.some(f => f.fieldType === 'isCurrent' && f.index === field.index);
        field.endsToday = !field.hasCurrentBox && ENTER_TODAY.test(smallPrint(field));
      }
      if (field.control === 'text' && [null, undefined, 'gpa'].includes(field.fieldType) && NUMBERS_ONLY.test(smallPrint(field))) {
        field.numeric = true;
        field.isUnitGuessed = !field.inFull && PAY.test(field.label);
        field.inFull = field.inFull || field.isUnitGuessed;
      }
      if (field.required && (field.fieldType === 'lastName' || (field.nameParts && /\b(last|family|sur)\s*-?name\b/i.test(field.label)))) {
        field.ifNone = (smallPrint(field).match(ENTER_DOT) || [])[1] ? '.' : null;
      }
      // "What is your monthly salary?" for each job: the first is the latest
      if (!field.fieldType) {
        field.again = asked.has(field.label) && fields.slice(asked.get(field.label), i).some(f => ['company', 'jobTitle'].includes(f.fieldType));
        asked.set(field.label, i);
      }
    });
  }

  // "Value should be numeric", "Only numbers"
  const NUMBERS_ONLY = /\b(?:should|must|can|may|expected)\s+(?:only\s+)?(?:to\s+)?(?:be|contain|have)\s+(?:only\s+|in\s+|a\s+)*(?:numeric|numbers?|digits?)\b|\bonly\s+(?:numbers?|digits?|numeric)\b|\b(?:numbers?|digits?|numeric)(?:\s+values?)?\s+only\b/i;
  // "In case you're currently working here, please enter current date."
  const ENTER_TODAY = /\b(?:current(?:ly)?|still|present(?:ly)?)\b[^.]{0,60}\b(?:enter|select|choose|put|give|mention|use|fill|pick)\b[^.]{0,30}\b(?:today'?s?|current|present)\s+date\b|\b(?:enter|select|choose|put|give|mention|use|fill|pick)\b[^.]{0,20}\b(?:today'?s?|current|present)\s+date\b[^.]{0,40}\b(?:current(?:ly)?|still|present(?:ly)?)\b/i;
  // "(If you do not have a last name then enter dot.)"
  const ENTER_DOT = /\b(?:no|not|don'?t|without)\b[^.]{0,20}\b(?:last|family|sur)\s*-?name\b[^.]{0,30}\b(?:enter|type|put|use|write|give|add|mention)\s+(?:a\s+|an\s+|the\s+)?["'(]?(dot|\.|full\s?stop|period)/i;

  /** What stands in the row of a box: its label and the small print. */
  function smallPrint(field) {
    let text = '';
    for (let box = field.element.parentElement, depth = 0; box && box !== document.body && depth < 5; box = box.parentElement, depth++) {
      if (box.querySelectorAll('input:not([type="hidden"]), select, textarea').length > 3) break;
      text = box.textContent;
    }
    return text.replace(/[’]/g, "'").replace(/\s+/g, ' ').slice(0, 2000);
  }

  // "From", "Joining", "Result": of a job or of a course, which the label doesn't say
  const BARE_DATE = /^(?:from|to|till|until|since|start(?:ed|ing|s)?|end(?:ed|ing|s)?|begin(?:ning)?|finish(?:ed)?|join(?:ed|ing)|left|leaving|reliev(?:ed|ing)|pass(?:ed|ing)(?:\s+out)?|complet(?:ed|ion))(?:\s+(?:date|on|in|day|month|year|mm|yyyy))?$/i;
  const BARE_RESULT = /^(?:final\s+)?results?(?:\s+status)?$/i;
  const ABOUT = {
    work: /\b(?:employ\w*|work\w*|jobs?|compan(?:y|ies)|organi[sz]ations?|experienced?|service|internships?)\b/i,
    education: /\b(?:educat\w*|edu|courses?|degrees?|schools?|colleges?|universit\w*|institut\w*|academics?|stud(?:y|ies|ied)|passing|graduat\w*|qualifications?)\b/i
  };

  /** Whether words are about a job or about a school; null when they say neither, or both. */
  function sectionIn(words) {
    const named = Object.keys(ABOUT).filter(section => ABOUT[section].test(words));
    return named.length === 1 ? named[0] : null;
  }

  const wordsIn = (element) => [element.id, element.getAttribute('name')].filter(Boolean).map(OriginFillFieldMapper.hintToWords).join(' ');

  /**
   * "From" and "To", "Joining" and "Passing", "Result": the line above them ("Employment
   * Period", "Year of Passing"), the names of the boxes or the fields around tell what of.
   */
  function placeBare(fields) {
    const isDate = (field) => !!field && field.fieldType === 'bare' && BARE_DATE.test(field.label);
    for (let i = 0; i < fields.length; i++) {
      if (fields[i].fieldType !== 'bare') continue;
      const run = [fields[i]];
      while (isDate(fields[i]) && isDate(fields[i + run.length]) && !run.some(f => f.label === fields[i + run.length].label)) run.push(fields[i + run.length]);
      const above = run.length > 1 ? groupQuestionText(run.map(f => f.element)) : '';
      const isTheirs = (field) => !run.includes(field) && !!field.label && above.toLowerCase().includes(field.label.toLowerCase());
      const lead = above.length <= 60 && !fields.some(isTheirs) ? above : '';
      const section = sectionIn(lead) || sectionIn(run.map(f => wordsIn(f.element)).join(' ')) || sectionBeside(fields, i);
      run.forEach(field => {
        const { hinted } = field;
        const found = section ? OriginFillFieldMapper.classifyText({ label: field.label, control: field.control, section }) : hinted;
        const { fieldType, confidence } = found.fieldType ? found : hinted;
        Object.assign(field, { fieldType, confidence, wasGuess: true, profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[fieldType] || null });
        if (!found.fieldType) return;
        field.section = section || field.section;
        if (lead) field.label = `${lead} – ${field.label}`;
      });
      i += run.length - 1;
    }
  }

  const RELATIVE = /\b(?:father|mother|guardian|parents?|spouse|husband|wife|partner|nominee|emergency\s+contact|referee|next\s+of\s+kin)\b/i;
  const PARENT = /\b(?:father|mother|guardian|parents?)\b/i;
  // "Reporting manager's name", but not the job title "Engineering Manager" above your own name
  const COLLEAGUE = '(?:manager|supervisor|references?|referees?|referrers?|colleague|friend|relative|recruiter|contact\\s+person|principal|professor|teacher|witness|brother|sister|sibling|child|son|daughter)';
  const SOMEBODY = new RegExp(`\\b${COLLEAGUE}(?:['’]s|s['’])?\\s*(?:#?\\d\\s*)?(?:full\\s+)?name\\b|\\bname\\s+of\\s+(?:[\\w'’]+\\s+){0,3}${COLLEAGUE}\\b|\\breferr(?:ed\\s+by|ing\\s+\\w+)\\b`, 'i');
  const THEIRS = /\b(?:father|mother|guardian|parents?|spouse|husband|wife|nominee|emergency|referee|next\s+of\s+kin|siblings?|relatives?)\b/i;
  const YOURS = ['fullName', 'firstName', 'middleName', 'lastName', 'email', 'phone', 'address', 'dateOfBirth', 'jobTitle', 'company'];

  /** First, middle and last name under "Father's Name": his, not yours. The boxes' own names can say so too. */
  function placeRelatives(fields) {
    const isPart = (field) => !!field && ['firstName', 'middleName', 'lastName'].includes(field.fieldType) && field.control === 'text';
    for (let i = 0; i < fields.length; i++) {
      const run = [];
      while (isPart(fields[i + run.length]) && !run.some(f => f.fieldType === fields[i + run.length].fieldType)) run.push(fields[i + run.length]);
      if (run.length === 0) {
        if (YOURS.includes(fields[i].fieldType) && fields[i].control === 'text' && THEIRS.test(wordsIn(fields[i].element))) {
          Object.assign(fields[i], { fieldType: null, profilePath: null, section: OriginFillFieldMapper.SOMEONE_ELSE });
        }
        continue;
      }
      const above = run.length > 1 ? groupQuestionText(run.map(f => f.element)) : '';
      const [named] = run.map(f => wordsIn(f.element).match(THEIRS)).filter(Boolean);
      const whose = above.length <= 60 && (RELATIVE.test(above) || SOMEBODY.test(above)) ? above : named ? `${named[0][0].toUpperCase()}${named[0].slice(1).toLowerCase()}'s name` : '';
      if (whose) {
        const nameParts = run.map(f => f.fieldType);
        run.forEach(field => Object.assign(field, {
          fieldType: null, profilePath: null, nameParts, label: `${whose} – ${field.label}`, section: PARENT.test(whose) ? null : OriginFillFieldMapper.SOMEONE_ELSE
        }));
      }
      i += run.length - 1;
    }
  }

  const PERSON = ['email', 'phone', 'firstName', 'lastName', 'fullName', 'resume'];

  /**
   * A label that only says "Location": beside a job title or a college it's that entry's, on a
   * form that asks who you are it's where you live, and anywhere else (a list of jobs) it's
   * neither.
   */
  function placeLocation(field, fields) {
    if (!field.wasGuess || field.fieldType !== 'currentLocation') return;
    const holds = (box, types) => fields.some(f => f !== field && types.includes(f.fieldType) && box.contains(f.element));
    for (let box = field.element.parentElement, depth = 0; box && box !== document.body && depth < 6; box = box.parentElement, depth++) {
      if (holds(box, PERSON)) return;
      const section = holds(box, ['company', 'jobTitle']) ? 'work' : holds(box, ['institution', 'degree', 'fieldOfStudy']) ? 'education' : null;
      if (!section) continue;
      field.fieldType = section === 'work' ? 'workLocation' : 'eduLocation';
      field.section = section;
      return;
    }
    if (!fields.some(f => PERSON.includes(f.fieldType))) field.fieldType = null;
  }

  /**
   * A list that is only called "Title": Mr, Ms or Dr when it says so or stands with your name,
   * a job's anywhere else.
   */
  function placeTitle(field, fields) {
    if (!field.wasGuess || field.fieldType !== 'prefix') return;
    if (field.control === 'select') {
      if (!isTitleList(Array.from(field.element.options).map(o => o.textContent))) field.fieldType = null;
      return;
    }
    const at = fields.indexOf(field);
    const nearest = (types) => Math.min(...fields.map((f, i) => (types.includes(f.fieldType) ? Math.abs(i - at) : Infinity)));
    const name = nearest(['firstName', 'middleName', 'lastName', 'fullName']);
    if (name > 3 || name >= nearest(['company', 'jobTitle', 'workStartDate'])) field.fieldType = null;
  }

  /** A list before the box for your name, under the same label, is for Mr, Ms or Dr. */
  function placeTitleLists(fields) {
    fields.forEach((field, i) => {
      const next = fields[i + 1];
      if (field.control !== 'listbox' || !NAMES.includes(field.fieldType) || !next || next.control !== 'text' || next.label !== field.label) return;
      Object.assign(field, { fieldType: 'prefix', profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE.prefix, label: `${field.label} – title` });
    });
  }

  /** What a box asks for, without whose it is: "Percentage" of "12th – Percentage" in a table. */
  const asked = (field) => field.asks || field.label;

  /** "Duration" of "Duration Month"; '' when a label isn't about a beginning and an end. */
  function spanOf(label) {
    const whole = label.replace(/\s+\(?(?:day|month|year|dd|mm|mmm|yyyy|yy)s?\)?$/i, '');
    return SPAN.test(whole) ? whole : SPAN.test(label) ? label : '';
  }

  // The second box of "Duration [ ] to [ ]", when only that one has a name of its own
  const UNTIL = /^(?:to|till|until|through|up\s?to|and|end(?:s|ed|ing)?)(?:\s+(?:date|on|day|month|year|mm|yyyy))?$/i;

  /**
   * One label for a beginning and an end ("Duration": month, year, month, year): the first half
   * is the start, or what comes before the "to". A single box takes both.
   */
  function placeSpans(fields) {
    const types = { work: ['workStartDate', 'workEndDate', 'workPeriod'], education: ['eduStartYear', 'eduEndYear', 'eduPeriod'] };
    const set = (field, fieldType, label) => Object.assign(field, { fieldType, label, profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[fieldType] || null, wasGuess: false });
    for (let i = 0; i < fields.length; i++) {
      if (fields[i].fieldType !== 'period') continue;
      const span = spanOf(asked(fields[i]));
      const isOfSpan = (field) => field.fieldType === 'period' && spanOf(asked(field)) === span;
      const together = [fields[i]];
      while (fields[i + together.length] && isOfSpan(fields[i + together.length])) together.push(fields[i + together.length]);
      const until = [];
      const isUntil = (field) => !['checkbox', 'radio'].includes(field.control) && (UNTIL.test(field.label) || (until.length > 0 && isOfSpan(field)));
      while (fields[i + together.length + until.length] && isUntil(fields[i + together.length + until.length])) until.push(fields[i + together.length + until.length]);
      const section = ['work', 'education'].includes(fields[i].section) ? fields[i].section : sectionBeside(fields, i);
      const parts = together.map(field => datePartOf(field));
      const half = together.length / 2;
      if (section && until.length > 0 && together.length <= 3 && until.length <= 3) {
        [together, until].forEach((side, end) => side.forEach(field => {
          const part = datePartOf(field);
          field.datePart = part || undefined;
          field.section = section;
          set(field, types[section][end], `${span} – ${end ? 'end' : 'start'}${part ? ` ${part}` : ''}`);
        }));
        i += until.length;
      } else if (section && together.length === 1) {
        // One box for both. "Years" of a job may be how many there were
        const isYear = section === 'education' && /^(?:year|yr)$/i.test(asked(fields[i])); // "Year" beside a degree is when you passed
        const takesText = ['text', 'textarea'].includes(fields[i].control) && !OriginFillFormats.wantsNumber(fields[i].element) && fields[i].element.type !== 'tel';
        if (isYear) set(fields[i], 'eduEndYear', fields[i].label);
        else if (takesText && !(section === 'work' && /^years?$/i.test(asked(fields[i])))) set(fields[i], types[section][2], fields[i].label);
        else fields[i].fieldType = null;
      }
      else if (section && [1, 2, 3].includes(half) && parts.every((part, at) => part === parts[(at + half) % parts.length])) {
        together.forEach((field, at) => {
          field.datePart = parts[at] || undefined;
          field.section = section;
          set(field, types[section][at < half ? 0 : 1], `${span} – ${at < half ? 'start' : 'end'}${parts[at] ? ` ${parts[at]}` : ''}`);
        });
      } else {
        together.forEach(field => { field.fieldType = null; });
      }
      i += together.length - 1;
    }
  }

  /** Whether the fields around one are about a job or a school. */
  function sectionBeside(fields, at) {
    const near = fields.slice(Math.max(0, at - 5), at + 9).filter(f => f.section === 'work' || f.section === 'education');
    const [first] = near.sort((a, b) => Math.abs(fields.indexOf(a) - at) - Math.abs(fields.indexOf(b) - at));
    return first ? first.section : null;
  }

  const saysTitle = (label) => /^title$/i.test(label);
  const COURTESY_TITLE = /^(mr|mrs|ms|miss|mx|dr|doctor|prof(essor)?|sir|madam|herr|frau|sr|sra)\.?$/i;
  /** "Mr.", "Mrs.", "Ms.", "Dr."… */
  const isTitleList = (texts) => texts.filter(text => COURTESY_TITLE.test(text.trim())).length >= 2;

  const isList = (field) => ['select', 'combobox', 'listbox'].includes(field.control);

  /**
   * A phone box with a list for the country code beside it takes the rest of the number. In
   * such a pair the list may only be called "Country" (Greenhouse: "India +91") or, like the
   * box, "Phone Number" (Oracle).
   */
  function markPhoneCodes(fields) {
    const setCode = (list) => {
      if (list.fieldType === 'phone') list.label = `${list.label} – country code`;
      list.fieldType = 'phoneCountryCode';
      list.confidence = 'high';
    };
    fields.forEach((field, i) => {
      if (field.fieldType !== 'phone' || !isList(field)) return;
      // A list beside your number is for its code, or for which phone it is
      const texts = field.control === 'select' ? Array.from(field.element.options).map(o => o.textContent) : [];
      if (texts.some(text => /^\s*(mobile|cell|home|landline)\b/i.test(text))) field.fieldType = 'phoneType';
      else if (fields[i + 1] && fields[i + 1].fieldType === 'phone' && !isList(fields[i + 1])) setCode(field);
      else if (field.control !== 'combobox') field.fieldType = null; // Your number isn't in any list
    });
    fields.filter(f => f.fieldType === 'phone').forEach(phone => {
      const start = phone.element.parentElement;
      const box = start && (start.closest('fieldset, [role="group"]') || start.closest('[class*="phone" i]'));
      const inBox = box ? fields.filter(f => f !== phone && isList(f) && box.contains(f.element)) : [];
      const beside = inBox.length === 1 && fields.filter(f => box.contains(f.element)).length <= 4 ? inBox[0] : null;
      if (beside && (!beside.fieldType || beside.fieldType === 'country')) setCode(beside);
      phone.codeList = !!beside || fields.some(f => f.fieldType === 'phoneCountryCode' && isList(f));
    });
  }

  /** "Link 1", "Link 2": your LinkedIn, GitHub and websites, those without a box of their own. */
  function placeLinks(fields, profile) {
    const open = fields.filter(field => field.wasGuess && field.fieldType === 'website');
    if (open.length === 0) return;
    const hasOwnBox = (type) => fields.some(f => f.fieldType === type && !open.includes(f));
    const valueOf = (type) => OriginFillFieldMapper.resolveFieldValue(profile, type);
    const left = ['linkedIn', 'github'].filter(type => !hasOwnBox(type) && valueOf(type));
    if (!hasOwnBox('website')) left.push(...OriginFillFieldMapper.getWebsites(profile).map(() => 'website'));
    open.forEach((field, i) => {
      field.fieldType = left[i] || null;
      field.profilePath = OriginFillFieldMapper.FIELD_TO_PROFILE[left[i]] || null;
    });
  }

  // ─── One of Yours in Each Box ──────────────────────────────────

  const COUNT = '(?:\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)';
  const KIND = '(?:(?:please\\s+)?(?:list|mention|enter|name|give|add)\\s+)?(?:(?:your|the|any|best|key|core|main|top|technical|professional|relevant|it|computer|software)\\s+)*';
  // "Skill 1", "2. Language", "Top 3 skills 1"; `single`: one is asked for, but maybe only once
  const SERIES = [['skills', 'skill'], ['languages', 'language'], ['certifications', 'certifi(?:cate|cation)']].map(([of, word]) => {
    const thing = `${KIND}(?:${COUNT}\\s+)?${KIND}${word}s?(?:\\s+(?:names?|known|spoken))?`;
    return {
      of,
      numbered: new RegExp(`^${thing}\\s*(?:#|no\\.?|number|[-–—:])?\\s*\\(?\\d{1,2}\\)?$|^\\(?#?\\d{1,2}(?:st|nd|rd|th)?[.):]?\\s*[-–]?\\s*${thing}$`, 'i'),
      single: new RegExp(`^${KIND}${word}(?:\\s+name)?$`, 'i')
    };
  });
  const RANKED_SKILL = /^(?:your\s+)?(?:first|second|third|fourth|fifth|primary|secondary|tertiary)\s+(?:(?:key|core|main|technical)\s+)?skill(?:\s+name)?$/i;

  /** Whether a label asks for one of your skills, languages or certificates; `isSure`: also when it is the only one. */
  function seriesOf(label) {
    if (RANKED_SKILL.test(label)) return { of: 'skills', isSure: true };
    const found = SERIES.find(kind => kind.numbered.test(label) || kind.single.test(label));
    return found ? { of: found.of, isSure: found.numbered.test(label) } : null;
  }

  /**
   * "Skill 1", "Skill 2" and "Skill 3", or "Language" twice: one of yours in each, not all of them
   * in every box. "Years of experience" beside such a box is about that one.
   */
  function placeSeries(fields) {
    const named = (field) => field.numbered || field.label || '';
    const takesOne = (field) => ['text', 'select', 'combobox', 'listbox'].includes(field.control) && !field.oneOf && !field.element.multiple &&
      !['work', 'education', OriginFillFieldMapper.SOMEONE_ELSE].includes(field.section) && [null, undefined, 'series', 'skills', 'certifications'].includes(field.fieldType) &&
      !OriginFillLists.takesSeveral(field.element) && !(field.control === 'text' && OriginFillTags.isTagBox(field.element));
    const found = fields.map(field => (takesOne(field) ? seriesOf(named(field)) : null));
    const bare = (label) => String(label || '').replace(/^\(?#?\d+(?:st|nd|rd|th)?[.):]?\s*|[\s#(–—:-]*\d+\)?$/gi, '').toLowerCase();
    // "Primary skill" and "Secondary skill" up here don't go with "Skill 1" and "Skill 2" down there
    const groups = new Map();
    fields.forEach((field, i) => {
      if (!found[i]) return;
      const key = `${found[i].of} ${RANKED_SKILL.test(field.label) ? '' : bare(named(field))}`;
      groups.set(key, [...(groups.get(key) || []), i]);
    });
    groups.forEach(places => {
      const [{ of, isSure }] = places.map(i => found[i]);
      if (places.length === 1 && !isSure) return;
      const boxes = places.map(i => fields[i]);
      boxes.forEach((field, at) => {
        const textIn = (box) => String(readValue(box) || '').trim();
        Object.assign(field, {
          label: field.numbered || field.label, fieldType: of === 'languages' ? null : of, confidence: 'high', wasGuess: false, profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[of] || null,
          series: { of, own: () => textIn(field), others: () => boxes.filter(box => box !== field).map(textIn).filter(Boolean), before: () => boxes.slice(0, at).filter(box => !textIn(box)).length }
        });
      });
      // What stands between two of them is about the first, and comes again after the last
      const details = new Set();
      places.slice(1).forEach((place, k) => fields.slice(places[k] + 1, place).forEach(field => { details.add(bare(field.label)); field.ofItem = true; }));
      fields.slice(places[places.length - 1] + 1, places[places.length - 1] + 1 + details.size).forEach(field => { if (details.has(bare(field.label))) field.ofItem = true; });
      const lines = new Set(boxes.map(field => field.line).filter(Boolean));
      fields.forEach(field => { if (lines.has(field.line) && !boxes.includes(field)) field.ofItem = true; });
    });
    fields.forEach(field => { if (field.fieldType === 'series') field.fieldType = null; });
  }

  const JUST_A_NUMBER = /^\(?#?\s*(\d{1,2})\s*[.):]?$/;

  /** "Top 3 skills" over boxes that are only numbered: "Top 3 skills 1". */
  function numberedLabel(element, own) {
    const labelIn = (el) => OriginFillDetector.getInputLabel(el);
    const isNumbered = (el) => !labelIn(el) || JUST_A_NUMBER.test(labelIn(el));
    for (let box = element.parentElement, depth = 0; box && box !== document.body && depth < 6; box = box.parentElement, depth++) {
      const boxes = Array.from(box.querySelectorAll('input:not([type="hidden"]), select, textarea')).filter(OriginFillDom.isVisible);
      if (boxes.length < 2) continue;
      if (boxes.length > 10 || !boxes.every(isNumbered)) return own;
      const label = `${groupQuestionText(boxes).replace(/[\s:–-]+$/, '')} ${boxes.indexOf(element) + 1}`;
      if (label.length > 3) return seriesOf(label) ? label : own;
    }
    return own;
  }

  // Drop-downs drawn without form controls
  const DRAWN_LISTS = '[aria-haspopup="listbox"]:not(input):not(select), [role="combobox"]:not(input):not(select), ' +
    'input[readonly][aria-haspopup="listbox"], input[readonly][role="combobox"]';

  const LINK_LABEL = /^((web|website|profile|online)\s+)?(link|url)\s*#?\s*\d+$/i;

  const WHEN = /\b(dates?|when|start|begin|join(ing)?|availab(le|ility)|from|until|till|since|end|last\s+working|birth|dob|expir(y|es|ation)|issued?|valid|graduation|passing|completion)\b/i;

  /**
   * The boxes that make up one answer: a date ("Earliest start date" + "Day", "Month", "Year"),
   * or an amount ("Total experience" in "Years" and "Months").
   */
  function markParts(fields) {
    // "Experience (in years)" over two boxes called workExperience.years and workExperience.months
    const unitOf = (field) => (`${field.element.name || ''} ${field.element.id || ''}`.match(/(year|month)s?\d*(?=\s|$)/i) || [])[1];
    fields.forEach((field, i) => {
      const next = fields[i + 1];
      if (!next || field.label !== next.label || !/\bexp(erience)?\b/i.test(field.label)) return;
      const [own, other] = [field, next].map(f => (unitOf(f) || '').toLowerCase());
      if (own && other && own !== other) [field.amountPart, next.amountPart] = [own, other];
    });

    const parts = fields.map(field => String(field.label).match(/^(.*\S)\s+\(?(?:in\s+)?(day|month|year|dd|mm|yyyy)s?\)?$/i));
    fields.forEach((field, i) => {
      const [, whole, part] = parts[i] || [];
      const isBeside = (j) => parts[j] && parts[j][1] === whole && parts[j][2] !== part;
      if (!whole || ![i - 2, i - 1, i + 1, i + 2].some(isBeside)) return;
      if (WHEN.test(whole)) field.datePart = Formats.datePart(part);
      else if (/\bexp(erience)?\b/i.test(whole) && !/^d/i.test(part)) field.amountPart = Formats.datePart(part);
    });
  }

  const PAY = /\b(salary|ctc|compensation|pay|package|remuneration|wages?)\b/i;
  const CURRENCY = /^[A-Z]{3}\b|[$€£¥₹]|\b(?:rupees?|dollars?|euros?|pounds?|dirhams?|yen|yuan|riyals?|francs?)\b/;
  const PAY_PERIOD = /^(?:per\s+|a\s+)?(?:hour(?:ly)?|hr|day|daily|week(?:ly)?|bi-?\s?weekly|fortnight(?:ly)?|month(?:ly)?|year(?:ly)?|annum|annual(?:ly)?)$/i;

  /** The lists beside a salary, for its currency and for what it is paid by. The box between takes the bare amount. */
  function markMoney(fields) {
    fields.forEach((field, i) => {
      if (!isList(field) || !PAY.test(field.label)) return;
      const texts = (field.control === 'select' ? Array.from(field.element.options).filter(o => o.value !== '').map(o => o.textContent) : [readValue(field) || ''])
        .map(text => text.trim()).filter(text => text && !/^(select|choose|not\s+available)\b/i.test(text));
      const mostly = (pattern) => texts.length > 0 && texts.filter(text => pattern.test(text)).length >= texts.length * 0.6;
      if (texts.some(text => /\d/.test(text))) return; // "₹ 3–5 Lakhs"
      field.moneyPart = mostly(CURRENCY) ? 'currency' : mostly(PAY_PERIOD) ? 'period' : null;
      if (!field.moneyPart) return;
      fields.slice(Math.max(0, i - 2), i + 3).filter(near => near.control === 'text' && near.label === field.label).forEach(near => { near.inFull = true; });
    });
  }

  const SIGNATURE = /\b(e-?\s?sign(ature)?|signature|sign(ed|ing)?\s+(here|below|this|the)|(electronically|digitally)\s+sign(ed)?|to\s+sign)\b/i;
  const NAMES = ['fullName', 'firstName', 'middleName', 'lastName', 'preferredName', 'preferredFullName'];

  /** Whether typing a name here signs a statement: the label says so, or the heading it stands under. */
  function isSignature(element, label, fieldType) {
    if (!fieldType) return /^(\w+\s+)?(e-?\s?|electronic\s+|digital\s+)?(signature|sign\s+here)$/i.test(label);
    if (!NAMES.includes(fieldType)) return false;
    if (SIGNATURE.test(label)) return true;
    for (let box = element.parentElement, depth = 0; box && box !== document.body && depth < 8; box = box.parentElement, depth++) {
      if (box.querySelectorAll('input:not([type="hidden"]), select, textarea').length > 3) return false;
      const heading = box.querySelector('legend, h1, h2, h3, h4, h5, h6, [role="heading"]');
      const title = heading ? heading.textContent : box.getAttribute('aria-label');
      if (title && title.trim()) return SIGNATURE.test(title);
    }
    return false;
  }

  const DATE_WORD = /^((select|choose|enter)\s+)?(a\s+)?(day|month|year|dd|mm|mmm|yyyy|yy)$/i;

  /**
   * The label of a "Day", "Month" or "Year" box with what the date is: "From" + "Month",
   * "Date of birth" + "Year".
   */
  function wholeDateLabel(element, label) {
    const hint = hintOf(element);
    // "Duration" before four lists, "Date of birth" before three
    const isShared = () => !!OriginFillDetector.rowLabelOf(element) || !!OriginFillTables.placeOf(element);
    if (label && !DATE_WORD.test(label) && DATE_WORD.test(hint) && !Formats.datePart(label) && isShared()) return `${label} ${hint}`;
    const own = DATE_WORD.test(label) ? label : !label && DATE_WORD.test(hint) ? hint : '';
    if (!own) return label;
    const isPart = (el) => DATE_WORD.test(OriginFillDetector.getInputLabel(el)) || DATE_WORD.test(hintOf(el)) || !!Formats.datePart(el.placeholder || el.name || el.id);
    let box = element.parentElement;
    for (let depth = 0; box && depth < 10; depth++, box = box.parentElement) {
      const parts = Array.from(box.querySelectorAll(`select, input:not([type="hidden"]), ${DRAWN_LISTS}`)).filter(el => el === element || el.tagName === 'SELECT' || OriginFillDom.isVisible(el));
      if (parts.length > 6 || (parts.length > 3 && !parts.every(isPart))) break;
      if (parts.length < 2) continue;
      if (depth >= 4 && !parts.every(isPart)) break; // Too far away to belong together otherwise
      const lead = joinerBefore(box, parts, element) || groupQuestionText(parts);
      if (lead && !DATE_WORD.test(lead)) return `${lead} ${own.replace(/^(select|choose|enter)\s+/i, '')}`;
    }
    return own;
  }

  /** The "to" of a row like [Month] [Year] to [Month] [Year], for the boxes after it. */
  function joinerBefore(box, parts, element) {
    for (let at = parts.indexOf(element); at > 0; at--) {
      const between = OriginFillDom.cleanLabel(OriginFillDetector.shownText(box, `input, select, textarea, button, ${DRAWN_LISTS}`, undefined, parts[at - 1], parts[at]));
      if (between) return UNTIL.test(between) ? between : '';
    }
    return '';
  }

  /** What a box or list says while it is empty; for a drawn list that is set, the part of a date it holds. */
  function hintOf(element) {
    if (element.tagName === 'SELECT') return element.options.length ? element.options[0].textContent.trim() : '';
    if (element.tagName === 'INPUT') return element.placeholder || '';
    const shown = OriginFillDom.cleanLabel(OriginFillDom.getText(element));
    if (DATE_WORD.test(shown)) return shown;
    return /^(?:19|20)\d{2}$/.test(shown) ? 'Year' : Formats.monthOf(shown) ? 'Month' : '';
  }

  // The code of a country as lists show it: "+91", "(+91)", "India (+91)", "IN | 91"
  const DIAL_CODE = /^(?:[^+\d]*\(?\+\s?\d{1,4}(?:[\s-]\d{1,4})?\)?|[A-Z]{2,3}\s*[|:–-]\s*\d{1,4})$/;
  const listsDialCodes = (texts) => texts.length >= 5 && texts.filter(text => DIAL_CODE.test(text.trim())).length >= texts.length * 0.6;

  // Two dates under one label: "Duration", "Employment period", "Dates attended"
  const SPAN = /^(?:(?:employment|work(?:ing|ed)?|job|service|course|study|education(?:al)?|academic|project)\s+)?(?:duration|period|tenure|time\s?(?:line|period|frame)|dates?|from\s*(?:-|–|—|\/|&|and|to)*\s*(?:to|till|until)|(?:dates?|years?|months?|period|duration)\s+(?:attended|employed|worked|of\s+(?:employment|work|service|study|studies|course|attendance))|years?)(?:\s+of\s+(?:employment|work|service|study|(?:the\s+)?course|attendance|stay))?(?:\s*\((?!\s*in\b)[^)]*\))?$/i;

  /** Whether Yes and No are what there is to choose from. */
  function saysYesNo(texts) {
    const said = texts.map(text => text.trim().toLowerCase()).filter(Boolean);
    return said.length >= 2 && said.length <= 4 && said.some(text => /^yes\b/.test(text)) && said.some(text => /^no\b/.test(text));
  }

  /** Whether a list offers degrees or levels of study; `bare`: names of degrees and nothing more. */
  function listsDegrees(texts, bare) {
    const said = texts.filter(text => text && !OriginFillFuzzyMatch.otherOptionScore(text) && !/^[\W]*(select|choose|please)\b/i.test(text));
    const isDegree = (text) => !!OriginFillFuzzyMatch.degreeName(text, true) || (!bare && text.length <= 40 && !!OriginFillFuzzyMatch.degreeLevel(text));
    return said.length >= 3 && said.filter(isDegree).length >= said.length * 0.6;
  }

  const BARE_ANSWER = /^(yes|i\s+(agree|accept|consent|acknowledge|confirm|understand|certify)|agreed?|accept(ed)?|acknowledged?|confirm(ed)?|understood)\b.{0,12}$/i;

  /**
   * Build a field descriptor for one control.
   * @param {HTMLElement} element
   * @param {Object|null} profile - Lets unrecognised questions through when a saved answer fits
   * @returns {Object|null}
   */
  function describe(element, profile) {
    let control = controlKind(element);
    let label = wholeDateLabel(element, OriginFillDetector.getInputLabel(element));
    let radios = null;
    let checkboxes = null;
    let unnamed = false;

    if (control === 'radio') {
      const scope = element.getRootNode().querySelectorAll ? element.getRootNode() : document;
      radios = element.name
        ? Array.from(scope.querySelectorAll(`input[type="radio"][name="${CSS.escape(element.name)}"]`))
        : Array.from((element.closest('fieldset, [role="radiogroup"]') || element.parentElement).querySelectorAll('input[type="radio"]'));
      const question = groupQuestionText(radios);
      unnamed = !question && radios.length > 1;
      label = question || label;
    } else if (control === 'checkbox') {
      const group = checkboxGroup(element);
      if (group.length > 1) {
        checkboxes = group;
        control = 'checkboxGroup';
        const question = groupQuestionText(group);
        unnamed = !question;
        label = question || label;
      } else if (BARE_ANSWER.test(label)) {
        // "I acknowledge" alone doesn't say what
        const question = groupQuestionText([element]);
        if (question) label = `${question} — ${label}`;
      }
    }
    if (['text', 'select', 'combobox'].includes(control) && (!label || JUST_A_NUMBER.test(label))) label = numberedLabel(element, label);
    const options = radios || checkboxes;
    const { section, index, entry, whose, asks, numbered, line, isRepeat } = inTable(element, label, profile);
    const choices = options ? options.map(radioLabel) : control === 'select' ? Array.from(element.options).filter(o => o.value !== '').map(o => o.textContent.trim()) : [];
    const polar = saysYesNo(choices);

    let detection;
    if (options) {
      const hints = [element.name].filter(Boolean);
      const result = OriginFillFieldMapper.classifyText({ label: unnamed ? '' : asks, hints, control: 'choice', section, polar, several: control === 'checkboxGroup' });
      detection = { ...result, profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[result.fieldType] || null };
    } else {
      detection = OriginFillFieldMapper.detectFieldType(element, asks, { section, polar, several: !!element.multiple || (control === 'combobox' && OriginFillLists.takesSeveral(element)) });
    }
    // "Education background: 12th, Diploma, Graduate…", "Post graduation stream: MCA, MBA, M.Sc.…"
    if (listsDegrees(choices, detection.fieldType === 'fieldOfStudy') && (detection.fieldType === 'fieldOfStudy' || (!detection.fieldType && /\b(education\w*|qualification)\b/i.test(label))) && section !== OriginFillFieldMapper.SOMEONE_ELSE) {
      detection = { fieldType: 'degree', confidence: 'high', profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE.degree };
    }

    let wasGuess = false;
    let hinted = null;
    if (!options && control !== 'file' && (BARE_DATE.test(label) || BARE_RESULT.test(label)) && !['work', 'education', OriginFillFieldMapper.SOMEONE_ELSE].includes(section)) {
      wasGuess = true;
      hinted = detection;
      detection = { fieldType: 'bare', confidence: 'high', profilePath: null };
    } else if (control === 'select' && listsDialCodes(choices) && [null, undefined, 'phone', 'phoneType'].includes(detection.fieldType)) {
      detection = { fieldType: 'phoneCountryCode', confidence: 'high', profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE.phoneCountryCode };
      label = label ? `${label} – country code` : 'Country code';
    } else if (control === 'select' && isTitleList(choices) && NAMES.includes(detection.fieldType) && section !== OriginFillFieldMapper.SOMEONE_ELSE) {
      detection = { fieldType: 'prefix', confidence: 'high', profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE.prefix };
      label = `${label} – title`;
    }
    if (!detection.fieldType && control !== 'file' && section !== OriginFillFieldMapper.SOMEONE_ELSE) {
      if (!options && /^location$/i.test(label)) {
        wasGuess = true;
        detection = { fieldType: 'currentLocation', confidence: 'low', profilePath: null };
      } else if (control === 'text' && LINK_LABEL.test(label) && [null, 'website'].includes(section)) {
        wasGuess = true;
        detection = { fieldType: 'website', confidence: 'high', profilePath: null };
      } else if (!options && seriesOf(numbered || label)) {
        wasGuess = true;
        detection = { fieldType: 'series', confidence: 'high', profilePath: null };
      } else if (saysTitle(label) && (options ? isTitleList(options.map(radioLabel)) : isList({ control }))) {
        wasGuess = !options;
        detection = { fieldType: 'prefix', confidence: 'high', profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE.prefix };
      } else if (!options && spanOf(asks)) {
        wasGuess = true;
        detection = { fieldType: 'period', confidence: 'high', profilePath: null };
      }
    }

    const savedAnswer = !detection.fieldType && profile && label
      ? OriginFillFieldMapper.findSavedAnswer(profile, label)
      : null;
    const contextText = options ? `${label} ${options.map(radioLabel).join(' ')}` : '';
    const required = isRequired(options || [element]);
    const signs = control === 'text' && isSignature(element, label, detection.fieldType);
    // What only you can answer is listed for the first row of a table, not for each
    const isListed = () => (required || !isRepeat) && worthListing(unnamed ? '' : label, contextText, required, control, polar);
    if (!detection.fieldType && !savedAnswer && !signs && !isListed()) return null;

    return {
      element,
      wrapper: element.closest('.form-group, .field, .application-question, fieldset, li, div') || element.parentElement,
      control,
      controls: options || [element],
      parts: radios ? { radios } : checkboxes ? { checkboxes } : null,
      dropZone: null,
      label: label || element.name || element.id || detection.fieldType,
      contextText,
      unnamed,
      automationId: element.getAttribute('data-automation-id') || '',
      fieldType: detection.fieldType,
      required,
      section: section || OriginFillFieldMapper.SECTION_OF_FIELD[detection.fieldType] || null,
      index,
      entry,
      whose,
      asks: whose ? asks : undefined,
      numbered,
      line,
      profilePath: detection.profilePath,
      inputType: OriginFillFieldMapper.getInputType(element),
      confidence: detection.confidence,
      wasGuess,
      hinted,
      polar,
      isSignature: signs,
      source: 'generic'
    };
  }

  const YOURS_ALONE = ['fullName', 'firstName', 'middleName', 'lastName', 'preferredName', 'email', 'phone', 'dateOfBirth', 'gender'];

  /**
   * The part of the form a box is in and what it asks for. In a table the heading says what, and
   * the start of the row whose it is: "12th – Percentage".
   * @returns {{ section: string|null, index: number|null, entry: string|null, asks: string,
   *   whose?: string, numbered?: string, line?: string, isRepeat?: boolean }} `numbered`: "Skill 2"
   *   for the second row under "Skill"; `line`: the same for the boxes of one row
   */
  function inTable(element, label, profile) {
    const context = OriginFillFieldMapper.detectSectionContext(element);
    const cell = OriginFillTables.placeOf(element);
    if (!cell || !cell.isHeaded) return { ...context, asks: label };
    const isNamed = label === cell.label || label.startsWith(`${cell.label} `);
    const section = cell.section || context.section;
    const isEntry = section === 'work' || section === 'education';
    const whose = cell.whose && isNamed ? cell.whose : undefined;
    const typeOf = (text) => OriginFillFieldMapper.classifyText({ label: text, section }).fieldType;
    let asks = isNamed ? label.replace(cell.label, cell.asks) : label;
    if (isEntry && /^place$/i.test(asks)) asks = 'Location';
    if (whose) {
      // The profile has no school called "10th", but maybe an answer for its marks
      const isElsewhere = section === 'education' && OriginFillFieldMapper.isExam(whose) &&
        OriginFillFieldMapper.schoolCalled(whose, profile) >= OriginFillFieldMapper.getEducationEntries(profile).length;
      if (isElsewhere || YOURS_ALONE.includes(typeOf(asks))) asks = label;
      else if (!typeOf(asks)) asks = [label, `${whose} ${cell.asks}`].find(typeOf) || asks;
    }
    return {
      section, index: context.index, asks, whose,
      entry: isEntry && cell.entry ? `${section}-${cell.entry}` : context.entry,
      isRepeat: cell.number > 0 && !whose,
      line: cell.line,
      // One row of "Skill" and "Years of experience" has room for one skill too
      numbered: isNamed && !whose && (cell.count > 1 || cell.isDetailed) && !RANKED_SKILL.test(cell.asks) ? `${cell.asks} ${cell.number + 1}` : undefined
    };
  }

  /**
   * The lists that take jobs, schools and skills one at a time: each is one thing to do, after
   * the entries it has on show. A form that is open for an entry goes with its list.
   */
  function placeLists(fields, profile) {
    const own = OriginFillOracle.findLists();
    let lists = own.length ? own : OriginFillEntries.findLists(fields, profile);
    // "Title" and "Summary" only mean something once it's known what the block around them is for
    const isKnown = (el, section) => { const [control] = OriginFillDom.deepQueryAll(el, 'input, select, textarea'); return !control || OriginFillFieldMapper.detectSectionContext(control).section === section; };
    const unknown = own.length ? [] : lists.flatMap(list => list.blocks.filter(({ el }) => el && list.section !== 'skills' && !isKnown(el, list.section)).map(({ el }) => ({ el, section: list.section })));
    if (unknown.length) {
      unknown.forEach(({ el, section }) => OriginFillFieldMapper.markSection(el, section));
      fields.splice(0, fields.length, ...collect(document, profile));
      lists = OriginFillEntries.findLists(fields, profile);
    }
    lists.forEach(list => {
      fields.splice(0, fields.length, ...fields.filter(field => !list.site.isInForm(list, field.element)));
      const shown = (list.blocks || []).flatMap(block => block.fields);
      const last = Math.max(...shown.map(field => fields.indexOf(field)), -1);
      const next = fields.findIndex(field => list.add.compareDocumentPosition(field.element) & Node.DOCUMENT_POSITION_FOLLOWING); // eslint-disable-line no-bitwise
      fields.splice(last >= 0 ? last + 1 : next >= 0 ? next : fields.length, 0, describeList(list));
    });
  }

  /** A list whose entries are added one at a time. */
  function describeList(list) {
    return {
      element: list.add,
      wrapper: list.box,
      control: 'entries',
      controls: [list.add],
      parts: null,
      dropZone: null,
      list,
      label: list.label,
      contextText: '',
      automationId: '',
      fieldType: `${list.section}List`,
      required: list.site.isRequired(list),
      section: list.section,
      index: 0,
      entry: null,
      profilePath: list.path,
      inputType: 'entries',
      confidence: 'high',
      source: 'list'
    };
  }

  /**
   * Whether a question without a profile value belongs in the report: a common question, one
   * the person must answer, or one only they may (legal status, health, pay…).
   */
  function worthListing(label, contextText, required, control, polar) {
    if (!label && !contextText) return false;
    return required || !!OriginFillFAQ.match(label, contextText, { control, polar }) ||
      OriginFillFieldMapper.isSensitiveText(label, { isTextarea: control === 'textarea' || control === 'richtext' }).isSensitive;
  }

  const REQUIRED_MARK = /[*✱∗]|\(\s*required\s*\)|\brequired\s*$/i;

  /** Marked as required by attribute, or by the "*" in its label. */
  function isRequired(controls) {
    if (controls.some(el => el.required || el.getAttribute('aria-required') === 'true')) return true;
    const [first] = controls;
    const root = first.getRootNode();
    if (controls.length > 1) {
      const group = first.closest('fieldset, [role="radiogroup"], [role="group"]');
      if (group && group.getAttribute('aria-required') === 'true') return true;
      return REQUIRED_MARK.test(groupQuestionSource(controls).trim()) || (!groupQuestion(controls) && REQUIRED_MARK.test(OriginFillTables.asWritten(controls)));
    }
    const labels = [
      first.id && root.querySelector ? root.querySelector(`label[for="${CSS.escape(first.id)}"]`) : null,
      first.closest('label'),
      ...(first.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => root.getElementById ? root.getElementById(id) : null)
    ];
    if (!labels.some(Boolean)) labels.push(OriginFillDetector.rowLabelOf(first));
    return labels.some(el => el && REQUIRED_MARK.test(el.textContent.trim())) || (!labels.some(Boolean) && REQUIRED_MARK.test(OriginFillTables.asWritten(controls)));
  }

  function controlKind(element) {
    const tag = element.tagName;
    if (tag === 'SELECT') return 'select';
    if (tag === 'TEXTAREA') return 'textarea';
    if (element.getAttribute('contenteditable') === 'true') return 'richtext';
    switch ((element.type || 'text').toLowerCase()) {
      case 'checkbox': return 'checkbox';
      case 'radio': return 'radio';
      case 'file': return 'file';
      case 'date':
      case 'month': return 'native-date';
    }
    if (element.readOnly && element.tagName === 'INPUT') return 'datepicker';
    if (element.getAttribute('role') === 'combobox' || /^(list|both)$/.test(element.getAttribute('aria-autocomplete') || '')) return 'combobox';
    return OriginFillLists.hasSuggestions(element) ? 'combobox' : 'text';
  }

  /**
   * The question a group of options answers (fieldset legend or labelled group), as written.
   * A box around more than these options names a part of the form, not the question.
   */
  function groupQuestion(inputs) {
    const group = inputs[0].closest('fieldset, [role="radiogroup"], [role="group"]');
    if (!group) return '';
    const others = Array.from(group.querySelectorAll('input:not([type="hidden"]), select, textarea'))
      .filter(el => !inputs.includes(el) && !inputs.some(input => input.contains(el) || (input.type && input.type === el.type && input.name === el.name)));
    if (others.length > 1) return ''; // One more may be the "Other, please specify" box
    const legend = group.querySelector('legend');
    if (legend) return OriginFillDetector.shownText(legend) || legend.textContent;
    const labelledBy = group.getAttribute('aria-labelledby');
    if (labelledBy) {
      const root = group.getRootNode();
      return labelledBy.split(/\s+/).map(id => ((root.getElementById && root.getElementById(id)) || document.getElementById(id))?.textContent || '').join(' ');
    }
    return group.getAttribute('aria-label') || '';
  }

  /**
   * The tick boxes answering the same question as this one: same name, or the other boxes of
   * its option list. A lone box (a consent tick) is its own, and so is each of several
   * declarations in one frame ("I agree to…", "I certify…").
   * @param {HTMLInputElement} box
   * @returns {HTMLInputElement[]}
   */
  function checkboxGroup(box) {
    const usable = (list) => list.filter(b => !b.disabled && isShown(b));
    if (box.name) {
      const scope = box.form || (box.getRootNode().querySelectorAll ? box.getRootNode() : document);
      // Some forms name a box after its text: "Prefer not to say" is in several questions
      const question = box.closest('fieldset, [role="group"]');
      const named = usable(Array.from(scope.querySelectorAll(`input[type="checkbox"][name="${CSS.escape(box.name)}"]`))
        .filter(b => b.closest('fieldset, [role="group"]') === question));
      if (OriginFillTables.isInEachRow(named)) return [box];
      if (named.length > 1) return named;
    }
    const OTHERS = 'input:not([type="checkbox"]):not([type="hidden"]), select, textarea';
    const list = box.closest('fieldset, [role="group"], ul, ol');
    if (list && !list.querySelector(OTHERS)) {
      const boxes = usable(Array.from(list.querySelectorAll('input[type="checkbox"]')));
      if (boxes.length > 1 && boxes.length <= 30) {
        if (hasBothAnswers(boxes) || !boxes.some(isDeclaration)) return boxes;
      }
      // "Hispanic or Latino" says something by itself too, but here it's one of the answers
      if (boxes.length > 1 && boxes.length <= 80) return !boxes.every(isAgreement) && asksForChoice(groupQuestionText(boxes)) ? boxes : [box];
    }
    // "Yes, I have a disability" / "No, I don't" / "I do not want to answer" in plain <div>s
    for (let el = box.parentElement, depth = 0; el && el !== document.body && depth < 5; el = el.parentElement, depth++) {
      if (el.querySelector(OTHERS)) break;
      const boxes = Array.from(el.querySelectorAll('input[type="checkbox"]'));
      if (boxes.length > 6) break;
      if (boxes.length > 1 && hasBothAnswers(boxes)) return usable(boxes);
    }
    return [box];
  }

  const STATEMENT = /^(i|we|by\s+\w+ing)\b/i;
  // "Race", "Veteran status" or anything put as a question, but not "Declarations"
  const asksForChoice = (question) => {
    if (/\?\s*$/.test(question) || /\b(select|choose|check|tick|mark|pick)\s+(all|any|one|the|your|as)\b|\b(apply|applies)\s*\)?\s*$/i.test(question)) return true;
    const common = question && OriginFillFAQ.match(question);
    return !!common && common.group !== 'consent';
  };
  const AGREES = /^(i|we|by\s+\w+ing)\b.{0,60}\b(agree|consent|certify|confirm|acknowledge|understand|accept|declare|attest|affirm|authori[sz]e|have\s+read)\b/i;
  const isAgreement = (box) => AGREES.test(radioLabel(box)) || ((OriginFillFAQ.match(radioLabel(box), '', { control: 'checkbox' }) || {}).group === 'consent');
  const isDeclaration = (box) => STATEMENT.test(radioLabel(box)) || !!OriginFillFAQ.match(radioLabel(box), '', { control: 'checkbox' });
  const hasBothAnswers = (boxes) => [/^yes\b/i, /^no\b/i].every(answer => boxes.some(box => answer.test(radioLabel(box))));

  /**
   * The question a group of options answers when it has no <legend>: the text just before its
   * options, inside or next to their container (Lever's "Pronouns" above its tick boxes,
   * Ashby's "Gender" above its radio buttons).
   * @param {HTMLElement[]} inputs - The options
   * @returns {string}
   */
  function groupQuestionText(inputs) {
    return OriginFillDom.cleanLabel(groupQuestionSource(inputs));
  }

  /** The same as written, with any "*" that marks it required. */
  function groupQuestionSource(inputs) {
    const fromMarkup = groupQuestion(inputs) || OriginFillTables.questionOf(inputs);
    if (OriginFillDom.cleanLabel(fromMarkup)) return fromMarkup;

    const skip = 'input, select, textarea, button, script, style, [aria-hidden="true"]';
    const usable = (text, shorten) => {
      const clean = OriginFillDom.cleanLabel(text);
      if (!clean || /^[\s\d+()\-–—.,:;*#/\\|]*$/.test(clean)) return '';
      return clean.length <= 300 ? text : shorten ? shorten() || endOf(text) : '';
    };
    let container = commonAncestor(inputs);
    for (let depth = 0; container && container !== document.body && depth < 4; depth++) {
      // <fieldset><label>Gender</label><div>…options…</div></fieldset>
      const lead = [];
      for (const child of container.children) {
        if (inputs.some(input => child.contains(input))) break;
        lead.push(child);
      }
      const before = usable(OriginFillDetector.shownText(lead, skip), () => shortestAsk(lead, skip));
      if (before) return before;
      // <div class="label">Pronouns</div><ul>…options…</ul>. A long text here is read together
      // with what is above it, one level up
      let prev = container.previousElementSibling;
      while (prev && prev.previousElementSibling && OriginFillDetector.isExplanation(prev)) prev = prev.previousElementSibling;
      if (prev && !prev.querySelector('input:not([type="hidden"]), select, textarea')) {
        const text = usable(OriginFillDetector.shownText(prev, skip));
        if (text) return text;
      }
      container = container.parentElement;
    }
    return '';
  }

  /** The part of a long text that holds the question: "Race" above a page of definitions. */
  function shortestAsk(parts, skip) {
    const texts = parts.map(el => ({ el, text: OriginFillDetector.shownText(el, skip) }))
      .filter(({ el, text }) => /\p{L}/u.test(text) && OriginFillDom.cleanLabel(text).length <= 300 && !/^\s*\(/.test(text) && !OriginFillDetector.isExplanation(el)).reverse();
    const best = texts.find(({ text }) => /\?[\s*✱∗]*$/.test(text)) || texts.find(({ el }) => el.matches('label, legend')) || texts[0];
    return best ? best.text : '';
  }

  /** The question at the end of a long introduction: its last sentence. */
  function endOf(text) {
    const sentences = text.match(/[^.?!]+(?:[.?!]+(?!\s|$)[^.?!]*)*[.?!]*[\s*✱∗]*/g) || [];
    let end = '';
    while (sentences.length && end.trim().split(/\s+/).length < 4) end = sentences.pop() + end;
    return OriginFillDom.cleanLabel(end).length <= 300 ? end.trim() : '';
  }

  function commonAncestor(elements) {
    let node = elements[0].parentElement;
    while (node && !elements.every(el => node.contains(el))) node = node.parentElement;
    return node;
  }

  /**
   * The value a field currently holds, for "already filled" checks.
   * @param {Object} field
   * @returns {string|boolean|null}
   */
  function readValue(field) {
    const shown = valueIn(field);
    // A list for the month that says "Month" is still empty
    return isList(field) && DATE_WORD.test(shown || '') && datePartOf(field) ? null : shown;
  }

  function valueIn(field) {
    const el = field.element;
    if (!el || !el.isConnected) return null;
    switch (field.control) {
      case 'checkbox':
        return el.checked;
      case 'radio': {
        const checked = field.parts.radios.find(r => r.checked);
        return checked ? radioLabel(checked) : null;
      }
      case 'checkboxGroup': {
        const ticked = field.parts.checkboxes.filter(b => b.checked).map(radioLabel);
        return ticked.length ? ticked.join(', ') : null;
      }
      case 'ariaRadio':
      case 'buttonChoice':
      case 'ariaCheckbox': {
        if (field.control === 'ariaCheckbox' && field.parts.options.length === 1) return isPicked(field.parts.options[0]);
        const picked = field.parts.options.filter(isPicked).map(optionText);
        return picked.length ? picked.join(', ') : null;
      }
      case 'listbox': {
        return OriginFillLists.buttonValue(el) || null;
      }
      case 'combobox':
        return OriginFillLists.comboValue(el) || null;
      case 'select':
        if (el.multiple) return Array.from(el.selectedOptions).filter(o => o.value !== '').map(o => o.textContent.trim()).join(', ') || null;
        return el.value ? (el.options[el.selectedIndex]?.textContent.trim() || el.value) : null;
      case 'richtext':
        return (OriginFillTags.isTagBox(el) ? OriginFillTags.valueOf(el) : OriginFillDom.getText(el)) || null;
      case 'file':
        return null;
      case 'text':
        return el.value || (OriginFillTags.isTagBox(el) ? OriginFillTags.valueOf(el) : '') || null;
      default:
        return el.value || null;
    }
  }

  // ─── Generic Fill Logic ────────────────────────────────────────

  /**
   * Fill a generic form field.
   *
   * @param {Object} field - Descriptor from getFields()
   * @param {any} value
   * @returns {Promise<{ success: boolean, note: string }>}
   */
  async function fillField(field, value, context = {}) {
    if (value === undefined || value === null || value === '') {
      return { success: false, note: 'Empty value' };
    }

    const element = field.element;
    const { place } = context;
    const asText = (c) => (c === true ? 'Yes' : c === false ? 'No' : String(c));
    let wordings = (context.candidates && context.candidates.length
      ? context.candidates
      : OriginFillFieldMapper.getValueAliases(field.fieldType, value)).map(asText);
    // Several answers (skills, languages): each with its own wordings
    const many = context.many || (Array.isArray(value) ? value.filter(Boolean).map(v => OriginFillFieldMapper.getValueAliases(field.fieldType, v)) : null);
    // A college or course the list doesn't have gets "Other" / "Not listed"
    const allowOther = OriginFillFieldMapper.allowsOtherOption(field.fieldType);
    const choice = { fieldType: field.fieldType, place, many };
    const list = { allowOther, place, many };
    let dated = null;
    const withNote = (result) => (dated && dated.note && result.success ? { ...result, note: [result.note, dated.note].filter(Boolean).join('; ') } : result);
    try {
      if (['select', 'combobox', 'listbox'].includes(field.control)) {
        dated = dateOf(field, value, context);
        if (dated) {
          const part = datePartOf(field);
          wordings = Formats.dateWordings(dated.date, part);
          const onlyYear = (missing) => ({ success: false, skip: true, note: `Your profile has only the year here — add the ${missing} in Settings` });
          if (wordings.length === 0) return onlyYear(part);
          if (field.control === 'select') {
            const result = await OriginFillDom.selectNativeOption(element, wordings, { fieldType: field.fieldType });
            // "May 2026" or "December 2026"?
            const isThatYear = (o) => o.textContent.includes(dated.date.year) && NAMES_MONTH.test(o.textContent);
            return !result.success && !dated.date.month && Array.from(element.options).some(isThatYear) ? onlyYear('month') : withNote(result);
          }
        }
      }
      switch (field.control) {
        case 'select': {
          // A list that loads its options as you type has (almost) none in the page yet
          const widget = OriginFillLists.enhancedWidget(element);
          if (widget && OriginFillLists.loadsOptionsAsYouType(element)) return await OriginFillLists.fillWidgetList(field, widget, wordings, list);
          return await OriginFillDom.selectNativeOption(element, wordings, { ...choice, allowOther });
        }
        case 'checkbox':
          return await OriginFillDom.setCheckbox(element, value === true || /^(true|yes|y|1)$/i.test(String(value)));
        case 'radio':
          return await OriginFillDom.chooseRadio(field.parts.radios, wordings, radioLabel, choice);
        case 'checkboxGroup':
          return await OriginFillDom.chooseCheckboxes(field.parts.checkboxes, wordings, radioLabel, choice);
        case 'ariaRadio':
        case 'buttonChoice':
          return await chooseOption(field, wordings, choice);
        case 'ariaCheckbox':
          return field.parts.options.length === 1
            ? await OriginFillDom.setCheckbox(field.parts.options[0], value === true || /^(true|yes|y|1)$/i.test(String(value)))
            : await OriginFillDom.chooseCheckboxes(field.parts.options, wordings, optionText, choice);
        case 'listbox':
          return withNote(await OriginFillLists.fillListboxButton(field, wordings, list));
        case 'richtext': {
          const tagged = many && OriginFillTags.isTagBox(element) && await OriginFillTags.fill(element, many);
          return tagged || await OriginFillDom.fillRichText(element, toText(field, value));
        }
        case 'combobox':
          return withNote(await OriginFillLists.fillCombobox(field, wordings, { ...list, text: dated ? wordings[0] : toText(field, value) }));
        case 'datepicker': {
          dated = dateOf(field, value, context);
          return dated ? withNote(await OriginFillCalendar.pick(element, dated.date, { ends: OriginFillFieldMapper.isEnd(field) })) : { success: false, note: `"${toText(field, value)}" isn't a date — pick one yourself` };
        }
        case 'file':
          return { success: false, note: 'File uploads are handled by the filler' };
        default:
          if (field.fieldType === 'phone' && !field.codeList && element.closest('.iti, .intl-tel-input')) {
            return await fillFlagPhone(field, String(value), context.profile);
          }
          if (many && field.control === 'text' && OriginFillTags.isTagBox(element)) {
            const tagged = await OriginFillTags.fill(element, many);
            if (tagged) return tagged;
          }
          return await fillBox(field, value, context);
      }
    } catch (err) {
      OriginFillLogger.error('Generic fillField error:', err);
      return { success: false, note: err.message };
    }
  }

  // ─── One box ───────────────────────────────────────────────────

  const DATE_TYPES = new Set(['workStartDate', 'workEndDate', 'eduStartYear', 'eduEndYear', 'todayDate']);
  const NAMES_MONTH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|spring|summer|fall|autumn|winter)/i;

  /** Which part of a date a field holds, going by its options, its label, then its placeholder and name. */
  function datePartOf(field) {
    const el = field.element;
    return field.datePart || (field.control === 'select' && Formats.datePartOfOptions(Array.from(el.options).map(o => o.textContent))) || Formats.datePart(field.label) || Formats.datePart(el.placeholder) || Formats.datePart(el.name) || Formats.datePart(el.id);
  }

  /**
   * The date a value stands for, when the field asks for one.
   * @returns {{ date: Object, note: string }|null}
   */
  function dateOf(field, value, { profile, isDate }) {
    if (Array.isArray(value) || typeof value === 'boolean') return null;
    const asked = !!field.datePart || ['native-date', 'datepicker'].includes(field.control) || (field.element.tagName === 'INPUT' && Formats.hasDateFormat(field.element));
    if (!asked && !isDate && !DATE_TYPES.has(field.fieldType)) return null;
    const date = OriginFillFieldMapper.parseDate(value, OriginFillFieldMapper.dateOrderFor(profile));
    if (date && !date.current) return { date, note: '' };
    const fromToday = asked ? Formats.dateAfter(String(value)) : null; // "30 days" → a date
    return fromToday ? { date: fromToday, note: `"${value}" from today — please check` } : null;
  }

  /**
   * What to type into a box: the value in the shape it asks for, then other shapes to try when
   * the page refuses that.
   * @returns {{ forms: string[], note: string }}
   */
  function boxForms(field, value, context = {}) {
    const el = field.element;
    const text = toText(field, value);
    const { profile } = context;
    if (el.tagName === 'INPUT' && !Array.isArray(value) && typeof value !== 'boolean') {
      const dated = dateOf(field, value, context);
      if (dated) {
        // A graduation or start "year" box unless it says otherwise
        const yearOnly = /^edu/.test(field.fieldType || '') && !Formats.hasDateFormat(el) && !/\b(date|month)\b/i.test(field.label) ? 'year' : null;
        const written = Formats.dateFor(el, dated.date, { order: OriginFillFieldMapper.dateOrderFor(profile), part: datePartOf(field) || yearOnly, ends: OriginFillFieldMapper.isEnd(field) });
        return { forms: [written.text], note: [dated.note, written.note].filter(Boolean).join('; ') };
      }
      if (field.fieldType === 'eduEndMonth' && (Formats.wantsNumber(el) || el.maxLength === 2 || /^\s*mm\s*$/i.test(el.placeholder || ''))) {
        return { forms: OriginFillFieldMapper.getValueAliases('eduEndMonth', text).filter(v => /^\d+$/.test(v)), note: '' };
      }
      if (field.fieldType === 'phone') {
        return { forms: Formats.phoneForms(el, text, { dialCode: dialCodeOf(profile), hasCodeList: field.codeList, label: field.label }), note: '' };
      }
      if ((Formats.wantsNumber(el) || Formats.namesUnit(field.label) || field.inFull || field.numeric) && !/^\s*\d+(\.\d+)?\s*$/.test(text)) {
        const number = Formats.numberFor(text, field.label, { inFull: field.inFull });
        const doubt = number && field.isUnitGuessed && !text.replace(/,/g, '').includes(number.text) ? `Entered ${number.text} for "${text}" — please check the unit` : '';
        if (number) return { forms: [number.text], note: number.note || doubt };
      }
    }
    // Half a link or e-mail address is no use to anyone
    if (el.maxLength > 0 && text.length > el.maxLength && /^(?:https?:\/\/|www\.)\S+$|^[^\s@]+@[^\s@]+$/i.test(text)) {
      const bare = text.replace(/^(?:https?:\/\/)?(?:www\.)?/i, '').replace(/\/$/, '');
      return bare.length <= el.maxLength ? { forms: [bare], note: '' } : { forms: [], note: '', leave: true };
    }
    const { text: fitted, note } = Formats.fitLength(text, el.maxLength);
    return { forms: [fitted], note };
  }

  async function fillBox(field, value, context) {
    const el = field.element;
    const dated = el.tagName === 'INPUT' ? dateOf(field, value, context) : null;
    if (dated) {
      // Its calendar knows whether 05/06 is May or June here
      if (OriginFillCalendar.isAttached(el) && !Formats.hasDateFormat(el)) {
        const picked = await OriginFillCalendar.pick(el, dated.date, { ends: OriginFillFieldMapper.isEnd(field) });
        if (picked.success) return { ...picked, note: [picked.note, dated.note].filter(Boolean).join('; ') };
      }
      OriginFillDom.focus(el); // Some turn into a real date box once you are in them
    }
    const { forms, note, leave } = boxForms(field, value, context);
    let result = { success: false, skip: !!leave, note: `"${toText(field, value)}" is too long for this box` };
    for (const text of forms) {
      result = await OriginFillDom.fillText(el, text);
      if (result.success && !Formats.complaint(el)) break;
    }
    const problem = result.success ? Formats.complaint(el) : '';
    return { ...result, note: [result.note, note, problem && `The form doesn't accept this: ${problem}`].filter(Boolean).join('; ') };
  }

  /** Whether a text box already holds what would be typed, or a list the part of the date it is for. */
  function holds(field, value, context) {
    if (isList(field)) {
      const [shown, dated] = [readValue(field), dateOf(field, value, context)];
      return !!shown && !!dated && Formats.dateWordings(dated.date, datePartOf(field)).some(wording => OriginFillFuzzyMatch.isSameText(wording, shown));
    }
    if (field.control === 'datepicker') {
      const dated = dateOf(field, value, context);
      return !!dated && OriginFillCalendar.shows(field.element, dated.date);
    }
    if (!['text', 'textarea', 'native-date'].includes(field.control)) return false;
    const current = field.element.value.trim();
    return !!current && boxForms(field, value, context).forms.some(form => form.trim() === current || OriginFillDom.isReformatted(current, form));
  }

  /** The person's calling code: "+91". */
  function dialCodeOf(profile) {
    const personal = (profile && profile.personal) || {};
    const own = String(personal.phoneCountryCode || '').match(/\d{1,4}/) || String(personal.phone || '').match(/^\s*\+\s*(\d{1,4})(?=[\s.\-(])/);
    const code = own ? own[1] || own[0] : OriginFillFieldMapper.dialCodeForCountry(personal.country);
    return code ? `+${code}` : '';
  }

  function toText(field, value) {
    if (Array.isArray(value)) return ['skills', 'certifications'].includes(field.fieldType) ? value.join(', ') : value.filter(Boolean).join('\n');
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return String(value);
  }

  function radioLabel(radio) {
    if (radio.id) {
      const root = radio.getRootNode().querySelector ? radio.getRootNode() : document;
      const label = root.querySelector(`label[for="${CSS.escape(radio.id)}"]`);
      if (label) return OriginFillDom.cleanLabel(label.textContent);
    }
    const parent = radio.closest('label');
    return OriginFillDom.cleanLabel(parent ? parent.textContent : radio.getAttribute('aria-label')) || OriginFillTables.optionText(radio) || OriginFillDom.cleanLabel(radio.value);
  }

  /**
   * Phone inputs with a country-flag picker (intl-tel-input, used by Yello and many others):
   * choose the country in the picker, then type the national number.
   */
  async function fillFlagPhone(field, phone, profile) {
    const input = field.element;
    const picker = input.closest('.iti, .intl-tel-input');
    const dialCode = dialCodeOf(profile).slice(1);
    const national = Formats.nationalNumber(phone, dialCode);

    let note = '';
    const shown = OriginFillDom.getText(picker.querySelector('.iti__selected-dial-code, .selected-dial-code'));
    if (dialCode && shown.replace(/\D/g, '') !== dialCode) {
      const switched = await chooseDialCode(picker, dialCode, profile?.personal?.country);
      if (!switched) note = `Couldn't switch the country code to +${dialCode}`;
    }

    const result = await OriginFillDom.fillText(input, dialCode ? national : phone);
    return { success: result.success, note: [result.note, note].filter(Boolean).join('; ') };
  }

  async function chooseDialCode(picker, dialCode, countryName) {
    const flag = picker.querySelector('.iti__selected-flag, .iti__selected-country, .selected-flag');
    if (!flag) return false;
    OriginFillDom.click(flag);

    const items = await OriginFillDom.waitFor(() => {
      const found = Array.from(document.querySelectorAll(`[data-dial-code="${dialCode}"]`));
      return found.length ? found : null;
    }, { timeout: 1500 });
    if (!items) return false;

    // Several countries share a code (+1): prefer the profile's country
    const names = OriginFillFieldMapper.getValueAliases('country', countryName || '');
    const item = items.find(li => names.some(n => n && OriginFillDom.getText(li).toLowerCase().includes(n.toLowerCase()))) || items[0];
    OriginFillDom.scrollIntoView(item);
    OriginFillDom.click(item);

    return !!(await OriginFillDom.waitFor(() =>
      OriginFillDom.getText(picker.querySelector('.iti__selected-dial-code, .selected-dial-code')).replace(/\D/g, '') === dialCode ||
      picker.querySelector(`.iti__selected-flag[title*="+${dialCode}"], .iti__selected-country[title*="+${dialCode}"]`), { timeout: 1000 }));
  }

  // ─── Questions without form controls ───────────────────────────

  /**
   * Choice questions built from ARIA roles or buttons instead of form controls: role=radio
   * options (Google Forms, React UI kits), role=checkbox boxes, and Yes / No button pairs.
   */
  function collectChoiceWidgets(root, profile, results) {
    const groups = new Map(); // container → { control, options }
    OriginFillDom.deepQueryAll(root, '[role="radio"], [role="checkbox"]').forEach(el => {
      if (el.matches('input') || el.closest('#originfill-panel-host') || !OriginFillDom.isVisible(el) || isOutsideForm(el)) return;
      const role = el.getAttribute('role');
      const container = el.closest(role === 'radio' ? '[role="radiogroup"]' : '[role="group"], [role="list"], fieldset') ||
        (el.parentElement && el.parentElement.parentElement);
      // Real radio buttons dressed up with roles are handled as radio buttons, unless those are
      // hidden helpers and the role elements are what people click (Workable)
      if (!container || container.querySelector('input[type="radio"]:not([aria-hidden="true"]), input[type="checkbox"]:not([aria-hidden="true"])')) return;
      if (!groups.has(container)) groups.set(container, { control: role === 'radio' ? 'ariaRadio' : 'ariaCheckbox', options: [] });
      groups.get(container).options.push(el);
    });

    OriginFillDom.deepQueryAll(root, 'button, [role="button"]').forEach(button => {
      const container = button.parentElement;
      if (!container || groups.has(container) || !/^(yes|no)$/i.test(OriginFillDom.getText(button))) return;
      const buttons = yesNoButtons(container);
      if (!buttons || container.querySelector('input:not([type="hidden"]):not([type="checkbox"]), select, textarea')) return;
      groups.set(container, { control: 'buttonChoice', options: buttons });
    });

    groups.forEach(({ control, options }, container) => {
      const single = control === 'ariaCheckbox' && options.length === 1;
      const label = single
        ? (ariaName(options[0]) || OriginFillDetector.getInputLabel(options[0]))
        : (ariaName(container) || groupQuestionText(options));
      if (!label) return;
      const contextText = `${label} ${options.map(optionText).join(' ')}`;
      const { section, index, entry } = OriginFillFieldMapper.detectSectionContext(container);
      const classified = OriginFillFieldMapper.classifyText({ label, section, control: single ? 'checkbox' : 'choice', polar: saysYesNo(options.map(optionText)), several: control === 'ariaCheckbox' && !single });
      const saved = !classified.fieldType && profile ? OriginFillFieldMapper.findSavedAnswer(profile, label) : null;
      const required = container.getAttribute('aria-required') === 'true' || isRequired(options);
      if (!classified.fieldType && !saved && !worthListing(label, contextText, required, single ? 'checkbox' : control)) return;
      results.push({
        element: options[0],
        wrapper: container,
        control,
        controls: options,
        parts: { options },
        dropZone: null,
        label,
        contextText,
        automationId: '',
        fieldType: classified.fieldType,
        required,
        section: section || OriginFillFieldMapper.SECTION_OF_FIELD[classified.fieldType] || null,
        index,
        entry,
        profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[classified.fieldType] || null,
        inputType: single ? 'checkbox' : 'radio',
        confidence: classified.confidence,
        source: 'generic'
      });
    });
  }

  /**
   * Dropdowns drawn as a button with a pop-up list (MUI, Radix, Headless UI): role=combobox
   * or aria-haspopup=listbox on something that isn't an input.
   */
  function collectListboxButtons(root, profile, results) {
    OriginFillDom.deepQueryAll(root, DRAWN_LISTS).forEach(trigger => {
      if (trigger.closest(OriginFillLists.CONTAINER) || trigger.closest('.iti') || trigger.querySelector('input, select, textarea')) return;
      if (!OriginFillDom.isVisible(trigger) || isOutsideForm(trigger) || results.some(f => (f.controls || [f.element]).includes(trigger))) return;
      const isCode = DIAL_CODE.test(OriginFillDom.getText(trigger).trim());
      const label = wholeDateLabel(trigger, OriginFillDetector.getInputLabel(trigger)) || (isCode ? 'Country code' : '');
      if (!label) return;
      const { section, index, entry } = OriginFillFieldMapper.detectSectionContext(trigger);
      let classified = OriginFillFieldMapper.classifyText({ label, section, control: 'text' });
      const wasGuess = !classified.fieldType && section !== OriginFillFieldMapper.SOMEONE_ELSE && (saysTitle(label) || !!spanOf(label));
      if (wasGuess) classified = { fieldType: saysTitle(label) ? 'prefix' : 'period', confidence: 'high' };
      else if (isCode && !classified.fieldType) classified = { fieldType: 'phoneCountryCode', confidence: 'high' };
      const saved = !classified.fieldType && profile ? OriginFillFieldMapper.findSavedAnswer(profile, label) : null;
      const required = isRequired([trigger]);
      if (!classified.fieldType && !saved && !worthListing(label, '', required, 'listbox')) return;
      results.push({
        element: trigger,
        wrapper: trigger.parentElement,
        control: 'listbox',
        controls: [trigger],
        parts: null,
        dropZone: null,
        label,
        contextText: '',
        automationId: '',
        fieldType: classified.fieldType,
        required,
        section: section || OriginFillFieldMapper.SECTION_OF_FIELD[classified.fieldType] || null,
        index,
        entry,
        profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[classified.fieldType] || null,
        inputType: 'select',
        confidence: classified.confidence,
        wasGuess,
        source: 'generic'
      });
    });
  }

  function ariaName(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    const root = el.getRootNode();
    const text = ids.map(id => ((root.getElementById && root.getElementById(id)) || document.getElementById(id) || {}).textContent || '').join(' ');
    return OriginFillDom.cleanLabel(text || el.getAttribute('aria-label') || '');
  }

  function optionText(el) {
    return OriginFillDom.cleanLabel(el.getAttribute('aria-label') || OriginFillDom.getText(el) || el.getAttribute('data-value') || '');
  }

  /** Whether a role/button option shows as picked. */
  function isPicked(el) {
    if ('checked' in el && el.matches('input')) return el.checked;
    return ['aria-checked', 'aria-pressed', 'aria-selected'].some(a => el.getAttribute(a) === 'true') ||
      /^(on|checked|active|selected)$/i.test(el.getAttribute('data-state') || '');
  }

  /**
   * Click the option of a role=radio group or Yes/No button pair that matches the answer.
   * Buttons that show no picked state are trusted if their look changed.
   */
  async function chooseOption(field, candidates, { many, ...context }) {
    const options = field.parts.options.map(el => ({ el, text: optionText(el) }));
    const answers = many && many.length ? many : [candidates];
    const match = answers.map(wordings => OriginFillFuzzyMatch.pickOption(options, wordings, context)).find(Boolean);
    if (!match) return { success: false, note: `No option matches "${candidates[0]}" (options: ${options.map(o => o.text).join(', ')})` };
    if (isPicked(match.el)) return { success: true, note: '' };

    const before = match.el.className;
    OriginFillDom.scrollIntoView(match.el);
    OriginFillDom.click(match.el);
    const picked = await OriginFillDom.waitFor(() => isPicked(match.el), { timeout: 1200 });
    if (picked) return { success: true, note: '' };
    if (match.el.className !== before) return { success: true, note: '' };
    return { success: true, note: `Clicked "${match.text}" — please check it took` };
  }

  /**
   * Attach a résumé to a native file input.
   * @param {Object} field
   * @param {File} file
   * @returns {Promise<{ success: boolean, note: string }>}
   */
  async function uploadFile(field, file) {
    const input = field.element;
    const holdsFile = () => !!input.files && input.files.length > 0;
    if (Array.from(input.files || []).some(f => f.name === file.name) || showsFile(partOf(input), file.name)) return { success: true, note: 'Already attached', already: true };

    const part = partOf(input);
    const [busyBefore, shownBefore] = [new Set(busyMarks()), showsFile(document.body, file.name)];
    OriginFillDom.attachFile(input, null, file);
    await OriginFillDom.delay(300);
    let attached = holdsFile();
    // Some sites read the file now and write parts of the form themselves: let them finish
    await OriginFillDom.quiet({ still: 350, timeout: 2500 });
    const isBusy = () => busyMarks().some(el => !busyBefore.has(el));
    if (isBusy()) {
      await OriginFillDom.waitFor(() => !isBusy(), { timeout: OriginFillTiming.UPLOAD_TIMEOUT, interval: 150 });
      await OriginFillDom.quiet({ still: 400, timeout: 2500 });
    }
    // …or take the file and empty their box: then its name is on the page
    attached = holdsFile() || showsFile(part, file.name) || (!shownBefore && showsFile(document.body, file.name)) || (attached && !input.isConnected);
    return attached
      ? { success: true, note: '' }
      : { success: false, note: 'File not attached — upload it manually' };
  }

  const busyMarks = () => OriginFillDom.deepQueryAll(document, '[role="progressbar"], progress, [aria-busy="true"], [class*="spinner" i], [class*="loader" i], [class*="loading" i]').filter(el => OriginFillDom.isVisible(el));

  /** What belongs to an upload box: everything around it up to the next box. */
  function partOf(input) {
    let part = input.parentElement;
    for (let up = part, depth = 0; up && depth < 6 && !up.matches('form, main, body'); up = up.parentElement, depth++) {
      if (Array.from(up.querySelectorAll('input:not([type="hidden"]), select, textarea')).some(el => el !== input && (el.type === 'file' || OriginFillDom.isVisible(el)))) break;
      part = up;
    }
    return part;
  }

  /** Whether a part of the page names a file, also when cut short: "Asha_Verma_Res….pdf". */
  function showsFile(part, name) {
    if (!part || !part.isConnected) return false;
    const text = OriginFillDom.getText(part).toLowerCase();
    const whole = name.toLowerCase();
    const start = whole.replace(/\.[a-z]+$/, '').slice(0, 10);
    return text.includes(whole) || (start.length >= 8 && [`${start}…`, `${start}...`].some(cut => text.includes(cut))) ||
      (start.length === 10 && new RegExp(`${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\S*(?:…|\\.\\.\\.)`).test(text));
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    getFields,
    fillField,
    readValue,
    holds,
    uploadFile,
    isOutsideForm
  });
})();
