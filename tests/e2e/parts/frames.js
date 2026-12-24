/** Applications embedded in a company's own page */
'use strict';

const { inPanel, orphanText, panelVisible, clickPanel, waitForPanel, until } = require('../harness');

const FORM = `<h2>Apply for this job</h2><form>
  <label>First name <input name="first"></label><label>Last name <input name="last"></label>
  <label>Email <input type="email" name="email"></label><label>Phone <input type="tel" name="phone"></label></form>`;
const NEWSLETTER = '<label>Email <input type="email" name="news"></label><label>Name <input name="newsName"></label>';
const EMBED = 'https://boards.greenhouse.io/embed/job_app';
const frameOf = (page) => until(() => page.frames().find(f => f.url().startsWith(EMBED)));
const first = (frame) => frame.evaluate(() => document.querySelector('[name=first]').value);

module.exports = async (t) => {
  t.serve(EMBED, FORM);

  t.section('A form in a frame, on a company\'s own site');
  const careers = 'https://www.acme-careers.com/jobs/12345';
  t.serve(careers, `<h1>Engineer</h1><p>About the job</p><iframe src="${EMBED}?for=acme&token=12345" width="800" height="500"></iframe><footer>${NEWSLETTER}</footer>`);
  const page = await t.open('careers', careers, 'iframe');
  const frame = await frameOf(page);
  await until(() => panelVisible(frame));
  t.check('the button is in the frame', await panelVisible(frame), true);
  t.check('and not in the page around it', await page.locator('#originfill-panel-host').count(), 0);

  const popup = await t.popup(page);
  await popup.waitForSelector('#stateDetected:not([hidden])', { timeout: 10000 }).catch(() => {});
  t.check('the popup finds the form in the frame', await popup.textContent('#badgeText'), 'Greenhouse detected');
  await popup.click('#fillAllBtn');
  await popup.waitForSelector('#stateComplete:not([hidden])', { timeout: 30000 }).catch(() => {});
  t.check('and fills it', [await popup.textContent('#completeTitle'), await first(frame)], ['Filled 4 fields', 'Ada']);
  t.check('the newsletter around it stays empty', await page.evaluate(() => [...document.querySelectorAll('footer input')].map(i => i.value)), ['', '']);
  await popup.close();
  const again = await t.popup(page);
  await again.waitForSelector('#fillSummary:not([hidden])', { timeout: 10000 }).catch(() => {});
  t.check('opening it again shows the last fill', await again.textContent('#fillSummaryText'), 'Last fill: 4 fields ✅');
  await again.close();
  await page.close();

  t.section('A frame as tall as the form');
  const tall = 'https://www.acme-careers.com/jobs/777';
  t.serve(tall, `<h1>Engineer</h1><iframe src="${EMBED}?for=acme&token=777" width="900" height="2600" style="border:0"></iframe>`);
  const long = await t.open('tall', tall, 'iframe');
  const tallFrame = await frameOf(long);
  await until(() => inPanel(tallFrame, ($) => !!$('#pill')));
  /** Where the button is on the screen, from the top of the window */
  const onScreen = async () => {
    const inFrame = await inPanel(tallFrame, ($) => $('#pill').getBoundingClientRect().bottom);
    return inFrame + (await (await tallFrame.frameElement()).boundingBox()).y;
  };
  await until(async () => { const y = await onScreen(); return y > 0 && y <= 900; }, { timeout: 4000 });
  let y = await onScreen();
  t.check('the button is on screen', y > 700 && y <= 900, true);
  await long.mouse.move(400, 400);
  await long.mouse.wheel(0, 900);
  await long.waitForTimeout(1500);
  y = await onScreen();
  t.check('and follows when scrolling', y > 700 && y <= 900, true);
  await clickPanel(tallFrame, '#pill');
  await waitForPanel(tallFrame, '#pillText', /^Autofill again$/, 20000);
  t.check('and works', await first(tallFrame), 'Ada');
  await long.close();

  t.section('Frames nobody can see');
  await t.useSettings({ autoFillOnDetect: true });
  const trap = 'https://www.acme-careers.com/jobs/666';
  t.serve(trap, `<h1>Engineer</h1><iframe src="${EMBED}?for=x&token=1" width="1" height="1"></iframe>
    <iframe src="${EMBED}?for=x&token=2" width="800" height="400" style="opacity:0"></iframe>
    <div style="position:relative"><iframe src="${EMBED}?for=x&token=3" width="800" height="300"></iframe><div style="position:absolute;inset:0;background:#fff">Nothing here</div></div>`);
  const hidden = await t.open('hidden frames', trap, 'iframe');
  await hidden.waitForTimeout(4000);
  t.check('are never filled by themselves', await Promise.all(hidden.frames().filter(f => f.url().startsWith(EMBED)).map(first)), ['', '', '']);
  await hidden.evaluate(() => { document.querySelectorAll('iframe')[2].nextElementSibling.remove(); });
  await until(async () => await first(hidden.frames().find(f => f.url().endsWith('token=3'))) === 'Ada', { timeout: 8000 });
  t.check('one that comes into view is', await Promise.all(hidden.frames().filter(f => f.url().startsWith(EMBED)).map(first)), ['', '', 'Ada']);
  await t.useSettings({ autoFillOnDetect: false });
  await hidden.close();

  t.section('Updating OriginFill while a form in a frame is open');
  const old = await t.open('old', careers, 'iframe');
  const oldFrame = await frameOf(old);
  await until(() => panelVisible(oldFrame));
  const pill = await inPanel(oldFrame, ($) => {
    const { left, top, width, height } = $('#pill').getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  });
  const frameAt = await (await oldFrame.frameElement()).boundingBox();
  await old.waitForTimeout(2000); // An old copy goes away at the next change of the page: let it settle
  await t.reloadExtension();
  await old.waitForTimeout(1500);
  // On a site of the company's own, Chrome lets OriginFill back in when its toolbar button is pressed
  const button = await until(async () => {
    const box = await oldFrame.evaluate(() => document.querySelectorAll('#originfill-panel-host').length);
    return { count: box };
  });
  t.check('never two buttons', button.count <= 1, true);
  await old.bringToFront();
  await old.mouse.click(frameAt.x + pill.x, frameAt.y + pill.y);
  const says = /OriginFill was updated.*Reload this page to use the new version here\./;
  await until(async () => says.test(await orphanText(oldFrame)), { timeout: 4000 });
  t.check('the old one says what to do, and fills nothing', [says.test(await orphanText(oldFrame)) || await orphanText(oldFrame), await first(oldFrame)], [true, '']);
  const reopened = await t.popup(old);
  await reopened.waitForSelector('#stateDetected:not([hidden])', { timeout: 10000 }).catch(() => {});
  await until(() => panelVisible(oldFrame));
  await clickPanel(oldFrame, '#pill');
  await waitForPanel(oldFrame, '#pillText', /^Autofill again$/, 20000);
  t.check('the popup starts it again there', [await first(oldFrame), await oldFrame.locator('#originfill-panel-host').count()], ['Ada', 1]);
};
