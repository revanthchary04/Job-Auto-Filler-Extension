/**
 * An awkward form: documents to upload that aren't résumés, other people's phone numbers, dates
 * and amounts in fixed formats, hidden boxes that catch robots, buttons that submit
 */
'use strict';

const { HOSTS, PROFILE, rowsWith } = require('../harness');

const ASHA = {
  ...PROFILE,
  personal: {
    firstName: 'Asha', middleName: '', lastName: 'Verma', fullName: '', email: 'asha@example.com', phone: '+91 98765 43210', phoneType: 'Mobile', phoneCountryCode: '+91',
    address: '12 MG Road', address2: '', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India', linkedIn: '', github: '', portfolio: '', websites: ['https://asha.dev']
  },
  answers: [],
  faq: {
    dateOfBirth: '05/08/2000', noticePeriod: '30 days', currentSalary: '12.5 LPA', expectedSalary: '18 LPA', shifts: 'Yes', willingToRelocate: 'Yes', passport: 'No', gender: 'Female',
    disability: 'No', languages: 'English, Hindi', consent: 'Yes'
  },
  workExperience: [{ company: 'Infotech', jobTitle: 'Engineer', location: 'Hyderabad', isCurrent: true, startDate: '03/2022', endDate: '', bullets: [] }],
  education: [
    { institution: 'IIT Bombay', degree: 'M.Tech', fieldOfStudy: 'Computer Science', startYear: '07/2020', endYear: '05/2022', gpa: '8.6/10', location: '' },
    { institution: 'JNTU Hyderabad', degree: 'B.Tech', fieldOfStudy: 'Computer Science', startYear: '2016', endYear: '2020', gpa: '7.9', location: '' }
  ],
  skills: ['Python', 'SQL'],
  certifications: ['AWS Solutions Architect', 'PMP']
};

module.exports = async (t) => {
  t.section('An awkward form (bharat.zohorecruit.in)');
  await t.useProfile(ASHA);
  const page = await t.open('tricky', `https://${HOSTS.tricky}/jobs/Careers/1/apply`, '#application');
  const report = await t.autofill(page);
  const v = await page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('input, select')).filter(el => el.id).map(el => [el.id,
    el.type === 'file' ? el.files.length : el.type === 'checkbox' || el.type === 'radio' ? el.checked
      : el.multiple ? Array.from(el.selectedOptions).map(o => o.textContent) : el.tagName === 'SELECT' ? (el.value === '' ? '' : el.selectedOptions[0].textContent) : el.value])));
  const extra = await page.evaluate(() => ({
    picked: window.__picked, submits: window.__submits,
    relocate: document.querySelector('[name=relocate]:checked')?.value, passport: document.querySelector('[name=passport]:checked')?.value,
    skills: Array.from(document.querySelectorAll('[name=skill]:checked')).map(b => b.value)
  }));
  const row = (label) => (report.results || []).find(r => r.field === label) || {};

  t.check('the résumé goes only in the CV box', [v.marks10, v.cvFile, v.pan, v.cover], [0, 1, 0, 0]);
  t.check('a required document is left to you, and says so', row('PAN card copy').note, 'Upload this one yourself');
  t.check('names "as on passport" / "as per Aadhaar"', [v.fname, v.fullName], ['Asha', 'Asha Verma']);
  t.check('10-digit mobile box', v.mobile, '9876543210');
  t.check('other people\'s and other numbers stay empty', [v.aadhaar, v.fatherMobile, v.refMail, v.emergency, v.companySite], ['', '', '', '', '']);
  t.check('address suggestion in the right city', v.place, '12 MG Road, Hyderabad, Telangana, India');
  t.check('e-mail and pincode', [v.mail, v.pin], ['asha@example.com', '500001']);

  t.check('date of birth, day first (5 August)', [v.dob, v.dobText], ['2000-08-05', '05-08-2000']);
  t.check('date of birth in three lists', [v.dobDay, v.dobMonth, v.dobYear], ['5', 'August', '2000']);
  const days = Math.round((Date.parse(v.joining) - Date.now()) / 864e5);
  t.check('"30 days" in a joining-date box is a date, to be checked', [days >= 29 && days <= 31, row('Earliest joining date').status], [true, 'attention']);

  t.check('pay in the box\'s unit', [v.ctc, v.ectc, v.ectcText], ['12.5', '1800000', '18 LPA']);
  t.check('notice in days, CGPA without "/10"', [v.notice, v.cgpa], ['30', '8.6']);
  t.check('notice in months, in a text box', v.noticeText, '1');
  t.check('graduation month and year from one list', v.graduated, 'May 2022');
  t.check('a question for people in another country stays open', v.abroad, '');
  t.check('"UG college" is the bachelor\'s one, not the latest', v.ugCollege, 'JNTU Hyderabad');
  t.check('a CGPA is no percentage: left to you, and says why', [v.ugMarks, row('UG percentage').note], ['', 'This asks for a percentage; your profile has "7.9"']);
  t.check('no previous employer in a first job', v.previousJob, '');
  t.check('a question that only mentions your role stays open', v.tools, '');
  t.check('where you saw the job, not your own website', v.foundOn, 'LinkedIn');
  t.check('certifications from Settings', v.certs, 'AWS Solutions Architect, PMP');
  t.check('"digits only" gets the whole amount, to be checked', [v.digitsOnly, row('Expected salary (digits only)').status], ['1800000', 'attention']);
  t.check('a box that drops letters: not passed off as fine', [v.lettersDropped, row('Desired pay').status], ['18', 'attention']);

  t.check('first school', [v.s1, v.d1, v.s1fm, v.s1fy, v.s1tm, v.s1ty], ['IIT Bombay', 'M.Tech', 'July', '2020', 'May', '2022']);
  t.check('second school keeps its own years; unknown months stay empty', [v.s2, v.d2, v.s2fm, v.s2fy, v.s2tm, v.s2ty], ['JNTU Hyderabad', 'B.Tech', '', '2016', '', '2020']);
  t.check('"Other qualifications" is not the college', v.otherQual, '');
  t.check('job start as MM/YYYY and MM', [v.jobFrom, v.jobMonth], ['03/2022', '03']);

  t.check('Yes / No buttons that would submit the form', [extra.picked.shift, extra.submits], ['Yes', 0]);
  t.check('several questions in one frame', [extra.relocate, extra.passport], ['y', 'n']);
  t.check('radio buttons drawn as labels', [v.gm, v.gf], [false, true]);
  t.check('one of three separate disability boxes', [v.dy, v.dn, v.dx], [false, true, false]);
  t.check('skills as tick boxes and as a multi-select', [extra.skills, v.skillList], [['python', 'sql'], ['Python', 'SQL']]);
  t.check('languages in a multi-select', v.langs, ['English', 'Hindi']);
  t.check('pre-ticked boxes stay ticked', [v.sameAddress, v.byMail], [true, true]);
  t.check('ticks every declaration, not the marketing one', [v.true1, v.true2, v.sms], [true, true, false]);

  t.check('hidden boxes for robots stay empty', [v.t1, v.t2, v.t3, v.t4, v.t5, v.t6], ['', '', '', '', '', '']);
  t.check('the site\'s own controls are left alone', [v.siteCountry, v.alerts, v.where, v.filterCity, v.news, extra.picked.reloaded], ['United States', '', '', '', '', undefined]);
  t.check('no failed fields', rowsWith(report, 'failed'), []);
};
