/** Boxes in tables, and names in plain text beside them: what each box is called and what goes in. */
const path = require('path');

loadContentScripts();
loadExtensionScript(path.join(__dirname, '../content/detector.js'));

const PROFILE = {
  id: 'p',
  personal: { firstName: 'Asha', lastName: 'Verma', email: 'asha@example.com', phone: '98765 43210', phoneCountryCode: '+91', address: '12 MG Road', city: 'Hyderabad', state: 'Telangana', country: 'India', zipCode: '500001' },
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Engineer', startDate: '2024-07', isCurrent: true, location: 'Hyderabad' },
    { company: 'Acme Analytics', jobTitle: 'Intern', startDate: '2024-01', endDate: '2024-06', location: 'Pune' }
  ],
  education: [
    { institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '2022-08', endYear: '2024-05', gpa: '81%' },
    { institution: 'Nizam College', degree: 'B.Sc', fieldOfStudy: 'Mathematics', startYear: '2019-06', endYear: '2022-05', gpa: '78%' }
  ],
  skills: ['Python', 'SQL', 'Excel'], certifications: ['AWS Cloud Practitioner', 'Azure Fundamentals'],
  application: {}, answers: [],
  faq: {
    tenthYear: '2016', tenthScore: '92%', twelfthYear: '2018', twelfthScore: '88%', languages: 'English, Hindi', gender: 'Female', maritalStatus: 'Single',
    willingToRelocate: 'Yes', disability: 'No', relativesAtCompany: 'No', totalExperience: '1 year', reasonForChange: 'Growth'
  }
};

