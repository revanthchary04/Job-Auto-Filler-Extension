/**
 * Shared set-up for the end-to-end tests: loads the unpacked extension into Chromium / Chrome for
 * Testing with a test profile, and answers the job sites' addresses with mock pages.
 *
 * The mocks are answered inside the browser at the sites' real https:// addresses, and every
 * other address is blocked, so the tests never reach a real job site.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright-core');

const { INCLUDE } = require('../../scripts/package');

const ROOT = path.join(__dirname, '..', '..');
const MOCK_DIR = path.join(__dirname, 'mock-workday');
const GREENHOUSE_DIR = path.join(__dirname, 'greenhouse');
const HOSTS = Object.freeze({
  workday: 'acme.wd5.myworkdayjobs.com',
  lever: 'jobs.lever.co',
  yello: 'eyglobal.yello.co',
  modern: 'jobs.ashbyhq.com',
  greenhouse: 'job-boards.greenhouse.io',
  tricky: 'bharat.zohorecruit.in',
  oracle: 'careers.oracle.com'
});
const WORKDAY_APPLY = `https://${HOSTS.workday}/en-US/External/job/Austin-TX/Software-Engineer_JR123/apply/applyManually`;

// ─── Test data ───────────────────────────────────────────────────

const PROFILE = {
  id: 'profile_e2e',
  label: 'E2E Profile',
  isDefault: true,
  schemaVersion: 4,
  personal: {
    firstName: 'Ada', middleName: '', lastName: 'Lovelace', fullName: '',
    email: 'ada@example.com', phone: '+1 (555) 123-4567', phoneType: 'Mobile', phoneCountryCode: '+1',
    address: '12 Analytical Way', address2: '', city: 'Austin', state: 'CA', zipCode: '78701', country: 'USA',
    linkedIn: 'https://linkedin.com/in/ada', github: '', portfolio: '', websites: ['https://ada.dev']
  },
  application: { referralSource: 'LinkedIn', previouslyEmployed: 'No' },
  answers: [
    { question: 'authorized to work', answer: 'Yes' },
    { question: 'require sponsorship', answer: 'No' }
  ],
  // Common questions answered once in Settings (utils/faq.js)
  faq: { disability: 'No', majorIllness: 'No', noticePeriod: '30 days', preferredLocation: 'Hyderabad, Pune', pronouns: 'She/her', coverLetter: 'Dear hiring team, I would love to build with you.' },
  workExperience: [
    { company: 'Analytical Engines', jobTitle: 'Staff Engineer', location: 'Austin, TX', isCurrent: true, startDate: '2021-03', endDate: '', bullets: ['Led the engine team', 'Shipped v2'] },
    { company: 'Difference Labs', jobTitle: 'Software Engineer', location: 'Remote', isCurrent: false, startDate: 'Jun 2018', endDate: '15-02-2021', bullets: ['Built tools'] }
  ],
  education: [
    { institution: 'Stanford University', degree: "Master's", fieldOfStudy: 'Computer Science', startYear: '2016', endYear: '05/2018', gpa: '3.9', location: '' }
  ],
  skills: ['Python', 'JavaScript', 'SQL', 'CSS', 'Rust'],
  certifications: [],
  languages: [],
  resume: { defaultId: '', fileName: '', fileData: '', uploadedAt: '' }
};

// "%PDF-1.4 test" — enough to be a file
const RESUME_BASE64 = Buffer.from('%PDF-1.4\n% OriginFill e2e résumé\n').toString('base64');

// ─── Browser ─────────────────────────────────────────────────────

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cacheDirs = [
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')
  ];
  const candidates = [
    'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
    'chrome-linux64/chrome',
    'chrome-linux/chrome',
    'chrome-win64/chrome.exe',
    'chrome-win/chrome.exe'
  ];
  for (const dir of cacheDirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    const builds = fs.readdirSync(dir).filter(d => /^chromium-\d+$/.test(d)).sort().reverse();
    for (const build of builds) {
      for (const rel of candidates) {
        const full = path.join(dir, build, rel);
        if (fs.existsSync(full)) return full;
      }
    }
  }
  throw new Error('No Chromium found. Run `npx playwright install chromium` or set CHROME_PATH.');
}

/** The Greenhouse mock with React and the real react-select, bundled in memory. */
let greenhouseBundle = null;
function bundleGreenhouse() {
  greenhouseBundle = greenhouseBundle || require('esbuild').build({
    entryPoints: [path.join(GREENHOUSE_DIR, 'app.jsx')],
    bundle: true,
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'error'
  }).then(result => result.outputFiles[0].text);
  return greenhouseBundle;
}

