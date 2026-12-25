/**
 * OriginFill — Frequently Asked Application Questions
 * Screening questions most applications ask in nearly the same words ("Do you have a
 * disability?", "Notice period", "Will you require sponsorship?"). Users answer each once in
 * Settings → Common Questions; the filler recognises the question on any form and picks the
 * option that says the same thing ("No" → "No, I do not have a disability and have not had one
 * in the past").
 *
 * Loaded in content scripts and on the settings page.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillFAQ = (() => {
  'use strict';

  // ─── Common answer wordings ────────────────────────────────────

  const YES = ['Yes', 'Y', 'True'];
  const NO = ['No', 'N', 'False'];
  const PREFER_NOT = [
    'Prefer not to say', 'I do not want to answer', "I don't want to answer", 'I do not wish to answer',
    "I don't wish to answer", 'Decline to answer', 'Decline to self-identify', 'I do not wish to self-identify',
    "I don't wish to self-identify", 'I choose not to disclose', 'Prefer not to disclose', 'Not disclosed',
    'I prefer not to answer', 'Choose not to disclose'
  ];

  const yesNo = () => ({ Yes: YES, No: NO });

  const LANGUAGES = new RegExp('\\b(?:english|hindi|telugu|tamil|kannada|malayalam|marathi|bengali|gujarati|punjabi|urdu|odia|assamese|konkani|nepali|sinhala|german|french|spanish|italian|dutch|portuguese|polish|czech|slovak|' +
    'hungarian|romanian|bulgarian|serbian|croatian|greek|turkish|russian|ukrainian|lithuanian|latvian|estonian|swedish|danish|norwegian|finnish|hebrew|arabic|persian|farsi|swahili|afrikaans|mandarin|cantonese|chinese|japanese|korean|' +
    'thai|vietnamese|indonesian|malay|tagalog|filipino)\\b', 'gi');

  const INDIAN = /\b(?:hindi|telugu|tamil|kannada|malayalam|marathi|bengali|bangla|gujarati|punjabi|urdu|odia|oriya|assamese|konkani|sanskrit|sindhi|nepali|kashmiri|maithili|dogri|bodo|manipuri|santali|tulu|bhojpuri|rajasthani|marwari|haryanvi|khasi|mizo)\b/i;

  // ─── Groups (settings page sections) ───────────────────────────

  const GROUPS = Object.freeze([
    { id: 'eligibility', title: 'Work eligibility' },
    { id: 'preferences', title: 'Work preferences' },
    { id: 'experience', title: 'Experience & pay' },
    { id: 'academics', title: 'Academics (India)' },
    { id: 'background', title: 'Background' },
    { id: 'health', title: 'Health & self-identification' },
    { id: 'consent', title: 'Agreements' }
  ]);

  // Questions about other people: "experience supporting people with disabilities"
  const OTHERS_CONCERN = /\b(experience|experienced|supporting|caring|assisting|work(ed|ing)?\s+with|people|clients?|patients?|customers?|communit(y|ies)|knowledge|understanding|familiar)\b/;

  // Your answers are about you: "Is your spouse willing to relocate?", "… for any family members"
  const RELATIVE = '(?:spouse|partner|husband|wife|father|mother|parents?|guardian|son|daughter|child(?:ren)?|siblings?|brother|sister|family|relatives?|dependents?|dependants?)';
  const RELATIVES = new RegExp(`\\b(?:your|any|an?|the|immediate|domestic)\\s+(?:\\w+\\s+)?${RELATIVE}\\b|\\bfamily\\s+members?\\b|^(?:${RELATIVE}|emergency\\s+contact)\\b`);

  // Never ticked with the privacy notice: messages, newsletters, mailing lists
  const MARKETING = /\b(marketing|newsletters?|promotion\w*|advert\w*|sms|text\s+messages?|texts|whatsapp|phone\s+calls?|subscribe|subscription|mailing\s+list|job\s+alerts?|events?|offers\s+from)\b/;

  // What may follow the topic of an open question: "your disability status", not "disability services"
  const SAME_THING = /^(?:status(?:es)?|identity|identities|category|categories|groups?|background|ranges?|bands?|expectations?|requirements?|preferences?|amount|figure|details|number|duration|length|days|weeks|months|years|and|or|if|any|now|currently|please|specify|select|one|be|appl(?:y|ies))$/;
  const MONEY = /^(?:salary|ctc|compensation|pay|package|remuneration|gross|annual|annually|yearly|base|total|per|annum|year|inr|usd|eur|gbp|lpa|lakhs?)$/;
  const HERITAGE = /^(?:gender|sex|race|racial|ethnic|ethnicity|ethnicities|hispanic|latin[oax])$/;
  // "What notice period do your employees have?"
  const SOMEONE_ELSES = /^\s*(?:do|does|did|are|is|was|were|have|has|for|of|in|at|across|within)\s+(?:your|the|our|an?)\s+(?:[\w-]+\s+){0,2}(?:teams?|members?|employees?|reports?|staff|managers?|supervisors?|colleagues?|co-?workers?|clients?|customers?|users?|students?|patients?|candidates?)\b/;

  // Settings asks for a year's pay
  const OTHER_PAY_PERIOD = /\b(hourly|monthly|weekly|daily|(per|an?|each)\s+(hour|month|week|day)|day\s+rate)\b/;

  // ─── Catalog ───────────────────────────────────────────────────

  /**
   * Each entry:
   *   patterns  any of these must match the question (lower-cased)
   *   all       every one of these must match (optional)
   *   exclude   none of these may match (optional)
   *   relatives true for the questions that are about family
   *   along     words that may stand after it, on top of SAME_THING ("your race or ethnicity")
   *   nowhere   the same, looked for in the whole label ("… expectations? (Hourly rate)")
   *   choices   { answer: [ways forms word it] } for pick-one questions
   *   type      'text' for free-text answers (typed, or matched against dropdown options)
   *   derive    computes an answer from the profile when the user left it blank
   *             (profile, answers, question, country)
   *   certain   the derived answer is just what the profile says, nothing to check
   *   among     which items of the answer a question is about: (question, item)
   *   whenPolar headings that are this question when there is only Yes and No to choose from
   *   isName    the answer is a name; a box may take one part of it
   *   list      the answer is a list; "First / Second Preference" take one item
   *   multiline a long answer (Settings shows a text area)
   *   askable   false: if it can't be worked out, it isn't asked (too many wordings)
   *   about     'you' for facts about the person ("What is your gender?"), so "what" is fine
   *   essay     true when "why…" / "describe…" wordings really are this question
   *   polar     true when a text answer also answers yes/no wordings ("Any backlogs?")
   *   byCountry the answer depends on the country the question names; `inPlace(name)` words it
   *   place     the answer can depend on a place the question names (flagged for a look)
   *   separate  a comma-separated answer is several ("English, Hindi")
   *   date      the answer is a date, written the way the box asks for
   *   amount    the same for an amount ("up to 75% of the time", "$100k")
   *   ignore    words set aside before looking for a "no" that turns the question around
   *   anyPolarity  a "not" in the text changes nothing (legal statements)
   * Order matters: the first matching entry wins, so specific questions come first.
   *
   * A wrong answer is worse than none, so matching is strict (see `fits`): questions put the
   * other way round ("Have you ever failed a background check?", "Are you under 18?"), open
   * ones ("What type of work permit…?") and ones that only share a word are left alone.
   */
  const CATALOG = Object.freeze([
    // ─── Work eligibility ─────────────
    {
      id: 'authorizedWithoutSponsorship',
      group: 'eligibility',
      hidden: true, // Answered from the two questions below
      question: 'Authorized to work without sponsorship?',
      all: [/\bwithout\b.*\b(sponsor\w*|visa)\b/, /\b(authori[sz]ed|eligible|legally|permitted|right|able|work)\b/],
      ignore: /\bwithout\b/g,
      byCountry: true,
      inPlace: (place) => `Are you authorized to work in ${place} without sponsorship?`,
      choices: yesNo(),
      derive: (profile, answers, question, code) => {
        const of = (id) => answers[id + code];
        if (of('authorizedToWork') === 'No' || of('requireSponsorship') === 'Yes') return 'No';
        if (of('authorizedToWork') === 'Yes' && of('requireSponsorship') === 'No') return 'Yes';
        return '';
      }
    },
    {
      id: 'requireSponsorship',
      group: 'eligibility',
      question: 'Will you need visa sponsorship to work in your own country?',
      inPlace: (place) => `Will you now or in the future need visa sponsorship to work in ${place}?`,
      patterns: [
        /\b(require|requires|required|requiring|need|needs|needed|needing|seek|seeking)\b.*\b(sponsor\w*|visa|work\s+permit|h-?1-?b)\b/,
        /\b(sponsor\w*|visa)\b.*\b(require[ds]?|needed|necessary)\b/,
        // "Will you require our support with your work authorization?"
        /\b(require|requires|need|needs)\b.*\b(support|assistance|help)\b.*\bwork\s+authori[sz]ation\b/,
        /\b(require|requires|need|needs)\b.*\b(immigration\s+(case|petition|support)|petition\b.*\b(immigration|visa))\b/,
        /^(visa\s+|immigration\s+|employment\s+)?sponsorship$/
      ],
      exclude: [/\bwithout\b.*\bsponsor/, /\b(travel|tourist|business)\s+visa\b/, /\b(type|kind|category|relocation|events?|candidates?|applicants?)\b/],
      byCountry: true,
      choices: yesNo(),
      derive: (profile, answers, question, code) => (answers[`authorizedWithoutSponsorship${code}`] === 'Yes' ? 'No' : '')
    },
    {
      id: 'authorizedToWork',
      group: 'eligibility',
      question: 'Are you legally authorized to work in your own country?',
      inPlace: (place) => `Are you legally authorized to work in ${place}?`,
      patterns: [
        /\b(authori[sz]ed|eligible|entitled|permitted|allowed)\s+to\s+(legally\s+|lawfully\s+)?(work|be\s+employed)\b/,
        /\bauthori[sz]ation\s+to\s+work\b/,
        /\b(have|has|hold|possess)\b.*\b(right\s+to\s+work|work\s+(authori[sz]ation|permit|eligibility))\b/,
        /\bright\s+to\s+work\b/,
        /\blegally\s+(able|allowed|authori[sz]ed|eligible|entitled|permitted)\b/,
        /^(work\s+(authori[sz]ation|eligibility))$/
      ],
      exclude: [
        /\b(overtime|weekends?|nights?|shifts?|holidays?|hours|remotely|on-?\s?site|from\s+home|with\s+(children|minors))\b/,
        /\b(status|type|kind|category|number|copy|proof|document\w*|expir\w*|renew\w*|require\w*|need\w*|candidates?|applicants?)\b/
      ],
      byCountry: true,
      choices: yesNo(),
      derive: (profile, answers, question, code) => (answers[`authorizedWithoutSponsorship${code}`] === 'Yes' ? 'Yes' : '')
    },
    {
      id: 'livesInCountry',
      group: 'eligibility',
      hidden: true,
      askable: false, // Worked out from the country in Personal Info
      question: 'Do you live in this country?',
      patterns: [/^are\s+you\s+(currently\s+|presently\s+)?(physically\s+)?(located|based|living|residing)\s+in\b/, /^do\s+you\s+(currently\s+|presently\s+)?(live|reside)\s+in\b/],
      exclude: [/\b(or|and|willing|open|able|if|near|commut\w*|relocat\w*)\b/],
      choices: yesNo(),
      derive: (profile, answers, question) => {
        const home = OriginFillQuestions.countryOf(((profile && profile.personal) || {}).country);
        const [country, ...more] = OriginFillQuestions.countriesIn(question);
        if (!home || !country || more.length || country.code === 'EU' || OriginFillQuestions.placesIn(question).length) return '';
        return country.code === home.code ? 'Yes' : 'No';
      }
    },
    {
      id: 'over18',
      group: 'eligibility',
      question: 'Are you at least 18 years old?',
      patterns: [
        /\b(at\s+least|over|above|older\s+than)\s+(the\s+age\s+of\s+)?(18|eighteen)\b/,
        /\b(18|eighteen)\s+years?\s+(of\s+age|old|or\s+older|and\s+(above|older))\b/,
        /\b(18|eighteen)\s+(or|and)\s+(older|over|above)\b/,
        /\bage\s+of\s+(18|majority)\b/,
        /\b(of|meet)\b.*\b(legal\s+(working\s+)?|minimum\s+(working\s+)?)age\b/
      ],
      exclude: [/\b(under|below|younger|less\s+than|minors?|if\s+you)\b/, /\b(children|dependents?|kids)\b/],
      choices: yesNo()
    },
    {
      id: 'citizenship',
      group: 'eligibility',
      question: 'Citizenship / nationality',
      type: 'text',
      placeholder: 'Indian',
      patterns: [/\bcitizenship\b/, /\bnationality\b/, /\bcitizen\s+of\b/],
      exclude: [/\b(dual|second|other|another|status|proof|certificate|previous|birth)\b/]
    },
    {
      id: 'passport',
      group: 'eligibility',
      question: 'Do you have a valid passport?',
      patterns: [/\b(have|hold|possess|valid|own)\b.*\bpassport\b/],
      exclude: [/\bpassport\s+(number|no|id|size|photo\w*)\b/],
      choices: yesNo()
    },
    {
      id: 'driversLicense',
      group: 'eligibility',
      question: 'Do you have a valid driver\'s licence?',
      patterns: [/\b(have|hold|possess|valid|own)\b.*\b(driv(er'?s?|ing)\s+licen[cs]e|driving\s+permit)\b/],
      exclude: [/\b(number|class|state|commercial|cdl)\b/],
      choices: yesNo()
    },
    {
      id: 'securityClearance',
      group: 'eligibility',
      question: 'Do you hold an active security clearance?',
      patterns: [/\b(have|hold|possess|active|current)\b.*\b(security\s+)?clearance\b/],
      exclude: [/\b(eligible|able|willing|obtain|get|apply|level|type|customs)\b/],
      choices: yesNo()
    },

    // ─── Work preferences ─────────────
    {
      id: 'willingToRelocate',
      group: 'preferences',
      question: 'Are you willing to relocate?',
      patterns: [/\b(willing|open|able|ready|prepared|happy|interested|consider\w*|would|will|can)\b.*\brelocat(e|ion|ing)\b/, /^(willing\s+to\s+)?relocat(e|ion)$/],
      exclude: [/\b(assistance|support|package|expenses?|reimburse\w*|allowance|costs?)\b/],
      place: true,
      choices: yesNo()
    },
    {
      id: 'willingToTravel',
      group: 'preferences',
      question: 'Are you willing to travel for work?',
      patterns: [/\b(willing|able|open|comfortable|available|ready|can|okay|ok)\b.*\btravel\b/, /^(willing\s+to\s+)?travel$/],
      exclude: [/\b(expenses?|reimburse\w*|visa|allowance|driv\w*|operat\w*|vans?|trucks?|vehicles?|cars?)\b/],
      place: true,
      amount: /\b([5-9]\d|100)\s*(%|percent)/,
      choices: yesNo()
    },
    {
      id: 'shifts',
      group: 'preferences',
      question: 'Are you open to shifts (night / rotational)?',
      patterns: [/\b(work|working|comfortable|willing|open|able|ok|okay|available|flexible|ready)\b.*\bshifts?\b/, /^(night|rotational|rotating)\s+shifts?$/],
      exclude: [/\b(which|preferred|prefer|allowance)\b/],
      choices: yesNo()
    },
    {
      id: 'onsite',
      group: 'preferences',
      question: 'Are you comfortable working from the office / hybrid?',
      all: [/\b(work(ing)?\s+from\s+((the|our|an|one\s+of\s+(the|our))\s+)?([a-z]+\s+)?offices?|(come|commut(e|ing))\s+(in)?to\s+((the|our|an)\s+)?([a-z]+\s+)?offices?|in\s+(the|our)\s+([a-z]+\s+)?office|on-?\s?site|in-?\s?office|hybrid|in\s+person)\b/, /\b(willing|comfortable|able|open|available|ok|okay|agree|ready|can)\b/],
      exclude: [/\b(interview|assessment)\b/, /\bhome[\s-]+office\b/],
      place: true,
      choices: yesNo()
    },
    {
      id: 'workMode',
      group: 'preferences',
      question: 'Preferred way of working',
      patterns: [
        /\b(remote|hybrid|on-?\s?site|in-?\s?office)\b.*\b(prefer\w*|arrangement|set-?up|model|mode|option)\b/,
        /\b(prefer\w*)\b.*\b(remote|hybrid|on-?\s?site|in-?\s?office)\b/,
        /\b(prefer\w*|desired|ideal)\b.*\bwork(ing)?\s+(arrangement|model|setup|set-up|mode|location\s+type|type)\b/,
        /^work(ing)?\s+(arrangement|model|mode|location\s+type)$/
      ],
      about: 'you',
      choices: {
        Hybrid: ['Hybrid', 'Hybrid (remote and office)', 'Flexible'],
        Remote: ['Remote', 'Fully remote', 'Work from home', 'WFH', 'Remote only'],
        'On-site': ['On-site', 'Onsite', 'On site', 'In office', 'In-office', 'Office', 'Work from office', 'WFO']
      }
    },
    {
      id: 'workHours',
      group: 'preferences',
      question: 'Can you work US / UK / European business hours?',
      // "us" is also a pronoun ("give us time"), so the hours must follow it directly
      all: [
        /\b(u\.?s\.?|uk|est|edt|pst|pdt|cst|cet|gmt|european|american|eastern|pacific)\s+(standard\s+|business\s+|working\s+|office\s+|core\s+)?(hours|time\s*zones?|time)\b|\boverlap\w*\b.*\b(hours|time\s*zones?)\b/,
        /\b(work|working|overlap\w*|available|comfortable)\b/
      ],
      choices: yesNo()
    },
    {
      id: 'timeZone',
      group: 'preferences',
      question: 'Your time zone',
      type: 'text',
      placeholder: 'IST (UTC+5:30)',
      patterns: [/\b(your|current|which|what)\s+time\s*zone\b/, /^time\s*zone$/],
      exclude: [/\b(work|overlap|available|willing|comfortable)\b/]
    },
    {
      id: 'preferredLocation',
      group: 'preferences',
      question: 'Preferred work locations, in order',
      type: 'text',
      // "Office Location First Preference" gets the first, "Second Preference" the second,
      // "Additional Preferences" the rest
      list: true,
      separate: true,
      placeholder: 'Hyderabad, Bengaluru, Pune',
      patterns: [
        /\bpreferred\s+(work\s+|job\s+|office\s+)?(locations?|city|cities)\b/,
        /\blocation\s+preferences?\b/,
        /\b(location|city|cities|office|posting)\b.*\b(prefer(red|ences?)?|choice)\b/,
        /\b(prefer(red|ences?)?|choice)\b.*\b(location|city|cities|office|posting)\b/,
        /\b(which|what)\s+(of\s+(our|these|the)\s+)?(locations?|offices?|cities)\b.*\b(would\s+you|do\s+you\s+(want|wish)|interest\w*|open\s+to|apply\w*|can\s+you|willing)\b/
      ],
      exclude: [/\b(interview|exam|test|walk-?\s?in|assessment|current|home|birth)\b/],
      // Unanswered: your own city is the likeliest first choice
      derive: (profile) => (profile && profile.personal && profile.personal.city) || ''
    },
    {
      id: 'servingNotice',
      group: 'preferences',
      question: 'Are you currently serving your notice period?',
      patterns: [/\b(currently\s+)?serving\s+(your\s+|the\s+)?notice\b/, /\bon\s+notice\s+period\b/],
      choices: yesNo()
    },
    {
      id: 'noticePeriod',
      group: 'preferences',
      question: 'Notice period / earliest joining',
      type: 'text',
      placeholder: '30 days',
      patterns: [
        /\bnotice\s+period\b/,
        /\bhow\s+soon\b.*\b(join|start)\b/,
        /\bearliest\b.*\byou\s+(can|could|would\s+be\s+able\s+to|are\s+able\s+to)\s+(join|start|begin)\b/,
        /\b(earliest|available)\s+(joining|start(ing)?)\s+date\b/,
        /\bwhen\s+(can|could|would|will)\s+you\s+(be\s+(able|available|ready)\s+to\s+)?(start|join|begin)\b/,
        /\bavailab(ility|le)\s+to\s+(start|join)\b/,
        /\b(days|time)\s+(required|needed|taken)\s+to\s+join\b/,
        /\bhow\s+(many\s+days|long)\b.*\b(join|start)\b/,
        /^joining\s+(time|period)\b/,
        /\bdate\s+available\b/,
        /\b(earliest|possible|available|desired|preferred)\s+(start(ing)?|joining)(\s+date)?\b/
      ],
      exclude: [/\b(buy\s*-?\s*out|negotiable|reduce|early\s+release|policy|policies|longest|shortest|average|typical|served)\b/]
    },

    // ─── Experience & pay ─────────────
    {
      id: 'totalExperience',
      group: 'experience',
      question: 'Total years of experience',
      type: 'text',
      placeholder: 'Calculated from your work history',
      // Only the total: "years of Python experience" or "experience leading teams" ask about
      // something else, so nothing but these words may sit around "experience"
      patterns: [
        /^(what\s+(is|are)\s+(your|the)\s+|how\s+many\s+|your\s+|number\s+of\s+)?((total|overall|relevant|full-?time)\s+)?(number\s+of\s+)?(years?|yrs)\s+(of\s+)?((total|overall|professional|relevant|work|working|industry|full-?time|it|paid)\s+)*experience(\s+(do\s+you\s+have|you\s+have|have\s+you|in\s+total|overall|in\s+years|\(?in\s+years\)?))*$/,
        /^(what\s+is\s+your\s+|your\s+)?(total|overall|relevant)\s+((work|working|professional|it|industry)\s+)*experience(\s+(in\s+)?(years?|yrs))?$/,
        /^((total|overall|relevant|work|working|professional)\s+)*exp(erience)?\W+(in\s+)?(years?|yrs|months?)\W*$/
      ],
      derive: (profile, answers, question) => {
        const inMonths = /\bmonths?\b/i.test(question) && !/\b(years?|yrs)\b/i.test(question);
        const total = inMonths ? OriginFillFieldMapper.totalExperienceMonths(profile) : OriginFillFieldMapper.totalExperienceYears(profile);
        return total > 0 ? String(total) : '';
      }
    },
    {
      id: 'currentSalary',
      group: 'experience',
      question: 'Current salary / CTC',
      type: 'text',
      placeholder: '12 LPA',
      patterns: [/\b(current|present|existing|last(\s+drawn)?)\s+((annual|total|gross|yearly)\s+)*(ctc|salary|compensation|package|pay|remuneration)\b/],
      exclude: [/\b(fixed|variable|in[\s-]?hand|take[\s-]?home|bonus|structure|breakup|expect\w*)\b/],
      along: MONEY,
      nowhere: [OTHER_PAY_PERIOD]
    },
    {
      id: 'inHandSalary',
      group: 'experience',
      question: 'Current in-hand salary per month',
      type: 'text',
      placeholder: '35,000',
      patterns: [
        /\b(in[\s-]?hand|take[\s-]?home|net)\s+((current|present|monthly)\s+)*(salary|pay|income|amount)\b/,
        /\bmonthly\s+(in[\s-]?hand|take[\s-]?home|net)\b/,
        /\b(salary|pay)\s+(per\s+month\s+)?\(?(in[\s-]?hand|take[\s-]?home)\b/
      ],
      exclude: [/\b(expect\w*|desired|annual(ly)?|yearly|per\s+annum|lpa)\b/]
    },
    {
      id: 'expectedSalary',
      group: 'experience',
      question: 'Expected salary / CTC',
      type: 'text',
      placeholder: '18 LPA',
      patterns: [
        /\b(expected|desired|target)\s+((annual|total|gross|yearly)\s+)*(ctc|salary|compensation|pay|package|remuneration)\b/,
        /\b(salary|compensation|pay|ctc)\s+(expectations?|requirements?)\b/
      ],
      exclude: [/\b(fixed|variable|in-?hand|take-?home|bonus|current)\b/],
      along: MONEY,
      nowhere: [OTHER_PAY_PERIOD]
    },
    {
      id: 'salaryRangeOk',
      group: 'experience',
      question: 'Are you comfortable with the role\'s stated salary range?',
      patterns: [/\b(salary|compensation|pay)\s+(range|band|bracket)\b.*\b(comfortable|okay|ok|acceptable|align\w*|within|fine|agree)\b/,
        /\b(comfortable|okay|ok|aligned?)\b.*\b(salary|compensation|pay)\s+(range|band)\b/],
      amount: /\d/,
      choices: yesNo()
    },
    {
      id: 'reasonForChange',
      group: 'experience',
      question: 'Reason for looking for a change',
      type: 'text',
      placeholder: 'Looking for larger-scale problems',
      essay: true,
      patterns: [/\breason\s+for\s+(a\s+|your\s+|the\s+)?(job\s+)?(change|leaving|switch\w*|looking)\b/, /\bwhy\s+(are\s+you\s+|do\s+you\s+want\s+to\s+)?(leav\w*|chang\w*|switch\w*)\s+(your\s+)?(current\s+)?(job|role|company|employer)\b/]
    },
    {
      id: 'speaksLanguage',
      group: 'experience',
      hidden: true,
      askable: false,
      question: 'Do you speak …?',
      patterns: [/^(do|can)\s+you\s+(fluently\s+)?(speak|understand|communicate|converse)\b/, /^are\s+you\s+(an?\s+)?(fluent|proficient|conversant|bilingual|native)\b/, /^do\s+you\s+have\b.*\b(command|proficiency|knowledge|fluency)\s+(of|in)\b/],
      exclude: [/\b(or|not|programming|any\s+other|if)\b/],
      choices: yesNo(),
      // Only ever "Yes": not everybody lists every language
      derive: (profile, answers, question) => {
        const asked = String(question || '').match(LANGUAGES) || [];
        const language = new Set(asked.map(l => l.toLowerCase())).size === 1 && asked[0];
        if (!language) return '';
        const known = [...((profile && profile.languages) || []), ...String(answers.languages || '').split(/[,;]/), answers.englishLevel ? `English (${answers.englishLevel})` : '']
          .filter(l => new RegExp(`\\b${language}\\b`, 'i').test(l)).join(' ');
        const basic = /\b(basic|beginner|elementary|limited|learning|intermediate|conversational|school|a1|a2|b1|poor|little)\b/i;
        if (!known || /\bnative\b/i.test(question)) return /\b(native|mother|bilingual)\b/i.test(known) ? 'Yes' : '';
        return basic.test(known) ? '' : 'Yes';
      }
    },
    {
      id: 'englishLevel',
      group: 'experience',
      question: 'English proficiency',
      type: 'text',
      placeholder: 'Fluent',
      patterns: [/\benglish\b.*\b(proficien\w*|fluen\w*|level|skills?|competence)\b/, /\b(proficien\w*|fluen\w*|level)\b.*\benglish\b/]
    },
    {
      id: 'languages',
      group: 'experience',
      question: 'Languages you speak',
      type: 'text',
      separate: true,
      placeholder: 'English, Hindi, Telugu',
      // Not a bare "Language": that is usually the site's own language menu
      patterns: [/\blanguages?\s+((do|can)\s+you\s+((understand|read|write)(\s*(,|and|&|\/|or)\s*|\s+))*)?(speak|known|spoken|you\s+(can\s+)?((understand|read|write)(\s*(,|and|&|\/|or)\s*|\s+))*(know|speak))\b/, /\blanguages?\s+are\s+you\s+fluent\s+in\b/, /\b(spoken|known)\s+languages?\b/, /^((foreign|spoken|other)\s+)?languages?\s+skills?$/, /^languages$/],
      exclude: [/\b(programming|coding|scripting|computer|level|how\s+(well|many))\b/],
      // Settings → Skills & Extras → Languages Spoken
      derive: (profile) => ((profile && profile.languages) || []).join(', '),
      // "Which Indian languages do you speak?" doesn't ask about English
      among: (question, item) => (/\b(indian|regional|vernacular)\b/i.test(question) ? INDIAN.test(item) : !/\bforeign\b/i.test(question) || !INDIAN.test(item)),
      certain: true
    },
    {
      id: 'summary',
      group: 'experience',
      question: 'Professional summary (a few lines about you)',
      type: 'text',
      multiline: true,
      placeholder: 'Software engineer with 3 years of …',
      essay: true,
      patterns: [/^(professional\s+|profile\s+|career\s+)?summary$/, /\b(professional|profile|career|experience)\s+summary\b/, /^summary\s+of\s+(your\s+)?((work|professional)\s+)?(experience|qualifications|profile|career)$/, /^about\s+(you|me|yourself)$/]
    },
    {
      id: 'coverLetter',
      group: 'experience',
      question: 'Cover letter (used when a form has a box for one)',
      type: 'text',
      multiline: true,
      placeholder: 'Dear Hiring Manager, …',
      essay: true,
      patterns: [/\bcover\s*letter\b/, /\bmotivation(al)?\s+letter\b/, /\bletter\s+of\s+(motivation|interest)\b/],
      exclude: [/\b(upload|attach)\b/]
    },
    {
      id: 'skillExperience',
      group: 'experience',
      hidden: true,
      askable: false,
      question: 'Do you have experience with …?',
      patterns: [/\b(do|have)\s+you\s+(have\s+)?(any\s+)?(\w+\s+)?experience\s+(with|in|using|on|of)\b/, /\bare\s+you\s+(familiar|experienced|proficient|comfortable)\s+(with|in|using)\b/],
      exclude: [/\bhow\s+(many|much|long)\b/, /\byears?\b/, /\bdescribe\b/],
      choices: yesNo(),
      // "Do you have experience with React?" → Yes when React is in your skills. The skill asked
      // about must be yours exactly: React is not React Native
      derive: (profile, answers, question) => {
        const key = (s) => String(s).toLowerCase().replace(/[^a-z0-9+#]/g, '');
        const skills = new Set((OriginFillFieldMapper.resolveFieldValue(profile, 'skills') || []).map(key).filter(Boolean));
        const asked = String(question || '').split(/\b(?:with|in|using|on|of)\b/i).slice(1).join(' ')
          .replace(/[?.!]+\s*$/, '').replace(/\b(such as|like|including|frameworks?|tools?|languages?|the|technolog(y|ies))\b/gi, ' ');
        if (!asked.trim() || skills.size === 0) return '';
        const all = /\band\b|&/i.test(asked);
        const items = asked.split(all ? /\s*(?:,|\band\b|&)\s*/i : /\s*(?:,|\bor\b|\/)\s*/i).map(key).filter(Boolean);
        if (items.length === 0) return '';
        return (all ? items.every(i => skills.has(i)) : items.some(i => skills.has(i))) ? 'Yes' : '';
      }
    },
    {
      id: 'hasExperience',
      group: 'experience',
      question: 'Do you have work experience?',
      askable: false,
      certain: true,
      // "Work experience details: Yes / No"
      whenPolar: [/^((prior|previous|past|relevant|professional|full[\s-]?time)\s+)*(work(ing)?\s+|job\s+|employment\s+|professional\s+|industry\s+)?experience(\s+details?)?$/],
      patterns: [
        /^(do\s+)?(you\s+)?have\s+(you\s+)?(got\s+)?(any\s+)?((prior|previous|past|relevant|professional|full[\s-]?time)\s+)*(work(ing)?|job|professional|industry|corporate)\s+experience$/,
        /^are\s+you\s+(an?\s+)?(fresher|experienced)(\s*(\/|or)\s*(an?\s+)?(fresher|experienced))?(\s+(candidate|professional))?$/
      ],
      choices: {
        Yes: [...YES, 'Experienced', 'Experienced Professional', 'Experienced candidate'],
        No: [...NO, 'Fresher', 'Freshers', 'Fresh Graduate', 'No Experience', 'No work experience', 'Entry level']
      },
      derive: (profile, answers, question) => {
        const isExperienced = OriginFillFieldMapper.getWorkEntries(profile).length > 0;
        return isExperienced !== (/\bfresher\b/i.test(question) && !/\bexperienced\b/i.test(question)) ? 'Yes' : 'No';
      }
    },
    {
      id: 'companyCount',
      group: 'experience',
      question: 'How many companies have you worked for?',
      type: 'text',
      placeholder: '2',
      askable: false,
      patterns: [
        /\b(how\s+many|total\s+(number|no\.?)\s+of|(number|no\.?)\s+of|total)\s+((different|previous|past)\s+)?(compan(y|ies)|employers?|organi[sz]ations?|firms?)\b.*\b(worked|work(ing)?\s+(for|with|at|in)|employed|so\s+far|till\s+date|until\s+now)\b/,
        /^((total\s+)?(number|no\.?)\s+of|how\s+many)\s+((previous|past|different)\s+)?(compan(y|ies)|employers?|organi[sz]ations?|jobs?|positions?|(work\s+)?experiences?)(\s+(have\s+you\s+(had|held)|(do|would)\s+you\s+(want|like)\s+to\s+(add|enter|list)))?$/
      ],
      // "in the last 5 years": the profile doesn't say which ones a question like that counts
      exclude: [/\b(last|past|within)\s+(\w+\s+)?(years?|months?)\b/, /\b(appl(y|ied)|interview\w*|offers?|employees|people|manage\w*|clients?|customers?)\b/],
      derive: (profile, answers, question) => {
        const jobs = OriginFillFieldMapper.getWorkEntries(profile);
        const companies = new Set(jobs.map(job => OriginFillFuzzyMatch.normalize(job.company || '')).filter(Boolean));
        return String((/\b(jobs?|positions?|experiences?)\b/i.test(question) ? jobs.length : companies.size) || '');
      }
    },
    {
      id: 'degreeCount',
      group: 'experience',
      question: 'How many degrees do you have?',
      hidden: true,
      type: 'text',
      placeholder: '1',
      askable: false,
      patterns: [/^((total\s+)?(number|no\.?)\s+of|how\s+many)\s+(degrees?|(educational\s+)?qualifications?)(\s+(do\s+you\s+(have|hold)|(do|would)\s+you\s+(want|like)\s+to\s+(add|enter|list)))?$/],
      derive: (profile) => String(OriginFillFieldMapper.getEducationEntries(profile).length || '')
    },
    {
      id: 'currentlyEmployed',
      group: 'experience',
      question: 'Are you currently employed?',
      // "…currently employed by Acme?" asks about that company
      patterns: [/\bare\s+you\s+currently\s+(employed|working)(\s+(anywhere|elsewhere))?$/, /^currently\s+(employed|working)$/],
      choices: yesNo(),
      derive: (profile) => {
        const jobs = OriginFillFieldMapper.getWorkEntries(profile);
        if (jobs.length === 0) return '';
        return jobs.some(j => j.isCurrent) ? 'Yes' : 'No';
      }
    },

    // ─── Academics (India) ─────────────
    {
      id: 'tenthScore',
      group: 'academics',
      question: 'Class 10 (SSC) percentage / CGPA',
      type: 'text',
      placeholder: '92%',
      patterns: [/\b(10th|ssc|sslc|class\s*(x|10)|matric\w*)\b.*\b(percent\w*|marks?|cgpa|gpa|score|grade|aggregate|result)\b/,
        /\b(percent\w*|marks?|cgpa|gpa|score|aggregate)\b.*\b(10th|ssc|sslc|class\s*(x|10))\b/],
      derive: (profile) => schoolEntry(profile, /\b(10th|ssc|sslc|class\s*(x|10)|matric\w*)\b/i, 'gpa')
    },
    {
      id: 'twelfthScore',
      group: 'academics',
      question: 'Class 12 (Intermediate / HSC) percentage',
      type: 'text',
      placeholder: '89%',
      patterns: [/\b(12th|hsc|intermediate|inter|puc|pre-?university|class\s*(xii|12)|higher\s+secondary)\b.*\b(percent\w*|marks?|cgpa|gpa|score|grade|aggregate|result)\b/,
        /\b(percent\w*|marks?|cgpa|gpa|score|aggregate)\b.*\b(12th|hsc|intermediate|class\s*(xii|12))\b/],
      derive: (profile) => schoolEntry(profile, /\b(12th|hsc|intermediate|puc|class\s*(xii|12)|higher\s+secondary)\b/i, 'gpa')
    },
    {
      id: 'tenthYear',
      group: 'academics',
      question: 'Class 10 year of passing',
      type: 'text',
      placeholder: '2016',
      patterns: [/\b(10th|ssc|sslc|class\s*(x|10))\b.*\b(year|passing|passed|completion)\b/, /\b(year|passing)\b.*\b(10th|ssc|sslc|class\s*(x|10))\b/],
      derive: (profile) => schoolEntry(profile, /\b(10th|ssc|sslc|class\s*(x|10)|matric\w*)\b/i, 'endYear')
    },
    {
      id: 'twelfthYear',
      group: 'academics',
      question: 'Class 12 year of passing',
      type: 'text',
      placeholder: '2018',
      patterns: [/\b(12th|hsc|intermediate|puc|class\s*(xii|12))\b.*\b(year|passing|passed|completion)\b/, /\b(year|passing)\b.*\b(12th|hsc|intermediate|class\s*(xii|12))\b/],
      derive: (profile) => schoolEntry(profile, /\b(12th|hsc|intermediate|puc|class\s*(xii|12)|higher\s+secondary)\b/i, 'endYear')
    },
    {
      id: 'backlogs',
      group: 'academics',
      question: 'Active backlogs',
      type: 'text',
      placeholder: '0',
      polar: true,
      patterns: [/\bbacklogs?\b/, /\barrears?\b/],
      exclude: [/\b(product|jira|sprint|agile|scrum|cleared|history|total|salary|rent)\b/]
    },
    {
      id: 'educationGap',
      group: 'academics',
      question: 'Any gap in your education or career?',
      patterns: [/\b(gap|break)\s+(in\s+)?(your\s+)?(education|studies|academics|career|employment)\b/, /\b(education(al)?|academic|career|study)\s+(gap|break)s?\b/, /\bgap\s+years?\b/],
      choices: yesNo()
    },

    // ─── Background ─────────────
    {
      id: 'relativesAtCompany',
      group: 'background',
      relatives: true,
      question: 'Do you have relatives or friends working at the company?',
      patterns: [
        /\b(relatives?|family\s+members?|related\s+to|friends?|spouse)\b.*\b(work|employ|staff)/,
        /\bknow\s+(anyone|someone|any\s+employees?)\b.*\b(work|employ)/
      ],
      exclude: [/\b(names?|government|officials?|public|competitors?|clients?|customers?|vendors?|suppliers?|refer(red)?)\b/],
      choices: yesNo()
    },
    {
      id: 'contactEmployer',
      group: 'background',
      question: 'May we contact your current employer?',
      patterns: [/\bcontact\s+(your|this|the)?\s*(current|present)\s+(or\s+(most\s+)?recent\s+)?(employer|supervisor|manager|company)\b/],
      exclude: [/\b(numbers?|details|names?|e-?mail|phone|why|reasons?)\b/],
      choices: yesNo()
    },
    {
      id: 'contactPastEmployers',
      group: 'background',
      question: 'May we contact your previous employers?',
      patterns: [/\bcontact\s+(your|this|the|any\s+of\s+your)?\s*(previous|past|former|prior|last|most\s+recent)\s+(employers?|supervisors?|managers?|compan(y|ies))\b/],
      exclude: [/\b(numbers?|details|names?|e-?mail|phone|why|reasons?)\b/],
      choices: yesNo()
    },
    {
      id: 'criminalRecord',
      group: 'background',
      question: 'Have you ever been convicted of a crime / any pending cases?',
      patterns: [/\b(criminal|convicted|convictions?|felony|misdemeanou?r|arrested|prosecuted|court\s+cases?)\b/, /\bpending\s+(criminal\s+)?(cases?|charges?|proceedings?)\b/],
      exclude: [/\b(checks?|verifications?|screenings?|justice|law|experience|consent)\b/],
      ignore: /\b(other\s+than|except(ing)?(\s+for)?|excluding|not\s+including)\b.*$/g,
      choices: yesNo()
    },
    {
      id: 'nonCompete',
      group: 'background',
      question: 'Are you bound by a non-compete or similar agreement?',
      patterns: [/\b(bound|subject|signed|party|have|under)\b.*\b(non-?\s?compete|non-?\s?solicitation|restrictive\s+covenants?)\b/, /\b(agreement|contract|covenant)s?\b.*\b(prevent|restrict|prohibit|limit)\w*\b/],
      exclude: [/\b(willing|agree|sign)\b/],
      ignore: /\b(restrict|limit|prevent|prohibit)\w*\b/g,
      choices: yesNo()
    },
    {
      id: 'appliedBefore',
      group: 'background',
      question: 'Have you applied or interviewed here in the last 12 months?',
      patterns: [
        /\b(previously|already|recently|ever)\s+(applied|interviewed)\s+(for|to|at|with|here|before)\b/,
        /\b(applied|interviewed)\s+(for|to|at|with|here)\b.*\b(before|previously|past|last\s+(\d+|six|twelve)\s+months|earlier)\b/,
        /\b(previously|already|recently|ever)\s+(applied|interviewed)$/
      ],
      choices: yesNo()
    },
    {
      id: 'drugTest',
      group: 'background',
      question: 'Are you willing to take a drug test?',
      patterns: [/\b(willing|agree|consent|able|comfortable|undergo|submit|take|complete|pass|will|would)\b.*\b(drug|substance|alcohol)\s+(test|testing|tests|screen\w*)\b/],
      exclude: [/\bbackground\b/, /\bholds?\s+the\s+right\b/], // A declaration about more than this
      choices: yesNo()
    },
    {
      id: 'dateOfBirth',
      group: 'background',
      question: 'Date of birth',
      type: 'text',
      date: true,
      placeholder: '15/08/2000',
      exclude: [/\b(spouse|child\w*|dependents?|nominee|father|mother|parent)\b/],
      patterns: [/\bdate\s+of\s+birth\b/, /\bbirth\s*date\b/, /^dob$/, /\bd\.?o\.?b\.?\b/]
    },
    {
      id: 'parentName',
      group: 'background',
      relatives: true,
      isName: true,
      question: 'Father\'s / guardian\'s name',
      type: 'text',
      placeholder: 'Ramesh Verma',
      patterns: [/\b(father'?s?|guardian'?s?|parent'?s?)\s*(\/\s*(guardian|father|parent|husband)'?s?\s*)?((full|first|middle|last|given|family)\s+|sur)?name\b/, /\bname\s+of\s+(your\s+)?(father|guardian|parent)\b/]
    },
    {
      id: 'motherName',
      group: 'background',
      relatives: true,
      isName: true,
      question: 'Mother\'s name',
      type: 'text',
      placeholder: 'Sunita Verma',
      patterns: [/\bmother'?s?\s+((full|first|middle|last|given|family)\s+|sur)?name\b/, /\bname\s+of\s+(your\s+)?mother\b/],
      exclude: [/\bmaiden\b/]
    },
    {
      id: 'foreignLanguageCourse',
      group: 'background',
      hidden: true,
      question: 'Do you have a diploma or certificate in a foreign language?',
      patterns: [/\b(diploma|certificat\w*|degree|course|qualification)\b.*\bforeign\s+languages?\b/, /\bforeign\s+languages?\s+(course|certificat\w*|diploma|degree|qualification)\b/],
      choices: yesNo()
    },
    {
      id: 'pfAccount',
      group: 'background',
      question: 'Do you have a UAN / provident fund (EPF) account?',
      patterns: [/\b(do\s+)?(you\s+)?have\s+(an?\s+|any\s+|your\s+)?(active\s+)?(uan|epf|pf|provident\s+fund)\b/],
      choices: yesNo()
    },
    {
      id: 'backgroundCheck',
      group: 'background',
      question: 'Do you consent to a background check / verification?',
      patterns: [/\b(willing|agree|consent|able|comfortable|undergo|submit|complete|pass|authori[sz]e|allow|will|would)\b.*\b(background\s+(check|verification|screening|investigation)s?|criminal\s+(record|history|background)\s+checks?|bgv|bgc)\b/, /^background\s+(check|verification)\s+consent$/],
      choices: yesNo()
    },
    {
      id: 'serviceAgreement',
      group: 'background',
      question: 'Are you willing to sign a service agreement / bond?',
      patterns: [/\b(willing|agree|ready|okay|ok|comfortable|sign)\b.*\b(service\s+(agreement|bond)|employment\s+bond|bond)\b/, /^(service|employment)\s+(bond|agreement)$/],
      choices: yesNo()
    },

    // ─── Health & self-identification ─────────────
    {
      id: 'accommodation',
      group: 'health',
      question: 'Do you need any accommodation during the hiring process?',
      patterns: [/\b(need|require|request|want)\w*\b.*\b(accommodations?|reasonable\s+adjustments?|adjustments?)\b/, /\b(accommodations?|adjustments?)\b.*\b(need|require)\w*\b/],
      exclude: [/\b(hostel|housing|stay|lodging|residential|travel|hotel|pg|company\s+provided)\b/],
      choices: yesNo()
    },
    {
      id: 'disability',
      group: 'health',
      question: 'Do you have a disability (visible or invisible)?',
      patterns: [/\bdisabilit(y|ies)\b/, /\bdisabled\b/, /\b(physically|differently)\s+(challenged|abled)\b/, /\bhandicap/, /\bpwd\b/],
      exclude: [OTHERS_CONCERN, /\b(accommodat\w*|adjustments?|insurance|benefits?|act|policy|inclusi\w*|accessib\w*|type|kind|nature|percentage|category|certificates?|details)\b/],
      about: 'you',
      choices: {
        No: ['No', 'No, I do not have a disability', "No, I don't have a disability",
          'No, I do not have a disability and have not had one in the past', 'I do not have a disability', 'I do not identify as a person with a disability',
          'I do not identify as disabled', 'Not disabled', 'None'],
        Yes: ['Yes', 'Yes, I have a disability', 'Yes, I have a disability (or previously had a disability)', 'I have a disability'],
        'Prefer not to say': PREFER_NOT
      }
    },
    {
      id: 'majorIllness',
      group: 'health',
      question: 'Have you had any major illness, surgery or accident?',
      patterns: [
        /\b(illness|illnesses|disease|surgery|surgeries|accident|hospitali[sz](ed|ation))\b/,
        /\bmedical\s+(conditions?|history|issues?|problems?)\b/,
        /\bhealth\s+(conditions?|issues?|problems?)\b/
      ],
      exclude: [OTHERS_CONCERN, /\b(insurance|coverage|coding|records?|writing|device|research|family)\b/],
      choices: yesNo()
    },
    {
      id: 'veteran',
      group: 'health',
      question: 'Veteran status',
      patterns: [/\bveterans?\b/, /\barmed\s+forces\b/, /\bmilitary\s+(service|status)\b/],
      exclude: [OTHERS_CONCERN, /\b(affairs|hiring|recruit\w*|branch|rank|years?|dates?|discharge\w*|when|employment|spouse)\b/],
      about: 'you',
      choices: {
        'I am not a veteran': ['I am not a protected veteran', 'I am not a veteran', 'I do not identify as a veteran', 'I do not identify as a protected veteran',
          'Not a veteran', 'Not a protected veteran', 'No'],
        'I am a protected veteran': ['I identify as one or more of the classifications of protected veteran', 'I am a protected veteran', 'Protected veteran', 'Yes'],
        'Prefer not to say': PREFER_NOT
      }
    },
    {
      id: 'pronouns',
      group: 'health',
      question: 'Pronouns',
      patterns: [/\bpronouns?\b/],
      about: 'you',
      choices: {
        'She/her': ['She/her', 'She/Her/Hers', 'She / Her', 'she/her/hers'],
        'He/him': ['He/him', 'He/Him/His', 'He / Him', 'he/him/his'],
        'They/them': ['They/them', 'They/Them/Theirs', 'They / Them'],
        'Prefer not to say': [...PREFER_NOT, 'Use name only']
      }
    },
    {
      id: 'maritalStatus',
      group: 'health',
      question: 'Marital status',
      patterns: [/\bmarital\s+status\b/],
      about: 'you',
      choices: { Single: ['Single', 'Unmarried', 'Never married'], Married: ['Married'], 'Prefer not to say': PREFER_NOT }
    },
    {
      id: 'gender',
      group: 'health',
      question: 'Gender',
      // Also recognised from its options when the question is only "Please select"
      patterns: [/\bgender\b/, /^sex$/, /^sex\b\s*[(/]/, /\b(male|man)\b.*\b(female|woman)\b/],
      exclude: [/\btransgender\b/, /\bidentity\b.*\bsame\b/, /\bassigned\b/, /\b(pay\s+gap|equality|diversity|studies|bias|preferred)\b/, OTHERS_CONCERN],
      along: HERITAGE,
      about: 'you',
      choices: {
        Male: ['Male', 'Man', 'M'],
        Female: ['Female', 'Woman', 'F'],
        'Non-binary': ['Non-binary', 'Nonbinary', 'Non binary', 'Genderqueer'],
        'Prefer not to say': PREFER_NOT
      }
    },
    {
      id: 'hispanic',
      group: 'health',
      question: 'Are you Hispanic or Latino?',
      patterns: [/\bhispanic\b/, /\blatin[oax]\b/],
      // One answer of "Race" when the others are there too
      exclude: [/\b(white|asian)\b/],
      along: HERITAGE,
      about: 'you',
      choices: { No: NO, Yes: YES, 'Prefer not to say': PREFER_NOT }
    },
    {
      id: 'ethnicity',
      group: 'health',
      question: 'Race / ethnicity',
      type: 'text',
      placeholder: 'Asian',
      // "Explain what a race condition is" is not about you
      patterns: [/^race\b/, /\bwhite\b.*\b(black|asian)\b|\b(black|asian)\b.*\bwhite\b/, /\b(your|of)\s+race\b/, /\brace\s*(\/|&|and|or|,)\s*ethnic/, /\bracial\s+(group|background|origin|identity|categor\w*)\b/, /\bethnicit(y|ies)\b/, /\bwhich\s+races?\b.*\b(identif\w*|describ\w*|belong|consider|best)\b/, /\bethnic\s+(group|background|origin|identity|categor\w*)\b/],
      exclude: [/\brace\s+(condition|car|day|time|course|track)s?\b/, OTHERS_CONCERN],
      along: HERITAGE
    },

    // ─── Agreements ─────────────
    {
      id: 'futureContact',
      group: 'consent',
      question: 'May employers keep your details and contact you about other jobs?',
      patterns: [
        /\b(future|other|similar|further|upcoming)\s+(\w+\s+)?(opportunit\w+|openings?|roles?|positions?|vacanc\w+|jobs?)\b/,
        /\btalent\s+(pool|community|network|database|bank)\b/,
        /\bcontact\s+(me|you)\b.*\b(job|career|employment|work)\s+(opportunit\w+|openings?|roles?|positions?)\b/,
        /\b(keep|retain|store)\b.*\b(details|cv|resume|profile|data|application)\b.*\b(on\s+file|future|months|years)\b/
      ],
      all: [/\b(contact|e-?mail|consider\w*|keep|retain|store|join|add|consent|agree|like|want|interested|notif\w*|inform\w*|happy)\b/],
      exclude: [MARKETING],
      choices: yesNo()
    },
    {
      id: 'consent',
      group: 'consent',
      question: 'Tick privacy-notice, terms and "my details are true" boxes',
      patterns: [
        // "I agree to the privacy policy", "I certify that my answers are true"
        /\b(agree|accept|consent|acknowledge|certify|confirm|declare|attest|affirm|understand|understood|read|authori[sz]e|allow)\b.*\b(terms\s+(and|&)\s+conditions|terms\s+of\s+(use|service)|privacy(\s+\w+)?\s+(policy|notice|statement|terms)|data\s+(privacy|protection)(\s+\w+)?)\b/,
        /\b(agree|accept|consent|acknowledge|authori[sz]e|allow)\b.*\b(process(ing)?|collect(ion|ing)?|stor(e|age|ing)|us(e|ing)|handl(e|ing))\b.*\b(data|information|details)\b/,
        /\b(certify|confirm|declare|attest|affirm|acknowledge|agree|represent)\b.*\b(true|accurate|correct|complete|truthful|own\s+work)\b/,
        // The box is only labelled with the document
        /^((candidate|applicant|job\s+applicant|recruitment|our)\s+)?(privacy|data\s+(privacy|protection))\s+(policy|notice|statement|consent|terms)$/,
        /^(the\s+)?terms\s+(and|&)\s+conditions$/
      ],
      // Messages, waivers and the conditions of the job are the person's own call
      exclude: [
        MARKETING,
        /\b(arbitrat\w*|waive[rs]?|non-?\s?compete|non-?\s?disclosure|nda|at-?\s?will|bond|indemnif\w*|liabilit\w*|third\s+part(y|ies)|background|drug|sensitive|biometric|salary|relocat\w*)\b/,
        // A requirement of the job; "true and your own, including your experience" isn't one
        /\b(have|has|possess|with|minimum|required|relevant|years?)\b[^.;]*\bexperience\b/,
        /\b(do\s+not|don't|not|never|decline\s+to|refuse\s+to)\s+(agree|accept|consent|acknowledge|authori[sz]e|allow|wish|want)\b/
      ],
      about: 'you',
      anyPolarity: true,
      choices: { Yes: ['Yes', 'I agree', 'I accept', 'I consent', 'Agree', 'Accept', 'I acknowledge', 'Acknowledge', 'I understand', 'I confirm', 'Confirm'] }
    }
  ]);

  /**
   * A value from the education entry for a school leaving exam ("10th", "Intermediate"), if the
   * person added one in Settings → Education.
   */
  function schoolEntry(profile, test, key) {
    const entry = ((profile && profile.education) || []).find(e => test.test(`${e.degree || ''} ${e.fieldOfStudy || ''}`));
    if (!entry || !entry[key]) return '';
    const value = String(entry[key]).trim();
    if (key !== 'endYear') return value;
    const year = value.match(/\b(19|20)\d{2}\b/);
    return year ? year[0] : value;
  }

  // ─── Matching ──────────────────────────────────────────────────

  const ORDINALS = [/\b(first|1st|primary|top)\b/, /\b(second|2nd)\b/, /\b(third|3rd)\b/, /\b(fourth|4th)\b/, /\b(fifth|5th)\b/];

  /**
   * Which item of a list answer a question wants: 0 for "First Preference", 1 for "Second",
   * 'rest' for "Additional Preferences", null for the whole list.
   */
  function ordinalOf(text) {
    const index = ORDINALS.findIndex(p => p.test(text));
    if (index >= 0) return index;
    return /\b(additional|other|more|further)\b/.test(text) ? 'rest' : null;
  }

  /**
   * The part of a list answer ("Hyderabad, Bengaluru, Pune") a question asks for.
   * @returns {string} '' when the list is too short
   */
  function pickFromList(answer, question) {
    const items = answer.split(/\s*[,;\n]\s*|\s+\/\s+|\s+and\s+/i).map(s => s.trim()).filter(Boolean);
    const ordinal = ordinalOf(question);
    if (ordinal === null) return items.join(', ');
    if (ordinal === 'rest') return items.slice(2).join(', ');
    return items[ordinal] || '';
  }

  /** Whether a text is about an entry's subject. */
  function aboutSubject(entry, texts) {
    if (!entry.relatives && entry.group !== 'consent' && RELATIVES.test(texts[0])) return false;
    if (entry.exclude && entry.exclude.some(p => p.test(texts[0]))) return false;
    if (entry.all && !entry.all.every(p => texts.some(t => p.test(t)))) return false;
    if (entry.patterns && !entry.patterns.some(p => texts.some(t => p.test(t)))) return false;
    return !!(entry.patterns || entry.all);
  }

  /**
   * Whether an open question wants the topic itself: "What is your veteran status?", but not
   * "What veterans programs have you led?" or "What does your team think of shifts?"
   */
  function wantsTopic(entry, q) {
    if (!entry.patterns) return true;
    if (SOMEONE_ELSES.test(q.core.slice(q.wanted.length))) return false;
    const found = entry.patterns.map(p => p.exec(q.core)).filter(Boolean);
    // Not in the question: a heading beside it names the topic
    return found.length === 0 || found.some(m => m.index < q.wanted.length &&
      (q.wanted.slice(m.index + m[0].length).replace(/\([^)]*\)/g, ' ').match(/[a-z]+/g) || []).every(word => SAME_THING.test(word) || (entry.along && entry.along.test(word))));
  }

  /**
   * Whether the answer to an entry answers this question, going by its subject and by how it
   * is put.
   * @param {Object} entry
   * @param {Object} q - From OriginFillQuestions.read
   * @param {string} [control] - Kind of field; long text boxes expect more than "Yes"
   */
  function fits(entry, q, control) {
    if (q.dependent || !aboutSubject(entry, q.texts)) return false;
    if (q.open && !wantsTopic(entry, q)) return false;
    const longBox = control === 'textarea' || control === 'richtext';

    if (entry.choices) {
      if (q.essay) return false;
      if (!entry.anyPolarity && OriginFillQuestions.isNegative(q, entry.ignore)) return false;
      if (longBox && !q.polar && !q.short && !(entry.about === 'you' && q.open && q.text.split(/\s+/).length <= 8)) return false;
      // Facts about the person can be asked any way; the rest only as yes/no or as a label
      return entry.about === 'you' || ((q.polar || q.statement || q.short) && (!q.indirect || q.whether));
    }
    if (entry.essay) return !q.polar || q.indirect;
    if (q.essay) return false;
    return !q.polar || q.indirect || !!entry.polar;
  }

  // A prompt that says nothing by itself: the options tell what is asked
  const BARE_PROMPT = /^(please\s+)?(check|tick|select|choose|pick|mark|indicate)\b|^(your\s+)?(answer|response|options?)$/;

  /**
   * The catalog entry for a question, if it's one of the common ones.
   * @param {string} questionText - The field's question/label
   * @param {string} [contextText] - Question plus option labels (for checkbox/radio groups whose
   *   question is generic, e.g. "Please check one of the boxes below")
   * @param {{ control?: string }} [options]
   * @returns {Object|null}
   */
  function match(questionText, contextText, options) {
    const heading = options && options.polar ? OriginFillQuestions.tidy(questionText) : '';
    const found = (heading && CATALOG.find(entry => entry.whenPolar && entry.whenPolar.some(p => p.test(heading)))) || matchAsWritten(questionText, contextText, options);
    const which = !found && OriginFillQuestions.whichOne(questionText); // "CTC (Expected)"
    return which ? matchAsWritten(which.text, contextText, options) : found;
  }

  function matchAsWritten(questionText, contextText, { control } = {}) {
    // Two questions in one label ("Are you authorized…? Do you need sponsorship?") have no
    // single answer
    const whole = OriginFillQuestions.tidy(questionText);
    const found = new Set(OriginFillQuestions.read(questionText).map(q => {
      const fitting = CATALOG.filter(entry => fits(entry, q, control) && !(entry.nowhere && entry.nowhere.some(p => p.test(whole))));
      if (!q.pointsBack) return fitting[0];
      // "…50% travel, based in our office. Is that okay?" asks two things at once
      const agreeing = fitting.filter(entry => entry.choices && entry.choices.Yes && entry.askable !== false);
      return agreeing.length === 1 ? agreeing[0] : null;
    }).filter(Boolean));
    if (found.size > 0) return found.size === 1 ? [...found][0] : null;

    const question = whole;
    // A tick box that is one of the answers: "No, I do not have a disability"
    if (control === 'checkbox' && /^(yes|no)\b/.test(question)) {
      return CATALOG.find(entry => entry.choices && entry.about === 'you' && aboutSubject(entry, [question])) || null;
    }
    const context = OriginFillQuestions.tidy(contextText);
    if (context && context !== question && (!question || BARE_PROMPT.test(question))) {
      return CATALOG.find(entry => ((entry.choices && entry.about === 'you') || entry.id === 'ethnicity') && aboutSubject(entry, [context])) || null;
    }
    return null;
  }

  /**
   * Ways a form might word the user's answer, best first.
   * @param {Object} entry
   * @param {string} answer
   * @returns {string[]}
   */
  function candidatesFor(entry, answer) {
    const wordings = (entry.choices && entry.choices[answer]) || [];
    // "0" backlogs answers "Do you have any backlogs?" too
    const counted = !entry.polar ? []
      : /^(0|zero|none|nil|no)$/i.test(answer) ? ['0', 'No', 'None', 'Nil']
      : /^[1-9]\d*$/.test(answer) ? ['Yes'] : [];
    // "Indian" in a list of countries
    const country = entry.id === 'citizenship' ? OriginFillQuestions.countryOfNationality(answer) : null;
    const nationality = country ? [country.demonym, ...OriginFillFieldMapper.getValueAliases('country', country.name.replace(/^the /, ''))] : [];
    return [...new Set([answer, ...wordings, ...counted, ...nationality])].filter(Boolean);
  }

  // ─── Answers that depend on a country or place ─────────────────

  /**
   * Which country a work-permit question is about.
   * @returns {{ code: string, country: Object|null, review: string }|null} `code` is '' for the
   *   person's own country; null when the question can't be tied to one country
   */
  function countryAsked(profile, questionText) {
    const personal = (profile && profile.personal) || {};
    const home = OriginFillQuestions.countryOf(personal.country);
    const named = OriginFillQuestions.countriesIn(questionText);
    if (named.length > 1) return null;
    if (named.length === 1) {
      const isHome = !!home && home.code === named[0].code;
      return { code: isHome ? '' : named[0].code, country: named[0], review: '' };
    }
    // A city we can't place. "Sponsorship to work at Cloudflare" names the company
    if (elsewhere(personal, questionText.replace(/\b(work(?:ing)?|employ(?:ed|ment)|role|position|job)\s+at\s+(?=[A-Z])/g, '$1 for ')).length > 0) return null;
    return {
      code: '',
      country: home,
      review: home ? `Answered for ${home.name} — please check if the job is elsewhere` : 'Please check it fits the job\'s country'
    };
  }

  /** Places a question names that aren't where the person lives. */
  function elsewhere(personal, questionText) {
    const own = [personal.city, personal.state].map(v => String(v || '').trim().toLowerCase()).filter(Boolean);
    return OriginFillQuestions.placesIn(questionText)
      .filter(place => !own.some(o => o.includes(place.toLowerCase()) || place.toLowerCase().includes(o)));
  }

  function placeNote(profile, questionText) {
    const personal = (profile && profile.personal) || {};
    const home = OriginFillQuestions.countryOf(personal.country);
    const abroad = OriginFillQuestions.countriesIn(questionText).filter(c => !home || c.code !== home.code).map(c => c.name);
    const [place] = [...elsewhere(personal, questionText), ...abroad];
    return place ? `It names ${place} — please check` : '';
  }

  const BY_COUNTRY_ID = /^(authorizedToWork|requireSponsorship|authorizedWithoutSponsorship)([A-Z]{2})$/;

  /**
   * What a stored answer id stands for. Work-permit answers for other countries carry the
   * country's code ("authorizedToWorkUS").
   * @returns {{ entry: Object, question: string }|null}
   */
  function describeId(id) {
    const byCountry = String(id).match(BY_COUNTRY_ID);
    const entry = CATALOG.find(e => e.id === (byCountry ? byCountry[1] : id));
    if (!entry) return null;
    if (!byCountry) return { entry, question: entry.question };
    const country = OriginFillQuestions.countryByCode(byCountry[2]);
    return country ? { entry, question: entry.inPlace(country.name) } : null;
  }

  /**
   * Find the user's answer for a question.
   *
   * @param {Object} profile
   * @param {string} questionText
   * @param {string} [contextText]
   * @param {{ control?: string }} [options]
   * @returns {{ entry: Object, id: string, question: string, answer: string, candidates: string[],
   *   derived: boolean, short: boolean, review: string }|null}
   *   null when the question isn't a common one; answer '' when the user hasn't answered it yet.
   *   `id` is where the answer is kept, `review` why it deserves a look
   */
  function find(profile, questionText, contextText, { control, polar, parts } = {}) {
    const entry = match(questionText, contextText, { control, polar });
    if (!entry) return null;

    const answers = (profile && profile.faq) || {};
    const where = entry.byCountry ? countryAsked(profile, questionText) : { code: '', country: null, review: '' };
    if (!where) return null;
    const id = entry.id + where.code;
    const question = entry.inPlace && where.country ? entry.inPlace(where.country.name) : entry.question;

    let answer = String(answers[id] ?? '').trim();
    let derived = false;
    let short = false;

    if (!answer && typeof entry.derive === 'function') {
      answer = String(entry.derive(profile, answers, questionText, where.code) || '').trim();
      derived = !!answer;
    }
    if (answer && entry.among) answer = answer.split(/\s*[,;]\s*(?![^()]*\))/).filter(item => item && entry.among(questionText, item)).join(', ');
    // Some questions come in too many wordings to ask about; they're answered only when worked out
    if (!answer && entry.askable === false) return null;

    if (answer && entry.list) {
      const part = pickFromList(answer, OriginFillQuestions.tidy(questionText));
      // A worked-out first choice says nothing about the second: ask instead
      short = !part && !derived;
      answer = part;
      if (!part) derived = false;
    }

    if (answer && entry.isName) {
      const part = partOfName(answer, questionText, parts);
      short = !part;
      answer = part;
    }

    const amount = entry.amount && entry.amount.test(questionText) ? 'It names an amount — please check' : '';
    const review = answer ? (where.review || (entry.place ? placeNote(profile, questionText) : '') || amount) : '';
    return { entry, id, question, answer, candidates: answer ? candidatesFor(entry, answer) : [], derived, short, review };
  }

  /**
   * The part of a name a box takes ("Father's name – Last Name"), or all of it.
   * @param {string} name
   * @param {string} question
   * @param {string[]} [boxes] - The boxes there are: without one for the middle name, the first takes it
   * @returns {string} '' when the name has no such part
   */
  function partOfName(name, question, boxes) {
    const words = name.split(/\s+/);
    const which = (question.match(/\b(first|given|middle|last|family|sur)\s*-?name\b(?!.*\b(?:first|given|middle|last|family|sur)\s*-?name\b)/i) || [''])[1];
    if (!which || /\bfirst\b.*\blast\b/i.test(question)) return name;
    if (/middle/i.test(which)) return words.slice(1, -1).join(' ');
    if (!/first|given/i.test(which)) return words.length > 1 ? words[words.length - 1] : '';
    return words.length > 2 && (boxes || []).length > 0 && !boxes.includes('middleName') ? words.slice(0, -1).join(' ') : words[0];
  }

  // ─── Settings ──────────────────────────────────────────────────

  /** A question as Settings asks it. `code` is '' for the person's own country. */
  function settingsRow(entry, code, home) {
    const country = code ? OriginFillQuestions.countryByCode(code) : home;
    return { id: entry.id + code, entry, code, question: entry.inPlace && country ? entry.inPlace(country.name) : entry.question };
  }

  /** The work-permit questions for one more country. */
  function rowsForCountry(code, answers = {}) {
    return CATALOG.filter(e => e.byCountry && (!e.hidden || answers[e.id + code])).map(e => settingsRow(e, code, null));
  }

  /**
   * What Settings shows, grouped: every question of the catalog, the work-permit questions for
   * each other country that has an answer, and hidden questions answered in a page's report.
   * @param {Object} profile
   * @returns {Array<{ group: Object, rows: Array<{ id: string, entry: Object, code: string, question: string }> }>}
   */
  function groupedForSettings(profile) {
    const answers = (profile && profile.faq) || {};
    const home = OriginFillQuestions.countryOf(((profile && profile.personal) || {}).country);
    const abroad = Object.keys(answers).filter(id => answers[id] && describeId(id))
      .map(id => (id.match(BY_COUNTRY_ID) || [])[2]).filter(Boolean);

    return GROUPS.map(group => ({
      group,
      rows: [
        ...CATALOG.filter(e => e.group === group.id && (!e.hidden || answers[e.id])).map(e => settingsRow(e, '', home)),
        ...[...new Set(abroad)].flatMap(code => rowsForCountry(code, answers)).filter(row => row.entry.group === group.id)
      ]
    })).filter(g => g.rows.length > 0);
  }

  /**
   * Work-permit answers for the person's own country are kept under the plain question id. When
   * they move, those answers stay with the old country, and the ones already given for the new
   * country take their place. (Being allowed to work in India says nothing about Germany.)
   * @param {Object<string, string>} answers
   * @param {Object|null} from - Country before, null when it wasn't known
   * @param {Object|null} to
   * @returns {Object<string, string>} What to change, '' to remove an answer
   */
  function moveHome(answers, from, to) {
    const changes = {};
    if ((from && from.code) === (to && to.code)) return changes;
    CATALOG.filter(e => e.byCountry).forEach(({ id }) => {
      const here = to ? answers[id + to.code] || '' : '';
      if (from && answers[id]) {
        changes[id + from.code] = answers[id];
        changes[id] = here;
      } else if (here) {
        changes[id] = here;
      }
      if (here) changes[id + to.code] = '';
    });
    return changes;
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    CATALOG,
    GROUPS,
    match,
    find,
    describeId,
    candidatesFor,
    pickFromList,
    rowsForCountry,
    groupedForSettings,
    moveHome
  });
})();
