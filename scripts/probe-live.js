/**
 * Live coverage check: opens one real, currently open job application per platform and asks
 * OriginFill what it WOULD fill there (a dry run). Read-only: it types, clicks, uploads and
 * submits nothing, so no data reaches any employer.
 *
 *   npm run probe                    all platforms
 *   npm run probe -- ashby lever     some of them
 *   HEADED=1 npm run probe           watch it
 *
 * Results: per-field lines on stdout and a JSON file (path printed at the end).
 * Needs network access, playwright-core and a Chromium build (see tests/e2e/run.js).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..');

// A made-up applicant: what a filled-in profile looks like
const PROFILE = {
  id: 'profile_probe', label: 'Probe', isDefault: true, schemaVersion: 4,
  personal: {
    firstName: 'Asha', middleName: '', lastName: 'Verma', fullName: '', preferredName: '',
    email: 'asha.verma@example.com', phone: '+91 98765 43210', phoneType: 'Mobile', phoneCountryCode: '+91',
    address: '12 MG Road', address2: '', city: 'Hyderabad', state: 'Telangana', zipCode: '500001', country: 'India',
    linkedIn: 'https://www.linkedin.com/in/asha-verma', github: 'https://github.com/ashaverma', portfolio: 'https://asha.dev',
    websites: ['https://asha.dev']
  },
  application: { referralSource: 'LinkedIn', previouslyEmployed: 'No' },
  answers: [],
  faq: {
    requireSponsorship: 'Yes', authorizedToWork: 'No', over18: 'Yes', willingToRelocate: 'Yes', willingToTravel: 'Yes',
    shifts: 'Yes', onsite: 'Yes', noticePeriod: '30 days', currentSalary: '12 LPA', expectedSalary: '18 LPA',
    relativesAtCompany: 'No', criminalRecord: 'No', nonCompete: 'No', appliedBefore: 'No', backgroundCheck: 'Yes',
    accommodation: 'No', disability: 'No', majorIllness: 'No', veteran: 'I am not a veteran', gender: 'Female',
    hispanic: 'No', ethnicity: 'Asian', consent: 'Yes', citizenship: 'Indian', preferredLocation: 'Hyderabad, Bengaluru'
  },
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', location: 'Hyderabad, India', isCurrent: true, startDate: '2022-07', endDate: '', bullets: ['Built data tools'] },
    { company: 'Analytica', jobTitle: 'Intern', location: 'Bengaluru, India', isCurrent: false, startDate: '2021-01', endDate: '2021-06', bullets: ['Dashboards'] }
  ],
  education: [
    { institution: 'Osmania University', degree: 'B.Tech', fieldOfStudy: 'Computer Science', startYear: '2018', endYear: '05/2022', gpa: '8.6', location: 'Hyderabad' }
  ],
  skills: ['Python', 'JavaScript', 'SQL', 'React'],
  certifications: [], languages: [],
  resume: { defaultId: '', fileName: '', fileData: '', uploadedAt: '' }
};

// ─── Finding a live application per platform (public job-board APIs) ───

const getJson = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
};
const getText = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.text();
};
const firstOf = async (names, find) => {
  for (const name of names) {
    try {
      const url = await find(name);
      if (url) return url;
    } catch (e) { /* try the next company */ }
  }
  return null;
};

const PLATFORMS = {
  greenhouse: () => firstOf(['figma', 'discord', 'gitlab', 'airbnb', 'dropbox', 'cloudflare', 'reddit'], async (token) => {
    const { jobs } = await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs`);
    return jobs && jobs[0] ? `https://job-boards.greenhouse.io/${token}/jobs/${jobs[0].id}` : null;
  }),
  lever: () => firstOf(['spotify', 'palantir', 'plaid', 'attentive', 'zoox', 'netlify'], async (company) => {
    const postings = await getJson(`https://api.lever.co/v0/postings/${company}?mode=json&limit=1`);
    return postings[0] && postings[0].applyUrl;
  }),
  ashby: () => firstOf(['openai', 'ramp', 'linear', 'notion', 'deel', 'vercel'], async (board) => {
    const { jobs } = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${board}`);
    const job = jobs && jobs[0];
    return job ? (job.applyUrl || `${job.jobUrl}/application`) : null;
  }),
  smartrecruiters: () => firstOf(['Visa', 'BoschGroup', 'IKEA', 'Ubisoft2', 'Equinox', 'SmartRecruiters'], async (company) => {
    const { content } = await getJson(`https://api.smartrecruiters.com/v1/companies/${company}/postings?limit=1`);
    if (!content || !content[0]) return null;
    const detail = await getJson(`https://api.smartrecruiters.com/v1/companies/${company}/postings/${content[0].id}`);
    return detail.applyUrl || null;
  }),
  workable: () => firstOf(['huggingface', 'hubspot', 'make', 'doctolib'], async (account) => {
    const res = await fetch(`https://apply.workable.com/api/v3/accounts/${account}/jobs`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"query":""}', signal: AbortSignal.timeout(12000)
    });
    const { results } = await res.json();
    return results && results[0] ? `https://apply.workable.com/${account}/j/${results[0].shortcode}/apply/` : null;
  }),
  recruitee: () => firstOf(['recruitee', 'bunq', 'mollie', 'tiqets', 'channable'], async (company) => {
    const { offers } = await getJson(`https://${company}.recruitee.com/api/offers/`);
    return offers && offers[0] ? offers[0].careers_apply_url : null;
  }),
  personio: () => firstOf(['personio', 'taxfix', 'flix', 'tourlane', 'heyjobs'], async (company) => {
    const xml = await getText(`https://${company}.jobs.personio.de/xml`);
    const id = (xml.match(/<id>(\d+)<\/id>/) || [])[1];
    return id ? `https://${company}.jobs.personio.de/job/${id}?display=en#apply` : null;
  }),
  breezy: () => firstOf(['breezy', 'atlanticmedia', 'savvy', 'clever-real-estate'], async (company) => {
    const positions = await getJson(`https://${company}.breezy.hr/json`);
    return positions && positions[0] ? `${positions[0].url}/apply` : null;
  }),
  bamboohr: () => firstOf(['bamboohr', 'smarterhq', 'evisort', 'apptegy'], async (company) => {
    const { result } = await getJson(`https://${company}.bamboohr.com/careers/list`);
    return result && result[0] ? `https://${company}.bamboohr.com/careers/${result[0].id}` : null;
  }),
  teamtailor: () => firstOf(['career', 'teamtailor', 'kry', 'voi'], async (company) => {
    const html = await getText(`https://${company}.teamtailor.com/jobs`);
    const link = (html.match(/href="(https:\/\/[^"]+\/jobs\/\d+[^"]*)"/) || [])[1];
    return link ? `${link.replace(/\/$/, '')}/applications/new` : null;
  })
};

