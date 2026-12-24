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

      if (fields.length === 0) {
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

      const handled = new Set();
      let processed = 0;

      for (let pass = 0; pass <= MAX_EXTRA_PASSES && fields.length > 0; pass++) {
        const total = processed + fields.length;

        for (const field of fields) {
          if (_cancelRequested) break;
          if (!isWanted(field)) continue; // Edited while the others were being filled
          handled.add(field.element);
          _visited.add(signature(field));

          const label = field.label || field.automationId || field.fieldType || 'field';
          processed++;
          onProgress(processed, total, label);
          sendMessage(OriginFillMessages.FILL_PROGRESS, {
            phase: 'filling',
            current: processed,
            total,
            fieldName: label,
            section
          });

          const outcome = await processField(field, profile, { adapter, overwrite });
          if (!outcome) { // Nothing worth reporting
            _unrecognized++;
            continue;
          }

          const { followUp, ...result } = outcome;
          recordResult(result, field.element, field);
          // The "Please specify" box filled after picking "Other" gets its own row
          if (followUp) {
            handled.add(followUp.element);
            recordResult(followUp.row, followUp.element, field);
          }

          if (result.status === OriginFillStatus.SUCCESS && result.changed && fillDelay > 0) {
            await delay(fillDelay);
          }
        }

        if (_cancelRequested) {
          OriginFillLogger.warn('Fill cancelled by user');
          break;
        }

        // Filling can reveal new fields: picking a Country rebuilds the address block,
        // answering "Yes" opens follow-up questions.
        await delay(300);
        fields = filterBySection(adapter.getFields({ profile }), section)
          .filter(f => !handled.has(f.element) && f.element.isConnected && isWanted(f));
      }

      // Generate report
      const report = generateReport(_currentResults, portalType);
      report.cancelled = _cancelRequested;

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

  function getAdapter(portalType) {
    return portalType === OriginFillPortals.WORKDAY ? OriginFillWorkday : OriginFillGeneric;
  }

  // ─── Automatic Fills ───────────────────────────────────────────

  /** A field by what it asks, so one drawn again (or a heading that changed) isn't new. */
  function signature(field) {
    return [window.location.pathname, field.section, field.index, field.label || field.automationId || field.fieldType].join('|');
  }

  function isUntouched(field) {
    return !_visited.has(signature(field)) && ![field.element, ...(field.controls || [])].some(el => _edited.has(el));
  }

  /**
   * Whether the form on the page is one OriginFill hasn't been over: the page just opened, or
   * the next step came up. A single follow-up question isn't a new form.
   * @param {Object} profile
   * @param {string} portalType
   * @returns {boolean}
   */
  function isNewForm(profile, portalType) {
    const fields = getAdapter(portalType).getFields({ profile }).filter(f => !f.ignore);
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
  function recordResult(result, element, field) {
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
      else if (!upload.success || upload.note) status = OriginFillStatus.ATTENTION;
      return row(status, upload.fileName || '—', upload.note, { changed: upload.success });
    }

    const plan = decide(field, profile);
    if (plan.ignore) return null;
    if (plan.skip) return row(OriginFillStatus.SKIPPED, '—', plan.skip.note, plan.skip.faq ? { faq: plan.skip.faq } : {});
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

    return row(status, maskSensitiveValue(value, field.fieldType), notes.filter(Boolean).join('; '), { changed: result.success, followUp, debug });
  }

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
    const common = OriginFillFAQ.find(profile, asked, field.contextText, { control: singleBox ? 'checkbox' : field.control });
    const sensitive = OriginFillFieldMapper.isSensitiveText(
      `${asked} | ${OriginFillFieldMapper.hintToWords(field.automationId || '')}`,
      { isTextarea: field.control === 'textarea' || field.control === 'richtext' }
    );
    const isQuestion = sensitive.isSensitive || !field.fieldType;

    const outside = !saved && OriginFillFieldMapper.outsidersEnter(profile, label);
    if (outside) return { value: outside.text, candidates: null, answerNote: `The form asks for this outside ${outside.country} — please check` };

    // "If located in the US, in what city and state do you live?"
    const elsewhere = !saved && OriginFillFieldMapper.forPeopleElsewhere(profile, label, field.fieldType);
    if (elsewhere) return field.required ? { skip: { note: `Only for people in ${elsewhere}` } } : { ignore: true };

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
      if (common.short) return field.required ? { skip: { note: 'Add more preferred locations in Settings → Common Questions' } } : { ignore: true };
      return { skip: askOnce(common) };
    }
    if (sensitive.isSensitive) return { skip: { note: sensitive.reason } };
    if (!field.fieldType) {
      // An unrecognised question: only worth reporting when the page requires an answer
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
      // A job you still have has no end date; ticking "I work here" usually takes the box away
      if (field.fieldType === 'workEndDate' && OriginFillFieldMapper.resolveFieldValue(profile, 'isCurrent', field.index)) {
        return field.required && !field.hasCurrentBox ? { skip: { note: 'You still work here, but the form wants an end date' } } : { ignore: true };
      }
      return field.required || field.source === 'workday-exact' ? { skip: { note: missingValueNote(profile, field) } } : { ignore: true };
    }
    // "Top 5 skills", "any three skills"
    const few = field.fieldType === 'skills' && Array.isArray(value) && OriginFillFieldMapper.howMany(label);
    if (few) value = value.slice(0, few);
    if (field.fieldType === 'gpa') {
      const wrongScale = OriginFillFormats.wrongScale(String(value), label, field.element);
      if (wrongScale) return { skip: { note: wrongScale } };
    }
    if (!answerNote && !field.entry && ['company', 'jobTitle'].includes(field.fieldType) && OriginFillFieldMapper.asksForCurrentJob(label)) {
      const [latest] = OriginFillFieldMapper.getWorkEntries(profile);
      if (latest && !OriginFillFieldMapper.isOngoing(latest, profile)) answerNote = 'This job has ended in your profile — please check';
    }
    return { value, candidates, answerNote, common, own, place: OriginFillFieldMapper.placeOf(profile, field.fieldType, field.index) };
  }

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
    const fields = adapter.getFields({ profile });
    const seen = new Set(fields.flatMap(f => f.controls || [f.element]));
    const rows = fields.map(field => {
      const isFile = field.fieldType === 'resume';
      const plan = isFile ? { value: '(your résumé)' } : decide(field, profile);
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
      // A group box around options already counted isn't a question of its own
      if (el.matches('[role="radiogroup"], [role="listbox"]') && Array.from(seen).some(c => c && c.nodeType === 1 && el.contains(c))) return;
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
    const fields = adapter.getFields({ profile });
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

      const fields = filterBySection(adapter.getFields({ profile }), section).filter(f => !f.ignore);
      if (fields.some(f => f.fieldType || f.required || !decide(f, profile).ignore)) return fields;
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
      return { success: result.success, note: result.note, fileName: response.resume.fileName };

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
