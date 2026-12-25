/** Zoho Recruit: names that aren't tied to their boxes, drawn lists, schools and jobs one block at a time */
'use strict';

const fs = require('fs');
const path = require('path');
const { PROFILE, state, rowsWith } = require('../harness');

const FORM = 'https://acme.zohorecruit.in/jobs/Careers/1/Quality-Analyst';
const SAVED = {
  ...PROFILE,
  personal: {
    ...PROFILE.personal, prefix: 'Ms', phone: '+91 98765 43210', phoneCountryCode: '+91',
    address: '12 MG Road', address2: 'Flat 4', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India'
  },
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Test Engineer', location: '', isCurrent: true, startDate: '2024-07', endDate: '', bullets: ['Tests the billing service'] },
    { company: 'Acme Analytics', jobTitle: 'Trainee', location: '', isCurrent: false, startDate: '2024-01', endDate: '2024-06', bullets: [] }
  ],
  education: [
    { institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '08/2022', endYear: '05/2024' },
    { institution: 'Sri Chaitanya Degree College', degree: 'BCA', fieldOfStudy: 'Computer Applications', startYear: '06/2019', endYear: '04/2022' }
  ],
  skills: ['Python', 'SQL', 'CSS', 'Playwright']
};
const inOrder = (entry) => Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== false).sort(([a], [b]) => a.localeCompare(b)));

module.exports = async (t) => {
  t.section('A form with its names to the left');
  t.serve(FORM, fs.readFileSync(path.join(__dirname, '..', 'zoho-form.html'), 'utf8'));
  await t.useProfile(SAVED);
  const page = await t.open('zoho', FORM, '[aria-label="Attachment Information"]');
  const report = await t.autofill(page);
  const first = await state(page);
  const { values: v } = first;
  t.check('title and first name under one name', [v.title, v.first, v.last], ['Ms.', 'Ada', 'Lovelace']);
  t.check('the dial code in its list, the number beside it', [v.code, v.mobile], ['India (+91)', '9876543210']);
  t.check('address', [v.street, v.zip, v.city, v.region, v.country], ['12 MG Road, Flat 4', '500001', 'Hyderabad', 'Telangana', 'India']);
  t.check('both schools', first.education.map(inOrder), [
    { degree: 'MCA', fromMonth: 'Aug', fromYear: '2022', major: 'Computer Applications', school: 'Osmania University', toMonth: 'May', toYear: '2024' },
    { degree: 'BCA', fromMonth: 'Jun', fromYear: '2019', major: 'Computer Applications', school: 'Sri Chaitanya Degree College', toMonth: 'Apr', toYear: '2022' }]);
  t.check('both jobs; the one you still have without an end', first.experience.map(inOrder), [
    { company: 'Numpy Labs', current: true, fromMonth: 'Jul', fromYear: '2024', summary: 'Tests the billing service', title: 'Test Engineer' },
    { company: 'Acme Analytics', fromMonth: 'Jan', fromYear: '2024', title: 'Trainee', toMonth: 'Jun', toYear: '2024' }]);
  t.check('skills by their exact name, also one it doesn\'t know', first.skills.map(name => name.toLowerCase()), ['python', 'sql', 'css', 'playwright']);
  t.check('the résumé goes in its own box', first.files, { resume: 'Ada_Lovelace_Resume.pdf' });
  t.check('a referee\'s number and the picture\'s letters are yours to enter', [v.reference, v.captcha], [undefined, undefined]);
  t.check('and you hear about the letters', report.results.filter(r => /what the picture shows/.test(r.note)).length, 1);
  t.check('nothing failed, nothing sent', [rowsWith(report, 'failed'), first.isSent], [[], false]);

  const again = await t.autofill(page);
  const second = await state(page);
  t.check('a second press changes nothing', [second, rowsWith(again, 'failed')], [first, []]);
  await page.close();
};
