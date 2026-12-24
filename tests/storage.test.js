const path = require('path');
const { webcrypto } = require('crypto');
const { TextEncoder, TextDecoder } = require('util');

// ─── A browser's storage and crypto, in memory ───

Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true });
Object.assign(global, { TextEncoder, TextDecoder });
global.indexedDB = { open: jest.fn() }; // Résumés are tested in the browser (tests/e2e)

let stored = {};
const area = (data) => ({
  get: jest.fn(async (keys) => {
    const wanted = Array.isArray(keys) ? keys : [keys];
    return JSON.parse(JSON.stringify(Object.fromEntries(wanted.filter(k => k in data()).map(k => [k, data()[k]]))));
  }),
  set: jest.fn(async (items) => { Object.assign(data(), JSON.parse(JSON.stringify(items))); }),
  remove: jest.fn(async (keys) => { [].concat(keys).forEach(k => { delete data()[k]; }); })
});
global.chrome.storage.local = area(() => stored);
global.chrome.storage.session = area(() => ({}));

/** Locks shared by every "page", like the browser's. */
const queues = {};
Object.defineProperty(global.navigator, 'locks', {
  configurable: true,
  value: {
    request: (name, task) => {
      const run = (queues[name] || Promise.resolve()).then(task);
      queues[name] = run.catch(() => {});
      return run;
    }
  }
});

const load = (...files) => files.forEach(f => loadExtensionScript(path.join(__dirname, '..', f)));
load('utils/constants.js', 'utils/logger.js', 'utils/address.js');

/** Another part of the extension: its own copy of the code, the same storage. */
function openPage() {
  load('storage/encryption.js', 'storage/store.js', 'storage/recovery.js');
  return { store: OriginFillStore, encryption: OriginFillEncryption, recovery: OriginFillRecovery };
}

