/** Greenhouse: drop-downs made with the real react-select */
'use strict';

const { HOSTS, PROFILE, rowsWith } = require('../harness');

module.exports = async (t) => {
  t.section('Greenhouse form with react-select (job-boards.greenhouse.io)');
  await t.useProfile({
    ...PROFILE,
    personal: { ...PROFILE.personal, state: 'TX' },
    faq: { ...PROFILE.faq, gender: 'Female', hispanic: 'No', ethnicity: 'Asian', veteran: 'I am not a veteran' }
  });
  const page = await t.open('greenhouse', `https://${HOSTS.greenhouse}/acme/jobs/123`, '#disability_status');
  const report = await t.autofill(page);
  const picked = await page.evaluate(() => window.__picked);

  t.check('text fields', [picked.first_name, picked.last_name, picked.email], ['Ada', 'Lovelace', 'ada@example.com']);
  t.check('phone: the code in its list, the rest of the number in the box', [picked.phone_country, picked.phone], ['United States +1', '(555) 123-4567']);
  t.check('country ("USA" → "United States", not the islands)', picked.country, 'United States');
  t.check('city searched on the server, the one in the right state', picked['candidate-location'], 'Austin, Texas, United States');
  t.check('school searched on the server', picked['school--0'], 'Stanford University');
  t.check('degree ("Master\'s" → "Master\'s Degree")', picked['degree--0'], "Master's Degree");
  t.check('list drawn elsewhere in the page', picked['discipline--0'], 'Computer Science');
  const job = (n) => ['company-name', 'title', 'start-date-month', 'start-date-year', 'end-date-month', 'end-date-year', 'current-role'].map(part => picked[`${part}-${n}`] || null);
  t.check('current job in a block without a heading', job(0), ['Analytical Engines', 'Staff Engineer', 'March', '2021', null, null, true]);
  t.check('and the one before it', job(1), ['Difference Labs', 'Software Engineer', 'June', '2018', 'February', '2021', null]);
  t.check('Yes / No lists', [picked.question_1, picked.question_2], ['Yes', 'No']);
  t.check('notice period worded differently ("30 days" → "1 month")', picked.question_3, '1 month');
  t.check('several skills in one list, only the exact ones', picked.question_4, ['Python', 'JavaScript', 'SQL']);
  t.check('source ("LinkedIn" → "LinkedIn Jobs")', picked.question_5, 'LinkedIn Jobs');
  t.check('a question it can\'t answer stays empty and is listed', [picked.question_6 || null, rowsWith(report, 'skipped').includes('What is your favourite animal?')], [null, true]);
  t.check('gender', picked.gender, 'Female');
  t.check('a list you can\'t type in (Pinpoint)', picked.pronouns, 'She/her');
  t.check('and one it can\'t answer is listed', [picked.age || null, rowsWith(report, 'skipped').includes('Age bracket')], [null, true]);
  t.check('Hispanic/Latino and the race question it reveals', [picked.hispanic_ethnicity, picked.race], ['No', 'Asian']);
  t.check('veteran status worded differently', picked.veteran_status, 'I am not a protected veteran');
  t.check('disability "No" in the form\'s own words', picked.disability_status, 'No, I do not have a disability and have not had one in the past');
  t.check('no failed fields', rowsWith(report, 'failed'), []);
  t.check('nothing is reported as filled that isn\'t', (report.results || [])
    .filter(r => ['success', 'attention'].includes(r.status) && /no suggestions/i.test(r.note || '')).map(r => r.field), []);

  const lists = await page.evaluate(() => document.querySelectorAll('[role="listbox"]').length);
  t.check('no list left open', lists, 0);

  // Again: everything is there already, nothing changes
  const before = JSON.stringify(picked);
  const again = await t.autofill(page);
  t.check('a second run changes nothing', JSON.stringify(await page.evaluate(() => window.__picked)), before);
  t.check('and says so', rowsWith(again, 'failed'), []);
  await page.close();
};
