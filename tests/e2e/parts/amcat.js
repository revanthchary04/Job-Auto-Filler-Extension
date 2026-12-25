/** Registration on AMCAT: several boxes under one question, and the next job behind "Add experience: Yes" */
'use strict';

const fs = require('fs');
const path = require('path');
const { PROFILE, state, rowsWith } = require('../harness');

const FORM = 'https://acme.myamcat.com/register/personal-information';
const SAVED = {
  ...PROFILE,
  personal: { ...PROFILE.personal, firstName: 'Asha', middleName: '', lastName: 'Verma', phone: '+91 98765 43210', phoneCountryCode: '+91', address: '12 MG Road', address2: 'Flat 4', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India' },
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Test Engineer', location: '', isCurrent: true, startDate: '2024-07', endDate: '', bullets: [] },
    { company: 'Bharat Retail', jobTitle: 'Sales Associate', location: '', isCurrent: false, startDate: '2023-02', endDate: '2024-05', bullets: [] },
    { company: 'Acme Analytics', jobTitle: 'Trainee', location: '', isCurrent: false, startDate: '2022-06-15', endDate: '2022-12-30', bullets: [] }
  ],
  education: [
    { institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '08/2020', endYear: '05/2022' },
    { institution: 'Sri Chaitanya Degree College', degree: 'BCA', fieldOfStudy: 'Computer Applications', startYear: '06/2017', endYear: '04/2020' }
  ],
  faq: { ...PROFILE.faq, parentName: 'Ravi Kumar Verma', currentSalary: '4.2 LPA', languages: 'English, Hindi, Telugu' }
};
const today = () => { const now = new Date(); return [now.getMonth() + 1, now.getDate(), now.getFullYear()].map(n => String(n).padStart(2, '0')).join('/'); };

module.exports = async (t) => {
  t.section('A registration that opens the next job with "Yes"');
  t.serve(FORM, fs.readFileSync(path.join(__dirname, '..', 'amcat-form.html'), 'utf8'));
  await t.useProfile(SAVED);
  const page = await t.open('amcat', FORM, '#txtLetters');
  const report = await t.autofill(page);
  const first = await state(page);
  const { values: v, jobs } = first;
  const noteOf = (label) => (report.results.find(r => r.field.startsWith(label)) || {}).note || '';
  t.check('your name and number', [v.first, v.middle, v.last, v.mobile], ['Asha', undefined, 'Verma', '9876543210']);
  t.check('your father\'s, in boxes with the same names', [v.fatherFirst, v.fatherMiddle, v.fatherLast], ['Ravi', 'Kumar', 'Verma']);
  t.check('the whole address in the only box for it', v.address, '12 MG Road, Flat 4, Hyderabad, Telangana 500001, India');
  t.check('the highest degree, with the years it began and ended', [v.level, v.degree, v.institute, v.joined, v.passed, v.result], ['Post Graduate', 'MCA', 'Osmania University', '2020', '2022', 'Pass']);
  t.check('only the Indian ones of your languages', v.languages, ['Hindi', 'Telugu']);
  t.check('every job, one after another, then "No"', jobs.map(job => [job.company, job.title, job.more]), [['Numpy Labs', 'Test Engineer', 'Yes'], ['Bharat Retail', 'Sales Associate', 'Yes'], ['Acme Analytics', 'Trainee', 'No']]);
  t.check('their dates; today for the job you still have, as the form asks', jobs.map(job => [job.from, job.to]), [['07/01/2024', today()], ['02/01/2023', '05/31/2024'], ['06/15/2022', '12/30/2022']]);
  t.check('pay as a plain number, only for the job you have', jobs.map(job => job.ctc), ['420000', undefined, undefined]);
  t.check('worked for this company before: no', v.workedHere, 'No');
  t.check('ID numbers and the picture\'s letters are yours to enter', [v.aadhaar, v.employee, v.letters, /shows yourself/.test(noteOf('Please enter the text'))], [undefined, undefined, undefined, true]);
  t.check('nothing failed, nothing sent', [rowsWith(report, 'failed'), first.isSent], [[], false]);

  const again = await t.autofill(page);
  t.check('a second press changes nothing', [await state(page), rowsWith(again, 'failed')], [first, []]);
  await page.close();
};
