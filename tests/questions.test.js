/**
 * What OriginFill would put in a field, question by question, for someone in India who answered
 * every common question. A wrong answer on an application is worse than an empty field, so most
 * of these are questions it must leave alone.
 */
loadContentScripts();

const PROFILE = {
  personal: {
    firstName: 'Asha', lastName: 'Verma', email: 'asha@example.com', phone: '+91 98765 43210', phoneCountryCode: '+91', phoneType: 'Mobile',
    address: '12 MG Road', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India',
    linkedIn: 'https://linkedin.com/in/asha', github: 'https://github.com/asha', portfolio: 'https://asha.dev'
  },
  application: { referralSource: 'LinkedIn', previouslyEmployed: 'No' },
  answers: [],
  faq: {
    requireSponsorship: 'No', authorizedToWork: 'Yes', over18: 'Yes', citizenship: 'Indian', passport: 'Yes', driversLicense: 'Yes', securityClearance: 'Yes',
    willingToRelocate: 'Yes', willingToTravel: 'Yes', shifts: 'Yes', onsite: 'Yes', workMode: 'Hybrid', workHours: 'Yes', timeZone: 'IST', preferredLocation: 'Hyderabad, Bengaluru',
    servingNotice: 'No', noticePeriod: '30 days', totalExperience: '4', currentSalary: '12 LPA', expectedSalary: '18 LPA', salaryRangeOk: 'Yes', reasonForChange: 'Growth',
    englishLevel: 'Fluent', languages: 'English, Hindi', summary: 'SUMMARY', coverLetter: 'COVER', currentlyEmployed: 'Yes',
    tenthScore: '94%', twelfthScore: '91%', tenthYear: '2014', twelfthYear: '2016', backlogs: '0', educationGap: 'No',
    relativesAtCompany: 'No', criminalRecord: 'No', nonCompete: 'No', appliedBefore: 'No', drugTest: 'Yes', dateOfBirth: '15/08/1998', parentName: 'Ramesh Verma',
    backgroundCheck: 'Yes', serviceAgreement: 'Yes', accommodation: 'No', disability: 'No', majorIllness: 'No', veteran: 'I am not a veteran', pronouns: 'She/her',
    maritalStatus: 'Single', gender: 'Female', hispanic: 'No', ethnicity: 'Asian', consent: 'Yes', futureContact: 'No', contactEmployer: 'No', contactPastEmployers: 'Yes'
  },
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', location: 'Hyderabad, India', isCurrent: true, startDate: '2022-07' },
    { company: 'Infosys Limited', jobTitle: 'Intern', location: 'Pune', isCurrent: false, startDate: '2021-01', endDate: '2021-06' }
  ],
  education: [{ institution: 'Osmania University', degree: 'B.Tech', fieldOfStudy: 'Computer Science', startYear: '2018', endYear: '05/2022', gpa: '8.6' }],
  skills: ['Python', 'React', 'SQL']
};

const HTML = {
  text: '<input type="text" id="x">',
  textarea: '<textarea id="x"></textarea>',
  checkbox: '<input type="checkbox" id="x">'
};

// As the report shows it: long values are cut
const WHOLE_ADDRESS = '12 MG Road, Hyderabad, Telangana 5000...';

/** What would happen to a field with this label. */
function plan(question, control = 'text', profile = PROFILE) {
  document.body.innerHTML = '<form><label for="x"></label>' + HTML[control] + '</form>';
  document.querySelector('label').textContent = question;
  const [row] = OriginFillFiller.describeFields(profile, 'generic');
  return row || { action: 'leave' };
}

/** The value it would fill, or null when it leaves the field to the person. */
const answerTo = (question, control, profile) => {
  const row = plan(question, control, profile);
  return row.action === 'fill' ? row.value : null;
};

