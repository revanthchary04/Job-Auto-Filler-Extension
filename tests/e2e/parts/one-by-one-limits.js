/** Forms that take one entry at a time, when something is in the way: no more room, an answer you must give, entries that are there already */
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
const titles = (entries) => entries.map(entry => entry.title || entry.degree);
const saysOf = (report, type) => report.results.filter(r => r.fieldType === type).map(r => `${r.value}: ${r.note}`);
const notesOf = (report, type) => report.results.filter(r => r.fieldType === type).map(r => r.note).filter(Boolean);

module.exports = async (t) => {
  t.serve(FORM, fs.readFileSync(path.join(__dirname, '..', 'one-by-one.html'), 'utf8'));
  await t.useProfile(SAVED);
  const fill = async (query) => {
    const page = await t.open(query, `${FORM}?${query}`, '#send');
    const report = await t.autofill(page);
    return { page, report, now: await state(page) };
  };

  const [full, strict, kept, open] = await Promise.all([
    fill('kind=blocks&max=2'), fill('kind=form&strict=1&skills=add'),
    fill(`kind=form&kept=${encodeURIComponent(JSON.stringify([
      { title: 'SWE Intern', company: 'Acme Pvt Ltd', from: '2024-01', to: '2024-06' }, { title: 'Software Engineer', company: 'Numpy Labs', from: '2024-07', to: '' }]))}`),
    fill('kind=form&open=1')
  ]);

  t.section('No room for more');
  t.check('the latest two jobs are in, every school too', [titles(full.now.work), titles(full.now.education)], [['Software Engineer', 'Software Intern'], ['MCA', 'BCA']]);
  t.check('and you hear which one is not', saysOf(full.report, 'workList'), ['Sales Associate, Bharat Retail: The form takes no more entries here']);

  t.section('An answer only you have');
  t.check('the job stays open for you, nothing is lost', [titles(strict.now.work), strict.now.open, await strict.page.locator('.editor [data-name="company"]').inputValue()], [[], 1, 'Numpy Labs']);
  t.check('with what the form wants', notesOf(strict.report, 'workList').filter(note => /Reason for leaving/.test(note)).length, 1);
  t.check('schools and skills go on', [titles(strict.now.education), strict.now.skills], [['MCA', 'BCA'], SAVED.skills]);
  await strict.page.fill('#why', 'Notice period served');
  await strict.page.click('.editor button:last-of-type');
  await strict.page.waitForSelector('#work .tile');
  const rest = await t.autofill(strict.page);
  t.check('once it is saved, the next press goes on with the others', [titles((await state(strict.page)).work), notesOf(rest, 'workList').some(note => /Already in the list/.test(note))], [['Software Engineer'], true]);

  t.section('Entries that are there already');
  t.check('only the missing job is added', titles(kept.now.work), ['SWE Intern', 'Software Engineer', 'Sales Associate']);
  t.check('and you hear about the one in other words', notesOf(kept.report, 'workList').filter(note => /SWE Intern/.test(note)).length, 1);

  t.section('A form you opened');
  t.check('is completed and kept, then the others follow', [titles(open.now.work), open.now.open, open.now.presses.work], [['Software Engineer', 'Software Intern', 'Sales Associate'], 0, 2]);
  t.check('nothing was sent, nothing failed', [full, strict, kept, open].map(({ now, report }) => [now.isSent, rowsWith(report, 'failed')]), Array(4).fill([false, []]));
};
