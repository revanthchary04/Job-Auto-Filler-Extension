/** Forms with plain controls (Lever) and with Select2 lists and unlinked labels (Yello) */
'use strict';

const { HOSTS, PROFILE, inPanel, clickPanel, panelText, rowsWith } = require('../harness');

module.exports = async (t) => {
  // ─── Generic form (non-Workday) ───
  t.section('Generic form (jobs.lever.co)');
  const lever = await t.open('lever');
  await lever.goto(`https://${HOSTS.lever}/acme/apply`);
  await lever.waitForSelector('form');
  const leverReport = await t.autofill(lever);
  const leverValues = await lever.evaluate(() => Object.fromEntries(
    Array.from(document.querySelectorAll('input, select, textarea')).map(el => [el.name, el.type === 'file' ? Array.from(el.files).map(f => f.name) : el.value])
  ));
  t.check('full name', leverValues.name, 'Ada Lovelace');
  t.check('email', leverValues.email, 'ada@example.com');
  t.check('phone', leverValues.phone, '+1 (555) 123-4567');
  t.check('current company', leverValues.org, 'Analytical Engines');
  t.check('LinkedIn', leverValues['urls[LinkedIn]'], 'https://linkedin.com/in/ada');
  t.check('current location picked from the list Lever searches', [leverValues.location, leverValues.selectedLocation], ['Austin, California, United States', '{"name":"Austin, California, United States"}']);
  t.check('résumé file input', leverValues.resume, ['Ada_Lovelace_Resume.pdf']);
  t.check('sponsorship select from saved answers', leverValues.sponsorship, 'no');
  t.check('college not in the list → "Others" + "Enter your college name"', [leverValues.college, leverValues.collegeOther], ['others', 'Stanford University']);
  t.check('course not in the list → "Other" + "Please specify"', [leverValues.course, leverValues.courseOther], ['Other', "Master's"]);
  t.check('branch in the list is picked, not "Other"', leverValues.branch, 'Computer Science');
  t.check('says the college wasn\'t listed', (leverReport.results || []).some(r => /isn't in the list — chose "Others"/.test(r.note || '')), true);
  t.check('reports the typed college name', (leverReport.results || []).some(r => r.field === 'Enter your college name' && r.status === 'success'), true);
  t.check('no failed fields', rowsWith(leverReport, 'failed'), []);

  // ─── Yello (labels not linked to inputs, flag phone picker, Select2) ───
  t.section('Yello form (eyglobal.yello.co)');
  const yello = await t.open('yello');
  await yello.goto(`https://${HOSTS.yello}/external/requisitions/abc/apply?locale=en`);
  await yello.waitForSelector('#application');
  const yelloReport = await t.autofill(yello);
  const yelloValues = () => yello.evaluate(() => {
    const value = (name) => document.querySelector(`[name="${name}"]`).value;
    const picked = (name) => document.querySelector(`[name="${name}"]`).selectedOptions[0]?.textContent || '';
    const shown = (name) => document.querySelector(`[name="${name}"]`).nextElementSibling.querySelector('.select2-selection__rendered')?.getAttribute('title') || '';
    return {
      preferred: value('answers[1000]'), first: value('answers[1001]'), last: value('answers[1002]'),
      email: value('candidate[email_address]'), phone: value('answers[1004]'),
      dial: document.querySelector('.iti__selected-dial-code').textContent, country: window.__selectedCountry || '',
      school: value('answers[2001]') ? picked('answers[2001]') : '', schoolShown: shown('answers[2001]'),
      degree: picked('answers[2002]'), major: value('answers[2003]') ? picked('answers[2003]') : '',
      month: value('answers[2005]'), year: value('answers[2006]'),
      office1: value('answers[3001]'), office2: value('answers[3002]'), office1Shown: shown('answers[3001]'),
      residence: value('answers[3003]') ? picked('answers[3003]') : '', city: value('answers[3004]'),
      disability: value('answers[4001]'), shifts: value('answers[4002]')
    };
  });
  const yv = await yelloValues();
  t.check('reads labels that aren\'t linked to inputs (legal first/last name)', [yv.first, yv.last], ['Ada', 'Lovelace']);
  t.check('preferred first name = first name', yv.preferred, 'Ada');
  t.check('leaves the read-only email alone', yv.email, 'ada@example.com');
  t.check('switches the phone country picker (+44 → +1 United States)', [yv.dial, yv.country], ['+1', 'us']);
  t.check('types the national number', yv.phone, '(555) 123-4567');
  t.check('school list that loads as you type (Select2 + server)', [yv.school, yv.schoolShown], ['Stanford University', 'Stanford University']);
  t.check('major list that loads as you type', yv.major, 'Computer Science');
  t.check('country list that loads as you type ("USA" → "United States of America")', yv.residence, 'United States of America');
  t.check('degree ("Master\'s" → "Masters")', yv.degree, 'Masters');
  t.check('Month of Graduation from "05/2018"', yv.month, 'May');
  t.check('Year of Graduation is the most recent degree\'s', yv.year, '2018');
  t.check('office location preferences in order', [yv.office1, yv.office2, yv.office1Shown], ['Hyderabad', 'Pune', 'Hyderabad']);
  t.check('common question from your answers', yv.disability, 'no');
  t.check('only the city the list doesn\'t have failed', rowsWith(yelloReport, 'failed'), ['Current City']);
  t.check('keeps a value-free sketch of it for "Copy details"', (yelloReport.results || []).some(r => r.field === 'Current City' && /select2/.test(r.debug || '') && !/Austin/.test(r.debug || '')), true);
  t.check('offers "Copy details"', !!(await panelText(yello, '#copyDetails')), true);

  // Answer an unanswered common question right in the report
  t.check('asks the shifts question in the report', yv.shifts, '');
  await inPanel(yello, ($) => { [...$('.answers').querySelectorAll('.chip')].find(chip => chip.textContent === 'Yes').id = 'yes'; });
  await clickPanel(yello, '#yes');
  await yello.waitForFunction(() => document.querySelector('[name="answers[4002]"]').value === 'yes', null, { timeout: 15000 }).catch(() => {});
  t.check('one tap fills it', (await yelloValues()).shifts, 'yes');
  const savedFaq = await t.sw.evaluate(async () => (await OriginFillStore.getProfiles())[0].faq);
  t.check('and remembers it for next time', savedFaq.shifts, 'Yes');
  await t.sw.evaluate(async (profile) => { await chrome.storage.local.set({ originfill_profiles: [profile] }); }, PROFILE);
};
