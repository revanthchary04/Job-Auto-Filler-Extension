/** Settings: export, import, and profiles that can't be opened */
'use strict';

const openSettings = require('../settings-page');
const { PROFILE } = require('../harness');

module.exports = async (t) => {
  const { S, stored, go, visible, toast, dialog, confirm } = await openSettings(t);

  t.section('Backup');
  await go('extension');
  await S.selectOption('#themeSelect', 'dark');
  await S.click('#saveExtSettingsBtn');
  await toast('Settings saved');
  await S.evaluate(async () => { await OriginFillStore.duplicateProfile('profile_e2e'); });
  await go('privacy');
  const backup = await S.evaluate(() => OriginFillStore.exportAllData());
  const upload = (content, name = 'backup.json') => S.setInputFiles('#importFileInput', { name, mimeType: 'application/json', buffer: Buffer.from(content) });
  await upload('<html>');
  t.check('another file is refused', await toast('backup file'), 'This isn\'t an OriginFill backup file.');
  await upload(JSON.stringify({ exportVersion: 1, profiles: [] }));
  t.check('and an empty one', await toast('no profiles'), 'This file has no profiles in it.');
  const nasty = `"><img src=x onerror="window.hacked = 1">`;
  const strange = JSON.parse(JSON.stringify(backup));
  Object.assign(strange.profiles[0], {
    label: nasty, colorTag: nasty, skills: [nasty], languages: [nasty], certifications: [nasty],
    answers: [{ question: nasty, answer: nasty }], application: { referralSource: nasty, previouslyEmployed: nasty },
    faq: { noticePeriod: nasty, coverLetter: `</textarea>${nasty}`, disability: nasty, [nasty]: nasty }
  });
  Object.keys(strange.profiles[0].personal).forEach(key => { if (key !== 'websites') strange.profiles[0].personal[key] = nasty; });
  [...strange.profiles[0].education, ...strange.profiles[0].workExperience].forEach(entry => Object.keys(entry).forEach(key => { if (typeof entry[key] === 'string') entry[key] = nasty; }));
  strange.resumes[strange.profiles[0].id].forEach(r => { r.label = nasty; r.fileName = nasty; });
  await upload(JSON.stringify(strange));
  t.check('importing asks', await dialog(), 'Replace everything with this backup?');
  await S.click('#dialogCancelBtn');
  t.check('and can be called off', (await stored()).label, 'E2E Profile');
  await upload(JSON.stringify(strange));
  await confirm();
  await toast('Backup imported');
  await S.waitForTimeout(300);
  t.check('HTML in a backup is only text', await S.evaluate(() => [window.hacked, document.querySelectorAll('img[src="x"]').length, document.querySelector('.settings__profile-name').textContent]), [undefined, 0, nasty]);
  await upload(JSON.stringify(backup));
  await confirm();
  await S.waitForFunction(() => document.querySelector('.settings__profile-name').textContent === 'E2E Profile', null, { timeout: 5000 }).catch(() => {});
  t.check('a backup brings everything back', await S.evaluate(() => OriginFillStore.exportAllData().then(d => [d.profiles.length, d.settings.theme, Object.values(d.resumes).flat().length])), [2, 'dark', 2]);
  t.check('and is shown at once', [await S.inputValue('#personalCity'), await S.inputValue('#skillsInput')], ['Austin', 'Python, JavaScript, SQL, CSS, Rust']);

  t.section('Profiles that can\'t be opened');
  await t.sw.evaluate(async () => {
    const { originfill_profiles: kept } = await chrome.storage.local.get('originfill_profiles');
    await chrome.storage.local.set({ originfill_profiles: `${kept.slice(0, -8)}AAAAAAA=` });
  });
  await S.waitForSelector('#unreadableBanner:not([hidden])', { timeout: 5000 }).catch(() => {});
  t.check('are said to be', await S.isVisible('#unreadableBanner'), true);
  await S.click('[data-section="work"]');
  await S.waitForTimeout(200);
  t.check('there\'s nothing to edit', await visible(), ['profiles']);
  await S.reload();
  await S.waitForSelector('#unreadableBanner:not([hidden])', { timeout: 5000 }).catch(() => {});
  t.check('also after a reload', [await S.isVisible('#unreadableBanner'), await S.isVisible('#welcomeBanner'), await S.isEnabled('#addProfileBtn')], [true, false, false]);
  const locked = await t.sw.evaluate(async () => (await chrome.storage.local.get('originfill_profiles')).originfill_profiles);
  await S.click('#startFreshBtn');
  await confirm();
  await S.waitForSelector('#section-personal:not([hidden])', { timeout: 5000 }).catch(() => {});
  t.check('starting fresh gives a new profile', [await visible(), await S.isVisible('#unreadableBanner'), await S.isVisible('#welcomeBanner'), await S.inputValue('#personalFirstName')], [['personal'], false, true, '']);
  t.check('and keeps the old data', await t.sw.evaluate(async () => (await chrome.storage.local.get('originfill_profiles_unreadable')).originfill_profiles_unreadable) === locked, true);
  await go('privacy');
  await upload(JSON.stringify({ ...backup, profiles: [PROFILE] }));
  await confirm();
  await toast('Backup imported');
  t.check('a backup can still be imported', await S.inputValue('#personalFirstName'), 'Ada');

  await S.click('#clearDataBtn');
  await confirm();
  await toast('All data cleared');
  t.check('"Clear All Data" leaves a new, empty profile', await S.evaluate(() => OriginFillStore.exportAllData().then(d => [d.profiles.map(p => p.label), d.profiles[0].personal.firstName, Object.values(d.resumes).flat().length])), [['Default Profile'], '', 0]);
};
