/** Boxes for one thing each ("Skill 1", "Skill 2"), and rows with a beginning and an end. */
'use strict';

const { rowsWith } = require('../harness');

const PLACE = 'https://jobs.lever.co/acme';
const PEOPLE = '<label for="n">Full name</label><input id="n" required><label for="e">Email</label><input id="e" type="email" required>';
const box = (id, label) => `<p><label for="${id}">${label}</label> <input id="${id}"></p>`;
const options = (first, items) => `<option value="">${first}</option>${items.map(item => `<option>${item}</option>`).join('')}`;
const list = (id, label, items) => `<p><label for="${id}">${label}</label> <select id="${id}">${options('Select', items)}</select></p>`;
const page = (body) => `<h1>Apply for Data Analyst</h1><form>${PEOPLE}${body}<button>Submit application</button></form>`;

const MONTHS = `<select>${options('Month', ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'])}</select>`;
const YEARS = `<select>${options('Year', Array.from({ length: 30 }, (_, i) => String(2000 + i)))}</select>`;
const LEVELS = ['Beginner', 'Fluent', 'Native'];

const PROFILE = {
  skills: ['Python', 'SQL', 'Power BI'], certifications: ['AWS Cloud Practitioner'],
  faq: { languages: 'Telugu, Hindi, English' },
  workExperience: [{ id: 'w1', company: 'Acme Analytics', jobTitle: 'Data Analyst', startDate: '2022-07', endDate: '2024-03' }]
};

const valuesIn = (tab, selector) => tab.$$eval(selector, boxes => boxes.map(el => el.value));

module.exports = async (t) => {
  const { PROFILE: ADA } = require('../harness');
  await t.useProfile({ ...ADA, ...PROFILE, faq: { ...ADA.faq, ...PROFILE.faq } });

  t.section('A number on each box');
  t.serve(`${PLACE}/numbered`, page([
    `<div id="ranked">${box('p1', 'Primary skill')}${box('p2', 'Secondary skill')}</div>`,
    `<div id="skills">${box('s1', 'Skill 1')}${box('s2', 'Skill 2')}${box('s3', 'Skill 3')}${box('s4', 'Skill 4')}</div>`,
    `<div id="lists">${list('l1', 'Technical skill 1', ['Excel', 'Power BI', 'SQL'])}${list('l2', 'Technical skill 2', ['Excel', 'Power BI', 'SQL'])}</div>`,
    `<div id="top"><p>List your top 2 skills</p>${box('t1', '1.')}${box('t2', '2.')}</div>`,
    `<table id="languages"><tr><td>${list('g1', 'Language', ['English', 'Hindi', 'Telugu'])}</td><td>${list('v1', 'Proficiency', LEVELS)}</td></tr>`,
    `<tr><td>${list('g2', 'Language', ['English', 'Hindi', 'Telugu'])}</td><td>${list('v2', 'Proficiency', LEVELS)}</td></tr></table>`,
    `<div id="certificates">${box('c1', 'Certification 1')}${box('c2', 'Certification 2')}</div>`
  ].join('')));
  const numbered = await t.open('numbered', `${PLACE}/numbered`, '#s1');
  const report = await t.autofill(numbered);
  const all = async () => Object.fromEntries(await Promise.all(['ranked', 'skills', 'lists', 'top', 'certificates'].map(async id => [id, await valuesIn(numbered, `#${id} input, #${id} select`)])));
  const EXPECTED = {
    ranked: ['Python', 'SQL'], skills: ['Python', 'SQL', 'Power BI', ''], lists: ['SQL', 'Power BI'], top: ['Python', 'SQL'], certificates: ['AWS Cloud Practitioner', '']
  };
  t.check('one of yours in each, none twice', await all(), EXPECTED);
  t.check('languages one by one, how well you speak them is yours to say', await valuesIn(numbered, '#languages select'), ['Telugu', '', 'Hindi', '']);
  t.check('nothing failed', rowsWith(report, 'failed'), []);
  await t.autofill(numbered);
  t.check('a second press changes nothing', await all(), EXPECTED);

  t.section('Years beside each skill');
  const row = (i) => `<div class="row">${box(`k${i}`, 'Skill name')}${box(`y${i}`, 'Years of experience')}</div>`;
  t.serve(`${PLACE}/years`, page(`${row(1)}${row(2)}${box('all', 'Total years of experience')}`));
  const years = await t.open('years', `${PLACE}/years`, '#k1');
  await t.autofill(years);
  const [first, itsYears, second, , total] = await valuesIn(years, '.row input, #all');
  t.check('are not your years in all', [first, itsYears, second, total !== ''], ['Python', '', 'SQL', true]);

  t.section('One name for a beginning and an end');
  const WAYS = {
    'lists beside the name': `<label>Duration</label> ${MONTHS}${YEARS} <span>To</span> ${MONTHS}${YEARS}`,
    'a name for the first list only': `<label for="m">Duration</label> ${MONTHS.replace('<select>', '<select id="m">')}${YEARS} to ${MONTHS}${YEARS}`,
    'a table': `<table><tr><td>Duration</td><td>${MONTHS}${YEARS}</td><td>To</td><td>${MONTHS}${YEARS}</td></tr></table>`,
    'two months': '<label>Duration</label> <input type="month"> <span>to</span> <input type="month">',
    'two boxes to type in': '<label>Employment period</label> <input placeholder="MM/YYYY"> – <input placeholder="MM/YYYY">'
  };
  const LISTS = ['July', '2022', 'March', '2024'];
  const RESULTS = [LISTS, LISTS, LISTS, ['2022-07', '2024-03'], ['07/2022', '03/2024']];
  for (const [i, [name, html]] of Object.entries(WAYS).entries()) {
    t.serve(`${PLACE}/period-${i}`, page(`<h2>Work experience</h2>${box('co', 'Company')}<div id="period">${html}</div>`));
    const tab = await t.open(`period-${i}`, `${PLACE}/period-${i}`, '#co');
    await t.autofill(tab);
    t.check(name, await valuesIn(tab, '#period input, #period select'), RESULTS[i]);
  }
};
