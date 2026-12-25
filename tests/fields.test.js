/**
 * What OriginFill would put in a field, going by its label, type and surroundings: the plan of a
 * dry run on small forms, with nothing typed.
 */
const path = require('path');

loadContentScripts();
loadExtensionScript(path.join(__dirname, '../content/detector.js'));

const PROFILE = {
  id: 'p',
  personal: {
    firstName: 'Asha', lastName: 'Verma', email: 'asha@example.com', phone: '+91 98765 43210', phoneCountryCode: '+91', address: '12 MG Road',
    city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India', linkedIn: 'https://linkedin.com/in/asha', github: 'https://github.com/asha', websites: ['https://asha.dev']
  },
  education: [{ institution: 'JNTU Hyderabad', degree: 'B.Tech', fieldOfStudy: 'Computer Science', gpa: '8.6', startYear: '2018', endYear: '2022' }],
  workExperience: [{ company: 'Infotech', jobTitle: 'Software Engineer', location: 'Hyderabad, India', startDate: '2022-07', isCurrent: true }],
  skills: ['Python', 'SQL'],
  application: { previouslyEmployed: 'No', referralSource: 'LinkedIn' },
  answers: [{ question: 'contact your current employer', answer: 'No' }],
  faq: {
    authorizedToWork: 'Yes', requireSponsorship: 'No', authorizedToWorkUS: 'No', requireSponsorshipUS: 'Yes', dateOfBirth: '05/08/2000', disability: 'No', majorIllness: 'No',
    passport: 'Yes', willingToRelocate: 'Yes', shifts: 'Yes', drugTest: 'Yes', backgroundCheck: 'Yes', criminalRecord: 'No', backlogs: '0', expectedSalary: '12 LPA', veteran: 'I am not a veteran',
    gender: 'Female', ethnicity: 'Asian', nonCompete: 'No', securityClearance: 'No', consent: 'Yes'
  }
};

const FORMS = {
  text: (label) => `<label for="x">${label}</label><input id="x">`,
  email: (label) => `<label for="x">${label}</label><input id="x" type="email">`,
  tel: (label) => `<label for="x">${label}</label><input id="x" type="tel">`,
  url: (label) => `<label for="x">${label}</label><input id="x" type="url">`,
  file: (label) => `<label for="x">${label}</label><input id="x" type="file" accept=".pdf,.docx">`,
  area: (label) => `<label for="x">${label}</label><textarea id="x"></textarea>`,
  box: (label) => `<label><input type="checkbox" id="x"> ${label}</label>`,
  yesNo: (label) => `<fieldset><legend>${label}</legend><label><input type="radio" name="q" value="1"> Yes</label><label><input type="radio" name="q" value="0"> No</label></fieldset>`
};

/** The value planned for the only field of a form, or undefined when it's left to the person. */
function plan(html) {
  document.body.innerHTML = `<form>${html}</form>`;
  const rows = OriginFillFiller.describeFields(PROFILE, 'generic').filter(r => r.action === 'fill');
  return rows.length ? rows[0] : undefined;
}
const valueFor = (kind, label) => (plan(FORMS[kind](label)) || {}).value;

const LEFT_ALONE = undefined;

describe('your own details, whatever the document they are printed on', () => {
  test.each([
    ['First Name (as on passport)', 'Asha'],
    ['Last Name (as in passport)', 'Verma'],
    ['Full Name (as per passport)', 'Asha Verma'],
    ['Full Name as per Aadhaar', 'Asha Verma'],
    ['Name as per PAN card', 'Asha Verma'],
    ['Date of Birth (as per passport)', '05/08/2000'],
    ['What location are you currently based in?', 'Hyderabad, Telangana, India'],
    ['Degree CGPA', '8.6'],
    ['College GPA', '8.6'],
    ['Current Company', 'Infotech'],
    ['Passport number', LEFT_ALONE],
    ['Work permit number', LEFT_ALONE],
    ['Which countries are you authorized to work in?', LEFT_ALONE]
  ])('%s', (label, value) => expect(valueFor('text', label)).toBe(value));
});

describe('questions that only mention something in the profile', () => {
  test.each([
    'What interests you about our company?', 'If yes, please state details', '10th School Name', '12th College Name', 'What has been your major achievement',
    'Mobile operating system', 'Reason for leaving your current company', 'Race condition debugging experience', 'Experience working with veterans',
    'Have you ever worked with Salesforce?', 'Have you worked for a competitor?', 'How many years of Java experience do you have?'
  ])('%s', label => expect(valueFor('text', label)).toBe(LEFT_ALONE));

  test.each([
    'Describe a race condition you have debugged', 'How do you promote gender diversity?', 'Describe your experience working with veterans',
    'Tell us about working with patients with chronic disease'
  ])('%s', label => expect(valueFor('area', label)).toBe(LEFT_ALONE));

  it('ignores the name of a box whose question says otherwise', () => {
    expect(plan('<label for="x">Which company are you most excited about and why?</label><input id="x" name="company">')).toBe(LEFT_ALONE);
    expect(plan('<label for="x">Father\'s mobile</label><input id="x" name="mobile">')).toBe(LEFT_ALONE);
  });
});

describe('asked for, or only mentioned', () => {
  test.each([
    'What tools do you use in your current role?', 'What do you like about your current role?', 'What are your duties in your current position?', 'What does your current company do?',
    'What did you like about your last company?', 'Which company do you admire?', 'What company would you like to work for next?', 'Where is your current employer based?', 'Time at current company',
    'Tools used in current role', 'Date of joining current company', 'What did your degree teach you?', 'What was your favourite subject at university?', 'Which university has the best course?',
    'What brought you to this city?', 'What languages are spoken in your country?', 'When did you move to your current address?', 'Country where you studied', 'Last role end date'
  ])('%s', label => expect(valueFor('text', label)).toBe(LEFT_ALONE));

  test.each([
    ['What is your current role?', 'Software Engineer'],
    ["What's your current job title?", 'Software Engineer'],
    ['What is your current role at Infotech?', 'Software Engineer'],
    ['Most recent role', 'Software Engineer'],
    ['Position held at last company', 'Software Engineer'],
    ['What company do you currently work for?', 'Infotech'],
    ['What is the name of your current employer?', 'Infotech'],
    ['Where do you currently work?', 'Infotech'],
    ['Who do you work for?', 'Infotech'],
    ['Currently working at (company)', 'Infotech'],
    ['Which university did you graduate from?', 'JNTU Hyderabad'],
    ['Where did you study?', 'JNTU Hyderabad'],
    ['Where did you get your degree?', 'JNTU Hyderabad'],
    ['Name of the college you graduated from', 'JNTU Hyderabad'],
    ['College where you completed your degree', 'JNTU Hyderabad'],
    ['What did you study?', 'Computer Science'],
    ['What did you study at university?', 'Computer Science'],
    ['What is your degree in?', 'Computer Science'],
    ['What subject is your degree in?', 'Computer Science'],
    ['What degree do you have?', 'B.Tech'],
    ['What is your highest qualification and from which university?', 'B.Tech'],
    ['When did you complete your degree?', '2022'],
    ['When did you graduate college?', '2022'],
    ['In which city do you live?', 'Hyderabad'],
    ['Which state are you a resident of?', 'Telangana']
  ])('%s', (label, value) => expect(valueFor('text', label)).toBe(value));

  it('goes by a heading beside the question', () => {
    expect(valueFor('text', 'What do you do? (job title)')).toBe('Software Engineer');
  });

  it('a name behind the box doesn\'t bring the answer back', () => {
    expect(plan('<label for="x">What tools do you use in your current role?</label><input id="x" name="job_title">')).toBe(LEFT_ALONE);
  });
});

describe('marks and grades', () => {
  const grade = (gpa, label, attrs = '') => {
    document.body.innerHTML = `<form><label for="x">${label}</label><input id="x" ${attrs}></form>`;
    const education = [{ ...PROFILE.education[0], gpa }];
    const [row] = OriginFillFiller.describeFields({ ...PROFILE, education }, 'generic');
    return row && (row.value || row.note);
  };

  test.each(['Graduation percentage', 'Degree percentage', 'UG percentage', 'Aggregate percentage', 'B.Tech percentage', 'Marks obtained in graduation', 'What is your percentage in graduation?', 'Graduation %'])('%s', (label) => {
    expect(grade('82%', label)).toBe('82%');
    expect(grade('82', label)).toBe('82');
    expect(grade('8.6', label)).toBe('This asks for a percentage; your profile has "8.6"');
  });

  it('either will do when the form says so', () => {
    expect(grade('8.6', 'Percentage / CGPA')).toBe('8.6');
    expect(grade('82%', 'CGPA or percentage')).toBe('82%');
  });

  it('no percentage in a number box for a GPA', () => {
    expect(grade('82%', 'CGPA', 'type="number"')).toBe('This asks for a GPA; your profile has "82%"');
    expect(grade('82%', 'CGPA')).toBe('82%');
    expect(grade('8.6/10', 'CGPA', 'type="number"')).toBe('8.6/10');
  });

  test.each(['Entrance exam percentage', 'What percentage of the time can you travel?', '10th percentage', 'Percentage of equity expected', 'JEE score', 'High school percentage'])('not %s', (label) => {
    expect(valueFor('text', label)).toBe(LEFT_ALONE);
  });
});

