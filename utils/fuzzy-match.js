/**
 * OriginFill — Option Matching
 * Finds the entry of a list (drop-down, radio buttons, tick boxes) that says the same as an
 * answer, in whatever words the form uses: "30 days" is "1 month", "Hyderabad" is
 * "Hyderabad, Telangana, India". When no entry clearly does, there is no match: an empty
 * field is better than a wrong answer.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillFuzzyMatch = (() => {
  'use strict';

  // ─── Text ──────────────────────────────────────────────────────

  /**
   * Calculate the Levenshtein edit distance between two strings.
   * Uses single-row optimization for O(min(m,n)) space complexity.
   *
   * @param {string} a
   * @param {string} b
   * @returns {number} Edit distance
   */
  function levenshteinDistance(a, b) {
    if (a === b) return 0;
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;

    // Ensure a is the shorter string (for space optimization)
    if (a.length > b.length) {
      [a, b] = [b, a];
    }

    const aLen = a.length;
    const bLen = b.length;

    // Previous row of distances
    let prevRow = new Array(aLen + 1);
    for (let i = 0; i <= aLen; i++) {
      prevRow[i] = i;
    }

    for (let j = 1; j <= bLen; j++) {
      let prev = j; // prevRow[0] for current row

      for (let i = 1; i <= aLen; i++) {
        let current;

        if (a[i - 1] === b[j - 1]) {
          current = prevRow[i - 1];
        } else {
          current = 1 + Math.min(
            prevRow[i - 1],  // substitution
            prevRow[i],      // deletion
            prev             // insertion
          );
        }

        prevRow[i - 1] = prev;
        prev = current;
      }

      prevRow[aLen] = prev;
    }

    return prevRow[aLen];
  }

  /**
   * Text reduced to what it says: lower case, no accents, punctuation or articles. Letters of
   * every script are kept, and so are the signs that change a meaning ("C++", "5+", "< 1 year").
   * @param {string} str
   * @returns {string}
   */
  function normalize(str) {
    if (!str) return '';
    return String(str)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC') // é → e
      .toLowerCase()
      .replace(/['’‘`´]/g, '')
      .replace(/&/g, ' and ')
      .replace(/([\p{L}\p{N}])\+/gu, '$1 plus ')
      .replace(/([\p{L}])#/gu, '$1 sharp ')
      .replace(/(?:<|≤)=?(?=\s*[\d$₹€£])/g, ' under ')
      .replace(/(?:>|≥)=?(?=\s*[\d$₹€£])/g, ' over ')
      .replace(/(\d),(?=\d)/g, '$1')
      .replace(/(?<!\d)\.|\.(?!\d)|[^\p{L}\p{M}\p{N}\s.]/gu, ' ') // 8.6 is not 86
      .replace(/\b(the|of|an|and|at|in|for|a(?=\s+\p{L}{2}))\b/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Whether two labels say the same thing (case, punctuation and articles ignored).
   * @param {string} a
   * @param {string} b
   * @returns {boolean}
   */
  function isSameText(a, b) {
    if (!a || !b) return false;
    if (String(a).trim().toLowerCase() === String(b).trim().toLowerCase()) return true;
    const first = normalize(a);
    return !!first && first === normalize(b);
  }

  /** "Bengaluru / Bangalore", "India (+91)", "Texas - TX" → their parts. */
  function itemsOf(text) {
    return String(text).split(/\s*[,;/|()[\]:•]\s*|\s+[-–—]\s+|\s+\bor\b\s+/i).map(t => t.trim()).filter(Boolean);
  }

  // ─── Pick a list entry ─────────────────────────────────────────

  /**
   * Pick the option that says the same as an answer. Candidates are tried in priority order
   * (the answer first, then its other wordings), and an option that reads exactly like one of
   * them wins. Never falls back to "Other"-style options.
   *
   * @param {Array<{ el: any, text: string }>} options
   * @param {string[]} candidates
   * @param {Object} [context]
   * @param {string} [context.fieldType] - What the field holds; places, degrees, skills and
   *   names of colleges have their own rules
   * @param {{ city?: string, state?: string, country?: string }} [context.place] - Where the
   *   place is, to tell Hyderabad in India from Hyderabad in Pakistan
   * @returns {{ el: any, text: string, confidence: 'exact'|'high'|'medium' }|null}
   */
  function pickOption(options, candidates, { fieldType, place } = {}) {
    const usable = options.filter(o => o.text && o.text.trim());
    const values = candidates.filter(c => c !== undefined && c !== null && String(c).trim()).map(String);
    if (usable.length === 0 || values.length === 0) return null;

    // Skills keep their symbols: "C++" and "C#" are not "C"
    if (fieldType === 'skills') return pickSameSkill(usable, values);
    if (fieldType === 'phoneCountryCode') return pickDialCode(usable, values, place);
    if (CITY_TYPES.has(fieldType) || (place && place.anyCity)) return pickCity(usable, values, place || {});
    if (fieldType === 'address') return pickAddress(usable, values, place || {});
    if (fieldType === 'degree') return pickDegree(usable, values);

    for (const value of values) {
      const exact = usable.find(o => isSameText(o.text, value));
      if (exact) return { ...exact, confidence: 'exact' };
    }

    // Names: a near match is another country, college or subject
    if (REGION_TYPES[fieldType]) return pickRegion(usable, values, REGION_TYPES[fieldType], place || {});
    if (NAME_OPTIONAL_WORDS[fieldType]) return pickCoveringName(usable, values, NAME_OPTIONAL_WORDS[fieldType], fieldType === 'institution');

    const date = isDateList(usable, values, fieldType) ? pickDate(usable, values, fieldType) : undefined;
    if (date !== undefined) return date;
    const amount = pickAmount(usable, values[0]);
    if (amount !== undefined) return amount;

    for (const value of values) {
      const found = pickByWords(usable, value);
      if (found) return found;
    }
    return null;
  }

  // ─── Yes, no, and rather not say ───────────────────────────────

  const LEADS_WITH_YES = /^(?:yes|y|true)(?=$|\s*[,.;:!(–—-]|\s+(?:i|we|it|but|with|and)\b)/i;
  const LEADS_WITH_NO = /^(?:no|n|false)(?=$|\s*[,.;:!(–—-]|\s+(?:i|we|it|not|never)\b)/i;
  const DECLINES = /\b(?:prefer|choose|rather|wish|want|elect|opt)\w*\s+not\b|\b(?:do\s+not|don['’]?t)\s+(?:wish|want|care|choose)\s+to\b|\bdeclin\w*|\bnot\s+(?:to\s+)?(?:disclosed?|say|answer|specif(?:y|ied)|declared?|stated)\b|\bundisclosed\b/i;

  /**
   * The option that starts with the same "Yes" or "No" ("No, I don't have a disability"). Of
   * several ("Yes", "Yes, but only for my current employer") none is certain.
   */
  function pickYesNo(options, isYes) {
    const leading = options.filter(o => (isYes ? LEADS_WITH_YES : LEADS_WITH_NO).test(o.text.trim()));
    return leading.length === 1 ? { ...leading[0], confidence: 'high' } : null;
  }

  // ─── Words ─────────────────────────────────────────────────────

  const FILLER_WORDS = new Set(['i', 'am', 'is', 'are', 'my', 'me', 'do', 'does', 'have', 'has', 'be', 'to', 'or', 'on', 'as', 'by', 'with', 'you', 'your', 'a']);
  const NEGATIONS = /\b(?:not|no|non|never|none|neither|nor|without|cannot|unable|unwilling|unavailable)\b/;

  /** Its words, and whether it says "not". */
  function meaningOf(text) {
    const plain = String(text).toLowerCase().replace(/[’‘`]/g, "'").replace(/\bcan't\b/g, 'cannot').replace(/\bwon't\b/g, 'will not').replace(/n't\b/g, ' not');
    const negative = NEGATIONS.test(plain);
    const words = normalize(plain).split(' ').filter(w => w && !FILLER_WORDS.has(w) && !NEGATIONS.test(w));
    return { words, negative };
  }

  /** The same word, also as plural or another form ("engineer", "engineering"), or one typo off. */
  function isSameWord(a, b) {
    if (a === b) return true;
    if (/\d/.test(a) || /\d/.test(b)) return false;
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (long === `${short}s` && short.length >= 3) return true;
    if (short.length >= 5 && long.startsWith(short) && long.length - short.length <= 3) return true;
    return short.length >= 8 && long.length - short.length <= 1 && levenshteinDistance(a, b) <= 1;
  }

  /**
   * The option with the same words as an answer, give or take explanations ("Hybrid (3 days in
   * the office)") and extra words after it ("LinkedIn Jobs"). Extra words before it make it
   * something else ("American Indian" is not "Indian"), and so does a "not".
   */
  function pickByWords(options, value) {
    const answer = String(value).trim();
    if (/^(?:yes|y|true)$/i.test(answer)) return pickYesNo(options, true);
    if (/^(?:no|n|false)$/i.test(answer)) return pickYesNo(options, false);
    if (DECLINES.test(answer)) {
      const declining = options.find(o => DECLINES.test(o.text));
      return declining ? { ...declining, confidence: 'high' } : null;
    }

    const want = meaningOf(answer);
    if (want.words.length === 0) return null;

    let best = null;
    for (const option of options) {
      if (DECLINES.test(option.text)) continue;
      // The whole text, how it starts, and the short names in it ("Single / Never married")
      const parts = [option.text, ...itemsOf(option.text).filter((item, i) => i === 0 || item.split(/\s+/).length <= 3)];
      const score = Math.max(...parts.map(part => {
        const have = meaningOf(part);
        return have.negative === want.negative ? likeness(want.words, have.words, want.negative) : 0;
      }));
      if (score <= 0) continue;
      if (!best || score > best.score + 0.001) best = { option, score, tied: false };
      else if (Math.abs(score - best.score) <= 0.001 && !isSameText(option.text, best.option.text)) best.tied = true;
    }
    return best && !best.tied ? { ...best.option, confidence: best.score >= 0.8 ? 'high' : 'medium' } : null;
  }

  /** How alike two word lists are, 0 when they say different things. */
  function likeness(want, have, negative) {
    if (have.length === 0) return 0;
    const shared = want.filter(w => have.some(h => isSameWord(w, h))).length;
    if (shared === 0) return 0;
    const coverage = shared / want.length;
    const precision = have.filter(h => want.some(w => isSameWord(w, h))).length / have.length;
    const score = 2 * coverage * precision / (coverage + precision);
    const sameStart = isSameWord(want[0], have[0]);
    // Not a veteran at all is not a protected veteran either
    if (coverage === 1) return precision >= (negative ? 0.5 : 0.67) || (sameStart && precision >= 0.3) ? score : 0;
    if (precision === 1) return coverage >= 0.67 || (sameStart && coverage >= 0.5) ? score : 0;
    return score >= 0.8 && want.length >= 4 ? score : 0;
  }

  // ─── Amounts: years, notice periods, pay, scores ───────────────

  const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, thirty: 30, 'forty five': 45, sixty: 60, ninety: 90 };
  // In days, or in units of money
  const UNITS = [
    { kind: 'time', words: 'days?', factor: 1 },
    { kind: 'time', words: 'weeks?|wks?', factor: 7 },
    { kind: 'time', words: 'months?|mos?|mths?', factor: 30 },
    { kind: 'time', words: 'years?|yrs?', factor: 365 },
    { kind: 'money', words: 'lpa|lakhs?|lacs?|l', factor: 1e5 },
    { kind: 'money', words: 'crores?|cr', factor: 1e7 },
    { kind: 'money', words: 'k|thousand', factor: 1e3 },
    { kind: 'money', words: 'm|mn|million', factor: 1e6 },
    { kind: 'percent', words: '%|percent(?:age)?|per\\s+cent', factor: 1 }
  ];
  const UNIT = `(?:\\s*(${UNITS.map(u => u.words).join('|')})(?![a-z]))?`;
  const NUMBER = `(?:[$₹€£]|rs\\.?|inr|usd|eur|gbp)?\\s*(\\d+(?:\\.\\d+)?)${UNIT}`;
  const RANGE = new RegExp(`${NUMBER}(?:\\s+pa)?\\s*(?:-|to|and)\\s*${NUMBER}`);
  const SINGLE = new RegExp(NUMBER);
  const AT_LEAST = /\d\s*(?:[a-z%]+\s*)?(?:\+|plus\b|(?:or|and|&)\s+(?:more|above|over|greater|up|older)\b)|(?:≥|>=)\s*\S*\d|\b(?:at\s+least|min(?:imum)?(?:\s+of)?|from)\s+\S*\d/;
  const MORE_THAN = />\s*\S*\d|\b(?:more|greater|longer)\s+than\s+\S*\d|\b(?:over|above|beyond|exceeding)\s+\S*\d/;
  const LESS_THAN = /<\s*\S*\d|\b(?:less|fewer|lower)\s+than\s+\S*\d|\b(?:under|below)\s+\S*\d/;
  const AT_MOST = /(?:≤|<=)\s*\S*\d|\b(?:up\s*to|within|max(?:imum)?(?:\s+of)?|at\s+most|no\s+more\s+than)\s+\S*\d|\d\s*(?:[a-z%]+\s*)?(?:or|and|&)\s+(?:less|fewer|below|under)\b/;
  const AT_ONCE = /^(?:immediate(?:ly)?|available\s+(?:now|immediately)|asap|no\s+notice|now)\b|\bimmediate(?:ly)?\s+(?:join\w*|available|start)|\bjoin\s+immediately\b/;

  /**
   * Read "3-5 years", "15 days or less", "More than 10", "₹10,00,000 - ₹15,00,000", "8.6/10".
   * @returns {{ min: number, max: number, minOpen: boolean, maxOpen: boolean, kind: string, factor: number }|null}
   *   In days for times, in units of money for pay
   */
  function readAmount(text) {
    let s = String(text).toLowerCase().replace(/[–—−]/g, '-').replace(/\bper\s+(?:annum|year|month)\b|\bp\.?\s?a\.?\b/g, ' ').replace(/(\d),(?=\d{2,3}(?!\d))/g, '$1');
    Object.keys(NUMBER_WORDS).forEach(word => { s = s.replace(new RegExp(`\\b${word}\\b`, 'g'), NUMBER_WORDS[word]); });
    s = s.replace(/\b(?:a|an)\s+(?=(?:day|week|month|year)\b)/g, '1 ').replace(/\s+/g, ' ').trim();
    if (AT_ONCE.test(s)) return { min: 0, max: 0, minOpen: false, maxOpen: false, kind: 'time', factor: 1 };

    const unitOf = (word) => word ? UNITS.find(u => new RegExp(`^(?:${u.words})$`).test(word)) : null;
    const range = s.match(RANGE);
    if (range) {
      const last = unitOf(range[4]);
      const first = unitOf(range[2]) || last;
      const min = +range[1] * (first ? first.factor : 1);
      const max = +range[3] * (last || first || { factor: 1 }).factor;
      return max > min ? { min, max, minOpen: false, maxOpen: false, kind: (last || first || {}).kind || 'number', factor: (last || first || { factor: 1 }).factor } : null;
    }
    const single = s.match(SINGLE);
    if (!single) return null;
    const unit = unitOf(single[2]);
    const n = +single[1] * (unit ? unit.factor : 1);
    const amount = { min: n, max: n, minOpen: false, maxOpen: false, kind: unit ? unit.kind : 'number', factor: unit ? unit.factor : 1 };
    if (AT_LEAST.test(s)) return { ...amount, max: Infinity };
    if (AT_MOST.test(s)) return { ...amount, min: 0 };
    if (MORE_THAN.test(s)) return { ...amount, max: Infinity, minOpen: true };
    if (LESS_THAN.test(s)) return { ...amount, min: 0, maxOpen: true };
    return amount;
  }

  /** An answer that is an amount and little else: "4", "30 days", "12.5 LPA", "8.6/10". */
  function isAmount(text) {
    const s = String(text).trim();
    if (AT_ONCE.test(s.toLowerCase())) return true;
    if (!/^(?:[$₹€£<>~]|rs\.?|inr|usd|about|around|approx\.?|less|more|up|within)?\s*(?:than|to)?\s*[$₹€£]?\s*\d/i.test(s) && !/^(?:one|two|three|four|six|a)\s+(?:weeks?|months?|years?)\b/i.test(s)) return false;
    if (/\d\s*[/-]\s*\d+\s*[/-]\s*\d|^\d{1,2}\/\d{4}$|^\d{4}-\d{2}/.test(s)) return false; // A date
    return s.replace(/[\d.,\s]+/g, ' ').trim().split(/\s+/).length <= 5;
  }

  /**
   * The option whose amount is, or whose range holds, the answer's: "30 days" is "1 month",
   * "4" is in "3-5 years", "12 LPA" is in "10-15 Lakhs".
   * @returns {Object|null|undefined} undefined when the answer or the list isn't about amounts
   */
  function pickAmount(options, value) {
    if (!isAmount(value)) return undefined;
    const want = readAmount(value);
    if (!want) return undefined;
    const target = want.max === Infinity ? want.min : (want.min + want.max) / 2;

    let nearest = null;
    let inRange = null;
    let readable = 0;
    for (const option of options) {
      const have = readAmount(option.text);
      if (!have) continue;
      if (want.kind !== 'number' && have.kind !== 'number' && want.kind !== have.kind) continue;
      readable++;
      // "12 LPA" among "10-15": the list is in lakhs. "4" among "3-5 years": the answer is in years
      let scale = 1;
      let wanted = target;
      if (have.kind === 'number' && want.kind !== 'number') scale = want.kind === 'money' && Math.max(have.min, have.max === Infinity ? 0 : have.max) >= 1000 ? 1 : want.factor;
      if (want.kind === 'number' && have.kind !== 'number') wanted = have.kind === 'money' && target >= 1000 ? target : target * have.factor;
      const min = have.min * scale;
      const max = have.max * scale;

      if (min === max) {
        // Across units only: "30 days" is a month, "5 years" isn't 5.5
        const slack = want.kind === 'time' && have.kind === 'time' && want.factor !== have.factor ? Math.max(1, wanted * 0.1) : Math.abs(wanted) * 1e-6;
        const distance = Math.abs(min - wanted);
        if (distance <= slack && (!nearest || distance < nearest.distance)) nearest = { option, distance };
      } else if (!inRange) {
        const slack = want.kind === 'time' && have.kind === 'time' && wanted > 7 ? wanted * 0.02 : 0;
        const above = have.minOpen ? wanted > min + slack : wanted >= min - slack;
        const below = have.maxOpen ? wanted < max - slack : wanted <= max + slack;
        if (above && below) inRange = { option };
      }
    }
    if (nearest) return { ...nearest.option, confidence: 'exact' };
    if (inRange) return { ...inRange.option, confidence: 'exact' };
    return readable > 0 ? null : undefined;
  }

  // ─── Dates: "May 2026", "2024 - 2026", "2027 or later" ─────────

  const DATE_TYPES = new Set(['eduStartYear', 'eduEndYear', 'workStartDate', 'workEndDate']);
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  // Only roughly: colleges differ
  const TERMS = { spring: [1, 5], summer: [6, 8], fall: [9, 12], autumn: [9, 12], winter: [12, 12] };
  const PART_OF_YEAR = `(?:(?:${MONTHS.join('|')})[a-z]*|${Object.keys(TERMS).join('|')}|q[1-4])`;
  const DATE_IN_TEXT = new RegExp(`(?:\\b(${PART_OF_YEAR})\\.?(?:\\s*(?:/|-|or|and|to)\\s*(${PART_OF_YEAR})\\.?)?[\\s,-]*|\\b(\\d{1,2})\\s*/\\s*)?\\b((?:19|20)\\d{2})(?!\\d)(?:\\s*[-/]\\s*(\\d{2})(?!\\d)|\\s+(${PART_OF_YEAR})\\b)?`, 'g');

  /**
   * The months a text covers, counted from year 0. `rough` for terms like "Spring 2026".
   * @returns {{ from: number, to: number, rough?: boolean }|null}
   */
  function readMonths(text) {
    const s = String(text).toLowerCase().replace(/[–—−]/g, '-');
    if (NEGATIONS.test(s)) return null;
    const partOf = (name) => TERMS[name] || (name[0] === 'q' ? [name[1] * 3 - 2, name[1] * 3] : Array(2).fill(MONTHS.indexOf(name.slice(0, 3)) + 1));

    const points = [...s.matchAll(DATE_IN_TEXT)].map(([, name, until, number, year, after, behind]) => {
      const start = year * 12;
      // An academic year: "2025-26"
      if (after > 12) return +after === (+year + 1) % 100 ? { from: start + 7, to: start + 18 } : null;
      const named = name || behind;
      const month = +(number || after);
      const [first, last] = named ? partOf(named) : month ? [month, month] : [1, 12];
      const end = until ? partOf(until)[1] : last;
      return first <= end && end <= 12 ? { from: start + first - 1, to: start + end - 1, rough: !!TERMS[named] } : null;
    });
    if (points.length === 0 || points.length > 2 || points.includes(null)) return null;
    const [point, second] = points;
    if (second) return second.to > point.from ? { from: point.from, to: second.to, rough: point.rough || second.rough } : null;
    if (/(?:\bor|\band|&)\s+(?:earlier|before|prior|older)\b|\bup\s*to\b|\bno\s+later\b|\bby\b/.test(s)) return { ...point, from: -Infinity };
    if (/\b(?:before|prior\s+to|earlier\s+than|pre)\b/.test(s)) return { from: -Infinity, to: point.from - 1 };
    if (/(?:\bor|\band|&)\s+(?:later|after|beyond|newer|above)\b|\bonwards?\b|\d\s*\+|\b(?:since|from)\b/.test(s)) return { ...point, to: Infinity };
    if (/\b(?:after|later\s+than|beyond)\b/.test(s)) return { from: point.to + 1, to: Infinity };
    return point;
  }

  /** Whether a list is about dates, by what it is for or because every number in it is a year. */
  function isDateList(options, values, fieldType) {
    if (DATE_TYPES.has(fieldType)) return true;
    const isYear = (number) => /^(?:19|20)\d{2}$/.test(number);
    const numbered = options.filter(o => /\d/.test(o.text));
    return isYear(values[0]) && numbered.length > 0 &&
      numbered.every(o => readMonths(o.text) && o.text.replace(/(\d),(?=\d{3})/g, '$1').match(/\d{3,}/g).every(isYear));
  }

  /**
   * The option that covers a date. A year alone doesn't tell May from December: then only an
   * option that is the one for that year will do.
   * @returns {Object|null|undefined} undefined when the answer or the list has no dates
   */
  function pickDate(options, values, fieldType) {
    const [date] = values.map(v => OriginFillFieldMapper.parseDate(v)).filter(d => d && d.year).sort((a, b) => !!b.month - !!a.month);
    if (!date) return undefined;
    const from = date.year * 12 + (date.month || 1) - 1;
    const to = date.year * 12 + (date.month || 12) - 1;
    const read = options.map(option => ({ option, span: readMonths(option.text) })).filter(o => o.span);

    // 2026 is in "2024 - 2026" and in "2026 - 2028": an end closes a period, a start opens it
    const edge = /End/.test(fieldType) ? 'to' : /Start/.test(fieldType) ? 'from' : null;
    const atEdge = (several) => several.filter(({ span }) => edge && Math.floor(span[edge] / 12) === date.year);
    const onlyOne = (several) => several.length === 1 ? { ...several[0].option, confidence: 'medium' } : null;

    const width = ({ span }) => span.rough ? 3 : span.to - span.from;
    const holding = read.filter(({ span }) => span.from <= from && span.to >= to).sort((a, b) => width(a) === width(b) ? 0 : width(a) - width(b));
    if (holding.length > 0) {
      const isPeriods = holding.length > 1 && width(holding[0]) > 11;
      if (isPeriods && atEdge(holding).length > 0) return onlyOne(atEdge(holding));
      if (holding.length > 1 && width(holding[0]) === width(holding[1])) return null;
      const [{ option, span }] = holding;
      return { ...option, confidence: span.rough ? 'medium' : 'high' };
    }
    const touching = read.filter(({ span }) => span.from <= to && span.to >= from);
    if (touching.length > 0) return onlyOne(touching) || onlyOne(atEdge(touching));

    const now = new Date();
    if (fieldType === 'eduEndYear' && to < now.getFullYear() * 12 + now.getMonth()) {
      const done = options.filter(o => /\b(?:already|have|has)\s+(?:\w+\s+)?graduated\b|^graduated\b/i.test(o.text) && !NEGATIONS.test(o.text.toLowerCase()));
      if (done.length === 1) return { ...done[0], confidence: 'high' };
    }
    return read.length > 0 ? null : undefined;
  }

  // ─── Places ────────────────────────────────────────────────────

  const CITY_TYPES = new Set(['city', 'workCity', 'eduCity', 'currentLocation', 'workLocation']);
  // Words a place name can come with and still be the same place
  const REGION_TYPES = Object.freeze({
    country: 'the of republic democratic peoples united kingdom states state federal federation islamic plurinational bolivarian commonwealth',
    workCountry: 'the of republic democratic peoples united kingdom states state federal federation islamic plurinational bolivarian commonwealth',
    eduCountry: 'the of republic democratic peoples united kingdom states state federal federation islamic plurinational bolivarian commonwealth',
    state: 'the of state province region territory union ut nct national capital',
    workState: 'the of state province region territory union ut nct national capital',
    eduState: 'the of state province region territory union ut nct national capital'
  });
  const CITY_EXTRAS = 'the of city town urban rural district metro metropolitan greater area areas region all downtown central';
  // The same city under two names
  const CITY_NAMES = [
    ['Bengaluru', 'Bangalore'], ['Mumbai', 'Bombay', 'Navi Mumbai'], ['Kolkata', 'Calcutta'], ['Chennai', 'Madras'], ['Gurugram', 'Gurgaon'],
    ['Thiruvananthapuram', 'Trivandrum'], ['Kochi', 'Cochin'], ['Mysuru', 'Mysore'], ['Mangaluru', 'Mangalore'], ['Puducherry', 'Pondicherry'],
    ['Vadodara', 'Baroda'], ['Visakhapatnam', 'Vizag'], ['Prayagraj', 'Allahabad'], ['Belagavi', 'Belgaum'], ['Hubballi', 'Hubli'],
    ['New Delhi', 'Delhi', 'Delhi NCR', 'NCR'], ['Pune', 'Poona'], ['Varanasi', 'Banaras', 'Benares'], ['Kozhikode', 'Calicut'],
    ['New York', 'New York City', 'NYC'], ['San Francisco', 'SF', 'San Francisco Bay Area', 'Bay Area'], ['Kyiv', 'Kiev'], ['Beijing', 'Peking'],
    ['Ho Chi Minh City', 'Saigon'], ['Munich', 'München'], ['Cologne', 'Köln'], ['Zurich', 'Zürich'], ['Warsaw', 'Warszawa'], ['Prague', 'Praha'], ['Vienna', 'Wien'], ['Lisbon', 'Lisboa'], ['Rome', 'Roma'], ['Milan', 'Milano']
  ];

  const wordsOf = (text) => normalize(text).split(' ').filter(Boolean);
  const isCode = (word) => /^[a-z]{1,3}$|^\d+$/.test(word);

  function cityNames(city) {
    const group = CITY_NAMES.find(names => names.some(n => isSameText(n, city)));
    return group ? [city, ...group.filter(n => !isSameText(n, city) && n !== 'Navi Mumbai')] : [city];
  }

  /** Whether a text is one of these names and nothing more, short codes and `extras` aside. */
  function isName(text, names, extras = '') {
    if (names.some(name => isSameText(text, name))) return true;
    const allowed = new Set(extras.split(' '));
    const have = wordsOf(text);
    return names.some(name => {
      const want = wordsOf(name);
      if (want.length === 0 || want.join('').length <= 2) return false;
      return want.every(w => have.includes(w)) && have.every(h => want.includes(h) || allowed.has(h) || /^\d+$/.test(h));
    });
  }

  const namesOf = (fieldType, value) => value ? OriginFillFieldMapper.getValueAliases(fieldType, value) : [];

  /**
   * A country or state by name: "India (+91)", "Korea, Republic of", "TX - Texas". Never a
   * similar one: "Iran" is not "Iraq", "Virginia" is not "West Virginia".
   */
  function pickRegion(options, values, extras, place) {
    let best = null;
    for (const option of options) {
      const items = itemsOf(option.text);
      const whole = isName(option.text, values, extras);
      if (!whole) {
        const rest = items.filter(item => !isName(item, values, extras));
        if (rest.length === items.length) continue;
        // Everything else must be a code, or the country the state is in
        const countries = namesOf('country', place.country);
        if (!rest.every(item => wordsOf(item).every(isCode) || isName(item, countries, REGION_TYPES.country) || isName(item, [], extras) || wordsOf(item).every(w => extras.split(' ').includes(w)))) continue;
      }
      const extra = wordsOf(option.text).length;
      if (!best || extra < best.extra) best = { option, extra };
    }
    return best ? { ...best.option, confidence: 'exact' } : null;
  }

  /**
   * A city: in the right state and country when the option names them. Lists of places are
   * searched for the city first, then (for "Where are you located?") the state or country.
   */
  function pickCity(options, values, place) {
    const states = namesOf('state', place.state);
    const countries = namesOf('country', place.country);
    const cities = place.anyCity ? values : [place.city || values[0]];

    for (const city of cities.filter(Boolean)) {
      const names = cityNames(String(city).split(',')[0].trim());
      let best = null;
      let rivals = 0;
      for (const option of options) {
        const items = itemsOf(option.text);
        const rest = items.filter(item => !isName(item, names, CITY_EXTRAS));
        if (rest.length === items.length && !isName(option.text, names, CITY_EXTRAS)) continue;
        const inState = states.length > 0 && rest.some(item => isName(item, states, REGION_TYPES.state));
        const inCountry = countries.length > 0 && rest.some(item => isName(item, countries, REGION_TYPES.country));
        const namesOtherCountry = !inCountry && countries.length > 0 && rest.length > 0 && OriginFillQuestions.countriesIn(rest.join(', ')).length > 0;
        const unknown = rest.filter(item => !wordsOf(item).every(isCode)).length;
        // 4, 3: place confirmed · 2: only the city is named · 1: something else is named
        const level = namesOtherCountry ? 0 : inState ? 4 : inCountry && (states.length === 0 || unknown <= 1) ? 3 : unknown === 0 && rest.length === 0 ? 2 : unknown === 0 ? 1.5 : 1;
        if (level === 0) continue;
        if (!best || level > best.level) {
          // "Hyderabad, Telangana, India" is your city, your state and your country, nothing else
          const whole = level >= 3 && rest.every(item => isName(item, states, REGION_TYPES.state) || isName(item, countries, REGION_TYPES.country));
          best = { option, level, whole };
          rivals = 0;
        } else if (level === best.level && !isSameText(option.text, best.option.text)) rivals++;
      }
      if (!best) continue;
      // Another state of the same country, or an unknown one: certain only when nothing else fits
      if (best.level <= 1 && (states.length > 0 && options.length > 1 && rivals > 0)) return null;
      if (best.level < 2 || rivals > 0) return { ...best.option, confidence: 'medium' };
      return { ...best.option, confidence: isSameText(best.option.text, city) || best.whole ? 'exact' : 'high' };
    }

    if (place.whole) {
      const region = (states.length && pickRegion(options, states, REGION_TYPES.state, place)) || (countries.length && pickRegion(options, countries, `${REGION_TYPES.country} remote`, place));
      if (region) return { ...region, confidence: 'high' };
    }
    return null;
  }

  const STREET_WORDS = Object.freeze({ rd: 'road', st: 'street', ave: 'avenue', av: 'avenue', ln: 'lane', dr: 'drive', blvd: 'boulevard', apt: 'apartment', ste: 'suite', fl: 'floor', no: '' });
  const streetWords = (text) => wordsOf(text).map(w => (w in STREET_WORDS ? STREET_WORDS[w] : w)).filter(Boolean);

  /**
   * A suggested address ("12 MG Road, Hyderabad, Telangana, India"): the whole street, in the
   * person's own city. The same street name is found in many.
   */
  function pickAddress(options, values, place) {
    const street = streetWords(values[0]);
    const cities = place.city ? cityNames(place.city) : [];
    const found = options.find(option => {
      const words = streetWords(option.text);
      return street.every(w => words.includes(w)) && itemsOf(option.text).some(item => isName(item.replace(/\b\d{4,6}\b/g, ' '), cities, CITY_EXTRAS));
    });
    return found ? { ...found, confidence: 'high' } : null;
  }

  /** A country calling code: "+91", "India (+91)", "IN +91". Codes several countries share go by country. */
  function pickDialCode(options, values, place = {}) {
    const code = (values[0].match(/\d{1,4}/) || [''])[0];
    if (!code) return null;
    const matching = options.filter(o => {
      const marked = o.text.match(/\+\s*(\d{1,4})\b/);
      return marked ? marked[1] === code : new RegExp(`(?:^|\\D)0{0,2}${code}(?:\\D|$)`).test(o.text);
    });
    const countries = namesOf('country', place.country);
    const own = matching.find(o => itemsOf(o.text.replace(/\+?\s*\d+/g, ' ')).some(item => isName(item, countries, REGION_TYPES.country)));
    if (own) return { ...own, confidence: 'exact' };
    if (matching.length === 1) return { ...matching[0], confidence: 'exact' };
    if (matching.length > 1) return { ...matching[0], confidence: 'medium' };
    // A list of country names alone
    return countries.length ? pickRegion(options, countries, REGION_TYPES.country, {}) : null;
  }

  // ─── Degrees ───────────────────────────────────────────────────

  const LEVELS = [
    ['doctorate', /\b(?:ph\.?\s?d|d\.?\s?phil|doctor(?:ate|al)?|m\.?\s?d|j\.?\s?d|ed\.?\s?d|pharm\.?\s?d)\b/i],
    ['master', /\bmaster'?s?\b|\bpost[\s-]?grad\w*|\bpg(?:dm|\b)|\bm\.?\s?(?:tech|sc?|a|com|e|eng|phil|b\.?\s?a|c\.?\s?a|arch|ed|pharm|des|plan|lib|f\.?\s?a|p\.?\s?h|p\.?\s?a|s\.?\s?w)\b\.?|\bll\.?\s?m\b/i],
    ['bachelor', /\bbachelor'?s?\b|\bunder[\s-]?grad\w*|\bug\b|\bb\.?\s?(?:tech|sc?|a|com|e|eng|b\.?\s?a|c\.?\s?a|arch|ed|pharm|des|plan|lib|voc|f\.?\s?a|p\.?\s?t|d\.?\s?s|h\.?\s?m|s\.?\s?w)\b\.?|\bmbbs\b|\bbams\b|\bbhms\b|\bll\.?\s?b\b/i],
    ['associate', /\bassociate'?s?\b/i],
    ['school', /\bhigh\s+school\b|\bsecondary\b|\bged\b|\bintermediate\b|\bhsc\b|\bssc\b|\b1[02]th\b|\bclass\s+x(?:ii)?\b|\bmatriculation\b/i],
    ['diploma', /\bdiploma\b|\bpolytechnic\b/i],
    ['bachelor', /^\s*graduat(?:e|ion)\s*$/i]
  ];
  // Options that name a level and no subject
  const LEVEL_ONLY = /^(?:(?:a|an|the|or|and|of|in|any|other|completed?|four|4|three|3|two|2|year|yr|college|university|degree|level|equivalent|higher|programme?|holder|bachelor'?s?|master'?s?|associate'?s?|doctor(?:ate|al)?|phd|post|under|graduate|graduation|undergraduate|postgraduate|ug|pg|high|school|diploma|ged|secondary|s)[\s\W]*)+$/i;

  function degreeLevel(text) {
    const found = LEVELS.find(([, pattern]) => pattern.test(text));
    return found ? found[0] : null;
  }

  // What follows the "B." or "M." of a degree's short name
  const DEGREE_SUBJECTS = Object.freeze({
    tech: 'Technology', e: 'Engineering', eng: 'Engineering', engg: 'Engineering', s: 'Science', sc: 'Science', a: 'Arts', com: 'Commerce',
    ba: 'Business Administration', ca: 'Computer Applications', arch: 'Architecture', ed: 'Education', pharm: 'Pharmacy', des: 'Design',
    fa: 'Fine Arts', pa: 'Public Administration', ph: 'Public Health', sw: 'Social Work', phil: 'Philosophy'
  });
  const DEGREE_SHORTHANDS = Object.freeze({
    phd: 'Doctor of Philosophy', dphil: 'Doctor of Philosophy', llb: 'Bachelor of Laws', llm: 'Master of Laws', md: 'Doctor of Medicine', edd: 'Doctor of Education'
  });

  /**
   * A degree's full name: "B.Tech", "BTech in CSE" and "Bachelors of Technology" are all
   * "Bachelor of Technology".
   * @param {string} text
   * @param {boolean} [whole=false] - Read all of it: "Bachelor of Science in Nursing" is a degree of
   *   its own then, and "BTech in CSE" isn't one
   * @returns {string|null}
   */
  function degreeName(text, whole = false) {
    const said = String(text || '').replace(/[’'.]/g, '').replace(/\s+/g, ' ').trim();
    const read = (name) => {
      const written = name.match(/^(bachelor|master|doctor)s?(?: degree)? (?:of|in) ([a-z][a-z &]*)$/i);
      if (written) return `${written[1]} of ${written[2]}`.toLowerCase().replace(/\b(?!(?:of|and|in)\b)[a-z]/g, letter => letter.toUpperCase());
      const short = name.replace(/[^a-z]/gi, '').toLowerCase();
      const subject = /^[bm]/.test(short) && DEGREE_SUBJECTS[short.slice(1)];
      return subject ? `${short[0] === 'b' ? 'Bachelor' : 'Master'} of ${subject}` : DEGREE_SHORTHANDS[short] || null;
    };
    if (whole) return read(said);
    const [first, second] = said.split(/\s+in\s+|\s*[(,/–—]\s*|\s+-\s+/i);
    return read(first) || (/^(bachelor|master)s?(?: degree)?$/i.test(first) && second ? read(`${first} of ${second}`) : null);
  }

  /**
   * A degree: written another way ("BTech / BE", "Bachelor of Technology (B.Tech)"), or the
   * list's name for its level ("Bachelor's degree or equivalent"). Never another level.
   */
  function pickDegree(options, values) {
    const key = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const level = degreeLevel(values[0]);
    const name = degreeName(values[0]);
    const sameLevel = options.filter(o => !level || !degreeLevel(o.text) || degreeLevel(o.text) === level || itemsOf(o.text).some(item => degreeLevel(item) === level));

    const written = sameLevel.find(o => isSameText(o.text, values[0]));
    if (written) return { ...written, confidence: 'exact' };
    // "BT - Bachelor of Technology"
    const own = name ? sameLevel.filter(o => itemsOf(o.text).some(item => degreeName(item, true) === name)) : [];
    if (own.length) return { ...own.sort((a, b) => itemsOf(a.text).length - itemsOf(b.text).length)[0], confidence: 'exact' };
    for (const value of values) {
      const exact = sameLevel.find(o => isSameText(o.text, value));
      if (exact) return { ...exact, confidence: 'exact' };
      const named = sameLevel.filter(o => itemsOf(o.text).some(item => key(item) === key(value)));
      if (named.length) return { ...named.sort((a, b) => itemsOf(a.text).length - itemsOf(b.text).length)[0], confidence: 'high' };
    }
    if (!level) return pickByWords(options, values[0]);

    const general = sameLevel.filter(o => degreeLevel(o.text) === level && LEVEL_ONLY.test(o.text));
    if (general.length) return { ...general[0], confidence: 'high' };
    const words = meaningOf(values[0]).words;
    const best = sameLevel.filter(o => degreeLevel(o.text) === level && words.length > 1 && words.every(w => meaningOf(o.text).words.some(h => isSameWord(w, h))));
    return best.length === 1 ? { ...best[0], confidence: 'medium' } : null;
  }

  // ─── Names: colleges, subjects, skills ─────────────────────────

  /**
   * Words a name can drop and still be the same name, per field. Every other word must be in
   * the option: "Vasavi College of Pharmacy" is not "Vasavi College of Engineering", and
   * "Computer Engineering" is not "Computer Science". Subjects often leave out "Engineering"
   * ("Mechanical" = "Mechanical Engineering").
   */
  const NAME_OPTIONAL_WORDS = Object.freeze({
    institution: new Set(['of', 'the', 'and', 'for', 'in', 'at', 'with']),
    fieldOfStudy: new Set(['of', 'the', 'and', 'for', 'in', 'with', 'engineering', 'studies', 'major', 'honours', 'honors']),
    company: new Set(['the', 'and', 'of', 'inc', 'llc', 'ltd', 'limited', 'pvt', 'private', 'corp', 'corporation', 'co', 'company', 'group'])
  });

  // Words that find nothing useful in a search box
  const SEARCH_SKIP_WORDS = new Set(['university', 'college', 'institute', 'institution', 'school', 'of', 'the', 'and', 'for', 'in', 'at',
    'engineering', 'technology', 'science', 'sciences', 'arts', 'commerce', 'management', 'national', 'state', 'government',
    'deemed', 'autonomous', 'campus', 'academy', 'polytechnic', 'research', 'studies']);

  // Short forms lists use for the same word
  const WORD_FORMS = Object.freeze({
    engg: 'engineering', eng: 'engineering', engr: 'engineering', tech: 'technology', technological: 'technology',
    inst: 'institute', instt: 'institute', univ: 'university', govt: 'government', sci: 'science', sciences: 'science',
    mgmt: 'management', st: 'saint'
  });

  const LINKING_WORDS = new Set(['and', 'of', 'the', 'for', 'in', 'at', 'with']);

  function nameWords(text) {
    return String(text || '').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9+#]+/).filter(Boolean).map(w => WORD_FORMS[w] || w);
  }

  /**
   * Whether a word of a name is in an option: the same word, a longer/shorter form
   * ("Communication"/"Communications"), or an acronym of its words ("IIT" = Indian Institute of
   * Technology, "CSE" = Computer Science and Engineering). Acronyms only count when written in
   * capitals.
   */
  function optionHasWord(optionText, word, acronym) {
    const words = nameWords(optionText);
    if (words.some(w => w === word || (word.length >= 4 && w.startsWith(word)) || (w.length >= 4 && word.startsWith(w)))) {
      return 'word';
    }
    if (acronym && word.length >= 2 && word.length <= 6) {
      const initials = words.filter(w => !LINKING_WORDS.has(w)).map(w => w[0]).join('');
      if (initials.includes(word)) return 'acronym';
    }
    return null;
  }

  /**
   * The option holding every word of the name that matters. Words after a comma or in brackets
   * ("…, Karimnagar") are where the place is, which lists often leave out, so they're optional.
   * Of several, the one with the fewest extra words wins.
   */
  function pickCoveringName(options, values, optionalWords, distinctOrder = false) {
    for (const value of values) {
      const main = value.split(/,|\(|\s[-–—]\s/)[0];
      const rawWords = main.split(/[^A-Za-z0-9+#&]+/).filter(Boolean);
      const words = nameWords(main);
      const distinctive = words.filter(w => !optionalWords.has(w));
      const required = distinctive.length ? distinctive : words;
      if (required.length === 0) continue;
      const isAcronym = (w) => rawWords.some(r => r.toLowerCase() === w && /^[A-Z]{2,6}$/.test(r));

      let best = null;
      for (const option of options) {
        const found = required.map(w => optionHasWord(option.text, w, isAcronym(w)));
        if (found.some(f => !f)) continue;
        if (distinctOrder && isTurnedAround(main, option.text)) continue;
        const extra = nameWords(option.text).length - words.length;
        const confidence = found.includes('acronym') ? 'medium' : 'high';
        if (!best || extra < best.extra) best = { option, extra, confidence };
      }
      if (best) return { ...best.option, confidence: best.confidence };
    }
    return null;
  }

  /** "University of Washington" and "Washington University" are two universities. */
  function isTurnedAround(a, b) {
    const flipped = (one, other) => {
      const m = nameWords(one).join(' ').match(/^university of (\w+)/);
      return !!m && nameWords(other).join(' ').startsWith(`${m[1]} university`);
    };
    return flipped(a, b) || flipped(b, a);
  }

  /**
   * The word of a college or subject name that finds it in a search box ("Vaageshwari"), when
   * the list may spell the rest differently.
   * @returns {string} '' when every word is generic
   */
  function distinctiveWord(value, fieldType) {
    if (!NAME_OPTIONAL_WORDS[fieldType]) return '';
    const main = String(value || '').split(/,|\(|\s[-–—]\s/)[0];
    return main.split(/[^A-Za-z0-9+#]+/).find(w => w.length >= 4 && !SEARCH_SKIP_WORDS.has(w.toLowerCase()) && !WORD_FORMS[w.toLowerCase()]) || '';
  }

  function skillKey(text) {
    return String(text || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9+#]/g, '');
  }

  /**
   * The names an option goes by: "Cascading Style Sheets (CSS)" is also "CSS", "Java
   * (Programming Language)" is "Java", "CSS3" and "Python 3" are "CSS" and "Python".
   */
  function skillNames(text) {
    const t = String(text || '');
    const parts = [t, t.replace(/\(.*?\)/g, ' ').trim(), ...(t.match(/\(([^)]+)\)/g) || []).map(m => m.slice(1, -1)), t.split(/\s[-–—:]\s|:\s/)[0]];
    const names = new Set();
    parts.forEach(part => {
      names.add(skillKey(part));
      names.add(skillKey(part.replace(/[\s-]*v?\d+(\.\d+)*\+?$/i, '')));
    });
    names.delete('');
    return names;
  }

  /**
   * The option that is the same skill, or nothing: skills that share a word are different
   * skills ("CSS" and "CSS ML", "React" and "React Native", "Java" and "JavaScript").
   */
  function pickSameSkill(options, values) {
    for (const value of values) {
      const want = skillKey(value);
      if (!want) continue;
      const found = options.find(o => skillKey(o.text) === want) || options.find(o => skillNames(o.text).has(want));
      if (found) return { ...found, confidence: skillKey(found.text) === want ? 'exact' : 'high' };
    }
    return null;
  }

  // ─── "Other" ───────────────────────────────────────────────────

  /**
   * How strongly an option reads as "my answer isn't listed": "Other" / "Others (please
   * specify)" and "Not listed" / "Not found" score highest, "Other University" next,
   * "None of the above" last. 0 for anything else ("None" and "N/A" mean something different).
   * @param {string} text
   * @returns {number}
   */
  function otherOptionScore(text) {
    const t = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!t) return 0;
    if (/^others?( please specify| specify)?$/.test(t)) return 4;
    if (/\b(not listed|unlisted|not found|not in (the )?list|not available in (the )?list|can t find|cannot find|could not find|couldn t find)\b/.test(t)) return 3;
    if (/^others?\b/.test(t) && t.split(' ').length <= 6) return 2;
    if (/\bnone of (the )?above\b/.test(t)) return 1;
    return 0;
  }

  /**
   * The "Other" / "Not listed" choice in a list, for when the real answer (a college or
   * course the form doesn't know) is missing. Only used when a caller asks for it: pickOption
   * itself never falls back to "Other".
   * @param {Array<{el: any, text: string}>} options
   * @returns {{el: any, text: string, confidence: 'other'}|null}
   */
  function pickOtherOption(options) {
    let best = null;
    let bestScore = 0;
    for (const option of options || []) {
      const score = otherOptionScore(option.text);
      if (score > bestScore) {
        best = option;
        bestScore = score;
      }
    }
    return best ? { ...best, confidence: 'other' } : null;
  }

  return Object.freeze({
    pickOption,
    pickOtherOption,
    distinctiveWord,
    otherOptionScore,
    isSameText,
    isSameCity: (a, b) => cityNames(String(a || '')).some(name => isSameText(name, b)),
    cityNames,
    degreeLevel,
    degreeName,
    readAmount,
    levenshteinDistance,
    normalize
  });
})();
