/** Settings: unsaved edits, answers and personal info */
'use strict';

const openSettings = require('../settings-page');
const { until } = require('../harness');

module.exports = async (t) => {
  const { S, stored, go, visible, toast, unsaved, onPage } = await openSettings(t);

  t.section('Finding the way');
  await go('personal');
  t.check('the address follows the section', new URL(S.url()).hash, '#personal');
  await go('work');
  await S.goBack();
  t.check('and Back goes to the one before', await visible(), ['personal']);
  await S.evaluate(() => { location.hash = 'nothing-here'; });
  await until(async () => (await visible())[0] === 'profiles');
  t.check('an unknown address shows Profiles', await visible(), ['profiles']);

  t.section('Edits that aren\'t saved');
  await go('personal');
  await S.fill('#personalCity', 'Seattle');
  t.check('are marked', [await unsaved(), await S.textContent('#personalSaveStatus')], [['personal'], 'Unsaved changes']);
  await t.sw.evaluate(() => openSettings('answers'));
  await until(async () => (await visible())[0] === 'answers');
  t.check('"Open Settings" goes to the section in the tab that\'s open', [await visible(), t.context.pages().filter(p => p.url().includes('settings.html')).length], [['answers'], 1]);
  t.check('and keeps them', await S.inputValue('#personalCity'), 'Seattle');

  await onPage('gender', 'Female');
  await S.waitForSelector('[data-faq-id="gender"] input[value="Female"]:checked', { timeout: 5000, state: 'attached' }).catch(() => {});
  t.check('an answer given on a job page shows up', await S.isChecked('[data-faq-id="gender"] input[value="Female"]'), true);
  t.check('next to the edit elsewhere', await S.inputValue('#personalCity'), 'Seattle');

  const prompted = new Promise(resolve => S.once('dialog', async d => { await d.dismiss(); resolve(d.type()); }));
  await S.close({ runBeforeUnload: true });
  t.check('closing the tab asks first', await Promise.race([prompted, S.waitForTimeout(3000).catch(() => 'closed')]), 'beforeunload');
  await go('personal');
  await S.click('#savePersonalBtn');
  await toast('Personal info saved');
  t.check('saving takes the mark away', [await unsaved(), await S.textContent('#personalSaveStatus')], [[], '']);
  t.check('and stores them', (await stored()).personal.city, 'Seattle');

  t.section('Application answers');
  await go('answers');
  await S.fill('[data-faq-id="noticePeriod"]', '60 days');
  await onPage('authorizedToWorkGB', 'No');   // While there are edits here
  await onPage('drugTest', 'Yes');
  await S.waitForTimeout(300);
  t.check('typing isn\'t interrupted', await S.inputValue('[data-faq-id="noticePeriod"]'), '60 days');
  await S.click('#saveAnswersBtn');
  await toast('Answers saved');
  const { faq } = await stored();
  t.check('saving keeps what was answered on a page meanwhile', [faq.noticePeriod, faq.authorizedToWorkGB, faq.drugTest, faq.gender, faq.disability], ['60 days', 'No', 'Yes', 'Female', 'No']);
  t.check('other countries\' answers are shown', await S.textContent('#faq-authorizedToWorkGB-label'), 'Are you legally authorized to work in the United Kingdom?');
  t.check('and the own country is named', await S.textContent('#faq-authorizedToWork-label'), 'Are you legally authorized to work in the United States?');

  await S.selectOption('#addCountry', 'DE');
  await S.click('[data-faq-id="requireSponsorshipDE"] label:has(input[value="Yes"])');
  await S.click('[data-faq-id="authorizedToWork"] label:has(input[value="Yes"])');
  await S.click('[data-faq-id="disability"] label:has(input[value=""])');
  await S.click('#saveAnswersBtn');
  await toast('Answers saved');
  const after = (await stored()).faq;
  t.check('a country can be added, an answer taken back', [after.requireSponsorshipDE, after.authorizedToWork, after.disability], ['Yes', 'Yes', undefined]);

  await S.click('#addAnswerBtn');
  await S.locator('.answer-question').last().fill('reason for leaving');
  await S.click('#saveAnswersBtn');
  t.check('half a saved answer isn\'t dropped silently', [await toast('needs both'), await S.locator('.answer-question').last().inputValue()], ['This saved answer needs both a question and an answer', 'reason for leaving']);
  await S.locator('.answer-answer').last().fill('Career growth\nand a new city');
  await S.click('#saveAnswersBtn');
  await toast('Answers saved');
  t.check('and saves once it\'s whole', (await stored()).answers.pop(), { question: 'reason for leaving', answer: 'Career growth\nand a new city' });

  t.section('Personal info');
  await go('personal');
  await S.fill('#personalLastName', ' Byron ');
  await S.fill('#personalWebsites', 'https://ada.example\n\nhttps://blog.example');
  await S.click('#savePersonalBtn');
  await toast('Personal info saved');
  const { personal } = await stored();
  t.check('the full name follows the names', [personal.lastName, personal.fullName, await S.getAttribute('#personalFullName', 'placeholder')], ['Byron', '', 'Ada Byron']);
  t.check('websites replace the old ones', [personal.websites, personal.portfolio], [['https://ada.example', 'https://blog.example'], '']);
  await S.fill('#personalCountry', 'Germany');
  await S.click('#savePersonalBtn');
  await toast('Germany');
  const moved = (await stored()).faq;
  t.check('moving to another country takes its own work-permit answers along', [moved.authorizedToWorkUS, moved.authorizedToWork, moved.requireSponsorship, moved.requireSponsorshipDE], ['Yes', undefined, 'Yes', undefined]);
  await S.fill('#personalCountry', 'USA');
  await S.click('#savePersonalBtn');
  await toast('United States');
  t.check('and back', [(await stored()).faq.authorizedToWork, (await stored()).faq.requireSponsorshipDE], ['Yes', 'Yes']);
};