describe('yes / no questions put the other way round', () => {
  test.each([
    'Do you require a work permit to work in Germany?', 'Do you have any restrictions on your right to work in the UK?', 'Have you ever failed or refused a drug test?',
    'Have you ever failed a background check?', 'Has your licence ever been suspended or revoked?', 'Is there anything that would prevent you from relocating?',
    'Do you have any restrictions on working night shifts?', 'Can you perform the essential functions of this job with or without accommodation?',
    'Are you eligible for a security clearance?', 'Are you willing to sign a non-compete agreement?', 'Are you free of any medical conditions?', 'Have you cleared all your backlogs?',
    'Do you have a Bachelor\'s degree?', 'Do you have a degree in Computer Science?', 'Are you legally authorized to work in the United States and do not require sponsorship?'
  ])('%s', label => expect(valueFor('yesNo', label)).toBe(LEFT_ALONE));

  test.each([
    ['Are you willing to undergo a criminal background check?', 'Yes'],
    ['We are unable to sponsor visas for this role. Are you legally authorized to work in the United States?', 'No'],
    ['Are you authorized to work in the US without sponsorship?', 'No'],
    ['May we contact your current employer?', 'No']
  ])('%s', (label, value) => expect(valueFor('yesNo', label)).toBe(value));

  it('says "Yes, please check" when the company asked about is in your work history', () => {
    expect(plan(FORMS.yesNo('Are you currently employed by Infotech or its subsidiaries?'))).toMatchObject({ value: 'Yes', note: expect.stringMatching(/please check/) });
  });
});

describe('e-mail, phone and link boxes that ask for something else', () => {
  test.each([['Email address *', true], ['Confirm email', true], ['Username', true], ['', true], ['Reference email', false], ['Emergency contact email', false],
    ['Manager\'s email', false], ['Referrer email', false], ['Company email', false], ['Work email', false], ['Office email id', false], ['Alternate email', false]])('email: %s', (label, yours) => {
    expect(valueFor('email', label)).toBe(yours ? 'as***@example.com' : LEFT_ALONE);
  });

  test.each([['Phone', '***3210'], ['WhatsApp number', '***3210'], ['', '***3210'], ['Pincode', '500001'], ['Expected salary', '12 LPA'], ['Aadhaar number', LEFT_ALONE], ['OTP', LEFT_ALONE],
    ['Father\'s mobile', LEFT_ALONE], ['Emergency contact number', LEFT_ALONE], ['Nominee phone', LEFT_ALONE], ['Reference phone', LEFT_ALONE], ['Alternate mobile number', LEFT_ALONE], ['Work phone', LEFT_ALONE], ['Phone (Work)', LEFT_ALONE], ['Home phone', '***3210'], ['Working mobile number', '***3210']])('tel: %s', (label, value) => {
    expect(valueFor('tel', label)).toBe(value);
  });

  test.each([['Website', 'https://asha.dev'], ['LinkedIn', 'https://linkedin.com/in/asha'], ['', 'https://asha.dev'], ['Company website', LEFT_ALONE], ['Twitter', LEFT_ALONE], ['Stack Overflow', LEFT_ALONE]])('url: %s', (label, value) => {
    expect(valueFor('url', label)).toBe(value);
  });
});

