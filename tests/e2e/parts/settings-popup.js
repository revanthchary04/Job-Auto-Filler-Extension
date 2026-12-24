/** Edits in Settings reach the page; the popup drives a fill */
'use strict';

const { WORKDAY_APPLY, state } = require('../harness');

module.exports = async (t) => {
  // ─── Settings edits (encrypted profile) reach the page ───
  t.section('Settings → page');
  await t.settings.goto(`${t.settingsUrl}#personal`);
  await t.settings.waitForFunction(() => document.getElementById('personalFirstName').value !== '');
  await t.settings.fill('#personalCity', 'Seattle');
  await t.settings.click('#savePersonalBtn');
  await t.settings.waitForTimeout(500);
  const stored = await t.sw.evaluate(async () => (await chrome.storage.local.get('originfill_profiles')).originfill_profiles);
  t.check('saves the profile encrypted', typeof stored === 'string', true);

  const fresh = await t.open('workday-2');
  await fresh.goto(`${WORKDAY_APPLY}?step=my-information`);
  await fresh.waitForSelector('[data-automation-id="contactInformationPage"]');
  await t.autofill(fresh);
  t.check('fills the value edited in Settings', (await state(fresh)).city, 'Seattle');

  // ─── Popup drives a fill ───
  t.section('Popup');
  const target = await t.open('workday-3');
  await target.goto(`${WORKDAY_APPLY}?step=my-information`);
  await target.waitForSelector('[data-automation-id="contactInformationPage"]');
  await target.waitForTimeout(1000);
  const targetTab = await t.sw.evaluate(async () => (await chrome.tabs.query({}))
    .filter(t => (t.url || '').includes('step=my-information')).pop());

  const popup = await t.open('popup');
  // A real popup belongs to the tab it was opened on; point this one at the Workday tab
  await popup.addInitScript((tab) => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = (info) => (info && info.active ? Promise.resolve([tab]) : query(info));
  }, targetTab);
  await popup.goto(`chrome-extension://${t.extensionId}/popup/popup.html`);
  await popup.waitForSelector('#stateDetected:not([hidden])', { timeout: 10000 }).catch(() => {});
  t.check('detects Workday and the step', [await popup.textContent('#badgeText'), await popup.textContent('#pageText')], ['Workday detected', 'Step 2 of 6 · My Information']);
  await popup.click('#fillAllBtn');
  await popup.waitForSelector('#stateComplete:not([hidden])', { timeout: 120000 }).catch(() => {});
  t.check('shows the result in the popup', /^Filled \d+ fields$/.test(await popup.textContent('#completeTitle')), true);
  t.check('filled the page', (await state(target)).lastName, 'Lovelace');
  await target.locator('[data-automation-id="formField-city"] input').focus();
  await target.locator('[data-automation-id="formField-city"] input').blur();
  await target.waitForTimeout(1200);
  await popup.reload();
  await popup.waitForSelector('#stateDetected:not([hidden])', { timeout: 10000 }).catch(() => {});
  t.check('no restore offer when the page already has the saved values', await popup.isVisible('#recoveryBanner'), false);

  const blank = await t.open('popup-2');
  // Opened on a browser page (chrome://newtab), where extensions can't run
  await blank.addInitScript(() => {
    chrome.tabs.query = () => Promise.resolve([{ id: 987654, url: 'chrome://newtab/' }]);
  });
  await blank.goto(`chrome-extension://${t.extensionId}/popup/popup.html`);
  await blank.waitForTimeout(1200);
  t.check('explains when it can\'t run on a page', await blank.textContent('#noFormText'), 'OriginFill can\'t run on this page.');
  t.check('hides "Fill anyway" where it can\'t run', await blank.isVisible('#detectDemandBtn'), false);
};