const leaves = (title, questions, control) => describe(title, () => {
  it.each(questions)('leaves "%s"', (question) => expect(answerTo(question, control)).toBeNull());
});
const answers = (title, pairs, control) => describe(title, () => {
  it.each(pairs)('"%s" → %s', (question, expected) => expect(answerTo(question, control)).toBe(expected));
});

// ─── Work permits ────────────────────────────────────────────────

answers('Work permits, own country', [
  ['Do you now or will you in the future require immigration sponsorship to work at Cloudflare?', 'No'],
  ['Will you now or in the future require N26 to commence an immigration case in order to employ you?', 'No'],
  ['Are you authorized to work in India?', 'Yes'],
  ['Are you legally authorized to work in the country where this job is located?', 'Yes'],
  ['Do you have the right to work in India?', 'Yes'],
  ['Are you eligible to work in Hyderabad?', 'Yes'],
  ['Will you now or in the future require sponsorship for employment visa status (e.g. H-1B)?', 'No'],
  ['Will you now or in the future require visa sponsorship, including but not limited to H-1B?', 'No'],
  ['Do you require visa sponsorship to work in India?', 'No'],
  ['Visa sponsorship required?', 'No'],
  ['Will you now or in the future require our support with your work authorization in the country where this job is located?', 'No'],
  ['Please note that this role is in Pune. Are you legally authorized to work in India? (Yes/No)', 'Yes']
]);

leaves('Work permits elsewhere are asked, not guessed', [
  'Are you legally authorized to work in the United States?',
  'Are you authorized to work in the US?',
  'Are you authorized to work in the U.S. without restriction?',
  'Do you have the right to work in the UK?',
  'Are you eligible to work in the EU?',
  'Will you require visa sponsorship to work in Germany?',
  'Are you able to work in the US without visa sponsorship?',
  'Are you authorized to work in the United States or Canada?',
  'Are you eligible to work in New York?'
]);

leaves('Work permits, asked another way', [
  'What is your current work authorization status?',
  'Does your work authorization have an expiration date?',
  'Are there any restrictions on your authorization to work?',
  'Is your work permit time-limited?',
  'Please note we are unable to offer visa sponsorship for this role. Do you understand?',
  'This position is not eligible for visa sponsorship. Do you wish to continue?',
  'I confirm that I do not require sponsorship',
  'Are you a US citizen or permanent resident?',
  'Which visa do you currently hold?',
  'What type of work permit do you have?',
  'Are you authorized to work overtime?',
  'Can you provide proof of your right to work?',
  'Are you legally authorized to work in India? Will you require sponsorship?'
]);

describe('Work permits for another country', () => {
  it('asks about that country by name', () => {
    const row = plan('Are you legally authorized to work in the United States?');
    expect(row.action).toBe('ask');
    expect(row.note).toContain('Are you legally authorized to work in the United States?');
  });

  it('uses the answer given for it', () => {
    const profile = { ...PROFILE, faq: { ...PROFILE.faq, authorizedToWorkUS: 'No', requireSponsorshipUS: 'Yes' } };
    expect(answerTo('Are you legally authorized to work in the United States?', 'text', profile)).toBe('No');
    expect(answerTo('Do you need visa sponsorship to work in the U.S.?', 'text', profile)).toBe('Yes');
    expect(answerTo('Are you able to work in the US without visa sponsorship?', 'text', profile)).toBe('No');
    expect(answerTo('Are you authorized to work in India?', 'text', profile)).toBe('Yes');
  });

  it('marks an answer for the person\'s own country when none is named', () => {
    expect(plan('Are you legally authorized to work in the country where this job is located?').note).toMatch(/Answered for India — please check/);
    expect(plan('Are you authorized to work in India?').note).not.toMatch(/check/);
  });

  it('flags a saved answer written without a country', () => {
    const profile = { ...PROFILE, faq: {}, answers: [{ question: 'authorized to work', answer: 'Yes' }] };
    expect(plan('Are you authorized to work in India?', 'text', profile).note).toBe('From your saved answers');
    expect(plan('Are you authorized to work in the United States?', 'text', profile).note).toMatch(/names the United States — please check/);
    expect(answerTo('What is your work authorization status?', 'text', profile)).toBeNull();
    expect(answerTo('Are you not authorized to work in India?', 'text', profile)).toBeNull();
  });
});