describe('what real forms ask (checked on live applications)', () => {
  const planAll = (html) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillFiller.describeFields(PROFILE, 'generic').filter(r => r.action !== 'unrecognised' && r.action !== 'leave');
  };
  // Every box has a name of its own (Ashby)
  const boxes = (question, options) => `<fieldset><label for="none">${question}</label>${options.map((o, i) =>
    `<div><span><input type="checkbox" id="b${i}" name="${o}"></span><label for="b${i}">${o}</label></div>`).join('')}</fieldset>`;

  test.each([
    ['What is your racial/ethnic identity?', ['American Indian or Alaska Native', 'Asian', 'Hispanic or Latino', 'White'], 'Asian'],
    ['What is your gender identity?', ['Man', 'Woman', 'Trans', 'Non-Binary/Gender Non-Conforming'], 'Female'],
    ['What is your veteran status?', ['I do not identify as a veteran', 'Disabled Veteran', 'Recently Separated Veteran'], 'I am not a veteran']
  ])('%s is one question, whatever its answers mention', (question, options, value) => {
    const rows = planAll(boxes(question, options));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: question, control: 'checkboxGroup', value });
  });

  it('statements to choose from are one question, not things to agree to', () => {
    const visa = ['I will be based in the US and need visa support', 'I can be based in Germany and do not need visa support'];
    expect(planAll(boxes('Where would you be based?', visa)).filter(r => r.action === 'fill')).toEqual([]);
    expect(planAll(boxes('Do you agree?', ['I agree to the privacy policy', 'I certify that my answers are true'])).filter(r => r.action === 'fill')).toHaveLength(2);
  });

  it('the end date of a job you still have is not missing', () => {
    const box = (id, label, extra = '') => `<label for="${id}">${label}</label><input id="${id}" ${extra}>`;
    const job = (current) => `<div class="employment-form">${box('company-name-0', 'Company name')}${box('end-date-year-0', 'End date year', 'required')}
      ${current ? box('current-role-0_1', 'Current role', 'type="checkbox"') : ''}</div>`;
    expect(planAll(job(true)).map(r => [r.fieldType, r.action])).toEqual([['company', 'fill'], ['isCurrent', 'fill']]);
    expect(planAll(job(false))[1]).toMatchObject({ action: 'skip', note: 'You still work here, but the form wants an end date' });
  });

  it('a question after a list of schools is about the latest one', () => {
    const schools = [{ institution: 'IIT Bombay', degree: 'M.Tech', endYear: '05/2022' }, { institution: 'JNTU', degree: 'B.Tech', endYear: '2020' }];
    const rowsOf = (labels) => {
      document.body.innerHTML = `<form>${labels.map((label, i) => `<label for="e${i}">${label}</label><input id="e${i}">`).join('')}</form>`;
      return OriginFillFiller.describeFields({ ...PROFILE, education: schools }, 'generic').map(r => r.value);
    };
    expect(rowsOf(['College', 'Year of graduation', 'College', 'Year of graduation', 'When did you graduate?'])).toEqual(['IIT Bombay', '2022-05', 'JNTU', '2020', '2022-05']);
    expect(rowsOf(['College', 'Year of graduation', 'What year did you graduate?'])).toEqual(['IIT Bombay', '2022-05', '2022-05']);
    // Blocks of questions
    expect(rowsOf(['Which college did you attend?', 'When did you graduate?', 'Which college did you attend?', 'When did you graduate?'])).toEqual(['IIT Bombay', '2022-05', 'JNTU', '2020']);
  });

  it('the portfolio is given each time it is asked for, another website only when there is one', () => {
    const rows = planAll(['Portfolio URL', 'Other website', 'Please add a link for us to access your portfolio'].map((label, i) => `<label for="w${i}">${label}</label><input id="w${i}">`).join(''));
    expect(rows.map(r => [r.label, r.value])).toEqual([['Portfolio URL', 'https://asha.dev'], ['Please add a link for us to access your portfolio', 'https://asha.dev']]);
  });

  it('the address goes in parts when the form has boxes for them', () => {
    const rows = planAll('<label for="a">Address</label><textarea id="a"></textarea><label for="c">City</label><input id="c">');
    expect(rows.map(r => r.value)).toEqual(['12 MG Road', 'Hyderabad']);
  });

  it('questions whose boxes share a name stay apart', () => {
    const gender = ['Man', 'Woman', 'Prefer not to disclose'];
    const veteran = ['Disabled Veteran', 'I do not identify as a veteran', 'Prefer not to disclose'];
    const rows = planAll(boxes('What is your gender identity?', gender) + boxes('What is your veteran status?', veteran));
    expect(rows.map(r => [r.label, r.value])).toEqual([['What is your gender identity?', 'Female'], ['What is your veteran status?', 'I am not a veteran']]);
  });

  it('a short question above long explanations', () => {
    const long = '<div><p>Hispanic or Latino - A person of Spanish culture or origin.</p><p>White (Not Hispanic or Latino) - A person with origins in Europe.</p></div>'.repeat(4);
    const races = ['Hispanic or Latino', 'White (Not Hispanic or Latino)', 'Asian (Not Hispanic or Latino)'];
    expect(plan(boxes('Race', races).replace('</label><div>', `</label>${long}<div>`))).toMatchObject({ label: 'Race', value: 'Asian' });
    const rules = `<div><p>${'There are countries where we cannot hire. '.repeat(8)}You need to be authorized to work from your home location.</p></div>`;
    expect(planAll(`<fieldset><label for="none">Do you have a valid passport?</label>${rules}<div><label><input type="radio" name="q"> Yes</label><label><input type="radio" name="q"> No</label></div></fieldset>`)[0])
      .toMatchObject({ label: 'Do you have a valid passport?', value: 'Yes' });
  });

  it('no question at all: the options tell what is asked, not the first of them', () => {
    const radios = (options) => options.map(o => `<label><input type="radio" name="q" required> ${o}</label>`).join('');
    expect(plan(radios(['Hispanic or Latino', 'White', 'Black or African American', 'Asian']))).toMatchObject({ value: 'Asian' });
    expect(plan(radios(['Male', 'Female', 'Others']))).toMatchObject({ value: 'Female' });
    expect(plan(radios(['Yes', 'No']))).toBe(LEFT_ALONE);
  });

  test.each([
    ['What is your veteran status?', ['Active Duty Wartime or Campaign Badge Veteran', 'Disabled Veteran', 'I do not identify as a veteran', 'Prefer not to disclose'], 'I do not identify as a veteran'],
    ['Do you identify as a person with a disability?', ['Cognitive', 'Physical', 'I do not identify as a person with a disability', 'Prefer not to disclose'], 'I do not identify as a person with a disability'],
    ['What is your gender identity?', ['Non-Binary/Gender Non-Conforming', 'Man', 'Woman', 'Trans'], 'Woman'],
    ['Race', ['Hispanic or Latino', 'White (Not Hispanic or Latino)', 'Asian (Not Hispanic or Latino)', 'Two or More Races (Not Hispanic or Latino)'], 'Asian (Not Hispanic or Latino)']
  ])('%s picks the right answer', (question, options, expected) => {
    const { candidates } = OriginFillFAQ.find(PROFILE, question, '');
    expect((OriginFillFuzzyMatch.pickOption(options.map(text => ({ text })), candidates) || {}).text).toBe(expected);
  });

  it('but several declarations stay apart', () => {
    const rows = planAll(boxes('Declarations', ['I agree to the privacy policy', 'I certify that my answers are true', 'I would like to receive the newsletter']));
    expect(rows.filter(r => r.action === 'fill').map(r => r.label)).toEqual(['I agree to the privacy policy', 'I certify that my answers are true']);
  });

  it('a question at the end of a long introduction (Lever)', () => {
    const intro = 'As part of our commitment to a diverse workplace, we invite you to share this with us. '.repeat(5);
    expect(plan(`<div><div><div>${intro}Please select the option that best describes your gender:<span>✱</span></div></div><ul>
      ${['Male', 'Female', 'Others'].map(o => `<li><label><input type="radio" name="g" value="${o}" required><span>${o}</span></label></li>`).join('')}</ul></div>`))
      .toMatchObject({ label: 'Please select the option that best describes your gender', value: 'Female' });
  });

  it('an employment block known by its markup only (Greenhouse)', () => {
    const box = (id, label, type = 'text') => `<div class="text-input-wrapper"><label for="${id}">${label}</label><input id="${id}" type="${type}"></div>`;
    const entry = (n) => `<div class="employment-form">${box(`company-name-${n}`, 'Company name')}${box(`title-${n}`, 'Title')}
      <div class="date-row">${box(`start-date-month-${n}`, 'Start date month')}${box(`start-date-year-${n}`, 'Start date year', 'number')}
      ${box(`end-date-year-${n}`, 'End date year', 'number')}<input type="checkbox" id="current-role-${n}_1" name="current-role-${n}"><label for="current-role-${n}_1">Current role</label></div></div>`;
    const rows = planAll(`<div class="employment--container">${entry(0)}</div>`);
    expect(rows.map(r => [r.fieldType, r.index])).toEqual([['company', 0], ['jobTitle', 0], ['workStartDate', 0], ['workStartDate', 0], ['isCurrent', 0]]);
    expect(rows[1].value).toBe('Software Engineer');
  });

  it('a form is not taken for its employment part', () => {
    expect(planAll('<div class="employment-form"><label for="e">Email</label><input id="e" type="email"><label for="c">City</label><input id="c"></div>').map(r => r.fieldType)).toEqual(['email', 'city']);
  });

  it('"Location" is where you live, or where the job was', () => {
    const contact = '<label for="n">Name</label><input id="n"><label for="l">Location</label><input id="l">';
    expect(planAll(contact)[1]).toMatchObject({ fieldType: 'currentLocation', value: 'Hyderabad, Telangana, India' });
    const job = '<div><label for="c">Company</label><input id="c"><label for="t">Job title</label><input id="t"><label for="l">Location</label><input id="l"></div>';
    expect(planAll(`<label for="n">Name</label><input id="n">${job}`)[3]).toMatchObject({ fieldType: 'workLocation', value: 'Hyderabad, India' });
    expect(plan('<label for="l">Department office</label><input id="l" name="location">')).toBe(LEFT_ALONE);
    // The filters above a list of jobs
    expect(planAll('<label for="d">Team</label><input id="d"><label for="l">Location</label><select id="l"><option>All</option><option>Hyderabad</option></select>')).toEqual([]);
  });

  it('a lone "I acknowledge" says what', () => {
    const lone = (question) => `<fieldset><legend>${question}</legend><div><input type="checkbox" id="a" required><label for="a">I acknowledge</label></div></fieldset>`;
    expect(plan(lone('Please read our Candidate Privacy Notice and acknowledge it.'))).toMatchObject({ label: 'Please read our Candidate Privacy Notice and acknowledge it. — I acknowledge', value: 'Yes' });
    expect(planAll(lone('You waive your right to a jury trial and accept the arbitration agreement.'))[0].action).toBe('skip');
  });

  test.each([
    ['If located in the US, in what city and state do you reside?', LEFT_ALONE],
    ['If you live in California, what is your city?', LEFT_ALONE],
    ['If you are based in India, which city do you live in?', 'Hyderabad'],
    ['Please confirm your city, province and timezone.', 'Hyderabad, Telangana, India'],
    ['City / State', 'Hyderabad, Telangana, India'],
    ['School city and state', LEFT_ALONE],
    ['What city/country will you work from?', 'Hyderabad, Telangana, India'],
    ['Where do you plan on working from (for payroll tax purposes)?', 'Hyderabad, Telangana, India'],
    ['What is your anticipated graduation month and year?', '2022'],
    ['What year did you graduate?', '2022'],
    ['Which year will you be graduating in?', '2022'],
    ['Graduating year', '2022'],
    ['What year did you graduate from high school?', LEFT_ALONE],
    ['High school GPA', LEFT_ALONE],
    ['High school qualification or equivalent', LEFT_ALONE],
    ['Highest qualification', 'B.Tech'],
    ['High school graduation date', LEFT_ALONE],
    ['What is your GPA?', '8.6'],
    ['What year did you graduate from 12th?', LEFT_ALONE],
    ['Which years did you work there?', LEFT_ALONE],
    ['Preferred Last Name', 'Verma'],
    ['Current Address (Country)', 'India'],
    ['Current Address (Postal Code)', '500001'],
    ['Current Address (Province - if applicable)', 'Telangana'],
    ['Where are you presently located?', 'Hyderabad, Telangana, India'],
    ['Address - City', 'Hyderabad'],
    ['Address (street, city, state, zip)', '12 MG Road, Hyderabad, Telangana 5000...'],
    ['Permanent Address', '12 MG Road, Hyderabad, Telangana 5000...'],
    ['Street address', '12 MG Road'],
    ['Company address with city and country', LEFT_ALONE],
    ['Which U.S. State or Canadian Province do you reside in?', LEFT_ALONE],
    ['Which state do you live in?', 'Telangana'],
    ['Please email me about future job openings', LEFT_ALONE],
    ['Legal Name (if different than above)', LEFT_ALONE],
    ['Would you like to include your LinkedIn profile, personal website or blog?', 'https://linkedin.com/in/asha'],
    ['What’s the name you’d prefer us to use throughout the interview process?', 'Asha'],
    ['[Optional] Preferred Full Name (The name that you would like to be referred to as.)', 'Asha Verma'],
    ['How did you get to know about this role?', 'LinkedIn'],
    ['How’d you hear about this role?', 'LinkedIn']
  ])('%s', (label, value) => expect(valueFor('text', label)).toBe(value));

  test.each([
    ['Are you currently, or have you previously, worked for Instacart?', 'No'],
    ['Have you been employed by Lyft, or any subsidiary or affiliate of Lyft, in the past?', 'No'],
    ['Have you previously been employed by Flexport or any of its entities; or by an agency representing Flexport?', 'No'],
    ['Have you ever, or are you currently working at Gusto in any capacity?', 'No'],
    ['Have you been employed by Infotech in the past?', 'Yes'],
    ['Have you ever been employed by a government agency?', LEFT_ALONE],
    ['Are you currently working for another company?', LEFT_ALONE]
  ])('%s', (label, value) => expect(valueFor('yesNo', label)).toBe(value));

  test.each([
    ['<div role="group" aria-labelledby="u"><div id="u">Cover Letter</div><label for="x">Attach</label><input id="x" type="file"></div>', 'Cover Letter'],
    ['<div><label for="cover_letter">Attach</label><input id="cover_letter" type="file"></div>', 'Cover letter'],
    ['<div><div class="application-label">Your transcript<span>✱</span></div><div><label>Upload file<input id="x" type="file"></label></div></div>', 'Your transcript'],
    ['<div><label for="x">Upload your transcript</label><input id="x" type="file"></div>', 'Upload your transcript']
  ])('an upload is called what it is for', (html, label) => {
    document.body.innerHTML = html;
    expect(OriginFillDetector.getInputLabel(document.querySelector('input'))).toBe(label);
  });
});

