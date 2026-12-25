/** Boxes in tables: the name of a box stands over its column, at the start of its row or beside it. */
'use strict';

const { rowsWith } = require('../harness');

const PLACE = 'https://jobs.lever.co/acme';
const PEOPLE = '<p><label for="n">Full name</label> <input id="n" required></p><p><label for="e">Email</label> <input id="e" type="email" required></p>';
const BOX = '<input>';
const row = (cells, tag = 'td') => `<tr>${cells.map(cell => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
const boxes = (count) => Array(count).fill(BOX);
const table = (heads, rows, more = '') => `<table id="t"${more}><thead>${row(heads, 'th')}</thead><tbody>${rows.map(cells => row(cells)).join('')}</tbody></table>`;
const page = (body, script = '') => `<!doctype html><title>Apply – Analyst</title><style>
  .grid { display: grid; grid-template-columns: repeat(4, 150px); gap: 6px; } .line { display: flex; gap: 6px; } .line > * { width: 150px; } input { width: 130px; } input[type=radio], input[type=checkbox] { width: auto; }
  </style><h1>Apply for Analyst</h1><form>${PEOPLE}${body}<button>Submit application</button></form>${script ? `<script>${script}</script>` : ''}`;

const PROFILE = {
  personal: { firstName: 'Asha', lastName: 'Verma', fullName: '', email: 'asha@example.com', phone: '98765 43210', phoneCountryCode: '+91', address: '12 MG Road', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India' },
  skills: ['Python', 'SQL', 'Power BI'], answers: [],
  faq: { tenthYear: '2016', tenthScore: '92%', twelfthYear: '2018', twelfthScore: '88%', languages: 'English, Hindi', willingToRelocate: 'Yes', disability: 'No', reasonForChange: 'Growth' },
  workExperience: [
    { id: 'w1', company: 'Numpy Labs', jobTitle: 'Data Analyst', startDate: '2024-07', isCurrent: true },
    { id: 'w2', company: 'Acme Analytics', jobTitle: 'Intern', startDate: '2024-01', endDate: '2024-06' },
    { id: 'w3', company: 'Zeta Works', jobTitle: 'Trainee', startDate: '2023-02', endDate: '2023-08' }
  ],
  education: [
    { id: 'e1', institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '2022-08', endYear: '2024-05', gpa: '81%' },
    { id: 'e2', institution: 'Nizam College', degree: 'B.Sc', fieldOfStudy: 'Mathematics', startYear: '2019-06', endYear: '2022-05', gpa: '78%' }
  ]
};
const [NUMPY, ACME, ZETA] = [['Numpy Labs', 'Data Analyst', '07/2024', ''], ['Acme Analytics', 'Intern', '01/2024', '06/2024'], ['Zeta Works', 'Trainee', '02/2023', '08/2023']];

/** What the rows of a table hold: 'x' and '-' for a tick or a choice. */
const rowsIn = (tab, selector = '#t tr') => tab.$$eval(selector, rows => rows
  .map(tr => Array.from(tr.querySelectorAll('input, select')).map(el => (/checkbox|radio/.test(el.type) ? (el.checked ? 'x' : '-') : el.value)))
  .filter(cells => cells.length));

// One more row for each press, like a sheet of paper that grows
const GROWS = `document.querySelector('#more').onclick = () => {
  const body = document.querySelector('#t tbody');
  const next = body.rows[0].cloneNode(true);
  next.querySelectorAll('input').forEach(box => { box.value = ''; });
  body.appendChild(next);
};`;

module.exports = async (t) => {
  const { PROFILE: ADA } = require('../harness');
  await t.useProfile({ ...ADA, ...PROFILE });
  const fill = async (name, body, script) => {
    const address = `${PLACE}/${name}`;
    t.serve(address, page(body, script));
    const tab = await t.open(name, address, '#e');
    return { tab, report: await t.autofill(tab) };
  };

  t.section('Headings over the columns');
  const JOBS = ['Company', 'Designation', 'From', 'To'];
  const WAYS = {
    'a table of jobs, one row too many': [`<h2>Work experience</h2>${table(JOBS, [boxes(4), boxes(4), boxes(4), boxes(4)])}`, '#t tr', [NUMPY, ACME, ZETA, ['', '', '', '']]],
    '"Period" over "From" and "To"': [`<h2>Employment details</h2><table id="t"><tr><th rowspan="2">S.No</th><th rowspan="2">Organisation</th><th rowspan="2">Post held</th><th colspan="2">Period</th></tr>${row(['From', 'To'], 'th')}${row(['1', ...boxes(4)])}${row(['2', ...boxes(4)])}</table>`, '#t tr', [NUMPY, ACME]],
    'headings in a table of their own': [`<h2>Work experience</h2><div><div><table>${row(JOBS, 'th')}</table></div><div><table id="t">${row(boxes(4))}${row(boxes(4))}</table></div></div>`, '#t tr', [NUMPY, ACME]],
    'rows without a <table>': [`<h2>Work experience</h2><div><div class="line">${JOBS.map(name => `<span>${name}</span>`).join('')}</div>${`<div class="line entry">${boxes(4).map(box => `<div>${box}</div>`).join('')}</div>`.repeat(2)}</div>`, '.entry', [NUMPY, ACME]],
    'a grid without rows (display: grid)': [`<h2>Work experience</h2><div class="grid" id="g">${JOBS.map(name => `<div>${name}</div>`).join('')}${boxes(8).map(box => `<div>${box}</div>`).join('')}</div>`, '#g', [[...NUMPY, ...ACME]]],
    'a saved row above is no heading': [`<h2>Work experience</h2><table id="t">${row(JOBS)}${row(['Old Works', 'Clerk', '2010', '2012'])}${row(boxes(4))}</table>`, '#t tr', [NUMPY]]
  };
  for (const [name, [body, selector, expected]] of Object.entries(WAYS)) {
    const { tab } = await fill(`heads-${Object.keys(WAYS).indexOf(name)}`, body);
    t.check(name, await rowsIn(tab, selector), expected);
  }

  t.section('Names at the start of the rows');
  const EXAMS = ['10th', '12th', 'Graduation', 'Post Graduation'];
  const schools = await fill('schools', `<h2>Educational qualification</h2>${table(['Examination', 'School / College', 'Board / University', 'Year of passing', '%'], EXAMS.map(exam => [exam, ...boxes(4)]))}`);
  t.check('school exams from your answers, degrees from your profile', await rowsIn(schools.tab), [
    ['', '', '2016', '92%'], ['', '', '2018', '88%'], ['Nizam College', '', '2022', '78%'], ['Osmania University', 'Osmania University', '2024', '81%']
  ]);
  const across = await fill('across', `<h2>Employment</h2>${table(['Particulars', 'Current employer', 'Previous employer'], ['Name of the company', 'Designation', 'From', 'To'].map(name => [name, BOX, BOX]))}`);
  t.check('a job in each column', await rowsIn(across.tab), [['Numpy Labs', 'Acme Analytics'], ['Data Analyst', 'Intern'], ['07/2024', '01/2024'], ['', '06/2024']]);
  const pairs = await fill('pairs', `<table id="t">${row(['First Name', BOX, 'Last Name', BOX])}${row(['Mobile No. *', BOX, 'City', BOX])}${row(['State', BOX, 'Pin code', BOX])}</table>`);
  t.check('name, box, name, box', await rowsIn(pairs.tab), [['Asha', 'Verma'], ['98765 43210', 'Hyderabad'], ['Telangana', '500001']]);

  t.section('A table that grows');
  const grown = await fill('grows', `<h2>Work experience</h2>${table(JOBS, [boxes(4)])}<button type="button" id="more">Add row</button>`, GROWS);
  t.check('a row for each job', await rowsIn(grown.tab), [NUMPY, ACME, ZETA]);
  t.check('nothing failed', rowsWith(grown.report, 'failed'), []);
  await t.autofill(grown.tab);
  t.check('a second press adds nothing', await rowsIn(grown.tab), [NUMPY, ACME, ZETA]);
  const skills = await fill('skills', `<h2>Technical skills</h2>${table(['Skill', 'Years of experience'], [boxes(2)])}<button type="button" id="more">+ Add more</button>`, GROWS);
  t.check('a row for each skill, how long is yours to say', await rowsIn(skills.tab), [['Python', ''], ['SQL', ''], ['Power BI', '']]);

  t.section('Choices in a table');
  const choice = (name) => `<input type="radio" name="${name}">`;
  const asked = await fill('choices', `${table(['', 'Yes', 'No'], [['Are you willing to relocate?', choice('a'), choice('a')], ['Do you have any disability?', choice('b'), choice('b')]])}`);
  t.check('"Yes" and "No" over the columns', await rowsIn(asked.tab), [['x', '-'], ['-', 'x']]);
  const now = await fill('now', `<h2>Work experience</h2>${table(['Company', 'Designation', 'Current job'], [1, 2].map(n => [BOX, BOX, `<input type="checkbox" name="now[]" value="${n}">`]))}`);
  t.check('a tick box in each row', await rowsIn(now.tab), [['Numpy Labs', 'Data Analyst', 'x'], ['Acme Analytics', 'Intern', '-']]);

  t.section('Tables about others stay empty');
  const others = await fill('others', [
    `<h2>References</h2>${table(['Name', 'Designation', 'Company', 'Mobile', 'Email'], [boxes(5), boxes(5)])}`,
    `<h2>Family details</h2>${table(['Name', 'Relationship', 'Occupation', 'Contact no.'], [boxes(4), boxes(4)])}`,
    `<h2>Projects</h2>${table(['Title', 'Role', 'Company', 'From', 'To'], [boxes(5), boxes(5)])}`,
    `<h2>Trainings attended</h2>${table(['Course', 'Institute', 'Duration', 'Year'], [boxes(4)])}`
  ].join(''));
  t.check('referees, family, projects, trainings', (await rowsIn(others.tab)).flat().filter(Boolean), []);
  t.check('your own name and email are in', await others.tab.$$eval('#n, #e', all => all.map(el => el.value)), ['Asha Verma', 'asha@example.com']);
};
