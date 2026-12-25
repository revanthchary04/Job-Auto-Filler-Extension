/** Forms whose names aren't tied to their boxes, and names that stand over several boxes at once. */
const path = require('path');

loadContentScripts();
loadExtensionScript(path.join(__dirname, '../content/detector.js'));

const PROFILE = {
  id: 'p',
  personal: {
    prefix: 'Ms', firstName: 'Asha', middleName: 'Rani', lastName: 'Verma', email: 'asha@example.com', phone: '+91 98765 43210', phoneCountryCode: '+91',
    address: '12 MG Road', address2: 'Flat 4', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India', linkedIn: 'https://www.linkedin.com/in/asha-rani-verma'
  },
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', startDate: '2024-07', isCurrent: true },
    { company: 'Acme Analytics', jobTitle: 'Software Intern', startDate: '2024-01', endDate: '2024-06' }
  ],
  education: [{ institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '08/2022', endYear: '05/2024' }],
  skills: ['Java, SQL', 'Git'],
  application: { previouslyEmployed: 'No' },
  answers: [],
  faq: { parentName: 'Ravi Kumar Verma', motherName: 'Sita Verma', currentSalary: '4.2 LPA', expectedSalary: '6 LPA', languages: 'English, Hindi, Telugu' }
};

/** Every box OriginFill would fill, as { its name: the value }. */
function planned(html, profile = PROFILE) {
  document.body.innerHTML = `<form>${html}</form>`;
  return Object.fromEntries(OriginFillFiller.describeFields(profile, 'generic').filter(row => row.action === 'fill').map(row => [row.label, row.value]));
}
const line = (name, ...boxes) => `<div class="line"><label><span>${name}</span></label><div class="value">${boxes.join('')}</div></div>`;
const BOX = '<input type="text">';
const list = (...options) => `<select>${options.map(option => `<option>${option}</option>`).join('')}</select>`;
const named = (name, box = BOX) => `<div class="part"><label>${name}</label>${box}</div>`;
const [YEARS, MONTHS] = [list('Year', '2021', '2022', '2023', '2024'), list('Month', 'Jan', 'May', 'Jun', 'Jul', 'Aug')];

describe('a name to the left of its box', () => {
  it('goes with the box beside it', () => {
    expect(planned(line('Street *', BOX) + line('Zip/Postal Code *', BOX) + line('City', BOX) + line('Current Job Title', BOX)))
      .toEqual({ 'Street': '12 MG Road, Flat 4', 'Zip/Postal Code': '500001', 'City': 'Hyderabad', 'Current Job Title': 'Software Engineer' });
  });

  it('covers a title and a first name, or a dial code and a number', () => {
    expect(Object.values(planned(line('First Name', list('-None-', 'Mr.', 'Mrs.', 'Ms.'), BOX) + line('Last Name', BOX)))).toEqual(['Ms', 'Asha', 'Verma']);
  });

  it('covers the four lists of a period', () => {
    const period = line('Institute / School', BOX) + line('Duration', MONTHS, YEARS, MONTHS, YEARS);
    expect(Object.values(planned(`<h2>Educational Details</h2>${period}`))).toEqual(['Osmania University', '2022-08', '2022-08', '2024-05', '2024-05']);
  });
});

