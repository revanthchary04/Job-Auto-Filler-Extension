/**
 * OriginFill — Intelligent Field Type Detection
 * Decides what profile data a form field expects (from its label, name, id, placeholder and
 * surrounding section) and resolves the matching value from the active profile.
 *
 * All keyword rules use whole-word regular expressions: substring matching made "Ethnicity"
 * look like a city and "Tell us…" look like a phone ("tel") field.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillFieldMapper = (() => {
  'use strict';

  // ─── Field Type → Profile Path Mapping ─────────────────────────

  /**
   * Maps field types to profile data paths. `[0]` is replaced with the entry index for
   * repeating sections (education, work experience, websites).
   */
  const FIELD_TO_PROFILE = Object.freeze({
    // Personal
    'firstName':        'personal.firstName',
    'middleName':       'personal.middleName',
    'lastName':         'personal.lastName',
    'fullName':         'personal.fullName',
    'preferredName':    'personal.preferredName',
    'preferredFullName': 'personal.preferredName',
    'prefix':           'personal.prefix',
    'email':            'personal.email',
    'phone':            'personal.phone',
    'phoneType':        'personal.phoneType',
    'phoneCountryCode': 'personal.phoneCountryCode',
    'address':          'personal.address',
    'streetAddress':    'personal.address',
    'address2':         'personal.address2',
    'fullAddress':      'personal.address',
    'city':             'personal.city',
    'state':            'personal.state',
    'country':          'personal.country',
    'zipCode':          'personal.zipCode',
    'linkedIn':         'personal.linkedIn',
    'github':           'personal.github',
    'portfolio':        'personal.portfolio',
    'website':          'personal.websites[0]',

    // Application questions answered once in settings
    'referralSource':     'application.referralSource',
    'previouslyEmployed': 'application.previouslyEmployed',

    // Education
    'institution':   'education[0].institution',
    'degree':        'education[0].degree',
    'fieldOfStudy':  'education[0].fieldOfStudy',
    'gpa':           'education[0].gpa',
    'eduStartYear':  'education[0].startYear',
    'eduEndYear':    'education[0].endYear',
    'eduLocation':   'education[0].location',
    'eduCity':       'education[0].location',
    'eduState':      'education[0].location',
    'eduCountry':    'education[0].location',
    'eduGraduated':  'education[0].endYear',
    'eduPursuing':   'education[0].endYear',
    'eduMostRecent': 'education[0].endYear',
    'eduHighest':    'education[0].degree',
    'eduPeriod':     'education[0].startYear',
    'eduResult':     'education[0].endYear',

    // Work Experience
    'company':       'workExperience[0].company',
    'jobTitle':      'workExperience[0].jobTitle',
    'workStartDate': 'workExperience[0].startDate',
    'workEndDate':   'workExperience[0].endDate',
    'workLocation':  'workExperience[0].location',
    'workCity':      'workExperience[0].location',
    'workState':     'workExperience[0].location',
    'workCountry':   'workExperience[0].location',
    'workBullets':   'workExperience[0].bullets',
    'isCurrent':     'workExperience[0].isCurrent',
    'workPeriod':    'workExperience[0].startDate',

    // Other
    'skills':        'skills',
    'resume':        'resume'
  });

  /** Field types that belong to a repeating section. */
  const SECTION_OF_FIELD = Object.freeze({
    institution: 'education', degree: 'education', fieldOfStudy: 'education', gpa: 'education',
    eduStartYear: 'education', eduEndYear: 'education', eduEndMonth: 'education', eduLocation: 'education',
    eduCity: 'education', eduState: 'education', eduCountry: 'education', eduGraduated: 'education',
    eduPursuing: 'education', eduMostRecent: 'education', eduHighest: 'education', eduPeriod: 'education', eduResult: 'education',
    moreEducation: 'education', moreWork: 'work',
    company: 'work', jobTitle: 'work', workStartDate: 'work', workEndDate: 'work',
    workLocation: 'work', workCity: 'work', workState: 'work', workCountry: 'work',
    workBullets: 'work', isCurrent: 'work', workPeriod: 'work',
    website: 'website'
  });

  // ─── Keyword → Field Type Detection Rules ─────────────────────

  // Class 10 / 12 exams, asked about separately on Indian forms
  const SCHOOL_EXAM = /\b(10th|12th|ssc|sslc|hsc|intermediate|puc|matric\w*|class\s*(x|xii|10|12)|higher\s+secondary)\b/;
  // Its years and grades aren't your college's
  const HIGH_SCHOOL = /\b(high|secondary)\s+school\b|\bsenior\s+secondary\b/;

  // The free-text box that goes with a list's "Other" choice
  const OTHER_BOX = /\b(other|others|specify|unlisted|not\s+(listed|found|in\s+(the\s+)?list))\b/;

  /** Lists where "Other" / "Not listed" is a fair answer when the real one is missing. */
  const OTHER_FALLBACK_FIELDS = new Set(['institution', 'fieldOfStudy', 'degree', 'referralSource']);

  function allowsOtherOption(fieldType) {
    return OTHER_FALLBACK_FIELDS.has(fieldType);
  }

  // "Please select 'Other' if your school isn't listed" is a tip about the list itself, unlike
  // "If you select Other, enter your college"
  const PICK_OTHER = /\b(select|choose|pick)\s+["'“‘(]*(others?|not\s+(listed|found))\b/;
  const TYPE_IT = /\b(enter|specify|type|write|provide|mention|name|state|fill|you\s+(select|choose|pick))\b/;

  function withoutTips(text) {
    return text.split(/(?<=[.?!])\s+/).filter(sentence => !PICK_OTHER.test(sentence) || TYPE_IT.test(sentence)).join(' ');
  }

  // Somebody else's details: "Emergency contact phone", "Manager's email"
  const OTHER_PERSON = /\b(emergency|references?|referees?|referr(er|al|ed|ing)|manager|supervisor|parents?|guardian|spouse|father|mother|husband|wife|nominee|dependents?|recruiter|interviewer|friend|relatives?|contact\s+person|principal|professor|teacher|colleague|witness|next\s+of\s+kin|ref(?=\.?\s+(contact|name|person|phone|mobile|e-?mail)\b))('?s)?\b/;
  // Places other than where the person lives: "City of birth", "Search jobs by city"
  const OTHER_PLACE = /\b(birth|born|compan(y|ies)|employers?|employment|organi[sz]ation|clients?|schools?|colleges?|university|institut\w*|offices?|branch|work|working|jobs?|roles?|positions?|search|filter|interview|exam(ination)?|test|cent(er|re)|venue|prefer(red|ences?)?|choice|relocat\w*|travel\w*|visit\w*|nearest|wish|willing|like|interested|apply\w*|posting|bank|stud(y|ied|ying)|graduat\w*|degree)\b/;
  const OTHER_EMAIL = /\b(alternat\w*|secondary|other|official|work|office|business|company|employer|schools?|colleges?|university|institut\w*|domain|server|template|campaigns?|marketing|client|subject|newsletters?|alerts?|experience|years)\b/;
  const OTHER_PHONE = /\b(type|extension|ext|fax|alternat\w*|secondary|other|work|office|business|landline|company|employer|schools?|colleges?|university|screen(ing)?|interview|calls?|time|apps?|development|experience|years|support|etiquette|system)\b/;
  // type="tel" is also used for its number keys
  const OTHER_NUMBER = /\b(aadhaa?r|uid|uan|pan|pin|pincode|zip|postal|otp|code|captcha|salary|ctc|pay|wage|rate|amount|age|years?|months?|weeks?|days?|hours?|experience|percent\w*|marks?|score|gpa|cgpa|rank|roll|registration|id|ssn|social\s+security|national|passport|licen[cs]e|account|card|cvv|ifsc|date|dob|birth|notice|quantity|count|number\s+of|how\s+(many|much))\b/;
  const OTHER_ADDRESS = /\b(e-?mail|web|url|ip|wallet|employer|company|schools?|colleges?|university|office|work|previous|former|same|proof)\b/;
  // "Current Address (Country)" wants the country, "Address (street, city, state, zip)" all of it
  const ADDRESS_PART = /\baddress\b\s*[([\-–—:,/]+\s*((current|permanent|your)\s+)?(city|town|district|county|state|province|region|country|zip|postal|post\s*code|pin\s*code)(\s*(\/|or)\s*[a-z]+)?(\s+code)?(\s*[-–—,]?\s*(if|where)\s+(applicable|any))?\s*[)\]]?$/;
  const WHOLE_ADDRESS = /\baddress\b.*\b(city|town)\b.*\b(state|province|zip|pin|pincode|postal|post\s*code|country)\b/;
  // Marks for your studies, not for an entrance test
  const MARKS = '(?:\\b(?:percentages?|percent|aggregate|marks|score)\\b|%)';
  const STUDIES = "\\b(?:ug|pg|(?:(?:post|under)[\\s-]?)?graduat(?:e|ion)|degree|college|university|b\\.?\\s?tech|m\\.?\\s?tech|bachelor'?s?|master'?s?|engineering|diploma|qualification|academics?|education)\\b";
  const OTHER_MARKS = /\b(travel|time|tests?|exams?|entrance|gate|cat|gre|gmat|sat|jee|toefl|ielts|rank|semesters?|sem|cut-?\s?off|backlogs?|arrears?|minimum|min|maximum|max|criteria|eligib\w*|equity|hike|increment|attendance|how|credit|scale|out\s+of)\b/;
  const MONTH_AND_YEAR = /\bmonth\s*(and|&|\/|,)?\s*year\b/;
  const NAME_EXCLUDES = [OTHER_PERSON, /\bpreferred\b/, /\bnick\s*name\b/, /\bphonetic\b/];

  // The university or board behind a college: "Board/University", "Affiliated university"
  const BOARD_OR_UNIVERSITY = /^(name\s+of\s+(the\s+|your\s+)?|your\s+|education(al)?\s+|examin\w+\s+)?(board|(board|university)\s*(\/|or|and|&)\s*(board|university))(\s+name)?\b(?!\s*(\/|or|and|&)?\s*(school|college|institut))|\baffiliat(ed|ing|ion)\b.*\b(university|board)\b|\b(university|board)\s+affiliat\w*|\bawarding\s+(body|university|board|institution)\b/;
  // A time spent somewhere: "Start of course", "Employment ended"
  const STINT = '(?:course|stud(?:y|ies)|program(?:me)?|degree|education|employment|job|work|service)';
  const NOT_GRADUATED = [SCHOOL_EXAM, HIGH_SCHOOL, /\b(when|year|date|month|not|will|expected?|if|where|which|from|at|outside|abroad|accredited)\b/];
  const EMPLOYERS = 'employer|company|organi[sz]ation';
  const SCHOOLS = 'school|college|university|institution|institute';
  const CERTIFICATES = '(?:certifications|certification\\(s\\)|certificates|certificate\\(s\\))';
  const LICENCES = '(?:licen[cs]es?|courses|trainings?|accreditations)';

  /**
   * Ordered rules — first match wins. Patterns run against lower-cased label text (and, with
   * lower confidence, against attribute hints such as name/id split into words).
   * `context` limits a rule to fields inside a given section; `controls` limits it to control
   * kinds ('text', 'choice' for a set of options, 'checkbox'); `several` to fields that take more
   * than one answer; `yesNo` lets it answer yes/no questions; `polar` limits it to a tick box or
   * a Yes and No to pick from; `doubt` marks wordings worth a second look; `words` are ones to
   * expect in its label besides LABEL_WORDS.
   */
  const DETECTION_RULES = [
    // ─── Contact ─────────────
    { fieldType: 'email', patterns: [/\be-?mail\b/],
      exclude: [OTHER_PERSON, OTHER_EMAIL, /\be-?mail\s+(me|us|you)\b/] },
    { fieldType: 'phoneCountryCode', patterns: [/\bcountry\s*(phone|calling|dial(l?ing)?)?\s*code\b/, /\b(phone|dial(l?ing)?|calling)\s*code\b/],
      exclude: [/\b(zip|postal|with|including|include)\b/] },
    { fieldType: 'phoneType', patterns: [/\bphone\s*(device\s*)?type\b/, /\bdevice\s*type\b/, /\btype\s+of\s+phone\b/] },
    { fieldType: 'phoneExtension', patterns: [/\bextension\b/, /\bext\b/], exclude: [/\b(file|browser|chrome|deadline|visa|contract)\b/] },
    { fieldType: 'phone', patterns: [/\b(best|good|preferred)\s+((contact|phone|telephone|mobile|cell)\s+)*number\b.*\b(reach|contact|call|text)\s+you\b/], exclude: [OTHER_PERSON] },
    { fieldType: 'phone', patterns: [/\b(tele)?phone\b/, /\bcellular\b/, /\b(mobile|cell)\s*(number|no|num|contact|#)/, /^(your\s+|primary\s+|personal\s+|current\s+)?(mobile|cell)$/, /\btel\b/, /\bcontact\s*(number|no)\b/],
      exclude: [OTHER_PERSON, OTHER_PHONE] },

    // ─── Name ─────────────
    { fieldType: 'prefix', patterns: [/\bsalutation\b/, /\bhonorific\b/, /\bcourtesy\s+title\b/, /^(name\s+)?prefix$/, /^title\s*[(:-]\s*(mr|mrs|ms|miss|mx|dr)\b/, /^(mr|mrs|ms|miss|mx|dr)\.?(\s*[\/,|]\s*(mr|mrs|ms|miss|mx|dr|prof)\.?)+$/], exclude: NAME_EXCLUDES },
    { fieldType: 'preferredFullName', controls: ['text'], patterns: [/\bpreferred\s+full\s+name\b/, /\bpreferred\s+first\s+(name\s+)?(and|&)\s+last\s+name\b/], exclude: [OTHER_PERSON] },
    { fieldType: 'lastName', patterns: [/\bpreferred\s+(last\s*name|family\s*name|sur\s*name)\b/], exclude: [OTHER_PERSON] },
    { fieldType: 'preferredName', long: true, controls: ['text'], patterns: [/\bname\b.*\byou(\s*['’]d|\s+would)?\s+(prefer|like)\b.*\b(use|called|call|go\s+by|refer)\b/, /\bwhat\s+(should|can|may)\s+we\s+call\s+you\b/, /\bpreferred\s+(first\s+)?name\b/, /\bnick\s*name\b/, /\b(known|goes)\s+(as|by)\b/], exclude: [OTHER_PERSON] },
    { fieldType: 'firstName', patterns: [/\bfirst\s*name\b/, /\bgiven\s*name\b/, /\bfore\s*name\b/, /\bfname\b/], exclude: NAME_EXCLUDES },
    { fieldType: 'middleName', patterns: [/\bmiddle\s*(name|initial)\b/], exclude: NAME_EXCLUDES },
    { fieldType: 'lastName', patterns: [/\blast\s*name\b/, /\bfamily\s*name\b/, /\bsur\s*name\b/, /\blname\b/], exclude: NAME_EXCLUDES },
    { fieldType: 'fullName', patterns: [/\bfull\s*(legal\s*)?name\b/, /\byour\s+name\b/, /\blegal\s+name\b/, /^name$/, /^(candidate|applicant|student)('?s)?\s+name$/, /^name\s+of\s+(the\s+)?(candidate|applicant|student)$/],
      exclude: [...NAME_EXCLUDES, /\b(company|employer|school|college|university|institut\w*|user|file|business|organi[sz]ation|account|display|screen|project|product|job|position|degree|program|course|first|last|middle|client|team|bank|branch|domain|certificat\w*|award|event|city|state|country|street)\b/] },

    // ─── Address ─────────────
    { fieldType: 'address2', patterns: [/\baddress\s*(line)?\s*2\b/, /\b(apt|apartment|suite|unit)\b/],
      exclude: [OTHER_PERSON, /\b(business|tests?|testing|g\s+suite|google|price|organi[sz]ational|experience|years|company|employer)\b/] },
    { fieldType: 'fullAddress', patterns: [/\b(full|complete|entire)\s+((current|present|permanent|residential|postal|mailing|home)\s+)?address\b/, WHOLE_ADDRESS], exclude: [OTHER_PERSON, OTHER_ADDRESS] },
    { fieldType: 'address', excludeLabel: [ADDRESS_PART, WHOLE_ADDRESS], patterns: [/\baddress\s*(line)?\s*1\b/, /\bstreet(\s*address)?\b/, /\b(mailing|home|current|present|residential|permanent|postal|communication|correspondence)\s+address\b/, /\baddress\s+for\s+(communication|correspondence)\b/, /^((what\s+is\s+)?your\s+)?address$/],
      exclude: [OTHER_PERSON, OTHER_ADDRESS] },
    { fieldType: 'currentLocation', words: /^location$/, patterns: [
      /^(current|present|your)\s+location$/,
      /\bwhere\s+(are|do)\s+you\s+((currently|presently)\s+)?(located|based|live|reside|living)\b/,
      /\b(what|which)\s+(location|place)\s+(are|do)\s+you\s+(currently\s+)?(located|based|live|reside|living)\b/,
      /\bwhat\s+is\s+your\s+(current\s+)?(location|city\s+and\s+country)\b/,
      /\b(from\s+)?where\s+(do|will|would)\s+you\s+(intend|plan|like|want|be\s+able)\s+to\s+work\b/,
      /\bcurrent\s+(city\s+and\s+country|place\s+of\s+residence|residential\s+location)\b/,
      /\blocation\s*\(\s*city\s*,\s*(state|country)/
    ] },
    { fieldType: 'currentLocation', patterns: [/\bcity\s*(?:,\s*and|,|\/|&|and)\s*(?:state|province|region|country)\b/], exclude: [OTHER_PERSON, OTHER_PLACE] },
    // Could also mean the place of the job: filled, and marked for a look
    { fieldType: 'currentLocation', labelOnly: true, doubt: /./, patterns: [
      /\bwhere\s+(do|will|would)\s+you\s+(plan\s+on|be|like\s+to\s+be)\s+working\b/,
      /\b(what|which)\s+(city|country|location|place)\b.*\bwill\s+you\s+(be\s+)?work(ing)?\s+(from|in)\b/
    ] },
    // "Employer city", "School country"
    ...[['work', EMPLOYERS], ['edu', SCHOOLS]].flatMap(([entry, whose]) => [['City', 'city|town'], ['State', 'state|province'], ['Country', 'country']]
      .map(([part, words]) => ({ fieldType: entry + part, labelOnly: true, patterns: [new RegExp(`^(?:${whose})(?:'?s)?\\s+(?:${words})(?:\\s*(?:\\/|or)\\s*(?:town|region|province|state))?$`)] }))),
    { fieldType: 'city', patterns: [/\bcity\b/, /\btown\b/, /\bmunicipality\b/, /\bsuburb\b/], exclude: [OTHER_PERSON, OTHER_PLACE] },
    { fieldType: 'zipCode', patterns: [/\bzip\b/, /\bpostal\b/, /\bpost\s*code\b/, /\bpin\s*code\b/, /\bpincode\b/, /^(area\s+|city\s+)?pin(\s+(no|number))?$/],
      exclude: [OTHER_PERSON, OTHER_PLACE, /\b(file|upload|archive)\b/] },
    { fieldType: 'state', patterns: [/\bstate\b/, /\bprovince\b/, /\bprefecture\b/, /^region$/],
      exclude: [OTHER_PERSON, OTHER_PLACE, /\bunited\s+states\b/, /\bstate\s+of\s+(health|mind|the\s+art)\b/, /\bstate\s+of\s+(your|our|this|an?|the)\b(?!.*\b(residen\w*|domicile|address|home)\b)/, /\bplease\s+state\b/,
        /\bstate\s+(the|your|if|whether|any|how|why|what|which|when|reasons?|briefly|clearly|management|machines?)\b/, /\b(licen[cs]\w*|issu\w*|government|bar)\b/] },
    { fieldType: 'country', patterns: [/\bcountry\b/],
      exclude: [OTHER_PERSON, OTHER_PLACE, /\b(code|calling|dial|phone|citizen\w*|national\w*|issu\w*|passport|countries|authori[sz]\w*|eligible|permit\w*|sponsor\w*|visa|right|worked|lived|tax|second|other)\b/] },

    // ─── Links ─────────────
    { fieldType: 'linkedIn', long: true, yesNo: true, patterns: [/\blinked\s*in\b/], exclude: [OTHER_PERSON, /\b(company|learning|experience|years|skills?|premium|used?|using|often|followers|connections)\b/] },
    { fieldType: 'github', long: true, yesNo: true, patterns: [/\bgit\s*hub\b/], exclude: [OTHER_PERSON, /\b(actions|copilot|experience|years|used?|using|often|familiar\w*|commits?)\b/] },
    { fieldType: 'website', yesNo: true, patterns: [/\bportfolio\b/, /\bpersonal\s+(web\s*)?site\b/, /\bweb\s*site\b/, /\bblog\b/, /\bhomepage\b/, /^url$/],
      exclude: [OTHER_PERSON, /\b(company|employer|password|management|manager|experience|years|investment|clients?|hear|heard|schools?|colleges?|university)\b/] },

    // ─── Common application questions ─────────────
    { fieldType: 'referralSource', story: true, patterns: [/\bhow(\s+did|\s*['’]d)\s+you\s+(first\s+)?(hear|learn|find\s+out|(come|get)\s+to\s+know|know\s+about|find\s+(us|this|the))\b/, /\bhow\s+you\s+(first\s+)?(heard|learned|learnt|found)\b/, /\bwhere\s+did\s+you\s+(first\s+)?(hear|find|see|learn)\b/, /\b(which|what)\s+((job|career|online|social)\s+)?(web\s*site|site|platform|board|portal|source|channel)\b.*\b(see|saw|find|found|hear|heard|learn|learned|come\s+across)\b/, /\b(referral|recruitment|candidate|application)\s+source\b/, /^source$/] },
    // In one job or one school: is it the current one?
    { fieldType: 'isCurrent', context: ['work'], polar: true, patterns: [
      /\b(is\s+this|this\s+is)\s+(still\s+)?(your|my|the)\s+(current|present)\s+(job|position|employer|role|company|employment|workplace)\b/,
      /\b(are|do)\s+you\s+(currently|still|presently)\s+(work(ing)?|employed)\s+(here|there|(at|for|in|with)\s+this)\b/,
      /^(i\s+(am\s+)?)?(currently|presently|still)\s+(work(ing)?|employed)(\s+(here|there|(at|for|in|with)\s+(this|the)\s+\w+))?$/,
      /^(my\s+|your\s+)?(current|present)\s+(job|position|employer|employment|role|company|organi[sz]ation)$/,
      /^(present|current(ly)?|ongoing|in\s+progress|till\s+(date|now|present)|to\s+date|until\s+now)$/
    ],
      exclude: [/\b(us|our|group|subsidiar\w*|affiliate\w*)\b/] },
    { fieldType: 'eduMostRecent', context: ['education'], polar: true,
      patterns: [/\b(most\s+recent|latest)\b.*\b(education|school|degree|qualification|institution|college|university|course)\b/, /^(is\s+)?this\s+(is\s+)?(my|your|the)\s+(most\s+recent|latest)\b/] },
    { fieldType: 'eduHighest', context: ['education'], polar: true,
      patterns: [/\bhighest\b.*\b(education|degree|qualification|level)\b/] },
    { fieldType: 'eduPursuing', context: ['education'], polar: true, patterns: [
      /\b(currently|presently|still)\s+(pursuing|studying|stud(y|ied)|enrol+ed|attend(ing)?|undergoing|in\s+(college|school|university|progress)|a\s+student|go(ing)?\s+(here|to)|here)\b/,
      /^(i\s+(am\s+)?)?(pursuing|studying|enrol+ed|attending)(\s+(this|here|now|currently|at\s+present))*$/,
      /^(my\s+|your\s+)?current\s+(education|course|school|college|degree|program(me)?|institution|university)$/,
      /^(present|current(ly)?|ongoing|in\s+progress|till\s+(date|now|present)|to\s+date|until\s+now)$/,
      /\b(course|degree|education|program(me)?|studies)\s+(is\s+)?(still\s+)?(ongoing|in\s+progress)\b/,
      /\b(is\s+this|this\s+is)\s+(still\s+)?(your|my|the)\s+current\s+(course|school|college|degree|education)\b/
    ],
      exclude: [SCHOOL_EXAM] },
    { fieldType: 'eduResult', context: ['education'], labelOnly: true, patterns: [/^((final|exam(ination)?|degree|course)\s+)?results?(\s+status)?$/, /^(course|degree|education|qualification|completion|passing)\s+status$/] },
    // "Add experience: Yes / No" opens the boxes for one more
    ...[['moreWork', '(?:work\\s+)?(?:experiences?|employments?|jobs?|employers?|work\\s+history)'], ['moreEducation', '(?:education(?:al)?(?:\\s+(?:details?|qualifications?))?|qualifications?|degrees?|schools?|colleges?|institut(?:es?|ions?))']]
      .map(([fieldType, what]) => ({ fieldType, polar: true, patterns: [new RegExp(`^(?:(?:do\\s+you\\s+)?(?:want|wish|like)\\s+to\\s+)?add\\s+(?:(?:an|any|one|a|more|another|additional|other|further|previous|next)\\s+)*${what}(?:\\s+details?)?$`), new RegExp(`^(?:do\\s+you\\s+)?(?:have\\s+)?(?:you\\s+)?(?:any\\s+)?(?:more|another|additional|further)\\s+${what}(?:\\s+to\\s+add)?$`),
        new RegExp(`^(?:do\\s+you\\s+)?(?:have\\s+)(?:you\\s+)?(?:any\\s+)?other\\s+${what}(?:\\s+to\\s+add)?$`), new RegExp(`^(?:any\\s+)?other\\s+${what}\\s+to\\s+add$`)] })),
    { fieldType: 'previouslyEmployed', yesNo: true, controls: ['text', 'choice', 'checkbox'], patterns: [
      /\b(previously|formerly|ever|currently|before)\s*,?\s+(been\s+)?(worked|employed|work)\s+(for|at|by)\b/,
      /\bhave\s+you\s+(ever\s+|previously\s+)?been\s+(previously\s+)?employed\s+(by|at|with)\b/,
      /\bhave\s+you\s+(ever|previously)\b.{0,30}\bcurrently\s+working\s+(for|at)\b/,
      /\b(worked|employed)\s+(here|(for|at|by|with)\s+(us|our\b|this\s+(company|organi[sz]ation|firm)|the\s+company))/,
      /\bprevious(ly)?\s+(employee|worker)\b/,
      /\b(current\s+or\s+)?former\s+(employee|worker)\b/
    ],
      exclude: [/\b(for|at|by)\s+(an?|another|any\s+other|other|the\s+(\w+\s+)?government|government)\b/, /\b(competitors?|auditors?|agency|startup|government|remotely|id|number|names?|dates?|when|manager|reason|title|role)\b/] },

    // ─── Education ─────────────
    // "Other college name" / "If others, please specify" boxes belong to the list before them:
    // they're only typed in when that list had no match and "Other" was picked
    { fieldType: 'eduStartYear', patterns: [/\b(year|month|date)\s+of\s+(joining|admission|enrol+ment)\b.*\b(college|school|university|degree|course|graduation)\b/, /\b(college|school|university|degree|course)\b.*\b(year|date)\s+of\s+(joining|admission|enrol+ment)\b/], exclude: [SCHOOL_EXAM, HIGH_SCHOOL] },
    { fieldType: 'institution', patterns: [
      /\b(which|what)\s+(school|university|college|institution|institute)\b.*\b(graduat\w*|attend\w*|stud(y|ied|ying)|go(ne)?\s+to|went\s+to|enrol\w*|are\s+you\s+from)\b/,
      /\bwhere\s+(did|do|are)\s+you\s+(stud(y|ying)|graduate|(go\s+to|attend)\s+(school|college|university)|(get|earn|receive|obtain|complete|do|finish)\s+your\s+(\w+\s+){0,2}(degree|education|graduation|studies))\b/,
      /^(name\s+of\s+)?(the\s+|your\s+)?(school|university|college|institution|institute)\b.*\b(where\s+)?you\s+(\w+\s+)?(graduat\w*|attend\w*|stud(y|ied)|complet\w*|obtain\w*|earn\w*|receiv\w*|got|did)\b/
    ],
      exclude: [OTHER_PERSON, SCHOOL_EXAM, HIGH_SCHOOL, /\b(abroad|exchange|years?|dates?|when|major|subject|city|state|country)\b/], excludeLabel: [OTHER_BOX] },
    { fieldType: 'institution', patterns: [/\b(school|university|college|institution|institute)\b/],
      exclude: [OTHER_PERSON, SCHOOL_EXAM, /\b(high|secondary|primary|elementary|middle|junior|senior)\s+school\b/, /\bschool\s+district\b/, /\bdegree\b/, /\bmajor\b/,
        /\b(roll|enrol\w*|registration|student|id|number|code|address|e-?mail|phone|city|state|country|url|website|year|date|month|percentage|marks|score|rank|tier|type|fees?|dean|placement|clubs?|activit\w*|projects?|achievements?|joining|admission|from|recruit\w*|hiring|visit\w*|c?gpa|grades?|average|result|major|subject)\b/], excludeLabel: [OTHER_BOX] },
    // Who gives the degree, beside a box for the college: see asksForBoard
    { fieldType: 'institution', context: ['education'], labelOnly: true, patterns: [BOARD_OR_UNIVERSITY], exclude: [SCHOOL_EXAM, /\b(roll|registration|number|marks|percentage|year|date)\b/] },
    { fieldType: 'fieldOfStudy', patterns: [
      /\bwhat\s+(did|do|are|were)\s+you\s+(currently\s+)?(study(ing)?|major(ing)?\s+in|speciali[sz](e|ing)\s+in|graduate\s+in)\b/,
      /\bwhat\s+(is|was)\s+your\s+(\w+\s+)?degree\s+in$/, /^degree\s+in$/,
      /\b(what|which)\s+(subjects?|field)\b.*\b(degree|stud(y|ied|ying)|major(ed)?|graduat\w*)\b/
    ],
      exclude: [SCHOOL_EXAM, HIGH_SCHOOL, /\b(second|minor)\b/] },
    { fieldType: 'degree', patterns: [/^name\s+of\s+(the\s+|your\s+)?(degree|qualification)\b/], exclude: [SCHOOL_EXAM, /\b(school|college|university|institut\w*|subject|major)\b/] },
    { fieldType: 'degree', patterns: [/\bdegree\b/, /\blevel\s+of\s+education\b/, /\beducation(al)?\s+level\b/, /\bhighest\s+(level\s+of\s+)?education\b/, /\bqualification\b/, /^(course|program(me)?)(\s+(name|type|pursued|completed))?$/],
      // "Degree Subject/Major" asks for the subject, not the degree
      exclude: [SCHOOL_EXAM, /^(post-?\s?)?(senior\s+)?(high|secondary)\s+school\b/, /\bdegree\s+(to\s+which|of\s+(?!stud|education|bachelor|master))/, /\b(subject|major|field|speciali[sz]ation|branch|stream|discipline)\b/,
        /\b(percent\w*|marks?|score|grade|gpa|cgpa|year|date|month|certificate|class|number|status|classification|duration|result|other|second|additional|minimum|required|how)\b/], excludeLabel: [OTHER_BOX] },
    { fieldType: 'fieldOfStudy', patterns: [/\bmajor\b/, /\bfield\s+of\s+study\b/, /\barea\s+of\s+(study|concentration)\b/, /\bconcentration\b/, /\bdiscipline\b/, /\bspeciali[sz]ation\b/, /\b(course|program(me)?)\s+of\s+study\b/, /\bbranch\b/, /\bstream\b/, /\b(degree|main)\s+subject\b/, /\bsubject\s+of\s+study\b/],
      exclude: [SCHOOL_EXAM, /\b(bank|ifsc|office|micr|location|join|video|live|music|git|second|minor)\b/, /\bmajor\s+(?!subject|name|field|area|branch|speciali|stream|discipline|in\b|of\b|or\b|and\b|at\b)[a-z]/], excludeLabel: [OTHER_BOX] },
    // School-leaving exams (10th, 12th) are Common Questions, not your degree
    { fieldType: 'gpa', patterns: [/\bgpa\b/, /\bcgpa\b/, /\bgrade\s+point\b/, /\bgrade\s+average\b/, /\boverall\s+result\b/], exclude: [SCHOOL_EXAM, HIGH_SCHOOL, /\b(scale|maximum|minimum|out\s+of|cut-?\s?off)\b/] },
    // As a percentage. "8.6" doesn't answer these, see OriginFillFormats.wrongScale
    { fieldType: 'gpa', patterns: [new RegExp(`${MARKS}.*${STUDIES}`), new RegExp(`${STUDIES}.*${MARKS}`), /^(aggregate|overall|total)\s+percentage\b/, /^(aggregate|overall)\s+marks\b/, /^total\s+marks\s*(%|\(%\)|obtained|secured|scored)/], exclude: [SCHOOL_EXAM, HIGH_SCHOOL, OTHER_MARKS] },
    { fieldType: 'gpa', context: ['education'], patterns: [/^(final\s+)?(percentage|marks|aggregate)(\s*(%|\(%\)|obtained|secured|scored|marks|percentage))*$/,
      /^(?:(?:final|overall|total|average|aggregate)\s+)?(?:%|percent(?:age)?)\s*(?:of\s+)?(?:marks|score|aggregate)?(?:\s+(?:obtained|secured|scored|achieved))?$/,
      /^(?:%|percent(?:age)?|marks|score)\s*(?:\/|or|&|and)\s*(?:grade|class|division|score|marks|%|percent(?:age)?)$/, /^(?:grade|class|division|score)\s*(?:\/|or|&|and)\s*(?:marks|%|percent(?:age)?)$/] },
    // The columns of a table of exams
    { fieldType: 'degree', context: ['education'], labelOnly: true, patterns: [/^(?:name\s+of\s+(?:the\s+)?)?(?:exam(?:ination)?s?|course|degree|qualification)(?:\s*(?:\/|,|or|&|and)\s*(?:degree|course|class|exam(?:ination)?|qualification|diploma|certificate))*(?:\s+(?:name|passed|completed|attended|obtained))?$/] },
    { fieldType: 'fieldOfStudy', context: ['education'], labelOnly: true, doubt: /./, patterns: [/^(?:(?:main|major|principal|core|special|elective)\s+)?subjects?(?:\s+(?:studied|taken|offered))?$/] },
    { fieldType: 'institution', context: ['education'], labelOnly: true, doubt: /./, patterns: [
      /^name\s*(?:and|&|,|\/|with)\s*(?:full\s+)?(?:address|location|place|city)\s+of\s+(?:the\s+)?(?:school|college|university|institut(?:e|ion))(?:\s*(?:\/|or|,)\s*(?:school|college|university|institut(?:e|ion)))*$/,
      /^(?:name\s+of\s+(?:the\s+)?)?(?:school|college|university|institut(?:e|ion))(?:\s*(?:\/|or|,)\s*(?:school|college|university|institut(?:e|ion)))*(?:\s+name)?\s*(?:and|&|,|with)\s*(?:its\s+|full\s+)?(?:address|location|place|city)$/] },
    { fieldType: 'eduEndMonth', patterns: [/\bmonth\s+of\s+(graduation|passing|completion)\b/, /\b(graduation|passing|completion)\s+month\b/], exclude: [SCHOOL_EXAM, HIGH_SCHOOL, MONTH_AND_YEAR] },
    { fieldType: 'eduEndYear', labelOnly: true, patterns: [/^((passing|pass(ed)?\s?-?out|graduati(on|ng))\s+)?batch(\s+year)?$/, /^year\s+of\s+batch$/], exclude: [SCHOOL_EXAM, HIGH_SCHOOL] },
    { fieldType: 'eduEndYear', patterns: [/^graduation$/, /\b(what|which)\s+year\b.*\b(you\s+(\w+\s+){0,2}graduat(e|ed|ing)|your\s+graduation)\b/, /\bgraduating\s+(year|class)\b/, /\bgraduation\s*(date|year)\b/, /\b(graduation|passing|completion)\s+month\s*(and|&|\/|,)\s*year\b/, /\bmonth\s*(and|&|\/|,)\s*year\s+of\s+(graduation|passing|completion)\b/, /\bwhen\s+(did|do|will|are)\s+you\s+(\w+\s+){0,3}graduat(e|ing)\b/, /\bwhen\s+(did|do|will)\s+you\s+(\w+\s+){0,2}(finish|complete|obtain|receive|get|earn)\s+(\w+\s+){0,3}(degree|studies|education|graduation)\b/, /\bexpected\s+graduation\b/, /\b(year|date)\s+of\s+(graduation|passing|completion)\b/, /\b(passing|passed\s+out|completion)\s+year\b/],
      exclude: [SCHOOL_EXAM, HIGH_SCHOOL, /\b(percent\w*|marks?|score|cgpa|gpa|project|course|certificat\w*)\b/] },

    { fieldType: 'eduGraduated', context: ['education'], controls: ['checkbox', 'choice'],
      patterns: [/^(i\s+(have\s+)?)?graduated\b.{0,40}$/, /\b(degree|diploma)\s+(completed|received|earned|obtained|conferred|awarded)\b/, /\b(completed|received|earned|obtained)\s+(this|the|your|my|a)\s+(degree|diploma)\b/],
      exclude: NOT_GRADUATED },
    { fieldType: 'eduGraduated', context: ['education'], yesNo: true,
      patterns: [/\b(did|have)\s+you\s+(already\s+)?graduated?\b/, /\b(did|have)\s+you\s+(completed?|received?|earn(ed)?|obtain(ed)?|finish(ed)?)\s+(this|the|your|a)\s+(degree|diploma|course|program(me)?)\b/],
      exclude: NOT_GRADUATED },

    // ─── Dates (meaning depends on the section) ─────────────
    { fieldType: 'startDate', context: ['work', 'education'],
      patterns: [/^(from|since|start(ed)?|join(ed|ing)|enrol+ed|admitted|admission)(\s+(on|in|from))?$/, /\b(start|from|begin(ning)?|joining|admission|commencement|entry|enrol+(ment|ed))\s*(date|year|month)\b/, /\bfirst\s+year\s+attended\b/,
        /\b(date|year|month)\s+(started|joined|from$|of\s+(joining|starting|start|admission|entry|commencement|enrol+ment))/, new RegExp(`\\b(start|beginning|commencement)\\s+of\\s+(the\\s+|your\\s+)?${STINT}\\b`), new RegExp(`^(\\w+\\s+){0,3}${STINT}\\s+(start(ed|s)?|from|since|commence(d|ment))$`), /\b(worked|working|studied|employed|attended)\s+(here\s+)?(from|since)\b/],
      exclude: [SCHOOL_EXAM, HIGH_SCHOOL, /\b(availab\w*|desired|earliest|expected|preferred|possible|anticipated|proposed|soonest|when|like\s+to)\b/] },
    { fieldType: 'startDate', context: ['work', 'education'], labelOnly: true, patterns: [/^(?:period|duration|service|tenure|employment|employed|worked|studied|attended)\s*(?:\(\s*|[:–-]\s*)?(?:from|start)(?:\s+date)?\s*\)?$/, /^d\.?\s?o\.?\s?j\.?$/] },
    { fieldType: 'endDate', context: ['work', 'education'], labelOnly: true, patterns: [/^(?:period|duration|service|tenure|employment|employed|worked|studied|attended)\s*(?:\(\s*|[:–-]\s*)?(?:to|till|until|end)(?:\s+date)?\s*\)?$/, /^d\.?\s?o\.?\s?[lr]\.?$/] },
    { fieldType: 'endDate', context: ['work', 'education'],
      patterns: [/^(to|until|till|up\s*to|end(ed)?|left|relieved|passing|passed(\s+out)?|completed|completion|leaving|relieving)(\s+(on|in))?$/, /\b(end|to|until|till|finish(ing)?|completion|leaving|relieving|exit|separation|passing)\s*(date|year|month)\b/, /\blast\s+year\s+attended\b/, /\blast\s+(working\s+)?(day|date)(\s+(of\s+work(ing)?|worked|at\s+work))?$/,
        /\b(date|year|month)\s+(ended|to$|left|relieved|completed|of\s+(leaving|relieving|exit|separation|completion|finishing|passing))/, new RegExp(`\\b(end|completion)\\s+of\\s+(the\\s+|your\\s+)?${STINT}\\b`), new RegExp(`^(\\w+\\s+){0,3}${STINT}\\s+(end(ed|s)?|until|till|completion|completed)$`), /\b(worked|studied|employed|attended)\s+(here\s+)?(to|till|until|up\s*to)\b/],
      exclude: [SCHOOL_EXAM, HIGH_SCHOOL] },
    // "Employment Period" with "From" and "To" under it
    ...[['workStartDate', 'employment|work(?:ing)?|job|service', '(?:from|start)'], ['workEndDate', 'employment|work(?:ing)?|job|service', '(?:to|till|until|end)'],
      ['eduStartYear', 'course|education|stud(?:y|ies)|academic|degree', '(?:from|start)'], ['eduEndYear', 'course|education|stud(?:y|ies)|academic|degree', '(?:to|till|until|end)']]
      .map(([fieldType, what, end]) => ({ fieldType, labelOnly: true, patterns: [new RegExp(`^(?:${what})\\s+(?:period|duration|dates?|tenure|term|session)\\W+${end}(?:\\s+(?:date|month|year))?$`)] })),

    // ─── Work Experience ─────────────
    { fieldType: 'jobTitle', patterns: [/\bjob\s+title\b/, /\bposition\s+title\b/, /\bdesignation\b/, /\b(current|present|previous|last|latest|(most\s+)?recent|former)\s+(job\s+|work\s+)?(title|role|position)\b/,
      /^(your\s+)?(position|role|title)\s+(held\s+)?(at|in|with)\s+(your\s+|the\s+)?(current|present|last|previous|(most\s+)?recent)\b/],
      exclude: [OTHER_PERSON, /\b(applied|applying|desired|interested|preferred|target|keywords?|search|why|leav\w*|responsib\w*|describe|start\w*|end|ended|dates?|years?|months?|duration|tenure|since|long|salary|location)\b/] },
    { fieldType: 'jobTitle', context: ['work'], words: /^(?:post|rank)$/, patterns: [/^(title|position|role)$/, /^(?:job\s+)?(?:title|position|role|post)s?(?:\s*(?:\/|or|&|and)\s*(?:job\s+)?(?:title|position|role|post|rank)s?)*$/] },
    { fieldType: 'jobTitle', labelOnly: true, words: /^(?:held|post|rank|s)$/, patterns: [/^(?:name\s+of\s+(?:the\s+)?)?(?:job\s+)?(?:title|position|role|post|designation|rank)(?:\(s\)|s)?(?:\s*(?:\/|or|&|and)\s*(?:title|position|role|post|designation|rank)s?)*\s+(?:last\s+)?held$/] },
    { fieldType: 'jobTitle', labelOnly: true, patterns: [/^(your\s+)?(current\s+|present\s+)?(occupation|profession)(\s*\/\s*(job\s+)?(title|designation|position|role))?$/, /^((job\s+)?title|designation|position|role)\s*\/\s*(occupation|profession)$/] },
    { fieldType: 'company', patterns: [/\bwho\s+(do|are|did)\s+you\s+((currently|presently|last)\s+)?(work(ing)?\s+(for|with)|employed\s+(by|with))\b/,
      /^where\s+(do|are)\s+you\s+((currently|presently)\s+(work(ing)?|employed)|(work(ing)?|employed)\s+(currently|now|at\s+present))$/], exclude: [OTHER_PERSON] },
    { fieldType: 'company', patterns: [/\b(company|employer|organi[sz]ation)(\s+name)?\b/],
      exclude: [OTHER_PERSON, /\b(size|type|industry|web\s*site|linked\s*in|url|phone|address|e-?mail|location|city|state|country|description|about|our|this|hear|know|interest\w*|join\w*|why|policy|policies|values|culture|client|registration|number|gst|vat|turnover|revenue|dream|target|other|subsidiar\w*|leav\w*|reason|contact|may\s+we|start\w*|end\w*|from|to|date|years?|skills?|chart|structure)\b/] },
    { fieldType: 'company', context: ['work'], labelOnly: true, doubt: /./, patterns: [
      /^name\s*(?:and|&|,|\/|with)\s*(?:full\s+)?(?:address|location|place|city)\s+of\s+(?:the\s+)?(?:company|employer|organi[sz]ation|firm)$/,
      /^(?:name\s+of\s+(?:the\s+)?)?(?:company|employer|organi[sz]ation|firm)(?:['’]?s)?(?:\s+name)?\s*(?:and|&|,|with)\s*(?:its\s+|full\s+)?(?:address|location|place|city)$/] },
    { fieldType: 'workLocation', context: ['work'], words: /^(location|posting)$/, patterns: [/^location$/, /\b(job|work|office|company)\s+location\b/, /^place\s+of\s+(?:work|posting|employment)$/] },
    { fieldType: 'eduLocation', context: ['education'], words: /^location$/, patterns: [/^location$/, /\b(school|college|university|institut\w*)\s+location\b/, /^place\s+of\s+study$/] },
    { fieldType: 'isCurrent', context: ['work'], controls: ['checkbox'],
      patterns: [/\bcurrent(ly)?\s+(work|working|employed)\b/, /\bi\s+(currently|still)\s+work\b/, /\bcurrent\s+(job|position|employer|role|company|organi[sz]ation)\b/, /\bpresent\b/, /\bstill\s+(work|employed)\b/] },
    { fieldType: 'workBullets', context: ['work'], story: true, words: /^(roles|description|responsibilit(y|ies)|duties|accomplishments?|achievements?|summary)$/,
      patterns: [/\bdescription\b/, /\bresponsibilit(y|ies)\b/, /\bduties\b/, /\baccomplishments?\b/, /\bachievements?\b/, /\bsummary\b/] },

    // ─── Certifications ─────────────
    { fieldType: 'certifications', controls: ['text'], labelOnly: true, patterns: [
      new RegExp(`^(?:please\\s+)?(?:(?:list|mention|enter|provide|add|specify|share)\\s+)?(?:(?:your|any|all|other|relevant|professional|technical|additional|industry|key|current)\\s+)*(?:${LICENCES}\\s*(?:,|\\/|&|and|or)\\s*)?${CERTIFICATES}(?:\\s*(?:,|\\/|&|and|or)\\s*${LICENCES})?(?:\\s+(?:you\\s+(?:have|hold|possess)|held|obtained|earned|completed|if\\s+any))*$`),
      new RegExp(`^(?:what|which)\\s+(?:\\w+\\s+){0,2}${CERTIFICATES}\\s+(?:do\\s+you\\s+(?:currently\\s+)?(?:have|hold|possess)|have\\s+you\\s+(?:earned|obtained|completed))\\b`)
    ] },

    // ─── Skills ─────────────
    { fieldType: 'skills', patterns: [/\bskills?\b/, /\bskill\s*sets?\b/],
      exclude: [/\b(years?|levels?|rat(e|ing)|describe|how|required|needed|preferred|this\s+(job|role|position)|communication|english|languages?|speaking|writing|written|verbal|leadership|interpersonal|analytical|soft|presentation|people|management|typing|proficien\w*|test|assessment|other|new|gap|learn\w*|improve|develop)\b/] },
    // "Which of these programming languages do you know?" with boxes to tick
    { fieldType: 'skills', several: true, patterns: [
      /\b(which|what|select|choose|tick|check|mark)\b.*\b(skills?|technolog(y|ies)|(programming|coding|scripting)\s+languages?|tools?|frameworks?|databases?|tech\s+stack|software)\b.*\b(know|known|used?|using|familiar|experienced?|proficient|work(ed)?|comfortable|hands-?on|have)\b/,
      /\bwhich\s+of\s+(these|the\s+following)\b.*\b(know|used?|familiar|experienced?|proficient|work(ed)?\s+with|comfortable)\b/,
      /^(your\s+|known\s+)?(programming|coding|scripting)\s+languages?(\s+known)?$/, /^(technologies|tech\s+stack)$/
    ],
      exclude: [/\b(learn|like|interested|want|prefer\w*|hear|heard|benefits?|locations?|shifts?|speak|spoken|how\s+(many|long|often))\b/] }
  ];

  /** Field types that only make sense for short labels; long labels are usually questions. */
  const QUESTION_FIELD_TYPES = new Set(['referralSource', 'previouslyEmployed', 'eduGraduated', 'eduPursuing', 'eduMostRecent', 'eduHighest']);
  const MAX_DATA_LABEL_LENGTH = 70;

  // Inside a job or a school entry these are the employer's or the school's
  const ENTRY_VERSION = Object.freeze({
    work: { city: 'workCity', state: 'workState', country: 'workCountry', currentLocation: 'workLocation', eduLocation: 'workLocation', institution: null, email: null, phone: null, phoneCountryCode: null, address: null, address2: null, zipCode: null, website: null, fullAddress: null },
    education: { city: 'eduCity', state: 'eduState', country: 'eduCountry', currentLocation: 'eduLocation', workLocation: 'eduLocation', email: null, phone: null, phoneCountryCode: null, address: null, address2: null, zipCode: null, website: null, fullAddress: null }
  });

  // Words expected around a data label. A label with others ("Degree equivalency") is still
  // filled when a rule fits, but marked for a look
  const LABEL_WORDS = new Set(('a an the of your you my our i in at to for from and or with by on as per is are was do did does have what which where who please kindly enter select ' +
    'choose provide type add give mention specify fill write list all any one no num number details detail information info field full complete current currently ' +
    'present permanent residential residence reside resident live living located based home mailing personal primary main best valid id proof passport aadhaar aadhar pan card resume cv ' +
    'profile link links url page site web account handle username public professional social media reach contact us we can should be will this that required optional mandatory applicable ' +
    'available if e g eg ie ex example format name names first last middle given family surname fore initial initials preferred nick known legal suffix prefix candidate applicant ' +
    'student s phone telephone mobile cell cellular tel whatsapp device country code area region dial calling extension ext international national street apt apartment suite unit house ' +
    'flat building city town state province county district territory zip postal post pin pincode postcode address line locality landmark mail email highest level education educational ' +
    'qualification degree course program programme school university college institute institution attended studied completed earned obtained received awarded pursued pursuing recent ' +
    'most latest previous prior former past presently percentage percent marks secured scored score studying went go graduated graduating graduation graduate undergraduate ug pg postgraduate bachelor bachelors master masters study major specialization specialisation branch ' +
    'stream discipline concentration subject engineering gpa cgpa grade point average overall result cumulative aggregate year years month date passing passed completion expected anticipated ' +
    'start started end ended begin finish left joined joining enrolled admission admitted commencement relieving relieved leaving till until since worked here there now still ongoing day department board ' +
    'communication correspondence job title position designation role company employer organization organisation work working experience ' +
    'employment certifications certification certificates certificate licenses licences courses training skills skill key technical top core relevant tools technologies sets set linkedin linked github git hub portfolio website blog homepage online when more other than ' +
    'choices label input text').split(' '));

  /** @param {RegExp} [own] - Words the rule for this kind of field knows */
  function hasUnfamiliarWords(text, own) {
    return (text.match(/[a-z]+/g) || []).some(word => !LABEL_WORDS.has(word) && !(own && own.test(word)));
  }

  // ─── Sensitive Question Detection Rules ───────────────────────

  /**
   * Questions OriginFill never answers on its own: legal status, self-identification, pay,
   * free-text essays and agreements. Users can still answer them via Saved Answers.
   */
  const SENSITIVE_RULES = [
    { reason: 'Work authorization / visa', patterns: [/\bauthori[sz](ed|ation)\b.*\bwork\b/, /\bwork\s+(authori[sz]ation|permit|visa)\b/, /\blegally\s+(authori[sz]ed|eligible|able|entitled)\b/, /\beligib(le|ility)\s+to\s+work\b/, /\bsponsor(ship)?\b/, /\bvisa\b/, /\bimmigration\b/, /\bcitizen(ship)?\b/, /\bright\s+to\s+work\b/] },
    { reason: 'Background check', patterns: [/\bcriminal\b/, /\bconvict(ed|ion)\b/, /\bfelony\b/, /\bmisdemeanou?r\b/, /\bbackground\s+check\b/] },
    { reason: 'Voluntary self-identification', patterns: [/\bdisabilit(y|ies)\b/, /\bdisabled\b/, /\baccommodations?\b/, /\bveteran\b/, /\bmilitary\b/, /\barmed\s+forces\b/, /\bgender\b/, /\bsex\b/, /\bsexual\s+orientation\b/, /\bpronouns?\b/, /\btransgender\b/, /\brace\b(?!\s+(condition|car|day|time|course|track)s?\b)/, /\bracial\b/, /\bethnic(ity)?\b/, /\bhispanic\b/, /\blatin[oax]\b/, /\bmarital\b/, /\breligio(n|us)\b/] },
    { reason: 'Personal identifiers', patterns: [/\bdate\s+of\s+birth\b/, /\bbirth\s*date\b/, /\bage\b/, /\bsocial\s+security\b/, /\bssn\b/, /\bnational\s+(id|insurance)\b/, /\bpassport\b/, /\baadhaa?r\b/, /\bpan\s+(card|number|no)\b/, /\buan\s+(number|no)\b/, /\bvoter\s+id\b/, /\btax\s+id\b/, /\bdriver'?s?\s+licen[cs]e\b/] },
    { reason: 'Health', patterns: [/\b(illness|illnesses|surgery|surgeries|accident|hospitali[sz](ed|ation))\b/, /\bmedical\s+(conditions?|history|issues?|problems?)\b/, /\bhealth\s+(conditions?|issues?|problems?)\b/, /\bpregnan/] },
    { reason: 'Compensation', patterns: [/\bsalary\b/, /\bcompensation\b/, /\bpay\s+(expectation|rate|range)\b/, /\bexpected\s+(pay|ctc)\b/, /\bctc\b/, /\bwages?\b/] },
    { reason: 'Availability & relocation', patterns: [/\brelocat(e|ion)\b/, /\bnotice\s+period\b/, /\bwhen\s+can\s+you\s+start\b/, /\bavailab(le|ility)\s+to\s+start\b/, /\bwilling\s+to\s+(travel|work)\b/] },
    { reason: 'Agreement / consent', patterns: [/\bi\s+(agree|certify|acknowledge|consent|understand|attest|accept)\b/, /\bterms\s+(and|&)\s+conditions\b/, /\bprivacy\s+(policy|notice|statement)\b/, /\bagreement\b/, /\bconsent\b/] },
    { reason: 'Open-ended question', patterns: [/\bwhy\s+(do|are|would|should|did)\b/, /\btell\s+us\b(?!\s+how\s+you\s+(first\s+)?(heard|found|learn\w*|came|got|know|knew)\b)/, /\bcover\s+letter\b/, /\badditional\s+information\b/] },
    { reason: 'Experience question', patterns: [/\byears\s+of\s+(professional\s+|relevant\s+|work\s+)?experience\b/, /\bhow\s+many\s+years\b/] },
    { reason: 'Relationships', patterns: [/\brelatives?\b/, /\bfamily\s+members?\b/, /\bnon-?compete\b/, /\bconflicts?\s+of\s+interest\b/] }
  ];

  const OPEN_ENDED_PATTERN = /\b(why|describe|explain|tell\s+us|what\s+makes|how\s+would|share)\b/;

  // ─── Value Aliases (for dropdown matching) ─────────────────────

  const COUNTRY_ALIASES = Object.freeze({
    'united states of america': ['United States of America', 'United States', 'USA', 'US'],
    'united kingdom': ['United Kingdom', 'UK', 'Great Britain', 'United Kingdom of Great Britain and Northern Ireland'],
    'united arab emirates': ['United Arab Emirates', 'UAE'],
    'south korea': ['Korea, Republic of', 'Republic of Korea', 'South Korea', 'Korea'],
    'russia': ['Russian Federation', 'Russia'],
    'vietnam': ['Viet Nam', 'Vietnam'],
    'czech republic': ['Czechia', 'Czech Republic'],
    'netherlands': ['Netherlands', 'The Netherlands', 'Holland'],
    'turkey': ['Türkiye', 'Turkey'],
    'iran': ['Iran, Islamic Republic of', 'Iran'],
    'taiwan': ['Taiwan', 'Taiwan, Province of China']
  });

  const COUNTRY_SHORTHANDS = Object.freeze({
    'us': 'united states of america', 'usa': 'united states of america', 'u.s.': 'united states of america',
    'u.s.a.': 'united states of america', 'united states': 'united states of america', 'america': 'united states of america',
    'uk': 'united kingdom', 'u.k.': 'united kingdom', 'great britain': 'united kingdom', 'britain': 'united kingdom', 'england': 'united kingdom',
    'uae': 'united arab emirates', 'korea': 'south korea', 'republic of korea': 'south korea',
    'russian federation': 'russia', 'viet nam': 'vietnam', 'czechia': 'czech republic', 'holland': 'netherlands',
    'the netherlands': 'netherlands', 'türkiye': 'turkey', 'turkiye': 'turkey'
  });

  /** Calling codes for the countries applicants most often live in (phone pickers without a code). */
  const DIAL_CODES = Object.freeze({
    'india': '91', 'united states of america': '1', 'canada': '1', 'united kingdom': '44', 'australia': '61',
    'germany': '49', 'france': '33', 'netherlands': '31', 'ireland': '353', 'singapore': '65',
    'united arab emirates': '971', 'saudi arabia': '966', 'qatar': '974', 'new zealand': '64', 'japan': '81',
    'china': '86', 'south korea': '82', 'spain': '34', 'italy': '39', 'switzerland': '41', 'sweden': '46',
    'poland': '48', 'brazil': '55', 'mexico': '52', 'south africa': '27', 'nigeria': '234', 'kenya': '254',
    'pakistan': '92', 'bangladesh': '880', 'sri lanka': '94', 'nepal': '977', 'philippines': '63',
    'malaysia': '60', 'indonesia': '62', 'vietnam': '84', 'israel': '972'
  });

  /**
   * The calling code for a country name ("India" → "91", "USA" → "1"), or ''.
   * @param {string} country
   * @returns {string}
   */
  function dialCodeForCountry(country) {
    const lower = String(country || '').trim().toLowerCase();
    return DIAL_CODES[COUNTRY_SHORTHANDS[lower] || lower] || '';
  }

  const REGION_NAMES = Object.freeze({
    // United States
    AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
    CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
    HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
    LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
    MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
    NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
    OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', PR: 'Puerto Rico', RI: 'Rhode Island',
    SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
    VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
    // Canada
    AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador',
    NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island',
    QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon'
  });

  const DEGREE_ALIASES = Object.freeze([
    // Specific Indian degrees first: their own name, then the level lists use
    { test: /\b(b\.?\s?tech|b\.?\s?e\.?|bachelor\s+of\s+(technology|engineering))(?![a-z])/i, aliases: ['B.Tech', 'B.Tech.', 'BTech', 'B.E.', 'BE', 'B.Tech/B.E.', 'B.E./B.Tech', 'B.Tech / B.E', 'Bachelor of Technology', 'Bachelor of Engineering', "Bachelor's Degree", 'Bachelors', 'Bachelor', 'Graduation', 'Undergraduate', 'UG'] },
    { test: /\b(m\.?\s?tech|m\.?\s?e\.?|master\s+of\s+(technology|engineering))(?![a-z])/i, aliases: ['M.Tech', 'M.Tech.', 'MTech', 'M.E.', 'ME', 'M.Tech/M.E.', 'M.E./M.Tech', 'Master of Technology', 'Master of Engineering', "Master's Degree", 'Masters', 'Post Graduation', 'Post Graduate', 'Postgraduate', 'PG'] },
    { test: /\b(mca|master\s+of\s+computer\s+applications?)\b/i, aliases: ['MCA', 'Master of Computer Applications', "Master's Degree", 'Masters', 'Post Graduation', 'PG'] },
    { test: /\b(bca|bachelor\s+of\s+computer\s+applications?)\b/i, aliases: ['BCA', 'Bachelor of Computer Applications', "Bachelor's Degree", 'Bachelors', 'Graduation', 'UG'] },
    { test: /\b(b\.?\s?com|bachelor\s+of\s+commerce)\b/i, aliases: ['B.Com', 'BCom', 'Bachelor of Commerce', "Bachelor's Degree", 'Bachelors', 'Graduation', 'UG'] },
    { test: /\b(m\.?\s?com|master\s+of\s+commerce)\b/i, aliases: ['M.Com', 'MCom', 'Master of Commerce', "Master's Degree", 'Masters', 'Post Graduation', 'PG'] },
    { test: /\b(bba|bachelor\s+of\s+business\s+administration)\b/i, aliases: ['BBA', 'Bachelor of Business Administration', "Bachelor's Degree", 'Bachelors', 'Graduation', 'UG'] },
    { test: /(?<!high\s+school\s+)\bdiploma\b|\bpolytechnic\b/i, aliases: ['Diploma', 'Polytechnic Diploma', 'Diploma in Engineering'] },
    { test: /\b(intermediate|hsc|12th|class\s+xii|higher\s+secondary)\b/i, aliases: ['12th', 'Class XII', 'Intermediate', 'HSC', 'Higher Secondary', 'High School Diploma', 'High School'] },
    { test: /\b(ssc|10th|class\s+x|matriculation)\b/i, aliases: ['10th', 'Class X', 'SSC', 'Matriculation', 'Secondary School'] },
    { test: /\b(high\s+school|secondary|ged|12th)\b/i, aliases: ['High School Diploma', 'High School', 'High School or equivalent', 'GED', 'Secondary School'] },
    { test: /\bassociate/i, aliases: ["Associate's Degree", 'Associate Degree', "Associate's", 'Associates', 'Associate of Science', 'Associate of Arts'] },
    { test: /\b(bachelor|b\.?\s?s\.?c?|b\.?\s?a\.?(?![a-z])|b\.?\s?tech|b\.?\s?e\.?(?![a-z])|undergrad)/i, aliases: ["Bachelor's Degree", 'Bachelor Degree', "Bachelor's", 'Bachelors', 'Bachelor of Science', 'Bachelor of Arts', 'Bachelor of Technology', 'Bachelor of Engineering', 'BS', 'BA', 'Undergraduate', 'Graduation', 'UG'] },
    { test: /\bmba\b|\bm\.b\.a\b|\bmaster'?s?\s+(of|in)\s+business\s+administration\b/i, aliases: ['MBA', 'Master of Business Administration', "Master's Degree", 'Masters'] },
    { test: /\b(master|m\.?\s?s\.?c?|m\.?\s?a\.?|m\.?\s?tech|m\.?\s?eng|graduate\s+degree)/i, aliases: ["Master's Degree", 'Master Degree', "Master's", 'Masters', 'Master of Science', 'Master of Arts', 'Master of Engineering', 'MS', 'MA', 'Graduate Degree', 'Post Graduation', 'Post Graduate', 'Postgraduate', 'PG'] },
    { test: /\b(ph\.?\s?d|doctor|doctorate)/i, aliases: ['Doctorate', 'PhD', 'Ph.D.', 'Doctoral Degree', 'Doctor of Philosophy', 'Doctorate Degree'] }
  ]);

  // Names one skill goes by. Skills are matched by name only ("CSS" is never "CSS ML"), so
  // lists that use the other name still need to be found
  const SKILL_ALIASES = Object.freeze([
    ['JavaScript', 'JS', 'ECMAScript'],
    ['TypeScript', 'TS'],
    ['Node.js', 'NodeJS', 'Node'],
    ['React', 'React.js', 'ReactJS'],
    ['Vue.js', 'Vue', 'VueJS'],
    ['Kubernetes', 'K8s'],
    ['PostgreSQL', 'Postgres'],
    ['MongoDB', 'Mongo'],
    ['Amazon Web Services', 'AWS'],
    ['Google Cloud Platform', 'GCP', 'Google Cloud'],
    ['Microsoft Azure', 'Azure'],
    ['C#', 'C Sharp', 'CSharp'],
    ['C++', 'CPP'],
    ['Go', 'Golang'],
    ['Machine Learning', 'ML'],
    ['Artificial Intelligence', 'AI'],
    ['Natural Language Processing', 'NLP'],
    ['HTML', 'HTML5'],
    ['CSS', 'CSS3', 'Cascading Style Sheets'],
    ['SQL', 'Structured Query Language'],
    ['.NET', 'dotnet', 'DotNet'],
    ['Microsoft Excel', 'Excel', 'MS Excel'],
    ['Power BI', 'PowerBI']
  ]);

  const PHONE_TYPE_ALIASES = Object.freeze([
    { test: /\b(mobile|cell|cellular)\b/i, aliases: ['Mobile', 'Cell', 'Mobile Phone', 'Cell Phone', 'Personal Mobile', 'Cellular'] },
    { test: /\bhome\b/i, aliases: ['Home', 'Home Phone', 'Landline', 'Personal'] },
    { test: /\b(work|business|office)\b/i, aliases: ['Work', 'Business', 'Office', 'Work Phone'] }
  ]);

  const SOURCE_ALIASES = Object.freeze([
    { test: /\blinked\s*in\b/i, aliases: ['LinkedIn', 'LinkedIn Jobs', 'Social Media'] },
    { test: /\bindeed\b/i, aliases: ['Indeed', 'Job Board', 'Online Job Board'] },
    { test: /\bglassdoor\b/i, aliases: ['Glassdoor', 'Job Board'] },
    { test: /\b(company|career|careers|corporate)\s*(web\s*)?(site|page)?\b/i, aliases: ['Company Website', 'Careers Website', 'Career Site', 'Corporate Website', 'Website'] },
    { test: /\breferr?al\b/i, aliases: ['Employee Referral', 'Referral', 'Referred by Employee'] },
    { test: /\b(job\s*board|job\s*site)\b/i, aliases: ['Job Board', 'Online Job Board', 'Job Posting'] },
    { test: /\b(career\s+fair|job\s+fair|university|campus)\b/i, aliases: ['Career Fair', 'University Recruiting', 'Campus Recruiting'] },
    { test: /\brecruiter\b/i, aliases: ['Recruiter', 'Agency', 'Recruiter Contact'] }
  ]);

  // ─── Text Utilities ────────────────────────────────────────────

  /**
   * Turn attribute values into words: "legalNameSection_firstName" → "legal name section first name".
   * @param {string} str
   * @returns {string}
   */
  function hintToWords(str) {
    return String(str || '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Za-z])(\d)/g, '$1 $2')
      .replace(/[_\-.:[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function normalizeText(str) {
    return String(str || '').replace(/\*/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  // "First Name (as on passport)", "Name as per PAN card"
  const AS_WRITTEN = /[\s,–—-]*[([]?\s*\b(exactly\s+|same\s+)?as\s+(it\s+|they\s+)?(per|on|in|appears?|appearing|shown|given|mentioned|stated|printed|written|recorded)\b[^)\]?;]*[)\]]?/i;

  /**
   * A label without the part that says which document to copy it from.
   * @param {string} label
   * @returns {string}
   */
  function plainLabel(label) {
    const text = String(label || '');
    if (text.length > MAX_DATA_LABEL_LENGTH) return text;
    const plain = text.replace(AS_WRITTEN, ' ').replace(/\s+/g, ' ').trim();
    return plain || text;
  }

  function stripSectionPrefix(text) {
    // "Work Experience 1 Job Title" style labels are rare, but strip trailing colons etc.
    return text.replace(/[:?]+$/, '').trim();
  }

  /**
   * The part of a question before any explanation: "1. Country/Region of Residence - Select the
   * country you live in" → "country/region of residence".
   * @param {string} text - Normalized (lower-case) label
   * @returns {string}
   */
  function firstClause(text) {
    return text
      .replace(/^(q(uestion)?\s*)?\d+\s*[.):-]\s*/, '')
      .split(/[?:;(]|\.\s|\s[-–—]\s|\n/)[0]
      .trim();
  }

  // ─── Asked for, or only mentioned? ─────────────────────────────

  const YOUR_HISTORY = new Set(['jobTitle', 'company', 'institution', 'degree', 'fieldOfStudy', 'gpa', 'workLocation', 'eduLocation']);
  const YOUR_PLACE = new Set(['address', 'city', 'state', 'country', 'zipCode']);
  const YOUR_LINK = new Set(['linkedIn', 'github', 'website']);
  // Opinions and plans: "Which company do you admire?"
  const NOT_HISTORY = /\b(would|should|could|can|might|admire\w*|like|love|prefer\w*|want|wish|favou?rite|dream|ideal|best|recommend\w*|think|believe|consider|inspir\w*|compet\w*|appl(y|ied|ying)|interview\w*|target\w*|follow|respect|teach|taught|learn\w*|mean|help\w*|prepar\w*)\b/;
  // "What do you like about LinkedIn?", "Which website did you see this job on?"
  const NOT_YOUR_LINK = /\b(see|saw|seen|find|found|hear|heard|learn\w*|think|visit\w*|like|use|used|proud\w*|build|built|made|our)\b/;
  // "What skills do you look for in a manager?"
  const NOT_YOUR_SKILLS = /\b(look(ing)?\s+for|needs?|needed|missing|lack\w*|team|would|should|could|improv\w*|gain\w*|weak\w*|least|hire|hiring|value|expect\w*|teach|taught|strongest|best|greatest|favou?rite)\b/;
  // "Time at your current company", "College where you did your degree"
  const IN_PASSING = /\w\s+(?:(?:in|at|with|for|during|about|by|from|while|within|under)\s+(?:(?:your|the|my|a|an)\s+)?(?:(?:current|present|previous|prior|former|past|last|latest|most|recent|highest|first|second)\s+)*|(?:where|when|which|that|who|whom|you)\b.*)$/;
  const WORKING_FOR = /^(?:(?:i\s+am|you\s+are)\s+)?(?:(?:currently|presently)\s+)?(?:work(?:ing)?|employed)\s+(?:for|at|by|with|in)\s+/;

  /**
   * Whether a label only mentions what a rule is about: "What tools do you use in your current
   * role?" asks for tools, not for your job title.
   * @param {Object} rule
   * @param {string} text - The label, or its first part
   * @param {Array<Object>} asked - See OriginFillQuestions.read
   */
  function onlyMentions(rule, text, asked) {
    const type = rule.fieldType;
    const isHistory = YOUR_HISTORY.has(type);
    const matchIn = (t) => rule.patterns.map(p => p.exec(t)).filter(Boolean).sort((a, b) => a.index - b.index)[0];
    if (asked.length && asked.every(q => q.open)) {
      return asked.every(q => {
        const found = matchIn(q.core);
        // Not in the question at all: a heading or a tip beside it says what goes here
        if (!found) return false;
        if (YOUR_LINK.has(type)) return NOT_YOUR_LINK.test(q.core) || (found.index >= q.wanted.length && !/\b(url|link|address|handle|username|id)\b/.test(q.wanted));
        if (type === 'skills') return !/\byour?\b/.test(q.core) || NOT_YOUR_SKILLS.test(q.core);
        if (!isHistory && !YOUR_PLACE.has(type)) return false;
        if (found.index >= q.wanted.length || (isHistory && NOT_HISTORY.test(q.core))) return true;
        // "What stream processing tools…": part of the name of something else
        return hasUnfamiliarWords(q.wanted.slice(found.index + found[0].length).split(/[,;/(&]|\s(?:and|or)\s/)[0]);
      });
    }
    if (!isHistory) return false;
    const before = text.slice(0, matchIn(text).index);
    return IN_PASSING.test(before) && !WORKING_FOR.test(before);
  }

  // ─── Classification ────────────────────────────────────────────

  // "If yes, which company?" belongs to the question before it
  const FOLLOW_UP = /^if\s+(yes|no|so|not|other|others|you\s+(answered|selected|said|chose))\b/;

  /**
   * Classify a field from its label and attribute hints.
   *
   * @param {{ label?: string, hints?: string[], control?: string, section?: string|null }} info
   *   `control` is 'text', 'choice' (a set of options) or 'checkbox' (a single box); `polar`:
   *   Yes and No are what there is to pick from
   * @returns {{ fieldType: string|null, confidence: string }}
   */
  function classifyText({ label = '', ...rest }) {
    // "Phone (Work)" is a work phone. In "Education - College", only the end names the field
    const which = OriginFillQuestions.whichOne(label);
    if (which) {
      const written = classifyWritten({ label, ...rest });
      const thing = written.fieldType && classifyWritten({ label: which.thing, control: rest.control, section: rest.section, several: rest.several }).fieldType;
      return written.fieldType && !thing ? written : classifyWritten({ label: which.text, ...rest });
    }
    return classifyWritten({ label, ...rest });
  }

  function classifyWritten({ label = '', ...rest }) {
    const plain = plainLabel(label);
    const result = plain !== label ? classifyLabel({ label: plain, ...rest }) : null;
    return result && result.fieldType ? result : classifyLabel({ label, ...rest });
  }

  function classifyLabel({ label = '', hints = [], control = 'text', section = null, several = false, polar = false }) {
    const labelText = stripSectionPrefix(normalizeText(label));
    const hintText = hints.map(hintToWords).filter(Boolean);
    const nothing = { fieldType: null, confidence: 'none' };
    if (FOLLOW_UP.test(labelText) || section === SOMEONE_ELSE) return nothing;

    // How the label is put: profile details don't answer "Do you live in this city?" or "Why…"
    const asked = labelText ? OriginFillQuestions.read(label) : [];
    const yesNo = asked.length > 0 && asked.every(q => q.polar && !q.indirect);
    const story = asked.some(q => q.essay) || asked.some(q => /^(why|how)\b/.test(q.texts[q.texts.length - 1]));
    const negative = asked.some(q => q.negative);

    // The label is clear about being something else: a name="company" behind it changes nothing
    const spelledOut = labelText.split(/\s+/).length > 5 && asked.some(q => q.open || q.polar || q.imperative || q.essay);
    const ruledOut = new Set();

    const candidates = [];
    const clause = firstClause(labelText);
    if (clause && clause !== labelText) candidates.push({ text: clause, source: 'label' });
    if (labelText) candidates.push({ text: labelText, source: 'label' });
    hintText.forEach(text => candidates.push({ text, source: 'hint' }));

    for (const { text, source } of candidates) {
      const isLong = text.length > MAX_DATA_LABEL_LENGTH;
      for (const rule of DETECTION_RULES) {
        if (isLong && !QUESTION_FIELD_TYPES.has(rule.fieldType) && !(rule.long && text.length <= 2 * MAX_DATA_LABEL_LENGTH)) continue;
        if (rule.polar ? !polar && control !== 'checkbox' : rule.controls ? !rule.controls.includes(control) : control === 'checkbox') continue;
        if (rule.several && !several) continue;
        if (rule.labelOnly && source !== 'label') continue;
        if (rule.context && !rule.context.includes(section)) continue;
        if (yesNo && !rule.polar && !(rule.yesNo && (control === 'text' || QUESTION_FIELD_TYPES.has(rule.fieldType)))) continue;
        if (story && !rule.story) continue;
        if (rule.fieldType === 'previouslyEmployed' && (negative || asked.some(q => q.open))) continue;
        if (!rule.patterns.some(p => p.test(text))) continue;
        const isData = !QUESTION_FIELD_TYPES.has(rule.fieldType);
        if (source === 'hint' && isData && (spelledOut || ruledOut.has(rule.fieldType) || OTHER_PERSON.test(labelText))) continue;
        const excluded = (rule.exclude && rule.exclude.some(p => p.test(text))) ||
          // Checked on the whole label: "College name (if not listed)" is classified on "College name"
          (rule.excludeLabel && rule.excludeLabel.some(p => p.test(withoutTips(labelText)))) ||
          (source === 'label' && isData && SOMEONE_ELSE_OR_BIRTH.test(labelText)) ||
          (source === 'label' && onlyMentions(rule, text, asked)) ||
          (OWN_DETAILS.test(rule.fieldType) && IF_DIFFERENT.test(labelText));
        if (excluded) {
          if (source === 'label') ruledOut.add(rule.fieldType);
          continue;
        }

        const fieldType = resolveSectionType(rule.fieldType, section, text);
        if (!fieldType) return nothing;
        // A hint alone is weaker, more so when the label says something we can't read
        const confidence = source === 'hint' ? (labelText ? 'low' : 'medium')
          : isData && ((rule.doubt && rule.doubt.test(text)) || hasUnfamiliarWords(text, rule.words)) ? 'low'
          : 'high';
        return { fieldType, confidence };
      }
    }

    return yesNo && !negative && !asked.some(q => q.open) && asksAboutThisEmployer(labelText) ? { fieldType: 'previouslyEmployed', confidence: 'high' } : nothing;
  }

  const NOT_A_NAME = /^(www\d*|jobs?|careers?|carriere|apply|applications?|recruit\w*|hiring|hire|talent\w*|people|hr|hrms|app|portal|my|work\w*|team|company|boards?|job-boards|external|global|online|secure|login|com|net|org|gov|edu|info|site|localhost)$/;

  /**
   * Whether a question is about having worked for the company whose form this is, going by the
   * address: "Have you ever worked with Acme / Acme Labs?" on acme.example.com.
   */
  function asksAboutThisEmployer(text) {
    const found = text.match(/\b(?:worked|employed)\s+((?:in|for|at|by|with)(?:\s*(?:\/|or|,)\s*(?:in|for|at|by|with))*)\s+(?:the\s+)?(.+)$/);
    if (!found) return false;
    const [, how, whom] = found;
    const name = window.location.hostname.toLowerCase().split('.').slice(0, -1).filter(part => part.length >= 3 && !NOT_A_NAME.test(part))
      .find(part => whom.replace(/[\s.&'-]/g, '').startsWith(part.replace(/-/g, '')));
    if (!name) return false;
    // "worked with Oracle databases" isn't about the company
    const rest = whom.replace(/[\s.&'-]/g, '').slice(name.replace(/-/g, '').length);
    return how !== 'with' || /^(?:$|[?,/(]|or|and|before|previously|inthepast|earlier|while|as|group|ltd|limited|inc|pvt|private|llc|llp|corp|company|india|technologies|solutions|services)/.test(rest);
  }

  // "Legal name (if different from above)": the profile has one of each
  const OWN_DETAILS = /^(first|middle|last|full)Name$|^(address2?|streetAddress|fullAddress|city|state|zipCode|country|phone|email)$/;
  const IF_DIFFERENT = /\bif\s+(it\s+is\s+|it['’]s\s+|this\s+is\s+)?(different|not\s+the\s+same)\b/;

  const SOMEONE_ELSE = 'someoneElse'; // The part of a form about a referee, an emergency contact, your family
  // Counts even in brackets: "City (of birth)", "Phone (emergency contact)"
  const SOMEONE_ELSE_OR_BIRTH = /\b(emergency|referees?|guardian|spouse|nominee|father|mother|next\s+of\s+kin|birth|born)\b/;

  /**
   * Map generic "startDate"/"endDate" (and section-dependent fields) to the concrete type.
   * @returns {string|null} null when the field is about the employer or school, not the person
   */
  function resolveSectionType(fieldType, section, text) {
    if (fieldType === 'startDate') return section === 'education' ? 'eduStartYear' : 'workStartDate';
    if (fieldType === 'endDate') return section === 'education' ? 'eduEndYear' : 'workEndDate';
    if (fieldType === 'eduEndYear' && section === 'work' && !/graduat/.test(text)) return 'workEndDate';
    const inEntry = ENTRY_VERSION[section];
    return inEntry && fieldType in inEntry ? inEntry[fieldType] : fieldType;
  }

  /**
   * Detect the field type of an input element (generic portals).
   *
   * @param {HTMLElement} element - Input, select, or textarea element
   * @returns {{ fieldType: string|null, profilePath: string|null, confidence: string, inputType: string }}
   */
  function detectFieldType(element, label = element ? OriginFillDetector.getInputLabel(element) : '', { several = false, polar = false, section = detectSectionContext(element).section } = {}) {
    if (!element) {
      return { fieldType: null, profilePath: null, confidence: 'none', inputType: 'unknown' };
    }

    const inputType = getInputType(element);
    const hints = [
      element.getAttribute('name'),
      element.id,
      element.getAttribute('aria-label'),
      element.getAttribute('data-automation-id'),
      element.getAttribute('autocomplete'),
      element.placeholder
    ].filter(Boolean);

    if (element.type === 'file') {
      const kind = uploadKind(element, label);
      // The only upload box on the page, for documents and with nothing said about it
      const likely = kind === 'unknown' && /pdf|doc/i.test(element.accept || '') && isOnlyUpload(element);
      return kind === 'resume' || likely
        ? { fieldType: 'resume', profilePath: 'resume', confidence: likely ? 'low' : 'high', inputType: OriginFillFieldTypes.FILE }
        : { fieldType: null, profilePath: null, confidence: 'none', inputType: OriginFillFieldTypes.FILE };
    }

    const control = inputType === OriginFillFieldTypes.CHECKBOX ? 'checkbox' : 'text';
    const byType = { email: 'email', tel: 'phone', url: 'website' }[element.type];
    const { fieldType, confidence } = byType
      ? classifyTyped(byType, label, hints, section)
      : classifyText({ label, hints, control, section, several, polar });

    return fieldType
      ? createResult(fieldType, confidence, inputType)
      : { fieldType: null, profilePath: null, confidence: 'none', inputType };
  }

  /**
   * An e-mail, phone or link box: the type helps where the label says little, but it may be
   * somebody else's ("Reference email"), or a number box with a phone's keys ("Aadhaar number").
   */
  function classifyTyped(byType, label, hints, section) {
    const nothing = { fieldType: null, confidence: 'none' };
    if (section === SOMEONE_ELSE) return nothing;
    const named = classifyText({ label, section });
    if (named.fieldType === byType) return { fieldType: byType, confidence: hasDoubt(label, byType) ? 'low' : 'high' };
    if (named.fieldType) return named;

    const isOther = (text) => [OTHER_PERSON, ...{ email: [OTHER_EMAIL], phone: [OTHER_PHONE, OTHER_NUMBER], website: [] }[byType]].some(p => p.test(text));
    const said = normalizeText(label);
    if (said) return isOther(said) || byType === 'website' ? nothing : { fieldType: byType, confidence: 'low' };

    const hinted = classifyText({ hints, section });
    if (hinted.fieldType) return hinted;
    return isOther(hints.map(hintToWords).join(' ')) ? nothing : { fieldType: byType, confidence: 'medium' };
  }

  /**
   * Create a detection result object.
   */
  function hasDoubt(label, fieldType) {
    const text = normalizeText(label);
    return DETECTION_RULES.some(rule => rule.fieldType === fieldType && rule.doubt && rule.doubt.test(text));
  }

  // ─── Uploads ───────────────────────────────────────────────────

  const RESUME = /(^|[^a-z])(resumes?|résumés?|cv|curriculum(\s+vitae)?|bio-?\s?data)(?![a-z])/;
  const DOCUMENT = /\b(cover|letters?|transcripts?|portfolio|photo\w*|picture|image|avatar|certificat\w*|mark\s?sheets?|marks?|memo|id|identity|proof|aadhaa?r|pan|passport|visa|permit|licen[cs]e|signature|supporting|sample|pay\s?slips?|salary|offer|relieving|experience|degree|diploma|bank|form\s*16|assignment|test|task|challenge|project|video|audio|recording|recommendation|references?|medical|address|birth|work\s+authori[sz]ation)\b/;
  const UPLOAD_WORDS = new Set(('a an the your our or and to of for in on from by here click drag drop dropped browse choose chosen select selected attach attached attachment attachments upload uploaded ' +
    'uploading file files document documents doc docs docx pdf rtf txt odt html pages zip format formats accepted accept allowed supported type types only no none max maximum min size limit up mb kb ' +
    'is are be must should can not exceed than less more one new add device computer desktop local dropbox google drive onedrive box icloud please kindly required optional input').split(' '));

  /**
   * What an upload box is for. Only a résumé goes in on its own: a cover letter, an ID or a
   * marks memo box must never get one. Boxes that make the site read a résumé and rewrite the
   * form ("Autofill from resume") are left alone too: OriginFill fills the form itself.
   * @param {HTMLElement} element
   * @param {string} label
   * @returns {'resume'|'other'|'unknown'}
   */
  function uploadKind(element, label) {
    const attributes = ['name', 'id', 'aria-label', 'data-testid', 'data-qa', 'data-ui', 'data-automation-id'].map(a => hintToWords(element.getAttribute(a)));
    const group = element.closest('[role="group"], fieldset');
    const names = group ? (group.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => (document.getElementById(id) || {}).textContent || '') : [];
    const groupName = group ? [group.getAttribute('aria-label') || '', ...names, (group.querySelector('legend') || {}).textContent || ''].join(' ') : '';

    for (const text of [normalizeText(label), normalizeText(groupName), attributes.join(' ')]) {
      if (/\b(auto-?\s?fill|pre-?\s?fill|pars(e|ing)|import)\b/.test(text)) return 'other';
      if (RESUME.test(text)) return 'resume';
      if (DOCUMENT.test(text)) return 'other';
      // Words we don't know, in the label itself: some other document
      if (text === normalizeText(label) && (text.match(/[^\s\d.,:;()/&'"+*–—-]+/g) || []).some(word => !UPLOAD_WORDS.has(word))) return 'other';
    }
    return 'unknown';
  }

  function isOnlyUpload(element) {
    const root = element.getRootNode && element.getRootNode().querySelectorAll ? element.getRootNode() : document;
    return root.querySelectorAll('input[type="file"]').length === 1;
  }

  function createResult(fieldType, confidence, inputType) {
    return {
      fieldType,
      profilePath: FIELD_TO_PROFILE[fieldType] || null,
      confidence,
      inputType
    };
  }

  /**
   * Determine the input type (text, select, checkbox, radio, etc.)
   * @param {HTMLElement} element
   * @returns {string}
   */
  function getInputType(element) {
    const tag = element.tagName.toLowerCase();

    if (tag === 'select') return OriginFillFieldTypes.SELECT;
    if (tag === 'textarea') return OriginFillFieldTypes.TEXTAREA;

    if (tag === 'input') {
      const type = (element.type || 'text').toLowerCase();
      switch (type) {
        case 'checkbox': return OriginFillFieldTypes.CHECKBOX;
        case 'radio':    return OriginFillFieldTypes.RADIO;
        case 'file':     return OriginFillFieldTypes.FILE;
        case 'date':     return OriginFillFieldTypes.DATE;
        case 'number':   return OriginFillFieldTypes.NUMBER;
        case 'email':    return OriginFillFieldTypes.EMAIL;
        case 'tel':      return OriginFillFieldTypes.PHONE;
        case 'url':      return OriginFillFieldTypes.URL;
        default:         return OriginFillFieldTypes.TEXT;
      }
    }

    // contenteditable div
    if (element.getAttribute('contenteditable') === 'true') {
      return OriginFillFieldTypes.RICHTEXT;
    }

    // ARIA widgets
    const role = element.getAttribute('role');
    if (role === 'checkbox') return OriginFillFieldTypes.CHECKBOX;
    if (role === 'radio') return OriginFillFieldTypes.RADIO;
    if (role === 'combobox' || role === 'listbox') return OriginFillFieldTypes.COMBOBOX;

    return OriginFillFieldTypes.TEXT;
  }

  // ─── Section Context ───────────────────────────────────────────

  /**
   * Identify a repeating section from a heading or attribute text.
   * "Work Experience 2" → { section: 'work', index: 1 }
   *
   * @param {string} text
   * @returns {{ section: string, index: number|null }|null}
   */
  function sectionFromText(text) {
    // "Experience (required)"
    const t = normalizeText(text).replace(/[\s:–—-]*[([]?\b(required|optional)\b[)\]]?$/, '')
      .replace(/[\s:–—#(-]*(?:entry|item|record)?\s*#?\s*(\d{1,2})\s*(?:of|\/)\s*\d{1,2}\)?$/, ' $1'); // "Educational Details : Entry 1 of 10"
    if (!t || t.length > 60) return null;

    const patterns = [
      // Not "Employment Application", the title of the whole form
      { section: 'work', re: /^((work|professional|job|relevant|previous|past|current|employment)\s*experience|((work|employment|job|career)\s+history)|((previous|past|current|recent)\s+)?employment(\s+(details?|record))?|experience)(\s+(details?|section|entry))?(\s*[#(]?\s*\d+\s*\)?)?$/ },
      { section: 'education', re: /^(education(al)?|academic\s+(history|background|details?|qualifications?|records?)|qualifications?\s+details?|schools?(\s*\d+)?$)\b/ },
      { section: 'website', re: /^(websites?|web\s*address(es)?|web\s*sites?|links)\b/ },
      { section: 'language', re: /^languages?\b/ },
      { section: 'certification', re: /^(certifications?|licen[cs]es?)\b/ },
      { section: 'skills', re: /^(?:(?:technical|key|core|professional|it|computer|software|programming|primary|secondary|top|main|other|additional|relevant|functional|soft|hard|your|my)\s*(?:(?:&|\/|,|and|or)\s*)?)*skills?(?:\s*sets?)?\b/ },
      // "First name" under these is somebody else's
      { section: SOMEONE_ELSE, re: /^(((professional|personal|character|business|work|employment)\s+)?(references?|referees?)(\s*(\/|&|and|or)\s*referr?als?)?|emergency\s+contacts?|next\s+of\s+kin|nominees?|spouse|dependents?|family|(parents?|guardian|father|mother)('?s)?)(\s+(details?|information|info|members?|contacts?|person))*(\s*[#(]?\s*\d{1,2}\s*\)?)?$/ }
    ];

    for (const { section, re } of patterns) {
      if (re.test(t)) {
        const num = t.match(/(\d+)\s*$/);
        return { section, index: num ? parseInt(num[1], 10) - 1 : null };
      }
    }
    return null;
  }

  /** Attribute prefixes Workday uses for repeating entries: "workExperience-2", "education-1--degree". */
  const NUMBERED_ENTRY = /\b(?:company|employer|organi[sz]ation|school|college|university|institution|degree|education|qualification|experience|employment|job|position)\s*(?:#|no\.?\s*)?\s*([1-9])\b/i;
  const PART_NAMES = [
    { section: 'work', re: /^(employments?|(work-?)?experiences?|(work|job|employment)-?history)$/ },
    { section: 'education', re: /^educations?(-?history)?$/ }
  ];

  /**
   * The part of an application a container is for, going by its class or id. A box that also
   * holds the e-mail or an upload is the whole form.
   */
  function sectionFromMarkup(el) {
    const names = ['id', 'class', 'data-ui', 'data-section', 'data-testid', 'data-qa'].map(name => el.getAttribute(name) || '').join(' ');
    const tokens = names.split(/\s+/).filter(Boolean).map(token => token
      .replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().replace(/_+/g, '-')
      .replace(/-*\d+$/, '').replace(/-+(form|container|section|entry|entries|item|block|fields?|fieldset|row|group|wrapper|list|card|detail)s?$/, ''));
    const part = PART_NAMES.find(({ re }) => tokens.some(token => re.test(token)));
    if (!part || el.querySelector('input[type="email"], input[type="file"], input[type="tel"]')) return null;
    return el.querySelectorAll('input:not([type="hidden"]), select, textarea').length > 1 ? part.section : null;
  }

  const ENTRY_ID_PATTERN = /^(workExperience|education|webAddress|websitePanelSet|website|language|certification)-(\d+)/i;
  const ENTRY_SECTIONS = Object.freeze({
    workexperience: 'work', education: 'education', webaddress: 'website', websitepanelset: 'website',
    website: 'website', language: 'language', certification: 'certification'
  });

  /** @type {WeakMap<Element, string>} Boxes known to hold one entry, whatever their heading says */
  const _sections = new WeakMap();

  /** Say what a box is for: the form that "Add Experience" opened holds a job. */
  function markSection(box, section) {
    _sections.set(box, section);
  }

  /**
   * Determine whether an element belongs to a repeating section (work, education, websites…)
   * and, when the page says so, which entry it is in.
   *
   * @param {HTMLElement} element
   * @returns {{ section: string|null, index: number|null }}
   */
  function detectSectionContext(element) {
    const result = { section: null, index: null, entry: null };
    if (!element) return result;

    // The number in "workExperience-26--jobTitle" is Workday's internal counter, not the entry's
    // position on the page — it only tells entries apart. Positions come from the visible
    // heading ("Work Experience 1") or from page order (see assignEntryIndexes).
    const remember = (match) => {
      result.section = ENTRY_SECTIONS[match[1].toLowerCase()];
      result.entry = `${match[1]}-${match[2]}`.toLowerCase();
    };

    // 1. Entry ids on the element itself
    for (const attr of [element.id, element.getAttribute && element.getAttribute('name')]) {
      const m = (attr || '').match(ENTRY_ID_PATTERN);
      if (m) {
        remember(m);
        break;
      }
    }

    // 2. Walk up the ancestors
    let current = element.parentElement;
    for (let depth = 0; current && current !== document.body && depth < 15; depth++) {
      if (_sections.has(current)) return { section: _sections.get(current), index: null, entry: null };
      const automationId = current.getAttribute('data-automation-id') || '';
      const entry = automationId.match(ENTRY_ID_PATTERN) || (current.id || '').match(ENTRY_ID_PATTERN);
      if (entry && !result.entry) remember(entry);

      if (!result.section) {
        const legacy = automationId.match(/^(workExperience|education|website)Section$/i);
        if (legacy) result.section = ENTRY_SECTIONS[legacy[1].toLowerCase()];
      }

      // <div class="employment-form">: no heading, but the markup names the part (Greenhouse)
      const named = !result.section && sectionFromMarkup(current);
      if (named) {
        result.section = named;
        const number = (element.id || element.getAttribute('name') || '').match(/[-_](\d+)(?:_\d+)?$/);
        if (number && !result.entry) result.entry = `${named}-markup-${number[1]}`;
      }

      // Labelled groups: <div role="group" aria-labelledby="…">Work Experience 1</div>
      const labelledBy = current.getAttribute('aria-labelledby');
      const groupLabel = current.getAttribute('aria-label') ||
        (labelledBy ? labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ') : '');
      const heading = groupLabel || headingOf(current, element);
      const fromHeading = heading ? sectionFromText(heading) : null;
      if (fromHeading) {
        if (fromHeading.index !== null) {
          return {
            section: fromHeading.section,
            index: fromHeading.index,
            entry: result.entry || `${fromHeading.section}-heading-${fromHeading.index}`
          };
        }
        if (!result.section) result.section = fromHeading.section;
      }

      current = current.parentElement;
    }

    return result;
  }

  // Labels that say which job or school they mean
  const JOB_WORD = '(?:compan(?:y|ies)|employers?|organi[sz]ation|firm|job|role|position|designation|title|employment|workplace)';
  const CURRENT_JOB = new RegExp(`\\b(?:current|present)\\b(?:\\s*(?:\\/|or|and|&|,)\\s*(?:most\\s+)?\\w+)?\\s+(?:\\w+\\s+)?${JOB_WORD}\\b|\\b(?:currently|presently)\\b.*\\b(?:work|employ)`, 'i');
  const LATEST_JOB = new RegExp(`\\b(?:latest|recent)\\b(?:\\s*(?:\\/|or|and|&|,)\\s*\\w+)?\\s+(?:\\w+\\s+)?${JOB_WORD}\\b`, 'i');
  const EARLIER_JOB = new RegExp(`\\b(?:previous|prior|former|past)\\s+(?:\\w+\\s+)?${JOB_WORD}\\b`, 'i');
  const LAST_JOB = new RegExp(`\\blast\\s+(?:\\w+\\s+)?${JOB_WORD}\\b`, 'i');
  const NAMES_A_JOB = new Set(['company', 'jobTitle', 'workLocation', 'workStartDate', 'workEndDate']);
  const STUDY_LEVELS = [
    ['doctorate', /\bph\.?\s?d\b|\bdoctora(te|l)\b/i],
    ['master', /\bpg\b|\bpost[\s-]?graduat\w*|\bmaster['’]?s?\b|(?<!\b(under|post)[\s-]?)(?<!\b(you|to|will|did)\s)\bgraduate\s+(school|degree|gpa|college|university|institution|program(me)?|major)\b/i],
    ['bachelor', /\bug\b|\bunder[\s-]?graduat\w*|\bbachelor['’]?s?\b/i],
    ['diploma', /\bdiploma\b/i]
  ];
  // Beside a post-graduation, "Graduation college" is the bachelor's
  const GRADUATION = /^graduation\s+(?!date\b)\w/i;
  const LEVEL_NAMES = { doctorate: 'doctorate', master: "master's degree", bachelor: "bachelor's degree", diploma: 'diploma' };

  /** The one level of study a label names ("PG college" → 'master'), or null. */
  function levelNamed(label, labels) {
    const named = STUDY_LEVELS.filter(([, pattern]) => pattern.test(label));
    if (/\bdiploma\s*(?:\/|,|&|\bor\b|\band\b)|(?:\/|,|&|\bor\b|\band\b)\s*diploma\b/i.test(label)) return null; // "Name of degree/diploma/certificate"
    if (named.length === 1 && !/\bor\s+(higher|above|equivalent)\b/i.test(label)) return named[0][0];
    return named.length === 0 && GRADUATION.test(label) && labels.some(l => /\bpost[\s-]?graduat|\bpg\b/i.test(l)) ? 'bachelor' : null;
  }

  const COUNT_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

  /** How many items a label asks for ("Top 5 skills", "up to three skills"), or 0. */
  function howMany(label) {
    const found = String(label || '').toLowerCase().match(/\b(?:top|best|key|main|primary|core|any|up\s+to|max(?:imum)?(?:\s+of)?|at\s+most|only)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:\+|years?|yrs|months?|%))/);
    return found ? parseInt(found[1], 10) || COUNT_WORDS.indexOf(found[1]) + 1 : 0;
  }

  /** Whether you still have this job, going by the profile. */
  function isOngoing(job, profile) {
    if (job.isCurrent || !String(job.endDate || '').trim()) return true;
    const end = parseDate(job.endDate, dateOrderFor(profile));
    return !!(end && end.current);
  }

  const TENTH = /\b(?:10th|x(?:th)?|ssc|sslc|matric\w*|class\s*10|std\.?\s*10|10\s*std)\b|^(?:secondary|high\s+school)\b/i;
  const TWELFTH = /\b(?:12th|xii(?:th)?|hsc|inter(?:mediate)?|puc|class\s*12|std\.?\s*12|12\s*std|(?:higher|senior)\s+secondary|plus\s+two)\b|(?:^|\W)(?:10\s*)?\+\s*2\b/i;

  /**
   * The school a table calls "10th", "Graduation (B.Tech)" or "PG" at the start of a row.
   * @param {string} name
   * @param {Object} profile
   * @returns {number|null} Its position; the number of schools when the profile has none like
   *   it; null when the name says nothing about it
   */
  function schoolCalled(name, profile) {
    const text = String(name || '').replace(/\b([a-z])\.\s?(?=[a-z]\b)/gi, '$1').replace(/\./g, ' ').replace(/\s+/g, ' ').trim(); // "S.S.C." → "SSC"
    const schools = getEducationEntries(profile);
    const find = (test) => { const at = schools.findIndex(test); return at < 0 ? schools.length : at; };
    const course = (school) => `${school.degree || ''} ${school.fieldOfStudy || ''}`;
    if (HIGHEST.test(text)) return highestSchool(profile);
    // "12th / Diploma" is the one of them you did
    const exams = [[TWELFTH, TENTH], [TENTH, TWELFTH]].filter(([own]) => own.test(text));
    if (exams.length === 1) return find(school => exams[0][0].test(course(school)) || (/\bdiploma\b/i.test(text) && OriginFillFuzzyMatch.degreeLevel(course(school)) === 'diploma'));
    if (/\bothers?\b|\b(?:additional|professional)\b/i.test(text)) return schools.length;
    const levels = STUDY_LEVELS.filter(([, pattern]) => pattern.test(text)).map(([level]) => level);
    if (levels.length === 0 && /^graduat(?:e|ion)\b|^degree$/i.test(text)) levels.push('bachelor');
    const levelOf = (school) => OriginFillFuzzyMatch.degreeLevel(String(school.degree || ''));
    if (levels.length === 1) return find(school => levelOf(school) === levels[0]);
    const degrees = String(name || '').split(/\s*[/,&|()]\s*|\s+or\s+/i).map(part => OriginFillFuzzyMatch.degreeName(part, true)).filter(Boolean);
    return degrees.length ? find(school => degrees.includes(OriginFillFuzzyMatch.degreeName(String(school.degree || '')))) : null;
  }

  /** Whether a table's name for a row is of a school leaving exam: "10th", "HSC / Intermediate". */
  const isExam = (name) => TENTH.test(name) || TWELFTH.test(name) || /\b[sh]\.\s?s\.\s?c\b/i.test(name);

  /**
   * The position of the job or school a label names itself: "Previous employer", "UG college".
   * @param {Object} field
   * @param {Array<Object>} fields - All fields of the form
   * @param {Object|null} profile
   * @returns {number|null} The number of entries when the profile has none like it; null when
   *   the label doesn't say
   */
  function entryNamed(field, fields, profile) {
    // "Previous" and "Employer 2" at the start of a table's row
    const inTable = (whose) => (new RegExp(`\\b${JOB_WORD}\\b`, 'i').test(whose) ? whose : whose.replace(/\s*\d*$/, number => ` company${number}`));
    const labelOf = (f) => (f.whose ? inTable(f.whose) : (OriginFillQuestions.whichOne(f.label) || { text: String(f.label || '') }).text);
    const label = labelOf(field);
    if (!profile || !label) return null;
    if (field.section === 'education' && field.whose) {
      const at = schoolCalled(field.whose, profile);
      if (at !== null && at >= getEducationEntries(profile).length) field.missingLevel = field.whose;
      return at;
    }
    if (field.section === 'education') {
      if (field.fieldType === 'degree' && HIGHEST.test(label)) return highestSchool(profile);
      const level = levelNamed(label, fields.map(f => String(f.label || '')));
      if (!level) return null;
      const levels = getEducationEntries(profile).map(school => OriginFillFuzzyMatch.degreeLevel(String(school.degree || '')));
      const at = levels.indexOf(level);
      if (at >= 0) return at;
      if (level === 'bachelor' && levels.some(l => !l)) return null; // a degree we can't place
      field.missingLevel = LEVEL_NAMES[level];
      return levels.length;
    }
    if (field.section !== 'work' || !NAMES_A_JOB.has(field.fieldType)) return null;
    if (CURRENT_JOB.test(label) || LATEST_JOB.test(label)) return 0;
    const jobs = getWorkEntries(profile);
    const before = jobs.length && isOngoing(jobs[0], profile) ? 1 : 0;
    const same = fields.filter(f => f.fieldType === field.fieldType);
    if (EARLIER_JOB.test(label)) {
      const number = label.match(NUMBERED_ENTRY) || label.match(/\s#?([1-9])\s*[:)]?\s*$/);
      return before + (number ? parseInt(number[1], 10) - 1 : same.filter(f => f.label === field.label).indexOf(field));
    }
    // "Last company" beside "Current company" is the one before; on its own, the latest
    if (LAST_JOB.test(label)) return same.some(f => CURRENT_JOB.test(labelOf(f))) ? before : 0;
    return null;
  }

  const HIGHEST = /\bhighest\b|^education(al)?\s+background$/i;

  const ASKS_ANEW = /\?|^(what|when|which|where|how|please)\b/i;
  const ASKS_FOR_MORE = /\b(other|another|additional|more|else|previous|prior|former|last|second|before)\b/i;

  /**
   * Give every repeating-section field its entry position (0 = first job/school/website):
   * the visible heading's number when there is one, else the entry's order on the page, else
   * the field's order among fields of its kind ("the 2nd Job Title belongs to job 2").
   * Also sets profilePath to match.
   *
   * @param {Array<Object>} fields - Descriptors with fieldType, section, index, entry
   * @param {Object|null} [profile] - To find the job or school a label names
   */
  function assignEntryIndexes(fields, profile = null) {
    const REPEATING = ['work', 'education', 'website'];
    const hasIndex = (f) => f.index !== null && f.index !== undefined;

    const entryOrder = {};
    fields.forEach(f => {
      if (!REPEATING.includes(f.section) || !f.entry || hasIndex(f)) return;
      const list = entryOrder[f.section] || (entryOrder[f.section] = []);
      if (!list.includes(f.entry)) list.push(f.entry);
    });

    // The level, the stream and the name of one degree are asked for one after another
    const kindOf = (field) => {
      if (/Date$|Year$|Month$/.test(field.fieldType)) return OriginFillFormats.datePart(`${field.label || ''}`) || '';
      if (field.fieldType === 'institution') return asksForBoard(field.asks || field.label) ? 'board' : '';
      // "CGPA" and "Percentage" beside each other are about one school
      if (field.fieldType === 'gpa') return (/\b(cgpa|gpa|grade|marks|percent)|%/i.exec(field.asks || field.label || '') || [''])[0].toLowerCase().replace(/^(?:c?gpa|grade)$/, 'gpa').replace('%', 'percent');
      return field.fieldType === 'degree' ? (/\b(level|background|highest|stream|type)\b/i.exec(field.label || '') || [''])[0].toLowerCase() : '';
    };
    const entryKey = (field) => `${field.fieldType}:${kindOf(field)}`;

    // Fields that don't say which entry they belong to: a kind of field coming round again
    // starts the next one. The month and year of one date are one entry's.
    const open = {};
    const labels = new Set();
    fields.forEach(field => {
      if (field.fieldType && REPEATING.includes(field.section) && !hasIndex(field)) {
        const numbered = String(field.label || '').match(NUMBERED_ENTRY);
        const named = field.entry && !field.whose ? null : entryNamed(field, fields, profile);
        if (field.whose && named !== null) {
          field.index = named; // "12th" and "Graduation" down the side of a table: each row speaks for itself
          field.isNamed = true;
        } else if (field.entry && entryOrder[field.section]) {
          field.index = entryOrder[field.section].indexOf(field.entry);
        } else if (named !== null) {
          // What follows belongs to the same job or school
          field.index = named;
          field.isNamed = true;
          const entry = open[field.section] || (open[field.section] = { index: named, seen: new Set() });
          if (entry.index !== named) entry.seen.clear();
          entry.index = named;
          entry.seen.add(entryKey(field));
        } else if (numbered) {
          field.index = parseInt(numbered[1], 10) - 1; // "Company 2"
        } else {
          const entry = open[field.section] || (open[field.section] = { index: 0, seen: new Set() });
          const key = entryKey(field);
          const label = String(field.label || '').trim();
          // "When did you graduate?" after the list of schools is about the latest one
          const isQuestion = ASKS_ANEW.test(label) && !ASKS_FOR_MORE.test(label) && !labels.has(label);
          labels.add(label);
          if (isQuestion && (entry.index > 0 || entry.seen.has(key))) {
            field.index = 0;
          } else {
            const isSameRow = !!field.line && field.line === entry.line; // Whatever comes twice in one row of a table
            if (entry.seen.has(key) && !isSameRow) {
              entry.index++;
              entry.seen.clear();
            }
            entry.line = field.line;
            entry.seen.add(key);
            field.index = entry.index;
          }
        }
      }
      const path = FIELD_TO_PROFILE[field.fieldType];
      field.profilePath = path ? path.replace(/\[0\]/g, `[${field.index || 0}]`) : (field.profilePath || null);
    });
  }

  const HEADINGS = ['h2', 'h3', 'h4', 'h5', 'legend'].flatMap(tag => [`:scope > ${tag}`, `:scope > div > ${tag}`]).join(', ');

  /**
   * The heading/legend inside a container that the element comes under: the last one before it.
   */
  function headingOf(container, element) {
    const before = Array.from(container.querySelectorAll(HEADINGS)).filter(heading => !heading.contains(element) &&
      // eslint-disable-next-line no-bitwise
      (heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING));
    return before.length ? before[before.length - 1].textContent : '';
  }

  // ─── Profile Value Resolution ──────────────────────────────────

  /**
   * Resolve a profile data path to an actual value.
   * Supports dot notation and array indices: "education[0].institution"
   *
   * @param {Object} profile - Full profile object
   * @param {string} path - Data path (e.g., "personal.email", "education[0].degree")
   * @returns {any} The resolved value, or undefined if not found
   */
  function resolveProfilePath(profile, path) {
    if (!profile || !path) return undefined;

    const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
    let current = profile;

    for (const part of parts) {
      if (current === null || current === undefined) return undefined;

      // Numeric index for arrays
      if (/^\d+$/.test(part)) {
        current = current[parseInt(part, 10)];
      } else {
        current = current[part];
      }
    }

    return current;
  }

  /**
   * Get the profile value for a detected field (raw path lookup).
   * @param {Object} profile - Full profile object
   * @param {string} fieldType - Detected field type
   * @param {number} [arrayIndex=0] - Index for array fields (education, work experience)
   * @returns {any}
   */
  function getFieldValue(profile, fieldType, arrayIndex = 0) {
    let path = FIELD_TO_PROFILE[fieldType];
    if (!path) return undefined;

    // Replace [0] with actual array index
    path = path.replace(/\[0\]/g, `[${arrayIndex}]`);

    return resolveProfilePath(profile, path);
  }

  /** Entries with at least one filled field, in profile order. */
  function filledEntries(list, keys) {
    if (!Array.isArray(list)) return [];
    return list.filter(entry => entry && keys.some(k => {
      const v = entry[k];
      return Array.isArray(v) ? v.some(Boolean) : (v !== undefined && v !== null && String(v).trim() !== '');
    }));
  }

  function getWorkEntries(profile) {
    return filledEntries(profile && profile.workExperience, ['company', 'jobTitle']);
  }

  function getEducationEntries(profile) {
    return filledEntries(profile && profile.education, ['institution', 'degree', 'fieldOfStudy']);
  }

  /**
   * Total work experience, from the work history (overlapping jobs counted once).
   * @param {Object} profile
   * @returns {number} In months; 0 when unknown
   */
  function totalExperienceMonths(profile) {
    const now = new Date();
    const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
    // "January to June" are six months: one that ends counts whole, unless its day is known
    const toMonths = (date, days) => {
      const length = new Date(date.year, date.month || 1, 0).getDate();
      return date.year * 12 + ((date.month || 1) - 1) + (date.month ? Math.min(days, length) / length : 0);
    };
    const order = dateOrderFor(profile);
    const ranges = getWorkEntries(profile).map(job => {
      const start = parseDate(job.startDate, order);
      if (!start || start.current || !start.year) return null;
      const end = job.isCurrent ? null : parseDate(job.endDate, order);
      const last = end && end.year && !end.current ? end : today;
      return [toMonths(start, (start.day || 1) - 1), toMonths(last, last.day || 31)];
    }).filter(r => r && r[1] > r[0]).sort((a, b) => a[0] - b[0]);

    let months = 0;
    let cursor = -Infinity;
    for (const [start, end] of ranges) {
      const from = Math.max(start, cursor);
      if (end > from) months += end - from;
      cursor = Math.max(cursor, end);
    }
    return Math.floor(months + 0.01);
  }

  /** The same in whole years, rounded down. */
  const totalExperienceYears = (profile) => Math.floor(totalExperienceMonths(profile) / 12);

  /** Whether a field asks when a job or a course ended. */
  const isEnd = (field) => ['workEndDate', 'eduEndYear'].includes(field.fieldType);

  /**
   * All website URLs in the profile (portfolio + websites list), de-duplicated.
   */
  function getWebsites(profile) {
    if (!profile) return [];
    const p = profile.personal || {};
    const all = [
      ...(Array.isArray(p.websites) ? p.websites : []),
      ...(Array.isArray(profile.websites) ? profile.websites : []),
      p.portfolio
    ].map(u => (typeof u === 'object' && u ? u.url : u))
      .filter(u => typeof u === 'string' && u.trim())
      .map(u => u.trim());
    return [...new Set(all)];
  }

  /**
   * Resolve the value to fill for a field type, including derived values
   * (full name, current-job end date, description bullets, …).
   *
   * @param {Object} profile
   * @param {string} fieldType
   * @param {number} [index=0] - Entry index for repeating sections
   * @returns {any} undefined when the profile has nothing for this field
   */
  function resolveFieldValue(profile, fieldType, index = 0) {
    if (!profile) return undefined;
    const p = profile.personal || {};
    const app = profile.application || {};
    const i = index || 0;

    switch (fieldType) {
      case 'todayDate': {
        const today = new Date();
        return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      }
      case 'fullName':
        return p.fullName || [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ') || undefined;
      case 'preferredName':
        return p.preferredName || p.firstName;
      case 'preferredFullName':
        return [p.preferredName || p.firstName, p.lastName].filter(Boolean).join(' ') || p.fullName;
      case 'website':
        return getWebsites(profile)[i];
      case 'portfolio':
        return getWebsites(profile)[0];
      case 'currentLocation': {
        const place = [p.city, p.state, p.country].map(s => String(s || '').trim()).filter(Boolean);
        return place.length ? place.join(', ') : undefined;
      }
      case 'streetAddress':
        return [p.address, p.address2].filter(Boolean).join(', ') || undefined;
      case 'fullAddress':
        return p.address ? [p.address, p.address2, p.city, [p.state, p.zipCode].filter(Boolean).join(' '), p.country].filter(Boolean).join(', ') : undefined;
      case 'referralSource':
        return app.referralSource;
      case 'previouslyEmployed':
        return app.previouslyEmployed;
      case 'skills': {
        // Several written as one ("Java, SQL, Git") are still several
        const skills = (Array.isArray(profile.skills) ? profile.skills : [profile.skills])
          .flatMap(skill => String(skill || '').split(/\s*[,;|\n]\s*(?![^()]*\))/)).map(skill => skill.trim()).filter(Boolean);
        const seen = new Set();
        const own = skills.filter(skill => !seen.has(skill.toLowerCase()) && seen.add(skill.toLowerCase()));
        return own.length ? own : undefined;
      }
      case 'certifications':
        return Array.isArray(profile[fieldType]) && profile[fieldType].length ? profile[fieldType] : undefined;
    }

    if (SECTION_OF_FIELD[fieldType] === 'work') {
      const work = getWorkEntries(profile)[i];
      if (!work) return undefined;
      switch (fieldType) {
        case 'company': return work.company;
        case 'jobTitle': return work.jobTitle;
        case 'workLocation': return work.location;
        case 'workCity': return placeParts(work.location).city;
        case 'workState': return placeParts(work.location).state;
        case 'workCountry': return placeParts(work.location).country;
        case 'isCurrent': return !!work.isCurrent;
        case 'workStartDate': return isoDate(work.startDate, profile);
        case 'workEndDate': return work.isCurrent ? undefined : isoDate(work.endDate, profile);
        case 'moreWork': return getWorkEntries(profile).length > i + 1;
        case 'workPeriod': return periodText(work.startDate, work.isCurrent ? 'Present' : work.endDate, profile);
        case 'workBullets': {
          const bullets = (Array.isArray(work.bullets) ? work.bullets : [work.bullets]).filter(Boolean);
          return bullets.length ? bullets.join('\n') : work.description;
        }
      }
    }

    if (SECTION_OF_FIELD[fieldType] === 'education') {
      const edu = getEducationEntries(profile)[i];
      if (!edu) return undefined;
      switch (fieldType) {
        case 'institution': return edu.institution;
        case 'degree': return edu.degree;
        case 'fieldOfStudy': return edu.fieldOfStudy;
        case 'gpa': return edu.gpa;
        case 'eduStartYear': return isoDate(edu.startYear, profile);
        case 'eduEndYear': return isoDate(edu.endYear, profile);
        case 'eduEndMonth': {
          // Only known when the end is written with its month ("05/2026", "May 2026")
          const date = parseDate(edu.endYear, dateOrderFor(profile));
          return date && date.month ? MONTH_NAMES[date.month - 1] : undefined;
        }
        case 'eduGraduated': return hasEnded(edu.endYear, profile);
        case 'eduPursuing': {
          const ended = hasEnded(edu.endYear, profile);
          return ended === undefined ? undefined : !ended;
        }
        case 'eduResult': {
          const ended = hasEnded(edu.endYear, profile);
          return ended === undefined ? undefined : ended ? 'Pass' : 'Awaited';
        }
        case 'moreEducation': return getEducationEntries(profile).length > i + 1;
        case 'eduPeriod': return periodText(edu.startYear, edu.endYear, profile);
        case 'eduMostRecent': return i === latestSchool(profile);
        case 'eduHighest': return i === highestSchool(profile);
        case 'eduLocation': return edu.location;
        case 'eduCity': return placeParts(edu.location).city;
        case 'eduState': return placeParts(edu.location).state;
        case 'eduCountry': return placeParts(edu.location).country;
      }
    }

    const path = FIELD_TO_PROFILE[fieldType];
    return path ? resolveProfilePath(profile, path) : undefined;
  }

  /**
   * Where a place field's place is, to tell same-named places apart.
   * @returns {{ city?: string, state?: string, country?: string, whole?: boolean }|null}
   *   whole: "Where are you located?" may also be answered with the state or the country
   */
  function placeOf(profile, fieldType, index) {
    const { city, state, country } = (profile && profile.personal) || {};
    switch (fieldType) {
      case 'address':
      case 'city': return { city, state, country };
      case 'currentLocation': return { city, state, country, whole: true };
      case 'state':
      case 'phoneCountryCode': return { country };
    }
    if (!/^(work|edu)(City|State|Location)$/.test(fieldType || '')) return null;
    const entries = fieldType.startsWith('work') ? getWorkEntries(profile) : getEducationEntries(profile);
    const entry = entries[index || 0];
    return entry ? { ...placeParts(entry.location), whole: fieldType === 'workLocation' } : null;
  }

  const OUTSIDERS_ENTER = /\b(?:non[\s-]+|outside\s+)([^"“”]{2,60}?)\b(?:enter|type|use|put|write)\s+["“]([^"“”]{1,20})["”]/i;

  /**
   * What a form wants from people in other countries: 'Zip code (Non-U.S. based candidates,
   * please enter "00000")'.
   * @returns {{ text: string, country: string }|null} Null for people who live there
   */
  function outsidersEnter(profile, label) {
    const [, who, text] = String(label || '').match(OUTSIDERS_ENTER) || [];
    const home = OriginFillQuestions.countryOf(((profile && profile.personal) || {}).country);
    const countries = OriginFillQuestions.countriesIn(who);
    return home && countries.length && !countries.includes(home) ? { text, country: countries[0].name } : null;
  }

  // "If located in the US, …": only for the people who live there
  const FOR_PEOPLE_IN = /^\W*(?:if|when)\s+(?:you\s+|you['’]re\s+|you\s+are\s+)?(?:currently\s+)?(?:located|based|living|residing|reside|live)\s+(?:in|within)\s+(?:the\s+)?([^,:;?]{2,60})[,:;]/i;

  /**
   * The place a question is limited to, when the person lives somewhere else.
   * @param {Object} profile
   * @param {string} label
   * @param {string|null} [fieldType]
   * @returns {string|null}
   */
  function forPeopleElsewhere(profile, label, fieldType) {
    const { city, state, country } = (profile && profile.personal) || {};
    const home = OriginFillQuestions.countryOf(country);
    if (home && ['state', 'zipCode'].includes(fieldType)) {
      // "Which U.S. State or Canadian Province do you live in?"
      const named = OriginFillQuestions.COUNTRIES.filter(c => OriginFillQuestions.countriesIn(label).includes(c) || (c.demonym && new RegExp(`\\b${c.demonym}\\b`).test(label)));
      if (named.length && !named.includes(home)) return named.map(c => c.name).join(' or ');
    }
    const place = (String(label || '').match(FOR_PEOPLE_IN) || [])[1];
    if (!place || !country) return null;
    const countries = OriginFillQuestions.countriesIn(`in the ${place}`);
    if (countries.length) return !home || countries.some(c => c.code === home.code) ? null : place.trim();
    const words = ` ${normalizeText(place).replace(/[^a-z]+/g, ' ')} `;
    return [city, state].some(name => name && words.includes(` ${normalizeText(name)} `)) ? null : place.trim();
  }

  /** The position of the school that ended last, or that you still go to. */
  function latestSchool(profile) {
    const ends = getEducationEntries(profile).map(({ startYear, endYear }) => {
      const end = parseDate(endYear, dateOrderFor(profile));
      if (end && end.year) return end.year * 12 + (end.month || 12);
      return (end && end.current) || (!String(endYear || '').trim() && String(startYear || '').trim()) ? Infinity : 0;
    });
    return Math.max(0, ends.indexOf(Math.max(...ends)));
  }

  const LEVELS_DOWN = ['doctorate', 'master', 'bachelor', 'associate', 'diploma'];

  /** The position of your highest degree. */
  function highestSchool(profile) {
    const ranks = getEducationEntries(profile).map(({ degree }) => LEVELS_DOWN.indexOf(OriginFillFuzzyMatch.degreeLevel(String(degree || ''))))
      .map(rank => (rank < 0 ? LEVELS_DOWN.length : rank));
    return Math.max(0, ranks.indexOf(Math.min(...ranks)));
  }

  /** Whether a box is for the university or board that gives the degree, not for the college. */
  const asksForBoard = (label) => BOARD_OR_UNIVERSITY.test(firstClause(normalizeText(label)));

  /** Whether a school gives degrees of its own: a university, a board, an IIT. */
  const givesDegrees = (institution) => /\b(universit\w*|vishwa\s?vidyal\w*|vidyapee\w*|board|deemed|iiit\w*|iit\w*|nit\w*|iim\w*|iisc|bits|indian\s+institute|national\s+institute|institute\s+of\s+technology)\b/i.test(String(institution || ''));

  /** A beginning and an end in one text: "Jul 2024 – Present". Undefined unless both are known. */
  function periodText(start, end, profile) {
    const written = [start, end].map(text => {
      const date = parseDate(text, dateOrderFor(profile));
      if (!date || (!date.year && !date.current)) return '';
      return date.current ? 'Present' : [date.month ? MONTH_NAMES[date.month - 1].slice(0, 3) : '', date.year].filter(Boolean).join(' ');
    });
    return written.every(Boolean) && written[0] !== 'Present' ? written.join(' – ') : undefined;
  }

  /**
   * Whether an end date lies in the past.
   * @returns {boolean|undefined} Undefined when it doesn't say: none given, or only this year
   */
  function hasEnded(text, profile) {
    const end = parseDate(text, dateOrderFor(profile));
    if (!end || end.current || !end.year) return end && end.current ? false : undefined;
    const today = new Date();
    if (end.year !== today.getFullYear()) return end.year < today.getFullYear();
    if (!end.month || end.month === today.getMonth() + 1) return undefined;
    return end.month < today.getMonth() + 1;
  }

  /** "Austin, TX, USA" → city, state and country, as far as it says. */
  function placeParts(location) {
    const parts = String(location || '').split(/\s*,\s*/).filter(Boolean);
    if (parts.length === 0 || /^remote\b/i.test(parts[0])) return {};
    const country = parts.length > 1 && OriginFillQuestions.countryOf(parts[parts.length - 1]) ? parts.pop() : undefined;
    return { city: parts[0], state: parts.length > 1 ? parts[parts.length - 1] : undefined, country };
  }

  // ─── Aliases ───────────────────────────────────────────────────

  /**
   * Candidate option texts for a profile value, best first. Used when matching dropdown options.
   * @param {string} fieldType
   * @param {any} value
   * @returns {string[]}
   */
  function getValueAliases(fieldType, value) {
    if (value === undefined || value === null) return [];
    if (typeof value === 'boolean') return value ? ['Yes', 'True'] : ['No', 'False'];

    const str = String(value).trim();
    const lower = str.toLowerCase();
    const out = [str];
    const addFrom = (table) => table.forEach(({ test, aliases }) => { if (test.test(str)) out.push(...aliases); });

    switch (fieldType) {
      case 'workCountry':
      case 'eduCountry':
      case 'country': {
        const key = COUNTRY_SHORTHANDS[lower] || lower;
        if (COUNTRY_ALIASES[key]) out.push(...COUNTRY_ALIASES[key]);
        break;
      }
      case 'workState':
      case 'eduState':
      case 'state': {
        const upper = str.toUpperCase();
        if (REGION_NAMES[upper]) out.push(REGION_NAMES[upper]);
        const abbr = Object.keys(REGION_NAMES).find(k => REGION_NAMES[k].toLowerCase() === lower);
        if (abbr) out.push(abbr);
        break;
      }
      case 'degree':
        // One degree, one meaning: its full name, then the first rule that fits
        if (OriginFillFuzzyMatch.degreeName(str)) out.push(OriginFillFuzzyMatch.degreeName(str));
        out.push(...(DEGREE_ALIASES.find(({ test }) => test.test(str)) || { aliases: [] }).aliases);
        break;
      case 'phoneType':
        addFrom(PHONE_TYPE_ALIASES);
        break;
      case 'prefix':
        // "Ms" stands for either in a list without them
        if (/^dr\.?$/i.test(str)) out.push('Doctor');
        else if (/^(mrs|miss)\.?$/i.test(str)) out.push('Ms');
        break;
      case 'referralSource':
        addFrom(SOURCE_ALIASES);
        break;
      case 'eduResult':
        out.push(...(str === 'Pass' ? ['Passed', 'Completed', 'Cleared', 'Qualified', 'Declared'] : ['Awaiting', 'Result Awaited', 'Awaiting Result', 'Pursuing', 'Appearing', 'In Progress', 'Pending', 'Not Declared']));
        break;
      case 'previouslyEmployed':
      case 'isCurrent':
        if (/^(y|yes|true)$/i.test(str)) out.push('Yes', 'True');
        if (/^(n|no|false)$/i.test(str)) out.push('No', 'False');
        break;
      case 'currentLocation': {
        const parts = str.split(/\s*,\s*/).filter(Boolean);
        if (parts.length > 1) {
          const country = parts[parts.length - 1];
          const countryKey = COUNTRY_SHORTHANDS[country.toLowerCase()] || country.toLowerCase();
          out.unshift(parts[0]);
          out.push(`${parts[0]}, ${country}`, country, ...(COUNTRY_ALIASES[countryKey] || []));
        }
        break;
      }
      case 'skills': {
        const key = (s) => s.toLowerCase().replace(/[^a-z0-9+#]/g, '');
        const group = SKILL_ALIASES.find(names => names.some(n => key(n) === key(str)));
        if (group) out.push(...group);
        break;
      }
      case 'eduStartYear':
      case 'eduEndYear': {
        // A year list only has the year ("2026"), even when the profile has "05/2026"
        const date = parseDate(str);
        if (date && date.year) out.unshift(String(date.year));
        break;
      }
      case 'eduEndMonth': {
        const month = monthFromName(str) || (/^\d{1,2}$/.test(str) ? parseInt(str, 10) : null);
        if (month >= 1 && month <= 12) {
          out.push(MONTH_NAMES[month - 1], MONTH_NAMES[month - 1].slice(0, 3), String(month).padStart(2, '0'), String(month));
        }
        break;
      }
    }

    return [...new Set(out)];
  }

  // ─── Dates ─────────────────────────────────────────────────────

  const MONTH_NAMES = Object.freeze(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']);

  const MONTHS = Object.freeze({
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
  });

  function monthFromName(name) {
    return MONTHS[String(name).toLowerCase().slice(0, 4)] || MONTHS[String(name).toLowerCase().slice(0, 3)] || null;
  }

  /**
   * Parse the date formats people type into profiles.
   * "2022-01", "01/2022", "Jan 2022", "January 2022", "2022", "2022-01-15", "Present".
   *
   * @param {any} value
   * @returns {{ year?: number, month?: number, day?: number, current?: boolean }|null}
   */
  function parseDate(value, order = 'mdy') {
    if (value === undefined || value === null) return null;
    const str = String(value).trim();
    if (!str) return null;
    if (/^(present|current|now|ongoing|till\s+date|to\s+date)$/i.test(str)) return { current: true };

    let m;
    const build = (year, month, day) => {
      const out = { year: parseInt(year, 10) };
      if (month !== undefined && month !== null) out.month = parseInt(month, 10);
      if (day !== undefined && day !== null) out.day = parseInt(day, 10);
      if (out.year < 1900 || out.year > 2100) return null;
      if (out.month !== undefined && (out.month < 1 || out.month > 12)) return null;
      if (out.day !== undefined && (out.day < 1 || out.day > 31)) return null;
      return out;
    };

    if ((m = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return build(m[1], m[2], m[3]);
    if ((m = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) {
      // 21-12-2020 can only be day-first and 12/21/2020 only month-first; 05-06-2020 follows the profile's country
      const first = parseInt(m[1], 10);
      const second = parseInt(m[2], 10);
      const dayFirst = first > 12 || (second <= 12 && order === 'dmy');
      return dayFirst ? build(m[3], m[2], m[1]) : build(m[3], m[1], m[2]);
    }
    if ((m = str.match(/^(\d{4})[-/.](\d{1,2})$/))) return build(m[1], m[2]);
    if ((m = str.match(/^(\d{1,2})[-/.](\d{4})$/))) return build(m[2], m[1]);
    if ((m = str.match(/^([a-z]{3,})\.?,?\s+(\d{4})$/i)) && monthFromName(m[1])) return build(m[2], monthFromName(m[1]));
    if ((m = str.match(/^(\d{1,2})\s+([a-z]{3,})\.?,?\s+(\d{4})$/i)) && monthFromName(m[2])) return build(m[3], monthFromName(m[2]), m[1]);
    if ((m = str.match(/^([a-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})$/i)) && monthFromName(m[1])) return build(m[3], monthFromName(m[1]), m[2]);
    if ((m = str.match(/^(\d{4})$/))) return build(m[1]);

    return null;
  }

  // Countries that write the month first (05/06/2020 = May 6)
  const MONTH_FIRST_COUNTRIES = /^(us|usa|u\.s\.a?\.?|united states( of america)?|america|philippines|belize|palau|micronesia|marshall islands)$/i;

  /**
   * Which way round to read an ambiguous numeric date like 05/06/2020 for this person.
   * @param {Object} profile
   * @returns {'mdy'|'dmy'}
   */
  function dateOrderFor(profile) {
    const p = (profile && profile.personal) || {};
    const country = String(p.country || '').trim();
    if (country) return MONTH_FIRST_COUNTRIES.test(country) ? 'mdy' : 'dmy';
    const code = String(p.phoneCountryCode || p.phone || '').match(/^\s*\+\s*(\d{1,3})/);
    if (code) return code[1] === '1' || code[1] === '63' ? 'mdy' : 'dmy';
    return 'mdy';
  }

  /**
   * A profile date in an unambiguous form (2020-12-21, 2020-12 or 2020), read the way this
   * person writes dates. Anything unreadable ("Present", typos) comes back unchanged.
   * @param {string} value
   * @param {Object} profile
   * @returns {string}
   */
  function isoDate(value, profile) {
    const date = parseDate(value, dateOrderFor(profile));
    if (!date || date.current) return value;
    const pad = (n) => String(n).padStart(2, '0');
    if (date.month && date.day) return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
    if (date.month) return `${date.year}-${pad(date.month)}`;
    return String(date.year);
  }

  // ─── Saved Answers ─────────────────────────────────────────────

  const ANSWER_STOP_WORDS = new Set([
    'the', 'a', 'an', 'are', 'you', 'do', 'does', 'is', 'of', 'to', 'in', 'for', 'your', 'have', 'has',
    'will', 'be', 'this', 'that', 'with', 'any', 'or', 'and', 'at', 'on', 'can', 'please', 'if', 'i', 'my'
  ]);

  function stem(word) {
    const stemmed = word.replace(/(ships?|izations?|isations?|ations?|ized|ised|izes|ises|ize|ise|ing|ed|es|s|e)$/, '');
    return stemmed.length >= 4 ? stemmed : word;
  }

  /**
   * Find the user's saved answer for a question label. Every significant word of the saved
   * question must appear in the label, and the label must ask it the same way round; the most
   * specific saved question wins.
   *
   * @param {Object} profile
   * @param {string} labelText
   * @returns {{ question: string, answer: string, review: string }|null} `review` says why the
   *   answer deserves a look
   */
  function findSavedAnswer(profile, labelText) {
    const answers = profile && Array.isArray(profile.answers) ? profile.answers : [];
    const label = normalizeText(labelText);
    if (!label || answers.length === 0) return null;

    let best = null;
    for (const entry of answers) {
      if (!entry || !entry.question || entry.answer === undefined || String(entry.answer).trim() === '') continue;
      const words = normalizeText(entry.question)
        .split(/[^a-z0-9']+/)
        .filter(w => w.length > 1 && !ANSWER_STOP_WORDS.has(w));
      if (words.length === 0) continue;

      const allPresent = words.every(w => new RegExp(`\\b${stem(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label));
      if (allPresent && (!best || words.length > best.weight) && asksTheSame(entry, labelText)) {
        best = { question: entry.question, answer: String(entry.answer).trim(), weight: words.length };
      }
    }
    if (!best) return null;

    // "Authorized to work" → Yes was written for one country; the label may name another
    const home = OriginFillQuestions.countryOf(profile.personal && profile.personal.country);
    const abroad = OriginFillQuestions.countriesIn(labelText)
      .filter(c => (!home || c.code !== home.code) && !OriginFillQuestions.countriesIn(best.question).includes(c));
    const review = abroad.length && isWorkPermitText(labelText) ? `From your saved answers, but it names ${abroad[0].name} — please check` : '';
    return { question: best.question, answer: best.answer, review };
  }

  function isWorkPermitText(text) {
    return SENSITIVE_RULES[0].patterns.some(p => p.test(normalizeText(text)));
  }

  /**
   * Whether a saved answer fits how a label is put: a "Yes" doesn't answer "What is your work
   * authorization status?", nor "Are you unable to…?" when it was written for "Are you able to…?".
   */
  function asksTheSame(saved, labelText) {
    const label = OriginFillQuestions.read(labelText);
    const question = OriginFillQuestions.read(saved.question);
    if (label.length === 0) return false;
    const same = OriginFillQuestions.tidy(labelText) === OriginFillQuestions.tidy(saved.question);
    if (same) return true;
    const isYesNo = /^(yes|no|y|n|true|false)$/i.test(String(saved.answer).trim());
    if (isYesNo) {
      if (label.every(q => q.open || q.essay || q.imperative)) return false;
      return label.some(q => q.negative) === question.some(q => q.negative);
    }
    // A yes/no question wants a longer answer only if it was written for one
    return !label.every(q => q.polar && !q.indirect) || question.some(q => q.polar);
  }

  /**
   * An employer from the work history that a question names ("Have you ever worked at Infosys?").
   * @returns {string} '' when none is named
   */
  function employerNamedIn(profile, text) {
    const words = (t) => normalizeText(t).replace(/[^a-z0-9&]+/g, ' ').trim();
    const label = ` ${words(text)} `;
    const found = getWorkEntries(profile).map(job => String(job.company || '').trim()).find(company => {
      const name = words(company).replace(/\s+(inc|ltd|limited|llc|llp|pvt|private|corp|corporation|co|company|gmbh|technologies|solutions|services|labs|group)(?=\s|$)/g, '').trim();
      return name.length >= 3 && label.includes(` ${name} `);
    });
    return found || '';
  }

  // ─── Page Scan (generic) ───────────────────────────────────────

  /**
   * Get all fillable fields on the current page.
   * @returns {Array<{ element: HTMLElement, fieldType: string, profilePath: string, inputType: string, confidence: string }>}
   */
  function scanPageFields() {
    const allInputs = document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="password"]), ' +
      'select, ' +
      'textarea, ' +
      '[contenteditable="true"], ' +
      '[role="combobox"], ' +
      '[role="listbox"]'
    );

    const results = [];

    allInputs.forEach(element => {
      // Skip hidden or disabled elements
      if (element.disabled || element.readOnly) return;
      if (!OriginFillDetector.isVisible(element)) return;

      const detection = detectFieldType(element);

      if (detection.fieldType) {
        results.push({
          element,
          fieldType: detection.fieldType,
          profilePath: detection.profilePath,
          inputType: detection.inputType,
          confidence: detection.confidence
        });
      }
    });

    OriginFillLogger.info(`Page scan: ${results.length} fillable fields detected`);
    return results;
  }

  // ─── Sensitive Question Detection ────────────────────────────

  /**
   * Check label/attribute text for sensitive application questions.
   * @param {string} text
   * @param {{ isTextarea?: boolean }} [options]
   * @returns {{ isSensitive: boolean, reason: string }}
   */
  function isSensitiveText(text, { isTextarea = false } = {}) {
    const combined = normalizeText(text);
    if (!combined) return { isSensitive: false, reason: '' };

    for (const rule of SENSITIVE_RULES) {
      if (rule.patterns.some(p => p.test(combined))) {
        return { isSensitive: true, reason: `${rule.reason} — requires your review` };
      }
    }

    if (isTextarea && OPEN_ENDED_PATTERN.test(combined)) {
      return { isSensitive: true, reason: 'Open-ended question — requires your review' };
    }

    return { isSensitive: false, reason: '' };
  }

  /**
   * Check if a field is a sensitive application question that should NOT be auto-filled.
   * Examples: work authorization, disability, veteran status, salary, criminal history.
   *
   * @param {HTMLElement} element
   * @param {string} [labelOverride] - Label already computed by the caller
   * @returns {{ isSensitive: boolean, reason: string }}
   */
  function isSensitiveField(element, labelOverride) {
    if (!element) return { isSensitive: false, reason: '' };

    const automationId = element.getAttribute('data-automation-id') || '';
    const parts = [
      labelOverride !== undefined ? labelOverride : OriginFillDetector.getInputLabel(element),
      element.placeholder,
      hintToWords(element.getAttribute('name')),
      hintToWords(element.id),
      element.getAttribute('aria-label'),
      hintToWords(automationId)
    ];

    // Check Workday explicitly-skipped sensitive fields
    const sensitiveAutomationIds = [
      'veteranstatus', 'disabilitystatus', 'ethnicitydropdown',
      'genderdropdown', 'racedropdown', 'hispanicorlatino'
    ];
    if (sensitiveAutomationIds.some(sid => automationId.toLowerCase().includes(sid))) {
      return { isSensitive: true, reason: 'Voluntary self-identification — requires your review' };
    }

    return isSensitiveText(parts.filter(Boolean).join(' | '), { isTextarea: element.tagName === 'TEXTAREA' });
  }

  // ─── Confidence Score Utilities ───────────────────────────────

  /**
   * Convert a string confidence level to a numeric score.
   * @param {string} confidenceString - 'exact', 'high', 'medium', 'low', 'none'
   * @returns {number} Score between 0.0 and 1.0
   */
  function getConfidenceScore(confidenceString) {
    return OriginFillConfidenceScores[confidenceString] || 0.0;
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    detectFieldType,
    classifyText,
    getInputType,
    detectSectionContext,
    markSection,
    sectionFromMarkup,
    isEnd,
    assignEntryIndexes,
    SOMEONE_ELSE,
    sectionFromText,
    schoolCalled,
    isExam,
    resolveProfilePath,
    getFieldValue,
    resolveFieldValue,
    getWorkEntries,
    getEducationEntries,
    asksForCurrentJob: (label) => CURRENT_JOB.test(String(label || '')) && !/\b(last|latest|recent|previous)\b/i.test(label),
    isOngoing,
    howMany,
    getWebsites,
    totalExperienceMonths,
    totalExperienceYears,
    firstClause,
    getValueAliases,
    dialCodeForCountry,
    parseDate,
    allowsOtherOption,
    asksForBoard,
    givesDegrees,
    dateOrderFor,
    isoDate,
    findSavedAnswer,
    employerNamedIn,
    placeOf,
    forPeopleElsewhere,
    outsidersEnter,
    plainLabel,
    uploadKind,
    scanPageFields,
    isSensitiveField,
    isSensitiveText,
    getConfidenceScore,
    hintToWords,
    FIELD_TO_PROFILE,
    SECTION_OF_FIELD,
    DETECTION_RULES
  });
})();
