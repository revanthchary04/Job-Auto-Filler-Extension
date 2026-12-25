/** Oracle Recruiting: who you are, and the questions at the end */
'use strict';

const { HOSTS, PROFILE, state, rowsWith, waitForPanel, until } = require('../harness');

const step = (n, query = '', job = 1234) => `https://${HOSTS.oracle}/en/sites/jobsearch/job/${job}/apply/section/${n}${query}`;
const INDIAN = {
  ...PROFILE,
  personal: {
    ...PROFILE.personal, prefix: 'Ms', phone: '+91 98765 43210', phoneCountryCode: '+91',
    address: '12 MG Road', address2: 'Flat 4', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India'
  }
};
const whoIs = ({ values: v }) => [v.last, v.first, v.title, v.code, v.phone];
const where = ({ values: v }) => [v.country, v.line1, v.line2, v.city, v.region, v.zip];

module.exports = async (t) => {
  t.section('Contact information and address');
  await t.useProfile(INDIAN);
  const page = await t.open('oracle', step(1), '[name="lastName"]');
  const report = await t.autofill(page);
  const filled = await state(page);
  t.check('name, title and phone, with its code in a list of the same name', whoIs(filled), ['Lovelace', 'Ada', 'Ms.', '+91', '9876543210']);
  t.check('address', where(filled), ['India', '12 MG Road', 'Flat 4', 'HYDERABAD', 'Telangana', '500001']);
  t.check('the locked e-mail, the text message box and the import box are left alone', [filled.values.email, filled.values.sms, filled.files.import], [undefined, undefined, undefined]);
  t.check('nothing failed or needs a look', [rowsWith(report, 'failed'), rowsWith(report, 'attention')], [[], []]);
  await page.close();

  t.section('Another country\'s form');
  await t.useProfile({ ...PROFILE, personal: { ...PROFILE.personal, state: 'TX' } });
  const american = await t.open('oracle us', step(1, '?country=United%20States'), '[name="lastName"]');
  await t.autofill(american);
  t.check('lists whose label names no box', where(await state(american)), ['United States', '12 Analytical Way', undefined, 'Austin', 'TX', '78701']);
  await american.click('[id^="oj-combobox"][id$="input"] >> nth=1');
  await american.keyboard.press('Tab');
  t.check('filled again, they stay', where(await t.autofill(american).then(() => state(american))), ['United States', '12 Analytical Way', undefined, 'Austin', 'TX', '78701']);
  await american.close();

  t.section('With "Replace values already in the form" off');
  await t.useProfile(INDIAN);
  await t.useSettings({ overwriteExisting: false });
  const preset = await t.open('oracle keep', step(1, '?country=United%20States', 4321), '[name="lastName"]');
  await preset.click('[name="country"]');
  await preset.click('[role="option"] >> text="Canada"');
  await preset.waitForTimeout(300);
  await t.autofill(preset);
  const kept = await state(preset);
  t.check('a country you picked stays; the code the site starts with doesn\'t', [kept.values.country, kept.values.code, kept.values.phone], ['Canada', '+91', '9876543210']);
  await t.useSettings({ overwriteExisting: true });
  await preset.close();

  t.section('Questions');
  await t.useProfile({ ...INDIAN, faq: { ...PROFILE.faq, gender: 'Female' } });
  const last = await t.open('oracle questions', step(1), '[name="lastName"]');
  await last.click('#next');
  await last.click('#next');
  await last.waitForSelector('[name="fullName"]');
  const answers = await t.autofill(last);
  const { values, submitted } = await state(last);
  const day = new Date();
  day.setDate(day.getDate() + 30);
  t.check('a notice period as a date in three lists', values.available, { Day: String(day.getDate()), Month: day.toLocaleString('en', { month: 'long' }), Year: String(day.getFullYear()) });
  t.check('and as itself', [values.notice, values.gender], ['30 days', 'Female']);
  t.check('the date is for you to check', rowsWith(answers, 'attention'), ['Day', 'Month', 'Year'].map(part => `Earliest available start date ${part}`));
  t.check('your signature is yours', [values.signature, rowsWith(answers, 'skipped')], [undefined, ['Full Name']]);
  t.check('nothing is sent', submitted, false);
  await last.close();

  t.section('Auto-fill each new page');
  await t.useProfile(INDIAN);
  await t.useSettings({ autoFillOnDetect: true });
  const automatic = await t.open('oracle automatic', step(1, '?country=United%20States', 5678), '[name="lastName"]');
  await waitForPanel(automatic, '#pillText', /^Autofill again$/, 20000);
  const alone = await state(automatic);
  t.check('a code and a country the site starts with aren\'t answers', [...whoIs(alone), ...where(alone)],
    ['Lovelace', 'Ada', 'Ms.', '+91', '9876543210', 'India', '12 MG Road', 'Flat 4', 'HYDERABAD', 'Telangana', '500001']);
  await automatic.click('#next');
  await until(async () => (await state(automatic)).skills.length === INDIAN.skills.length, { timeout: 30000 });
  await waitForPanel(automatic, '#pillText', /^Autofill again$/, 5000);
  const counts = ({ education, experience, skills }) => [education.length, experience.length, skills.length];
  const added = counts(await state(automatic));
  await automatic.waitForTimeout(2000);
  t.check('the next step\'s lists are filled, once', [added, counts(await state(automatic))], [[1, 2, 5], [1, 2, 5]]);
  await t.useSettings({ autoFillOnDetect: false });
};