beforeEach(() => {
  stored = {};
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('First start', () => {
  it('makes one profile, even when the popup and Settings open together', async () => {
    const pages = [openPage(), openPage()];
    global.indexedDB.open.mockImplementation(() => {
      const request = {};
      setTimeout(() => request.onsuccess({ target: { result: {} } }));
      return request;
    });
    await Promise.all(pages.map(p => p.store.initialize()));
    const profiles = await pages[0].store.getProfiles();
    expect(profiles.map(p => p.label)).toEqual(['Default Profile']);
    expect((await pages[0].store.getSettings()).activeProfileId).toBe(profiles[0].id);
  });
});

describe('Profile Storage Schema Migration', () => {
  const { migrateProfileSchema } = openPage().store;

  it('should upgrade a v1 profile by adding missing fields', () => {
    const v1Profile = {
      id: 'test-123',
      personal: {
        firstName: 'John',
        lastName: 'Doe'
      }
      // Missing other personal fields, arrays, etc.
    };

    const migrated = migrateProfileSchema(v1Profile);

    expect(migrated.schemaVersion).toBe(4);
    expect(migrated.personal.firstName).toBe('John');
    expect(migrated.personal.middleName).toBe('');
    expect(migrated.personal.linkedIn).toBe('');
    expect(Array.isArray(migrated.education)).toBe(true);
    expect(Array.isArray(migrated.workExperience)).toBe(true);
    expect(migrated.resume).toBeDefined();
    expect(migrated.resume.fileName).toBe('');
  });

  it('should add the v3 Workday fields to v2 profiles without touching data', () => {
    const v2Profile = {
      id: 'test-v2',
      schemaVersion: 2,
      personal: { firstName: 'Jane', middleName: 'M' },
      websites: ['https://jane.dev'],
      education: [],
      workExperience: [],
      resume: { fileName: '' }
    };

    const migrated = migrateProfileSchema(v2Profile);

    expect(migrated.schemaVersion).toBe(4);
    expect(migrated.personal.middleName).toBe('M');
    expect(migrated.personal.phoneType).toBe('Mobile');
    expect(migrated.personal.websites).toEqual(['https://jane.dev']);
    expect(migrated.application).toEqual({ referralSource: '', previouslyEmployed: '' });
    expect(migrated.answers).toEqual([]);
    expect(migrated.resume.defaultId).toBe('');
    expect(migrated.faq).toEqual({});
  });

  it('should add common-question answers to v3 profiles', () => {
    const v3Profile = { id: 'test-v3', schemaVersion: 3, personal: { firstName: 'Ada' }, resume: {} };
    expect(migrateProfileSchema(v3Profile).faq).toEqual({});
  });

  it('should not alter v4 profiles', () => {
    const v4Profile = { id: 'test-v4', schemaVersion: 4, personal: { firstName: 'Ada' }, faq: { disability: 'No' } };
    expect(migrateProfileSchema(v4Profile)).toBe(v4Profile);
  });
});

describe('Encryption key', () => {
  it('is the same for every page that asks for it at once on install', async () => {
    const pages = Array.from({ length: 12 }, openPage);
    await Promise.all(pages.map(p => p.encryption.initializeKey()));
    const secret = await pages[0].encryption.encrypt('hello');
    for (const page of pages) await expect(page.encryption.decrypt(secret)).resolves.toBe('hello');
  });

  it('a page holding an outdated key picks up the stored one', async () => {
    const [a, b] = [openPage(), openPage()];
    await a.encryption.initializeKey();
    stored = {}; // A new key takes over
    const secret = await b.encryption.encrypt('hello');
    await expect(a.encryption.decrypt(secret)).resolves.toBe('hello');
  });
});

describe('Profiles', () => {
  const reopen = () => openPage().store;

  it('are saved encrypted and read back', async () => {
    const profile = await reopen().createProfile('Me');
    await OriginFillStore.updateProfile(profile.id, { personal: { firstName: 'Ada' } });
    expect(typeof stored.originfill_profiles).toBe('string');
    expect((await reopen().getActiveProfile()).personal.firstName).toBe('Ada');
  });

  it('that can\'t be opened are reported, never replaced', async () => {
    const page = reopen();
    await page.createProfile('Me');
    const blob = stored.originfill_profiles;
    delete stored.originfill_enc_key;

    const later = reopen(); // Gets a new key: the old profiles can't be opened
    await expect(later.getProfiles()).rejects.toMatchObject({ code: 'unreadable' });
    await expect(later.createProfile('Default Profile')).rejects.toMatchObject({ code: 'unreadable' });
    await expect(later.updateAnswers('x', { faq: { a: 'b' } })).rejects.toMatchObject({ code: 'unreadable' });
    expect(stored.originfill_profiles).toBe(blob);

    // Starting over keeps a copy
    await later.setAsideUnreadable();
    await later.createProfile('Fresh');
    expect(stored.originfill_profiles_unreadable).toBe(blob);
    expect((await later.getProfiles()).map(p => p.label)).toEqual(['Fresh']);
  });

  it('keep both changes when two pages save at the same moment', async () => {
    const { id } = await reopen().createProfile('Me');
    const [settingsPage, worker] = [reopen(), reopen()];
    await Promise.all([
      settingsPage.updateProfile(id, { personal: { city: 'Pune' } }),
      worker.updateAnswers(id, { faq: { disability: 'No' } }),
      settingsPage.updateProfile(id, { skills: ['SQL'] })
    ]);
    const saved = await reopen().getProfile(id);
    expect([saved.personal.city, saved.faq.disability, saved.skills]).toEqual(['Pune', 'No', ['SQL']]);
  });

  it('saving answers changes only the given ones', async () => {
    const { id } = await reopen().createProfile('Me');
    await OriginFillStore.updateAnswers(id, { faq: { disability: 'No', authorizedToWorkUS: 'No', noticePeriod: '30 days' } });
    await OriginFillStore.updateAnswers(id, { application: { referralSource: 'LinkedIn', previouslyEmployed: '' }, answers: [], faq: { noticePeriod: '', gender: 'Female' } });
    expect((await OriginFillStore.getProfile(id)).faq).toEqual({ disability: 'No', authorizedToWorkUS: 'No', gender: 'Female' });
  });

  it('the first or default profile fills when the selected one is gone', async () => {
    await reopen().createProfile('Me');
    stored.originfill_settings.activeProfileId = 'deleted';
    expect((await OriginFillStore.getActiveProfile()).label).toBe('Me');
  });
});

describe('Backup files', () => {
  const { store } = openPage();
  const profile = { id: 'p1', label: 'Main', personal: { firstName: 'Ada' }, schemaVersion: 4 };
  const resume = (id) => ({ id, fileName: 'cv.pdf', fileData: 'JVBERi0=' });

  test.each([
    ['nothing', null], ['a list', []], ['another file', { name: 'x' }], ['no profiles', { exportVersion: 1, profiles: [] }],
    ['profiles that aren\'t a list', { exportVersion: 1, profiles: {} }], ['profiles without details', { exportVersion: 1, profiles: [{ id: 'x' }] }]
  ])('refuses %s', (_, data) => expect(() => store.readBackup(data)).toThrow(/backup file|no profiles/));

  it('takes a real one, with its résumés', () => {
    const backup = store.readBackup({ exportVersion: 1, profiles: [profile], settings: { activeProfileId: 'p1', theme: 'dark' }, resumes: { p1: ['a', 'b', 'c', 'd'].map(resume) } });
    expect(backup.settings).toMatchObject({ activeProfileId: 'p1', theme: 'dark', fillDelay: 150 });
    expect(backup.resumes.map(r => [r.id, r.profileId])).toEqual([['a', 'p1'], ['b', 'p1'], ['c', 'p1']]);
    expect(backup.profiles[0].isDefault).toBe(true);
  });

  it('leaves out what doesn\'t belong: odd ids, markup, settings of the wrong kind', () => {
    const backup = store.readBackup({
      exportVersion: 1,
      profiles: [{ ...profile, id: '"><img src=x>', colorTag: 'red;background:url(x)' }],
      settings: { fillDelay: 'fast', unknown: 1, activeProfileId: '"><img src=x>' },
      resumes: { '"><img src=x>': [{ id: 'ok', fileName: 'a.pdf', fileData: 'JVBERi0=' }, { id: '<b>', fileName: 'b.pdf', fileData: 'x' }, { id: 'c', fileName: 'c.pdf', fileData: '<script>' }] }
    });
    expect(backup.profiles[0].id).toMatch(/^profile_/);
    expect(backup.profiles[0].colorTag).toMatch(/^#/);
    expect(backup.settings.fillDelay).toBe(150);
    expect(backup.settings).not.toHaveProperty('unknown');
    expect(backup.settings.activeProfileId).toBe(backup.profiles[0].id);
    expect(backup.resumes.map(r => r.id)).toEqual(['ok']);
  });
});

describe('Answers to restore', () => {
  const { recovery } = openPage();
  const ACME = 'https://jobs.lever.co/acme/1b2c3d4e-0000-4000-8000-000000000001/apply';
  const boxes = (from, to) => Array.from({ length: to - from }, (_, i) => `f${from + i}`);
  /** A page with `filled` answers and `blank` empty boxes after them. */
  const page = (url, filled, blank = 0, extra = {}) => ({
    url, visit: 'v1', fields: Object.fromEntries(boxes(0, filled).map(key => [key, { value: 'x' }])), blank: boxes(filled, filled + blank), ...extra
  });
  const count = async (where) => {
    const copy = await recovery.find(where);
    return copy ? Object.keys(copy.savedFields).length : 0;
  };

  it('are encrypted', async () => {
    await recovery.save(page(ACME, 4));
    expect(typeof stored.originfill_session_recovery).toBe('string');
    expect(await count({ url: ACME })).toBe(4);
  });

  it('belong to one application, not to everything on the same site', async () => {
    await recovery.save(page(ACME, 4));
    expect(await count({ url: 'https://jobs.lever.co/globex/9f8e7d6c-0000-4000-8000-000000000002/apply' })).toBe(0);
    expect(await count({ url: `${ACME}?lever-source=LinkedIn` })).toBe(4);
  });

  it('survive the form being blank after signing back in', async () => {
    await recovery.save(page(ACME, 6));
    await recovery.save(page(ACME, 1, 5, { visit: 'v2' }));       // One box typed before restoring
    expect(await count({ url: ACME })).toBe(6);
    await recovery.save(page(ACME, 7, 0, { visit: 'v2' }));       // Filled in again
    expect(await count({ url: ACME })).toBe(7);
    await recovery.save(page(ACME, 2, 5, { visit: 'v2' }));       // Cleared by hand on this same page
    expect(await count({ url: ACME })).toBe(2);
  });

  it('stay when their boxes are gone: they were on an earlier step', async () => {
    await recovery.save(page(ACME, 3));
    await recovery.save({ url: ACME, visit: 'v1', fields: { essay: { value: 'Because…' } }, blank: [] });
    expect(await count({ url: ACME })).toBe(4);
  });

  it('are kept per step, and per application at the same time', async () => {
    const other = 'https://acme.breezy.hr/p/abc123def456/apply';
    await recovery.save(page(ACME, 5, 0, { step: 'My Information' }));
    await recovery.save(page(ACME, 3, 0, { step: 'My Experience' }));
    await recovery.save(page(other, 1));
    expect(await count({ url: ACME, step: 'My Information' })).toBe(5);
    expect(await count({ url: ACME, step: 'My Experience' })).toBe(3);
    expect(await count({ url: other })).toBe(1);
    await recovery.clearApplication(ACME);
    expect(await count({ url: ACME, step: 'My Information' })).toBe(0);
    expect(await count({ url: other })).toBe(1);
  });

  it('go when the application was sent, also when the thank-you page doesn\'t name the job', async () => {
    const careers = (path) => `https://careers.acme.com${path}`;
    await recovery.save(page(careers('/jobs/1234/apply'), 5, 0, { tabId: 7 }));
    await recovery.save(page(careers('/jobs/5678/apply'), 2, 0, { tabId: 8 }));
    await recovery.clearApplication(careers('/thank-you'), 7);
    expect(await count({ url: careers('/jobs/1234/apply') })).toBe(0);
    expect(await count({ url: careers('/jobs/5678/apply') })).toBe(2);

    // Another job of the same company, sent from the tab where this session had ended
    await recovery.save(page(careers('/jobs/1234/apply'), 5, 0, { tabId: 7, timedOut: true }));
    await recovery.clearApplication(careers('/thank-you'), 7);
    expect(await count({ url: careers('/jobs/1234/apply') })).toBe(5);
  });

  it('what couldn\'t be put back yet stays', async () => {
    await recovery.save(page(ACME, 5));
    await recovery.keepRest({ url: ACME }, { f4: { value: 'essay' } });
    expect(Object.keys((await recovery.find({ url: ACME })).savedFields)).toEqual(['f4']);
    await recovery.keepRest({ url: ACME }, {});
    expect(await recovery.find({ url: ACME })).toBeNull();
    expect(stored).not.toHaveProperty('originfill_session_recovery');
  });

  it('are gone after a day, whatever site they were from', async () => {
    const now = jest.spyOn(Date, 'now');
    await recovery.save(page(ACME, 4));
    now.mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
    expect(await recovery.find({ url: ACME })).toBeNull();
    await recovery.purge();
    expect(stored).not.toHaveProperty('originfill_session_recovery');
  });

  it('remember that the session ended, for the copy already saved', async () => {
    await recovery.save(page(ACME, 4));
    await recovery.save(page(ACME, 0, 0, { timedOut: true }));
    expect(await recovery.find({ url: ACME })).toMatchObject({ timedOut: true });
    expect(await count({ url: ACME })).toBe(4);
  });

  it('all go when recovery is switched off', async () => {
    await recovery.save(page(ACME, 4));
    await recovery.clearAll();
    expect(stored).not.toHaveProperty('originfill_session_recovery');
  });

  it('take over the plain copy of an earlier version, encrypted', async () => {
    stored.originfill_session_recovery = { lastUrl: ACME, savedFields: { a: { value: 'x' } }, fieldCount: 1, savedAt: new Date().toISOString() };
    await recovery.purge();
    expect(typeof stored.originfill_session_recovery).toBe('string');
    expect((await recovery.find({ url: ACME })).savedFields).toEqual({ a: { value: 'x' } });
  });
});