// ─── Yes/no questions put the other way round ────────────────────

answers('Plain yes/no questions', [
  ['Are you able to provide professional references and criminal record checks?', 'Yes'],
  ['Are you currently located in India?', 'Yes'],
  ['Are you currently located in the US?', 'No'],
  ['Do you currently live in Mexico?', 'No'],
  ['Are you located in Sweden?', 'No'],
  ['Are you at least 18 years of age?', 'Yes'],
  ['Are you 18 years or older?', 'Yes'],
  ['Do you have a valid passport?', 'Yes'],
  ['Do you have a valid driver\'s license?', 'Yes'],
  ['Do you hold an active security clearance?', 'Yes'],
  ['Have you ever been convicted of a felony?', 'No'],
  ['Have you ever been convicted of a crime, other than minor traffic offences?', 'No'],
  ['Are you bound by a non-compete agreement?', 'No'],
  ['Are you subject to any agreement that would restrict your employment with us?', 'No'],
  ['Do you consent to a background check?', 'Yes'],
  ['Are you willing to take a drug test?', 'Yes'],
  ['Do you have any relatives employed at Acme?', 'No'],
  ['Have you applied to Acme before?', 'No'],
  ['Have you interviewed with us in the last 6 months?', 'No'],
  ['Do you have a disability?', 'No'],
  ['Do you have a disability, either visible or invisible?', 'No'],
  ['Have you suffered from any major illness/surgery/accident?', 'No'],
  ['Do you require accommodation for the interview?', 'No'],
  ['Are you Hispanic or Latino?', 'No'],
  ['Are you a protected veteran?', 'I am not a veteran'],
  ['Have you served in the armed forces?', 'I am not a veteran'],
  ['Are you willing to relocate?', 'Yes'],
  ['If selected, are you willing to relocate?', 'Yes'],
  ['Please confirm whether you are willing to relocate', 'Yes'],
  ['Are you willing to travel up to 25% of the time?', 'Yes'],
  ['Are you comfortable working in night shifts?', 'Yes'],
  ['Can you work US business hours?', 'Yes'],
  ['Are you comfortable working onsite in our Hyderabad office 3 days a week?', 'Yes'],
  ['Are you currently serving your notice period?', 'No'],
  ['Are you currently employed?', 'Yes'],
  ['Do you have any active backlogs?', '0'],
  ['Is there any gap in your education?', 'No'],
  ['Are you willing to sign a service agreement?', 'Yes'],
  ['Are you comfortable with the salary range of $100k?', 'Yes'],
  ['Do you have experience with React?', 'Yes']
]);

leaves('Yes/no questions put the other way round, or about something else', [
  'Is your spouse willing to relocate?',
  'Do you need immigration support for your family?',
  'Does your spouse have a disability?',
  'Have you or any member of your family been convicted of a crime?',
  'Father: Do you have a passport?',
  'If yes do you need sponsorship?',
  'If no will you relocate?',
  'Do you feel comfortable operating a corporate owned sprinter van 5 days a week to travel to different apartments in New York City?',
  'Are you located in San Francisco?',
  'Are you located in the European Union?',
  'Are you under 18 years of age?',
  'Are you younger than 18?',
  'If you are under 18, can you provide a work permit?',
  'Do you have children over 18 years old?',
  'Has your passport ever been revoked?',
  'Has your driver\'s license ever been suspended?',
  'Have you ever been denied a security clearance?',
  'Can you confirm that you have no criminal convictions?',
  'Have you never been convicted of a crime?',
  'Do you have experience in criminal law?',
  'Are you free of any non-compete agreements?',
  'Are you willing to sign a non-compete agreement?',
  'Have you ever failed a background check?',
  'Have you ever failed or refused a drug test?',
  'Have you ever been terminated from a job?',
  'Have you ever applied machine learning to a business problem?',
  'Do you have experience supporting people with disabilities?',
  'What type of disability do you have?',
  'Do you have experience working with veterans?',
  'Which branch of the armed forces did you serve in?',
  'Are you free from any major illness?',
  'Do you have experience with medical records?',
  'Will you need hostel accommodation?',
  'Would you require relocation assistance?',
  'Do you object to working in the office?',
  'Are you unwilling to relocate?',
  'Are you subject to a notice period?',
  'Is your notice period negotiable?',
  'Let us know how many hours per week you are available',
  'How many hours per week can you give us?',
  'Are you currently employed by a staffing agency?',
  'Do you have relatives working for the government?',
  'Do you have experience with React Native?',
  'Do you have experience with data privacy?',
  'If yes, are you willing to relocate?'
]);