const I = '<input>';
const n = (count, box = I) => Array(count).fill(box);
const row = (tag) => (...cells) => `<tr>${cells.map(cell => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
const [tr, th] = [row('td'), row('th')];
const table = (...rows) => `<table>${rows.join('')}</table>`;
const list = (...options) => `<select>${options.map(option => `<option>${option}</option>`).join('')}</select>`;
const radio = (name, value = 'on', text = '') => `<input type="radio" name="${name}" value="${value}">${text}`;
const tick = (name = '', value = 'on', text = '') => `<input type="checkbox" name="${name}" value="${value}">${text}`;

/** Fill a form with all the pauses for slow pages skipped. */
async function fillQuickly(profile) {
  jest.useFakeTimers();
  let report = null;
  OriginFillFiller.fillAll(profile, 'generic', { fillDelay: 0 }).then(result => { report = result; });
  while (!report) await jest.advanceTimersByTimeAsync(200);
  jest.useRealTimers();
  return report;
}

/** What a form holds after a fill, row by row; 'x' and '-' for ticks and choices. */
async function filled(html) {
  document.body.innerHTML = `<form>${html}</form>`;
  const report = await fillQuickly(PROFILE);
  const shown = (el) => (/checkbox|radio/.test(el.type) ? (el.checked ? 'x' : '-') : el.tagName === 'SELECT' && el.selectedIndex < 1 ? '' : el.value);
  const rows = Array.from(document.querySelectorAll('tr, [role="row"], .row')).filter(line => line.querySelector('input, select') && !line.querySelector('tr'));
  const boxesOf = (el) => Array.from(el.querySelectorAll('input, select')).map(shown);
  return { report, rows: rows.length ? rows.map(boxesOf) : [boxesOf(document)] };
}
const rowsOf = async (html) => (await filled(html)).rows;

const NUMPY = ['Numpy Labs', 'Engineer', '07/2024', ''];
const ACME = ['Acme Analytics', 'Intern', '01/2024', '06/2024'];
const WORK = '<h3>Work Experience</h3>';
const STUDIES = '<h3>Education</h3>';

describe('headings over the columns', () => {
  const HEADS = ['Company', 'Designation', 'From', 'To'];
  const inDivs = (cells) => `<div class="row">${cells.map(cell => `<div>${cell}</div>`).join('')}</div>`;
  test.each([
    ['one row for each job, and one to spare', `${WORK}${table(th(...HEADS), tr(...n(4)), tr(...n(4)), tr(...n(4)))}`, [NUMPY, ACME, ['', '', '', '']]],
    ['headings in plain cells', `${WORK}${table(tr('Name of Organisation', 'Position held', 'Date of joining', 'Date of leaving'), tr(...n(4)), tr(...n(4)))}`, [NUMPY, ACME]],
    ['numbered rows', `${WORK}${table(th('S.No', 'Employer', 'Role', 'DOJ', 'DOL'), tr('1', ...n(4)), tr('2', ...n(4)))}`, [NUMPY, ACME]],
    ['"Period" over "From" and "To"', `<b>Employment Details</b><table><tr><th rowspan="2">Organisation</th><th rowspan="2">Post held</th><th colspan="2">Period</th></tr>${th('From', 'To')}${tr(...n(4))}${tr(...n(4))}</table>`, [NUMPY, ACME]],
    ['headings in a table of their own', `${WORK}<div><div>${table(th(...HEADS))}</div><div>${table(tr(...n(4)), tr(...n(4)))}</div></div>`, [NUMPY, ACME]],
    ['rows of plain elements', `${WORK}<div>${inDivs(HEADS)}${inDivs(n(4))}${inDivs(n(4))}</div>`, [NUMPY, ACME]],
    ['rows and cells by role', `${WORK}<div role="table"><div role="row">${HEADS.map(head => `<span role="columnheader">${head}</span>`).join('')}</div>${`<div role="row">${n(4).map(box => `<span role="cell">${box}</span>`).join('')}</div>`.repeat(2)}</div>`, [NUMPY, ACME]],
    ['the same headings again for each job', `${WORK}${table(tr('Company', 'Designation'), tr(I, I), tr('From', 'To'), tr(I, I), tr('Company', 'Designation'), tr(I, I), tr('From', 'To'), tr(I, I))}`, [NUMPY.slice(0, 2), NUMPY.slice(2), ACME.slice(0, 2), ACME.slice(2)]],
    ['a saved row above is no heading', `${WORK}${table(tr(...HEADS), tr('Old Works', 'Clerk', '2010', '2012'), tr(...n(4)))}`, [NUMPY]],
    ['the title inside the table', table('<tr><td colspan="4"><b>Academic Record</b></td></tr>', tr('Degree', 'Institute', 'Year of passing', 'Marks (%)'), tr(...n(4)), tr(...n(4))), [['MCA', 'Osmania University', '2024', '81%'], ['B.Sc', 'Nizam College', '2022', '78%']]],
    ['no title at all', table(th('Qualification', 'College/University', 'Year', '% of marks'), tr(...n(4)), tr(...n(4))), [['MCA', 'Osmania University', '2024', '81%'], ['B.Sc', 'Nizam College', '2022', '78%']]]
  ])('%s', async (_, html, expected) => expect(await rowsOf(html)).toEqual(expected));

  it('lists for a month and a year under one heading', async () => {
    const date = list('Month', 'Jan', 'Jun', 'Jul') + list('Year', '2023', '2024');
    expect(await rowsOf(`${WORK}${table(th('Company', 'From', 'To'), tr(I, date, date), tr(I, date, date))}`)).toEqual([['Numpy Labs', 'Jul', '2024', '', ''], ['Acme Analytics', 'Jan', '2024', 'Jun', '2024']]);
  });

  it('a total under the jobs is about you', async () => {
    const rows = await rowsOf(`${WORK}${table(th('Company', 'Designation', 'Currently working'), tr(I, I, tick()), tr(I, I, tick()), `<tr><td colspan="2">Total experience</td><td>${I}</td></tr>`)}`);
    expect(rows).toEqual([['Numpy Labs', 'Engineer', 'x'], ['Acme Analytics', 'Intern', '-'], ['1 year']]);
  });

  it('the most one can get is not what you got', async () => {
    const rows = await rowsOf(`${STUDIES}${table(th('Degree', 'Total marks', 'Marks obtained', '%'), tr(...n(4)))}`);
    expect(rows).toEqual([['MCA', '', '81%', '81%']]);
  });

  it('two boxes for the same thing are about the same school', async () => {
    const beside = (name) => `<p><label>${name}</label>${I}</p>`;
    expect(await rowsOf(`${STUDIES}${table(th('Degree', 'Aggregate', '% of marks', 'Percentage'), tr(...n(4)))}`)).toEqual([['MCA', '81%', '81%', '81%']]);
    expect(await rowsOf(`${STUDIES}${['College', 'Degree', 'CGPA', 'Percentage', 'Year of passing', 'College', 'Percentage'].map(beside).join('')}`))
      .toEqual([['Osmania University', 'MCA', '', '81%', '2024', 'Nizam College', '78%']]);
  });

  it('why you left an earlier job is not why you look for a new one', async () => {
    const rows = await rowsOf(`${WORK}${table(th('Company', 'Reason for leaving'), tr(I, I), tr(I, I))}`);
    expect(rows).toEqual([['Numpy Labs', 'Growth'], ['Acme Analytics', '']]);
  });
});

describe('names at the start of the rows', () => {
  it('school exams come from your answers, degrees from your profile', async () => {
    const exams = ['10th / SSC', '12th / Intermediate', 'Graduation', 'Post Graduation'].map(exam => tr(exam, ...n(4)));
    expect(await rowsOf(`${STUDIES}${table(th('Examination', 'School / College', 'Board / University', 'Year of passing', '%'), ...exams)}`)).toEqual([
      ['', '', '2016', '92%'], ['', '', '2018', '88%'], ['Nizam College', '', '2022', '78%'], ['Osmania University', 'Osmania University', '2024', '81%']
    ]);
  });

  it('also when the exams are locked boxes, or stand over the columns', async () => {
    const locked = ['SSC', 'HSC', 'UG', 'PG'].map(exam => tr(`<input readonly value="${exam}">`, ...n(2)));
    expect((await rowsOf(`${STUDIES}${table(th('Exam', 'College', 'Year'), ...locked)}`)).map(([, ...rest]) => rest)).toEqual([['', '2016'], ['', '2018'], ['Nizam College', '2022'], ['Osmania University', '2024']]);
    expect(await rowsOf(`${STUDIES}${table(th('', '10th', '12th', 'Graduation', 'Post Graduation'), tr('School/College', ...n(4)), tr('Percentage', ...n(4)))}`)).toEqual([['', '', 'Nizam College', 'Osmania University'], ['92%', '88%', '78%', '81%']]);
  });

  it('a degree you do not have stays empty', async () => {
    const degrees = ['B.E / B.Tech', 'B.Sc', 'M.E / M.Tech', 'MCA', 'Any other'].map(degree => tr(degree, I, I));
    expect(await rowsOf(`${STUDIES}${table(th('Degree', 'College', 'Year of passing'), ...degrees)}`)).toEqual([['', ''], ['Nizam College', '2022'], ['', ''], ['Osmania University', '2024'], ['', '']]);
  });

  test.each([
    ['a job in each column', table(th('Particulars', 'Current Employer', 'Previous Employer'), tr('Name of company', I, I), tr('Designation', I, I), tr('From', I, I), tr('To', I, I)), [['Numpy Labs', 'Acme Analytics'], ['Engineer', 'Intern'], ['07/2024', '01/2024'], ['', '06/2024']]],
    ['a job in each column without headings', `${WORK}${table(tr('Company', I, I), tr('Designation', I, I))}`, [['Numpy Labs', 'Acme Analytics'], ['Engineer', 'Intern']]],
    ['"Particulars" and "Details"', table(th('Particulars', 'Details'), tr('First Name', I), tr('Last Name', I), tr('Mobile No', I)), [['Asha'], ['Verma'], ['98765 43210']]],
    ['your address twice', table(th('', 'Present Address', 'Permanent Address'), tr('City', I, I), tr('Pin code', I, I)), [['Hyderabad', 'Hyderabad'], ['500001', '500001']]]
  ])('%s', async (_, html, expected) => expect(await rowsOf(html)).toEqual(expected));
});

describe('a name beside its box', () => {
  const FOUR = [['Asha', 'Verma'], ['Hyderabad', 'Telangana']];
  const beside = (cells) => `<div class="row">${cells.map(cell => `<div>${cell}</div>`).join('')}</div>`;
  test.each([
    ['two pairs a row', table(tr('First Name', I, 'Last Name', I), tr('City', I, 'State', I)), FOUR],
    ['with a colon between', table(tr('First Name', ':', I, 'Last Name', ':', I), tr('City', ':', I, 'State', ':', I)), FOUR],
    ['over the box in one cell', table(tr(`First Name<br>${I}`, `Last Name<br>${I}`), tr(`City<br>${I}`, `State<br>${I}`)), FOUR],
    ['in the row above', table(tr('First Name', 'Last Name'), tr(I, I), tr('City', 'State'), tr(I, I)), FOUR],
    ['in rows of plain elements', beside(['First Name', I, 'Last Name', I]) + beside(['City', I, 'State', I]), FOUR],
    ['in tables inside a table', table(tr('First Name', table(tr(I)), 'Last Name', table(tr(I)))), [['Asha'], ['Verma']]],
    ['in plain text', `First name: ${I} Last name: ${I}<br>City: ${I}<br>`, [['Asha', 'Verma', 'Hyderabad']]],
    ['in plain text on the line above', `First name:<br>${I}<br>Last name:<br>${I}<br>City:<br>${I}`, [['Asha', 'Verma', 'Hyderabad']]],
    ['in paragraphs', `<p>First name</p>${I}<p>Last name</p>${I}<p>City</p>${I}`, [['Asha', 'Verma', 'Hyderabad']]],
    ['in a list of terms', `<dl><dt>First Name</dt><dd>${I}</dd><dt>Last Name</dt><dd>${I}</dd></dl>`, [['Asha', 'Verma']]]
  ])('%s', async (_, html, expected) => expect(await rowsOf(html)).toEqual(expected));

  it('a "*" marks what must be filled: under a heading only for the first entry', () => {
    const required = (html) => {
      document.body.innerHTML = `<form>${html}</form>`;
      return OriginFillGeneric.getFields({ profile: PROFILE }).map(field => field.required);
    };
    expect(required(`${WORK}${table(th('Company *', 'Designation'), tr(I, I), tr(I, I))}`)).toEqual([true, false, false, false]);
    expect(required(table(tr('First Name *', I, 'Last Name', I)))).toEqual([true, false]);
    expect(required(`First name*: ${I}<br>Last name: ${I}`)).toEqual([true, false]);
  });
});

describe('choices without labels', () => {
  test.each([
    ['"Yes" and "No" over the columns', table(th('', 'Yes', 'No'), tr('Are you willing to relocate?', radio('a', 1), radio('a', 2)), tr('Do you have any disability?', radio('b', 1), radio('b', 2))), [['x', '-'], ['-', 'x']]],
    ['text after each', table(tr('Gender', `${radio('g', 1, ' Male')} ${radio('g', 2, ' Female')}`)), [['-', 'x']]],
    ['text before each', table(tr('Gender', `Male ${radio('g', 1)} Female ${radio('g', 2)}`)), [['-', 'x']]],
    ['text in cells of its own', table(tr('Gender', radio('g', 1), 'Male', radio('g', 2), 'Female')), [['-', 'x']]],
    ['two questions in lines of text', `<p>Gender: ${radio('g', 1, 'Male')} ${radio('g', 2, 'Female')}</p><p>Marital status: ${radio('m', 1, 'Single')} ${radio('m', 2, 'Married')}</p>`, [['-', 'x', 'x', '-']]],
    ['a note under the question', `<p>Gender</p><p>This information is only used for statistics.</p>${radio('g', 1, 'Male')} ${radio('g', 2, 'Female')}`, [['-', 'x']]],
    ['your languages', `<h4>Languages known</h4>${table(tr(tick('l', 1), 'English', tick('l', 2), 'Tamil', tick('l', 3), 'Hindi'))}`, [['x', '-', 'x']]],
    ['one tick box in each row, all of one name', `${WORK}${table(th('Company', 'Current job'), tr(I, tick('now[]', 1)), tr(I, tick('now[]', 2)))}`, [['Numpy Labs', 'x'], ['Acme Analytics', '-']]],
    ['"Yes" and "No" in a cell of each job', `${WORK}${table(th('Company', 'Still working there?'), ...[1, 2].map(i => tr(I, `${radio(`s${i}`, 'Y', ' Yes')} ${radio(`s${i}`, 'N', ' No')}`)))}`, [['Numpy Labs', 'x', '-'], ['Acme Analytics', '-', 'x']]]
  ])('%s', async (_, html, expected) => expect(await rowsOf(html)).toEqual(expected));

  it('how well you know something is yours to say', async () => {
    const levels = th('Skill', '1', '2', '3') + tr('Communication', radio('c', 1), radio('c', 2), radio('c', 3));
    expect(await rowsOf(table(levels))).toEqual([['-', '-', '-']]);
    expect(await rowsOf(table(th('Language', 'Read', 'Write'), tr('English', tick(), tick())))).toEqual([['-', '-']]);
  });
});

describe('one of yours in each row', () => {
  test.each([
    ['skills', table(th('Skill', 'Years of experience'), ...n(4, tr(I, I))), [['Python', ''], ['SQL', ''], ['Excel', ''], ['', '']]],
    ['one skill in a table with one row', table(th('Skill', 'Years of experience'), tr(I, I)), [['Python', '']]],
    ['all skills when the row is about you', table(th('Skills', 'City'), tr(I, I)), [['Python, SQL, Excel', 'Hyderabad']]],
    ['languages', table(th('Language', 'Proficiency'), tr(I, I), tr(I, I)), [['English', ''], ['Hindi', '']]],
    ['certificates', table(th('Certification', 'Issued by'), tr(I, I), tr(I, I)), [['AWS Cloud Practitioner', ''], ['Azure Fundamentals', '']]]
  ])('%s', async (_, html, expected) => expect(await rowsOf(html)).toEqual(expected));

  it('the report counts them, and lists what only you know once', async () => {
    const { report } = await filled(table(th('Skill', 'Years of experience'), tr(I, I), tr(I, I)));
    expect(report.results.map(({ field, status }) => `${field}: ${status}`)).toEqual(['Skill 1: success', 'Years of experience: skipped', 'Skill 2: success']);
  });
});

describe('rows about others stay empty', () => {
  test.each([
    ['referees', `<p><b>Professional Reference</b></p>${table(tr('Name', 'Designation', 'Company', 'Phone', 'Email'), tr(...n(5)))}`],
    ['people without a title', table(th('Name', 'Designation', 'Organisation', 'Mobile', 'Email'), tr(...n(5)), tr(...n(5)))],
    ['family', `<h4>Family Details</h4>${table(th('Name', 'Relationship', 'Occupation', 'Date of birth'), tr(...n(4)), tr(...n(4)))}`],
    ['family down the side', table(th('', 'Name', 'Occupation'), tr('Father', I, I), tr('Mother', I, I))],
    ['projects', `<h3>Projects</h3>${table(th('Title', 'Role', 'Company', 'From', 'To'), tr(...n(5)), tr(...n(5)))}`],
    ['trainings', `<h4>Trainings attended</h4>${table(th('Course', 'Institute', 'Duration', 'Year'), tr(...n(4)))}`],
    ['an order', table(th('Item', 'Quantity', 'Price'), tr(...n(3)), tr(...n(3)))]
  ])('%s', async (_, html) => expect((await rowsOf(html)).flat().filter(Boolean)).toEqual([]));
});

it('a long page is read without looking at every box from every box', () => {
  const line = '<div class="row"><div><span>Some question here</span></div><div><div><input></div></div></div>';
  const { checkVisibility } = Element.prototype;
  const looksPerBox = (count) => {
    document.body.innerHTML = `<form>${line.repeat(count)}</form>`;
    let looks = 0;
    Element.prototype.checkVisibility = function look(...args) { looks++; return checkVisibility.apply(this, args); };
    OriginFillGeneric.getFields({ profile: PROFILE });
    Element.prototype.checkVisibility = checkVisibility;
    return looks / count;
  };
  expect(looksPerBox(80)).toBeLessThan(looksPerBox(20) * 1.5);
});
