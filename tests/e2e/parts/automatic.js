/** "Auto-fill each new page": what it fills, and what it leaves alone */
'use strict';

const { inPanel, waitForPanel, until } = require('../harness');

const FORM = `<h1>Apply to Acme</h1><form>
  <label>First name <input name="first"></label><label>Last name <input name="last"></label>
  <label>Email <input type="email" name="email"></label><label>City <input name="city" value="Pune"></label></form>`;
const values = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('input:not([type=checkbox])')].map(i => [i.name, i.value])));

module.exports = async (t) => {
  t.section('Switched off (the default)');
  const url = 'https://jobs.lever.co/acme/auto/apply';
  t.serve(url, FORM);
  const page = await t.open('off', url, 'form');
  await page.waitForTimeout(2000);
  t.check('nothing is filled by itself', await values(page), { first: '', last: '', email: '', city: 'Pune' });

  t.section('Switched on');
  await t.useSettings({ autoFillOnDetect: true });
  await page.waitForTimeout(2000);
  t.check('the page that is open already stays as it is', (await values(page)).first, '');
  await page.close();

  const fresh = await t.open('on', url, 'form');
  await waitForPanel(fresh, '#pillText', /^Autofill again$/, 8000);
  t.check('a new page is filled, and what was in it is kept', await values(fresh), { first: 'Ada', last: 'Lovelace', email: 'ada@example.com', city: 'Pune' });

  await fresh.fill('[name=first]', '');
  await fresh.fill('[name=last]', 'Byron');
  await fresh.evaluate(() => { document.querySelector('form').insertAdjacentHTML('beforeend', '<label>Phone <input type="tel" name="phone"></label>'); });
  await fresh.waitForTimeout(2500);
  t.check('what you change stays changed, also when the form grows', await values(fresh), { first: '', last: 'Byron', email: 'ada@example.com', city: 'Pune', phone: '' });

  await fresh.evaluate(() => {
    history.pushState({}, '', '/acme/auto/apply?step=2');
    document.querySelector('form').innerHTML = '<label>LinkedIn <input name="linkedin"></label><label>Zip code <input name="zip"></label>';
  });
  await until(async () => (await values(fresh)).zip, { timeout: 6000 });
  t.check('the next step is filled', await values(fresh), { linkedin: 'https://linkedin.com/in/ada', zip: '78701' });
  await fresh.close();

  t.section('Typing while it fills');
  t.serve('https://jobs.lever.co/acme/slow/apply', FORM.replace('</form>', Array.from({ length: 12 }, (_, i) => `<label>Address line ${i} <input name="address${i}"></label>`).join('') + '</form>'));
  await t.useSettings({ fillDelay: 400 });
  const typing = await t.open('typing', 'https://jobs.lever.co/acme/slow/apply', 'form');
  await until(async () => (await values(typing)).first === 'Ada', { timeout: 6000 });
  await typing.click('[name=address11]');
  await typing.keyboard.type('Mine');
  await typing.waitForTimeout(2500);
  const afterTyping = await values(typing);
  t.check('it stops and leaves the rest to you', [afterTyping.address11, afterTyping.email], ['Mine', '']);
  await t.useSettings({ fillDelay: 0 });
  await typing.close();

  t.section('Pages that aren\'t an application');
  const others = {
    'signing in': ['https://acme.taleo.net/careersection/iam/login.jsf', '<form><label>Email <input type="email" name="email"></label><label>First name <input name="fn"></label><label>Phone <input type="tel" name="p"></label><label>Password <input type="password" name="pw"></label></form>'],
    'a job search': ['https://acme.taleo.net/careersection/jobsearch.ftl', '<form><input name="keyword" placeholder="Job title"><input name="city" placeholder="City"><select name="country"><option value="">Country</option><option>India</option></select><button>Search</button></form>'],
    'an address book': ['https://acme.bamboohr.com/careers', '<header><form><label>Email <input type="email" name="email"></label><label>First name <input name="fn"></label><label>Phone <input type="tel" name="p"></label></form></header>']
  };
  for (const [name, [address, html]] of Object.entries(others)) {
    t.serve(address, html, 'Acme');
    const other = await t.open(name, address, 'form');
    await other.waitForTimeout(2500);
    t.check(name, Object.values(await values(other)).join(''), '');
    await other.close();
  }

  t.section('A page in the background');
  t.serve('https://jobs.lever.co/acme/behind/apply', FORM);
  const tab = await t.open('background', 'https://jobs.lever.co/acme/behind/apply', 'form');
  // Pages under test always count as visible; tell the extension otherwise, the way a tab behind another does
  await inPanel(tab, () => {
    window.isBehind = true;
    Object.defineProperty(document, 'visibilityState', { get: () => (window.isBehind ? 'hidden' : 'visible') });
  });
  await tab.waitForTimeout(2500);
  t.check('waits', (await values(tab)).first, '');
  await inPanel(tab, () => {
    window.isBehind = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await until(async () => (await values(tab)).first === 'Ada', { timeout: 5000 });
  t.check('until you look at it', (await values(tab)).first, 'Ada');
};