describe('small names under a question', () => {
  const NAMES = named('First Name') + named('Middle Name') + named('Last Name');
  test.each([
    ['Name', { 'First Name': 'Asha', 'Middle Name': 'Rani', 'Last Name': 'Verma' }],
    ['Father\'s Name', { 'Father\'s Name – First Name': 'Ravi', 'Father\'s Name – Middle Name': 'Kumar', 'Father\'s Name – Last Name': 'Verma' }],
    ['Mother\'s Name', { 'Mother\'s Name – First Name': 'Sita', 'Mother\'s Name – Last Name': 'Verma' }]
  ])('%s', (question, expected) => expect(planned(line(question, NAMES))).toEqual(expected));

  it('nobody else\'s name is yours', () => {
    expect(planned(line('Emergency contact', NAMES))).toEqual({});
    expect(planned(line('Reporting manager\'s name', NAMES))).toEqual({});
    expect(planned(line('Name of the employee\'s supervisor', NAMES))).toEqual({});
    expect(planned(line('Referred by', NAMES))).toEqual({});
    expect(Object.values(planned(line('Engineering Manager', NAMES)))).toEqual(['Asha', 'Rani', 'Verma']); // The job's title
  });

  it('"Joining" and "Passing" are the years of a course, "From" and "To" those of a job', () => {
    expect(planned(line('Name of the Institute', BOX) + line('Year of Passing', named('Joining', YEARS), named('Passing', YEARS))))
      .toEqual({ 'Name of the Institute': 'Osmania University', 'Year of Passing – Joining Year': '2022-08', 'Year of Passing – Passing Year': '2024-05' });
    expect(Object.values(planned(line('Company Name', BOX) + line('Employment Period', named('From', '<input type="month">'), named('To', '<input type="month">')))))
      .toEqual(['Numpy Labs', '2024-07']); // No end: you still work there
  });

  it('a period with nothing to say whose it is stays empty', () => {
    expect(planned(line('Period', named('From', '<input type="month">'), named('To', '<input type="month">')))).toEqual({});
  });
});

describe('a beginning and an end in one row', () => {
  const ENDED = { ...PROFILE, workExperience: PROFILE.workExperience.slice(1) };
  const FIRST = MONTHS.replace('<select>', '<select id="first">');
  test.each([
    ['beside the name', `<label>Duration</label>${MONTHS}${YEARS}<span>To</span>${MONTHS}${YEARS}`],
    ['the name belongs to the first box', `<label for="first">Duration</label>${FIRST}${YEARS}<span>To</span>${MONTHS}${YEARS}`],
    ['a word between them', `<label>Duration</label>${MONTHS}${YEARS} to ${MONTHS}${YEARS}`],
    ['a dash', `<label>Duration</label>${MONTHS}${YEARS} – ${MONTHS}${YEARS}`],
    ['nothing between them', `<label>Duration</label>${MONTHS}${YEARS}${MONTHS}${YEARS}`],
    ['"From" and "To"', `<label>Employment period</label><span>From</span>${MONTHS}${YEARS}<span>To</span>${MONTHS}${YEARS}`],
    ['no <label>', `<span>Duration</span>${MONTHS}${YEARS}<span>To</span>${MONTHS}${YEARS}`],
    ['a table', `<table><tr><td>Duration</td><td>${MONTHS}${YEARS}</td><td>To</td><td>${MONTHS}${YEARS}</td></tr></table>`]
  ])('four lists: %s', (_, row) => {
    const values = Object.values(planned(`<h3>Work Experience</h3>${line('Company', BOX)}<div>${row}</div>`, ENDED));
    expect(values).toEqual(['Acme Analytics', '2024-01', '2024-01', '2024-06', '2024-06']);
  });

  test.each([
    ['two years', YEARS, 'To', YEARS], ['two months', '<input type="month">', 'to', '<input type="month">'], ['two dates', '<input type="date">', 'till', '<input type="date">'],
    ['two text boxes', '<input placeholder="MM/YYYY">', 'to', '<input placeholder="MM/YYYY">'], ['named inside', '<input placeholder="From">', '', '<input placeholder="To">']
  ])('%s', (_, from, word, until) => {
    const row = `<div><label>Duration</label>${from}<span>${word}</span>${until}</div>`;
    expect(Object.values(planned(`<h3>Work Experience</h3>${line('Company', BOX)}${row}`, ENDED))).toEqual(['Acme Analytics', '2024-01', '2024-06']);
  });

  it('one box takes both', () => {
    expect(planned(`<h3>Work Experience</h3>${line('Company', BOX)}${line('Duration', BOX)}`, ENDED)).toEqual({ Company: 'Acme Analytics', Duration: 'Jan 2024 – Jun 2024' });
  });
});

