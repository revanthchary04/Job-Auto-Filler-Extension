/** Oracle Recruiting: lists that hold something already */
'use strict';

const { HOSTS, PROFILE, state } = require('../harness');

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

const holdSomething = async (t) => {
  await t.useProfile(SAVED);
  t.section('Entries read from a résumé');
  const imported = await t.open('import', step('?import=1'), '[data-qa="add134"]');
  await t.autofill(imported);
  const completed = await state(imported);
  t.check('what they lack is filled in, and the missing ones are added', [completed.experience.map(j => [j.title, j.start]), completed.education.map(s => [s.school, s.degree])],
    [[['Software Engineer', JOBS[0].start], ['Software Intern', JOBS[1].start]], SCHOOLS.map(s => [s.school, s.degree])]);
  t.check('skills aren\'t doubled', completed.skills.map(s => s.name), ['Python', 'Docker', 'SQL', 'C++']);
  await imported.close();

  const reworded = await t.open('reworded', step('?import=other'), '[data-qa="add134"]');
  const report = await t.autofill(reworded);
  const kept = await state(reworded);
  t.check('a job in other words isn\'t added a second time', kept.experience.map(j => j.title), ['Software Engineer', 'SWE Intern']);
  t.check('and you hear about it', notes(report).filter(note => note.startsWith('Not added: Software Intern, Acme Analytics — "SWE Intern" in this list may be it')).length, 1);
  await reworded.close();
};

module.exports = Object.assign(holdSomething, { step, SAVED, JOBS, byName, notes });