describe('Questions that name a place or an amount', () => {
  it.each([
    'Are you comfortable working onsite in our Austin office 5 days a week?',
    'Are you willing to relocate to New York?',
    'Are you willing to relocate to Germany?',
    'Are you comfortable with the salary range of $100k?',
    'Are you willing to travel up to 75% of the time?'
  ])('"%s" is filled but marked for a look', (question) => {
    expect(plan(question)).toMatchObject({ action: 'fill', note: expect.stringMatching(/please check/) });
  });

  it('does not mark the person\'s own city', () => {
    expect(plan('Are you comfortable working onsite in our Hyderabad office?').note).toBe('From your common answers');
  });
});

// ─── Worked here before ──────────────────────────────────────────

answers('Worked here before', [
  ['Have you previously worked at Acme?', 'No'],
  ['Have you ever been employed by Acme or any of its subsidiaries?', 'No'],
  ['Have you worked for us before?', 'No'],
  ['Are you a current or former employee of Acme?', 'No'],
  ['Have you ever worked at Infosys?', 'Yes']
]);
leaves('Work in general', [
  'Have you ever worked with Kubernetes?',
  'Have you previously worked with React in production?',
  'Have you ever worked for a competitor?',
  'Have you ever been employed by the government?',
  'When did you previously work at Acme?',
  'Previous employee ID',
  'Have you never worked for us before?'
]);

// ─── Text answers ────────────────────────────────────────────────

answers('Text answers', [
  ['What is the earliest date you can join us?', '30 days'],
  ['Notice period', '30 days'],
  ['What is your notice period?', '30 days'],
  ['Could you please share your notice period?', '30 days'],
  ['When can you start?', '30 days'],
  ['When would you be able to join Voi?', '30 days'],
  ['How would your describe your ethnicity?', 'Asian'],
  ['What is your current CTC?', '12 LPA'],
  ['Current annual salary', '12 LPA'],
  ['Expected salary', '18 LPA'],
  ['What are your salary expectations?', '18 LPA'],
  ['How many years of experience do you have?', '4'],
  ['Total years of experience', '4'],
  ['Total experience (in years)', '4'],
  ['How many years of relevant work experience do you have?', '4'],
  ['English proficiency', 'Fluent'],
  ['Languages known', 'English, Hindi'],
  ['What languages do you speak?', 'English, Hindi'],
  ['Language Skill(s) (Check all that apply)', 'English, Hindi'],
  ['Languages', 'English, Hindi'],
  ['What is your time zone?', 'IST'],
  ['What is your preferred work arrangement?', 'Hybrid'],
  ['Preferred work location', 'Hyderabad, Bengaluru'],
  ['What is your gender?', 'Female'],
  ['Race', 'Asian'],
  ['What is your race/ethnicity?', 'Asian'],
  ['Veteran status', 'I am not a veteran'],
  ['Marital status', 'Single'],
  ['Nationality', 'Indian'],
  ['Date of birth', '15/08/1998'],
  ['Father\'s name', 'Ramesh Verma'],
  ['Reason for leaving your last job', 'Growth'],
  ['10th percentage', '94%'],
  ['12th year of passing', '2016'],
  ['How did you hear about this job?', 'LinkedIn'],
  ['Please tell us how you heard about this opportunity.', 'LinkedIn']
]);