describe('questions with a tip about the list', () => {
  it('is still the college list', () => {
    const list = (label) => `<label for="x">${label}</label><select id="x"><option value="">Select</option><option>JNTU Hyderabad</option><option>Other (School Not Listed)</option></select>`;
    expect(plan(list('Which university are you currently attending or did you last attend? Please select "Other (School Not Listed)" if your school is not listed.')).fieldType).toBe('institution');
    expect(plan(list('Please tell us how you heard about this opportunity.')).fieldType).toBe('referralSource');
  });

  test.each(['If you select Other, enter your college', 'College name (if not listed)', 'If your university is not listed, please select Other and enter its name here'])('is the box after it: %s', label => {
    expect(valueFor('text', label)).toBe(LEFT_ALONE);
  });
});

describe('explanations under a question', () => {
  const choice = (title, text) => `<fieldset><legend><span>${title}<sup aria-hidden="true">*</sup><span>Required</span></span><div>${text}</div></legend>
    ${['Female', 'Male', 'Yes', 'No'].map(o => `<label><input type="radio" name="q"> ${o}</label>`).join('')}</fieldset>`;

  it('are not part of it', () => {
    expect(plan(choice('Gender Identity', 'This information is only used as demographic data and will in no way have an impact on any decisions.'))).toMatchObject({ label: 'Gender Identity', value: 'Female' });
    expect(plan(choice('Do you have a valid passport?', 'We may ask you for a copy later.')).value).toBe('Yes');
  });

  it('are not, next to it', () => {
    const options = '<div><label><input type="radio" name="q"> Female</label><label><input type="radio" name="q"> Male</label></div>';
    const text = '<p>We use this for statistics only.</p>';
    expect(plan(`<div><p>Gender</p>${text}${options}</div>`)).toMatchObject({ label: 'Gender', value: 'Female' });
    expect(plan(`<section><p>Gender</p>${text}<div>${options}</div></section>`)).toMatchObject({ label: 'Gender', value: 'Female' });
  });

  it('are, when they say what is asked', () => {
    // Sponsorship (Yes), not authorization (No)
    expect(plan(choice('Work authorization', 'We need to know whether you require sponsorship to work in the United States.')).value).toBe('Yes');
    expect(plan(choice('Work authorization', 'Your answer should say if you have any restrictions.'))).toBe(LEFT_ALONE);
  });
});

describe('uploads', () => {
  test.each(['Resume', 'Upload your CV', 'Résumé / CV *', 'Curriculum Vitae', 'Attach', 'Choose file', ''])('résumé: "%s"', label => {
    expect(valueFor('file', label)).toBe('(your résumé)');
  });

  test.each(['Cover letter', 'Passport copy', '10th marks memo', '12th marksheet', 'Latest payslip', 'PAN card', 'ID proof', 'Certificates', 'Assignment', 'Photo', 'Offer letter',
    'Autofill from resume', 'Relieving letters', 'NOC from institute'])('something else: "%s"', label => {
    expect(valueFor('file', label)).toBe(LEFT_ALONE);
  });

  it('reads the group a bare "Attach" button is in (Greenhouse)', () => {
    const upload = (title) => `<div role="group" aria-labelledby="t"><div id="t">${title}</div><label for="x">Attach</label><input type="file" id="x" accept=".pdf"></div>`;
    expect(plan(upload('Resume/CV')).fieldType).toBe('resume');
    expect(plan(upload('Cover Letter'))).toBe(LEFT_ALONE);
  });

  it('reads what the upload is named by, not its button (Workable)', () => {
    const upload = (id, title) => `<span id="${id}t">${title}</span><label for="${id}" id="${id}b">Choose file</label><input type="file" id="${id}" accept=".pdf" aria-labelledby="${id}t ${id}b">`;
    document.body.innerHTML = `<form>${upload('a', 'Photo ')}${upload('b', 'Resume ')}</form>`;
    const fields = OriginFillGeneric.getFields({ profile: PROFILE }).filter(f => f.fieldType === 'resume');
    expect(fields.map(f => f.element.id)).toEqual(['b']);
  });

  it('never guesses when there are two unnamed uploads', () => {
    expect(plan('<input type="file" accept=".pdf"><input type="file" accept=".pdf">')).toBe(LEFT_ALONE);
  });
});

describe('lists', () => {
  const list = (label, options, attributes = '') => `<form><label for="x">${label}</label><select id="x" ${attributes}><option value="">Select</option>${options.map(o => `<option>${o}</option>`).join('')}</select></form>`;
  const fill = async (html, changes = {}) => {
    document.body.innerHTML = html;
    const profile = { ...PROFILE, personal: { ...PROFILE.personal, ...changes.personal }, faq: { ...PROFILE.faq, ...changes.faq } };
    const report = await OriginFillFiller.fillAll(profile, 'generic', { fillDelay: 0 });
    return { picked: Array.from(document.querySelector('#x').selectedOptions).map(o => o.textContent).filter(o => o !== 'Select'), rows: report.results };
  };
  const cities = { faq: { preferredLocation: 'Pune, Hyderabad' } };

  test.each([
    ['the first choice', 'Preferred location', ['Bengaluru', 'Hyderabad', 'Pune'], ['Pune']],
    ['the next one when the first isn\'t there', 'Preferred location', ['Bengaluru', 'Hyderabad', 'Chennai'], ['Hyderabad']],
    ['with its state', 'Preferred location', ['Hyderabad, Telangana', 'Pune, Maharashtra'], ['Pune, Maharashtra']],
    ['the second for a second preference', 'Second preference location', ['Bengaluru', 'Hyderabad', 'Pune'], ['Hyderabad']],
    ['nothing when none is there', 'Preferred location', ['Bengaluru', 'Anywhere in India'], []]
  ])('preferred city: %s', async (_, label, options, expected) => expect((await fill(list(label, options), cities)).picked).toEqual(expected));

  it('preferred cities: all of them where several can be picked', async () => {
    expect((await fill(list('Preferred locations', ['Bengaluru', 'Hyderabad', 'Pune'], 'multiple'), cities)).picked).toEqual(['Hyderabad', 'Pune']);
  });

  test.each([
    ['+91', ['+1', '+44', '+91'], '+91'],
    ['+91', ['United States (+1)', 'India (+91)', 'Canada (+1)'], 'India (+91)'],
    ['+91', ['US +1', 'IN +91', 'CA +1'], 'IN +91'],
    ['+91', ['United States', 'India', 'Canada'], 'India'],
    ['+1', ['United States (+1)', 'India (+91)', 'Canada (+1)'], 'Canada (+1)']
  ])('dial code %s in %j', async (code, options, expected) => {
    const { picked } = await fill(list('Country code', options), { personal: { phoneCountryCode: code, country: code === '+1' ? 'Canada' : 'India' } });
    expect(picked).toEqual([expected]);
  });
});

describe('the report', () => {
  it('has a row for each of two fields with the same label', async () => {
    document.body.innerHTML = `<form><label for="a">Gender</label><select id="a"><option value="">Select</option><option>Female</option><option>Male</option></select>
      <label for="b">Gender</label><select id="b"><option value="">Select</option><option>One</option><option>Two</option></select></form>`;
    const { results } = await OriginFillFiller.fillAll(PROFILE, 'generic', { fillDelay: 0 });
    expect(results.map(r => [r.field, r.status])).toEqual([['Gender', 'success'], ['Gender', 'failed']]);
  });
});

describe('lone tick boxes', () => {
  test.each([
    ['Permanent address same as current address', LEFT_ALONE], ['Contact me by email', LEFT_ALONE], ['Send me job alerts by email', LEFT_ALONE], ['I consent to receive SMS messages', LEFT_ALONE],
    ['I have a disability', LEFT_ALONE], ['I am a protected veteran', LEFT_ALONE],
    ['I agree to the terms and conditions', 'Yes'], ['I certify the information is true', 'Yes'], ['No, I do not have a disability', 'Yes']
  ])('%s', (label, value) => expect(valueFor('box', label)).toBe(value));
});

