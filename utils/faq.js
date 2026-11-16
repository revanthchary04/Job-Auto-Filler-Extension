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

  // ─── Catalog ───────────────────────────────────────────────────

  /**
   * Each entry:
   *   patterns  any of these must match the question (lower-cased)
   *   all       every one of these must match (optional)
   *   exclude   none of these may match (optional)
   *   choices   { answer: [ways forms word it] } for pick-one questions
   *   type      'text' for free-text answers (typed, or matched against dropdown options)
   *   derive    computes an answer from the profile when the user left it blank
   *             (profile, answers, question)
   *   list      the answer is a list; "First / Second Preference" take one item
   *   multiline a long answer (Settings shows a text area)
   *   askable   false: if it can't be worked out, it isn't asked (too many wordings)
   * Order matters: the first matching entry wins, so specific questions come first.
   */
  const CATALOG = Object.freeze([
    // ─── Work eligibility ─────────────
    {
      id: 'authorizedWithoutSponsorship',
      group: 'eligibility',
      hidden: true, // Answered from the two questions below
      question: 'Authorized to work without sponsorship?',
      all: [/\bwithout\b.*\bsponsor/, /\b(authori[sz]ed|eligible|legally|permitted|right|able)\b/],
      choices: yesNo(),
      derive: (profile, answers) => {
        if (answers.authorizedToWork === 'No' || answers.requireSponsorship === 'Yes') return 'No';
        if (answers.authorizedToWork === 'Yes' && answers.requireSponsorship === 'No') return 'Yes';
        return '';
      }
    },
    {
      id: 'requireSponsorship',
      group: 'eligibility',
      question: 'Will you now or in the future require visa sponsorship?',
      patterns: [/\bsponsor(ship|ed)?\b/, /\b(require|need)\b.*\bvisa\b/, /\bvisa\b.*\b(require|need|sponsor)/, /\bh-?1-?b\b/],
      exclude: [/\bwithout\b.*\bsponsor/],
      choices: yesNo()
    },
    {
      id: 'authorizedToWork',
      group: 'eligibility',
      question: 'Are you legally authorized to work in the job\'s country?',
      patterns: [
        /\b(legally\s+)?(authori[sz]ed|eligible|entitled|permitted)\b.*\bwork\b/,
        /\bwork\s+(authori[sz]ation|permit|eligibility)\b/,
        /\bright\s+to\s+work\b/,
        /\blegally\s+(able|allowed)\s+to\s+work\b/
      ],
      choices: yesNo()
    },
    {
      id: 'over18',
      group: 'eligibility',
      question: 'Are you at least 18 years old?',
      patterns: [
        /\b(at\s+least|over|above|older\s+than)\s+(18|eighteen)\b/,
        /\b(18|eighteen)\s+years?\s+(of\s+age|old|or\s+older|and\s+(above|older))\b/,
        /\bage\s+of\s+(18|majority)\b/,
        /\blegal\s+(working\s+)?age\b/,
        /\bminimum\s+age\b/
      ],
      choices: yesNo()
    },
    {
      id: 'citizenship',
      group: 'eligibility',
      question: 'Citizenship / nationality',
      type: 'text',
      placeholder: 'Indian',
      patterns: [/\bcitizenship\b/, /\bnationality\b/, /\bcitizen\s+of\b/],
      exclude: [/^(are|is|do|does|have|will|were)\b/, /\bdual\b/]
    },
    {
      id: 'passport',
      group: 'eligibility',
      question: 'Do you have a valid passport?',
      patterns: [/\bpassport\b/],
      exclude: [/\bpassport\s+(number|no|id)\b/, /\bexpir/],
      choices: yesNo()
    },
    {
      id: 'driversLicense',
      group: 'eligibility',
      question: 'Do you have a valid driver\'s licence?',
      patterns: [/\bdriv(er'?s?|ing)\s+licen[cs]e\b/, /\bdriving\s+permit\b/],
      exclude: [/\b(number|no|class|state|expir\w*)\b/],
      choices: yesNo()
    },
    {
      id: 'securityClearance',
      group: 'eligibility',
      question: 'Do you hold an active security clearance?',
      patterns: [/\bsecurity\s+clearance\b/, /\b(active|current)\s+clearance\b/],
      exclude: [/\b(eligible|able|willing)\s+to\s+(obtain|get|apply)\b/],
      choices: yesNo()
    },

    // ─── Work preferences ─────────────
    {
      id: 'willingToRelocate',
      group: 'preferences',
      question: 'Are you willing to relocate?',
      patterns: [/\brelocat(e|ion|ing)\b/],
      exclude: [/\b(assistance|support|package|expenses?|reimburse\w*|allowance)\b/],
      choices: yesNo()
    },
    {
      id: 'willingToTravel',
      group: 'preferences',
      question: 'Are you willing to travel for work?',
      patterns: [/\b(willing|able|open|comfortable|available)\b.*\btravel\b/, /\btravel\s+(required|requirement|up\s+to)\b/, /\btravel\b.*\b\d+\s*%/],
      choices: yesNo()
    },
    {
      id: 'shifts',
      group: 'preferences',
      question: 'Are you open to shifts (night / rotational)?',
      patterns: [/\b(night|rotational|rotating|evening|weekend|us|uk)\s+shifts?\b/, /\bshifts?\b.*\b(work|comfortable|willing|open|ok)\b/, /\b(work|comfortable|willing|open)\b.*\bshifts?\b/],
      choices: yesNo()
    },
    {
      id: 'onsite',
      group: 'preferences',
      question: 'Are you comfortable working from the office / hybrid?',
      all: [/\b(work(ing)?\s+from\s+(the\s+|our\s+)?office|(come|commute)\s+(in)?to\s+(the\s+|our\s+)?office|in\s+the\s+office|on-?\s?site|in-?\s?office|hybrid|in\s+person)\b/, /\b(willing|comfortable|able|open|available|ok|okay|agree)\b/],
      choices: yesNo()
    },
    {
      id: 'workMode',
      group: 'preferences',
      question: 'Preferred way of working',
      patterns: [
        /\b(remote|hybrid|on-?\s?site|in-?\s?office)\b.*\b(prefer\w*|arrangement|set-?up|model|mode|option)\b/,
        /\b(prefer\w*)\b.*\b(remote|hybrid|on-?\s?site|in-?\s?office)\b/,
        /\bwork(ing)?\s+(arrangement|model|setup|set-up|mode|location\s+type|style)\b/
      ],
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
      patterns: [
        /\b(us|uk|est|edt|pst|pdt|cst|cet|gmt|european|american|eastern|pacific)\b.*\b(hours|time\s*zones?|business\s+hours)\b/,
        /\boverlap\b.*\b(hours|time\s*zones?)\b/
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
      placeholder: 'Hyderabad, Bengaluru, Pune',
      patterns: [
        /\bpreferred\s+(work\s+|job\s+|office\s+)?(locations?|city|cities)\b/,
        /\blocation\s+preferences?\b/,
        /\b(location|city|cities|office|posting)\b.*\b(prefer(red|ences?)?|choice)\b/,
        /\b(prefer(red|ences?)?|choice)\b.*\b(location|city|cities|office|posting)\b/,
        /\b(which|what)\s+(of\s+(our|these|the)\s+)?(locations?|offices?|cities)\b/
      ],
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
        /\b(earliest|available)\s+(joining|start(ing)?)\s+date\b/,
        /\bwhen\s+(can|could|would)\s+you\s+(start|join)\b/,
        /\bavailability\s+to\s+(start|join)\b/,
        /\bdate\s+available\b/
      ]
    },

    // ─── Experience & pay ─────────────
    {
      id: 'totalExperience',
      group: 'experience',
      question: 'Total years of experience',
      type: 'text',
      placeholder: 'Calculated from your work history',
      patterns: [
        /\b(years?|yrs)\s+of\s+(total\s+|overall\s+|professional\s+|relevant\s+|work\s+|industry\s+|it\s+)?experience\b/,
        /\bhow\s+many\s+years\b.*\bexperience\b/,
        /\b(total|overall|relevant)\s+(work\s+|professional\s+|it\s+)?experience\b/
      ],
      // "Years of experience with Java" asks about a skill, not the total
      exclude: [/\bexperience\s+(with|in|using|on|of)\s+(?!the\s+industry)/, /\b(with|in|using)\s+\w+.*\bexperience\b/],
      derive: (profile) => {
        const years = OriginFillFieldMapper.totalExperienceYears(profile);
        return years > 0 ? String(years) : '';
      }
    },
    {
      id: 'currentSalary',
      group: 'experience',
      question: 'Current salary / CTC',
      type: 'text',
      placeholder: '12 LPA',
      patterns: [/\b(current|present|last|existing)\s+(ctc|salary|compensation|annual\s+(salary|pay|compensation)|package|pay|drawn)\b/]
    },
    {
      id: 'expectedSalary',
      group: 'experience',
      question: 'Expected salary / CTC',
      type: 'text',
      placeholder: '18 LPA',
      patterns: [
        /\b(expected|desired|expectation|target)\s+(ctc|salary|compensation|pay|package)\b/,
        /\bsalary\s+(expectations?|requirements?|range)\b/,
        /\bcompensation\s+(expectations?|requirements?)\b/
      ]
    },
    {
      id: 'salaryRangeOk',
      group: 'experience',
      question: 'Are you comfortable with the role\'s stated salary range?',
      patterns: [/\b(salary|compensation|pay)\s+(range|band|bracket)\b.*\b(comfortable|okay|ok|acceptable|align\w*|within|fine|agree)\b/,
        /\b(comfortable|okay|ok|aligned?)\b.*\b(salary|compensation|pay)\s+(range|band)\b/],
      choices: yesNo()
    },
    {
      id: 'reasonForChange',
      group: 'experience',
      question: 'Reason for looking for a change',
      type: 'text',
      placeholder: 'Looking for larger-scale problems',
      patterns: [/\breason\s+for\s+(a\s+)?(job\s+)?(change|leaving|switch\w*|looking)\b/, /\bwhy\s+(are\s+you\s+|do\s+you\s+want\s+to\s+)?(leav\w*|chang\w*|switch\w*)\s+(your\s+)?(current\s+)?(job|role|company|employer)\b/]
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
      placeholder: 'English, Hindi, Telugu',
      patterns: [/\blanguages?\s+(do\s+you\s+)?(speak|known|spoken|you\s+know)\b/, /\b(spoken|known)\s+languages?\b/, /^languages?$/],
      exclude: [/\bprogramming\b/]
    },
    {
      id: 'summary',
      group: 'experience',
      question: 'Professional summary (a few lines about you)',
      type: 'text',
      multiline: true,
      placeholder: 'Software engineer with 3 years of …',
      patterns: [/^(professional\s+|profile\s+|career\s+)?summary$/, /\b(professional|profile|career)\s+summary\b/, /^about\s+(you|me|yourself)$/]
    },
    {
      id: 'coverLetter',
      group: 'experience',
      question: 'Cover letter (used when a form has a box for one)',
      type: 'text',
      multiline: true,
      placeholder: 'Dear Hiring Manager, …',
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
        const skills = new Set(((profile && profile.skills) || []).map(key).filter(Boolean));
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
      id: 'currentlyEmployed',
      group: 'experience',
      question: 'Are you currently employed?',
      patterns: [/\bare\s+you\s+currently\s+(employed|working)\b/, /\bcurrently\s+employed\b/, /\bemployment\s+status\b/],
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
      patterns: [/\bbacklogs?\b/, /\barrears?\b/, /\bstanding\s+(arrears|backlogs)\b/]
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
      question: 'Do you have relatives or friends working at the company?',
      patterns: [
        /\b(relatives?|family\s+members?|related\s+to|friends?|spouse)\b.*\b(work|employ|employee|staff)/,
        /\bknow\s+(anyone|someone|any\s+employees?)\b.*\b(work|employ)/
      ],
      choices: yesNo()
    },
    {
      id: 'criminalRecord',
      group: 'background',
      question: 'Have you ever been convicted of a crime / any pending cases?',
      patterns: [/\b(criminal|convicted|conviction|felony|misdemeanou?r|arrested|court\s+cases?)\b/, /\bpending\s+(criminal\s+)?(cases?|charges?|proceedings?)\b/],
      choices: yesNo()
    },
    {
      id: 'nonCompete',
      group: 'background',
      question: 'Are you bound by a non-compete or similar agreement?',
      patterns: [/\bnon-?\s?compete\b/, /\bnon-?\s?solicitation\b/, /\brestrictive\s+covenants?\b/, /\b(agreement|contract)\b.*\b(prevent|restrict|prohibit)\w*\b/],
      choices: yesNo()
    },
    {
      id: 'appliedBefore',
      group: 'background',
      question: 'Have you applied or interviewed here in the last 12 months?',
      patterns: [/\b(previously|already|recently|ever)\s+(applied|interviewed)\b/, /\b(applied|interviewed)\b.*\b(before|previously|past|last\s+\d+\s+months)\b/],
      choices: yesNo()
    },
    {
      id: 'drugTest',
      group: 'background',
      question: 'Are you willing to take a drug test?',
      patterns: [/\bdrug\s+(test|testing|screen\w*)\b/, /\b(substance|alcohol)\s+(test|screen\w*)\b/],
      choices: yesNo()
    },
    {
      id: 'dateOfBirth',
      group: 'background',
      question: 'Date of birth',
      type: 'text',
      placeholder: '15/08/2000',
      patterns: [/\bdate\s+of\s+birth\b/, /\bbirth\s*date\b/, /^dob$/, /\bd\.?o\.?b\.?\b/]
    },
    {
      id: 'parentName',
      group: 'background',
      question: 'Father\'s / guardian\'s name',
      type: 'text',
      placeholder: 'Ramesh Verma',
      patterns: [/\b(father'?s?|guardian'?s?|parent'?s?)\s+(full\s+)?name\b/]
    },
    {
      id: 'backgroundCheck',
      group: 'background',
      question: 'Do you consent to a background check / verification?',
      patterns: [/\bbackground\s+(check|verification|screening|investigation)s?\b/, /\b(bgv|bgc)\b/],
      choices: yesNo()
    },
    {
      id: 'serviceAgreement',
      group: 'background',
      question: 'Are you willing to sign a service agreement / bond?',
      patterns: [/\bservice\s+(agreement|bond)\b/, /\b(sign|signing)\s+an?\s+bond\b/, /\b(employment|service)\s+bond\b/],
      choices: yesNo()
    },

    // ─── Health & self-identification ─────────────
    {
      id: 'accommodation',
      group: 'health',
      question: 'Do you need any accommodation during the hiring process?',
      patterns: [/\baccommodations?\b/, /\breasonable\s+adjustments?\b/],
      choices: yesNo()
    },
    {
      id: 'disability',
      group: 'health',
      question: 'Do you have a disability (visible or invisible)?',
      patterns: [/\bdisabilit(y|ies)\b/, /\bdisabled\b/, /\b(physically|differently)\s+(challenged|abled)\b/, /\bhandicap/, /\bpwd\b/],
      choices: {
        No: ['No', 'No, I do not have a disability', "No, I don't have a disability",
          'No, I do not have a disability and have not had one in the past', 'I do not have a disability', 'Not disabled', 'None'],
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
      choices: yesNo()
    },
    {
      id: 'veteran',
      group: 'health',
      question: 'Veteran status',
      patterns: [/\bveterans?\b/, /\barmed\s+forces\b/, /\bmilitary\s+(service|status)\b/],
      choices: {
        'I am not a veteran': ['I am not a protected veteran', 'I am not a veteran', 'Not a veteran', 'Not a protected veteran', 'No'],
        'I am a protected veteran': ['I identify as one or more of the classifications of protected veteran', 'I am a protected veteran', 'Protected veteran', 'Yes'],
        'Prefer not to say': PREFER_NOT
      }
    },
    {
      id: 'pronouns',
      group: 'health',
      question: 'Pronouns',
      patterns: [/\bpronouns?\b/],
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
      patterns: [/\bmarital\s+status\b/, /\bare\s+you\s+married\b/],
      choices: { Single: ['Single', 'Unmarried', 'Never married'], Married: ['Married'], 'Prefer not to say': PREFER_NOT }
    },
    {
      id: 'gender',
      group: 'health',
      question: 'Gender',
      // Also recognised from its options when the question is only "Please select"
      patterns: [/\bgender\b/, /^sex$/, /^sex\b\s*[(/]/, /\b(male|man)\b.*\b(female|woman)\b/],
      exclude: [/\btransgender\b/, /\bidentity\b.*\bsame\b/],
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
      choices: { No: NO, Yes: YES, 'Prefer not to say': PREFER_NOT }
    },
    {
      id: 'ethnicity',
      group: 'health',
      question: 'Race / ethnicity',
      type: 'text',
      placeholder: 'Asian',
      patterns: [/\brace\b/, /\bracial\b/, /\bethnicity\b/, /\bethnic\s+(group|background|origin)\b/]
    },

    // ─── Agreements ─────────────
    {
      id: 'consent',
      group: 'consent',
      question: 'Tick privacy-notice and terms checkboxes',
      patterns: [
        /\bi\s+(agree|accept|consent|acknowledge|certify|confirm|understand)\b/,
        /\bterms\s+(and|&)\s+conditions\b/,
        /\bprivacy\s+(policy|notice|statement)\b/,
        /\bdata\s+(privacy|protection|processing)\b/,
        /\bconsent\b/,
        /\b(can|do)\s+you\s+(confirm|certify|attest)\b/,
        /\bconfirm\s+that\b.*\b(true|accurate|correct|complete|own\s+work)\b/
      ],
      choices: { Yes: ['Yes', 'I agree', 'I accept', 'I consent', 'Agree', 'Accept', 'I acknowledge', 'Acknowledge', 'I understand'] }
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

  function normalize(text) {
    return String(text || '').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function matches(entry, text) {
    if (entry.patterns && !entry.patterns.some(p => p.test(text))) return false;
    if (entry.all && !entry.all.every(p => p.test(text))) return false;
    if (entry.exclude && entry.exclude.some(p => p.test(text))) return false;
    return !!(entry.patterns || entry.all);
  }

  /**
   * The catalog entry for a question, if it's one of the common ones.
   * @param {string} questionText - The field's question/label
   * @param {string} [contextText] - Question plus option labels (for checkbox/radio groups whose
   *   question is generic, e.g. "Please check one of the boxes below")
   * @returns {Object|null}
   */
  function match(questionText, contextText) {
    const question = normalize(questionText);
    if (question) {
      const entry = CATALOG.find(e => matches(e, question));
      if (entry) return entry;
    }
    const context = normalize(contextText);
    if (context && context !== question) {
      return CATALOG.find(e => e.choices && matches(e, context)) || null;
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
    const none = /^(0|zero|none|nil|no)$/i.test(answer) ? ['0', 'No', 'None', 'Nil'] : [];
    return [...new Set([answer, ...wordings, ...none])];
  }

  /**
   * Find the user's answer for a question.
   *
   * @param {Object} profile
   * @param {string} questionText
   * @param {string} [contextText]
   * @returns {{ entry: Object, answer: string, candidates: string[], derived: boolean }|null}
   *   null when the question isn't a common one; answer '' when the user hasn't answered it yet
   */
  function find(profile, questionText, contextText) {
    const entry = match(questionText, contextText);
    if (!entry) return null;

    const answers = (profile && profile.faq) || {};
    let answer = String(answers[entry.id] ?? '').trim();
    let derived = false;
    let short = false;

    if (!answer && typeof entry.derive === 'function') {
      answer = String(entry.derive(profile, answers, questionText) || '').trim();
      derived = !!answer;
    }
    // Some questions come in too many wordings to ask about; they're answered only when worked out
    if (!answer && entry.askable === false) return null;

    if (answer && entry.list) {
      const part = pickFromList(answer, normalize(questionText));
      // A worked-out first choice says nothing about the second: ask instead
      short = !part && !derived;
      answer = part;
      if (!part) derived = false;
    }

    return { entry, answer, candidates: answer ? candidatesFor(entry, answer) : [], derived, short };
  }

  /**
   * Entries shown in Settings, grouped.
   * @returns {Array<{ group: Object, entries: Object[] }>}
   */
  function groupedForSettings() {
    return GROUPS.map(group => ({
      group,
      entries: CATALOG.filter(e => e.group === group.id && !e.hidden)
    })).filter(g => g.entries.length > 0);
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    CATALOG,
    GROUPS,
    match,
    find,
    candidatesFor,
    pickFromList,
    groupedForSettings
  });
})();