/**
 * Answer the job sites' addresses with the mock pages. (A local http server won't do: Chrome
 * only talks https to several of these hosts.)
 * @param {Map<string, string>} extraPages - HTML by address (without query), added by a test
 */
async function serveMocks(context, extraPages) {
  // React 18 ships UMD builds (not in its package "exports", so resolve the package folder)
  const pkgDir = (name) => path.dirname(require.resolve(`${name}/package.json`));
  const vendor = {
    '/vendor/react.js': path.join(pkgDir('react'), 'umd', 'react.development.js'),
    '/vendor/react-dom.js': path.join(pkgDir('react-dom'), 'umd', 'react-dom.development.js'),
    '/vendor/jquery.js': path.join(pkgDir('jquery'), 'dist', 'jquery.js'),
    '/vendor/select2.js': path.join(pkgDir('select2'), 'dist', 'js', 'select2.js'),
    '/vendor/select2.css': path.join(pkgDir('select2'), 'dist', 'css', 'select2.css')
  };
  // Option lists the Yello mock's Select2 boxes fetch as you type
  const OPTION_LISTS = {
    schools: ['IIT Bombay', 'Massachusetts Institute of Technology', 'Other', 'Stanford University', 'University of Washington'],
    majors: ['Computer Science', 'Electrical Engineering', 'Mathematics', 'Other'],
    countries: ['Canada', 'India', 'United Kingdom', 'United States of America'],
    cities: ['Bengaluru', 'Hyderabad', 'Pune']
  };
  const PAGES = {
    [HOSTS.workday]: path.join(MOCK_DIR, 'index.html'),
    [HOSTS.lever]: path.join(__dirname, 'generic-form.html'),
    [HOSTS.yello]: path.join(__dirname, 'yello-form.html'),
    [HOSTS.modern]: path.join(__dirname, 'modern-form.html'),
    [HOSTS.greenhouse]: path.join(GREENHOUSE_DIR, 'index.html'),
    [HOSTS.tricky]: path.join(__dirname, 'tricky-form.html'),
    [HOSTS.oracle]: path.join(__dirname, 'oracle-form.html')
  };

  await context.route(url => /^https?:$/.test(url.protocol), async (route) => {
    const url = new URL(route.request().url());
    const send = (body, contentType) => route.fulfill({ body, contentType: `${contentType}; charset=utf-8` }).catch(() => {});
    const extra = extraPages.get(url.origin + url.pathname);
    if (extra !== undefined) return send(extra, 'text/html');
    if (!PAGES[url.hostname]) return route.abort();

    if (vendor[url.pathname]) return send(fs.readFileSync(vendor[url.pathname]), url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript');
    if (url.pathname === '/api/options') {
      const list = OPTION_LISTS[url.searchParams.get('list')] || [];
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const results = list.map((text, i) => ({ id: String(100 + i), text })).filter(o => o.text.toLowerCase().includes(q));
      await new Promise(r => setTimeout(r, 300)); // Network delay
      return send(JSON.stringify({ results }), 'application/json');
    }
    if (url.pathname === '/greenhouse.js') return send(await bundleGreenhouse(), 'text/javascript');
    if (url.pathname === '/app.js') return send(fs.readFileSync(path.join(MOCK_DIR, 'app.js')), 'text/javascript');
    return send(fs.readFileSync(PAGES[url.hostname]), 'text/html');
  });
}

// ─── The in-page panel ───────────────────────────────────────────

const until = async (condition, { timeout = 15000, interval = 60 } = {}) => {
  const end = Date.now() + timeout;
  for (;;) {
    const result = await condition();
    if (result) return result;
    if (Date.now() > end) return null;
    await new Promise(r => setTimeout(r, interval));
  }
};

const sessions = new WeakMap();

/** DevTools connection to a page, or to a frame of its own process. */
async function connect(target) {
  const page = target.page ? target.page() : target;
  const context = page.context();
  const session = await context.newCDPSession(target).catch(() => context.newCDPSession(page)); // Frames can share the page's
  const worlds = new Map();
  session.on('Runtime.executionContextCreated', ({ context: world }) => worlds.set(world.id, world));
  session.on('Runtime.executionContextDestroyed', ({ executionContextId }) => worlds.delete(executionContextId));
  session.on('Runtime.executionContextsCleared', () => worlds.clear());
  await session.send('Runtime.enable');
  const { frameTree } = await session.send('Page.getFrameTree');
  const all = (node) => [node.frame, ...(node.childFrames || []).flatMap(all)];
  const frame = target === page ? frameTree.frame : all(frameTree).find(f => f.url === target.url()) || frameTree.frame;
  return { session, worlds, frameId: frame.id };
}

/**
 * Run a function where the extension's content scripts live. Only they can look into the
 * panel: it is closed to the page's own scripts. `$` finds an element in it.
 * @param {Page|Frame} target
 * @param {($: (selector: string) => Element|null, arg: any) => any} fn
 */
async function inPanel(target, fn, arg = null) {
  if (!sessions.has(target)) sessions.set(target, await connect(target));
  const { session, worlds, frameId } = sessions.get(target);
  const world = [...worlds.values()].reverse().find(w => /^chrome-extension:/.test(w.origin) && w.auxData.frameId === frameId);
  if (!world) return null;
  const expression = `(${fn})((selector) => {
    const host = document.querySelector('#originfill-panel-host');
    const root = host && chrome.dom && chrome.dom.openOrClosedShadowRoot(host); // No chrome.dom once the extension is reloaded
    return root ? root.querySelector(selector) : null;
  }, ${JSON.stringify(arg)})`;
  const { result, exceptionDetails } = await session.send('Runtime.evaluate', { contextId: world.id, expression, returnByValue: true, awaitPromise: true })
    .catch(() => ({ result: { value: null } })); // Navigated away
  if (exceptionDetails) {
    const message = exceptionDetails.exception?.description || exceptionDetails.text;
    if (/context invalidated/i.test(message)) return null; // The extension was reloaded; its new copy isn't there yet
    throw new Error(message);
  }
  return result.value ?? null;
}

/** Everything the panel says, read from outside: works for a copy whose extension is gone. */
async function orphanText(target) {
  const { session } = sessions.get(target);
  const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
  const inside = (node) => [...(node.shadowRoots || []), ...(node.children || []), ...(node.contentDocument ? [node.contentDocument] : [])];
  const find = (node) => ((node.attributes || []).includes('originfill-panel-host') ? node : inside(node).reduce((hit, child) => hit || find(child), null));
  const textOf = (node) => (node.nodeName === 'STYLE' ? '' : node.nodeType === 3 ? node.nodeValue : inside(node).map(textOf).join(' '));
  const host = find(root);
  return host ? textOf(host).replace(/\s+/g, ' ').trim() : null;
}

const panelText = (target, selector) => inPanel(target, ($, sel) => ($(sel) ? $(sel).textContent.trim() : null), selector);

/** Whether a person can see (and hit) a part of the panel: drawn, on screen, on top. */
const panelVisible = async (target, selector = '#pill') => !!(await inPanel(target, ($, sel) => {
  const el = $(sel);
  if (!el || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  const { left, top, width, height } = el.getBoundingClientRect();
  return width > 0 && document.elementFromPoint(left + width / 2, top + height / 2)?.id === 'originfill-panel-host';
}, selector));

/** Click a part of the panel with the mouse. */
async function clickPanel(target, selector) {
  const middle = await until(() => inPanel(target, ($, sel) => {
    const el = $(sel);
    if (!el || !el.checkVisibility()) return null;
    el.scrollIntoView({ block: 'nearest' });
    const { left, top, width, height } = el.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  }, selector));
  if (!middle) throw new Error(`Not in the panel: ${selector}`);
  const page = target.page ? target.page() : target;
  const frame = target.page ? await (await target.frameElement()).boundingBox() : { x: 0, y: 0 };
  await page.mouse.click(frame.x + middle.x, frame.y + middle.y);
}

const waitForPanel = (target, selector, text, timeout) => until(async () => {
  const found = await panelText(target, selector);
  return found !== null && text.test(found);
}, { timeout });

/** Click the in-page Autofill button and wait for the result card. */
async function autofill(page, sw) {
  await until(async () => await panelVisible(page) && /^(Autofill|Upload)/.test(await panelText(page, '#pillText')));
  const before = Date.now();
  await inPanel(page, ($) => { $('#pillText').textContent = ''; });
  await clickPanel(page, '#pill');
  await waitForPanel(page, '#pillText', /^Autofill again$/, 120000);
  return lastReport(sw, before);
}

/** The full report, as the background keeps it per tab. */
async function lastReport(sw, since = 0) {
  return sw.evaluate(async (from) => {
    const all = await chrome.storage.session.get(null);
    return Object.entries(all)
      .filter(([k, v]) => k.startsWith('lastReport_') && Date.parse(v.timestamp) >= from - 1000)
      .map(([, v]) => v)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0] || null;
  }, since);
}

function rowsWith(report, status) {
  return (report?.results || []).filter(r => r.status === status).map(r => r.field);
}

const state = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__mockState)));