describe('which entry a field belongs to', () => {
  const indexes = (html) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillGeneric.getFields({ profile: PROFILE }).map(f => [f.fieldType, f.index]);
  };
  const pair = (id, title) => `<div><span>${title}</span><div><select id="${id}m" aria-label="Month"><option>Month</option><option>May</option></select><select id="${id}y" aria-label="Year"><option>Year</option><option>2020</option></select></div></div>`;

  it('counts a month and its year as one date', () => {
    const entry = (n) => `<label for="s${n}">School</label><input id="s${n}">${pair(`f${n}`, 'From')}${pair(`t${n}`, 'To')}`;
    expect(indexes(`<h3>Education</h3>${entry(1)}${entry(2)}`)).toEqual([
      ['institution', 0], ['eduStartYear', 0], ['eduStartYear', 0], ['eduEndYear', 0], ['eduEndYear', 0],
      ['institution', 1], ['eduStartYear', 1], ['eduStartYear', 1], ['eduEndYear', 1], ['eduEndYear', 1]
    ]);
  });

  it('keeps later entries in step when one lacks a field (a current job has no end date)', () => {
    const box = (id, label) => `<label for="${id}">${label}</label><input id="${id}">`;
    expect(indexes(`<h3>Work experience</h3>${box('a', 'Company')}${box('b', 'Start date')}${box('c', 'Company')}${box('d', 'Start date')}${box('e', 'End date')}`))
      .toEqual([['company', 0], ['workStartDate', 0], ['company', 1], ['workStartDate', 1], ['workEndDate', 1]]);
  });

  it('follows numbers in the labels', () => {
    const box = (id, label) => `<label for="${id}">${label}</label><input id="${id}">`;
    expect(indexes(`<h3>Education</h3>${box('a', 'School 1')}${box('b', 'School 2')}${box('c', 'Degree 1')}${box('d', 'Degree 2')}`))
      .toEqual([['institution', 0], ['institution', 1], ['degree', 0], ['degree', 1]]);
  });
});

describe('languages and certifications from Settings → Skills & Extras', () => {
  const EXTRAS = { ...PROFILE, languages: ['English (Native)', 'Hindi (read, speak)'], certifications: ['AWS Solutions Architect', 'PMP'] };
  const row = (html, profile = EXTRAS) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillFiller.describeFields(profile, 'generic')[0] || {};
  };

  test.each(['What languages do you speak?', 'Languages known', 'Languages'])('%s', (label) => {
    expect(row(FORMS.text(label))).toMatchObject({ value: 'English (Native), Hindi (read, speak)', note: 'From your profile' });
  });

  it('an answer under Common questions comes first', () => {
    expect(row(FORMS.text('What languages do you speak?'), { ...EXTRAS, faq: { ...PROFILE.faq, languages: 'English, Telugu' } })).toMatchObject({ value: 'English, Telugu', note: 'From your common answers' });
  });

  it('ticks each language, whatever is written beside it', async () => {
    document.body.innerHTML = `<form><fieldset><legend>Languages known</legend>${['English', 'Hindi', 'Tamil'].map(l => `<label><input type="checkbox" name="lang" value="${l}"> ${l}</label>`).join('')}</fieldset></form>`;
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentNode; } });
    const field = OriginFillGeneric.getFields({ profile: EXTRAS })[0];
    await OriginFillGeneric.fillField(field, 'x', { many: [['English (Native)', 'English'], ['Hindi (read, speak)', 'Hindi']], candidates: ['English (Native), Hindi (read, speak)'] });
    expect([...document.querySelectorAll('input:checked')].map(b => b.value)).toEqual(['English', 'Hindi']);
  });

  test.each(['Certifications', 'Certifications (if any)', 'Certification(s)', 'Professional certifications', 'Licenses & certifications', 'Certifications and licences', 'Please list any relevant certifications', 'What certifications do you hold?', 'Courses and certifications'])('%s', (label) => {
    expect(row(FORMS.text(label)).value).toBe('AWS Solutions Architect, PMP');
    expect(row(FORMS.area(label)).value).toBe('AWS Solutions Architect, PMP');
  });

  test.each(['Certification number', 'Certification name', 'Certification expiry date', 'Do you have any certifications?', 'Which certifications are you working towards?', 'What certifications does your team hold?', 'Birth certificate number'])('not %s', (label) => {
    expect(row(FORMS.text(label)).value).toBe(LEFT_ALONE);
  });

  it('nothing saved, nothing filled', () => {
    expect(row(FORMS.text('Certifications'), PROFILE).value).toBe(LEFT_ALONE);
  });
});

describe('what a form wants from people in other countries', () => {
  const zip = (country) => {
    document.body.innerHTML = `<form>${FORMS.text('Zip Code / Postal Code (Non-U.S. based candidates, please enter "00000")')}</form>`;
    const { value, note } = OriginFillFiller.describeFields({ ...PROFILE, personal: { ...PROFILE.personal, country } }, 'generic')[0];
    return [value, note];
  };

  it('is entered, to be checked', () => {
    expect(zip('India')).toEqual(['00000', 'The form asks for this outside the United States — please check']);
    expect(zip('USA')[0]).toBe('500001');
  });
});

describe('a graduation date in one list', () => {
  const pick = async (label, options, endYear) => {
    document.body.innerHTML = `<form><label for="s">${label}</label><select id="s"><option value="">Select</option>${options.map(o => `<option>${o}</option>`).join('')}</select></form>`;
    const profile = { ...PROFILE, education: [{ institution: 'IIT Bombay', degree: 'M.Tech', startYear: '2024', endYear }] };
    const [field] = OriginFillGeneric.getFields({ profile });
    const { note } = await OriginFillGeneric.fillField(field, endYear, { profile });
    return [document.getElementById('s').value, note];
  };

  test.each([
    ['Graduation date', ['Class of 2025', 'Class of 2026'], '05/2026', 'Class of 2026'],
    ['Graduation year', ['2022 - 2024', '2024 - 2026', '2026 - 2028'], '05/2026', '2024 - 2026'],
    ['Expected graduation date', ['May 2026', 'December 2026'], '12/2026', 'December 2026']
  ])('%s: %j, %s', async (label, options, end, expected) => {
    expect((await pick(label, options, end))[0]).toBe(expected);
  });

  it('says so when only the year is known', async () => {
    expect(await pick('Expected graduation date', ['May 2026', 'December 2026'], '2026')).toEqual(['', 'Your profile has only the year here — add the month in Settings']);
    expect((await pick('Expected graduation date', ['May 2027', 'December 2027'], '2026'))[1]).toBe('No option matches "2026"');
  });
});

describe('labels that say which one after the thing itself', () => {
  const value = (label, profile = {}) => {
    document.body.innerHTML = `<form>${FORMS.text(label)}</form>`;
    return (OriginFillFiller.describeFields({ ...PROFILE, ...profile }, 'generic')[0] || {}).value;
  };
  const answer = (label, faq) => value(label, { faq: { ...PROFILE.faq, ...faq } });

  test.each(['Phone (Work)', 'Phone - Work', 'Phone (Manager)', 'Mobile: Father', 'Name (Reference 1)', 'Email (Official)', 'Email (Company)', 'Address (Office)', 'Website (company)', 'LinkedIn (company)', 'Zip code (work)', 'State (issuing)'])('not yours: %s', (label) => {
    expect(value(label)).toBe(LEFT_ALONE);
  });

  test.each([['Phone (Home)', '***3210'], ['Phone (optional)', '***3210'], ['Phone (for interview scheduling)', '***3210'], ['Email (we never share it with your employer)', 'as***@example.com'], ['Email (work or personal)', 'as***@example.com'],
    ['City (current)', 'Hyderabad'], ['Name (First)', 'Asha'], ['Name - Last', 'Verma'], ['Name (Last, First)', 'Asha Verma'], ['Name (first and last)', 'Asha Verma']])('%s', (label, expected) => {
    expect(value(label)).toBe(expected);
  });

  test.each([['CTC (Current)', '9 LPA'], ['CTC (Expected)', '12 LPA'], ['CTC - Expected', '12 LPA'], ['CTC (Expected, in LPA)', '12 LPA'], ['Salary (current) per annum', '9 LPA'], ['Percentage (12th)', '88%'], ['Percentage (Class X)', '91%'], ['Location (preferred)', 'Pune']])('%s', (label, expected) => {
    expect(answer(label, { currentSalary: '9 LPA', expectedSalary: '12 LPA', tenthScore: '91%', twelfthScore: '88%', preferredLocation: 'Pune' })).toBe(expected);
  });

  it('the job and the school named', () => {
    const jobs = [{ company: 'Infotech', jobTitle: 'Engineer', isCurrent: true, startDate: '2022-03' }, { company: 'Tata', jobTitle: 'Analyst', startDate: '2020-01', endDate: '2022-02' }];
    const schools = [{ institution: 'IIT Bombay', degree: 'M.Tech' }, { institution: 'JNTU Hyderabad', degree: 'B.Tech' }];
    const mine = { workExperience: jobs, education: schools };
    expect(['Company (current)', 'Company (previous)', 'Job title - Previous', 'College (UG)', 'College (PG)', 'Education - College'].map(l => value(l, mine)))
      .toEqual(['Infotech', 'Tata', 'Analyst', 'JNTU Hyderabad', 'IIT Bombay', 'IIT Bombay']);
  });
});

