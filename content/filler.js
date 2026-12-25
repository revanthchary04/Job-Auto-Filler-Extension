/**
 * OriginFill — Core Auto-Fill Engine
 * Orchestrates form filling using portal-specific adapters.
 * Reports progress, handles retries, and generates fill reports.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillFiller = (() => {
  'use strict';

  /** @type {boolean} Fill operation in progress */
  let _filling = false;

  /** @type {boolean} Cancel requested */
  let _cancelRequested = false;

  /** @type {Array} Fill results for current operation */
  let _currentResults = [];

  /** @type {HTMLElement[]} Field elements of the last report (same order as results) */
  let _resultElements = [];

  /** @type {Object|null} Last completed report */
  let _lastReport = null;

  /** @type {number} Fields seen in the last fill that OriginFill didn't recognise */
  let _unrecognized = 0;

  /** @type {number} Fill start timestamp */
  let _fillStartTime = 0;

  /** @type {Set<string>} Fields OriginFill has been over on each page; an automatic fill leaves them alone */
  const _visited = new Set();

  /** @type {WeakSet<Element>} Controls the person has typed or clicked in */
  const _edited = new WeakSet();

  /** @type {boolean} The fill running now was started by the page opening, not by the person */
  let _automatic = false;

  /** Extra passes after the first one, for fields that appear while filling */
  const MAX_EXTRA_PASSES = 2;
  /** "Add experience: Yes" opens the boxes for one more job, so there are more to come after it */
  const OPENS_ANOTHER = ['moreWork', 'moreEducation'];
  const MAX_PASSES = 15;

  // ─── Master Fill Function ──────────────────────────────────────

  /**
   * Fill all detected fields on the current page.
   *
   * @param {Object} profile - Active profile data
   * @param {string} portalType - Detected portal type
   * @param {Object} [options]
   * @param {string} [options.section='all'] - Section to fill (personal, education, workExperience, all)
   * @param {number} [options.fillDelay=150] - Delay between fields in ms
   * @param {boolean} [options.overwriteExisting=true] - Replace values already in fields
   * @param {{ section: string, index: number }} [options.turn] - The job or school the person
   *   picked for a form that has room for one
   * @param {boolean} [options.automatic=false] - Nobody asked for this fill ("Auto-fill each new
   *   page"): only empty fields OriginFill hasn't been over yet, and none the person has edited
   * @param {Function} [options.onProgress] - Progress callback(current, total, fieldName)
   * @param {Function} [options.onComplete] - Completion callback(report); null when an automatic
   *   fill found nothing to do
   * @returns {Promise<Object>} Fill report
   */
  async function fillAll(profile, portalType, options = {}) {
    if (_filling) {
      OriginFillLogger.warn('Fill already in progress');
      return { error: 'Fill already in progress' };
    }

    _filling = true;
    _automatic = !!options.automatic;
    _cancelRequested = false;
    _unrecognized = 0;
    _currentResults = [];
    _resultElements = [];
    _fillStartTime = performance.now();

    const section = options.section || OriginFillSections.ALL;
    const fillDelay = options.fillDelay ?? OriginFillTiming.FILL_DELAY_DEFAULT;
    const overwrite = options.overwriteExisting !== false && !_automatic;
    const onProgress = options.onProgress || (() => {});
    const onComplete = options.onComplete || (() => {});
    const adapter = getAdapter(portalType);
    const isWanted = (field) => !_automatic || isUntouched(field);
    OriginFillTurns.begin(options.turn);

    OriginFillLogger.time('Fill operation');
    OriginFillLogger.info(`Starting fill: portal=${portalType}, section=${section}`);

    // Tell the popup, unless it may come to nothing
    if (!_automatic) sendMessage(OriginFillMessages.FILL_PROGRESS, { phase: 'started', current: 0, total: 0, section });

    try {
      // Workday shows no Work Experience / Education entries until "Add" is clicked
      if (portalType === OriginFillPortals.WORKDAY) {
        const sections = sectionsToPrepare(section);
        if (sections.length) {
          onProgress(0, 0, 'Adding work & education entries');
          await OriginFillWorkday.prepareSections(profile, { sections });
        }
      }

      let fields = (await waitForFillableFields(adapter, section, profile)).filter(isWanted);

      if (fields.length === 0 && _automatic) {
        _filling = false;
        onComplete(null); // Nobody asked, so there is nothing to explain
        return null;
      }

      if (fields.length === 0 && !OriginFillTurns.isDone()) {
        OriginFillLogger.warn('No fillable fields found after wait');

        // Log "Detected Fields" diagnostic snapshot in debug mode
        if (OriginFillLogger.isEnabled()) logDiagnosticSnapshot();

        const errorReport = {
          success: false,
          status: 'no_fields',
          portalType,
          portalName: OriginFillDetector.getPortalDisplayName(portalType),
          totalFields: 0,
          successCount: 0,
          attentionCount: 0,
          failedCount: 0,
          skippedCount: 0,
          results: [],
          error: 'No fillable fields were detected on the current application page.'
        };

        _lastReport = errorReport;
        _filling = false;
        onComplete(errorReport);
        sendMessage(OriginFillMessages.FILL_ERROR, errorReport);
        return errorReport;
      }

      const progress = { done: 0, total: 0 };
      const step = (label) => {
        progress.done++;
        onProgress(progress.done, progress.total, label);
        sendMessage(OriginFillMessages.FILL_PROGRESS, { phase: 'filling', current: progress.done, total: progress.total, fieldName: label, section });
      };
      await fillInTurn(fields, () => filterBySection(fieldsOn(adapter, profile), section),
        { profile, adapter, overwrite, fillDelay, isWanted, progress, step });
      if (_cancelRequested) OriginFillLogger.warn('Fill cancelled by user');

      // Generate report
      OriginFillTurns.settle();
      const report = generateReport(_currentResults, portalType);
      report.cancelled = _cancelRequested;
      keepTurns();

      OriginFillLogger.timeEnd('Fill operation');
      OriginFillLogger.fillReport(_currentResults);

      _lastReport = report;
      _filling = false;
      onComplete(report);
      sendMessage(OriginFillMessages.FILL_COMPLETE, report);

      // Update stats (≈20 seconds saved per field filled)
      sendMessage(OriginFillMessages.STATS_UPDATED, {
        totalFills: 1,
        totalFieldsFilled: report.successCount + report.attentionCount,
        totalTimeSavedMinutes: Math.max(1, Math.round((report.successCount + report.attentionCount) / 3)),
        portal: portalType,
        fillSuccessRate: report.successRate
      });

      return report;

    } catch (err) {
      OriginFillLogger.error('Fill operation failed:', err);
      _filling = false;

      const errorReport = {
        ...generateReport(_currentResults, portalType),
        success: false,
        error: err.message
      };

      _lastReport = errorReport;
      sendMessage(OriginFillMessages.FILL_ERROR, errorReport);
      onComplete(errorReport);

      return errorReport;

    } finally {
      _filling = false;
    }
  }

  /**
   * Fill fields one after another, then those that come up because of it: picking a Country
   * rebuilds the address block, answering "Yes" opens follow-up questions.
   * @param {Object[]} fields
   * @param {() => Object[]} look - Finds the fields there are now
   * @param {Object} run - What this fill works with: { profile, adapter, overwrite, fillDelay,
   *   isWanted, progress, step, handled }; `handled`: set by a list for the entry it's filling,
   *   whose boxes the page is done with too
   */
  async function fillInTurn(fields, look, run) {
    const handled = new Set();
    const isDone = (key) => {
      handled.add(key);
      if (run.handled) run.handled.add(key);
    };
    const filled = [];
    const isBlank = (field) => isEmpty(run.adapter.readValue(field));
    const keyOf = (field) => (field.control === 'entries' ? field.fieldType : field.element); // A list's button is often drawn again
    // A box this fill has been over, drawn again since (the address, once the country is set), is a new one
    const over = new Map();
    const isWanted = (field) => run.isWanted(field) || (!isEdited(field) && over.has(signature(field)) && !over.get(signature(field)).isConnected);
    let isUploaded = false;
    let pass = 0;
    let lastPass = MAX_EXTRA_PASSES;
    const lookAgain = () => look().filter(f => !handled.has(keyOf(f)) && f.element.isConnected && isWanted(f) && !(isUploaded && f.fieldType === 'resume'));

    const fillOne = async (field, options) => {
      isDone(keyOf(field));
      _visited.add(signature(field));
      over.set(signature(field), field.element);
      run.step(field.label || field.automationId || field.fieldType || 'field');
      if (field.control === 'entries') {
        await fillList(field, { ...run, handled });
        return;
      }

      const outcome = await processField(field, run.profile, options);
      if (!outcome) { // Nothing worth reporting
        _unrecognized++;
        return;
      }

      const { followUp, ...result } = outcome;
      recordResult(result, field.element, field);
      // The "Please specify" box filled after picking "Other" gets its own row
      if (followUp) {
        isDone(followUp.element);
        recordResult(followUp.row, followUp.element, field);
      }

      if (result.changed && OPENS_ANOTHER.includes(field.fieldType)) lastPass = Math.min(pass + 1 + MAX_EXTRA_PASSES, MAX_PASSES);
      if (field.fieldType === 'resume') isUploaded = isUploaded || !!result.changed;
      else if (result.changed && !isBlank(field)) filled.push(field);
      if (result.status === OriginFillStatus.SUCCESS && result.changed && run.fillDelay > 0) {
        await delay(run.fillDelay);
      }
    };

    // The résumé goes first: some sites read it and write your name, jobs and schools themselves.
    // What they put in a box that was empty isn't something you typed
    const uploads = run.handled || run.adapter !== OriginFillGeneric ? [] : fields.filter(f => f.fieldType === 'resume' && isWanted(f));
    const blank = new Set(uploads.length ? fields.filter(f => f.control !== 'entries' && !uploads.includes(f) && isBlank(f)).map(signature) : []);
    run.progress.total += uploads.length;
    for (const upload of uploads) {
      if (_cancelRequested) return;
      await fillOne(upload, run);
    }
    if (uploads.length) fields = lookAgain();

    for (; pass <= lastPass && fields.length > 0; pass++) {
      run.progress.total += fields.length;
      const presets = presetsAmong(fields, isBlank);
      const isOurs = (field) => presets.has(field) || (isUploaded && blank.has(signature(field)) && !isEdited(field));
      for (const field of fields) {
        if (_cancelRequested) return;
        // Edited while the others were being filled, or drawn again: the next pass finds the new one
        if (!isWanted(field) || !field.element.isConnected) {
          run.progress.total--;
          continue;
        }
        await fillOne(field, isOurs(field) ? { ...run, overwrite: true } : run);
      }
      if (_cancelRequested) return;

      await delay(300);
      fields = lookAgain();
    }

    // Picking a state can empty the city chosen before it
    for (const field of filled.filter(f => f.element.isConnected && isBlank(f))) {
      if (_cancelRequested) return;
      const outcome = await processField(field, run.profile, run);
      if (!outcome) continue;
      const { followUp, ...result } = outcome;
      await delay(300);
      recordResult(isBlank(field) ? { ...result, status: OriginFillStatus.FAILED, note: 'The form keeps emptying this box' } : result, field.element, field);
    }
  }

  const ADDRESS = ['address', 'streetAddress', 'address2', 'city', 'state', 'zipCode'];

  /**
   * The lists that only show what the site starts with: the country code beside an empty phone
   * box, the country of an empty address. Your number and address go with your own country, so
   * these are set even when values already in a field are kept, unless you picked them yourself.
   */
  function presetsAmong(fields, isBlank) {
    const belongsTo = (field) => {
      if (field.fieldType === 'country') return fields.filter(f => ADDRESS.includes(f.fieldType) && f.index === field.index);
      if (field.fieldType !== 'phoneCountryCode') return [];
      const at = fields.indexOf(field);
      const distance = (f) => Math.abs(fields.indexOf(f) - at);
      return fields.filter(f => f.fieldType === 'phone').sort((a, b) => distance(a) - distance(b)).slice(0, 1);
    };
    return new Set(fields.filter(field => {
      const parts = belongsTo(field);
      return parts.length > 0 && parts.every(isBlank) && !isEdited(field);
    }));
  }

  function getAdapter(portalType) {
    return portalType === OriginFillPortals.WORKDAY ? OriginFillWorkday : OriginFillGeneric;
  }

  // ─── Automatic Fills ───────────────────────────────────────────

  /** The fields on the page, those of a form with room for one job or school set to the one whose turn it is. */
  function fieldsOn(adapter, profile) {
    const fields = adapter.getFields({ profile });
    return adapter === OriginFillGeneric ? OriginFillTurns.assign(fields, profile) : fields;
  }

  /** For when the form is saved on this page and comes back on another. */
  function keepTurns() {
    const turns = OriginFillTurns.toKeep();
    if (turns) sendMessage(OriginFillMessages.KEEP_TURNS, { url: window.location.href, turns });
  }

  /** A field by what it asks, so one drawn again (or a heading that changed) isn't new. */
  function signature(field) {
    return [window.location.pathname, field.section, field.index, field.label || field.automationId || field.fieldType].join('|');
  }

  const isEdited = (field) => [field.element, ...(field.controls || [])].some(el => _edited.has(el));
  const isUntouched = (field) => !_visited.has(signature(field)) && !isEdited(field);

  /**
   * Whether the form on the page is one OriginFill hasn't been over: the page just opened, or
   * the next step came up. A single follow-up question isn't a new form.
   * @param {Object} profile
   * @param {string} portalType
   * @returns {boolean}
   */
  function isNewForm(profile, portalType) {
    if (!_filling) OriginFillTurns.begin();
    const fields = fieldsOn(getAdapter(portalType), profile).filter(f => !f.ignore);
    const fresh = fields.filter(f => !_visited.has(signature(f)));
    return fresh.length > 0 && fresh.length >= fields.length / 2;
  }

  /** Leave the form on the page to the person: it was open before automatic filling could start. */
  function markVisited(profile, portalType) {
    getAdapter(portalType).getFields({ profile }).forEach(f => _visited.add(signature(f)));
  }

  /** Notes what the person edits themselves, and gives way when they type during an automatic fill. */
  function onPersonActs(event) {
    if (!event.isTrusted) return;
    const path = event.composedPath().filter(node => node.nodeType === 1);
    if (path.some(node => node.id === 'originfill-panel-host')) return;
    if (!_filling && (event.type === 'click' || event.key === 'Enter') && OriginFillTurns.notePress(path, event.type)) keepTurns();
    if (event.type === 'keydown') {
      if (_filling && _automatic) cancel();
      return;
    }
    if (_filling) return; // Rich-text editors report what OriginFill inserts as typed
    // A click on "Yes" counts for the question around the button
    (event.type === 'click' ? path.slice(0, 5) : path.slice(0, 1)).forEach(node => _edited.add(node));
  }

  const PERSON_EVENTS = ['input', 'change', 'click', 'keydown'];

  function watchPerson() {
    PERSON_EVENTS.forEach(type => document.addEventListener(type, onPersonActs, true));
  }

  function stopWatchingPerson() {
    PERSON_EVENTS.forEach(type => document.removeEventListener(type, onPersonActs, true));
  }

  /**
   * Add a report row. A field re-rendered between passes (e.g. the address block after picking
   * a Country) keeps a single row in the report: the latest one. Two fields with the same label
   * get a row each.
   */
  function recordResult({ field: name, ...result }, element, field) {
    result = { field: field.entryName ? `${name} (${field.entryName})` : name, ...result };
    const key = `${result.field}|${field.section || ''}|${field.index ?? ''}`;
    const existing = _currentResults.findIndex((r, i) => r.key === key && (_resultElements[i] === element || !_resultElements[i].isConnected));
    if (existing >= 0) {
      _currentResults[existing] = { ...result, key };
      _resultElements[existing] = element;
    } else {
      _currentResults.push({ ...result, key });
      _resultElements.push(element);
    }
  }

  function sectionsToPrepare(section) {
    switch (section) {
      case OriginFillSections.ALL: return ['work', 'education', 'website'];
      case OriginFillSections.WORK_EXPERIENCE: return ['work'];
      case OriginFillSections.EDUCATION: return ['education'];
      case OriginFillSections.PERSONAL: return ['website'];
      default: return [];
    }
  }

  // ─── Single Field ──────────────────────────────────────────────

  /**
   * Decide what to do with one field and do it.
   * @returns {Promise<Object|null>} Result row for the report, or null to leave it out
   */
  async function processField(field, profile, { adapter, overwrite }) {
    const label = field.label || field.automationId || field.fieldType || 'Field';
    const type = field.fieldType || 'question';
    const row = (status, value, note, extra = {}) => ({
      field: label,
      fieldType: type,
      status,
      value,
      note,
      ...extra
    });

    if (field.ignore || !field.element || !field.element.isConnected) return null;

    // ─── Résumé upload ───
    if (field.fieldType === 'resume') {
      const upload = await handleResumeUpload(field, profile, adapter);
      let status = OriginFillStatus.SUCCESS;
      if (!upload.fileName) status = OriginFillStatus.SKIPPED;          // Nothing saved to upload
      else if (!upload.already && (!upload.success || upload.note)) status = OriginFillStatus.ATTENTION;
      return row(status, upload.fileName || '—', upload.note, { changed: upload.success && !upload.already });
    }

    const plan = decide(field, profile);
    if (plan.ignore) return null;
    if (plan.skip) return isWritten(field, adapter) ? null : row(OriginFillStatus.SKIPPED, '—', plan.skip.note, plan.skip.faq ? { faq: plan.skip.faq } : {});
    const { value, candidates, answerNote, common } = plan;
    // The person's own answer isn't a country, a degree… even when the label looks like one
    if (plan.own) field = { ...field, fieldType: null };

    // ─── Already filled? ───
    const context = { profile, candidates, many: plan.many, place: plan.place, isDate: plan.isDate };
    const existing = typeof adapter.readValue === 'function' ? adapter.readValue(field) : null;
    if (isSingleBox(field)) {
      if (existing === toBoolean(value)) return row(OriginFillStatus.SUCCESS, maskSensitiveValue(value, field.fieldType), 'Already set');
    } else if (!isEmpty(existing)) {
      const order = OriginFillFieldMapper.dateOrderFor(profile);
      const holds = adapter.holds ? adapter.holds(field, value, context) : false;
      if (holds || valueMatches(existing, value, field, order) || (candidates && candidates.some(c => valueMatches(existing, c, field, order)))) {
        return row(OriginFillStatus.SUCCESS, maskSensitiveValue(value, field.fieldType), 'Already filled');
      }
      if (!overwrite) {
        return row(OriginFillStatus.SKIPPED, maskSensitiveValue(existing, field.fieldType), 'Kept the value already in the field');
      }
    }

    // ─── Fill (one retry) ───
    // A college or course the list lacks gets "Other"; note the text boxes on show first, so the
    // "Please specify" box that picking it reveals can be told apart
    const boxesBefore = OriginFillFieldMapper.allowsOtherOption(field.fieldType) ? visibleTextBoxes() : null;
    let result = await adapter.fillField(field, value, context);
    if (!result.success && !result.skip && field.element.isConnected && !/^No option matches|^Not in the list/.test(result.note || '')) {
      await delay(OriginFillTiming.FIELD_RETRY_DELAY);
      result = await adapter.fillField(field, value, context);
    }
    // The profile lacks the part this field asks for (the month of a graduation)
    if (result.skip) return row(OriginFillStatus.SKIPPED, '—', result.note);
    if (!result.success && field.fieldType === 'skills' && /^(No option matches|Not in the list)/.test(result.note || '')) {
      return row(OriginFillStatus.SKIPPED, '—', 'None of your skills are in its list');
    }

    // The user's own answers are exact; only label-guessed fields, fuzzy option picks and
    // worked-out answers need a second look
    const fromAnswers = !!plan.own;
    const guessedField = !fromAnswers &&
      OriginFillFieldMapper.getConfidenceScore(field.confidence || 'high') < OriginFillConfidenceThresholds.AUTO_FILL;
    const notes = [result.note, answerNote];
    if (result.success && guessedField) notes.push('Matched by label — please verify');

    // A worked-out answer the form doesn't offer (your city isn't one of its offices): ask
    // instead of reporting a failure
    if (!result.success && common && common.derived && /^Worked out/.test(answerNote)) {
      const { note, faq } = askOnce(common);
      return row(OriginFillStatus.SKIPPED, '—', note, { faq });
    }

    let status = result.success ? OriginFillStatus.SUCCESS : OriginFillStatus.FAILED;
    if (result.success && (result.note || guessedField || /please check/i.test(answerNote))) {
      status = OriginFillStatus.ATTENTION;
    }

    // "Other" usually comes with a box for the real answer ("Enter your college name")
    const followUp = result.success && result.usedOther ? await fillSpecifyBox(field, value, boxesBefore) : null;

    // What the field looks like (no values), for "Copy details" when it didn't work
    const debug = status === OriginFillStatus.FAILED || /no suggestions/i.test(result.note || '')
      ? (result.debug || OriginFillDom.sketch(field.wrapper || field.element.parentElement, 3))
      : undefined;

    const went = field.series && result.success ? field.series.own() || value : value; // Whichever of yours its list had
    return row(status, maskSensitiveValue(went, field.fieldType), notes.filter(Boolean).join('; '), { changed: result.success, followUp, debug });
  }

  /** A text box that says something already, so nothing is left to answer there. */
  const isWritten = (field, adapter) => ['text', 'textarea', 'richtext'].includes(field.control) &&
    typeof adapter.readValue === 'function' && !isEmpty(adapter.readValue(field));

  /**
   * What goes in a field, without touching the page: the value and where it came from, or why
   * it's skipped. 1. A Saved Answer the user wrote for this question  2. A Common Question they
   * answered  3. Profile data. Sensitive questions are only ever answered from 1 or 2.
   * @returns {{ value?: any, candidates?: string[]|null, answerNote?: string, common?: Object|null,
   *   skip?: { note: string, faq?: Object }, ignore?: boolean, isDate?: boolean, own?: boolean,
   *   place?: Object|null, many?: string[][]|null }}
   */
  function decide(field, profile) {
    const label = field.label || field.automationId || field.fieldType || 'Field';
    if (field.control === 'file') return field.required ? { skip: { note: 'Upload this one yourself' } } : { ignore: true };
    const singleBox = isSingleBox(field);
    // "First Name (as on passport)" asks for the name, not about the passport
    const asked = field.unnamed ? '' : field.fieldType ? OriginFillFieldMapper.plainLabel(label) : label;
    const saved = OriginFillFieldMapper.findSavedAnswer(profile, asked);
    const found = field.section === OriginFillFieldMapper.SOMEONE_ELSE ? null
      : OriginFillFAQ.find(profile, asked, field.contextText, { control: singleBox ? 'checkbox' : field.control, polar: field.polar, parts: field.nameParts });
    if (found && field.again && ['currentSalary', 'inHandSalary', 'reasonForChange'].includes(found.entry.id)) {
      return field.required ? { skip: { note: 'This is about an earlier job — answer it yourself' } } : { ignore: true };
    }
    // "Summary" or "Years of experience" of one job, school or skill isn't about you as a whole
    const isOfEntry = found && ((field.ofItem && !/\b(total|overall)\b/i.test(label)) || (found.entry.id === 'summary' && (field.entry || field.section === 'education') && !/\b(professional|profile|career|experience|personal|your)\b/i.test(label)) ||
      (found.entry.id === 'totalExperience' && field.entry && !/\b(total|overall)\b/i.test(label)));
    const common = isOfEntry ? null : found;
    const sensitive = OriginFillFieldMapper.isSensitiveText(
      `${asked} | ${OriginFillFieldMapper.hintToWords(field.automationId || '')}`,
      { isTextarea: field.control === 'textarea' || field.control === 'richtext' }
    );
    const isQuestion = sensitive.isSensitive || !field.fieldType;

    if (field.series && !saved) {
      const items = itemsFor(field, profile);
      if (items.length === 0) return field.required ? { skip: { note: 'You have no more of these in your profile' } } : { ignore: true };
      return { value: items[0], candidates: null, answerNote: '', common: null, many: field.control === 'text' ? null : items.map(item => [...new Set([item, item.replace(/\s*\([^)]*\)/g, '')])]) };
    }

    if (field.isSignature) {
      return saved ? { value: saved.answer, candidates: null, answerNote: saved.review || 'From your saved answers', common: null, own: true }
        : { skip: { note: 'This is your signature — read what it says, then type your name yourself' } };
    }

    const outside = !saved && OriginFillFieldMapper.outsidersEnter(profile, label);
    if (outside) return { value: outside.text, candidates: null, answerNote: `The form asks for this outside ${outside.country} — please check` };

    // "If located in the US, in what city and state do you live?"
    const elsewhere = !saved && OriginFillFieldMapper.forPeopleElsewhere(profile, label, field.fieldType);
    if (elsewhere) return field.required ? { skip: { note: `Only for people in ${elsewhere}` } } : { ignore: true };

    if (field.moneyPart) {
      const answer = saved ? saved.answer : common && common.answer;
      const options = answer ? OriginFillFormats.moneyWords(field.moneyPart, answer, (profile.personal || {}).country) : [];
      return options.length ? { value: options[0], candidates: options, answerNote: '', own: true } : { ignore: true }; // The box for the amount asks
    }

    // Experience in two boxes: whole years, and the months over
    const isWorkedOut = !saved && !!common && common.derived;
    const split = field.amountPart && (saved || common) &&
      OriginFillFormats.yearsAndMonths(saved ? saved.answer : isWorkedOut ? `${OriginFillFieldMapper.totalExperienceMonths(profile)} months` : common.answer);
    if (split) {
      return { value: String(split[field.amountPart]), candidates: null, common, own: true,
        answerNote: saved ? 'From your saved answers' : isWorkedOut ? 'Worked out from your profile — please check' : 'From your common answers' };
    }

    if (saved && isQuestion) return { value: saved.answer, candidates: null, answerNote: saved.review || 'From your saved answers', common, own: true };
    if (common && common.answer && isQuestion) {
      const answerNote = common.review || (!common.derived ? 'From your common answers' : common.entry.certain ? 'From your profile' : 'Worked out from your profile — please check');
      if (singleBox && (common.entry.about === 'you' || !/^(yes|no)$/i.test(common.answer))) {
        // One box of an answer list ("Female", "No, I don't have a disability") or a statement
        // ("I have a disability"): tick it when it says the same as the answer
        const says = !!OriginFillFuzzyMatch.pickOption([{ text: label }], common.candidates) ||
          (common.answer === 'Yes' && !/^(yes|no)\b/i.test(label));
        return says ? { value: 'Yes', candidates: null, answerNote, common, own: true } : { ignore: true };
      }
      // "English, Hindi" is two answers in a list
      const items = common.entry.separate ? common.answer.split(/\s*[,;]\s*(?![^()]*\))/).filter(Boolean) : [];
      const place = common.entry.id === 'preferredLocation' ? { anyCity: true, country: (profile.personal || {}).country } : null;
      return { value: common.answer, candidates: common.candidates, answerNote, common, own: true, place, isDate: !!common.entry.date, many: items.length > 1 ? items.map(item => [...new Set([item, item.replace(/\s*\([^)]*\)/g, '')])]) : null };
    }
    if (common && isQuestion) {
      if (common.short && field.ifNone) return { value: field.ifNone, candidates: null, answerNote: 'What the form asks for when there is no last name', common: null, own: true };
      if (common.short) return field.required ? { skip: { note: common.entry.list ? 'Add more preferred locations in Settings → Common Questions' : 'Not in the name you gave in Settings → Common Questions' } } : { ignore: true };
      return { skip: askOnce(common) };
    }
    if (sensitive.isSensitive) return { skip: { note: sensitive.reason } };
    if (!field.fieldType) {
      // An unrecognised question: only worth reporting when the page requires an answer
      if (CAPTCHA.test(label)) return { skip: { note: 'Type what the picture shows yourself' } };
      return field.required ? { skip: { note: 'Not in your profile — answer it yourself (or add a Saved Answer)' } } : { ignore: true };
    }

    let value = OriginFillFieldMapper.resolveFieldValue(profile, field.fieldType, field.index);
    // Asked for once more, or beside a "Website" box: it's the same link
    if (isEmpty(value) && field.fieldType === 'website' && /\bportfolio\b/i.test(label)) value = OriginFillFieldMapper.resolveFieldValue(profile, 'website', 0);
    let candidates = null;
    let answerNote = '';
    let own = false;
    if (field.fieldType === 'previouslyEmployed') {
      // "Have you ever worked at Acme?" when Acme is one of your jobs
      const employer = OriginFillFieldMapper.employerNamedIn(profile, label);
      if (employer) return { value: 'Yes', candidates: null, answerNote: `${employer} is in your work history — please check`, common: null, own: true };
    }
    if (isEmpty(value) && saved) {
      value = saved.answer;
      answerNote = 'From your saved answers';
      own = true;
    } else if (isEmpty(value) && common && common.answer) {
      value = common.answer;
      candidates = common.candidates;
      answerNote = 'From your common answers';
      own = true;
    }

    if (isEmpty(value)) {
      // Unchecked "I currently work here" with no current job is simply correct
      if (field.fieldType === 'isCurrent') return { ignore: true };
      if (field.fieldType === 'lastName' && field.ifNone) return { value: field.ifNone, candidates: null, answerNote: 'What the form asks for when there is no last name', common: null, own: true };
      // A job you still have has no end date; ticking "I work here" usually takes the box away
      if (field.fieldType === 'workEndDate' && OriginFillFieldMapper.resolveFieldValue(profile, 'isCurrent', field.index)) {
        if (field.endsToday) return { value: OriginFillFieldMapper.resolveFieldValue(profile, 'todayDate'), candidates: null, answerNote: 'Today, which the form asks for when you still work there' };
        return field.required && !field.hasCurrentBox ? { skip: { note: 'You still work here, but the form wants an end date' } } : { ignore: true };
      }
      return field.required || field.source === 'workday-exact' ? { skip: { note: missingValueNote(profile, field) } } : { ignore: true };
    }
    if (field.fieldType === 'institution' && OriginFillFieldMapper.asksForBoard(field.asks || label) && !OriginFillFieldMapper.givesDegrees(value)) {
      return field.required ? { skip: { note: 'Your profile has the college here, not its university or board' } } : { ignore: true };
    }
    if (field.fieldType === 'eduGraduated' && value === true) answerNote = 'This end date has passed in your profile — please check';
    // "Top 5 skills", "any three skills"
    const few = field.fieldType === 'skills' && Array.isArray(value) && OriginFillFieldMapper.howMany(label);
    if (few) value = value.slice(0, few);
    // A box for one skill, with "Add a skill" for the next
    if (field.oneOf && Array.isArray(value)) value = value[field.index || 0];
    if (isEmpty(value)) return { ignore: true };
    if (field.fieldType === 'gpa') {
      const wrongScale = OriginFillFormats.wrongScale(String(value), field.asks || label, field.element, field.hasPercentBox);
      if (wrongScale) return { skip: { note: wrongScale } };
    }
    if (!answerNote && !field.entry && ['company', 'jobTitle'].includes(field.fieldType) && OriginFillFieldMapper.asksForCurrentJob(label)) {
      const [latest] = OriginFillFieldMapper.getWorkEntries(profile);
      if (latest && !OriginFillFieldMapper.isOngoing(latest, profile)) answerNote = 'This job has ended in your profile — please check';
    }
    return { value, candidates, answerNote, common, own, place: OriginFillFieldMapper.placeOf(profile, field.fieldType, field.index) };
  }

  /**
   * What can go in one of several boxes for the same thing ("Skill 1", "Skill 2"), best first: the
   * one it holds, else those that aren't in another box.
   * @returns {string[]}
   */
  function itemsFor({ series }, profile) {
    const known = series.of === 'languages' ? (OriginFillFAQ.find(profile, 'Languages known', '', { control: 'text' }) || {}).answer
      : OriginFillFieldMapper.resolveFieldValue(profile, series.of);
    const all = (Array.isArray(known) ? known : String(known || '').split(/\s*[,;\n]\s*(?![^()]*\))/)).map(item => String(item).trim()).filter(Boolean);
    const type = series.of === 'languages' ? null : series.of;
    const isIt = (text, item) => !!OriginFillFuzzyMatch.pickOption([{ text }], OriginFillFieldMapper.getValueAliases(type, item).map(String), { fieldType: type });
    const others = series.others();
    const left = all.filter(item => !others.some(text => isIt(text, item)));
    const own = series.own();
    const held = own ? left.findIndex(item => isIt(own, item)) : -1;
    return held >= 0 ? [left[held], ...left.filter((_, i) => i !== held)] : left.slice(series.before());
  }

  // The letters in a picture that show you're a person
  const CAPTCHA = /\bcaptcha\b|\b(?:enter|type)\s+(?:in\s+)?(?:the\s+)?(?:text|characters?|letters?|code|numbers?|digits?|words?)\s+(?:(?:as\s+)?(?:shown|displayed|seen)|(?:that\s+)?you\s+see|(?:in|from)\s+the\s+(?:image|picture)|above|below)\b/i;

  /** A lone tick box: it is ticked or not, there is nothing to choose. */
  function isSingleBox(field) {
    return field.control === 'checkbox' || (field.control === 'ariaCheckbox' && field.parts.options.length === 1);
  }

  /** Report note and prompt for a common question the person hasn't answered yet. */
  function askOnce(common) {
    return {
      note: `Answer "${common.question}" once in Settings → Common Questions`,
      faq: {
        id: common.id,
        question: common.question,
        choices: common.entry.choices ? Object.keys(common.entry.choices) : null,
        placeholder: common.entry.placeholder || '',
        multiline: !!common.entry.multiline
      }
    };
  }

  /**
   * A dry run: every field OriginFill sees on the page and what it would put there, without
   * typing, clicking or uploading anything. Also lists labelled controls it doesn't recognise.
   * @param {Object} profile
   * @param {string} portalType
   * @returns {Array<Object>}
   */
  function describeFields(profile, portalType) {
    const adapter = getAdapter(portalType);
    if (!_filling) OriginFillTurns.begin();
    const fields = fieldsOn(adapter, profile);
    const seen = new Set(fields.flatMap(f => f.controls || [f.element]));
    const rows = fields.map(field => {
      const isFile = field.fieldType === 'resume';
      const plan = isFile ? { value: '(your résumé)' } : field.control === 'entries' ? planList(field, profile) : decide(field, profile);
      return {
        label: field.label,
        fieldType: field.fieldType || null,
        control: field.control,
        required: !!field.required,
        index: field.index ?? null,
        action: plan.ignore ? 'leave' : plan.skip ? (plan.skip.faq ? 'ask' : 'skip') : 'fill',
        value: plan.value !== undefined ? maskSensitiveValue(plan.value, field.fieldType) : undefined,
        note: plan.skip ? plan.skip.note : (plan.answerNote || '')
      };
    });

    // Labelled controls no field was made for
    document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea, [role="combobox"], [role="radiogroup"], [role="listbox"]').forEach(el => {
      if (seen.has(el) || el.closest('#originfill-panel-host') || el.getAttribute('aria-hidden') === 'true' || !OriginFillDom.isVisible(el)) return;
      // A group box around options already counted, or a list around its text box, isn't a question of its own
      if (el.matches('[role="radiogroup"], [role="listbox"], [role="combobox"]') && Array.from(seen).some(c => c && c.nodeType === 1 && el.contains(c))) return;
      if (el.type === 'radio' && seen.has(el.form && el.name ? el.form.elements[el.name] : null)) return;
      const label = OriginFillDetector.getInputLabel(el);
      if (!label) return;
      seen.add(el);
      rows.push({
        label, fieldType: null, control: el.getAttribute('role') || el.type || el.tagName.toLowerCase(),
        required: el.required || el.getAttribute('aria-required') === 'true', index: null,
        action: 'unrecognised', note: '', sketch: OriginFillDom.sketch(el.parentElement, 2)
      });
    });
    return rows;
  }

  /**
   * Fill some fields again, e.g. after their question was answered in the report, and update
   * their rows in the last report.
   * @param {HTMLElement[]} elements - Elements of rows in the last report
   * @param {Object} profile
   * @param {string} portalType
   * @returns {Promise<Object|null>} The updated report
   */
  async function refillFields(elements, profile, portalType) {
    if (_filling || !_lastReport) return null;
    const adapter = getAdapter(portalType);
    const fields = fieldsOn(adapter, profile);
    _filling = true;
    try {
      for (const element of elements) {
        const index = _resultElements.indexOf(element);
        const field = fields.find(f => f.element === element || (f.controls || []).includes(element));
        if (index < 0 || !field) continue;
        const outcome = await processField(field, profile, { adapter, overwrite: true });
        if (!outcome) continue;
        const { followUp, ...result } = outcome;
        _currentResults[index] = { ...result, key: _currentResults[index].key };
        if (followUp) recordResult(followUp.row, followUp.element, field);
      }
      const { elapsed, elapsedFormatted } = _lastReport;
      _lastReport = { ...generateReport(_currentResults, portalType), elapsed, elapsedFormatted };
      sendMessage(OriginFillMessages.FILL_COMPLETE, _lastReport);
      return _lastReport;
    } finally {
      _filling = false;
    }
  }

  /**
   * Put another job or school in a form that has room for one, as picked in the report.
   * @param {{ section: string, index: number }} turn
   * @param {Object} profile
   * @param {string} portalType
   * @returns {Promise<Object|null>} The updated report
   */
  async function fillTurn(turn, profile, portalType) {
    if (_filling || !_lastReport) return null;
    const adapter = getAdapter(portalType);
    _filling = true;
    _cancelRequested = false;
    try {
      OriginFillTurns.begin(turn);
      const look = () => fieldsOn(adapter, profile).filter(field => OriginFillTurns.isIn(turn.section, field));
      const fields = look();
      // Their rows are written anew
      const boxes = new Set(fields.map(field => field.element));
      const kept = _currentResults.map((result, i) => ({ result, element: _resultElements[i] }))
        .filter(({ result, element }) => !boxes.has(element) && (element.isConnected || !result.key.includes(`|${turn.section}|`)));
      _currentResults = kept.map(({ result }) => result);
      _resultElements = kept.map(({ element }) => element);
      fields.forEach(field => { if (decide(field, profile).value === undefined) empty(field); }); // What the one before had
      await fillInTurn(fields, look, { profile, adapter, overwrite: true, fillDelay: 0, isWanted: () => true, progress: { done: 0, total: 0 }, step: () => {} });

      OriginFillTurns.settle();
      keepTurns();
      const { elapsed, elapsedFormatted } = _lastReport;
      _lastReport = { ...generateReport(_currentResults, portalType), elapsed, elapsedFormatted };
      sendMessage(OriginFillMessages.FILL_COMPLETE, _lastReport);
      return _lastReport;
    } finally {
      _filling = false;
    }
  }

  /** Empty a box or list; other kinds can only be changed to something else. */
  function empty(field) {
    const { element, control } = field;
    const isList = element.tagName === 'SELECT' && !element.multiple;
    if (!['text', 'textarea', 'native-date', 'combobox'].includes(control) && !isList) return;
    const value = isList ? (Array.from(element.options).find(option => !option.value) || {}).value : '';
    if (!('value' in element) || value === undefined || element.value === value) return;
    OriginFillDom.setNativeValue(element, value);
    ['input', 'change'].forEach(type => element.dispatchEvent(new Event(type, { bubbles: true })));
  }

  // ─── Lists Filled One Entry at a Time ──────────────────────────

  const NOTHING_SAVED = Object.freeze({
    work: 'Your profile has no work experience — add it in Settings → Work Experience',
    education: 'Your profile has no education — add it in Settings → Education',
    skills: 'Your profile has no skills — add them in Settings → Skills'
  });

  const namesOf = (entries, separator = '; ') => entries.map(entry => entry.name).join(separator);
  const shorten = (text) => (text.length > 60 ? `${text.slice(0, 57).trim()}…` : text);

  /** What a list still needs, for a dry run. */
  function planList({ list, required }, profile) {
    const { shown, left, doubtful, others, open = [] } = list.site.compare(list, profile);
    if (shown.length + left.length + doubtful.length + open.length === 0) return required ? { skip: { note: NOTHING_SAVED[list.section] } } : { ignore: true };
    const todo = [...shown.filter(entry => entry.tile.isIncomplete), ...left];
    const notes = [shown.length && `Already in the list: ${namesOf(shown)}`, doubtful.length && strangerNote(others, doubtful, shown)].filter(Boolean).join('; ');
    if (todo.length === 0) return doubtful.length ? { skip: { note: notes } } : { ignore: true };
    return { value: namesOf(todo), answerNote: notes };
  }

  /**
   * An entry in the list that isn't in the profile may be one of its jobs in other words, read
   * from a résumé: adding that job would double it.
   */
  function strangerNote(others, doubtful, shown = []) {
    const [tile] = others.length ? others : shown.map(entry => entry.tile);
    return `Not added: ${namesOf(doubtful)} — "${shorten(tile.title)}" in this list may be ${doubtful.length === 1 ? 'it' : 'one of them'} in other words. Add what's missing yourself`;
  }

  /**
   * Bring a list of jobs, schools or skills up to date with the profile: open the form for each
   * entry it's missing (or that lacks something), fill it, and keep it. An entry the form won't
   * take as it is stays open for the person, and the ones after it wait.
   * @param {Object} field - A field with control "entries"
   * @param {Object} run - See fillInTurn()
   */
  async function fillList(field, run) {
    const { list } = field;
    const { site } = list;
    const isSkills = list.section === 'skills';
    if (site.lookInto) await site.lookInto(list, run.profile);
    const { shown, left, doubtful, others, open = [] } = site.compare(list, run.profile);
    const total = shown.length + left.length + doubtful.length + open.length;
    const say = (status, value, note, { entry = null, element = list.add } = {}) => recordResult(
      { field: field.label, fieldType: field.fieldType, status, value: maskSensitiveValue(value), note }, element, { section: list.section, index: entry ? entry.index : null });

    if (total === 0) {
      if (field.required) say(OriginFillStatus.SKIPPED, '—', NOTHING_SAVED[list.section]);
      return;
    }
    if (site.isBusy(list)) {
      say(OriginFillStatus.SKIPPED, '—', 'Another entry is open — keep it or cancel it, then autofill again');
      return;
    }
    const incomplete = isSkills ? [] : shown.filter(entry => entry.tile.isIncomplete);
    if (shown.length && isSkills) say(OriginFillStatus.SUCCESS, namesOf(shown, ', '), 'Already in the list', { element: shown[0].tile.el });
    else shown.filter(entry => !incomplete.includes(entry)).forEach(entry => say(OriginFillStatus.SUCCESS, entry.name, 'Already in the list', { entry, element: entry.tile.el }));

    const job = { field, list, run, say, several: total > 1, waiting: 0, notes: [] };
    const fill = isSkills ? fillSkill : fillEntry;
    let missing = left;
    const form = site.formOf(list);
    if (form) { // The person opened one
      const isNew = site.isNew(list);
      const entry = site.openedEntry(list, run.profile) || (isNew ? left[0] : null);
      if (!entry) {
        say(OriginFillStatus.SKIPPED, '—', isNew ? 'Everything in your profile is in this list already' : 'The entry you opened isn\'t in your profile');
        return;
      }
      // A timeline doesn't show its entries now, so this one may be there already
      job.isTheirs = true;
      job.unsure = !isNew ? `Press "${site.saveText(list)}" to keep the changes`
        : site.isTimeline(list) ? `Press "${site.addText(list)}" to keep it, unless it's in the list already` : '';
      if (!await fill(job, entry, form)) return;
      job.isTheirs = false;
      job.unsure = '';
      missing = left.filter(other => other.index !== entry.index);
    }
    if (doubtful.length) say(OriginFillStatus.SKIPPED, '—', strangerNote(others, doubtful, shown));

    const added = [];
    const unlisted = [];
    const queue = [...incomplete, ...missing];
    for (const [i, entry] of queue.entries()) {
      if (_cancelRequested) break;
      job.waiting = queue.length - i - 1;
      const inList = incomplete.includes(entry) && tileNow(job, entry);
      const opened = await site.open(list, inList || undefined);
      if (!opened) {
        notOpened(job, queue.slice(i), !!inList);
        break;
      }
      const kept = await fill(job, entry, opened);
      if (kept === null) unlisted.push(entry);
      else if (kept) added.push(entry);
      else break;
    }
    await finishList(job, added[added.length - 1] || open[open.length - 1]);
    if (!isSkills || added.length + unlisted.length === 0) return;
    if (unlisted.length) job.notes.push(`Not in the list: ${namesOf(unlisted, ', ')}`);
    say(added.length === 0 ? OriginFillStatus.SKIPPED : job.notes.length ? OriginFillStatus.ATTENTION : OriginFillStatus.SUCCESS,
      namesOf(added, ', ') || '—', job.notes.join('; '));
  }

  /** Say why an entry's boxes didn't come up, and which ones are left to add. */
  function notOpened({ list, say }, waiting, isChange) {
    const { site } = list;
    const [entry] = waiting;
    const problem = site.problemOf ? site.problemOf(list) : '';
    if (isChange) say(OriginFillStatus.FAILED, entry.name, 'Something is missing in this entry — open it and fill that in', { entry });
    else if (list.isFull) say(OriginFillStatus.SKIPPED, namesOf(waiting), 'The form takes no more entries here', { entry, element: list.box || list.add });
    else say(OriginFillStatus.FAILED, entry.name, `Its form didn't open${problem ? ` (the page says "${problem}")` : ''} — press "${site.addText(list)}" yourself, then autofill again`, { entry });
  }

  /** Boxes that stay on show keep the last entry only when their button is pressed once more. */
  async function finishList({ list, run, say }, entry) {
    if (!list.site.finish || !entry || _cancelRequested) return;
    const boxes = list.site.formOf(list) ? [] : list.blocks.flatMap(block => block.fields);
    const empty = list.form ? [] : emptyBoxes(boxes, run.adapter);
    if (empty.length) return;
    const { saved, problem } = await list.site.finish(list);
    if (!saved) say(OriginFillStatus.FAILED, entry.name, `Not added yet${problem ? `: the form says "${problem}"` : ''}. Press "${list.site.addText(list)}" when it's right`, { entry });
  }

  /** The boxes a form still needs filled before its entry can be kept. */
  const emptyBoxes = (boxes, adapter) => boxes.filter(box => box.required && isEmpty(adapter.readValue(box)));
  const labelsOf = (boxes) => [...new Set(boxes.map(box => box.label))].join(', ');

  /** Leave an entry open for the person, saying what it needs and what comes after it. */
  function leaveOpen({ list, say, waiting }, entry, why, { status = OriginFillStatus.SKIPPED, element } = {}) {
    const { site } = list;
    const rest = waiting ? `, then autofill again for the other ${waiting === 1 ? 'one' : waiting}` : '';
    const button = site.saveText(list);
    say(status, entry.name, `Not ${site.isNew(list) ? 'added' : 'saved'} yet: ${why}. ${button ? `Press "${button}" when it's right` : 'Fill it in'}${rest}`, { entry, element });
    return false;
  }

  /**
   * Fill the form of one job or school, and keep the entry when nothing it needs is missing.
   * @returns {Promise<boolean>} Whether it's in the list now
   */
  async function fillEntry(job, entry, form) {
    const { list, run, say, several, unsure, isTheirs } = job;
    const { site } = list;
    const { adapter, profile } = run;
    const overwrite = run.overwrite || (!isTheirs && site.isNew(list)); // A new form only holds the site's defaults
    const look = () => site.fieldsIn(list, form, profile)
      .map(box => ({ ...box, section: list.section, index: entry.index, entryName: several ? entry.short : '' }));
    const boxes = look();
    if (site.isRightForm && !site.isRightForm(list, boxes)) {
      await site.cancel(list);
      say(OriginFillStatus.SKIPPED, entry.name, `"${site.addText(list)}" opened something OriginFill doesn't know — add this one yourself`, { entry });
      return false;
    }
    await fillInTurn(boxes, look, { ...run, overwrite, isWanted: () => true });

    if (!form.isConnected) return false; // Closed by the person
    if (_cancelRequested) return leaveOpen(job, entry, 'you stopped the fill');
    const now = look();
    const empty = emptyBoxes(now, adapter);
    const isKeptByButton = !!site.saveText(list);
    if (empty.length && isKeptByButton) return leaveOpen(job, entry, `it needs ${labelsOf(empty)}`, { element: empty[0].element });
    if (site.needsPerson && site.needsPerson(list)) return leaveOpen(job, entry, 'OriginFill doesn\'t know the button that keeps it');
    if (unsure) {
      say(OriginFillStatus.ATTENTION, entry.name, unsure, { entry });
      return false;
    }
    return keepEntry(job, entry);
  }

  /**
   * Fill the form of one skill and keep it.
   * @returns {Promise<boolean|null>} Whether it's in the list now; null when the form only takes
   *   skills from a list of its own and doesn't have this one
   */
  async function fillSkill(job, entry, form) {
    const { field, list, run, notes, unsure } = job;
    const { site } = list;
    const { adapter } = run;
    const profile = { ...run.profile, skills: [entry.name] };
    const look = () => site.fieldsIn(list, form, profile);
    const boxes = look();
    boxes.forEach(box => run.handled && run.handled.add(box.element));
    const box = boxes.find(b => b.fieldType === 'skills') || boxes.find(b => /^(skills|skillName|contentItemId)$/.test(b.element.name));
    run.progress.total++;
    run.step(`${field.label}: ${entry.name}`);
    const outcome = box ? await processField({ ...box, fieldType: 'skills', confidence: 'high' }, profile, run) : null;

    if (!form.isConnected) return false;
    if (_cancelRequested) return leaveOpen(job, entry, 'you stopped the fill');
    if (outcome && outcome.status === OriginFillStatus.SKIPPED && !unsure && await site.cancel(list)) return null;
    if (!outcome || ![OriginFillStatus.SUCCESS, OriginFillStatus.ATTENTION].includes(outcome.status)) return leaveOpen(job, entry, (outcome && outcome.note) || 'its box wasn\'t recognised');
    const empty = emptyBoxes(look(), adapter);
    if (empty.length) return leaveOpen(job, entry, `it needs ${labelsOf(empty)}`, { element: empty[0].element });
    if (unsure) return leaveOpen(job, entry, 'it was in the list before');
    if (outcome.status === OriginFillStatus.ATTENTION) notes.push(`${entry.name}: ${outcome.note}`);
    return keepEntry(job, entry);
  }

  /** The entry as its list shows it now. */
  function tileNow({ list, run }, entry) {
    const inList = list.site.compare(list, run.profile).shown.find(other => other.index === entry.index);
    return inList ? inList.tile : null;
  }

  /** Press the entry's own button. Its boxes go away, so their rows point at the entry from then on. */
  async function keepEntry(job, entry) {
    const { list } = job;
    const { saved, problem } = await list.site.save(list);
    if (!saved) return leaveOpen(job, entry, problem ? `the form says "${problem}"` : 'the form didn\'t take it', { status: OriginFillStatus.FAILED });
    const isTheirRow = (row, i) => row.key.endsWith(`|${list.section}|${entry.index}`) && !_resultElements[i].isConnected;
    if (_currentResults.some(isTheirRow)) {
      const tile = tileNow(job, entry);
      _currentResults.forEach((row, i) => { if (isTheirRow(row, i)) _resultElements[i] = tile ? tile.el : list.box || list.add; });
    }
    return true;
  }

  // ─── "Other" → "Please specify" ────────────────────────────────

  const TEXT_BOX = 'input:not([type]), input[type="text"], input[type="search"], textarea';
  const FORM_CONTROL = 'input:not([type="hidden"]), select, textarea, button[aria-haspopup]';
  // Search boxes inside open dropdowns (Select2, Chosen, Workday) are never the answer box
  const POPUP_PARTS = '.select2-dropdown, .select2-search, .chosen-drop, [data-automation-widget="wd-popup"], [role="listbox"]';
  const SPECIFY_LABEL = /\b(specify|not\s+(listed|found|in\s+(the\s+)?list)|unlisted|enter\s+(your\s+|the\s+)?(college|school|university|institut\w*|course|degree|branch|major|stream|field|specialization|source)|name\s+of\s+(your\s+|the\s+)?(college|school|university|institut\w*))\b|^(if\s+)?others?\W*$/i;
  // "Other college name" goes with the college list; "Other qualifications" is a question of its own
  const OTHER_OF = Object.freeze({
    institution: /\b(college|school|university|institut\w*)\b/i,
    degree: /\b(degree|course|program(me)?)\b/i,
    fieldOfStudy: /\b(branch|stream|major|field|discipline|speciali[sz]ation|subject)\b/i,
    referralSource: /\b(source|hear|heard|channel)\b/i
  });

  function visibleTextBoxes() {
    return new Set(Array.from(document.querySelectorAll(TEXT_BOX))
      .filter(box => OriginFillDom.isVisible(box) && !box.disabled && !box.readOnly));
  }

  /**
   * The box a form shows for the real answer after "Other" is picked. It is one of the next two
   * controls after the list, and it just appeared (or became editable) or its label says so
   * ("Please specify", "Enter your college name").
   * @param {Object} field - The list that was set to "Other"
   * @param {Set<HTMLElement>|null} before - Text boxes on show before the pick
   * @param {boolean} newOnly - Only accept a box that wasn't there before
   */
  function findSpecifyBox(field, before, newOnly) {
    const anchor = field.element;
    const controls = Array.from(document.querySelectorAll(FORM_CONTROL)).filter(el => el === anchor ||
      (OriginFillDom.isVisible(el) && !(field.wrapper && field.wrapper.contains(el)) && !el.closest(POPUP_PARTS)));
    const start = controls.indexOf(anchor);
    if (start < 0) return null;

    const next = controls.slice(start + 1, start + 3)
      .filter(el => el.matches(TEXT_BOX) && !el.disabled && !el.readOnly);
    const isNew = (box) => !!before && !before.has(box);
    const saysSo = (box) => [OriginFillDetector.getInputLabel(box) || '', box.placeholder || ''].some(text =>
      SPECIFY_LABEL.test(text.trim()) || (/\bothers?\b/i.test(text) && !!OTHER_OF[field.fieldType] && OTHER_OF[field.fieldType].test(text)));
    return next.find(box => isNew(box) && saysSo(box)) || next.find(isNew) ||
      (newOnly ? null : next.find(saysSo)) || null;
  }

  /**
   * Type the real answer into the box a form shows after "Other" is picked.
   * @returns {Promise<{ row: Object, element: HTMLElement }|null>}
   */
  async function fillSpecifyBox(field, value, before) {
    const text = Array.isArray(value) ? value.filter(Boolean).join(', ') : String(value);
    // Give the form a moment to reveal it; a box that was always there counts after that
    const box = await OriginFillDom.waitFor(() => findSpecifyBox(field, before, true), { timeout: 1200, interval: 100 }) ||
      findSpecifyBox(field, before, false);
    if (!box) return null;

    const row = (status, note, changed = false) => ({
      field: OriginFillDetector.getInputLabel(box) || box.placeholder || 'Please specify',
      fieldType: `${field.fieldType}Other`,
      status,
      value: text,
      note,
      changed
    });

    if (box.value) {
      return {
        element: box,
        row: OriginFillFuzzyMatch.isSameText(box.value, text)
          ? row(OriginFillStatus.SUCCESS, 'Already filled')
          : row(OriginFillStatus.SKIPPED, 'Kept the value already in the field')
      };
    }

    const typed = await OriginFillDom.fillText(box, text);
    return {
      element: box,
      row: typed.success
        ? row(OriginFillStatus.SUCCESS, `Typed here because "${field.label || 'the list'}" is set to Other`, true)
        : row(OriginFillStatus.FAILED, typed.note || 'Could not type here')
    };
  }

  /**
   * Why a field has nothing to fill, in words that say what to do about it.
   */
  function missingValueNote(profile, field) {
    if (field.fieldType === 'referralSource') return 'Set "How did you hear about us?" once in Settings → Application Answers';
    const section = OriginFillFieldMapper.SECTION_OF_FIELD[field.fieldType];
    if (section === 'work' || section === 'education') {
      const isWork = section === 'work';
      const entries = isWork ? OriginFillFieldMapper.getWorkEntries(profile) : OriginFillFieldMapper.getEducationEntries(profile);
      const place = isWork ? 'Work Experience' : 'Education';
      if (entries.length === 0) {
        return `Your profile has no ${isWork ? 'work experience' : 'education'} — add it in Settings → ${place}`;
      }
      if (field.missingLevel) return `Your profile has no ${field.missingLevel} — add it in Settings → Education, or leave this`;
      if ((field.index || 0) >= entries.length) {
        const noun = isWork ? (entries.length === 1 ? 'job' : 'jobs') : (entries.length === 1 ? 'school' : 'schools');
        return `Your profile has ${entries.length} ${noun}; this is entry ${(field.index || 0) + 1}`;
      }
      if (field.fieldType === 'eduEndMonth') return 'Add the month to End Year in Settings → Education (e.g. 05/2026)';
      return `Not set for this ${isWork ? 'job' : 'school'} in Settings → ${place}`;
    }
    return 'No value in your profile';
  }

  /**
   * Whether the value already in a field is what the profile would put there.
   */
  function valueMatches(existing, desired, field, order = 'mdy') {
    const haveItems = Array.isArray(existing) ? existing.map(String) : String(existing).split(/\s*,\s*/);
    if (Array.isArray(desired)) {
      return desired.every(d => haveItems.some(h => OriginFillFuzzyMatch.isSameText(h, String(d))));
    }
    if (Array.isArray(existing)) {
      const candidates = OriginFillFieldMapper.getValueAliases(field.fieldType, desired);
      return haveItems.some(h => candidates.some(c => OriginFillFuzzyMatch.isSameText(h, String(c))));
    }

    const have = String(existing).trim();
    if (field.control === 'date' || /StartDate|EndDate|Year$/.test(field.fieldType || '')) {
      const a = OriginFillFieldMapper.parseDate(have);
      const b = OriginFillFieldMapper.parseDate(desired, order);
      if (a && b && !a.current && !b.current) {
        return a.year === b.year && (!a.month || !b.month || a.month === b.month) && (!a.day || !b.day || a.day === b.day);
      }
    }
    if (field.fieldType === 'phone') {
      const digits = (s) => String(s).replace(/\D/g, '');
      return digits(desired).endsWith(digits(have)) && digits(have).length >= 7;
    }

    const candidates = OriginFillFieldMapper.getValueAliases(field.fieldType, desired);
    return candidates.some(c => OriginFillFuzzyMatch.isSameText(have, String(c)));
  }

  function isEmpty(value) {
    return value === undefined || value === null || value === '' ||
      (Array.isArray(value) && value.filter(v => v !== undefined && v !== null && String(v).trim()).length === 0);
  }

  function toBoolean(value) {
    if (typeof value === 'boolean') return value;
    return /^(true|yes|y|1|checked)$/i.test(String(value).trim());
  }

  // ─── Field Discovery by Portal ─────────────────────────────────

  /**
   * Get fillable fields based on portal type and section filter.
   *
   * @param {string} portalType
   * @param {string} section
   * @returns {Array<Object>}
   */
  function getFieldsForPortal(portalType, section) {
    return filterBySection(getAdapter(portalType).getFields(), section);
  }

  function filterBySection(fields, section) {
    if (section === OriginFillSections.ALL) return fields;

    return fields.filter(f => {
      const path = f.profilePath || '';
      switch (section) {
        case OriginFillSections.PERSONAL:
          return path.startsWith('personal.') || path.startsWith('application.');
        case OriginFillSections.EDUCATION:
          return path.startsWith('education');
        case OriginFillSections.WORK_EXPERIENCE:
          return path.startsWith('workExperience');
        case OriginFillSections.RESUME:
          return path === 'resume';
        case OriginFillSections.SKILLS:
          return path === 'skills';
        default:
          return true;
      }
    });
  }

  /**
   * Wait for fillable fields to appear, with bounded retries.
   * Helps with SPAs and asynchronous form loading.
   */
  async function waitForFillableFields(adapter, section, profile) {
    const retryDelays = [0, 300, 700, 1500];

    for (const waitTime of retryDelays) {
      if (waitTime > 0) await delay(waitTime);

      const fields = filterBySection(fieldsOn(adapter, profile), section).filter(f => !f.ignore);
      if (fields.some(f => f.fieldType || f.required || !decide(f, profile).ignore) || OriginFillTurns.isDone()) return fields;
    }

    return [];
  }

  /**
   * Log a diagnostic snapshot of inputs when no fields are found.
   */
  function logDiagnosticSnapshot() {
    const inputs = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea');
    OriginFillLogger.debug(`\n--- DIAGNOSTIC SNAPSHOT ---`);
    OriginFillLogger.debug(`Inputs found: ${inputs.length}`);

    Array.from(inputs).slice(0, 10).forEach((input, idx) => {
      OriginFillLogger.debug(`
${idx + 1}. tag=${input.tagName}
   type=${input.type || 'N/A'}
   name=${input.name || 'N/A'}
   id=${input.id || 'N/A'}
   automationId=${input.getAttribute('data-automation-id') || 'N/A'}
   label=${OriginFillDetector.getInputLabel(input) || 'N/A'}`);
    });
    OriginFillLogger.debug(`---------------------------\n`);
  }

  // ─── Resume Upload ─────────────────────────────────────────────

  /**
   * Fetch the résumé from the extension (it lives in the extension's IndexedDB, which the
   * job site can't reach) and attach it.
   *
   * @returns {Promise<{ success: boolean, note: string, fileName: string }>}
   */
  async function handleResumeUpload(field, profile, adapter) {
    try {
      const response = await chrome.runtime.sendMessage({
        type: OriginFillMessages.GET_RESUME,
        data: { profileId: profile.id, resumeId: profile.resume?.defaultId || '' }
      });

      if (!response || !response.resume) {
        return {
          success: false,
          note: response?.error || 'No résumé saved — add one in Settings → Resume',
          fileName: ''
        };
      }

      const file = OriginFillDom.base64ToFile(response.resume);
      const result = await adapter.uploadFile(field, file);
      return { ...result, fileName: response.resume.fileName };

    } catch (err) {
      OriginFillLogger.error('Resume upload failed:', err);
      return { success: false, note: `Résumé upload failed: ${err.message}`, fileName: '' };
    }
  }

  // ─── Fill Report ───────────────────────────────────────────────

  /**
   * Generate a fill report from results.
   *
   * @param {Array<{ field: string, status: string, value: string, note: string }>} results
   * @param {string} portalType
   * @returns {Object}
   */
  function generateReport(results, portalType) {
    const elapsed = performance.now() - _fillStartTime;
    const clean = results.map(({ changed, key, ...rest }) => rest);

    const successCount = clean.filter(r => r.status === OriginFillStatus.SUCCESS).length;
    const attentionCount = clean.filter(r => r.status === OriginFillStatus.ATTENTION).length;
    const failedCount = clean.filter(r => r.status === OriginFillStatus.FAILED).length;
    const skippedCount = clean.filter(r => r.status === OriginFillStatus.SKIPPED).length;

    const successRate = (successCount + attentionCount + failedCount) > 0
      ? Math.round(((successCount + attentionCount) / (successCount + attentionCount + failedCount)) * 100)
      : 0;

    return {
      success: failedCount === 0 && (successCount + attentionCount) > 0,
      portalType,
      portalName: OriginFillDetector.getPortalDisplayName(portalType),
      pageName: OriginFillDetector.getLastDetection()?.pageName || '',
      url: window.location.href,
      timestamp: new Date().toISOString(),
      elapsed: Math.round(elapsed),
      elapsedFormatted: formatDuration(elapsed),
      detectedFields: clean.length,
      attemptedFields: successCount + attentionCount + failedCount,
      totalFields: clean.length,
      successCount,
      attentionCount,
      failedCount,
      skippedCount,
      unrecognizedCount: _unrecognized,
      successRate,
      turns: OriginFillTurns.describe(),
      results: clean,
      successResults: clean.filter(r => r.status === OriginFillStatus.SUCCESS),
      attentionResults: clean.filter(r => r.status === OriginFillStatus.ATTENTION),
      failedResults: clean.filter(r => r.status === OriginFillStatus.FAILED),
      skippedResults: clean.filter(r => r.status === OriginFillStatus.SKIPPED)
    };
  }

  // ─── Answers to Restore ────────────────────────────────────────

  const NEVER_SAVED = new Set(['hidden', 'password', 'file', 'submit', 'button', 'reset', 'image', 'search']);
  // Payment, sign-in and government ID details, by name or label
  const PRIVATE = new RegExp('\\b(' + [
    'pass\\s?(word|code|phrase)', 'otp', 'one\\s?time', '(verification|security|access)\\s?code', 'security\\s?(question|answer)', 'captcha',
    'cvv', 'cvc', '(credit|debit|payment)\\s?card', 'card\\s?(number|no|num|expiry)', 'name\\s?on\\s?card', 'cc\\s?(number|num|no|exp|csc|name)',
    'iban', 'ifsc', '(swift|bic)\\s?(code|number)', 'routing\\s?(number|no)', 'sort\\s?code', 'bank\\s?account', 'account\\s?(number|no|num)', 'upi',
    'ssn', 'sin', 'social\\s?(security|insurance)', 'national\\s?(id|insurance|identity)', 'aadhaa?r', 'pan\\s?(card|number|no)',
    'passport\\s?(number|no|num)', 'tax\\s?(id|number|payer)', 'licen[cs]e\\s?(number|no)'
  ].join('|') + ')\\b', 'i');

  /** @type {WeakSet<Element>} Boxes that have held a password ("Show password" turns them into text boxes) */
  const _passwords = new WeakSet();

  function isPrivate(input) {
    if (input.type === 'password') _passwords.add(input);
    if (_passwords.has(input) || NEVER_SAVED.has((input.type || '').toLowerCase())) return true;
    if (/\b(cc-\w+|one-time-code|(current|new)-password)\b/.test(input.getAttribute('autocomplete') || '')) return true;
    // Such numbers are typed; "What is your national identity?" with a list of choices isn't one
    if (input.type === 'radio' || input.type === 'checkbox' || input.tagName === 'SELECT') return false;
    const toWords = (text) => (text || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^a-z0-9]+/gi, ' ').trim();
    const label = toWords(OriginFillDetector.getInputLabel(input));
    return [input.name, input.id].some(name => PRIVATE.test(toWords(name))) || PRIVATE.test(label) || /^pan$/i.test(label);
  }

  /** A text box that only takes what is picked from its list: the text alone may not count. */
  const isPicker = (input) => input.matches('input[role="combobox"], input[aria-haspopup="listbox"], input[aria-autocomplete="list"], input[aria-autocomplete="both"]');

  /** The boxes whose answers can be saved, also those inside web components. */
  function savedInputs() {
    return OriginFillDom.deepQueryAll(document, 'input, select, textarea, [contenteditable="true"]')
      .filter(input => !isPrivate(input) && !input.closest('[data-originfill-ui]') && !OriginFillGeneric.isOutsideForm(input));
  }

  /**
   * A key for an input that survives page reloads. Workday's ids ("input-6") are regenerated
   * on every render, so those are ignored in favour of automation ids, names and labels.
   */
  function stableKey(input) {
    const automationId = input.getAttribute('data-automation-id');
    if (automationId && !/^(searchBox|textInputBox|dateSection\w*)$/.test(automationId)) return `aid:${automationId}`;
    if (input.name && !/^\d+$|^input-\d+$/.test(input.name)) return `name:${input.name}`;
    if (input.id && !/^input-\d+$|^\d+$|[0-9a-f]{16,}|^react-select-|^:r/i.test(input.id)) return `id:${input.id}`;
    return `label:${labelKey(OriginFillDetector.getInputLabel(input))}:${typeOf(input)}`;
  }

  const typeOf = (input) => (input.matches('[contenteditable]') ? 'richtext' : input.type || input.tagName.toLowerCase());
  const labelKey = (label) => OriginFillFuzzyMatch.normalize(label).slice(0, 80);
  const isToggle = (type) => type === 'checkbox' || type === 'radio';

  function currentValue(input) {
    const type = typeOf(input);
    if (type === 'checkbox') return input.checked;
    if (type === 'richtext') return OriginFillDom.getText(input) ? input.innerText.trim() : '';
    if (type === 'select-multiple') return Array.from(input.selectedOptions).map(o => o.value);
    return input.value;
  }

  const isBlank = (value) => (Array.isArray(value) ? value.length === 0 : !value);

  /**
   * The questions on the page, each with its key: one per box, one per group of radio buttons.
   * @returns {Map<string, { inputs: HTMLElement[], type: string, label: string }>}
   */
  function questionsOnPage() {
    const questions = new Map();
    const counts = {};
    savedInputs().forEach(input => {
      const base = stableKey(input);
      const type = typeOf(input);
      if (type === 'radio') {
        if (questions.has(base)) questions.get(base).inputs.push(input);
        else questions.set(base, { inputs: [input], type, label: OriginFillDetector.getInputLabel(input) });
        return;
      }
      counts[base] = (counts[base] || 0) + 1;
      questions.set(counts[base] > 1 ? `${base}#${counts[base]}` : base, { inputs: [input], type, label: OriginFillDetector.getInputLabel(input) });
    });
    return questions;
  }

  function answerTo({ inputs, type }) {
    if (type !== 'radio') return currentValue(inputs[0]);
    const chosen = inputs.find(i => i.checked);
    return chosen ? chosen.value : '';
  }

  /**
   * What is filled in on the page, for restoring it after a sign-out. Passwords, files, and
   * payment and government ID numbers are never included.
   * @returns {{ fields: Object<string, { value: any, type: string, label: string }>, blank: string[] }}
   *   `blank` holds the keys of the boxes that are empty
   */
  function captureAnswers() {
    const fields = {};
    const blank = [];
    questionsOnPage().forEach((question, key) => {
      const value = answerTo(question);
      if (isBlank(value)) blank.push(key);
      else fields[key] = { value, type: question.type, label: question.label };
    });
    return { fields, blank };
  }

  /** The question a saved answer belongs to: the same key, and not another question under it. */
  function questionFor(key, saved, questions) {
    const question = questions.get(key);
    if (!question || (isToggle(question.type) !== isToggle(saved.type))) return null;
    if (question.type !== 'radio') {
      const [now, then] = [question.label, saved.label].map(labelKey);
      if (now && then && !now.includes(then) && !then.includes(now)) return null;
    }
    // A radio button can be drawn by its label; anything else has to be on show
    const onShow = (i) => OriginFillDetector.isVisible(i) || (isToggle(question.type) && !!i.closest('label') && OriginFillDetector.isVisible(i.closest('label')));
    return question.inputs.some(onShow) ? question : null;
  }

  /**
   * How much of a saved copy could be put back on this page.
   * @param {Object} savedFields
   * @returns {{ count: number, missing: number }} `count` answers differ from what is on the
   *   page; `missing` of them are blank now
   */
  function countRestorable(savedFields) {
    const questions = questionsOnPage();
    let count = 0;
    let missing = 0;
    Object.entries(savedFields || {}).forEach(([key, saved]) => {
      const question = questionFor(key, saved, questions);
      if (!question) return;
      const value = answerTo(question);
      if (String(value) === String(saved.value)) return;
      count++;
      if (isBlank(value)) missing++;
    });
    return { count, missing };
  }

  const NOT_OFFERED = 'That choice isn\'t offered any more';

  /**
   * Put saved answers back. Answering one question can bring up the next, so what isn't on the
   * page is looked for again as long as something was restored.
   *
   * @param {Object} savedFields - From captureAnswers()
   * @param {string} portalType
   * @returns {Promise<{ report: Object, elements: HTMLElement[], rest: Object }|null>} null while
   *   a fill is running; `rest` are the answers to keep: their boxes aren't here (a later step),
   *   or didn't take them
   */
  async function restoreAnswers(savedFields, portalType) {
    if (_filling) return null;
    _filling = true;
    _automatic = false;
    _unrecognized = 0;
    _fillStartTime = performance.now();
    const results = [];
    const elements = [];
    const refused = {};
    const waiting = { ...savedFields };
    try {
      for (let progress = true; progress && Object.keys(waiting).length > 0;) {
        progress = false;
        let questions = questionsOnPage();
        for (const [key, saved] of Object.entries(waiting)) {
          let question = questionFor(key, saved, questions);
          if (question && !question.inputs[0].isConnected) { // Drawn again after the last answer
            questions = questionsOnPage();
            question = questionFor(key, saved, questions);
          }
          if (!question) continue;
          delete waiting[key];
          progress = true;
          const label = saved.label || key.replace(/^\w+:/, '');
          sendMessage(OriginFillMessages.FILL_PROGRESS, {
            phase: 'restore', current: results.length + 1, total: Object.keys(savedFields).length, fieldName: label, section: 'recovery'
          });
          const { success, note } = await putBack(question, saved).catch(error => ({ success: false, note: error.message }));
          if (!success && note !== NOT_OFFERED) refused[key] = saved;
          results.push({
            field: label,
            fieldType: saved.type,
            status: !success ? OriginFillStatus.FAILED : note ? OriginFillStatus.ATTENTION : OriginFillStatus.SUCCESS,
            value: maskSensitiveValue(saved.value, saved.type),
            note: success ? note : (note || 'Could not restore')
          });
          elements.push(question.inputs[0]);
          question.inputs.forEach(input => _edited.add(input)); // The person's own answers
          await delay(30);
        }
        if (progress && Object.keys(waiting).length > 0) await delay(300);
      }
    } finally {
      _filling = false;
    }
    OriginFillLogger.info(`Restored ${results.length - Object.keys(refused).length} answers, ${Object.keys(waiting).length} not on this page`);
    return { report: generateReport(results, portalType), elements, rest: { ...waiting, ...refused } };
  }

  async function putBack({ inputs, type }, saved) {
    const [input] = inputs;
    if (String(answerTo({ inputs, type })) === String(saved.value)) return { success: true, note: '' };
    if (type === 'radio') {
      const choice = inputs.find(i => i.value === saved.value);
      if (!choice) return { success: false, note: NOT_OFFERED };
      return OriginFillDom.setCheckbox(choice, true);
    }
    if (type === 'checkbox') return OriginFillDom.setCheckbox(input, true);
    if (input.tagName === 'SELECT') {
      const wanted = [].concat(saved.value);
      const options = Array.from(input.options).filter(o => wanted.includes(o.value));
      if (options.length === 0) return { success: false, note: NOT_OFFERED };
      await OriginFillDom.commitSelect(input, () => options.forEach(o => { o.selected = true; }));
      return { success: options.every(o => o.selected || !o.isConnected), note: '' };
    }
    if (type === 'richtext') return OriginFillDom.fillRichText(input, saved.value);
    const typed = await OriginFillDom.fillText(input, saved.value);
    return typed.success && !typed.note && isPicker(input) ? { success: true, note: 'Pick it from the list again if the page asks' } : typed;
  }

  // ─── Control ───────────────────────────────────────────────────

  /**
   * Cancel the current fill operation.
   */
  function cancel() {
    if (_filling) {
      _cancelRequested = true;
      OriginFillLogger.warn('Fill cancel requested');
    }
  }

  /**
   * Check if a fill operation is currently in progress.
   * @returns {boolean}
   */
  function isFilling() {
    return _filling;
  }

  /**
   * Get the current fill results (live during fill).
   * @returns {Array}
   */
  function getCurrentResults() {
    return [..._currentResults];
  }

  /**
   * The last report and the elements of its rows (for "show me this field").
   * @returns {{ report: Object|null, elements: HTMLElement[] }}
   */
  function getLastReport() {
    return { report: _lastReport, elements: [..._resultElements] };
  }

  // ─── Utilities ─────────────────────────────────────────────────

  /**
   * Mask sensitive values for display in reports.
   * @param {any} value
   * @param {string} fieldType
   * @returns {string}
   */
  function maskSensitiveValue(value, fieldType) {
    if (value === true) return 'Yes';
    if (value === false) return 'No';
    if (!value) return '—';
    const str = Array.isArray(value) ? value.join(', ') : String(value);

    // Mask email: show first 2 chars + domain
    if ((fieldType === 'email' || fieldType === 'text') && str.includes('@')) {
      const [local, domain] = str.split('@');
      return local.slice(0, 2) + '***@' + domain;
    }

    // Mask phone: show last 4 digits
    if (fieldType === 'phone' || fieldType === 'tel') {
      return '***' + str.slice(-4);
    }

    // Truncate long values
    if (str.length > 40) {
      return str.slice(0, 37) + '...';
    }

    return str;
  }

  /**
   * Format duration in ms to human-readable string.
   * @param {number} ms
   * @returns {string}
   */
  function formatDuration(ms) {
    if (ms < 1000) return `${Math.round(ms)}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  }

  /**
   * Simple delay helper.
   * @param {number} ms
   * @returns {Promise<void>}
   */
  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Send a message to the background/popup.
   * @param {string} type - Message type
   * @param {Object} data - Message data
   */
  function sendMessage(type, data) {
    try {
      // Nobody may be listening (popup closed) — that's fine
      chrome.runtime.sendMessage({ type, data }).catch(() => {});
    } catch (err) {
      // Extension context may be invalidated
      OriginFillLogger.debug('Message send failed:', err.message);
    }
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    fillAll,
    cancel,
    isFilling,
    getCurrentResults,
    getLastReport,
    refillFields,
    fillTurn,
    describeFields,
    isNewForm,
    markVisited,
    watchPerson,
    stopWatchingPerson,
    captureAnswers,
    countRestorable,
    restoreAnswers,
    generateReport,
    getFieldsForPortal,
    maskSensitiveValue,
    formatDuration,
    valueMatches
  });
})();
