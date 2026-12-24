/** Workday: My Experience, the question pages up to Review, and the upload-only path */
'use strict';

const { WORKDAY_APPLY, panelText, panelVisible, waitForPanel, rowsWith, state } = require('../harness');

module.exports = async (t) => {
  // ─── My Experience ───
  const page = await t.open('workday', `${WORKDAY_APPLY}?step=my-experience`, '[data-automation-id="myExperiencePage"]');

  t.section('Workday · My Experience');
  const exp = await t.autofill(page);
  const s2 = await state(page);
  t.check('adds one Work Experience entry per job', s2.workCount, 2);
  t.check('job 1 title/company/location', [s2['work0.jobTitle'], s2['work0.company'], s2['work0.location']], ['Staff Engineer', 'Analytical Engines', 'Austin, TX']);
  t.check('job 1 "I currently work here"', s2['work0.current'], true);
  t.check('job 1 From (month/year boxes)', s2['work0.from'], { month: '03', year: '2021' });
  t.check('job 1 description from bullets', s2['work0.description'], 'Led the engine team\nShipped v2');
  t.check('job 2 dates ("Jun 2018" → "15-02-2021")', [s2['work1.from'], s2['work1.to']], [{ month: '06', year: '2018' }, { month: '02', year: '2021' }]);
  t.check('job 2 not current', s2['work1.current'], false);
  t.check('adds the Education entry', s2.educationCount, 1);
  t.check('school (search prompt)', s2['edu0.school'], ['Stanford University']);
  t.check('degree ("Master\'s" → "Master\'s Degree")', s2['edu0.degree'], "Master's Degree");
  t.check('field of study', s2['edu0.fieldOfStudy'], ['Computer Science']);
  t.check('GPA', s2['edu0.gpa'], '3.9');
  t.check('education years', [s2['edu0.from'], s2['edu0.to']], [{ month: '', year: '2016' }, { month: '', year: '2018' }]);
  t.check('skills that exist in Workday\'s list', s2.skills, ['Python', 'JavaScript', 'SQL', 'Cascading Style Sheets (CSS)']);
  t.check('"CSS" is never "CSS ML"', s2.skills.includes('CSS ML'), false);
  t.check('never unticks a skill it picked', (await page.evaluate(() => window.__mockEvents)).filter(e => e.startsWith('pick:') && /Python|JavaScript|SQL/.test(e)).length, 3);
  t.check('reports the skill it could not find', (exp.results || []).some(r => /Rust/.test(r.note || '')), true);
  t.check('uploads the résumé', (s2.resumeFiles || []).map(f => f.name), ['Ada_Lovelace_Resume.pdf']);
  t.check('adds the website entry', [s2.webCount, s2['web0.url']], [1, 'https://ada.dev']);
  t.check('LinkedIn', s2.linkedIn, 'https://linkedin.com/in/ada');
  t.check('no failed fields', rowsWith(exp, 'failed'), []);
  t.check('fills My Experience in under 20 seconds', exp.elapsed < 20000, true);
  t.check('clears an unmatched skill from the search box', await page.inputValue('[data-automation-id="formField-skills"] input'), '');
  t.check('does not flag exact alias matches ("Master\'s" → "Master\'s Degree")', rowsWith(exp, 'attention').includes('Degree'), false);

  const repeat = await t.autofill(page);
  const s2b = await state(page);
  t.check('running again does not add duplicate entries', [s2b.workCount, s2b.educationCount, s2b.webCount], [2, 1, 1]);
  t.check('running again does not upload the résumé twice', (s2b.resumeFiles || []).length, 1);
  t.check('running again reports no failures', repeat.failedCount, 0);

  // ─── Application Questions ───
  await page.click('[data-automation-id="bottom-navigation-next-button"]');
  await page.waitForSelector('[data-automation-id="primaryQuestionnairePage"]');

  t.section('Workday · Application Questions');
  const questions = await t.autofill(page);
  const s3 = await state(page);
  t.check('answers "authorized to work" from saved answers (radio)', s3.authorized, 'yes');
  t.check('answers "require sponsorship" from saved answers (dropdown)', s3.sponsorship, 'No');
  t.check('leaves the open question for you', s3.interest || '', '');
  t.check('leaves salary alone', s3.salary || '', '');
  t.check('lists the open question as "fill yourself"', rowsWith(questions, 'skipped').some(f => /interests you/.test(f)), true);
  t.check('reads a question written as rich text (Country/Region of Residence)', s3.residence, 'United States of America');
  t.check('"Do you have a disability…?" from common answers', s3.disabilityQ, 'No');
  t.check('"major illness/surgery/accident?" from common answers', s3.illness, 'no');
  t.check('notice period (text) from common answers', s3.notice, '30 days');
  t.check('years of experience worked out from work history ("6-10 years")', s3.experience, '6-10 years');
  t.check('leaves an unanswered common question for you', s3.relocate || '', '');
  t.check('says where to answer it once', (questions.results || []).some(r => /relocate/i.test(r.note || '') && /Common Questions/.test(r.note || '')), true);
  t.check('your own answers count as filled (not "check")', (questions.results || []).filter(r => /disability|illness|notice/i.test(r.field)).map(r => r.status), ['success', 'success', 'success']);

  // ─── Voluntary Disclosures ───
  await page.click('[data-automation-id="bottom-navigation-next-button"]');
  await page.waitForSelector('[data-automation-id="voluntaryDisclosuresPage"]');

  t.section('Workday · Voluntary Disclosures');
  await t.autofill(page);
  const s4 = await state(page);
  t.check('never answers gender / veteran / consent on its own', [s4.gender, s4.veteran, s4.consent], ['', '', false]);
  const today = new Date();
  t.check('signs the self-identification form with your name', s4.selfName, 'Ada Lovelace');
  t.check('dates it today', [s4.selfDate.month, s4.selfDate.day, s4.selfDate.year], [
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
    String(today.getFullYear())
  ]);
  t.check('ticks the matching disability box', s4.disabilityBoxes, ['No, I do not have a disability and have not had one in the past']);

  // ─── Review ───
  await page.click('[data-automation-id="bottom-navigation-next-button"]');
  await page.waitForSelector('[data-automation-id="reviewJobApplicationPage"]');
  await page.waitForTimeout(800);
  t.section('Workday · Review');
  t.check('hides the Autofill button on Review', await panelVisible(page), false);

  // ─── "Autofill with Resume" path: the first step is only the upload ───
  t.section('Workday · Autofill with Resume');
  const resumeStep = await t.open('workday-resume');
  await resumeStep.goto(`${WORKDAY_APPLY}?flow=autofill&step=autofill-resume`);
  await resumeStep.waitForSelector('[data-automation-id="applyFlowAutoFillPage"]');
  await waitForPanel(resumeStep, '#pillText', /^Upload my résumé$/, 10000);
  t.check('offers "Upload my résumé" on the upload-only step', await panelText(resumeStep, '#pillText'), 'Upload my résumé');
  await t.autofill(resumeStep);
  t.check('uploads the résumé there', ((await state(resumeStep)).resumeFiles || []).map(f => f.name), ['Ada_Lovelace_Resume.pdf']);
};