describe('labels that name the job or school they mean', () => {
  const FULL = {
    ...PROFILE,
    workExperience: [
      { company: 'Infotech', jobTitle: 'Software Engineer', startDate: '2022-07', isCurrent: true },
      { company: 'Wipro', jobTitle: 'Analyst', startDate: '2020-01', endDate: '2022-06' },
      { company: 'TCS', jobTitle: 'Trainee', startDate: '2018-07', endDate: '2019-12' }
    ],
    education: [
      { institution: 'IIT Bombay', degree: 'M.Tech', fieldOfStudy: 'Data Science', endYear: '2020', gpa: '9.1' },
      { institution: 'JNTU Hyderabad', degree: 'B.Tech', fieldOfStudy: 'Computer Science', endYear: '2018', gpa: '76%' }
    ]
  };
  const answers = (labels, profile = FULL) => {
    document.body.innerHTML = `<form>${labels.map((label, i) => `<label for="n${i}">${label}</label><input id="n${i}">`).join('')}</form>`;
    const rows = OriginFillFiller.describeFields(profile, 'generic');
    return labels.map(label => (rows.find(r => r.label === label) || {}).value);
  };
  const notes = (labels, profile) => {
    document.body.innerHTML = `<form>${labels.map((label, i) => `<label for="n${i}">${label}</label><input id="n${i}" required>`).join('')}</form>`;
    return OriginFillFiller.describeFields(profile, 'generic').map(r => r.note);
  };

  it('the job you have and the one before', () => {
    expect(answers(['Current employer', 'Current designation', 'Previous employer', 'Previous designation'])).toEqual(['Infotech', 'Software Engineer', 'Wipro', 'Analyst']);
    expect(answers(['Previous company name', 'Previous job title'])).toEqual(['Wipro', 'Analyst']);
    expect(answers(['Previous employer 1', 'Previous employer 2', 'Previous job title 1', 'Previous job title 2', 'Previous employer 3'])).toEqual(['Wipro', 'TCS', 'Analyst', 'Trainee', undefined]);
    expect(answers(['Previous employer', 'Current employer'])).toEqual(['Wipro', 'Infotech']);
  });

  it('"last" is the latest one, or the one before when the form also asks for the current one', () => {
    expect(answers(['Last company', 'Last designation'])).toEqual(['Infotech', 'Software Engineer']);
    expect(answers(['Current company', 'Last company'])).toEqual(['Infotech', 'Wipro']);
    expect(answers(['Current / last company'])).toEqual(['Infotech']);
    expect(answers(['Current or previous employer'])).toEqual(['Infotech']);
  });

  it('a job that has ended is the previous one, and only "current" with a warning', () => {
    const between = { ...FULL, workExperience: [{ ...FULL.workExperience[0], isCurrent: false, endDate: '2026-03' }, ...FULL.workExperience.slice(1)] };
    expect(answers(['Previous employer'], between)).toEqual(['Infotech']);
    expect(notes(['Current employer'], between)).toEqual(['This job has ended in your profile — please check']);
    expect(notes(['Most recent employer'], between)).toEqual(['']);
    expect(notes(['Current employer'], FULL)).toEqual(['']);
  });

  it('someone in their first job has no previous one', () => {
    expect(answers(['Previous employer'], PROFILE)).toEqual([undefined]);
    expect(notes(['Previous employer'], PROFILE)).toEqual(['Your profile has 1 job; this is entry 2']);
  });

  it('UG and PG, in any order, with the boxes that follow', () => {
    expect(answers(['UG college', 'UG degree', 'UG percentage', 'PG college', 'PG degree', 'PG CGPA'])).toEqual(['JNTU Hyderabad', 'B.Tech', '76%', 'IIT Bombay', 'M.Tech', '9.1']);
    expect(answers(['Graduation college', 'Graduation year', 'Post graduation college', 'Post graduation year'])).toEqual(['JNTU Hyderabad', '2018', 'IIT Bombay', '2020']);
    expect(answers(['Undergraduate university', 'Undergraduate major', 'Graduate school', 'Graduate GPA'])).toEqual(['JNTU Hyderabad', 'Computer Science', 'IIT Bombay', '9.1']);
    document.body.innerHTML = `<form>${['UG college', 'Specialization', 'Year of passing', 'PG college', 'Specialization', 'Year of passing'].map((label, i) => `<label for="n${i}">${label}</label><input id="n${i}">`).join('')}</form>`;
    expect(OriginFillFiller.describeFields(FULL, 'generic').map(r => r.value)).toEqual(['JNTU Hyderabad', 'Computer Science', '2018', 'IIT Bombay', 'Data Science', '2020']);
  });

  it('no post-graduation in the profile: left empty, and says why', () => {
    expect(answers(['PG college', 'PG degree', 'UG college'], PROFILE)).toEqual([undefined, undefined, 'JNTU Hyderabad']);
    expect(notes(['PG college'], PROFILE)).toEqual(["Your profile has no master's degree — add it in Settings → Education, or leave this"]);
  });

  it('a label that lists several levels names none', () => {
    expect(answers(['Highest degree (Bachelor\'s, Master\'s, PhD)'])).toEqual(['M.Tech']);
    expect(answers(['Graduation year'])).toEqual(['2020']);
  });
});

describe('labels', () => {
  const labelOf = (html) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillDetector.getInputLabel(document.querySelector('#x'));
  };

  test.each([
    ['a currency sign before the box', '<div class="group"><label>Expected CTC</label><div><span>₹</span><input id="x"></div></div>', 'Expected CTC'],
    ['an icon before the box', '<div class="group"><label>Phone</label><div><span class="icon"><svg></svg></span><input id="x"></div></div>', 'Phone'],
    ['a dial code before the box', '<div class="group"><label>Mobile</label><div><span>+91</span><input id="x"></div></div>', 'Mobile'],
    ['a site prefix before the box', '<div class="group"><label>LinkedIn</label><div><span>https://</span><input id="x"></div></div>', 'LinkedIn'],
    ['a real label right before the box', '<span>City</span><input id="x">', 'City'],
    ['two labels, one of them an icon', '<label for="x"><svg><desc><p>SVGs not supported by this browser.</p></desc></svg></label><label for="x">Phone</label><input id="x">', 'Phone'],
    ['an upload named by its heading, not by its button (Workable)',
      '<span id="t">Resume</span><label for="x"><svg><desc><p>SVGs not supported by this browser.</p></desc></svg></label><label for="x" id="b">Choose file</label><input id="x" type="file" aria-labelledby="t b">', 'Resume Choose file'],
    ['a label for screen readers only', '<label for="x" style="display:none">City</label><input id="x">', 'City'],
    ['the last of several headings (Breezy)', '<div><h2>Experience</h2><h3>Work history</h3><a href="#">Add position</a><h3>Experience summary</h3><textarea id="x"></textarea></div>', 'Experience summary'],
    ['a "Required" of its own (Teamtailor)', '<label for="x">Name <sup aria-hidden="true">*</sup><span>Required</span></label><input id="x">', 'Name'],
    ['what the number is used for', '<div><label>Phone</label><input id="x"><small>We’ll only call you about this job.</small></div>', 'Phone'],
    ['a heading and a text under it', '<div><h3>Contact</h3><p>City</p><input id="x"></div>', 'Contact City'],
    ['what the form says is wrong', '<div><div><span>City</span></div><div><input id="x"><p role="alert">The City field is required.</p></div></div>', 'City'],
    ['a list with a hidden box of its own (Oracle)', '<div><label>City</label><div><input id="x" role="combobox"><input aria-hidden="true" tabindex="-1"></div></div>', 'City']
  ])('%s', (_, html, label) => expect(labelOf(html)).toBe(label));

  describe('far above the box', () => {
    const under = (label, depth) => `<div>${label}${'<div>'.repeat(depth)}<input id="x">${'</div>'.repeat(depth)}</div>`;
    test.each([
      ['a <label> that has lost its box', under('<label for="gone">City</label>', 7), 'City'],
      ['not one that belongs to another box', `${under('<label for="y">City</label>', 7)}<input id="y">`, ''],
      ['nor any other text', under('<p>Where you live</p>', 7), ''],
      ['nor past another box', `<div><label for="gone">City</label><div><input id="y">${under('', 4)}</div></div>`, '']
    ])('%s', (_, html, label) => expect(labelOf(html) || '').toBe(label));
  });
});

