/** Workday: a site that ignores script clicks, with dates written day-first */
'use strict';

const { WORKDAY_APPLY, PROFILE, rowsWith, state } = require('../harness');

module.exports = async (t) => {
  // ─── A Workday site that ignores clicks from scripts; dates written day-first ───
  t.section('Workday · site that ignores script clicks, day-first dates');
  await t.sw.evaluate(async (profile) => {
    await chrome.storage.local.set({ originfill_profiles: [profile] });
  }, {
    ...PROFILE,
    personal: { ...PROFILE.personal, country: 'India', phoneCountryCode: '+91' },
    workExperience: [
      { company: 'Numpy', jobTitle: 'Software Engineer', location: 'Hyderabad, India', isCurrent: false, startDate: '21-12-2020', endDate: '05-06-2022', bullets: ['Built things'] },
      { company: 'Analytical Engines', jobTitle: 'Intern', location: 'Hyderabad', isCurrent: false, startDate: '01-01-2019', endDate: '30-06-2019', bullets: [] }
    ],
    education: [
      { institution: 'Vaageshwari College of Engineering', degree: 'B.Tech', fieldOfStudy: 'Electronics and Communication', startYear: '2015', endYear: '2019', gpa: '8.4', location: '' }
    ]
  });
  const strict = await t.open('workday-strict');
  await strict.goto(`${WORKDAY_APPLY}?step=my-experience&strictClicks=1`);
  await strict.waitForSelector('[data-automation-id="myExperiencePage"]');
  const strictReport = await t.autofill(strict);
  const s5 = await state(strict);
  const strictEvents = await strict.evaluate(() => window.__mockEvents);
  t.check('picks skills with the keyboard when clicks are ignored', s5.skills, ['Python', 'JavaScript', 'SQL', 'Cascading Style Sheets (CSS)']);
  t.check('used the keyboard', strictEvents.filter(e => e.startsWith('pick:keyboard:')).length >= 3, true);
  t.check('job 1 from "21-12-2020" / "05-06-2022" (India → day first)', [s5['work0.from'], s5['work0.to']], [{ month: '12', year: '2020' }, { month: '06', year: '2022' }]);
  t.check('job 1 title/company', [s5['work0.jobTitle'], s5['work0.company']], ['Software Engineer', 'Numpy']);
  t.check('job 2 from "01-01-2019" / "30-06-2019"', [s5['work1.from'], s5['work1.to']], [{ month: '01', year: '2019' }, { month: '06', year: '2019' }]);
  t.check('college spelled differently in Workday ("Engg, Karimnagar"), not its look-alike', s5['edu0.school'], ['Vaageshwari College of Engg, Karimnagar']);
  t.check('field of study it doesn\'t list → "Other - Not Listed", not "Electronics and Instrumentation"', s5['edu0.fieldOfStudy'], ['Other - Not Listed']);
  t.check('"B.Tech" → "Bachelor\'s Degree"', s5['edu0.degree'], "Bachelor's Degree");
  t.check('education years', [s5['edu0.from'], s5['edu0.to']], [{ month: '', year: '2015' }, { month: '', year: '2019' }]);
  t.check('GPA', s5['edu0.gpa'], '8.4');
  t.check('flags the "Other" pick for a look', (strictReport.results || []).filter(r => /isn't in Workday's list/.test(r.note || '')).map(r => r.status), ['attention']);
  t.check('no failed fields (keyboard path)', rowsWith(strictReport, 'failed'), []);
  t.check('keyboard path stays quick (under 30 seconds)', strictReport.elapsed < 30000, true);
  await t.sw.evaluate(async (profile) => {
    await chrome.storage.local.set({ originfill_profiles: [profile] });
  }, PROFILE);
  await strict.close();
};
