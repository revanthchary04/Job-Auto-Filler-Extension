/**
 * Live coverage check: opens one real, currently open job application per platform and asks
 * OriginFill what it WOULD fill there (a dry run). Read-only: it types, clicks, uploads and
 * submits nothing, so no data reaches any employer.
 *
 *   npm run probe                    all platforms
 *   npm run probe -- ashby lever     some of them
 *   npm run probe -- https://…       any application form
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
const { findChrome, copyExtension } = require('../tests/e2e/harness');

const AT_ONCE = 4; // Pages open at the same time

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
    requireSponsorship: 'No', authorizedToWork: 'Yes', requireSponsorshipUS: 'Yes', authorizedToWorkUS: 'No', over18: 'Yes', willingToRelocate: 'Yes', willingToTravel: 'Yes',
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
  recruitee: () => firstOf(['tiqets', 'mollie', 'channable', 'recruitee', 'bunq'], async (company) => {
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
  pinpoint: () => firstOf(['workwithus', 'careers', 'pinpoint'], async (company) => {
    const { data } = await getJson(`https://${company}.pinpointhq.com/postings.json`);
    return data && data[0] ? `${data[0].url || `https://${company}.pinpointhq.com${data[0].path}`}/applications/new` : null;
  }),
  jobvite: () => firstOf(['nutanix', 'barracuda-networks-inc', 'logitech'], async (company) => {
    const html = await getText(`https://jobs.jobvite.com/${company}/jobs`);
    const link = (html.match(/href="(\/[^"]+\/job\/o[A-Za-z0-9]+)"/) || [])[1];
    return link ? `https://jobs.jobvite.com${link}/apply` : null;
  }),
  teamtailor: () => firstOf(['career', 'teamtailor', 'kry', 'voi'], async (company) => {
    const html = await getText(`https://${company}.teamtailor.com/jobs`);
    const link = (html.match(/href="(https:\/\/[^"]+\/jobs\/\d+[^"]*)"/) || [])[1];
    return link ? `${link.replace(/\/$/, '')}/applications/new` : null;
  })
};

// ─── Probe ───

/** What OriginFill sees on one page, as lines to print and as data. */
async function describe(context, sw, name, url) {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    // Forms are drawn after the page has loaded, and often in a frame that arrives later still
    for (let waited = 0, boxes = 0; waited < 9000 && boxes < 6; waited += 500) {
      await page.waitForTimeout(500);
      const counts = await Promise.all(page.frames().map(f => f.evaluate(() => document.querySelectorAll('input:not([type=hidden]), select, textarea').length).catch(() => 0)));
      boxes = Math.max(...counts);
    }
    await page.waitForTimeout(2500);

    const described = await sw.evaluate(async (pageUrl) => {
      const plain = (u) => String(u || '').split('#')[0];
      const tab = (await chrome.tabs.query({})).find(t => plain(t.url) === plain(pageUrl));
      if (!tab) return { error: 'tab not found' };
      try {
        // The way the popup starts it, in the frame the popup would fill
        const { ok, frames, error } = await ensureRuntime(tab.id);
        return ok ? await chrome.tabs.sendMessage(tab.id, { type: 'DESCRIBE_FIELDS' }, { frameId: pickFrame(frames).frameId }) : { error };
      } catch (e) {
        return { error: e.message };
      }
    }, page.url());

    if (!described.fields) return { data: { url: page.url(), ...described }, lines: [`  ${described.error}`] };
    const counts = {};
    described.fields.forEach(f => { counts[f.action] = (counts[f.action] || 0) + 1; });
    return {
      data: { url: page.url(), ...described },
      lines: [
        `  ${described.portalName} · ${described.fields.length} fields · ${JSON.stringify(counts)}`,
        ...described.fields.map(f => `   ${f.action.padEnd(12)} ${String(f.control).padEnd(9)} ${(f.fieldType || '').padEnd(16)} ${f.label.slice(0, 70)}${f.value !== undefined ? `  → ${String(f.value).slice(0, 40)}` : ''}${f.note ? `  (${f.note.slice(0, 60)})` : ''}`)
      ]
    };
  } catch (e) {
    const error = e.message.split('\n')[0];
    return { data: { url, error }, lines: [`  failed: ${error}`] };
  } finally {
    await page.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const links = args.filter(a => /^https?:/.test(a)).map(url => [url.replace(/^https?:\/\//, '').replace(/[?&](for|token)=/g, '/').split('/').slice(0, 4).join('/').slice(0, 70), async () => url]);
  const wanted = args.filter(a => PLATFORMS[a]).map(name => [name, PLATFORMS[name]]);
  const jobs = links.length + wanted.length ? [...wanted, ...links] : Object.entries(PLATFORMS);

  // A copy that may enter every site: many companies show these forms at their own address
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'originfill-probe-'));
  const extension = path.join(dir, 'extension');
  copyExtension(extension, ['*://*/*']);
  const context = await chromium.launchPersistentContext(path.join(dir, 'user'), {
    executablePath: findChrome(),
    headless: !process.env.HEADED,
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`]
  });
  const results = {};
  try {
    const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await sw.evaluate(async (profile) => {
      await chrome.storage.local.set({
        originfill_profiles: [profile],
        originfill_settings: { activeProfileId: profile.id, autoFillOnDetect: false, showFloatingButton: true }
      });
    }, PROFILE);

    const queue = [...jobs];
    const work = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const [name, find] = job;
        const url = await find().catch(() => null);
        const { data, lines } = url ? await describe(context, sw, name, url) : { data: { error: 'no open job found' }, lines: ['  no open job found'] };
        results[name] = data;
        console.log([`\n▸ ${name}: ${url || ''}`, ...lines].join('\n'));
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const out = process.env.PROBE_OUT || path.join(os.tmpdir(), `originfill-probe-${Date.now()}.json`);
  fs.writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(`\nSaved ${out}`);
}

main().catch(e => { console.error(e); process.exit(1); });
