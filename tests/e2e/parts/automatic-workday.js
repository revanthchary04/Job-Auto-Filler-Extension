/** "Auto-fill each new page" on Workday, step by step */
'use strict';

const { WORKDAY_APPLY, waitForPanel, state, until } = require('../harness');

module.exports = async (t) => {
  t.section('Workday, filled step by step');
  await t.useSettings({ autoFillOnDetect: true });
  const page = await t.open('workday', `${WORKDAY_APPLY}?step=my-information`, '[data-automation-id="contactInformationPage"]');
  await until(async () => (await state(page)).lastName === 'Lovelace', { timeout: 20000 });
  await waitForPanel(page, '#pillText', /^Autofill again$/, 60000);
  t.check('fills the step that opens', [(await state(page)).firstName, (await state(page)).country], ['Ada', 'United States of America']);

  await page.click('[data-automation-id="bottom-navigation-next-button"]');
  await page.waitForSelector('[data-automation-id="myExperiencePage"]');
  await until(async () => (await state(page)).workCount === 2, { timeout: 20000 });
  await waitForPanel(page, '#pillText', /^Autofill again$/, 60000);
  const counts = async () => { const s = await state(page); return [s.workCount, s.educationCount, s.webCount]; };
  t.check('and the next one', await counts(), [2, 1, 1]);
  await page.waitForTimeout(2500);
  t.check('once: no entries are added again', await counts(), [2, 1, 1]);
};
