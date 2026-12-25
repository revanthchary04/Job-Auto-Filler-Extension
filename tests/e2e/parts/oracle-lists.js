/** Oracle Recruiting: jobs, schools and skills, added one at a time */
'use strict';

const { HOSTS, PROFILE, state, rowsWith } = require('../harness');

const step = (query = '') => `https://${HOSTS.oracle}/en/sites/jobsearch/job/1234/apply/section/2${query}`;
const SAVED = {
  ...PROFILE,
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', location: 'Hyderabad, India', isCurrent: true, startDate: '2022-07', endDate: '', bullets: ['Built data tools'] },
    { company: 'Acme Analytics', jobTitle: 'Software Intern', location: 'Pune, India', isCurrent: false, startDate: '2022-01', endDate: '2022-06', bullets: [] }
  ],
  education: [
    { institution: 'Osmania University', degree: 'B.Tech', fieldOfStudy: 'Computer Science', startYear: '08/2018', endYear: '05/2022' },
    { institution: 'Narayana Junior College', degree: 'Intermediate', fieldOfStudy: 'MPC', startYear: '06/2016', endYear: '04/2018' }
  ],
  skills: ['Python', 'SQL', 'C++']
};
const JOBS = [
  { employer: 'Numpy Labs', title: 'Software Engineer', current: true, start: { Month: 'July', Year: '2022' }, city: 'Hyderabad', country: 'India', duties: 'Built data tools' },
  { employer: 'Acme Analytics', title: 'Software Intern', start: { Month: 'January', Year: '2022' }, end: { Month: 'June', Year: '2022' }, city: 'Pune', country: 'India' }
];
const SCHOOLS = [
  { school: 'Osmania University', degree: 'BT - Bachelor of Technology', major: 'Computer Science', start: { Month: 'August', Year: '2018' }, end: { Month: 'May', Year: '2022' }, graduated: true },
  { school: 'Other', degree: 'HS - Higher Secondary', major: 'MPC', start: { Month: 'June', Year: '2016' }, end: { Month: 'April', Year: '2018' }, graduated: true }
];
const inOrder = (entry) => Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)));
const byName = (entries) => entries.map(inOrder);
const notes = (report) => report.results.map(r => r.note).filter(Boolean);

module.exports = async (t) => {
  await t.useProfile(SAVED);
  for (const [name, query] of [['A list each', ''], ['Jobs and schools in one timeline', '?layout=timeline']]) {
    t.section(name);
    const page = await t.open(name, step(query), '.save-btn, [data-qa="add134"]');
    const report = await t.autofill(page);
    const { education, experience, skills, files, links } = await state(page);
    t.check('jobs', byName(experience), byName(JOBS));
    t.check('schools; a college it doesn\'t have is "Other"', byName(education), byName(SCHOOLS));
    t.check('skills', skills.map(s => s.name), ['Python', 'SQL', 'C++']);
    t.check('no form is left open, nothing failed', [await page.locator('.save-btn').count(), rowsWith(report, 'failed')], [0, []]);
    t.check('the résumé, and a link for the box without a name', [files.resume, links], ['Ada_Lovelace_Resume.pdf', ['https://linkedin.com/in/ada']]);

    const again = await t.autofill(page);
    const after = await state(page);
    t.check('a second press adds nothing', [after.experience.length, after.education.length, after.skills.length], [2, 2, 3]);
    t.check('and says so', notes(again).filter(note => note === 'Already in the list').length, 5);
    await page.close();
  }
};
