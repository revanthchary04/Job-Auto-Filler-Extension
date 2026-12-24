/**
 * OriginFill — Question Reader
 * Works out how a form puts its question, so an answer is only given where it fits. "Yes, I
 * consent to a background check" must not answer "Have you ever failed a background check?",
 * and being allowed to work in India says nothing about the United States.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillQuestions = (() => {
  'use strict';

  // ─── Text ──────────────────────────────────────────────────────

  // Wordings that hold a "no" or "not" without turning the question around
  const HARMLESS = /\(?\s*\b(?:yes\s*(?:\/|or|,|\|)\s*no|y\s*\/\s*n)\b\s*\)?|\b(?:including\s+)?(?:but\s+)?not\s+limited\s+to\b|\bwhether\s+or\s+not\b|\bif\s+not\s+applicable\b/g;

  /** Lower-case, plain quotes, single spaces, no "*" or "(Yes/No)". */
  function tidy(text) {
    return String(text || '')
      .replace(/[‘’ʼ]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/\*/g, ' ')
      .toLowerCase()
      .replace(HARMLESS, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const ABBREVIATION = /(?:\b(?:inc|ltd|llc|co|corp|no|st|mr|mrs|ms|dr|vs|etc|approx|dept|govt|jr|sr)|\b[a-z])$/;

  /** Split into sentences, without breaking at "U.S." or "e.g.". */
  function sentencesOf(text) {
    const out = [];
    let start = 0;
    const stops = /[?!.]+["')\]]*(?=\s|$)/g;
    let m;
    while ((m = stops.exec(text))) {
      const end = m.index + m[0].length;
      if (m[0][0] === '.' && ABBREVIATION.test(text.slice(start, m.index))) continue;
      out.push(text.slice(start, end).trim());
      start = end;
    }
    out.push(text.slice(start).trim());
    return out.filter(s => /[a-z0-9]/.test(s));
  }

  // ─── Which one is meant ────────────────────────────────────────

  // "Phone (Work)", "CTC - Expected", "Name (Reference 1)"
  const NAME_PART = '(?:first|middle|last|full|legal|given|family)';
  const WHICH_WORD = '(?:' + [
    'current', 'present', 'previous', 'prior', 'former', 'past', 'last', 'latest', '(?:most\\s+)?recent', 'expected', 'desired', 'preferred',
    'work', 'office', 'official', 'business', 'company', 'employer', 'organi[sz]ation', 'school', 'college', 'university', 'institute',
    'emergency(?:\\s+contact)?', 'references?', 'referees?', 'referrer', 'manager', 'supervisor', 'recruiter', 'nominee', 'father', 'mother', 'parents?', 'guardian', 'spouse', 'friend', 'relative', 'colleague',
    'alternat(?:e|ive)', 'secondary', 'other', 'additional', 'issuing',
    'ug', 'pg', '(?:post|under)[\\s-]?graduat(?:e|ion)', 'graduation', 'bachelor', 'master', 'diploma', 'ssc', 'hsc', 'tenth', 'twelfth', '(?:class|std\\.?|standard)\\s+(?:x|xii|10|12)(?:th)?', '1[02]th(?:\\s+(?:class|std\\.?|standard|grade))?', 'xii?th'
  ].join('|') + ")(?:'?s)?(?:\\s+\\d)?";
  const WHICH = `${NAME_PART}|${WHICH_WORD}(?:\\s*(?:\\/|,|&|\\band\\b|\\bor\\b|\\s)\\s*${WHICH_WORD})*`;
  const WHICH_LAST = new RegExp(`^([^()[\\]:?]{2,60}?)\\s*(?:[([]\\s*(${WHICH})(?:\\s*,)?\\s*((?:\\b(?:in|per)\\s[^()[\\]]*)?[)\\]][^()[\\]?]*)|(?:\\s[-–—]|:)\\s*(${WHICH})[\\s*:]*)$`, 'i');

  /**
   * A label that says which one is meant after the thing itself, put in its usual order:
   * "Phone (Work)" → "Work Phone".
   * @param {string} label
   * @returns {{ thing: string, text: string }|null} Null for any other label
   */
  function whichOne(label) {
    const m = WHICH_LAST.exec(String(label || '').replace(/[‘’ʼ]/g, "'").trim());
    return m && { thing: m[1], text: `${m[2] || m[4]} ${m[1]} ${(m[3] || '').replace(/[)\]]/, ' ')}`.trim() };
  }

  // ─── How a question is put ─────────────────────────────────────

  const AUX = "(?:are|is|am|was|were|do|does|did|have|has|had|will|would|can|could|should|may|might|must|shall|aren't|isn't|don't|doesn't|didn't|haven't|hasn't|won't|wouldn't|can't|couldn't)";
  const WH = '(?:what|which|why|when|where|who|whom|whose|how)';

  const POLAR = new RegExp(`^${AUX}\\b`);
  const OPEN = new RegExp(`^(?:(?:in|to|for|at|from|by|on|with|under|since|of)\\s+)?(${WH})\\b(?:'s\\b)?`);
  // Where the words for the thing itself end: "what tools | do you use in your current role"
  const WANTED_END = new RegExp(`\\s(?:${AUX}|in|at|on|for|with|from|during|about|to|by|that|which|who|where|when|if|as|you|we|since|because|while|within|under|including)\\b`);
  // "Please indicate whether you…" asks yes or no
  const WHETHER = /\b(?:confirm|indicate|state|specify|mention|tell\s+us|let\s+us\s+know|advise|select|share|know)\s+(?:if|whether)\b/;
  const IMPERATIVE = /^(?:please\s+|kindly\s+)?(?:describe|explain|list|specify|state|mention|provide|enter|give|tell|share|name|upload|attach|elaborate|summari[sz]e|outline|detail|indicate|select|choose|pick|type|write|note)\b/;
  const STATEMENT = /^(?:i|i'm|i've|i'd|i'll|my|we|by\s+(?:checking|ticking|clicking|selecting|submitting|signing)\b.*\b(?:i|you))\b/;
  // "Can you share your notice period?" asks for the notice period, not yes or no
  const INDIRECT = /^(?:can|could|would|will)\s+you\s+(?:please\s+|kindly\s+)?(?:share|tell|provide|mention|let|specify|state|give|indicate|advise)\b|^(?:can|could|may)\s+(?:we|i)\s+(?:please\s+)?(?:know|have|ask)\b/;

  // Questions that hang on another answer: "If yes, …", "If you are under 18, …"
  const DEPENDENT = /^(?:if|in\s+case|where)\s+(?:yes|no|so|not|any|other|others|applicable|the\s+answer|your\s+answer|you\s+(?!are\s+(?:hired|selected|offered|successful|shortlisted|chosen)|were\s+(?:hired|selected|offered|chosen)))\b/;

  // Asks for a story, an opinion or an explanation
  const ESSAY = /\b(?:why|describe|explain|elaborate|discuss|walk\s+(?:us|me)\s+through|tell\s+(?:us|me)\s+(?:about|how(?!\s+you\s+(?:first\s+)?(?:heard|found|learn\w*|came|got|know|knew))|more|what|a\s+bit|something)|share\s+(?:an?|some|any|examples?|your\s+(?:experience|thoughts|story|views?|approach))|(?:give|provide)\s+(?:us\s+)?(?:an?\s+|some\s+|any\s+|your\s+)?(?:brief\s+|short\s+|detailed\s+)?(?:examples?|details|explanations?|descriptions?|overview|summary)|in\s+detail|your\s+(?:thoughts|opinion|views?|approach|understanding)|what\s+does\b.*\bmean|what\s+(?:makes|motivates|interests|excites|attracts)|how\s+(?:would|did|do|have|has)\s+you\s+(?!hear|find|learn|identify|self|come|get|know\s+about)|time\s+(?:when\s+)?you|example\s+of)\b/;
  // "How would you describe your gender?" is still a plain question about the person
  const SELF_DESCRIBED = /\bhow\s+(?:do|would)\s+your?\s+(?:currently\s+)?(?:self-?\s?)?(?:identify|describe)\b|\b(?:best|accurately)\s+describes?\b|\bdescribes\s+(?:you|yourself|your)\b/;

  // Turns the question around: a "Yes" to it means the opposite of the plain one
  const NEGATIVE = /\b(?:no|not|never|none|neither|nor|without|unable|unwilling|cannot|unless|except|can't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|haven't|hasn't|hadn't|won't|wouldn't|shouldn't|couldn't|free\s+(?:of|from)|(?:under|below)\s+(?:the\s+age\s+of\s+)?(?:\d+|eighteen)|younger|less\s+than|other\s+than|fail(?:s|ed|ing|ure)?|den(?:y|ied|ial)|refus\w+|declin\w+|revok\w+|suspend\w+|reject\w+|expir\w+|terminat\w+|dismiss\w*|withdr[ae]w\w*|lapsed|cancel\w*|restrict\w*|prevent\w*|prohibit\w*|preclud\w*|hinder\w*|limitations?|limited|objections?|object\s+to|disagree\w*|oppos\w+)\b/;

  /** Drop numbering ("3.", "Q2)") and lead-ins ("For this role, are you…" → "are you…"). */
  function core(sentence) {
    let s = sentence
      .replace(/^[\s("'[•·\-–—]+/, '')
      .replace(/^(?:q(?:uestion)?\s*)?\d{1,2}\s*[.):-]\s*/, '');
    if (DEPENDENT.test(s)) return s;
    const lead = s.match(new RegExp(`^[^?]{1,120}?(?:[:,;]|\\s[-–—])\\s+(?=(?:please\\s+)?(?:${AUX}|${WH})\\b)`));
    if (lead && !POLAR.test(s) && !OPEN.test(s)) s = s.slice(lead[0].length);
    // A heading run together with its question: "Data Consent Do you agree to…"
    const title = !POLAR.test(s) && !OPEN.test(s) && s.match(new RegExp(`^(?:(?!${WH}\\b)[\\w/&'-]+\\s+){1,4}(?=(?:are|do|did|have|will|would|can|could)\\s+you\\b)`));
    if (title) s = s.slice(title[0].length);
    return s.replace(/^(?:please|kindly)\s+(?=(?:confirm|indicate|state|specify)\s+(?:if|whether)\b)/, '');
  }

  const HOW_MUCH = /^\s+(?:long|much|many|soon|old|far|often|early)\b/;
  const IS = /^\s+(?:(?:is|are|was|were|(?:will|would)\s+be)\s+(?!(?:you|we|i|they)\b)|(?:will|would|should)\s+(?=(?:your|the)\b.*\bbe\b))/;

  /**
   * The start of an open question, up to the end of what it wants: "what tools" (do you use in
   * your current role?), "what is your current role" (at Acme?), "where" (did you get your degree?).
   */
  function wantedPart(s) {
    const start = s.match(OPEN);
    if (!start) return '';
    if (SELF_DESCRIBED.test(s)) return s;
    let end = start[0].length;
    if (/^(?:where|when|why|how)$/.test(start[1])) {
      const much = start[1] === 'how' && s.slice(end).match(HOW_MUCH);
      if (!much) return start[0];
      end += much[0].length;
    }
    const skipVerb = (pattern) => {
      const verb = s.slice(end).match(pattern);
      if (verb) end += verb[0].length - 1;
      return !!verb;
    };
    const skipThing = () => {
      const stop = s.slice(end).search(WANTED_END);
      end = stop < 0 ? s.length : end + stop;
    };
    skipVerb(IS);
    skipThing();
    // "how many days | is your notice period"
    if (skipVerb(/^\s+(?:is|are|was|were)\s+(?=(?:your|the)\b)/)) skipThing();
    return s.slice(0, end);
  }

  function describe(sentence) {
    const s = core(sentence);
    const withoutAsides = (t) => t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    const withoutEnd = (t) => t.replace(/[\s?:.!]+$/, '').trim();
    const plain = withoutAsides(sentence);
    const whether = WHETHER.test(s);
    const indirect = INDIRECT.test(s);
    const open = OPEN.test(s);
    const polar = !open && (POLAR.test(s) || whether);
    const imperative = !whether && IMPERATIVE.test(s);
    const statement = STATEMENT.test(s);
    return {
      text: withoutEnd(sentence),
      // The same with less around it, for wordings that must match from start to end
      texts: [...new Set([sentence, s, withoutAsides(s)].map(withoutEnd))],
      plain,
      core: s,
      wanted: open ? wantedPart(s) : '',
      polar,
      whether,
      indirect,
      open,
      imperative,
      statement,
      // A label rather than a sentence: "Visa sponsorship required", "Notice period"
      short: !polar && !open && !imperative && !statement && s.split(/\s+/).length <= 12,
      dependent: DEPENDENT.test(s),
      essay: ESSAY.test(s) && !SELF_DESCRIBED.test(s),
      negative: NEGATIVE.test(plain)
    };
  }

  const THIS = '(?:this|that|these|those|it|so)(?:\\s+(?:schedule|arrangement|set-?\\s?up|requirements?|expectations?|conditions?|commitments?|model|policy|pattern|rota|hours|timings?|basis|terms))?';
  const AGREE = '(?:able|willing|comfortable|ok|okay|open|available|happy|fine|agree|accept|commit|meet|fulfil|fulfill|satisfy|ready|prepared|support|accommodate|do|work)';
  // "Are you able to commit to that schedule?"
  const POINTS_BACK = new RegExp(`^${AUX}\\s[^,;:]{0,60}\\b${AGREE}\\b[^,;:]{0,40}\\b${THIS}$`);
  // "Does this work for you?", "Is that something you can commit to?"
  const FINE_WITH_IT = new RegExp(`^(?:does|would|will|is|are)\\s+${THIS}\\s+(?:be\\s+)?(?:suit|acceptable|possible|feasible|${AGREE}|something\\s+[^,;:]{0,30}\\b${AGREE})\\b[^,;:]{0,30}$`);

  /**
   * What a label asks. Explanations around the question ("Please note we can't offer
   * sponsorship. Do you understand?") are left out; without a question mark the whole text counts.
   * A question that points back is read with the sentence before it: "This role is hybrid. Does
   * that work for you?"
   * @param {string} text
   * @returns {Array<Object>} One entry per question, see `describe`
   */
  function read(text) {
    const clean = tidy(text);
    if (!clean) return [];
    const isQuestion = (s) => /\?["')\]]*$/.test(s);
    const sentences = sentencesOf(clean);
    if (!sentences.some(isQuestion)) return [describe(clean)];
    return sentences.map((sentence, i) => {
      if (!isQuestion(sentence)) return null;
      const before = sentences[i - 1];
      const asked = core(sentence.replace(/[\s?"')\]]+$/, ''));
      if (!before || isQuestion(before) || !(POINTS_BACK.test(asked) || FINE_WITH_IT.test(asked))) return describe(sentence);
      return { ...describe(`${POINTS_BACK.test(asked) ? asked : 'are you comfortable with this'}: ${before}`), pointsBack: true };
    }).filter(q => q && !q.dependent);
  }

  /** Whether a question is turned around once the words an entry expects are set aside. */
  function isNegative(question, ignore) {
    if (!ignore) return question.negative;
    return NEGATIVE.test(question.plain.replace(ignore, ' '));
  }

  /** Whether a label is phrased as a yes/no question ("Do you live in this city?"). */
  function isPolar(text) {
    const questions = read(text);
    return questions.length > 0 && questions.every(q => q.polar && !q.indirect);
  }

  // ─── Countries and places ──────────────────────────────────────

  // code, name as used in a sentence, what its citizens are called, how forms write it.
  // Short forms are matched in capitals only: "US" is a country, "us" isn't
  const COUNTRIES = [
    ['US', 'the United States', 'American', /\bunited\s+states(?:\s+of\s+america)?\b|\bu\.\s?s\.(?:\s?a\.?)?|\busa\b/i, /\bUS\b|(?<!\b(?:Latin|North|South|Central)\s)\bAmerica\b/],
    ['GB', 'the United Kingdom', 'British', /\bunited\s+kingdom\b|\bgreat\s+britain\b|\bbritain\b|\bengland\b|\bscotland\b|\bwales\b|\bnorthern\s+ireland\b|\bu\.\s?k\./i, /\bUK\b|\bGB\b/],
    ['EU', 'the European Union', '', /\beuropean\s+(?:union|economic\s+area)\b/i, /\bEU\b|\bEEA\b/],
    ['IN', 'India', 'Indian', /\bindia\b/i],
    ['CA', 'Canada', 'Canadian', /\bcanada\b/i],
    ['AU', 'Australia', 'Australian', /\baustralia\b/i],
    ['NZ', 'New Zealand', 'New Zealander', /\bnew\s+zealand\b/i],
    ['IE', 'Ireland', 'Irish', /(?<!\bnorthern\s)\bireland\b/i],
    ['DE', 'Germany', 'German', /\bgermany\b/i],
    ['FR', 'France', 'French', /\bfrance\b/i],
    ['NL', 'the Netherlands', 'Dutch', /\bnetherlands\b|\bholland\b/i],
    ['BE', 'Belgium', 'Belgian', /\bbelgium\b/i],
    ['LU', 'Luxembourg', 'Luxembourger', /\bluxembourg\b/i],
    ['CH', 'Switzerland', 'Swiss', /\bswitzerland\b/i],
    ['AT', 'Austria', 'Austrian', /\baustria\b/i],
    ['ES', 'Spain', 'Spanish', /\bspain\b/i],
    ['PT', 'Portugal', 'Portuguese', /\bportugal\b/i],
    ['IT', 'Italy', 'Italian', /\bitaly\b/i],
    ['SE', 'Sweden', 'Swedish', /\bsweden\b/i],
    ['NO', 'Norway', 'Norwegian', /\bnorway\b/i],
    ['DK', 'Denmark', 'Danish', /\bdenmark\b/i],
    ['FI', 'Finland', 'Finnish', /\bfinland\b/i],
    ['PL', 'Poland', 'Polish', /\bpoland\b/i],
    ['CZ', 'the Czech Republic', 'Czech', /\bczech\s+republic\b|\bczechia\b/i],
    ['HU', 'Hungary', 'Hungarian', /\bhungary\b/i],
    ['RO', 'Romania', 'Romanian', /\bromania\b/i],
    ['BG', 'Bulgaria', 'Bulgarian', /\bbulgaria\b/i],
    ['GR', 'Greece', 'Greek', /\bgreece\b/i],
    ['EE', 'Estonia', 'Estonian', /\bestonia\b/i],
    ['LT', 'Lithuania', 'Lithuanian', /\blithuania\b/i],
    ['LV', 'Latvia', 'Latvian', /\blatvia\b/i],
    ['HR', 'Croatia', 'Croatian', /\bcroatia\b/i],
    ['RS', 'Serbia', 'Serbian', /\bserbia\b/i],
    ['UA', 'Ukraine', 'Ukrainian', /\bukraine\b/i],
    ['RU', 'Russia', 'Russian', /\brussia\b|\brussian\s+federation\b/i],
    ['TR', 'Turkey', 'Turkish', /\bturkey\b|\bt[uü]rkiye\b/i],
    ['IL', 'Israel', 'Israeli', /\bisrael\b/i],
    ['AE', 'the United Arab Emirates', 'Emirati', /\bunited\s+arab\s+emirates\b|\bu\.\s?a\.\s?e\.|\bdubai\b|\babu\s+dhabi\b/i, /\bUAE\b/],
    ['SA', 'Saudi Arabia', 'Saudi', /\bsaudi\s+arabia\b/i, /\bKSA\b/],
    ['QA', 'Qatar', 'Qatari', /\bqatar\b/i],
    ['KW', 'Kuwait', 'Kuwaiti', /\bkuwait\b/i],
    ['OM', 'Oman', 'Omani', /\boman\b/i],
    ['BH', 'Bahrain', 'Bahraini', /\bbahrain\b/i],
    ['EG', 'Egypt', 'Egyptian', /\begypt\b/i],
    ['ZA', 'South Africa', 'South African', /\bsouth\s+africa\b/i],
    ['NG', 'Nigeria', 'Nigerian', /\bnigeria\b/i],
    ['KE', 'Kenya', 'Kenyan', /\bkenya\b/i],
    ['GH', 'Ghana', 'Ghanaian', /\bghana\b/i],
    ['PK', 'Pakistan', 'Pakistani', /\bpakistan\b/i],
    ['BD', 'Bangladesh', 'Bangladeshi', /\bbangladesh\b/i],
    ['LK', 'Sri Lanka', 'Sri Lankan', /\bsri\s+lanka\b/i],
    ['NP', 'Nepal', 'Nepali', /\bnepal\b/i],
    ['CN', 'China', 'Chinese', /\bchina\b/i],
    ['HK', 'Hong Kong', 'Hong Konger', /\bhong\s+kong\b/i],
    ['TW', 'Taiwan', 'Taiwanese', /\btaiwan\b/i],
    ['JP', 'Japan', 'Japanese', /\bjapan\b/i],
    ['KR', 'South Korea', 'South Korean', /(?<!\bnorth\s)\bkorea\b/i],
    ['SG', 'Singapore', 'Singaporean', /\bsingapore\b/i],
    ['MY', 'Malaysia', 'Malaysian', /\bmalaysia\b/i],
    ['TH', 'Thailand', 'Thai', /\bthailand\b/i],
    ['VN', 'Vietnam', 'Vietnamese', /\bviet\s?nam\b/i],
    ['ID', 'Indonesia', 'Indonesian', /\bindonesia\b/i],
    ['PH', 'the Philippines', 'Filipino', /\bphilippines\b/i],
    ['BR', 'Brazil', 'Brazilian', /\bbrazil\b/i],
    ['MX', 'Mexico', 'Mexican', /(?<!\bnew\s)\bmexico\b/i],
    ['AR', 'Argentina', 'Argentine', /\bargentina\b/i],
    ['CL', 'Chile', 'Chilean', /\bchile\b/i],
    ['CO', 'Colombia', 'Colombian', /\bcolombia\b/i],
    ['PE', 'Peru', 'Peruvian', /\bperu\b/i],
    ['CR', 'Costa Rica', 'Costa Rican', /\bcosta\s+rica\b/i]
  ].map(([code, name, demonym, words, capitals]) => Object.freeze({ code, name, demonym, words, capitals: capitals || null }));

  const isShouting = (text) => /[A-Z]/.test(text) && !/[a-z]/.test(text);

  /**
   * The countries a question names, in its original spelling.
   * @param {string} text
   * @returns {Array<{ code: string, name: string, demonym: string }>}
   */
  function countriesIn(text) {
    const s = String(text || '');
    // In an all-capitals label "US" may just be "us"
    const capitalsCount = !isShouting(s) || /\b(?:IN|THE)\s+(?:US|UK|UAE|EU)\b/.test(s);
    return COUNTRIES.filter(c => c.words.test(s) || (capitalsCount && c.capitals && c.capitals.test(s)));
  }

  /** The country a profile value stands for ("USA", "India", "IN"), or null. */
  function countryOf(value) {
    const s = String(value || '').trim();
    if (!s) return null;
    const upper = s.toUpperCase();
    return COUNTRIES.find(c => c.code === upper) || (upper === 'UK' ? countryByCode('GB') : null) ||
      countriesIn(s.length <= 4 ? upper : s)[0] || null;
  }

  function countryByCode(code) {
    return COUNTRIES.find(c => c.code === code) || null;
  }

  /** The country whose citizens go by this word ("Indian" → India), or null. */
  function countryOfNationality(value) {
    const s = String(value || '').trim().toLowerCase();
    if (!s) return null;
    return COUNTRIES.find(c => c.demonym && c.demonym.toLowerCase() === s) || countryOf(value);
  }

  // Capitals-only words are visa types and other codes ("H-1B", "ITAR"), except these
  const SHORT_PLACES = /^(?:NYC|NY|NJ|SF|LA|DC|NCR)$/;
  const NOT_PLACES = /^(?:the|a|an|this|that|these|those|our|your|my|any|all|which|what|i|hq|office|offices|headquarters|company|country|role|job|position|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i;

  /**
   * Places a question names after "in / at / to / our …" ("our New York office"), other than
   * countries. Nothing is read from Title Case or capitals-only labels, where every word looks
   * like a name.
   * @param {string} text
   * @returns {string[]}
   */
  function placesIn(text) {
    const s = String(text || '');
    if (isShouting(s)) return [];
    const words = s.split(/\s+/).filter(w => /^[A-Za-z]/.test(w));
    if (words.length > 4 && words.filter(w => /^[A-Z]/.test(w)).length > words.length * 0.6) return [];

    const found = [];
    const pattern = /\b(?:in|at|to|near|from|within|around|into|of|our|the)\s+((?:[A-Z][\w.'-]*)(?:(?:,\s*|\s+)(?:[A-Z][\w.'-]*))*)/g;
    let m;
    while ((m = pattern.exec(s))) {
      const place = m[1].split(/,\s*/)[0].split(/\s+/).filter(w => !NOT_PLACES.test(w) && (/[a-z]/.test(w) || SHORT_PLACES.test(w))).join(' ').replace(/[.'-]+$/, '');
      if (place && countriesIn(place).length === 0) found.push(place);
    }
    return [...new Set(found)];
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    COUNTRIES,
    tidy,
    whichOne,
    read,
    isNegative,
    isPolar,
    countriesIn,
    countryOf,
    countryByCode,
    countryOfNationality,
    placesIn
  });
})();
