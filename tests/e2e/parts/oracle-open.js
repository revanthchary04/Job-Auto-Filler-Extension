/** Oracle Recruiting: entries that wait for you, and those you opened yourself */
'use strict';

const { state } = require('../harness');
const { step, SAVED, JOBS, byName, notes } = require('./oracle-entries');

module.exports = async (t) => {
  t.section('An entry that lacks something');
  await t.useProfile({ ...SAVED, education: SAVED.education.map((s, i) => (i ? s : { ...s, degree: '' })) });
  const lacking = await t.open('lacking', step(), '[data-qa="add134"]');
  const lackingReport = await t.autofill(lacking);
  const left = await state(lacking);
  t.check('stays open for you, and the other lists go on', [left.education.length, left.experience.length, left.skills.length, await lacking.locator('.save-btn').count()], [0, 2, 3, 1]);
  t.check('with what to do', notes(lackingReport).filter(note => note.startsWith('Not added yet')), ['Not added yet: it needs Degree. Press "Add Education" when it\'s right, then autofill again for the other one']);
  await lacking.close();

  t.section('An entry you opened');
  await t.useProfile(SAVED);
  const mine = await t.open('mine', step(), '[data-qa="add134"]');
  await mine.click('[data-qa="add129"]');
  await mine.click('dialog button');
  await mine.waitForSelector('[name="responsibilities"]');
  await t.autofill(mine);
  t.check('is filled and kept, and the next one follows', byName((await state(mine)).experience), byName(JOBS));
  await mine.click('.profile-item-container.standard-apply-flow-profile-item-experience-129 .apply-flow-profile-item-tile__edit-item-icon >> nth=0');
  await mine.click('dialog button');
  await mine.waitForSelector('[name="responsibilities"]');
  const editing = await t.autofill(mine);
  t.check('for a change it waits for you to keep it', [await mine.locator('.save-btn').textContent(), notes(editing).filter(note => /to keep the changes/.test(note))], ['Save', ['Press "Save" to keep the changes']]);
  await mine.close();
};
