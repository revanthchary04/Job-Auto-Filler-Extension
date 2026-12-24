/** The panel against the page around it: scripts that press it, hide it, or throw it away */
'use strict';

const { inPanel, panelText, panelVisible, clickPanel, waitForPanel, until } = require('../harness');

const FORM = `<h1>Apply to Acme</h1><form>
  <label>First name <input name="first"></label><label>Last name <input name="last"></label>
  <label>Email <input type="email" name="email"></label><label>Phone <input type="tel" name="phone"></label></form>`;
const filled = (page) => page.evaluate(() => document.querySelector('[name=first]').value);

module.exports = async (t) => {
  t.section('Scripts of the page and the panel');
  const url = 'https://jobs.lever.co/acme/panel/apply';
  t.serve(url, FORM);
  const page = await t.open('panel', url, 'form');
  await until(() => panelVisible(page));
  t.check('the page can\'t look inside', await page.evaluate(() => document.querySelector('#originfill-panel-host').shadowRoot), null);

  await page.evaluate(() => {
    const host = document.querySelector('#originfill-panel-host');
    host.click();
    const { right, bottom } = { right: innerWidth - 60, bottom: innerHeight - 40 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(type => host.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, clientX: right, clientY: bottom })));
    host.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  // The strongest a script could do: a click on the button itself
  await inPanel(page, ($) => $('#pill').click());
  await page.waitForTimeout(1200);
  t.check('a script can\'t press the button', await filled(page), '');

  await page.addStyleTag({ content: '#originfill-panel-host, #originfill-panel-host * { opacity: 0 !important; display: none !important; transform: scale(9) !important; }' });
  t.check('the page\'s styles can\'t hide or change it', await panelVisible(page), true);

  await page.evaluate(() => { document.body.style.opacity = '0.01'; });
  await clickPanel(page, '#pill');
  await page.waitForTimeout(1000);
  t.check('a click on a see-through panel does nothing', await filled(page), '');
  await page.evaluate(() => { document.body.style.opacity = ''; });

  t.section('Hiding and coming back');
  await clickPanel(page, '#hide');
  await page.waitForTimeout(300);
  t.check('✕ hides it', await panelVisible(page), false);
  await page.evaluate(() => { document.querySelector('form').insertAdjacentHTML('beforeend', '<label>City <input name="city"></label>'); });
  await page.waitForTimeout(1200);
  t.check('and it stays hidden on this page', await panelVisible(page), false);
  await page.evaluate(() => history.pushState({}, '', '/acme/panel/apply/step-2'));
  await page.evaluate(() => { document.querySelector('h1').textContent = 'Step 2'; });
  await until(() => panelVisible(page), { timeout: 5000 });
  t.check('the next page has it again', await panelVisible(page), true);

  await page.evaluate((html) => { document.body = document.createElement('body'); document.body.innerHTML = html; }, FORM);
  await until(() => panelVisible(page), { timeout: 5000 });
  t.check('it comes back when the page replaces its whole body', [await panelVisible(page), await page.locator('#originfill-panel-host').count()], [true, 1]);
  await t.autofill(page);
  t.check('and still works', await filled(page), 'Ada');
  t.check('the report opens', await panelVisible(page, '.card'), true);
  await clickPanel(page, '#done');
  await page.waitForTimeout(200);
  t.check('"Done" closes it', await panelVisible(page, '.card'), false);

  t.section('A page that never stops changing');
  const busy = 'https://jobs.lever.co/acme/busy/apply';
  t.serve(busy, `${FORM}<p id="clock"></p><script>setInterval(() => { document.getElementById('clock').innerHTML = '<b>' + Date.now() + '</b>'; }, 40);</script>`);
  const ticking = await t.open('busy', busy, 'form');
  await until(() => panelVisible(ticking), { timeout: 5000 });
  await ticking.evaluate(() => { history.pushState({}, '', '/acme/busy/thanks'); document.querySelector('form').remove(); });
  await until(async () => !await panelVisible(ticking), { timeout: 5000 });
  t.check('is still followed', await panelVisible(ticking), false);

  t.section('Where the button doesn\'t belong');
  const pages = {
    'a job search on a job site': ['https://jobs.lever.co/acme', '<form action="/search"><input name="keyword" placeholder="Job title"><input name="location" placeholder="Location"><select name="team"><option>All teams</option></select><button>Search</button></form><a href="#">Engineer</a>'],
    'a sign-up for job alerts': ['https://boards.greenhouse.io/acme', '<footer><form><label>Email <input type="email" name="email"></label><label>First name <input name="fn"></label><label>Phone <input type="tel"></label></form></footer>']
  };
  for (const [name, [address, html]] of Object.entries(pages)) {
    t.serve(address, html, 'Jobs at Acme');
    const other = await t.open(name, address, 'form');
    await other.waitForTimeout(1500);
    t.check(name, await panelVisible(other), false);
    await other.close();
  }

  t.section('Updating OriginFill while an application is open');
  await page.bringToFront();
  await t.reloadExtension();
  await until(() => panelVisible(page), { timeout: 10000 });
  await page.evaluate(() => { document.querySelector('form').insertAdjacentHTML('beforeend', '<label>Zip <input name="zip"></label>'); });
  await page.waitForTimeout(2000);
  t.check('one panel, not two', await page.locator('#originfill-panel-host').count(), 1);
  await page.evaluate(() => { document.querySelector('[name=first]').value = ''; });
  await clickPanel(page, '#pill');
  await waitForPanel(page, '#pillText', /^Autofill again$/, 20000);
  t.check('and it works', [await filled(page), await panelText(page, '#pillText')], ['Ada', 'Autofill again']);
};