leaves('Text answers to other questions', [
  'Please enter your relevant employment and military service above using the + Add Another Employment link.',
  'Which race did you win?',
  'Have you used GitHub?',
  'How often do you use LinkedIn?',
  'Current address (if different)',
  'Phone number (if different from above)',
  'What are your salary expectations? (Hourly rate)',
  'What are your monthly salary expectations in MYR?',
  'What is your current salary per month?',
  'What level of German language do you speak?',
  'How many years of Python experience do you have?',
  'How many years of experience do you have with Java?',
  'How many years of management experience do you have?',
  'How many years of experience do you have leading engineering teams?',
  'Do you have at least 5 years of experience?',
  'Do you have 3+ years of experience in Python?',
  'Current fixed CTC (in lakhs)',
  'What was your previous salary?',
  'What is the minimum salary you would accept?',
  'What is your last working day?',
  'Which locations have you worked in?',
  'Which office did you visit?',
  'Preferred interview location',
  'Language',
  'Programming languages',
  'Programming language skills',
  'Select language',
  'Spouse\'s date of birth'
]);

leaves('Essays', [
  'Tell us about a time you had to relocate a data center',
  'Describe a project where you had to travel for work',
  'Describe your salary expectations and why',
  'Explain what a race condition is and how you would prevent it',
  'Describe your experience with accessibility and disability inclusion',
  'Describe a conflict with a coworker and how you resolved it',
  'Please explain any gaps in your employment',
  'What does work authorization mean to you?',
  'Why did you choose your major?',
  'How would you approach working in a hybrid team?',
  'Tell us about your skills'
], 'textarea');
answers('Long answers', [['Cover letter', 'COVER'], ['Professional summary', 'SUMMARY'], ['Experience Summary', 'SUMMARY'], ['Are you willing to relocate?', 'Yes']], 'textarea');

// ─── Tick boxes ──────────────────────────────────────────────────

answers('Agreements', [
  ['I agree to the privacy policy', 'Yes'],
  ['By submitting, I consent to Acme processing my personal data for this application', 'Yes'],
  ['I certify that the information provided is true', 'Yes'],
  ['I certify that I have not omitted anything and that my answers are true and complete', 'Yes'],
  ['Privacy Policy', 'Yes'],
  ['Can you confirm that everything in this application is true and your own, including your experience and identity?', 'Yes'],
  ['I am willing to relocate', 'Yes'],
  ['I am authorized to work in India', 'Yes'],
  ['Acme may contact me about future job opportunities', 'No'],
  ['I consent to join the talent community', 'No'],
  // The answer about other jobs counts, not the one about privacy notices
  ['By checking this box, you consent to Acme using your data to evaluate your candidacy for this role and any other current or future roles that may be a fit. You may request the removal of your data at any time.', 'No'],
  ['Do you agree to allow Acme to contact you about job opportunities for up to 2 years?', 'No'],
  ['May we contact your current employer?', 'No'],
  ['May we contact your previous employer(s)?', 'Yes']
], 'checkbox');
leaves('Boxes that are the person\'s own call', [
  'I consent to receive marketing emails from Acme',
  'I agree to receive text messages about my application',
  'Subscribe me to the newsletter and I agree to the terms',
  'I agree to the terms and conditions and to receive job alerts',
  'I understand that this role is based in New York and requires 5 days in office',
  'I agree to the mutual arbitration agreement and that the details are correct',
  'I do not consent to the processing of my personal data',
  'I confirm that I have at least 5 years of relevant experience and that this is correct',
  'I certify that my experience meets the minimum required experience and is accurate',
  'I am authorized to work in the United States',
  'Same as permanent address',
  'I have a university degree',
  'Email me about new jobs',
  'Notice period less than 30 days'
], 'checkbox');

