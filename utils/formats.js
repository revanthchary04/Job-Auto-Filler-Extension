/**
 * OriginFill — Formats
 * Turns profile values into what a single box asks for: a date in the order of its placeholder,
 * plain digits where units aren't accepted, a phone number without its country code when that
 * has a list of its own. Whatever had to be assumed is said, so the person can check it.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillFormats = (() => {
  'use strict';

  const two = (n) => String(n).padStart(2, '0');

  // ─── Dates ─────────────────────────────────────────────────────

  // "DD-MM-YYYY", "mm / yyyy", "TT.MM.JJJJ" (German), "JJ/MM/AAAA" (French), "MMM YYYY"
  const DATE_FORMAT = /\b(d{1,2}|t{2}|j{2}|m{1,4}|y{2,4}|a{4}|j{4})(?:(\s*[/.\-\s]\s*)(d{1,2}|t{2}|j{2}|m{1,4}|y{2,4}|a{4}|j{4}))(?:(\s*[/.\-\s]\s*)(d{1,2}|t{2}|j{2}|y{2,4}|a{4}|j{4}))?\b/i;
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const partOf = (token) => {
    const t = token.toLowerCase();
    if (/^m/.test(t)) return 'month';
    return /^(y|a|jjj)/.test(t) ? 'year' : 'day';
  };

  /**
   * Which single part of a date a field holds, when it isn't the whole date: "Start month",
   * "Year", placeholder "MM".
   * @param {string} text - Its label, hints and placeholder
   * @returns {'day'|'month'|'year'|null}
   */
  function datePart(text) {
    const t = String(text || '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    if (DATE_FORMAT.test(t) || /\bmonth\s*(\/|and|&|or)\s*year\b|\bmonth\s+year\b/.test(t)) return null;
    const found = [
      /\bmonths?\b|(^|\s)mm(\s|$)/.test(t) && 'month',
      /\byears?\b|(^|\s)y{4}(\s|$)/.test(t) && 'year',
      /\bdays?\b|(^|\s)dd(\s|$)/.test(t) && 'day'
    ].filter(Boolean);
    return found.length === 1 ? found[0] : null;
  }

  /** The number of a month written by its name ("Jul", "July"), or 0. */
  function monthOf(text) {
    const name = String(text || '').trim().toLowerCase().replace(/\.$/, '');
    return MONTH_NAMES.findIndex(m => m.toLowerCase() === name || m.slice(0, 3).toLowerCase() === name || (name === 'sept' && m === 'September')) + 1;
  }

  const hasDateFormat = (input) => [input.placeholder, input.getAttribute('data-date-format'), input.getAttribute('data-format'), input.getAttribute('aria-placeholder')]
    .some(hint => DATE_FORMAT.test(hint || ''));

  /** The part of a date a list offers, going by its options. */
  function datePartOfOptions(texts) {
    const real = texts.map(t => String(t).trim()).filter(t => /\d|[a-z]{3}/i.test(t) && !/^(select|choose|day|month|year|dd|mm|yyyy|-)/i.test(t));
    if (real.length === 0) return null;
    const share = (test) => real.filter(test).length / real.length;
    if (share(t => /^(19|20)\d{2}$/.test(t)) > 0.7) return 'year';
    if (share(t => MONTH_NAMES.some(m => t.toLowerCase().startsWith(m.slice(0, 3).toLowerCase()) && !/\d{4}/.test(t))) > 0.7) return 'month';
    const numbers = real.map(t => (/^\d{1,2}(st|nd|rd|th)?$/i.test(t) ? parseInt(t, 10) : NaN));
    if (numbers.every(n => n >= 1 && n <= 31)) return Math.max(...numbers) > 12 ? 'day' : real.length === 12 ? 'month' : null;
    return null;
  }

  /**
   * How lists write a date, or one part of it, best first.
   * @param {{ year: number, month?: number, day?: number }} date
   * @param {'day'|'month'|'year'|null} part
   * @returns {string[]} [] when the date doesn't have that part
   */
  function dateWordings(date, part) {
    const name = date.month ? MONTH_NAMES[date.month - 1] : '';
    const short = name.slice(0, 3);
    if (part === 'year') return [String(date.year)];
    if (part === 'month') return date.month ? [name, short, two(date.month), String(date.month)] : [];
    if (part === 'day') return date.day ? [String(date.day), two(date.day)] : [];
    const whole = date.month ? [`${name} ${date.year}`, `${short} ${date.year}`, `${two(date.month)}/${date.year}`, `${date.year}-${two(date.month)}`] : [];
    return [...whole, String(date.year), ...(name ? [name, short] : [])];
  }

  /** "30 days", "Immediately" as a date from today, for "Earliest start date" boxes. */
  function dateAfter(text) {
    const amount = OriginFillFuzzyMatch.readAmount(text);
    if (!amount || amount.kind !== 'time' || !Number.isFinite(amount.max)) return null;
    const day = new Date();
    day.setDate(day.getDate() + Math.round(amount.max));
    return { year: day.getFullYear(), month: day.getMonth() + 1, day: day.getDate() };
  }

  /** The last day of a month, or today in the month we're in. */
  function lastDayOf(year, month) {
    const now = new Date();
    return now.getFullYear() === year && now.getMonth() + 1 === month ? now.getDate() : new Date(year, month, 0).getDate();
  }

  /**
   * How a date goes into one box.
   * @param {HTMLInputElement} input
   * @param {{ year: number, month?: number, day?: number }} date
   * @param {{ order?: 'mdy'|'dmy', part?: string|null, ends?: boolean }} [options] - order: how this
   *   person writes dates, used when the box doesn't say; part: see datePart; ends: something ended
   *   then, so a day that isn't known is the month's last and January to June are six months
   * @returns {{ text: string, note: string }}
   */
  function dateFor(input, date, { order = 'mdy', part = null, ends = false } = {}) {
    const year = String(date.year);
    const missing = [];
    const month = () => {
      if (!date.month) missing.push('month');
      return two(date.month || 1);
    };
    const day = () => {
      if (!date.day) missing.push('day');
      return two(date.day || (ends && date.month ? lastDayOf(date.year, date.month) : 1));
    };
    const done = (text) => ({ text, note: missing.length ? `Your profile has no ${missing.join(' or ')} for this — please check` : '' });

    if (input.type === 'date') return done(`${year}-${month()}-${day()}`);
    if (input.type === 'month') return done(`${year}-${month()}`);
    if (part === 'year') return done(year);
    if (part === 'month') return done(month());
    if (part === 'day') return done(day());

    const hints = [input.placeholder, input.getAttribute('data-date-format'), input.getAttribute('data-format'), input.getAttribute('aria-placeholder'),
      input.getAttribute('aria-label'), input.title];
    const format = hints.map(h => String(h || '').match(DATE_FORMAT)).find(Boolean);
    if (format) {
      const write = (token) => {
        const kind = partOf(token);
        if (kind === 'year') return token.length === 2 ? year.slice(2) : year;
        if (kind === 'day') return day();
        const number = month();
        return token.length < 3 ? number : token.length === 3 ? MONTH_NAMES[number - 1].slice(0, 3) : MONTH_NAMES[number - 1];
      };
      return done([write(format[1]), format[2], write(format[3]), format[4], format[5] && write(format[5])].filter(Boolean).join(''));
    }
    if (/^\s*y{4}\s*$/i.test(input.placeholder || '') || (input.maxLength > 0 && input.maxLength <= 4)) return done(year);

    if (date.month && date.day) {
      const unclear = date.day <= 12 && date.day !== date.month;
      const text = order === 'dmy' ? `${two(date.day)}/${two(date.month)}/${year}` : `${two(date.month)}/${two(date.day)}/${year}`;
      return { text, note: unclear ? `Written as ${order === 'dmy' ? 'day/month/year' : 'month/day/year'} — please check` : '' };
    }
    return done(date.month ? `${two(date.month)}/${year}` : year);
  }

  // ─── Numbers ───────────────────────────────────────────────────

  /** A box for digits only: a number input, or a text box that says so. */
  function wantsNumber(input) {
    if (input.type === 'number') return true;
    if (input.tagName !== 'INPUT') return false;
    if (/^(numeric|decimal)$/i.test(input.inputMode || input.getAttribute('inputmode') || '')) return true;
    return /^\^?\(?(\[0-9(.,)?\]|\\d)(\{[\d,]+\}|[+*])?(\(?\\?\.?(\[0-9\]|\\d)?[+*?{}\d,]*\)?\??)?\$?$/.test(input.getAttribute('pattern') || '');
  }

  // What the number in a label counts
  const LABEL_UNITS = [
    [/\b(lpa|lakhs?|lacs?)\b/i, 1e5], [/\bcrores?\b/i, 1e7], [/\bthousands?\b|\(\s*k\s*\)/i, 1e3], [/\bmillions?\b/i, 1e6],
    [/\b(inr|rupees?|usd|dollars?|euros?|per\s+annum\s+in\s+(rs|inr))\b|[₹$€£]/i, 1],
    [/\bdays?\b/i, 1], [/\bweeks?\b/i, 7], [/\bmonths?\b/i, 30], [/\byears?\b|\byrs?\b/i, 365]
  ];
  const TIME = new Set([1, 7, 30, 365]);
  const MONTHS_IN = { 30: 1, 365: 12 }; // A year is 12 months, not 365/30

  /** "Notice Period (in days)", "CTC (lakhs)": the unit is there already, only the number is missing. */
  const namesUnit = (label) => /\bin\s+(days|weeks|months|years|lakhs?|lacs?|lpa)\b|\(\s*(days|weeks|months|years|lakhs?|lacs?|lpa)\s*\)/i.test(label || '');

  const CURRENCIES = Object.freeze({
    IN: ['INR', 'Indian Rupee', 'Rupee', '₹', 'Rs'], US: ['USD', 'US Dollar', 'United States Dollar', '$'], GB: ['GBP', 'British Pound', 'Pound Sterling', '£'],
    EU: ['EUR', 'Euro', '€'], CA: ['CAD', 'Canadian Dollar'], AU: ['AUD', 'Australian Dollar'], NZ: ['NZD', 'New Zealand Dollar'], SG: ['SGD', 'Singapore Dollar'],
    AE: ['AED', 'UAE Dirham', 'Dirham'], SA: ['SAR', 'Saudi Riyal', 'Riyal'], QA: ['QAR', 'Qatari Riyal'], JP: ['JPY', 'Japanese Yen', 'Yen', '¥'], CH: ['CHF', 'Swiss Franc'],
    PK: ['PKR', 'Pakistani Rupee'], BD: ['BDT', 'Bangladeshi Taka'], LK: ['LKR', 'Sri Lankan Rupee'], NP: ['NPR', 'Nepalese Rupee'], PH: ['PHP', 'Philippine Peso'],
    MY: ['MYR', 'Malaysian Ringgit'], ZA: ['ZAR', 'South African Rand'], NG: ['NGN', 'Nigerian Naira'], KE: ['KES', 'Kenyan Shilling'], IE: ['EUR', 'Euro', '€'], DE: ['EUR', 'Euro', '€'],
    FR: ['EUR', 'Euro', '€'], NL: ['EUR', 'Euro', '€'], ES: ['EUR', 'Euro', '€'], IT: ['EUR', 'Euro', '€']
  });
  const PAID_BY = [
    [/\b(?:hour(?:ly)?|hr)\b/i, ['Hourly', 'Per Hour', 'Hour']],
    [/\b(?:month(?:ly)?|p\.?\s?m\.?)(?![a-z])/i, ['Monthly', 'Per Month', 'Month']],
    [/\b(?:week(?:ly)?)\b/i, ['Weekly', 'Per Week', 'Week']],
    [/./, ['Annual', 'Annually', 'Yearly', 'Per Annum', 'Per Year', 'Annum', 'Year']]
  ];

  /**
   * What the lists beside a salary should say: its currency, or what it is paid by.
   * @param {'currency'|'period'} part
   * @param {string} answer - "12 LPA", "$90,000", "25000 per month"
   * @param {string} [country] - Where the person lives
   * @returns {string[]} Best wording first; empty when it can't be told
   */
  function moneyWords(part, answer, country) {
    if (part === 'period') return PAID_BY.find(([pattern]) => pattern.test(answer))[1];
    const named = Object.values(CURRENCIES).find(([code]) => new RegExp(`\\b${code}\\b`, 'i').test(answer));
    if (named) return named;
    if (/₹|\brs\b|\blpa\b|\blakhs?\b|\bcrores?\b/i.test(answer)) return CURRENCIES.IN;
    if (/€/.test(answer)) return CURRENCIES.EU;
    if (/£/.test(answer)) return CURRENCIES.GB;
    const home = OriginFillQuestions.countryOf(country);
    return (home && CURRENCIES[home.code]) || (/\$/.test(answer) ? CURRENCIES.US : []);
  }

  /**
   * An amount as a plain number, in the unit the label names: "12 LPA" is 12 for "CTC (in
   * lakhs)" and 1200000 for "Annual salary in INR"; "30 days" is 1 for "Notice (in months)".
   * @param {string} value
   * @param {string} label
   * @param {{ inFull?: boolean }} [options] - The box is for a bare sum of money: "4.2 LPA" is 420000
   * @returns {{ text: string, note: string }|null} null when the value isn't an amount
   */
  function numberFor(value, label, { inFull = false } = {}) {
    const outOf = String(value).match(/^\s*(\d+(?:\.\d+)?)\s*(?:\/|out\s+of)\s*\d+(?:\.\d+)?\s*$/i); // "8.6/10"
    if (outOf) return { text: outOf[1], note: '' };
    const amount = OriginFillFuzzyMatch.readAmount(value);
    if (!amount) return null;
    const total = amount.max === Infinity || amount.min > 0 ? amount.min : amount.max;
    const own = total / amount.factor;
    const plain = (n) => String(Math.round(n * 100) / 100);
    if (amount.kind === 'number' || amount.kind === 'percent') return { text: plain(own), note: '' };

    const isTime = amount.kind === 'time';
    const asked = LABEL_UNITS.find(([pattern, factor], i) => pattern.test(label || '') && (isTime ? i >= 5 && TIME.has(factor) : i < 5));
    if (asked && MONTHS_IN[amount.factor] && MONTHS_IN[asked[1]]) return { text: plain(own * MONTHS_IN[amount.factor] / MONTHS_IN[asked[1]]), note: '' };
    if (asked) return { text: plain(total / asked[1]), note: '' };
    if (inFull && amount.kind === 'money') return { text: plain(total), note: '' };
    return { text: plain(own), note: `Entered ${plain(own)} for "${value}" — please check the unit` };
  }

  /**
   * Experience for two boxes, whole years and the months over: "3.5 years" is 3 and 6.
   * @param {string} text - "3", "3.5 years", "3 years 4 months", "40 months"
   * @returns {{ year: number, month: number }|null} null when it isn't an amount of time
   */
  function yearsAndMonths(text) {
    const amount = OriginFillFuzzyMatch.readAmount(text);
    if (!amount) return null;
    const perUnit = amount.kind === 'number' ? 12 : amount.kind === 'time' && MONTHS_IN[amount.factor];
    if (!perUnit) return null;
    const [, over = 0] = String(text).match(/\d\s*(?:y|yrs?|years?)\b\D*(\d{1,2})\s*(?:m|mos?|mths?|months?)\b/i) || [];
    const all = Math.round(amount.min / amount.factor * perUnit) + Number(over);
    return { year: Math.floor(all / 12), month: all % 12 };
  }

  /**
   * "8.6" for a box that asks for a percentage, or "82%" for a number box that asks for a GPA.
   * @param {boolean} [hasOther] - Whether the other kind of grade has a box of its own beside this one
   * @returns {string} What to tell the person; '' when the grade fits
   */
  function wrongScale(grade, label, element, hasOther = false) {
    const wantsPercent = /\bpercent(age)?s?\b|%|\bmarks\b/i.test(label);
    const wantsPoints = /\bc?gpa\b|\bgrade\s+point\b/i.test(label);
    if (wantsPercent === wantsPoints) return ''; // either will do, or it doesn't say
    const isPercent = /%|\bper\s?cent|(?:\/|\bout\s+of)\s*100\b/i.test(grade) || (/^\s*\d{2,3}(\.\d+)?\s*$/.test(grade) && parseFloat(grade) > 10);
    if (wantsPercent && !isPercent) return `This asks for a percentage; your profile has "${grade}"`;
    return wantsPoints && isPercent && (hasOther || (element && wantsNumber(element))) ? `This asks for a GPA; your profile has "${grade}"` : '';
  }

  // ─── Phone numbers ─────────────────────────────────────────────

  const digitsOf = (text) => String(text || '').replace(/\D/g, '');

  /**
   * A phone number without its country code: "+91 98765 43210" → "98765 43210".
   * @param {string} phone
   * @param {string} dialCode - "+91"
   */
  function nationalNumber(phone, dialCode) {
    const text = String(phone || '').trim();
    const code = digitsOf(dialCode);
    if (!/^(\+|00)/.test(text)) return text;
    const marked = text.match(/^(?:\+|00)\s*(\d{1,4})[\s.\-()]+(?=\d|\()/);
    if (code && digitsOf(text).replace(/^00/, '').startsWith(code)) {
      let left = code.length;
      let i = /^00/.test(text) ? 2 : 0;
      for (; i < text.length && left > 0; i++) if (/\d/.test(text[i])) left--;
      return text.slice(i).replace(/^[\s.\-)]+/, '');
    }
    return marked ? text.slice(marked[0].length).trim() : text;
  }

  /**
   * The ways to write a phone number for a box, best first.
   * @param {HTMLInputElement} input
   * @param {string} phone
   * @param {{ dialCode?: string, hasCodeList?: boolean, label?: string }} context - hasCodeList:
   *   the country code is picked in a list next to the box
   * @returns {string[]}
   */
  function phoneForms(input, phone, { dialCode = '', hasCodeList = false, label = '' } = {}) {
    const whole = String(phone || '').trim();
    const national = nationalNumber(whole, dialCode);
    const bare = digitsOf(national);
    const hint = `${label} ${input.placeholder || ''}`;
    const digitsOnly = wantsNumber(input) || /\b(10|ten)[\s-]*digits?\b|\bdigits\s+only\b|\bonly\s+(digits|numbers)\b/i.test(hint) || /^\s*\d{8,12}\s*$/.test(input.placeholder || '');
    const withoutCode = hasCodeList || digitsOnly || /\bwithout\s+(the\s+)?(country|dial\w*|area)?\s*code\b/i.test(hint) || (input.maxLength > 0 && input.maxLength < whole.length);
    // With its code elsewhere, plain digits are what every form takes: "98765 43210" is too long for some
    const forms = digitsOnly || withoutCode ? [bare, national] : [whole, whole.startsWith('+') ? `+${digitsOf(whole)}` : '', national, bare];
    return [...new Set(forms)].filter(form => form && !(input.maxLength > 0 && form.length > input.maxLength));
  }

  // ─── Long texts ────────────────────────────────────────────────

  /**
   * A text cut to what a box takes, at the end of a sentence or word.
   * @returns {{ text: string, note: string }}
   */
  function fitLength(text, limit) {
    if (!(limit > 0) || text.length <= limit) return { text, note: '' };
    const cut = text.slice(0, limit);
    const sentence = cut.match(/^[\s\S]*[.!?](?=\s|$)/);
    const shorter = sentence && sentence[0].length > limit * 0.6 ? sentence[0] : cut.replace(/\s+\S*$/, '');
    return { text: shorter.trim() || cut, note: `Shortened to the ${limit} characters this box takes — please check` };
  }

  /** What a page says is wrong with a filled box ('' when it is accepted). */
  function complaint(input) {
    const v = input.validity;
    return v && !v.valid && !v.valueMissing ? (input.validationMessage || 'The form does not accept this format') : '';
  }

  return Object.freeze({
    hasDateFormat,
    monthOf,
    datePart,
    datePartOfOptions,
    dateWordings,
    dateAfter,
    lastDayOf,
    dateFor,
    wantsNumber,
    namesUnit,
    numberFor,
    moneyWords,
    yearsAndMonths,
    wrongScale,
    nationalNumber,
    phoneForms,
    fitLength,
    complaint
  });
})();
