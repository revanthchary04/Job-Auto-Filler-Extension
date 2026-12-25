/** Forms with room for one school or job that only the person can save: the next one goes in after each save */
'use strict';

const fs = require('fs');
const path = require('path');
const { PROFILE, state, until, inPanel, clickPanel } = require('../harness');

const SITE = 'https://jobs.lever.co/acme/room-for-one';
const SAVED = {
  ...PROFILE,
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', location: 'Hyderabad, India', isCurrent: true, startDate: '2024-07', endDate: '', bullets: [] },
    { company: 'Acme Analytics', jobTitle: 'Software Intern', location: 'Pune, India', isCurrent: false, startDate: '2024-01', endDate: '2024-06', bullets: [] },
    { company: 'Bharat Retail', jobTitle: 'Sales Associate', location: 'Pune, India', isCurrent: false, startDate: '2021-05', endDate: '2022-03', bullets: [] }
  ],
  education: [
    { institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '08/2022', endYear: '05/2024', gpa: '8.4' },
    { institution: 'Sri Chaitanya Degree College', degree: 'BCA', fieldOfStudy: 'Computer Applications', startYear: '06/2019', endYear: '04/2022' }
  ]
};
const [MCA, BCA] = [
  { school: 'Osmania University', degree: 'MCA', subject: 'Computer Applications', from: '2022-08', to: '2024-05', grade: '8.4' },
  { school: 'Sri Chaitanya Degree College', degree: 'BCA', subject: 'Computer Applications', from: '2019-06', to: '2022-04', grade: '' }
];
const EMPTY = { school: '', degree: '', subject: '', from: '', to: '', grade: '' };
const JOBS = [
  { company: 'Numpy Labs', title: 'Software Engineer', start: '2024-07', present: true, end: '' },
  { company: 'Acme Analytics', title: 'Software Intern', start: '2024-01', present: false, end: '2024-06' },
  { company: 'Bharat Retail', title: 'Sales Associate', start: '2021-05', present: false, end: '2022-03' }
];
const partOf = (now, like) => Object.fromEntries(Object.keys(like).map(key => [key, now[key]]));
/** What the report offers for a form with room for one: [name of each, pressed], or null */
const offered = (page, section) => inPanel(page, ($, part) => {
  const box = $(`.turn[data-section="${part}"]`);
  return box && Array.from(box.querySelectorAll('.entry')).map(chip => [chip.textContent, chip.getAttribute('aria-pressed') === 'true']);
}, section);

module.exports = async (t) => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'room-for-one.html'), 'utf8');
  ['apply', 'school', 'experience'].forEach(step => t.serve(`${SITE}/${step}`, html));
  await t.useProfile(SAVED);

  t.section('The form stays, and saving empties it');
  const here = await t.open('here', `${SITE}/apply?at=here`, '#school');
  const saveAll = async () => { for (const button of await here.$$('form button')) await button.click(); };
  await t.autofill(here);
  const first = await state(here);
  t.check('the first school and job go in', [partOf(first.now, MCA), partOf(first.now, JOBS[0])], [MCA, JOBS[0]]);
  await t.autofill(here);
  const again = await state(here);
  t.check('pressed again before saving, nothing changes', again.now, first.now);
  await saveAll();
  await t.autofill(here);
  const second = await state(here);
  t.check('after saving, the next ones', [partOf(second.now, BCA), partOf(second.now, JOBS[1])], [BCA, JOBS[1]]);
  await saveAll();
  await t.autofill(here);
  const third = await state(here);
  t.check('then the third job, and nothing for the schools: both are in', [partOf(third.now, EMPTY), partOf(third.now, JOBS[2])], [EMPTY, JOBS[2]]);
  t.check('the report says which went in', [await offered(here, 'education'), await offered(here, 'work')], [
    [['✓ MCA, Computer Applications, Osmania University', false], ['✓ BCA, Computer Applications, Sri Chaitanya Degree College', false]],
    [['✓ Software Engineer, Numpy Labs', false], ['✓ Software Intern, Acme Analytics', false], ['Sales Associate, Bharat Retail', true]]
  ]);
  t.check('only the person saved', third.schools.length + third.jobs.length, 4);

  t.section('Picked by hand');
  const pick = async (section, nth, isThere) => {
    await clickPanel(here, `.turn[data-section="${section}"] .entry:nth-child(${nth})`);
    await until(async () => isThere((await state(here)).now) && (await offered(here, section))[nth - 1][1]);
    return (await state(here)).now;
  };
  t.check('a job that is still going on: ticked, without an end date', partOf(await pick('work', 1, now => now.company === JOBS[0].company), JOBS[0]), JOBS[0]);
  t.check('one that ended: not ticked, with its end date', partOf(await pick('work', 2, now => now.company === JOBS[1].company), JOBS[1]), JOBS[1]);
  t.check('a school that went in before', partOf(await pick('education', 1, now => now.school === MCA.school), MCA), MCA);
  t.check('one without a grade leaves none of the other\'s', partOf(await pick('education', 2, now => now.school === BCA.school), BCA), BCA);
  await t.autofill(here);
  const kept = (await state(here)).now;
  t.check('and the next fill keeps what was picked', [partOf(kept, BCA), partOf(kept, JOBS[1])], [BCA, JOBS[1]]);

  t.section('Each form is a page of its own');
  const pages = await t.open('pages', `${SITE}/apply?at=page`, '#toSchools');
  await t.autofill(pages);
  const visit = async (kind, box) => {
    await pages.click(kind);
    await pages.waitForSelector(box);
    await t.autofill(pages);
    return (await state(pages)).now;
  };
  const save = async () => { await pages.click('form button'); await pages.waitForSelector('#toSchools'); };
  const schools = [await visit('#toSchools', '#school')];
  await pages.reload();
  await pages.waitForSelector('#school');
  await t.autofill(pages);
  t.check('reloaded without saving: the same one again', (await state(pages)).now, schools[0]);
  await save();
  schools.push(await visit('#toSchools', '#school'));
  await save();
  const jobs = [];
  for (let i = 0; i < 3; i++) {
    jobs.push(await visit('#toJobs', '#company'));
    await save();
  }
  t.check('one school after the other', schools, [MCA, BCA]);
  t.check('one job after the other', jobs, JOBS);
  t.check('nothing is left for a page opened once more', await visit('#toSchools', '#school'), EMPTY);
  t.check('and the report offers them again', (await offered(pages, 'education')).length, 2);

  t.section('Another application at the same address');
  const other = await t.open('other', `${SITE}/apply?at=here`, '#school');
  await t.autofill(other);
  for (const button of await other.$$('form button')) await button.click();
  await other.evaluate(() => document.querySelectorAll('#first, #last, #mail, #phone').forEach(box => { box.value = ''; }));
  await t.autofill(other);
  const anew = (await state(other)).now;
  t.check('starts with the first school and job again', [partOf(anew, MCA), partOf(anew, JOBS[0])], [MCA, JOBS[0]]);

  t.section('Questions about one of them');
  const once = await t.open('once', `${SITE}/apply?once=1`, '#school');
  await t.autofill(once);
  const answers = (await state(once)).now;
  t.check('get the highest degree and the current job', [answers.school, answers.degree, answers.company, answers.title], ['Osmania University', 'MCA', 'Numpy Labs', 'Software Engineer']);
  t.check('and no choice of others', [await offered(once, 'education'), await offered(once, 'work')], [null, null]);
};
