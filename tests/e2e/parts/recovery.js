/** Getting typed answers back: whose they are, what is never saved, and when they go */
'use strict';

const { panelText, panelVisible, clickPanel, waitForPanel, until } = require('../harness');

const JOB = 'https://jobs.lever.co/acme/1b2c3d4e-0000-4000-8000-000000000001/apply';
const FORM = `<h1>Apply to Acme</h1><form onsubmit="return false">
  <label>First name <input name="first"></label><label>Last name <input name="last"></label><label>Email <input type="email" name="email"></label>
  <label>Why Acme? <textarea name="why"></textarea></label>
  <label>Notice <select name="notice"><option value=""></option><option value="1m">1 month</option></select></label>
  <label><input type="radio" name="visa" value="y"> Yes</label><label><input type="radio" name="visa" value="n"> No</label>
  <label>Card number <input name="card"></label><label>PIN code <input name="pin"></label><label>Enter OTP <input name="q7"></label></form>`;

module.exports = async (t) => {
  const copyFor = (url) => t.sw.evaluate(async (u) => { const c = await OriginFillRecovery.find({ url: u }); return c ? Object.keys(c.savedFields).sort() : null; }, url);
  const type = async (page) => {
    await page.fill('[name=first]', 'Grace');
    await page.fill('[name=last]', 'Hopper');
    await page.fill('[name=why]', 'Compilers.');
    await page.selectOption('[name=notice]', '1m');
    await page.check('[name=visa][value=n]');
    await page.fill('[name=card]', '4111111111111111');
    await page.fill('[name=pin]', '500001');
    await page.fill('[name=q7]', '998877');
    await page.waitForTimeout(1800);
  };
  const values = (page) => page.evaluate(() => [...document.querySelectorAll('input:not([type=radio]), select, textarea')].map(i => i.value).concat(document.querySelector('[name=visa]:checked')?.value || ''));
  const offered = (page, timeout = 3000) => waitForPanel(page, '#restore', /./, timeout);

  t.section('Saved as you type');
  t.serve(JOB, FORM);
  const page = await t.open('job', JOB, 'form');
  await page.waitForTimeout(1200);
  await type(page);
  const SAVED = ['name:first', 'name:last', 'name:notice', 'name:pin', 'name:visa', 'name:why'];
  t.check('the answers, without card number and one-time code', await copyFor(JOB), SAVED);
  const raw = await t.sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get('originfill_session_recovery')));
  t.check('encrypted', [raw.includes('Compilers'), raw.includes('lever.co')], [false, false]);
  t.check('no offer while everything is on the page', await panelText(page, '#restore'), null);

  t.section('After the page is lost');
  await page.reload();
  t.check('offers them', !!(await offered(page, 6000)), true);
  t.check('says how many', /saved 6 answers/.test(await panelText(page, '.card')), true);
  await clickPanel(page, '#restore');
  await waitForPanel(page, '#pillText', /^Autofill again$/);
  t.check('puts them back', await values(page), ['Grace', 'Hopper', '', 'Compilers.', '1m', '', '500001', '', 'n']);

  t.section('Another application on the same site');
  const other = JOB.replace('acme/1b2c3d4e', 'globex/9b2c3d4e');
  t.serve(other, FORM);
  const globex = await t.open('other', other, 'form');
  t.check('never gets these answers', await offered(globex), null);
  await globex.close();

  t.section('Signing in again');
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<div role="alert" id="w">Your session will expire in 2 minutes. Stay signed in?</div>'); });
  await page.waitForTimeout(1800);
  const timedOut = () => t.sw.evaluate(async (u) => (await OriginFillRecovery.find({ url: u })).timedOut, JOB);
  t.check('a warning isn\'t a sign-out', await timedOut(), false);
  await page.evaluate(() => { document.getElementById('w').textContent = 'Your session has expired. Please sign in again.'; });
  await until(timedOut, { timeout: 5000 });
  t.check('"Your session has expired" is', await timedOut(), true);
  t.serve(JOB, '<h1>Sign in</h1><form><label>First name <input name="first"></label><label>Email <input type="email" name="email"></label><label>Phone <input type="tel" name="p"></label><label>Password <input type="password" name="pw"></label></form>');
  await page.reload();
  await page.waitForTimeout(800);
  await page.fill('[name=first]', 'Someone');
  await page.fill('[name=email]', 'someone@example.com');
  await page.waitForTimeout(1800);
  t.check('what is typed to sign in isn\'t saved', await copyFor(JOB), SAVED);
  t.check('nor are answers offered there', await panelText(page, '#restore'), null);
  t.serve(JOB, FORM);
  await page.reload();
  t.check('back in, they are', !!(await offered(page, 6000)), true);
  await clickPanel(page, '#dismiss');
  await until(async () => !await copyFor(JOB), { timeout: 3000 });
  t.check('"Dismiss" forgets them', [await copyFor(JOB), await panelVisible(page, '#restore')], [null, false]);

  t.section('When they go');
  await type(page);
  t.check('(saved again)', await copyFor(JOB), SAVED);
  await page.evaluate(() => { document.body.innerHTML = '<h1>Thank you for applying!</h1><p>We\'ll be in touch.</p>'; });
  await until(async () => !await copyFor(JOB), { timeout: 5000 });
  t.check('the application was sent', await copyFor(JOB), null);

  await page.reload();
  await page.waitForTimeout(1000);
  await type(page);
  await t.useSettings({ recoveryEnabled: false });
  await until(async () => !await copyFor(JOB), { timeout: 3000 });
  await page.fill('[name=first]', 'Again');
  await page.waitForTimeout(1800);
  t.check('recovery is switched off: they are gone, and nothing new is saved', await copyFor(JOB), null);
  await t.useSettings({ recoveryEnabled: true });
  await page.waitForTimeout(300);
  await page.fill('[name=first]', 'Once more');
  await page.waitForTimeout(1800);
  t.check('switched on again: saving goes on, without reloading the page', !!(await copyFor(JOB)), true);

  t.section('A form that opens with "Thank you"');
  const thanks = 'https://jobs.lever.co/acme/7b2c3d4e-0000-4000-8000-000000000007/apply';
  t.serve(thanks, FORM.replace('Apply to Acme', 'Thank you for applying to Acme! Tell us about you'));
  const form = await t.open('thanks', thanks, 'form');
  await form.waitForTimeout(1200);
  await type(form);
  t.check('still saves', await copyFor(thanks), SAVED);

  t.section('Boxes inside web components');
  const shadow = 'https://careers.smartrecruiters.com/Acme/12345';
  t.serve(shadow, `<h1>Apply</h1><x-form></x-form><script>
    const root = document.querySelector('x-form').attachShadow({ mode: 'open' });
    root.innerHTML = '<label for="a">First name</label><input id="a"><label for="b">Last name</label><input id="b"><label for="c">Email</label><input id="c" type="email"><label for="d">Phone</label><input id="d" type="tel">';
  </script>`);
  const sr = await t.open('shadow', shadow, 'x-form');
  await sr.waitForTimeout(1200);
  await sr.locator('#a').fill('Grace');
  await sr.locator('#b').fill('Hopper');
  await sr.waitForTimeout(1800);
  await sr.reload();
  const again = await offered(sr, 6000);
  t.check('are offered too', !!again, true);
  if (again) {
    await clickPanel(sr, '#restore');
    await waitForPanel(sr, '#pillText', /^Autofill again$/);
    t.check('and put back', [await sr.locator('#a').inputValue(), await sr.locator('#b').inputValue()], ['Grace', 'Hopper']);
  }
};