// ─── Probe ───

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const dirs = [path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'), path.join(os.homedir(), '.cache', 'ms-playwright')];
  const rels = ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-linux64/chrome', 'chrome-linux/chrome'];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const build of fs.readdirSync(dir).filter(d => /^chromium-\d+$/.test(d)).sort().reverse()) {
      for (const rel of rels) {
        const full = path.join(dir, build, rel);
        if (fs.existsSync(full)) return full;
      }
    }
  }
  throw new Error('No Chromium found. Run `npx playwright install chromium` or set CHROME_PATH.');
}

async function main() {
  const wanted = process.argv.slice(2).filter(a => PLATFORMS[a]);
  const names = wanted.length ? wanted : Object.keys(PLATFORMS);

  const context = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'originfill-probe-')), {
    executablePath: findChrome(),
    headless: !process.env.HEADED,
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`]
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  await sw.evaluate(async (profile) => {
    await chrome.storage.local.set({
      originfill_profiles: [profile],
      originfill_settings: { activeProfileId: profile.id, autoDetect: true, autoFillOnDetect: false, showFloatingButton: true, useEncryption: false }
    });
  }, PROFILE);
  await new Promise(r => setTimeout(r, 1000));
  for (const p of context.pages()) if (p.url().includes('settings.html')) await p.close();

  const results = {};
  for (const name of names) {
    process.stdout.write(`\n▸ ${name}: `);
    const url = await PLATFORMS[name]().catch(() => null);
    if (!url) {
      console.log('no open job found');
      results[name] = { error: 'no open job found' };
      continue;
    }
    console.log(url);

    const page = await context.newPage();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      // Wait for the form to render (single-page apps draw it after load)
      await page.waitForFunction(() => document.querySelectorAll('input:not([type=hidden]), select, textarea').length >= 3, null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(2500);

      const described = await sw.evaluate(async (pageUrl) => {
        const tabs = await chrome.tabs.query({});
        const tab = tabs.find(t => t.url && t.url.split('#')[0] === pageUrl.split('#')[0]) || tabs.find(t => t.active);
        if (!tab) return { error: 'tab not found' };
        try {
          await ensureRuntime(tab.id); // Same injection the popup uses; a no-op where the content script already runs
          return await chrome.tabs.sendMessage(tab.id, { type: 'DESCRIBE_FIELDS' });
        } catch (e) {
          return { error: e.message };
        }
      }, page.url());

      results[name] = { url: page.url(), ...described };
      if (described && described.fields) {
        const counts = described.fields.reduce((acc, f) => ({ ...acc, [f.action]: (acc[f.action] || 0) + 1 }), {});
        console.log(`  ${described.portalName} · ${described.fields.length} fields · ${JSON.stringify(counts)}`);
        described.fields.forEach(f => console.log(`   ${f.action.padEnd(12)} ${String(f.control).padEnd(9)} ${(f.fieldType || '').padEnd(16)} ${f.label.slice(0, 70)}${f.value !== undefined ? `  → ${String(f.value).slice(0, 40)}` : ''}${f.note ? `  (${f.note.slice(0, 60)})` : ''}`));
      } else {
        console.log(`  ${described && described.error}`);
      }
    } catch (e) {
      console.log(`  failed: ${e.message.split('\n')[0]}`);
      results[name] = { url, error: e.message.split('\n')[0] };
    }
    await page.close();
  }

  await context.close();
  const out = process.env.PROBE_OUT || path.join(os.tmpdir(), `originfill-probe-${Date.now()}.json`);
  fs.writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(`\nSaved ${out}`);
}

main().catch(e => { console.error(e); process.exit(1); });
