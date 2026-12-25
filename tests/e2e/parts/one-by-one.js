/** Forms that take one job, school or skill at a time: all of yours go in, whatever way the form does it */
'use strict';

const fs = require('fs');
const path = require('path');
const { PROFILE, state, rowsWith } = require('../harness');

const FORM = 'https://jobs.lever.co/acme/one-by-one/apply';
const SAVED = {
  ...PROFILE,
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', location: 'Hyderabad, India', isCurrent: true, startDate: '2024-07', endDate: '', bullets: [] },
    { company: 'Acme Analytics', jobTitle: 'Software Intern', location: 'Pune, India', isCurrent: false, startDate: '2024-01', endDate: '2024-06', bullets: [] },
    { company: 'Bharat Retail', jobTitle: 'Sales Associate', location: 'Pune, India', isCurrent: false, startDate: '2021-05', endDate: '2022-03', bullets: [] }
  ],
  education: [
    { institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '08/2022', endYear: '05/2024' },
    { institution: 'Sri Chaitanya Degree College', degree: 'BCA', fieldOfStudy: 'Computer Applications', startYear: '06/2019', endYear: '04/2022' }
  ],
  skills: ['Python', 'SQL', 'CSS']
};
const JOBS = [
  { company: 'Numpy Labs', title: 'Software Engineer', from: '2024-07', to: '', current: true },
  { company: 'Acme Analytics', title: 'Software Intern', from: '2024-01', to: '2024-06', current: false },
  { company: 'Bharat Retail', title: 'Sales Associate', from: '2021-05', to: '2022-03', current: false }
];
const SCHOOLS = [
  { school: 'Osmania University', degree: 'MCA', major: 'Computer Applications', from: '2022-08', to: '2024-05' },
  { school: 'Sri Chaitanya Degree College', degree: 'BCA', major: 'Computer Applications', from: '2019-06', to: '2022-04' }
];
const LAYOUTS = [
  ['kind=blocks&skills=enter', 'a new block each time; skills with Enter'],
  ['kind=form&skills=add', 'a small form with "Save"; skills with an "Add" button'],
  ['kind=popup&skills=suggest', 'a pop-up, kept in a table, with calendars; skills from suggestions']
];
const MORE = [
  ['kind=table&skills=comma', 'boxes whose "Add" moves them into a table; skills with commas'],
  ['kind=plus&skills=blocks', 'a bare "+"; a block for each skill'],
  ['kind=ask', '"Do you have another one to add?" Yes / No']
];

/** Fill a form of each kind twice, side by side, and compare what it holds. */
const fillEach = (layouts) => async (t) => {
  t.serve(FORM, fs.readFileSync(path.join(__dirname, '..', 'one-by-one.html'), 'utf8'));
  await t.useProfile(SAVED);
  const skillsIn = (query) => (/skills=/.test(query) ? SAVED.skills : []);

  await Promise.all(layouts.map(async ([query, title]) => {
    const page = await t.open(query, `${FORM}?${query}`, '#send');
    const report = await t.autofill(page);
    const first = await state(page);
    const again = await t.autofill(page);
    const second = await state(page);
    t.section(title[0].toUpperCase() + title.slice(1));
    t.check('every job', first.work, JOBS);
    t.check('every school', first.education, SCHOOLS);
    if (skillsIn(query).length) t.check('every skill, on its own', first.skills, SAVED.skills);
    t.check('nothing failed, no form left open, nothing sent', [rowsWith(report, 'failed'), first.open, first.isSent], [[], 0, false]);
    t.check('a second press adds nothing', [second.work, second.education, second.skills, second.presses, rowsWith(again, 'failed')], [JOBS, SCHOOLS, skillsIn(query), first.presses, []]);
    await page.close();
  }));
};

module.exports = Object.assign(fillEach(LAYOUTS), { fillEach, MORE });
