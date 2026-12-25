/** Date boxes that can't be typed in: the date is picked from their calendar, whoever made it */
'use strict';

const fs = require('fs');
const path = require('path');
const { PROFILE, state, rowsWith } = require('../harness');

const FORM = 'https://jobs.lever.co/acme/calendars/apply';

module.exports = async (t) => {
  t.section('A calendar of another make for each date');
  t.serve(FORM, fs.readFileSync(path.join(__dirname, '..', 'calendars.html'), 'utf8'));
  await t.useProfile({
    ...PROFILE,
    personal: { ...PROFILE.personal, country: 'India' },
    faq: { ...PROFILE.faq, dateOfBirth: '2000-08-05' },
    workExperience: [
      { company: 'Numpy Labs', jobTitle: 'Test Engineer', location: '', isCurrent: false, startDate: '2024-07-15', endDate: '2026-02-28', bullets: [] },
      { company: 'Acme Analytics', jobTitle: 'Trainee', location: '', isCurrent: false, startDate: '2022-01-10', endDate: '2022-06', bullets: [] }
    ],
    education: [{ institution: 'Osmania University', degree: 'B.Tech', fieldOfStudy: 'Computer Science', startYear: '08/2018', endYear: '05/2022' }]
  });
  const page = await t.open('calendars', FORM, '#passed');
  const report = await t.autofill(page);
  const { shown, isSent } = await state(page);
  const box = (id) => page.locator(`#${id}`).inputValue();
  const row = (label) => report.results.find(r => r.field.startsWith(label)) || {};

  t.check('lists for month and year', [shown.dob, await box('dob')], ['2000-08-05', '05/08/2000']);
  t.check('arrows only', [shown.from1, await box('from1')], ['2024-07-15', '15 Jul 2024']);
  t.check('arrows for years too, and a title in numbers', [shown.to1, await box('to1')], ['2026-02-28', '2026-02-28']);
  t.check('a box for the year', [shown.from2, await box('from2')], ['2022-01-10', '01/10/2022']);
  t.check('a title to click, opened by its icon, kept with "OK"', [shown.from3, await box('from3')], ['2018-08-01', 'August 1, 2018']);
  t.check('years only', [shown.passed, await box('passed')], ['2022-01-01', '2022']);
  t.check('a calendar without the day leaves the box empty, and says so', [shown.to2, await box('to2'), report.results.filter(r => /calendar doesn't offer/.test(r.note)).length], [undefined, '', 1]);
  t.check('a box that only shows a date stays as it is', [await box('ref'), row('Application date').status], ['24/12/2026', undefined]);
  t.check('nothing was sent, no calendar left open', [isSent, await page.locator('.drop').count()], [false, 0]);

  const again = await t.autofill(page);
  const after = await state(page);
  t.check('a second press opens only the calendar that didn\'t work', [after.shown, Object.keys(after.opened).filter(id => after.opened[id] > 1), rowsWith(again, 'failed').length], [shown, ['to2'], rowsWith(report, 'failed').length]);
  await page.close();
};
