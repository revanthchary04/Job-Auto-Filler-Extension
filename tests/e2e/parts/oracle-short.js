/** Oracle Recruiting's shorter form: schools without dates, Yes / No buttons, one entry in the list already */
'use strict';

const { HOSTS, PROFILE, state, rowsWith } = require('../harness');

const step = (query) => `https://${HOSTS.oracle}/en/sites/jobsearch/job/1234/apply/section/2?layout=short${query}`;
const SAVED = {
  ...PROFILE,
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', location: '', isCurrent: true, startDate: '2024-07', endDate: '', bullets: [] },
    { company: 'Acme Analytics', jobTitle: 'Software Intern', location: '', isCurrent: false, startDate: '2024-01', endDate: '2024-06', bullets: [] }
  ],
  education: [ // The same subject twice; the first college isn't one of Oracle's
    { institution: 'Vidya College', degree: 'M.Sc', fieldOfStudy: 'Computer Applications', startYear: '08/2022', endYear: '05/2024', gpa: '8.6' },
    { institution: 'Osmania University', degree: 'B.Tech', fieldOfStudy: 'Computer Applications', startYear: '08/2018', endYear: '05/2022', gpa: '7.9' }
  ],
  skills: ['JavaScript, HTML, CSS', 'Scikit-learn'] // Three of them saved as one
};
const MASTERS = { degree: 'MS - Master of Science', major: 'Computer Applications', school: 'Other' };
const BACHELORS = { degree: 'BT - Bachelor of Technology', major: 'Computer Applications', school: 'Osmania University', gpa: '7.9', graduated: true, latest: 'No' };
const JOBS = ['Software Engineer', 'Software Intern'];
const SKILLS = ['JavaScript', 'HTML', 'CSS', 'Scikit-learn'];
const inOrder = (entry) => Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)));
const listed = ({ education, experience, skills }) => [education.map(inOrder), experience.map(job => job.title), skills.map(skill => skill.name)];

module.exports = async (t) => {
  await t.useProfile(SAVED);
  const run = async (name, query, expected) => {
    const page = await t.open(name, step(query), '[data-qa="add134"]');
    const report = await t.autofill(page);
    const first = await state(page);
    const again = await t.autofill(page);
    const second = await state(page);
    t.section(name);
    t.check('every school, job and skill, one at a time', listed(first), expected);
    t.check('nothing failed, nothing sent', [rowsWith(report, 'failed'), first.submitted], [[], false]);
    t.check('a second press adds nothing', [listed(second), second.hints, rowsWith(again, 'failed')], [expected, first.hints, []]);
    await page.close();
  };
  const all = [[{ ...MASTERS, gpa: '8.6', graduated: true, latest: 'Yes' }, BACHELORS].map(inOrder), JOBS, SKILLS];
  const missing = [[MASTERS, BACHELORS].map(inOrder), JOBS, SKILLS];
  await Promise.all([run('Empty lists', '', all), run('One school is there already', '&import=one', missing)]);
};
