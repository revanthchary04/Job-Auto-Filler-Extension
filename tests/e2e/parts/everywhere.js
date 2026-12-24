/** Sites OriginFill doesn't know: "Use on every website", and filling from the popup */
'use strict';

const { inPanel, panelVisible, waitForPanel, until } = require('../harness');

const box = (label, type = 'text', name = `q${label.length}`) => `<div><span>${label}</span><div><input type="${type}" name="${name}"></div></div>`;
const values = (page) => page.evaluate(() => [...document.querySelectorAll('input')].map(i => i.value));

module.exports = async (t) => {
  const form = 'https://www.example-company.com/join-us/engineer';
  t.serve(form, `<h1>Join us</h1><form>${box('Full name')}${box('Email address')}${box('Phone')}${box('City')}</form>`, 'Engineer — careers');

  t.section('A site OriginFill doesn\'t know');
  const page = await t.open('company', form, 'form');
  await page.waitForTimeout(1500);
  t.check('nothing of OriginFill is there', await page.locator('#originfill-panel-host').count(), 0);

  await page.bringToFront();
  const popup = await t.popup(page);
  await popup.waitForSelector('#stateDetected:not([hidden])', { timeout: 10000 }).catch(() => {});
  t.check('opening the popup finds the form', await popup.textContent('#badgeText'), 'Job form — field matching may vary');
  await popup.click('#fillAllBtn');
  await popup.waitForSelector('#stateComplete:not([hidden])', { timeout: 30000 }).catch(() => {});
  t.check('and fills it', await values(page), ['Ada Lovelace', 'ada@example.com', '+1 (555) 123-4567', 'Austin']);
  await popup.close();
  await page.close();

  t.section('"Fill this page anyway"');
  const odd = 'https://www.example-company.com/contact';
  t.serve(odd, `<h1>Contact</h1><form>${box('Full name')}${box('Message')}</form>`, 'Contact');
  const contact = await t.open('contact', odd, 'form');
  await contact.bringToFront();
  const second = await t.popup(contact);
  await second.waitForSelector('#stateNoForm:not([hidden])', { timeout: 10000 }).catch(() => {});
  t.check('a page that isn\'t an application', await second.isVisible('#detectDemandBtn'), true);
  t.check('has no button in it', await panelVisible(contact), false);
  await second.click('#detectDemandBtn');
  await second.waitForSelector('#stateComplete:not([hidden])', { timeout: 30000 }).catch(() => {});
  t.check('fills what it knows', await values(contact), ['Ada Lovelace', '']);
  await second.close();
  await contact.close();

  t.section('"Use on every website"');
  await t.useSettings({ runEverywhere: true, autoFillOnDetect: true });
  const registered = () => t.sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length);
  await until(async () => await registered() === 1, { timeout: 3000 });
  const again = await t.open('everywhere', form, 'form');
  await waitForPanel(again, '#pillText', /^Autofill again$/, 10000);
  t.check('the form is found by its labels, and filled', await values(again), ['Ada Lovelace', 'ada@example.com', '+1 (555) 123-4567', 'Austin']);

  const shop = 'https://www.example-shop.com/';
  t.serve(shop, `<h1>Shoes</h1><form action="/search"><input name="q" type="search"></form><form>${box('Email address', 'email')}<button>Subscribe</button></form><form><input name="qty"><input name="size"></form>`, 'Shoes');
  const other = await t.open('shop', shop, 'form');
  await other.waitForTimeout(1500);
  t.check('a shop is left alone', await inPanel(other, () => typeof window.__originfillSummary), 'undefined');
  await other.evaluate((html) => { history.pushState({}, '', '/careers/apply'); document.body.innerHTML = html; }, `<h1>Work with us</h1><form>${box('Full name')}${box('Email address')}${box('Phone')}</form>`);
  await waitForPanel(other, '#pillText', /^Autofill again$/, 10000);
  t.check('until an application comes up in it', (await values(other))[0], 'Ada Lovelace');

  await t.useSettings({ runEverywhere: false, autoFillOnDetect: false });
  await until(async () => await registered() === 0, { timeout: 3000 });
  t.check('switching it off stops it', await registered(), 0);
};
module.exports.options = { sites: ['*://*/*'] };
