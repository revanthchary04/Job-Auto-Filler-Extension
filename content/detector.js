/**
 * OriginFill — Portal Detection Engine
 * Automatically detect which job portal the user is on.
 * Uses URL patterns + DOM confirmation for confidence scoring.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillDetector = (() => {
  'use strict';

  /** @type {{ type: string, confidence: string, pageName: string, url: string } | null} */
  let _lastDetection = null;

  // ─── URL-Based Detection ───────────────────────────────────────

  /**
   * Detect portal type from URL.
   * @param {string} url
   * @returns {{ type: string, confidence: string } | null}
   */
  function detectFromURL(url) {
    if (!url) return null;

    let hostname = '';
    try {
      hostname = new URL(url).hostname.toLowerCase();
    } catch (e) {
      return null;
    }

    const isHost = (domain) => hostname === domain || hostname.endsWith(`.${domain}`);

    if (isHost('myworkdayjobs.com') || isHost('myworkday.com') || isHost('myworkdaysite.com')) {
      return { type: OriginFillPortals.WORKDAY, confidence: OriginFillConfidence.MEDIUM };
    }
    if (isHost('greenhouse.io')) {
      return { type: OriginFillPortals.GREENHOUSE, confidence: OriginFillConfidence.MEDIUM };
    }
    if (isHost('lever.co')) {
      return { type: OriginFillPortals.LEVER, confidence: OriginFillConfidence.MEDIUM };
    }
    if (isHost('icims.com')) {
      return { type: OriginFillPortals.ICIMS, confidence: OriginFillConfidence.MEDIUM };
    }
    if (isHost('taleo.net')) {
      return { type: OriginFillPortals.TALEO, confidence: OriginFillConfidence.MEDIUM };
    }
    // Other known platforms use the generic adapter, under their own name
    if (platformName(url)) {
      return { type: OriginFillPortals.GENERIC, confidence: OriginFillConfidence.MEDIUM };
    }

    return null;
  }

  /**
   * The job platform a page belongs to ("Ashby", "SmartRecruiters"), or '' for any other site.
   * @param {string} [url]
   * @returns {string}
   */
  function platformName(url = window.location.href) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (e) {
      return '';
    }
    const host = parsed.hostname.toLowerCase();
    const platform = OriginFillPlatforms.find(p =>
      p.hosts.some(h => host === h || host.endsWith(`.${h}`)) && (!p.path || p.path.test(parsed.pathname)));
    return platform ? platform.name : '';
  }

  const REMEMBERED = 'originfill_application'; // Address of the application last seen in this tab

  /**
   * Whether the page holds a job application form (not a job search box or a newsletter
   * sign-up): a résumé upload, or an email box with a name or phone box, on a page about jobs.
   * Once an application has been seen, its later steps count too (they may only ask questions).
   * @returns {boolean}
   */
  function looksLikeApplication() {
    const controls = OriginFillDom.deepQueryAll(document, 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="search"]), select, textarea')
      .filter(el => !el.closest('#originfill-panel-host') && (el.type === 'file' || isVisible(el)) && !OriginFillGeneric.isOutsideForm(el));
    if (controls.length === 0) return false;

    const url = window.location.href;
    try {
      const begun = sessionStorage.getItem(REMEMBERED);
      if (begun && OriginFillAddress.canContinue(begun, url)) return true;
    } catch (e) { /* storage blocked */ }

    const describe = (el) => `${el.name || ''} ${el.id || ''} ${el.getAttribute('autocomplete') || ''} ${el.placeholder || ''} ${el.getAttribute('aria-label') || ''} ${getInputLabel(el)}`.toLowerCase();
    const words = controls.slice(0, 60).map(describe);
    let signals = 0;
    if (controls.some(el => el.type === 'file') || words.some(w => /\b(resume|résumé|cv)\b/.test(w))) signals += 2;
    if (controls.some(el => el.type === 'email') || words.some(w => /\be-?mail\b/.test(w))) signals++;
    if (words.some(w => /\b(first|last|full|given|family|legal)[\s_-]*name\b|^\s*name\b/.test(w))) signals++;
    if (controls.some(el => el.type === 'tel') || words.some(w => /\b(phone|mobile)\b/.test(w))) signals++;
    if (/\b(apply|application|career|careers|job|jobs|recruit\w*|candidate|hiring|vacanc\w*)\b/i.test(`${url} ${document.title}`)) signals++;

    // Job platforms have steps with a single upload box ("Autofill with Resume")
    const isApplication = signals >= 3 && (controls.length >= 3 || platformName() !== '');
    if (isApplication) {
      try { sessionStorage.setItem(REMEMBERED, url); } catch (e) { /* storage blocked */ }
    }
    return isApplication;
  }

  /** Whether a password is being asked for: signing in, or creating an account. */
  function asksForPassword() {
    return OriginFillDom.deepQueryAll(document, 'input[type="password"]').some(isVisible);
  }

  const SENT = /\bthank(s|\s+you)\s+for\s+(applying|submitting|your\s+application)\b|\byour\s+application\s+(has\s+been|was|is)\s+(successfully\s+)?(submitted|received|sent|complete)\b|\bwe('ve|\s+have)\s+received\s+your\s+application\b|\bapplication\s+(successfully\s+)?(submitted|sent)(\s+successfully)?\b|\bsuccessfully\s+(applied|submitted\s+your\s+application)\b/i;

  /**
   * Whether the page says the application was sent. Only a message counts, or a heading on a
   * page without a form: a form can open with "Thank you for applying to Acme", and a list of
   * earlier applications says "submitted" too.
   * @param {number} fieldCount - Form fields on show
   * @returns {boolean}
   */
  function applicationWasSent(fieldCount) {
    const places = `[role="alert"], [role="status"], [role="dialog"], [role="alertdialog"]${fieldCount < 3 ? ', h1, h2, h3, [role="heading"]' : ''}`;
    return Array.from(document.querySelectorAll(places))
      .some(el => SENT.test((el.textContent || '').slice(0, 300)) && isVisible(el) && !el.closest('li, tr, #originfill-panel-host'));
  }

  // ─── DOM-Based Confirmation ────────────────────────────────────

  /**
   * Confirm portal type by inspecting DOM structure.
   * Each portal has unique DOM fingerprints.
   *
   * @param {string} portalType - Suspected portal type from URL detection
   * @returns {{ confirmed: boolean, pageName: string, confidence: string }}
   */
  function confirmFromDOM(portalType) {
    switch (portalType) {
      case OriginFillPortals.WORKDAY:
        return confirmWorkday();
      case OriginFillPortals.GREENHOUSE:
        return confirmGreenhouse();
      case OriginFillPortals.LEVER:
        return confirmLever();
      case OriginFillPortals.ICIMS:
        return confirmICIMS();
      case OriginFillPortals.TALEO:
        return confirmTaleo();
      default:
        return { confirmed: false, pageName: '', confidence: OriginFillConfidence.NONE };
    }
  }

  /**
   * Confirm Workday portal.
   * Workday uses `data-automation-id` attributes extensively.
   */
  function confirmWorkday() {
    // Workday uses `data-automation-id` attributes on nearly every element
    const hasAutomationIds = document.querySelector('[data-automation-id]') !== null;
    const hasApplyFlow = document.querySelector(
      '[data-automation-id="applyFlowPage"], [data-automation-id="applicationForm"], [data-automation-id="jobPostingPage"], [data-automation-id="progressBar"]'
    ) !== null;

    const { pageName } = getWorkdayStep();

    return {
      confirmed: hasAutomationIds || hasApplyFlow,
      pageName,
      confidence: (hasAutomationIds || hasApplyFlow) ? OriginFillConfidence.HIGH : OriginFillConfidence.MEDIUM
    };
  }

  /**
   * Read the current step of a Workday application from its progress bar.
   * Workday renders: <li data-automation-id="progressBarActiveStep">current step 2 of 6 My Information</li>
   *
   * @returns {{ pageName: string, pageNumber: number, totalPages: number }}
   */
  function getWorkdayStep() {
    const active = document.querySelector('[data-automation-id="progressBarActiveStep"]');
    if (active) {
      const text = (active.textContent || '').replace(/\s+/g, ' ').trim();
      const match = text.match(/step\s+(\d+)\s+of\s+(\d+)\s*(.*)$/i);
      if (match) {
        return {
          pageName: match[3].trim() || `Step ${match[1]}`,
          pageNumber: parseInt(match[1], 10),
          totalPages: parseInt(match[2], 10)
        };
      }
      const steps = document.querySelectorAll('[data-automation-id="progressBar"] li');
      return {
        pageName: text.replace(/^current\s+step\s*/i, '') || 'Application Form',
        pageNumber: Array.from(steps).indexOf(active) + 1 || 1,
        totalPages: steps.length || 1
      };
    }

    return { pageName: detectWorkdayPage(), pageNumber: 1, totalPages: 1 };
  }

  /**
   * Fallback page name for Workday pages without a progress bar (older tenants).
   * @returns {string}
   */
  function detectWorkdayPage() {
    const sectionHeaders = [
      { selector: '[data-automation-id="contactInformationPage"], [data-automation-id="legalNameSection"]', name: 'My Information' },
      { selector: '[data-automation-id="myExperiencePage"], [data-automation-id="workExperienceSection"]', name: 'My Experience' },
      { selector: '[data-automation-id="primaryQuestionnairePage"], [data-automation-id="questionSection"]', name: 'Application Questions' },
      { selector: '[data-automation-id="voluntaryDisclosuresPage"]', name: 'Voluntary Disclosures' },
      { selector: '[data-automation-id="selfIdentificationPage"]', name: 'Self Identify' },
      { selector: '[data-automation-id="reviewJobApplicationPage"], [data-automation-id="reviewSection"]', name: 'Review' }
    ];

    for (const { selector, name } of sectionHeaders) {
      const el = document.querySelector(selector);
      if (el && isVisible(el)) return name;
    }

    // Fallback: check h2/h3 text content
    const headings = document.querySelectorAll('h2, h3');
    for (const h of headings) {
      const text = h.textContent.trim().toLowerCase();
      if (text.includes('my information') || text.includes('personal')) return 'My Information';
      if (text.includes('experience')) return 'My Experience';
      if (text.includes('question')) return 'Application Questions';
      if (text.includes('review')) return 'Review';
    }

    return 'Application Form';
  }

  /**
   * Whether the Workday page is a step of an application (as opposed to a job listing).
   * @returns {boolean}
   */
  function isWorkdayApplication() {
    return document.querySelector('[data-automation-id="applyFlowPage"], [data-automation-id="progressBar"]') !== null ||
      /\/apply(\/|$)/i.test(window.location.pathname);
  }

  /**
   * Confirm Greenhouse portal.
   */
  function confirmGreenhouse() {
    const hasAppForm = document.querySelector('#application') !== null
      || document.querySelector('#application_form') !== null
      || document.querySelector('.application--form') !== null;

    return {
      confirmed: hasAppForm,
      pageName: hasAppForm ? 'Application Form' : '',
      confidence: hasAppForm ? OriginFillConfidence.HIGH : OriginFillConfidence.NONE
    };
  }

  /**
   * Confirm Lever portal.
   */
  function confirmLever() {
    const hasLeverForm = document.querySelector('.application-form') !== null
      || document.querySelector('.application-page') !== null
      || document.querySelector('[class*="lever"]') !== null;

    return {
      confirmed: hasLeverForm,
      pageName: hasLeverForm ? 'Application Form' : '',
      confidence: hasLeverForm ? OriginFillConfidence.HIGH : OriginFillConfidence.NONE
    };
  }

  /**
   * Confirm iCIMS portal.
   */
  function confirmICIMS() {
    const hasICIMS = document.querySelector('.iCIMS_MainWrapper') !== null
      || document.querySelector('[id*="icims"]') !== null;

    return {
      confirmed: hasICIMS,
      pageName: hasICIMS ? 'Application Form' : '',
      confidence: hasICIMS ? OriginFillConfidence.HIGH : OriginFillConfidence.NONE
    };
  }

  /**
   * Confirm Taleo portal.
   */
  function confirmTaleo() {
    const hasTaleo = document.querySelector('.taleo-form') !== null
      || document.querySelector('[id*="taleo"]') !== null
      || document.querySelector('form[action*="taleo"]') !== null;

    return {
      confirmed: hasTaleo,
      pageName: hasTaleo ? 'Application Form' : '',
      confidence: hasTaleo ? OriginFillConfidence.HIGH : OriginFillConfidence.NONE
    };
  }

  // ─── Generic Portal Detection ─────────────────────────────────

  /**
   * Attempt generic detection on unknown sites.
   * Counts visible fields that look like job-application fields (with or without a <form>).
   *
   * @returns {{ type: string, confidence: string, pageName: string }}
   */
  function detectGeneric() {
    const none = { type: OriginFillPortals.NONE, confidence: OriginFillConfidence.NONE, pageName: '' };

    const inputs = Array.from(document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="search"]), select, textarea'
    )).filter(isVisible);
    if (inputs.length === 0) return none;

    // Job-application signals: the field types we know how to fill, plus résumé uploads
    let matchCount = 0;
    inputs.forEach(input => {
      if (input.type === 'file') {
        if (/\b(resume|résumé|cv)\b/i.test(`${getInputLabel(input)} ${input.name} ${input.id}`)) matchCount++;
        return;
      }
      if (OriginFillFieldMapper.detectFieldType(input).fieldType) matchCount++;
    });

    const matchRatio = matchCount / inputs.length;

    if (matchCount >= 3 && matchRatio >= 0.3) {
      return {
        type: OriginFillPortals.GENERIC,
        confidence: matchRatio >= 0.5 ? OriginFillConfidence.MEDIUM : OriginFillConfidence.LOW,
        pageName: 'Application Form'
      };
    }

    return none;
  }

  // ─── Utility ───────────────────────────────────────────────────

  /**
   * Get the visible label text for an input element.
   * @param {HTMLElement} input
   * @returns {string}
   */
  function getInputLabel(input) {
    // "✱" and "∗" are required markers too (Lever)
    const clean = (text) => (text || '')
      .replace(/[*✱∗]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[\s:]+$/, '')
      .trim();
    // Labels can sit inside a shadow root along with their input (web components)
    const root = input.getRootNode && input.getRootNode().querySelector ? input.getRootNode() : document;

    const namedBy = () => clean((input.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      .map(id => (root.getElementById ? root.getElementById(id) : null) || document.getElementById(id))
      .filter(el => el && el !== input)
      .map(el => writtenText(el))
      .join(' '));

    // The <label> of an upload usually is its button ("Choose file"); its name says what for
    if (input.type === 'file') {
      const name = namedBy() || uploadName(input, root, clean);
      if (name) return name;
    }

    // 1. Explicit <label for="...">: there can be several, and one may hold only an icon
    if (input.id) {
      const selector = `label[for="${CSS.escape(input.id)}"]`;
      const labels = Array.from(root.querySelectorAll(selector));
      if (labels.length === 0 && root !== document) labels.push(...document.querySelectorAll(selector));
      const text = labels.map(label => clean(shownText(label, '', MARKER))).find(Boolean) || labels.map(label => clean(writtenText(label))).find(Boolean);
      if (text) return text;
    }

    // 2. aria-labelledby (may reference several elements)
    if (namedBy()) return namedBy();

    // 3. Parent <label>
    const parentLabel = input.closest('label');
    if (parentLabel) {
      const text = shownText(parentLabel, 'input, select, textarea', AFFIX_OR_MARKER);
      if (clean(text)) return clean(text);
    }

    // 4. aria-label
    const ariaLabel = input.getAttribute('aria-label');
    if (ariaLabel) return clean(ariaLabel);

    // 5. Previous sibling text
    const prevSibling = input.previousElementSibling;
    if (prevSibling && (prevSibling.tagName === 'LABEL' || prevSibling.tagName === 'SPAN')) {
      const text = clean(shownText(prevSibling, '', MARKER));
      if (text && !NOT_A_LABEL.test(text)) return text;
    }

    // 6. Label of the surrounding field wrapper (Workday formField-*, generic .form-group)
    const wrapper = input.closest('[data-automation-id^="formField-"], .form-group, .field, .application-question');
    if (wrapper) {
      const label = wrapper.querySelector('label, legend');
      if (label && !label.contains(input) && clean(writtenText(label))) return clean(writtenText(label));
    }

    // 7. Text in the smallest container that holds only this input:
    //    <div class="control-group"><label>Legal First Name</label><div><input></div></div>
    const nearby = nearbyText(input, clean);
    if (nearby) return nearby;

    // 8. Placeholder
    return clean(input.placeholder || '');
  }

  const UPLOAD_BUTTON = /^(attach|upload|choose|browse|select|add|drop)(\s+(an?|your|or\s+drop))?(\s+(files?|documents?|attachments?))?(\s+here)?[\s.…]*$/i;

  /** What an upload is for when its label is only the button's ("Attach"): its group's name or its id. */
  function uploadName(input, root, clean) {
    const own = Array.from(input.id ? root.querySelectorAll(`label[for="${CSS.escape(input.id)}"]`) : []).concat(input.closest('label') || []);
    if (own.length === 0 || !own.every(label => UPLOAD_BUTTON.test(clean(shownText(label, 'input') || writtenText(label))))) return '';
    const group = input.closest('[role="group"][aria-labelledby], fieldset');
    if (group && group.querySelectorAll('input[type="file"]').length === 1) {
      const named = (group.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => (root.getElementById && root.getElementById(id)) || document.getElementById(id)).filter(Boolean);
      const text = clean((named.length ? named : Array.from(group.querySelectorAll('legend')).slice(0, 1)).map(writtenText).join(' '));
      if (text) return text;
    }
    // <div class="application-label">Your transcript</div> … <label>Upload file<input type="file"></label> (Lever)
    for (let node = parentOf(input.closest('label') || input), depth = 0; node && node !== document.body && depth < 5; node = parentOf(node), depth++) {
      if (node.querySelectorAll(FORM_CONTROLS).length > 1) break;
      const text = clean(shownText(node, 'input, button, label, a, [role="button"], script, style', AFFIX_OR_MARKER));
      if (/\p{L}/u.test(text) && !/^(no\s+file|drop|drag|or\b|max|\(?(pdf|file|accepted|allowed))/i.test(text)) return text.slice(0, 200);
    }
    // id="cover_letter"
    const words = (input.id || input.name || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim();
    return /^(resume|cv|cover letter|transcript|portfolio|certificates?|photo|references?)\b[a-z ]*$/i.test(words) ? words.charAt(0).toUpperCase() + words.slice(1).toLowerCase() : '';
  }

  const FORM_CONTROLS = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea, [contenteditable="true"]';

  /** Text that can't be a label: dial codes, separators, required markers, currencies, "https://". */
  const NOT_A_LABEL = /^(?:[\s\d+()\-–—.,:;*#/\\|@%₹$€£¥]|\b(?:rs|inr|usd|eur|gbp|https?|www)\b)*$/i;

  /**
   * Many forms (Yello, Rails/Bootstrap, tables) put the label next to the input without
   * linking them. Walk up while the container holds no other field and use its text.
   */
  function nearbyText(input, clean) {
    let node = parentOf(input);
    for (let depth = 0; node && node !== document.body && depth < 5; depth++) {
      const others = Array.from(node.querySelectorAll(FORM_CONTROLS)).filter(c =>
        c !== input && !(input.type === 'radio' && c.type === 'radio' && c.name === input.name));
      if (others.length > 0) break;

      // A block with several headings holds more than this field: its own heading is the last
      // one above it ("Education … Experience summary [box]")
      const above = Array.from(node.querySelectorAll('h1, h2, h3, h4, h5, h6'))
        .filter(h => (h.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING) && clean(shownText(h)));
      const text = clean(shownText(node,
        'input, select, textarea, button, option, script, style, [aria-hidden="true"], ' +
        '.iti__flag-container, .flag-container, .select2-container, .chosen-container, .selectize-control', AFFIX_OR_MARKER,
        above.length > 1 ? above[above.length - 1] : null));
      if (text && !NOT_A_LABEL.test(text)) return text.slice(0, 200);

      node = parentOf(node);
    }
    return '';
  }

  // Drawn before or after the box, not part of its label: "₹", "+91", "https://"
  const AFFIX = /^(?:[₹$€£¥%@]|\+\s*\d{1,4}|rs\.?|inr|usd|eur|gbp|https?:\/\/(?:www\.)?|www\.)$/i;
  // "Required" in an element of its own says nothing about what is asked
  const MARKER = /^[\s(*]*(?:required|optional)[\s)*.:]*$/i;
  const AFFIX_OR_MARKER = new RegExp(`${AFFIX.source}|${MARKER.source}`, 'i');

  // What the answer is used for, in a block of its own under the question: "This information is
  // only used for statistics". Anything that may change the question stays part of it.
  const EXPLANATION = /^[\s(]*(?:this\s+(?:information|question|data|section|is|will|helps?|field)|these\s+questions|we(?:'ll|'re|'d)?\s|your\s+(?:answers?|responses?|data|information|details|number|phone|e-?mail)|the\s+information|(?:please\s+)?note\b|providing|completi(?:on|ng)|used\s|only\s+used|for\s+(?:example|statistic\w*|reporting|demographic)|e\.\s?g\.|max(?:imum)?\b|accepted\s|supported\s|allowed\s)/i;
  const ASKS = /\?|\b(?:whether|if|which|what|confirm|indicate|select|choose|tick|check|state|specify|are\s+you|do\s+you|have\s+you|sponsor\w*|authori[sz]\w*)\b/i;

  function isExplanation(node) {
    if (!/^(?:p|div|small|em|i|ul|ol|aside)$/i.test(node.tagName) && !/hint|help|desc|note|info/i.test(node.getAttribute('class') || '')) return false;
    const text = node.textContent.replace(/[’]/g, "'").trim();
    return EXPLANATION.test(text) && !ASKS.test(text.replace(/\bif\s+you\s+(?:choose|prefer|wish|decline|would|don't|do)\b/gi, ' '));
  }

  /** The parent element, stepping out of a shadow root to its host. */
  function parentOf(node) {
    if (node.parentElement) return node.parentElement;
    const root = node.getRootNode && node.getRootNode();
    return root && root.host ? root.host : null;
  }

  /**
   * The text of an element as it's shown: hidden parts (error messages, an empty dropdown's
   * "No location found"), explanations under the question and anything matching `skip` are left
   * out.
   * @param {Element|Element[]} root - Several are read as one text
   * @param {string} [skip] - Selector of parts to leave out
   * @param {RegExp} [skipText] - Elements with this text are left out too
   * @param {Element|null} [from] - Leave out everything before this element
   * @returns {string}
   */
  function shownText(root, skip, skipText, from) {
    let parts = [];
    const walk = (node) => {
      if (node === from) parts = [];
      if (node.nodeType === 3) {
        parts.push(node.textContent);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node !== root && (WITHOUT_WORDS.test(node.tagName) || (skip && node.matches(skip)) ||
        (skipText && skipText.test(node.textContent.trim())) || !OriginFillDom.isVisible(node) ||
        (parts.some(part => /\p{L}/u.test(part)) && isExplanation(node)))) return;
      node.childNodes.forEach(walk);
    };
    (Array.isArray(root) ? root : [root]).forEach(walk);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  // Icons carry fallback text ("SVGs not supported by this browser")
  const WITHOUT_WORDS = /^(svg|noscript|object|template|script|style)$/i;

  /** The text of an element whether or not it's shown (labels for screen readers only). */
  function writtenText(root) {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === 3) parts.push(node.textContent);
      else if (node.nodeType === 1 && !WITHOUT_WORDS.test(node.tagName)) node.childNodes.forEach(walk);
    };
    walk(root);
    return parts.join('');
  }

  /**
   * Check if an element is visible in the DOM.
   * @param {HTMLElement} el
   * @returns {boolean}
   */
  function isVisible(el) {
    return OriginFillDom.isVisible(el);
  }

  // ─── Master Detection Function ────────────────────────────────

  /**
   * Run full portal detection on the current page.
   * @returns {{ type: string, confidence: string, pageName: string, url: string }}
   */
  function detect() {
    const url = window.location.href;

    // 1. URL-based detection
    const urlResult = detectFromURL(url);

    if (urlResult) {
      // 2. DOM confirmation for known portals
      const domResult = confirmFromDOM(urlResult.type);

      const detection = {
        type: urlResult.type,
        confidence: domResult.confirmed
          ? OriginFillConfidence.HIGH
          : urlResult.confidence,
        pageName: domResult.pageName || 'Application Form',
        pageNumber: 1,
        totalPages: 1,
        url
      };

      if (urlResult.type === OriginFillPortals.WORKDAY) {
        Object.assign(detection, getWorkdayStep());
        detection.isApplication = isWorkdayApplication();
      }

      _lastDetection = detection;
      OriginFillLogger.info(
        `Portal detected: ${detection.type} (${detection.confidence})`,
        detection.pageName
      );

      return detection;
    }

    // 3. Generic detection for unknown portals
    const genericResult = detectGeneric();
    const detection = {
      type: genericResult.type,
      confidence: genericResult.confidence,
      pageName: genericResult.pageName,
      pageNumber: 1,
      totalPages: 1,
      url
    };

    _lastDetection = detection;

    if (detection.type !== OriginFillPortals.NONE) {
      OriginFillLogger.info(
        `Generic portal detected (${detection.confidence})`,
        detection.pageName
      );
    }

    return detection;
  }

  /**
   * Get the last detection result (cached).
   * @returns {{ type: string, confidence: string, pageName: string, url: string } | null}
   */
  function getLastDetection() {
    return _lastDetection;
  }

  /**
   * Get a display name for a portal type.
   * @param {string} type
   * @returns {string}
   */
  function getPortalDisplayName(type) {
    const names = {
      [OriginFillPortals.WORKDAY]: 'Workday',
      [OriginFillPortals.GREENHOUSE]: 'Greenhouse',
      [OriginFillPortals.LEVER]: 'Lever',
      [OriginFillPortals.ICIMS]: 'iCIMS',
      [OriginFillPortals.TALEO]: 'Taleo',
      [OriginFillPortals.GENERIC]: platformName() || 'Job Form',
      [OriginFillPortals.NONE]: 'No Portal'
    };
    return names[type] || 'Unknown';
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    detect,
    getLastDetection,
    getPortalDisplayName,
    platformName,
    looksLikeApplication,
    asksForPassword,
    applicationWasSent,
    getInputLabel,
    shownText,
    isExplanation,
    isVisible,

    // Exposed for on-demand generic detection via chrome.scripting
    detectGeneric,
    detectFromURL,
    confirmFromDOM,
    detectWorkdayPage,
    getWorkdayStep,
    isWorkdayApplication
  });
})();
