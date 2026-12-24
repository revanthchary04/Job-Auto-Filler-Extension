/** Settings: jobs, schools, skills, résumés and profiles */
'use strict';

const openSettings = require('../settings-page');

module.exports = async (t) => {
  const { S, stored, go, toast, unsaved, dialog, confirm } = await openSettings(t);

  t.section('Work and education');
  await go('work');
  const NASTY = '</textarea><img src=x onerror="window.hacked = 1">';
  const bullets = ['One', NASTY, ...'3456789'].join('\n');
  await S.fill('#work0-bullets', bullets);
  await S.click('#workEntries .settings__entry:first-child [data-entry-action="save"]');
  await toast('Work experience saved');
  t.check('every line is kept, as text', [(await stored()).workExperience[0].bullets.length, await S.inputValue('#work0-bullets')], [9, bullets]);
  await S.fill('#work1-company', 'Difference Engines');
  await S.click('#addWorkBtn');
  await S.waitForSelector('#work2-company');
  t.check('adding an entry keeps the edits', [await S.inputValue('#work1-company'), await S.evaluate(() => document.activeElement.id)], ['Difference Engines', 'work2-company']);
  await S.click('#workEntries .settings__entry:nth-child(2) [data-entry-action="remove"]');
  t.check('removing one asks', await dialog(), 'Remove this entry?');
  await S.click('#dialogCancelBtn');
  t.check('and can be called off', (await stored()).workExperience.length, 3);
  await S.click('#workEntries .settings__entry:nth-child(3) [data-entry-action="remove"]'); // Blank: no need to ask
  await toast('Entry removed');
  t.check('a blank one just goes', (await stored()).workExperience.map(w => w.company), ['Analytical Engines', 'Difference Engines']);

  t.section('Skills');
  await go('skills');
  await S.fill('#skillsInput', 'Languages: Java, Python; python\nTools: AWS (EC2, S3) | Git.\n• Node.js');
  await S.fill('#certificationsInput', 'AWS Certified: Solutions Architect, PMP');
  await S.click('#saveSkillsBtn');
  await toast('Skills saved');
  const { skills, certifications } = await stored();
  t.check('headings aren\'t skills, and each counts once', skills, ['Java', 'Python', 'AWS (EC2, S3)', 'Git', 'Node.js']);
  t.check('a colon in a certificate is left alone', certifications, ['AWS Certified: Solutions Architect', 'PMP']);

  t.section('Résumés');
  await go('resume');
  const file = { name: 'Second.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 second') };
  const listed = () => S.locator('.settings__resume-card').count();
  await S.setInputFiles('#resumeFileInput', file);
  t.check('a chosen file counts as unsaved', await unsaved(), ['resume']);
  await S.evaluate(() => { const b = document.getElementById('uploadResumeBtn'); b.click(); b.click(); });
  await toast('uploaded');
  t.check('two quick clicks store it once', await listed(), 2);
  await S.setInputFiles('#resumeFileInput', file);
  t.check('the same file can be chosen again', [await S.inputValue('#resumeLabel'), await S.isEnabled('#uploadResumeBtn')], ['Second', true]);
  await S.setInputFiles('#resumeFileInput', { name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
  t.check('an empty one is refused', await toast('empty'), 'This file is empty');
  await S.locator('.resume-default').click();
  await toast('Default resume updated');
  t.check('the default can be changed', await S.textContent('.settings__resume-card:nth-child(2) .settings__resume-badge'), 'Default');
  await S.locator('.resume-delete').last().click();
  await confirm();
  await toast('Resume deleted');
  t.check('and one deleted, after asking', await listed(), 1);

  t.section('Profiles');
  // The chosen file still isn't uploaded
  await go('profiles');
  const first = (await stored()).id;
  await S.click(`[data-action="duplicate"][data-id="${first}"]`);
  await toast('(Copy)');
  S.once('dialog', d => d.accept('Data Analyst'));
  await S.locator('[data-action="rename"]').last().click();
  await S.waitForFunction(() => /Data Analyst/.test(document.getElementById('profilesList').textContent), null, { timeout: 3000 }).catch(() => {});
  t.check('a copy can be renamed', await S.locator('.settings__profile-name').allTextContents(), ['E2E Profile', 'Data Analyst']);
  await S.locator('[data-action="use"]').click();
  t.check('switching asks about unsaved changes', [await dialog(), await S.textContent('#dialogText')], ['Unsaved changes', 'You have changes in Resume that aren\'t saved yet.']);
  await S.click('#dialogCancelBtn');
  t.check('staying keeps them', [(await stored()).id, await unsaved()], [first, ['resume']]);
  await S.locator('[data-action="use"]').click();
  await confirm();
  await S.waitForFunction((id) => document.querySelector('.settings__profile-card--active').dataset.profileId !== id, first);
  t.check('switching shows the other profile', [(await stored()).label, await unsaved(), await listed()], ['Data Analyst', [], 1]);
  await go('personal');
  await S.fill('#personalCity', 'Oslo');
  await t.sw.evaluate((id) => OriginFillStore.setActiveProfile(id), first); // In the popup
  await S.waitForTimeout(400);
  t.check('a switch in the popup doesn\'t mix edits into another profile', await S.inputValue('#personalCity'), 'Oslo');
  await S.click('#savePersonalBtn');
  await toast('Personal info saved');
  const cities = await S.evaluate(async () => (await OriginFillStore.getProfiles()).map(p => p.personal.city));
  t.check('they\'re saved where they were made', cities, ['Austin', 'Oslo']);

  t.section('Extension settings');
  await go('extension');
  await S.waitForFunction((id) => document.querySelector('.settings__profile-card--active').dataset.profileId === id, first);
  await S.click('label[for="toggleOverwrite"]');
  await S.selectOption('#themeSelect', 'dark');
  await S.click('#saveExtSettingsBtn');
  await toast('Settings saved');
  const kept = await t.sw.evaluate(() => OriginFillStore.getSettings());
  t.check('are saved, and only those', [kept.overwriteExisting, kept.theme, kept.activeProfileId, await S.getAttribute('html', 'data-theme')], [false, 'dark', first, 'dark']);
};