describe('one of yours in each box', () => {
  const MANY = { ...PROFILE, skills: ['Python', 'SQL', 'Excel'], certifications: ['AWS Cloud Practitioner', 'Oracle SQL Associate'], faq: { ...PROFILE.faq, totalExperience: '4' } };
  const fill = () => OriginFillFiller.fillAll(MANY, 'generic', { fillDelay: 0 });
  const values = () => Array.from(document.querySelectorAll('input, select')).map(el => el.value);
  const filled = async (html) => {
    document.body.innerHTML = `<form>${html}</form>`;
    await fill();
    return values();
  };
  test.each([
    [['Skill 1', 'Skill 2', 'Skill 3', 'Skill 4'], ['Python', 'SQL', 'Excel', '']],
    [['Skill', 'Skill'], ['Python', 'SQL']],
    [['1. Key skill', '2. Key skill'], ['Python', 'SQL']],
    [['Primary skill', 'Secondary skill'], ['Python', 'SQL']],
    [['Language 1', 'Language 2'], ['English', 'Hindi']],
    [['Language', 'Language'], ['English', 'Hindi']],
    [['Certification #1', 'Certification #2'], ['AWS Cloud Practitioner', 'Oracle SQL Associate']],
    [['Skill'], ['Python, SQL, Excel']], // The only one takes them all
    [['Language'], ['']] // Often the language of the site
  ])('%j → %j', async (labels, expected) => expect(await filled(labels.map(label => line(label, BOX)).join(''))).toEqual(expected));

  it('boxes that are only numbered', async () => {
    const numbered = [1, 2, 3].map(n => `<div><label for="n${n}">${n}.</label><input id="n${n}"></div>`).join('');
    expect(await filled(`<div><p>List your top 3 skills</p>${numbered}</div>`)).toEqual(['Python', 'SQL', 'Excel']);
    expect(await filled(`<div><p>List three references</p>${numbered}</div>`)).toEqual(['', '', '']);
  });

  it('lists get what they offer, never the same one twice', async () => {
    expect(await filled(line('Skill 1', list('Select', 'Excel', 'SQL')) + line('Skill 2', list('Select', 'Excel', 'Python', 'SQL')))).toEqual(['SQL', 'Python']);
  });

  it('each group of them starts anew', async () => {
    expect(await filled(['Primary skill', 'Secondary skill', 'Skill 1', 'Skill 2', 'Skill 3'].map(label => line(label, BOX)).join(''))).toEqual(['Python', 'SQL', 'Python', 'SQL', 'Excel']);
  });

  it('one that is there already stays, and a second press changes nothing', async () => {
    expect(await filled(line('Skill 1', '<input value="SQL">') + line('Skill 2', BOX) + line('Skill 3', BOX))).toEqual(['SQL', 'Python', 'Excel']);
    const again = await fill();
    expect(values()).toEqual(['SQL', 'Python', 'Excel']);
    expect(again.results.map(row => row.note)).toEqual(['Already filled', 'Already filled', 'Already filled']);
  });

  it('the years beside a skill are the years with that skill', async () => {
    const rows = line('Skill', BOX) + line('Years of experience', BOX);
    expect(await filled(rows + rows + line('Total years of experience', BOX))).toEqual(['Python', '', 'SQL', '', '4']);
    expect(await filled(line('Primary skill', BOX) + line('Secondary skill', BOX) + line('Years of experience', BOX))).toEqual(['Python', 'SQL', '4']);
  });
});

describe('a question that stands among the boxes of a job or a school', () => {
  const answered = { ...PROFILE, faq: { ...PROFILE.faq, tenthYear: '2014', twelfthYear: '2016', preferredLocation: 'Hyderabad, Pune', totalExperience: '4', summary: 'SUMMARY' } };
  const among = (section, label, box = BOX) => {
    const [heading, first] = { work: ['Work Experience', 'Company'], education: ['Education', 'School'] }[section];
    return planned(`<h3>${heading}</h3>${line(first, BOX)}${line(label, box)}`, answered)[label];
  };
  test.each([
    ['education', 'Year of passing 10th', '2014'], // Not the year of the degree
    ['work', '12th year of passing', '2016'],
    ['education', 'Year of passing', '2024-05'],
    ['work', 'Which of our offices would you like to work from?', 'Hyderabad, Pune'], // Not when you started
    ['education', 'Total years of experience', '4'],
    ['education', 'Professional summary', 'SUMMARY'],
    ['education', 'Summary', undefined], // Of that school
    ['education', 'Years attended', 'Aug 2022 – May 2024'],
    ['work', 'Years', undefined], // How many, or which?
    ['work', 'Dates employed', 'Jul 2024 – Present']
  ])('%s: %s → %s', (section, label, value) => expect(among(section, label)).toBe(value));

  it('"Other qualifications" with a tick is one of the choices, "Any other qualifications to add?" a question', () => {
    const YES_NO = list('Select', 'Yes', 'No');
    const two = { ...answered, education: [...PROFILE.education, { institution: 'Sri Chaitanya', degree: 'BCA' }] };
    expect(planned(line('Other qualifications', '<input type="checkbox">'), two)).toEqual({});
    expect(planned(line('Any other qualifications to add?', YES_NO), two)).toEqual({ 'Any other qualifications to add?': 'Yes' });
  });
});