// ─── Profile details ─────────────────────────────────────────────

answers('Profile details', [
  ['First name', 'Asha'],
  ['Name', 'Asha Verma'],
  ['Name (as per Aadhaar)', 'Asha Verma'],
  ['Permanent address', WHOLE_ADDRESS],
  ['Permanent address line 1', '12 MG Road'],
  ['City', 'Hyderabad'],
  ['Which city do you currently live in?', 'Hyderabad'],
  ['State', 'Telangana'],
  ['Zip code', '500001'],
  ['Country of residence', 'India'],
  ['Name of your college', 'Osmania University'],
  ['Highest degree', 'B.Tech'],
  ['Major', 'Computer Science'],
  ['Branch / Specialization', 'Computer Science'],
  ['CGPA', '8.6'],
  ['Year of graduation', '2022-05'],
  ['Year of joining college', '2018'],
  ['Current employer', 'Numpy Labs'],
  ['Current designation', 'Software Engineer'],
  ['Key skills', 'Python, React, SQL'],
  ['LinkedIn', 'https://linkedin.com/in/asha'],
  ['Do you have a LinkedIn profile? If so, please share the link', 'https://linkedin.com/in/asha'],
  ['Portfolio', 'https://asha.dev']
]);

leaves('Somebody else\'s or something else\'s details', [
  'Name of referrer', 'Referral name', 'Reference name', 'Emergency contact name', 'Emergency contact phone', 'Phone (emergency)', 'Manager email',
  'Hiring manager name', 'Company website', 'Company address', 'College email', 'Office phone',
  'City of birth', 'Country of birth', 'City (of birth)', 'Job location', 'Search jobs by city', 'Which city would you like to work in?', 'College city',
  'Please state your reason for applying', 'State management libraries you have used',
  'University roll number', 'High school name', 'School district', 'Degree percentage', 'Graduation percentage', 'Degree certificate number', 'GPA scale',
  'Major achievements', 'Which branch would you like to join?', 'Mobile app development experience', 'Business unit',
  'Skills required for this job', 'Communication skills', 'Aadhaar number', 'PAN number', 'Passport number', 'Social security number',
  'Coupon code', 'Statement of purpose', 'Twitter', 'If yes, which company?', 'Do you live in this city?', 'Do you have a degree?',
  'Why do you want to join our company?', 'What do you know about our company?', 'Contact details of your current employer'
]);

leaves('Open questions about something other than your answer', [
  'What is the notice period policy at your company?', 'What notice period do your employees have?', 'What is the longest notice period you have served?', 'When does your notice period end?',
  'What was your notice period negotiation like?', 'What is the gender ratio in your team?', 'What gender studies courses have you taken?', 'What is the pronoun policy you wrote?',
  'What is the expected salary range for your team members?', 'What is the current salary of your manager?', 'What disability services have you provided?', 'What veterans programs have you led?',
  'What ethnicity data have you analysed?', 'What citizenship documents do you have?', 'What time zone does your team work in?', 'What languages do your customers speak?', 'How many languages do you speak?',
  'What English level do your students have?', 'Which preferred locations did your clients choose?'
]);

leaves('Open questions that only mention a skill, link or place', [
  'What skills do you look for in a manager?', 'What skills does a good engineer need?', 'Which skills are missing in your team?', 'What do you like about LinkedIn?', 'Which GitHub project are you proudest of?',
  'What do you think of our website?', 'What did you build your portfolio with?', 'What is the state of your current project?', 'What degree of ownership did you have?', 'What stream processing tools do you use?',
  'What city planning experience do you have?', 'What address did you grow up at?'
]);

