/** What the tests of the Settings page share */
'use strict';

/** Ways to use the Settings tab of a test. */
module.exports = async (t) => {
  // The tab that opened by itself on installing: "Open Settings" would go there
  for (const page of t.context.pages()) if (page !== t.settings && page.url().includes('settings.html')) await page.close();

  const S = t.settings;
  await S.waitForFunction(() => document.getElementById('personalFirstName').value === 'Ada');
  return {
    S,
    stored: () => S.evaluate(() => OriginFillStore.getActiveProfile()),
    async go(section) {
      await S.click(`[data-section="${section}"]`);
      await S.waitForSelector(`#section-${section}:not([hidden])`);
    },
    visible: () => S.evaluate(() => [...document.querySelectorAll('.settings__section')].filter(s => !s.hidden).map(s => s.id.slice(8))),
    /** The message at the bottom, once it says this. Each message counts once. */
    async toast(text) {
      await S.waitForFunction((wanted) => document.getElementById('toastText').textContent.includes(wanted), text, { timeout: 5000 }).catch(() => {});
      return S.evaluate(() => {
        const box = document.getElementById('toastText');
        const said = box.textContent;
        box.textContent = '';
        return said;
      });
    },
    unsaved: () => S.evaluate(() => [...document.querySelectorAll('.settings__nav-item--edited')].map(i => i.dataset.section)),
    async dialog() {
      await S.waitForSelector('#confirmDialog[open]', { timeout: 3000 }).catch(() => {});
      return S.textContent('#dialogTitle');
    },
    async confirm() {
      await S.waitForSelector('#confirmDialog[open]', { timeout: 3000 });
      await S.click('#dialogConfirmBtn');
    },
    /** Answer a common question as the report on a job page does. */
    onPage: (id, answer) => t.sw.evaluate(([i, a]) => saveFaqAnswer({ id: i, answer: a }), [id, answer])
  };
};