describe('what the small print asks for', () => {
  const hinted = (name, hint, attributes = '') => `<div class="line"><label for="x">${name}</label><div class="value"><input type="text" id="x" ${attributes}><p class="hint">${hint}</p></div></div>`;
  const fill = async (html, label, profile = PROFILE) => {
    document.body.innerHTML = `<form>${html}</form>`;
    const { results } = await OriginFillFiller.fillAll(profile, 'generic', { fillDelay: 0 });
    const row = results.find(({ field }) => field.startsWith(label));
    return row ? [document.querySelector('#x').value, row.status, row.note] : null;
  };

  it('a number only: the whole amount, with a look at its unit', async () => {
    expect(await fill(hinted('Expected Annual CTC', 'Value should be numeric.'), 'Expected')).toEqual(['600000', 'attention', 'Entered 600000 for "6 LPA" — please check the unit; From your common answers']);
    expect(await fill(hinted('Expected CTC (in lakhs)', 'Value should be numeric.'), 'Expected')).toEqual(['6', 'success', 'From your common answers']);
    expect((await fill(hinted('Expected Annual CTC', 'Per year'), 'Expected'))[0]).toBe('6 LPA');
  });

  it('a dot for a last name you don\'t have', async () => {
    const single = { ...PROFILE, personal: { ...PROFILE.personal, lastName: '' } };
    expect((await fill(hinted('Last Name', 'If you do not have a last name then enter dot.', 'required'), 'Last', single))[0]).toBe('.');
    expect((await fill(hinted('Last Name', 'If you do not have a last name then enter dot.', 'required'), 'Last'))[0]).toBe('Verma');
  });

  it('a link that is too long loses what isn\'t needed, and is never cut', async () => {
    expect((await fill(hinted('LinkedIn', '', 'maxlength="35"'), 'LinkedIn'))[0]).toBe('linkedin.com/in/asha-rani-verma');
    expect(document.querySelector('#x').value.length).toBeLessThanOrEqual(35);
    await fill(hinted('LinkedIn', '', 'maxlength="20"'), 'LinkedIn');
    expect(document.querySelector('#x').value).toBe('');
  });

  it('letters in a picture are yours to type', async () => {
    expect(await fill('<label for="x">Please enter the text shown above *</label><input id="x" required>', 'Please enter')).toEqual(['', 'skipped', 'Type what the picture shows yourself']);
  });

  it('a box you have answered yourself needs no reminder', async () => {
    const asks = (value) => `<label for="x">Notice period *</label><input id="x" required value="${value}">`;
    expect((await fill(asks(''), 'Notice'))[1]).toBe('skipped');
    expect(await fill(asks('45 days'), 'Notice')).toBeNull();
  });
});

describe('one job after another', () => {
  const YES_NO = list('Select', 'Yes', 'No');
  const job = line('Company Name', BOX) + line('Designation', BOX);
  it('"Add experience: Yes / No" is Yes while there are more', () => {
    const more = Object.entries(planned(job + line('Add experience', YES_NO) + job + line('Add experience', YES_NO)));
    expect(planned(job + line('Add experience', YES_NO))['Add experience']).toBe('Yes');
    expect(more.filter(([name]) => name.startsWith('Add experience')).map(([, value]) => value)).toContain('No');
  });

  it('"Work Experience Details" with Yes / No asks whether there is any', () => {
    expect(planned(line('Work Experience Details', YES_NO))).toEqual({ 'Work Experience Details': 'Yes' });
    expect(planned(line('Work Experience Details', YES_NO), { ...PROFILE, workExperience: [] })).toEqual({ 'Work Experience Details': 'No' });
  });
});