/**
 * A copy of what the package holds. Opening the popup from the toolbar lets OriginFill into any
 * page; a test can't press the toolbar, so its copy may enter these sites as well.
 */
function copyExtension(dir, sites) {
  INCLUDE.forEach(item => fs.cpSync(path.join(ROOT, item), path.join(dir, item), { recursive: true }));
  const file = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.host_permissions.push(...sites);
  fs.writeFileSync(file, JSON.stringify(manifest));
}

/**
 * Start a browser with the extension, the test profile and a résumé.
 *
 * @param {(line: string) => void} log
 * @param {{ sites?: string[] }} [options] - sites: more places the extension may enter
 * @returns {Promise<Object>} What a test part works with: `check`, `section`, `open`, `sw`, …
 */
async function start(log, { sites = ['*://*.acme-careers.com/*'] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'originfill-e2e-'));
  const [userDataDir, extensionDir] = [path.join(dir, 'user'), path.join(dir, 'extension')];
  copyExtension(extensionDir, sites);
  const context = await chromium.launchPersistentContext(userDataDir, {
    executablePath: findChrome(),
    headless: !process.env.HEADED,
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`]
  });
  context.setDefaultTimeout(8000); // The mocks answer at once: a longer wait is a failure
  const extraPages = new Map();
  await serveMocks(context, extraPages);

  const results = { passed: 0, failed: [] };
  const pageErrors = [];

  const check = (name, actual, expected) => {
    if (JSON.stringify(actual) === JSON.stringify(expected)) {
      results.passed++;
      log(`  ✓ ${name}`);
    } else {
      results.failed.push(name);
      log(`  ✗ ${name}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`);
    }
  };

  /** A new page whose errors count as failures. */
  const open = async (label, url, ready) => {
    const page = await context.newPage();
    if (process.env.DEBUG) page.on('console', m => { if (/OriginFill/.test(m.text())) log(`    [${label}] ${m.text().replace(/%c/g, '')}`); });
    page.on('pageerror', e => pageErrors.push(`${label}: ${e.message}`));
    page.on('console', m => {
      if (m.type() === 'error' && /OriginFill|chrome-extension/.test(m.text())) pageErrors.push(`${label}: ${m.text()}`);
    });
    if (url) await page.goto(url);
    if (ready) await page.waitForSelector(ready);
    return page;
  };

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extensionId = new URL(sw.url()).host;
  // Onboarding opens Settings on install
  for (let i = 0; i < 40 && !context.pages().some(p => p.url().includes('/settings/settings.html')); i++) await new Promise(r => setTimeout(r, 100));
  const onboarded = context.pages().some(p => p.url().includes('/settings/settings.html'));
  // It stores an empty first profile, which must not land on top of the test's own
  const isSetUp = () => sw.evaluate(async () => (await chrome.storage.local.get('originfill_first_run')).originfill_first_run === false);
  for (let i = 0; onboarded && i < 80 && !(await isSetUp()); i++) await new Promise(r => setTimeout(r, 100));

  const useProfile = (profile) => sw.evaluate(async (p) => { await chrome.storage.local.set({ originfill_profiles: [p] }); }, profile);
  const useSettings = (changes) => sw.evaluate(async (c) => {
    const { originfill_settings: current } = await chrome.storage.local.get('originfill_settings');
    await chrome.storage.local.set({ originfill_settings: { ...current, ...c } });
  }, changes);

  await sw.evaluate(async ({ profile, debug }) => {
    await chrome.storage.local.set({
      originfill_profiles: [profile],
      originfill_settings: {
        activeProfileId: profile.id, autoFillOnDetect: false, showFloatingButton: true,
        overwriteExisting: true, showNotifications: true, recoveryEnabled: true, fillDelay: 0, theme: 'system',
        debugLogging: debug
      }
    });
  }, { profile: PROFILE, debug: !!process.env.DEBUG });

  const settingsUrl = `chrome-extension://${extensionId}/settings/settings.html`;
  const settings = await open('settings', `${settingsUrl}#resume`);
  await settings.waitForFunction(() => typeof OriginFillStore !== 'undefined');
  await settings.evaluate(async ({ profileId, data }) => {
    await OriginFillStore.saveResume(profileId, {
      id: 'resume_e2e', label: 'Main', fileName: 'Ada_Lovelace_Resume.pdf', mimeType: 'application/pdf',
      fileData: data, uploadedAt: new Date().toISOString()
    });
  }, { profileId: PROFILE.id, data: RESUME_BASE64 });

  return {
    context, sw, extensionId, extensionDir, onboarded, settings, settingsUrl,
    check, open, results, useProfile, useSettings,
    section: (title) => log(`\n${title}`),
    /** Put a page at an address (`body` or a whole document). */
    serve: (address, html, title = 'Apply — Acme Careers') => extraPages.set(address, /<html/i.test(html) ? html
      : `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${html}</body></html>`),
    /** The popup, as if it was opened on a page's tab. */
    async popup(page) {
      const address = page.url();
      const tab = await sw.evaluate(async (url) => (await chrome.tabs.query({})).filter(t => t.url === url).pop(), address);
      const popup = await open('popup');
      await popup.addInitScript((active) => {
        const query = chrome.tabs.query.bind(chrome.tabs);
        chrome.tabs.query = (info) => (info && info.active ? Promise.resolve([active]) : query(info));
      }, tab);
      await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
      return popup;
    },
    autofill: (page) => autofill(page, sw),
    /** Reload the extension, as after an update. */
    async reloadExtension() {
      // Without developer mode, Chrome switches an unpacked extension off instead
      const page = await context.newPage();
      await page.goto('chrome://extensions');
      await page.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
      await page.close();
      const restarted = context.waitForEvent('serviceworker', { timeout: 10000 });
      await sw.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 50); });
      this.sw = sw = await restarted;
    },
    async finish() {
      log('');
      check('no extension errors on any page', pageErrors, []);
      await context.close();
      fs.rmSync(dir, { recursive: true, force: true });
      return results;
    }
  };
}

module.exports = { HOSTS, WORKDAY_APPLY, PROFILE, findChrome, copyExtension, start, until, inPanel, orphanText, panelText, panelVisible, clickPanel, waitForPanel, lastReport, rowsWith, state };
