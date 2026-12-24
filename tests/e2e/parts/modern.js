/** A modern form: web components, ARIA widgets, buttons, dropdowns */
'use strict';

const { HOSTS, PROFILE, rowsWith } = require('../harness');

module.exports = async (t) => {
  // ─── Modern job form: web components, ARIA widgets, buttons, dropdowns ───
  t.section('Modern job form (jobs.ashbyhq.com)');
  const modern = await t.open('modern');
  await modern.goto(`https://${HOSTS.modern}/acme/123/application`);
  await modern.waitForSelector('#application');
  const modernReport = await t.autofill(modern);
  const mv = await modern.evaluate(() => ({
    first: document.querySelector('#first').shadowRoot.querySelector('input').value,
    last: document.querySelector('#last').shadowRoot.querySelector('input').value,
    email: document.querySelector('#email').value,
    location: document.querySelector('#location').value,
    pronouns: Array.from(document.querySelectorAll('[name="pronouns"]:checked')).map(b => b.value),
    picked: window.__picked,
    python: (document.querySelector('[name="python"]:checked') || {}).value || '',
    cover: document.querySelector('#cover').value,
    autofillUpload: document.querySelector('#autofill').files.length,
    resume: Array.from(document.querySelector('#resume').files).map(f => f.name)
  }));
  t.check('names inside web components (shadow DOM)', [mv.first, mv.last], ['Ada', 'Lovelace']);
  t.check('"Where are you currently located?"', mv.location, 'Austin, CA, USA');
  t.check('pronoun tick boxes under a separate question', mv.pronouns, ['She/her']);
  t.check('ARIA radio group (Google Forms style)', mv.picked.disability, 'No');
  t.check('Yes / No buttons', mv.picked.sponsorship, 'No');
  t.check('ARIA options over hidden radio buttons (Workable style)', mv.picked.auth, 'yes');
  t.check('button dropdown ("Master\'s" → "Master\'s Degree")', mv.picked.degree, "Master's Degree");
  t.check('read-only dropdown input (Workable style)', mv.picked.notice, '30 days');
  t.check('"Do you have experience with Python?" from your skills', mv.python, 'yes');
  t.check('cover letter from your answers', mv.cover, PROFILE.faq.coverLetter);
  t.check('leaves "Autofill from resume" alone, uploads to Resume', [mv.autofillUpload, mv.resume], [0, ['Ada_Lovelace_Resume.pdf']]);
  t.check('no failed fields', rowsWith(modernReport, 'failed'), []);
  await modern.close();
};
