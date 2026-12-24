/** Workday: first run, sign-in, My Information, and getting work back after a session expires */
'use strict';

const { WORKDAY_APPLY, inPanel, panelText, panelVisible, clickPanel, waitForPanel, rowsWith, state } = require('../harness');

module.exports = async (t) => {
  t.section('Install');
  t.check('opens Settings for onboarding', t.onboarded, true);

  // ─── Settings page renders the profile ───
  t.section('Settings page');
  await t.settings.reload();
  await t.settings.waitForFunction(() => document.getElementById('personalFirstName').value !== '');
  t.check('loads the profile into the form', await t.settings.inputValue('#personalFirstName'), 'Ada');
  t.check('shows the saved answers', await t.settings.locator('#answersList .answer-question').count(), 2);
  t.check('lists the résumé as default', await t.settings.locator('.settings__resume-badge').count(), 1);

  // ─── Workday: sign-in step ───
  const page = await t.open('workday');
  await page.goto(`${WORKDAY_APPLY}?step=signin`);
  await page.waitForSelector('[data-automation-id="signInContent"]');
  await page.waitForTimeout(1500);

  t.section('Workday · Create Account/Sign In');
  t.check('hides the Autofill button on the sign-in step', await panelVisible(page), false);
  await page.fill('[data-automation-id="formField-email"] input', 'ada@example.com');
  await page.fill('#pw', 'not-a-real-password');
  await page.locator('#pw').blur();
  await page.waitForTimeout(1200);
  t.check('saves nothing of the sign-in step', await t.sw.evaluate(async () => (await chrome.storage.local.get('originfill_session_recovery')).originfill_session_recovery || null), null);

  // ─── My Information ───
  await page.click('[data-automation-id="bottom-navigation-next-button"]');
  await page.waitForSelector('[data-automation-id="contactInformationPage"]');

  t.section('Workday · My Information');
  await waitForPanel(page, '#pillText', /My Information/, 10000);
  t.check('shows the step name on the button', await panelText(page, '#pillText'), 'Autofill My Information');

  const info = await t.autofill(page);
  const s1 = await state(page);
  t.check('panel does not cover "Save and Continue"', await inPanel(page, ($) => {
    const next = document.querySelector('[data-automation-id="bottom-navigation-next-button"]').getBoundingClientRect();
    const pill = $('.wrap').getBoundingClientRect();
    return pill.bottom <= next.top || pill.right <= next.left || pill.left >= next.right;
  }), true);
  t.check('How did you hear (search prompt)', s1.source, ['LinkedIn']);
  t.check('Previously worked here (radio)', s1.previousWorker, 'false');
  t.check('Country (long scrolling dropdown, "USA")', s1.country, 'United States of America');
  t.check('First name', s1.firstName, 'Ada');
  t.check('Last name', s1.lastName, 'Lovelace');
  t.check('Preferred-name checkbox untouched', s1.preferredCheck, false);
  t.check('Address line 1', s1.address1, '12 Analytical Way');
  t.check('City', s1.city, 'Austin');
  t.check('State ("CA" → California)', s1.state, 'California');
  t.check('Postal code', s1.postalCode, '78701');
  t.check('Email', s1.email, 'ada@example.com');
  t.check('Phone device type', s1.phoneType, 'Mobile');
  t.check('Country phone code', s1.countryPhoneCode, ['United States of America (+1)']);
  t.check('Phone number without the +1', s1.phone, '(555) 123-4567');
  t.check('Phone extension untouched', s1.extension, '');
  t.check('no failed fields', rowsWith(info, 'failed'), []);
  t.check('fields blurred like a person would', s1.firstName && (await page.evaluate(() => window.__mockEvents)).includes('blur:firstName'), true);

  // Second run changes nothing
  const again = await t.autofill(page);
  t.check('second run finds everything already filled', again.failedCount, 0);

  // ─── Session expiry → restore ───
  t.section('Session recovery');
  await page.locator('[data-automation-id="formField-city"] input').focus();
  await page.locator('[data-automation-id="formField-city"] input').blur();
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__mockExpire());
  await page.waitForTimeout(1800);
  const copy = await t.sw.evaluate(async (url) => OriginFillRecovery.find({ url, step: 'My Information' }), page.url());
  t.check('detects the "session has expired" dialog', copy && copy.timedOut, true);

  await page.goto(`${WORKDAY_APPLY}?step=my-information`);
  await page.waitForSelector('[data-automation-id="contactInformationPage"]');
  const offered = await waitForPanel(page, '#restore', /Restore/, 10000);
  t.check('offers to restore after reload', offered, true);
  if (offered) {
    await clickPanel(page, '#restore');
    await waitForPanel(page, '#pillText', /^Autofill again$/, 30000);
    const restored = await state(page);
    t.check('restores typed values by label', [restored.firstName, restored.lastName, restored.city, restored.email], ['Ada', 'Lovelace', 'Austin', 'ada@example.com']);
  }
};
