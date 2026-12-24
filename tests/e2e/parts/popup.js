/** The popup and Settings when there is nothing to fill in, or an update is waiting */
'use strict';

const fs = require('fs');
const path = require('path');
const { PROFILE } = require('../harness');

module.exports = async (t) => {
  const url = 'https://jobs.lever.co/acme/popup/apply';
  t.serve(url, `<h1>Apply to Acme</h1><form><label>First name <input name="first"></label><label>Last name <input name="last"></label>
    <label>Email <input type="email" name="email"></label><label>Phone <input type="tel" name="phone"></label></form>`);
  const page = await t.open('job', url, 'form');
  const shows = async (popup, state) => {
    await popup.waitForSelector(`#${state}:not([hidden])`, { timeout: 5000 }).catch(() => {});
    return popup.isVisible(`#${state}`);
  };

  t.section('No details yet');
  await t.useProfile({ ...PROFILE, personal: { country: 'India' } });
  let popup = await t.popup(page);
  t.check('the popup offers to add them', await shows(popup, 'stateWelcome'), true);
  await popup.close();

  t.section('Profiles that can\'t be opened');
  await t.useProfile(PROFILE);
  const good = await t.sw.evaluate(async () => (await chrome.storage.local.get('originfill_profiles')).originfill_profiles);
  await t.sw.evaluate(async () => { await chrome.storage.local.set({ originfill_profiles: 'bm90IG91ciBrZXksIG9yIG5vdCBlbmNyeXB0ZWQgYnkgdXM=' }); });
  popup = await t.popup(page);
  t.check('the popup says so', [await shows(popup, 'stateMessage'), await popup.textContent('#messageTitle')], [true, 'Your saved profiles can\'t be opened']);
  await popup.click('#messageActionBtn');
  await t.settings.waitForTimeout(500);
  const open = t.context.pages().filter(p => p.url().includes('settings.html'));
  t.check('and leads to Settings, which explains', await open[0].isVisible('#unreadableBanner'), true);
  t.check('nothing was overwritten', await t.sw.evaluate(async () => (await chrome.storage.local.get('originfill_profiles')).originfill_profiles), 'bm90IG91ciBrZXksIG9yIG5vdCBlbmNyeXB0ZWQgYnkgdXM=');
  await t.sw.evaluate(async (profiles) => { await chrome.storage.local.set({ originfill_profiles: profiles }); }, good);
  await open[0].waitForSelector('#unreadableBanner', { state: 'hidden', timeout: 5000 }).catch(() => {});
  t.check('once they can be opened again, all is well', await open[0].isVisible('#unreadableBanner'), false);

  t.section('An update in the folder');
  popup = await t.popup(page);
  await shows(popup, 'stateDetected');
  t.check('no banner while the versions match', await popup.isVisible('#updateBanner'), false);
  await popup.close();
  const file = path.join(t.extensionDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  const running = manifest.version;
  fs.writeFileSync(file, JSON.stringify({ ...manifest, version: '9.9.9' }));
  popup = await t.popup(page);
  await popup.waitForSelector('#updateBanner:not([hidden])', { timeout: 5000 }).catch(() => {});
  t.check('the popup shows which version runs', (await popup.textContent('#updateMeta')).includes(`running version ${running}; version 9.9.9`), true);
  const settings = open[0];
  await settings.reload();
  await settings.waitForFunction(() => document.getElementById('personalFirstName').value !== '');
  await settings.waitForSelector('#updateBanner:not([hidden])', { timeout: 5000 }).catch(() => {});
  t.check('so does Settings', await settings.isVisible('#updateBanner'), true);
  await settings.click('[data-section="personal"]');
  await settings.fill('#personalCity', 'Seattle');
  await settings.click('#reloadExtensionBtn');
  await settings.waitForSelector('#confirmDialog[open]', { timeout: 3000 }).catch(() => {});
  t.check('reloading asks about unsaved changes', await settings.textContent('#dialogText'), 'You have changes in Personal Info that aren\'t saved yet.');
};
