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
    if (OriginFillLists.isPickOnly(element)) return !!element.parentElement && OriginFillDom.isInSight(element.parentElement);
    return OriginFillDom.isInSight(element);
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
    const results = [];
    const seenRadioGroups = new Set();
    const seenCheckboxGroups = new Set();

    OriginFillDom.deepQueryAll(root, CONTROL_SELECTOR).forEach(element => {
      if (element.disabled) return;
      // Hidden helper inputs, but not the <select> behind a Select2 / Chosen box (also aria-hidden)
      if (element.getAttribute('aria-hidden') === 'true' && !(element.tagName === 'SELECT' && OriginFillLists.enhancedWidget(element))) return;
      // A read-only box that opens a list is a dropdown (handled with the button dropdowns)
      if (element.readOnly) return;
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
    results.forEach(field => placeLocation(field, results));
    results.splice(0, results.length, ...results.filter(field => field.fieldType || !field.wasGuess || field.required));
    markPhoneCodes(results);
    OriginFillFieldMapper.assignEntryIndexes(results, profile);
    lookAround(results);
    OriginFillLogger.info(`Generic: Found ${results.length} fillable fields`);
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
    fields.forEach(field => {
      if (field.fieldType === 'address' && ['text', 'textarea'].includes(field.control) && !/\b(street|line|1)\b/i.test(field.label) &&
        !has(['address2', 'city', 'state', 'zipCode', 'country', 'currentLocation'])) field.fieldType = 'fullAddress';
      if (field.fieldType === 'workEndDate') field.hasCurrentBox = fields.some(f => f.fieldType === 'isCurrent' && f.index === field.index);
    });
  }

  /**
   * A label that only says "Location": beside a job title or a college it's that entry's, on a
   * form that asks who you are it's where you live, and anywhere else (a list of jobs) it's
   * neither.
   */
  function placeLocation(field, fields) {
    if (!field.wasGuess) return;
    const PERSON = ['email', 'phone', 'firstName', 'lastName', 'fullName', 'resume'];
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
   * A phone box with a list for the country code beside it takes the rest of the number. In
   * such a pair the list may only be called "Country" (Greenhouse: "India +91").
   */
  function markPhoneCodes(fields) {
    const isList = (f) => ['select', 'combobox', 'listbox'].includes(f.control);
    fields.filter(f => f.fieldType === 'phone').forEach(phone => {
      const start = phone.element.parentElement;
      const box = start && (start.closest('fieldset, [role="group"]') || start.closest('[class*="phone" i]'));
      const inBox = box ? fields.filter(f => f !== phone && isList(f) && box.contains(f.element)) : [];
      const beside = inBox.length === 1 && fields.filter(f => box.contains(f.element)).length <= 4 ? inBox[0] : null;
      if (beside && (!beside.fieldType || beside.fieldType === 'country')) {
        beside.fieldType = 'phoneCountryCode';
        beside.confidence = 'high';
      }
      phone.codeList = !!beside || fields.some(f => f.fieldType === 'phoneCountryCode' && isList(f));
    });
  }

  const DATE_WORD = /^((select|choose|enter)\s+)?(a\s+)?(day|month|year|dd|mm|mmm|yyyy|yy)$/i;

  /**
   * The label of a "Day", "Month" or "Year" box with what the date is: "From" + "Month",
   * "Date of birth" + "Year".
   */
  function wholeDateLabel(element, label) {
    const hint = element.tagName === 'SELECT' && element.options.length ? element.options[0].textContent.trim() : element.placeholder || '';
    const own = DATE_WORD.test(label) ? label : !label && DATE_WORD.test(hint) ? hint : '';
    if (!own) return label;
    let box = element.parentElement;
    for (let depth = 0; box && depth < 4; depth++, box = box.parentElement) {
      const parts = Array.from(box.querySelectorAll('select, input:not([type="hidden"])'));
      if (parts.length > 3) break;
      if (parts.length < 2) continue;
      const lead = groupQuestionText(parts);
      if (lead && !DATE_WORD.test(lead)) return `${lead} ${own.replace(/^(select|choose|enter)\s+/i, '')}`;
    }
    return own;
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
    const options = radios || checkboxes;

    let detection;
    if (options) {
      const hints = [element.name].filter(Boolean);
      const { section } = OriginFillFieldMapper.detectSectionContext(element);
      const result = OriginFillFieldMapper.classifyText({ label: unnamed ? '' : label, hints, control: 'choice', section, several: control === 'checkboxGroup' });
      detection = { ...result, profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[result.fieldType] || null };
    } else {
      detection = OriginFillFieldMapper.detectFieldType(element, label, { several: !!element.multiple || (control === 'combobox' && OriginFillLists.takesSeveral(element)) });
    }

    const wasGuess = !detection.fieldType && !options && control !== 'file' && /^location$/i.test(label);
    if (wasGuess) detection = { fieldType: 'currentLocation', confidence: 'low', profilePath: null };

    const savedAnswer = !detection.fieldType && profile && label
      ? OriginFillFieldMapper.findSavedAnswer(profile, label)
      : null;
    const contextText = options ? `${label} ${options.map(radioLabel).join(' ')}` : '';
    const required = isRequired(options || [element]);
    if (!detection.fieldType && !savedAnswer && !worthListing(unnamed ? '' : label, contextText, required, control)) return null;

    const { section, index, entry } = OriginFillFieldMapper.detectSectionContext(element);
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
      profilePath: detection.profilePath,
      inputType: OriginFillFieldMapper.getInputType(element),
      confidence: detection.confidence,
      wasGuess,
      source: 'generic'
    };
  }

  /**
   * Whether a question without a profile value belongs in the report: a common question, one
   * the person must answer, or one only they may (legal status, health, pay…).
   */
  function worthListing(label, contextText, required, control) {
    if (!label && !contextText) return false;
    return required || !!OriginFillFAQ.match(label, contextText, { control }) ||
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
      return REQUIRED_MARK.test(groupQuestionSource(controls).trim());
    }
    const labels = [
      first.id && root.querySelector ? root.querySelector(`label[for="${CSS.escape(first.id)}"]`) : null,
      first.closest('label'),
      ...(first.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => root.getElementById ? root.getElementById(id) : null)
    ];
    return labels.some(el => el && REQUIRED_MARK.test(el.textContent.trim()));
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
    const fromMarkup = groupQuestion(inputs);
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
        return OriginFillDom.getText(el) || null;
      case 'file':
        return null;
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
    try {
      if (['select', 'combobox', 'listbox'].includes(field.control)) {
        const dated = dateOf(field, value, context);
        if (dated) {
          const part = (field.control === 'select' && Formats.datePartOfOptions(Array.from(element.options).map(o => o.textContent))) || datePartOf(field);
          wordings = Formats.dateWordings(dated.date, part);
          const onlyYear = (missing) => ({ success: false, skip: true, note: `Your profile has only the year here — add the ${missing} in Settings` });
          if (wordings.length === 0) return onlyYear(part);
          if (field.control === 'select') {
            const result = await OriginFillDom.selectNativeOption(element, wordings, { fieldType: field.fieldType });
            // "May 2026" or "December 2026"?
            const isThatYear = (o) => o.textContent.includes(dated.date.year) && NAMES_MONTH.test(o.textContent);
            return !result.success && !dated.date.month && Array.from(element.options).some(isThatYear) ? onlyYear('month') : result;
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
          return await OriginFillLists.fillListboxButton(field, wordings, list);
        case 'richtext':
          return await OriginFillDom.fillRichText(element, toText(field, value));
        case 'combobox':
          return await OriginFillLists.fillCombobox(field, wordings, { ...list, text: toText(field, value) });
        case 'file':
          return { success: false, note: 'File uploads are handled by the filler' };
        default:
          if (field.fieldType === 'phone' && element.closest('.iti, .intl-tel-input')) {
            return await fillFlagPhone(field, String(value), context.profile);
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

  /** Which part of a date a field holds, going by its label, then its placeholder and name. */
  function datePartOf(field) {
    const el = field.element;
    return Formats.datePart(field.label) || Formats.datePart(el.placeholder) || Formats.datePart(el.name) || Formats.datePart(el.id);
  }

  /**
   * The date a value stands for, when the field asks for one.
   * @returns {{ date: Object, note: string }|null}
   */
  function dateOf(field, value, { profile, isDate }) {
    if (Array.isArray(value) || typeof value === 'boolean') return null;
    const asked = field.control === 'native-date' || (field.element.tagName === 'INPUT' && Formats.hasDateFormat(field.element));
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
        const written = Formats.dateFor(el, dated.date, { order: OriginFillFieldMapper.dateOrderFor(profile), part: datePartOf(field) || yearOnly });
        return { forms: [written.text], note: [dated.note, written.note].filter(Boolean).join('; ') };
      }
      if (field.fieldType === 'eduEndMonth' && (Formats.wantsNumber(el) || el.maxLength === 2 || /^\s*mm\s*$/i.test(el.placeholder || ''))) {
        return { forms: OriginFillFieldMapper.getValueAliases('eduEndMonth', text).filter(v => /^\d+$/.test(v)), note: '' };
      }
      if (field.fieldType === 'phone') {
        return { forms: Formats.phoneForms(el, text, { dialCode: dialCodeOf(profile), hasCodeList: field.codeList, label: field.label }), note: '' };
      }
      if ((Formats.wantsNumber(el) || Formats.namesUnit(field.label)) && !/^\s*\d+(\.\d+)?\s*$/.test(text)) {
        const number = Formats.numberFor(text, field.label);
        if (number) return { forms: [number.text], note: number.note };
      }
    }
    const { text: fitted, note } = Formats.fitLength(text, el.maxLength);
    return { forms: [fitted], note };
  }

  async function fillBox(field, value, context) {
    const el = field.element;
    const { forms, note } = boxForms(field, value, context);
    let result = { success: false, note: `"${toText(field, value)}" is too long for this box` };
    for (const text of forms) {
      result = await OriginFillDom.fillText(el, text);
      if (result.success && !Formats.complaint(el)) break;
    }
    const problem = result.success ? Formats.complaint(el) : '';
    return { ...result, note: [result.note, note, problem && `The form doesn't accept this: ${problem}`].filter(Boolean).join('; ') };
  }

  /** Whether a text box already holds what would be typed. */
  function holds(field, value, context) {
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
    return OriginFillDom.cleanLabel(parent ? parent.textContent : (radio.getAttribute('aria-label') || radio.value));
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
      const classified = OriginFillFieldMapper.classifyText({ label, control: single ? 'checkbox' : 'choice', several: control === 'ariaCheckbox' && !single });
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
        section: OriginFillFieldMapper.SECTION_OF_FIELD[classified.fieldType] || null,
        index: null,
        entry: null,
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
    const triggers = '[aria-haspopup="listbox"]:not(input):not(select), [role="combobox"]:not(input):not(select), ' +
      'input[readonly][aria-haspopup="listbox"], input[readonly][role="combobox"]';
    OriginFillDom.deepQueryAll(root, triggers).forEach(trigger => {
      if (trigger.closest(OriginFillLists.CONTAINER) || trigger.closest('.iti') || trigger.querySelector('input, select, textarea')) return;
      if (!OriginFillDom.isVisible(trigger) || isOutsideForm(trigger) || results.some(f => (f.controls || [f.element]).includes(trigger))) return;
      const label = OriginFillDetector.getInputLabel(trigger);
      if (!label) return;
      const classified = OriginFillFieldMapper.classifyText({ label, control: 'text' });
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
        section: OriginFillFieldMapper.SECTION_OF_FIELD[classified.fieldType] || null,
        index: null,
        entry: null,
        profilePath: OriginFillFieldMapper.FIELD_TO_PROFILE[classified.fieldType] || null,
        inputType: 'select',
        confidence: classified.confidence,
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
    OriginFillDom.attachFile(field.element, null, file);
    await OriginFillDom.delay(300);
    const attached = field.element.files && field.element.files.length > 0;
    return attached
      ? { success: true, note: '' }
      : { success: false, note: 'File not attached — upload it manually' };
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