answers('Open questions that want a skill, link or place', [
  ['What skills do you have?', 'Python, React, SQL'],
  ['What are your top 2 skills?', 'Python, React'],
  ['List up to two skills', 'Python, React'],
  ['Skills (5+ years)', 'Python, React, SQL'],
  ['What is the link to your portfolio?', 'https://asha.dev'],
  ['What is the URL of your LinkedIn profile?', 'https://linkedin.com/in/asha'],
  ['Which website did you see this job on?', 'LinkedIn'],
  ['What job board did you find us on?', 'LinkedIn'],
  ['What is your address?', WHOLE_ADDRESS],
  ['What is the state of your permanent residence?', 'Telangana'],
  ['What is the best number to reach you on?', '***3210'],
  ['What is your phone number, including country code?', '***3210'],
  ['What branch of engineering did you study?', 'Computer Science'],
  ['What is your current job title or occupation?', 'Software Engineer']
]);

answers('Open questions that want your answer', [
  ['How long is your notice period?', '30 days'],
  ['How many days is your notice period?', '30 days'],
  ['What is the notice period in your current company?', '30 days'],
  ['What will your notice period be?', '30 days'],
  ['What would be your notice period?', '30 days'],
  ['Which notice period applies to you?', '30 days'],
  ['How much is your current salary?', '12 LPA'],
  ['What is your current annual CTC and package?', '12 LPA'],
  ['What is your expected CTC per annum?', '18 LPA'],
  ['What is your sex/gender?', 'Female'],
  ['How do you describe your gender?', 'Female'],
  ['What is your race or ethnic background?', 'Asian'],
  ['What best describes your ethnicity?', 'Asian'],
  ['Which of the following best describes your veteran status?', 'I am not a veteran'],
  ['What is your disability status?', 'No'],
  ['Which languages can you speak?', 'English, Hindi'],
  ['What languages are you fluent in?', 'English, Hindi'],
  ['What time zone are you in?', 'IST'],
  ['What is your English proficiency level?', 'Fluent'],
  ['In which year did you pass 10th?', '2014'],
  ['What is the reason for your job change?', 'Growth']
]);

describe('Labels with unfamiliar words', () => {
  const note = (question) => OriginFillFieldMapper.classifyText({ label: question }).confidence;
  it('are filled but marked for a look', () => {
    expect(note('City')).toBe('high');
    expect(note('City / Town *')).toBe('high');
    expect(note('Gotham city zone')).toBe('low');
  });

  it('attribute names count less than the label', () => {
    expect(OriginFillFieldMapper.classifyText({ label: '', hints: ['first_name'] })).toEqual({ fieldType: 'firstName', confidence: 'medium' });
    expect(OriginFillFieldMapper.classifyText({ label: 'Vorname', hints: ['first_name'] })).toEqual({ fieldType: 'firstName', confidence: 'low' });
  });
});

describe('Employer and school entries', () => {
  const inSection = (heading, label) => {
    document.body.innerHTML = `<form><div><h3>${heading}</h3><div><label for="x">${label}</label><input id="x"></div></div></form>`;
    const [row] = OriginFillFiller.describeFields(PROFILE, 'generic');
    return row && row.action === 'fill' ? row.value : null;
  };

  it('use the job\'s place, not the home address', () => {
    expect(inSection('Work Experience', 'City')).toBe('Hyderabad');
    expect(inSection('Work Experience', 'Country')).toBe('India');
    expect(inSection('Work Experience', 'Phone')).toBeNull();
    expect(inSection('Education', 'City')).toBeNull();
  });

  it('a form titled "Employment Application" is not a job entry', () => {
    expect(inSection('Employment Application', 'Phone')).not.toBeNull();
    expect(inSection('Employment Application', 'City')).toBe('Hyderabad');
  });

  it('read the heading right above the field', () => {
    document.body.innerHTML = `<form>
      <h3>Education</h3><div><label for="a">School</label><input id="a"></div>
      <h3>Contact details</h3><div><label for="b">City</label><input id="b"></div></form>`;
    const rows = OriginFillFiller.describeFields(PROFILE, 'generic');
    expect(rows.map(r => [r.label, r.fieldType])).toEqual([['School', 'institution'], ['City', 'city']]);
  });
});