describe('a title before the name', () => {
  const titled = { ...PROFILE, personal: { ...PROFILE.personal, prefix: 'Ms' } };
  const titleFor = (label) => {
    document.body.innerHTML = `<form><label for="x">${label}</label><select id="x"><option value="">Select</option><option>Mr.</option><option>Ms.</option><option>Dr.</option></select></form>`;
    const row = OriginFillFiller.describeFields(titled, 'generic').find(r => r.fieldType === 'prefix');
    return row && row.value;
  };

  test.each(['Salutation', 'Title (Mr/Ms/Dr)', 'Prefix', 'Name prefix', 'Courtesy title', 'Title', 'Mr/Mrs/Ms'])('%s', label => expect(titleFor(label)).toBe('Ms'));
  test.each(['Job title', 'Current title', 'Title of your thesis', 'Phone prefix'])('not %s', label => expect(titleFor(label)).toBe(LEFT_ALONE));

  describe('called only "Title"', () => {
    const titles = (html) => {
      document.body.innerHTML = `<form>${html}</form>`;
      return OriginFillFiller.describeFields(titled, 'generic').filter(r => r.label === 'Title').map(r => [r.fieldType, r.value]);
    };
    const box = (id, label) => `<label for="${id}">${label}</label><input id="${id}">`;
    const typeAhead = '<label for="t">Title</label><input id="t" role="combobox" aria-autocomplete="list" aria-haspopup="listbox">';
    const YOURS = [['prefix', 'Ms']];

    it('a list says by its options whose title it means', () => {
      const list = (...options) => `<label for="t">Title</label><select id="t"><option value="">Select</option>${options.map(o => `<option>${o}</option>`).join('')}</select>`;
      expect(titles(list('Mrs.', 'DR.', 'Dipl. Ing.', 'Mr.', 'Ms.'))).toEqual(YOURS);
      expect(titles(list('Engineer', 'Analyst', 'Manager')).flat()).not.toContain('prefix');
      expect(titles('<fieldset><legend>Title</legend><label><input type="radio" name="t"> Mr</label><label><input type="radio" name="t"> Ms</label></fieldset>')).toEqual(YOURS);
    });

    it('one that shows its options later goes by the boxes around it', () => {
      expect(titles(box('l', 'Last Name') + box('f', 'First Name') + typeAhead + box('m', 'Middle Name'))).toEqual(YOURS);
      expect(titles(box('c', 'Company') + typeAhead + box('d', 'Start date')).flat()).not.toContain('prefix');
      expect(titles(box('q', 'Favourite book') + typeAhead).flat()).not.toContain('prefix');
    });

    it('a text box is no list', () => expect(titles(box('l', 'Last Name') + box('t', 'Title')).flat()).not.toContain('prefix'));
  });

  test.each([
    ['Mr', ['Mrs.', 'Mr.', 'Ms.'], 'Mr.'], ['Ms', ['Mr', 'Mrs', 'Ms'], 'Ms'], ['Ms', ['Mr', 'Mrs', 'Miss'], null], ['Dr', ['Mr.', 'Ms.', 'Dr.'], 'Dr.'],
    ['Dr', ['Mr', 'Ms', 'Doctor'], 'Doctor'], ['Miss', ['Mr', 'Ms'], 'Ms'], ['Miss', ['Miss', 'Mr', 'Ms'], 'Miss'], ['Mrs', ['Mr', 'Mrs', 'Ms'], 'Mrs']
  ])('%s among %j is %s', (title, options, expected) => {
    const hit = OriginFillFuzzyMatch.pickOption(options.map(text => ({ text })), OriginFillFieldMapper.getValueAliases('prefix', title), { fieldType: 'prefix' });
    expect(hit ? hit.text : null).toBe(expected);
  });
});

describe('a phone number and its code under one name', () => {
  const rows = (html) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillFiller.describeFields(PROFILE, 'generic').map(r => [r.label, r.fieldType, r.value]);
  };
  const number = '<label for="n">Phone Number</label><input id="n" type="tel">';

  it('the list holds the code', () => {
    expect(rows(`<label for="c">Phone Number</label><input id="c" role="combobox" aria-autocomplete="list" aria-haspopup="listbox">${number}`))
      .toEqual([['Phone Number – country code', 'phoneCountryCode', '+91'], ['Phone Number', 'phone', '***3210']]);
  });

  it('or which phone it is', () => {
    expect(rows(`<label for="c">Phone</label><select id="c"><option value="">Select</option><option>Home</option><option>Mobile</option></select>${number}`)[0][1]).toBe('phoneType');
  });

  it('a type-ahead box by itself is for the number, a list isn\'t', () => {
    expect(rows('<label for="c">Phone</label><input id="c" role="combobox" aria-autocomplete="list" aria-haspopup="listbox">')).toEqual([['Phone', 'phone', '***3210']]);
    expect(rows('<label for="c">Phone</label><select id="c"><option>One</option><option>Two</option></select>').filter(r => r[2])).toEqual([]);
  });
});

describe('what a site starts with', () => {
  const list = (id, label, options, chosen) => `<label for="${id}">${label}</label><select id="${id}">${options.map(o => `<option${o === chosen ? ' selected' : ''}>${o}</option>`).join('')}</select>`;
  const box = (id, label, value = '') => `<label for="${id}">${label}</label><input id="${id}" value="${value}">`;
  const code = list('code', 'Country code', ['+1', '+44', '+91'], '+1');
  const country = list('country', 'Country', ['India', 'United Kingdom', 'United States'], 'United States');
  const filled = async (html) => {
    document.body.innerHTML = `<form>${html}</form>`;
    await OriginFillFiller.fillAll(PROFILE, 'generic', { fillDelay: 0, overwriteExisting: false });
    return Array.from(document.querySelectorAll('input, select')).map(el => el.value);
  };

  it('a code beside an empty phone box and the country of an empty address aren\'t answers', async () => {
    expect(await filled(code + box('phone', 'Phone number'))).toEqual(['+91', expect.stringContaining('98765')]);
    expect(await filled(country + box('street', 'Address Line 1') + box('city', 'City'))).toEqual(['India', '12 MG Road', 'Hyderabad']);
  });

  it('they are once there is a number or an address', async () => {
    expect(await filled(code + box('phone', 'Phone number', '5125550142'))).toEqual(['+1', '5125550142']);
    expect((await filled(country + box('street', 'Address Line 1', '1 Main St') + box('city', 'City')))[0]).toBe('United States');
  });

  it('a country by itself is kept', async () => expect(await filled(country)).toEqual(['United States']));
});

describe('where a job or a school is', () => {
  const placed = { ...PROFILE, education: [{ ...PROFILE.education[0], location: 'Pune, Maharashtra, India' }] };
  test.each([
    ['Employer City', 'Hyderabad'], ['Employer Country', 'India'], ['Company city', 'Hyderabad'], ['School City', 'Pune'], ['School State', 'Maharashtra'], ['University country', 'India'],
    ['Employer City Code', LEFT_ALONE]
  ])('%s', (label, expected) => {
    document.body.innerHTML = `<form>${FORMS.text(label)}</form>`;
    expect((OriginFillFiller.describeFields(placed, 'generic')[0] || {}).value).toBe(expected);
  });
});

describe('whether you have graduated', () => {
  const thisYear = new Date().getFullYear();
  const planned = (question, endYear, level = 'B.Tech') => {
    document.body.innerHTML = `<form><h3>Education</h3><label for="s">School</label><input id="s">${question}</form>`;
    const profile = { ...PROFILE, education: [{ institution: 'JNTU Hyderabad', degree: level, endYear }] };
    const row = OriginFillFiller.describeFields(profile, 'generic').find(r => r.fieldType === 'eduGraduated');
    return row && [row.action, row.value, row.note];
  };
  const tick = '<label><input type="checkbox"> Graduated</label>';
  const CHECK = 'This end date has passed in your profile — please check';

  it('goes by the end date', () => {
    expect(planned(tick, '05/2022')).toEqual(['fill', 'Yes', CHECK]);
    expect(planned(FORMS.yesNo('Did you graduate?'), '05/2022')).toEqual(['fill', 'Yes', CHECK]);
    expect(planned(FORMS.yesNo('Have you completed this degree?'), String(thisYear + 2))).toEqual(['fill', 'No', '']);
  });

  it('that says nothing without a date, or with only this year', () => {
    [undefined, String(thisYear)].forEach(endYear => expect((planned(tick, endYear) || [])[0]).not.toBe('fill'));
  });

  test.each(['Graduated from high school', 'Graduated when?', 'I will have graduated by June', 'I completed my degree abroad', 'I received my degree from an accredited university'])('not: %s', label => {
    expect(planned(`<label><input type="checkbox"> ${label}</label>`, '05/2022')).toBeUndefined();
  });
});

describe('what you did in a job', () => {
  it('goes in its "Responsibilities", under a heading that says "required" too', () => {
    const profile = { ...PROFILE, workExperience: [{ ...PROFILE.workExperience[0], bullets: ['Built data tools'] }] };
    document.body.innerHTML = `<form><h3>Experience (required)</h3><label for="c">Employer Name</label><input id="c">${FORMS.area('Responsibilities')}</form>`;
    expect(OriginFillFiller.describeFields(profile, 'generic').map(r => [r.fieldType, r.value])).toEqual([['company', 'Infotech'], ['workBullets', 'Built data tools']]);
  });

  test.each([['Experience (required)', 'work'], ['Education - optional', 'education'], ['Required experience', null]])('%s: %s', (heading, section) => {
    expect((OriginFillFieldMapper.sectionFromText(heading) || { section: null }).section).toBe(section);
  });
});