const YES_NO_LIST = '<form><label for="f"></label><select id="f"><option value="">Select</option><option>Yes</option><option>No</option></select></form>';
const answerInList = (label, profile) => {
  document.body.innerHTML = YES_NO_LIST;
  document.querySelector('label').textContent = label;
  const row = OriginFillFiller.describeFields({ ...PROFILE, ...profile }, 'generic')[0] || {};
  return row.action === 'fill' ? row.value : null;
};

describe('Questions that point back at the sentence before', () => {
  test.each([
    'This role is hybrid, with in office days on Tuesdays and Wednesdays. Are you able to commit to that schedule?',
    'This is a hybrid role based out of our New York office. Does this work for you?',
    'You will be in our office twice a week. Is that something you can commit to?',
    'We work from the office three days a week. Are you comfortable with this arrangement?',
    'We work from our offices on Mondays and Thursdays. If you need an accommodation, we will help. Are you able to commit to working from one of our offices each week?',
    'Are you willing to come into the NYC office 3 days a week?'
  ])('%s', (label) => {
    expect(answerInList(label, { faq: { onsite: 'Yes' } })).toBe('Yes');
    expect(answerInList(label, { faq: { onsite: 'No' } })).toBe('No');
    expect(answerInList(label, { faq: { willingToTravel: 'Yes', disability: 'No', accommodation: 'No' } })).toBeNull();
  });

  test.each([
    'The job needs 50% travel and is based in our office. Is that okay with you?', // Two topics
    'This role is hybrid. Is this a problem for you?',
    'We work from the office and can offer shifts. Do you have any questions about this?',
    'This is not a hybrid role. Are you comfortable with this?',
    'Are you able to work from a home office?',
    'We offer great benefits. Are you able to commit to that schedule?'
  ])('left open: %s', (label) => {
    expect(answerInList(label, { faq: { onsite: 'Yes', willingToTravel: 'Yes' } })).toBeNull();
  });
});

test.each([
  ['This role requires working night shifts. Are you okay with that?', { shifts: 'Yes' }, 'Yes'],
  ['You will need to relocate to Pune. Are you willing to do so?', { willingToRelocate: 'No' }, 'No'],
  ['This job requires a valid driver license. Do you meet this requirement?', { driversLicense: 'Yes' }, 'Yes'],
  ['This role follows US time zones. Are you available to work these hours?', { workHours: 'Yes' }, 'Yes'],
  ['We are unable to sponsor visas for this role. Are you okay with that?', { requireSponsorship: 'No', authorizedToWork: 'Yes' }, null],
  ['Our team uses Python. Are you comfortable with this?', {}, null]
])('%s', (label, faq, expected) => expect(answerInList(label, { faq })).toBe(expected));

describe('Questions about one language', () => {
  const mine = { languages: ['English', 'Telugu (Native)', 'German (A2)'], faq: { englishLevel: 'Fluent' } };

  test.each([
    ['Do you speak English?', 'Yes'], ['Are you fluent and able to conduct business in the English Language (both spoken and written)?', 'Yes'], ['Do you have a good command of English?', 'Yes'], ['Can you speak Telugu?', 'Yes'],
    ['Are you a native Telugu speaker?', 'Yes'], ['Are you a native English speaker?', null], ['Are you fluent in German?', null], ['Do you speak French?', null], ['Do you speak English or French?', null], ['Do you speak any other languages?', null]
  ])('%s → %s', (label, expected) => expect(answerInList(label, mine)).toBe(expected));

  it('a language missing from the list is not a "No"', () => expect(answerInList('Do you speak English?', { languages: ['Hindi'], faq: {} })).toBeNull());
});