describe('your signature', () => {
  const NOTE = 'This is your signature — read what it says, then type your name yourself';
  const planned = (html, profile = PROFILE) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillFiller.describeFields(profile, 'generic').map(r => [r.action, r.value || r.note]);
  };
  const under = (heading) => `<div><h2>${heading}</h2><p>I certify that what I have written is true.</p>${FORMS.text('Full Name')}</div>`;

  test.each([
    ['Signature', FORMS.text('Signature')], ['E-signature', FORMS.text('E-signature')], ['a name that signs', FORMS.text('Type your full name to sign')],
    ['a name under its heading', under('E-Signature')], ['a named region', `<div role="region" aria-label="E-Signature">${FORMS.text('Full Name')}</div>`]
  ])('is left to you: %s', (_, html) => expect(planned(html)).toEqual([['skip', NOTE]]));

  test.each([
    ['a name on its own', FORMS.text('Full Name')], ['under another heading', under('Your details')],
    ['a form with a signature further down', `<div><h2>Signature</h2>${FORMS.text('Full Name')}<input aria-label="City"><input aria-label="State"><input aria-label="Country"></div>`]
  ])('isn\'t: %s', (_, html) => expect(planned(html)[0]).toEqual(['fill', 'Asha Verma']));

  it('unless you saved an answer for it', () => {
    const saved = { ...PROFILE, answers: [{ question: 'E-signature', answer: 'Asha Verma' }] };
    expect(planned(FORMS.text('E-signature'), saved)).toEqual([['fill', 'Asha Verma']]);
  });
});

describe('a date in lists for its parts', () => {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const upTo = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
  const OPTIONS = { Day: upTo(1, 31), Month: MONTHS, Year: upTo(1990, new Date().getFullYear() + 10) };
  const fill = async (question, parts, changes = {}) => {
    document.body.innerHTML = `<form>${parts.map((part, i) => `<label for="p${i}">${question} ${part}</label><select id="p${i}"><option value="">Select</option>${OPTIONS[part].map(o => `<option>${o}</option>`).join('')}</select>`).join('')}</form>`;
    const { results } = await OriginFillFiller.fillAll({ ...PROFILE, ...changes, faq: { ...PROFILE.faq, ...changes.faq } }, 'generic', { fillDelay: 0 });
    return { chosen: parts.map((_, i) => document.getElementById(`p${i}`).value), rows: results };
  };

  it('a notice period is that many days from today', async () => {
    const day = new Date();
    day.setDate(day.getDate() + 30);
    const { chosen, rows } = await fill('Earliest available start date', ['Day', 'Month', 'Year'], { faq: { noticePeriod: '30 days' } });
    expect(chosen).toEqual([String(day.getDate()), MONTHS[day.getMonth()], String(day.getFullYear())]);
    expect(rows.map(r => [r.status, r.note.split(';')[0]])).toEqual(Array(3).fill(['attention', '"30 days" from today — please check']));
  });

  it('a saved date goes in part by part', async () => {
    const answers = [{ question: 'Passport expiry', answer: '14 June 2031' }];
    expect((await fill('Passport expiry', ['Day', 'Month', 'Year'], { answers })).chosen).toEqual(['14', 'June', '2031']);
  });
});

describe('experience in years and months', () => {
  const upTo = (to) => Array.from({ length: to + 1 }, (_, i) => `<option>${i}</option>`).join('');
  const LISTS = ['Year', 'Month'].map((part, i) => `<label for="e${i}">Total experience (${part})</label><select id="e${i}"><option value="">Select</option>${upTo(i ? 11 : 30)}</select>`).join('');
  const BOXES = ['Years', 'Months'].map((part, i) => `<label for="e${i}">Total Experience (in ${part})</label><input id="e${i}">`).join('');
  const answered = (totalExperience) => ({ ...PROFILE, faq: { ...PROFILE.faq, totalExperience } });
  const planned = (html, profile) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillFiller.describeFields(profile, 'generic').map(r => r.value);
  };

  test.each([['3 years', '3', '0'], ['3', '3', '0'], ['3.5 years', '3', '6'], ['3 years 4 months', '3', '4'], ['40 months', '3', '4'], ['0', '0', '0'], ['Fresher', 'Fresher', 'Fresher']])('%s: %s and %s', (total, ...expected) => {
    expect([planned(LISTS, answered(total)), planned(BOXES, answered(total))]).toEqual([expected, expected]);
  });

  it('comes from a saved answer or your work history too', () => {
    expect(planned(LISTS, { ...PROFILE, answers: [{ question: 'Total experience', answer: '2.5 years' }] })).toEqual(['2', '6']);
    expect(planned(LISTS, { ...PROFILE, workExperience: [{ company: 'Infotech', jobTitle: 'Engineer', startDate: '2018-01', endDate: '2020-06' }] })).toEqual(['2', '6']);
  });

  it('fills both', async () => {
    document.body.innerHTML = `<form>${LISTS}</form>`;
    await OriginFillFiller.fillAll(answered('3 years'), 'generic', { fillDelay: 0 });
    expect(['e0', 'e1'].map(id => document.getElementById(id).value)).toEqual(['3', '0']);
  });
});

describe('a list that shows its own name', () => {
  const valueOf = (html, label) => {
    document.body.innerHTML = `<form>${html}</form>`;
    const field = OriginFillGeneric.getFields({ profile: PROFILE }).find(f => f.label === label);
    return field && OriginFillGeneric.readValue(field);
  };
  const list = (shown) => `<label id="l" for="x">Country</label><div class="picker"><span id="in">${shown}</span><input id="x" role="combobox" aria-haspopup="listbox" aria-autocomplete="list" aria-labelledby="l in"></div>`;

  it('is empty when that is all it shows', () => {
    expect(valueOf(list('Country'), 'Country Country') || valueOf(list('Country'), 'Country') || null).toBeNull();
  });

  it('for a month, with nothing but "Month"', () => {
    const dated = (shown) => `<h3>Work experience</h3><label for="c">Company</label><input id="c"><div><span>Start date</span><div><select id="m" aria-label="Month"><option>${shown}</option></select><select id="y" aria-label="Year"><option>Year</option></select></div></div>`;
    expect([valueOf(dated('Month'), 'Start date Month'), valueOf(dated('May'), 'Start date Month')]).toEqual([null, 'May']);
  });
});

describe('a part of the form about someone else', () => {
  const planned = (html) => {
    document.body.innerHTML = `<form>${html}</form>`;
    return OriginFillFiller.describeFields(PROFILE, 'generic').filter(r => r.action === 'fill').map(r => r.label);
  };
  const boxes = (id, ...labels) => labels.map((label, i) => `<label for="${id}${i}">${label}</label><input id="${id}${i}"${/mail/i.test(label) ? ' type="email"' : /phone/i.test(label) ? ' type="tel"' : ''}>`).join('');
  const OTHERS = boxes('o', 'First name', 'Last name', 'Company', 'Job title', 'Phone', 'Email', 'City', 'Date of birth', 'Gender', 'Link 1');

  test.each(['References', 'Reference 1', 'Professional references (optional)', 'Emergency contact', 'Emergency Contact Details', 'Next of kin', 'Nominee details', 'Family details', "Father's details"])('%s: left to you', heading => {
    expect(planned(`<h3>${heading}</h3>${OTHERS}`)).toEqual([]);
    expect(planned(`<fieldset><legend>${heading}</legend>${OTHERS}</fieldset>`)).toEqual([]);
  });

  it('and yours goes on after it', () => {
    expect(planned(`${boxes('a', 'First name')}<h3>Emergency contact</h3>${boxes('b', 'First name', 'Phone')}<h3>Address</h3>${boxes('c', 'City')}`)).toEqual(['First name', 'City']);
  });

  test.each(['Reference: JR-10023', 'Reference 10023', 'Job reference', 'Family name and address', 'Employee referral'])('not: %s', heading => {
    expect(planned(`<h3>${heading}</h3>${boxes('b', 'First name', 'Phone')}`)).toEqual(['First name', 'Phone']);
  });
});

describe('boxes for links without a name', () => {
  const linksFor = (labels, profile = PROFILE) => {
    document.body.innerHTML = `<form>${labels.map((label, i) => `<label for="l${i}">${label}</label><input id="l${i}">`).join('')}</form>`;
    const rows = OriginFillFiller.describeFields(profile, 'generic');
    return labels.map(label => (rows.find(r => r.label === label && r.action === 'fill') || {}).value);
  };

  it('get your LinkedIn, GitHub and website, one each', () => {
    expect(linksFor(['Link 1', 'Link 2', 'Link 3', 'Link 4'])).toEqual(['https://linkedin.com/in/asha', 'https://github.com/asha', 'https://asha.dev', LEFT_ALONE]);
  });

  it('but not one that has a box of its own', () => {
    expect(linksFor(['LinkedIn', 'Link 1'])).toEqual(['https://linkedin.com/in/asha', 'https://github.com/asha']);
  });

  it('and nothing from an empty profile', () => {
    expect(linksFor(['Link 1'], { ...PROFILE, personal: { firstName: 'Asha' } })).toEqual([LEFT_ALONE]);
  });

  test.each([['Projects', 'Link'], ['Certifications', 'Link'], ['Certifications', 'Link 1'], ['Work experience', 'URL 1'], ['Video introduction', 'Link']])('a link to something else: %s, %s', (heading, label) => {
    expect(valueFor('text', label) && plan(`<h3>${heading}</h3>${FORMS.text(label)}`)).toBeUndefined();
  });
});
