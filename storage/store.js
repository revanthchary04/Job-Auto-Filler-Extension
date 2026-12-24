/**
 * OriginFill — Storage Abstraction Layer
 * Encrypted profiles, plus settings and stats (answers to restore: see recovery.js).
 * Resumes stored in IndexedDB (separate from chrome.storage.local).
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillStore = (() => {
  'use strict';

  /** @type {IDBDatabase|null} */
  let _db = null;

  // ─── IndexedDB for Resumes ─────────────────────────────────────

  /**
   * Open (or create) the IndexedDB database for resume storage.
   * @returns {Promise<IDBDatabase>}
   */
  function openDB() {
    if (_db) return Promise.resolve(_db);

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(
        OriginFillIDB.DB_NAME,
        OriginFillIDB.DB_VERSION
      );

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(OriginFillIDB.STORE_RESUMES)) {
          const store = db.createObjectStore(OriginFillIDB.STORE_RESUMES, { keyPath: 'id' });
          store.createIndex('profileId', 'profileId', { unique: false });
          store.createIndex('label', 'label', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        _db = event.target.result;
        // The browser can close it (site data cleared): open it again next time
        _db.onclose = () => { _db = null; };
        _db.onversionchange = () => { _db.close(); _db = null; };
        resolve(_db);
      };

      request.onerror = (event) => {
        OriginFillLogger.error('Failed to open IndexedDB', event.target.error);
        reject(event.target.error);
      };
    });
  }

  /**
   * Save a resume file to IndexedDB.
   * @param {string} profileId
   * @param {{ id: string, label: string, fileName: string, fileData: string, uploadedAt: string }} resumeData
   * @returns {Promise<void>}
   */
  async function saveResume(profileId, resumeData) {
    // Enforce resume count limit
    const existing = await getResumes(profileId);
    if (existing.length >= OriginFillUI.MAX_RESUME_COUNT && !existing.some(r => r.id === resumeData.id)) {
      throw new Error(`Maximum ${OriginFillUI.MAX_RESUME_COUNT} resumes allowed per profile. Delete one first.`);
    }

    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OriginFillIDB.STORE_RESUMES, 'readwrite');
      const store = tx.objectStore(OriginFillIDB.STORE_RESUMES);

      store.put({ ...resumeData, profileId });

      tx.oncomplete = () => {
        OriginFillLogger.info(`Resume saved: ${resumeData.label}`);
        resolve();
      };
      tx.onerror = (event) => {
        OriginFillLogger.error('Failed to save resume', event.target.error);
        reject(event.target.error);
      };
    });
  }

  /**
   * Get all resumes for a profile.
   * @param {string} profileId
   * @returns {Promise<Array>}
   */
  async function getResumes(profileId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OriginFillIDB.STORE_RESUMES, 'readonly');
      const store = tx.objectStore(OriginFillIDB.STORE_RESUMES);
      const index = store.index('profileId');
      const request = index.getAll(profileId);

      request.onsuccess = () => resolve(request.result || []);
      request.onerror = (event) => reject(event.target.error);
    });
  }

  /**
   * Delete a specific resume.
   * @param {string} resumeId
   * @returns {Promise<void>}
   */
  async function deleteResume(resumeId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OriginFillIDB.STORE_RESUMES, 'readwrite');
      const store = tx.objectStore(OriginFillIDB.STORE_RESUMES);
      store.delete(resumeId);

      tx.oncomplete = () => resolve();
      tx.onerror = (event) => reject(event.target.error);
    });
  }

  /**
   * Every stored resume, whichever profile it belongs to.
   * @returns {Promise<Array>}
   */
  async function getAllResumes() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const request = db.transaction(OriginFillIDB.STORE_RESUMES, 'readonly').objectStore(OriginFillIDB.STORE_RESUMES).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = (event) => reject(event.target.error);
    });
  }

  /**
   * Replace every stored resume. One transaction: either all of them are replaced or none.
   * @param {Array} resumes - Each with its `profileId`
   * @returns {Promise<void>}
   */
  async function replaceAllResumes(resumes) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OriginFillIDB.STORE_RESUMES, 'readwrite');
      const store = tx.objectStore(OriginFillIDB.STORE_RESUMES);
      store.clear();
      resumes.forEach(r => store.put(r));
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = (event) => reject(event.target.error || tx.error);
    });
  }

  /**
   * Delete all resumes for a profile.
   * @param {string} profileId
   * @returns {Promise<void>}
   */
  async function deleteProfileResumes(profileId) {
    const resumes = await getResumes(profileId);
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(OriginFillIDB.STORE_RESUMES, 'readwrite');
      const store = tx.objectStore(OriginFillIDB.STORE_RESUMES);

      resumes.forEach(r => store.delete(r.id));

      tx.oncomplete = () => resolve();
      tx.onerror = (event) => reject(event.target.error);
    });
  }

  // ─── Chrome Storage Helpers ────────────────────────────────────

  /**
   * Read a key from chrome.storage.local (with decryption).
   * @param {string} key
   * @returns {Promise<any>} Decrypted data, or null if nothing is stored
   * @throws {Error} With code 'unreadable' when something is stored but can't be opened. That is
   *   not the same as nothing: writing over it would lose it for good
   */
  async function readEncrypted(key) {
    const { [key]: value } = await chrome.storage.local.get(key);
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string') return value; // Not encrypted (early versions)

    try {
      return await OriginFillEncryption.decryptObject(value);
    } catch (e) {
      OriginFillLogger.error(`Can't open ${key}:`, e);
      const error = new Error('Your saved profiles can\'t be opened.');
      error.code = 'unreadable';
      throw error;
    }
  }

  /**
   * Write data to chrome.storage.local (with encryption).
   * @param {string} key
   * @param {any} data
   * @returns {Promise<void>}
   */
  async function writeEncrypted(key, data) {
    const encrypted = await OriginFillEncryption.encryptObject(data);
    await chrome.storage.local.set({ [key]: encrypted });
  }

  /**
   * Read a key from chrome.storage.local (plaintext, for non-sensitive data).
   * @param {string} key
   * @returns {Promise<any>}
   */
  async function readPlain(key) {
    const result = await chrome.storage.local.get(key);
    return result[key] ?? null;
  }

  /**
   * Write plaintext data to chrome.storage.local.
   * @param {string} key
   * @param {any} data
   * @returns {Promise<void>}
   */
  async function writePlain(key, data) {
    await chrome.storage.local.set({ [key]: data });
  }

  // ─── Profile CRUD ─────────────────────────────────────────────

  /**
   * Generate a unique profile ID.
   * @returns {string}
   */
  function generateProfileId() {
    return 'profile_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  /**
   * Get all profiles.
   * @returns {Promise<Array>}
   * @throws {Error} With code 'unreadable' when profiles are stored but can't be opened
   */
  async function getProfiles() {
    let profiles = await readEncrypted(OriginFillStorageKeys.PROFILES);
    if (!Array.isArray(profiles) || profiles.length === 0) {
      profiles = (await chrome.storage.local.get('profiles')).profiles; // Early versions
    }
    return Array.isArray(profiles) ? profiles.map(migrateProfileSchema) : [];
  }

  /**
   * Save all profiles (replaces entire profiles array).
   * @param {Array} profiles
   * @returns {Promise<void>}
   */
  async function saveProfiles(profiles) {
    await writeEncrypted(OriginFillStorageKeys.PROFILES, profiles);
    await chrome.storage.local.remove('profiles'); // Plain copy left by an early version
  }

  /**
   * Read, change and save the profiles in one go. The settings page and an application page
   * (answering a question in the report) can save at the same moment; neither may undo the other.
   * @param {(profiles: Object[]) => any} change - Changes the array in place
   * @returns {Promise<any>} What `change` returned
   */
  function changeProfiles(change) {
    return OriginFillEncryption.oneAtATime('originfill-profiles', async () => {
      const profiles = await getProfiles();
      const result = await change(profiles);
      await saveProfiles(profiles);
      return result;
    });
  }

  function indexOfProfile(profiles, profileId) {
    const index = profiles.findIndex(p => p.id === profileId);
    if (index === -1) throw new Error(`Profile not found: ${profileId}`);
    return index;
  }

  /**
   * Put profiles that can't be opened aside, so new ones can be saved without destroying them.
   * @returns {Promise<void>}
   */
  async function setAsideUnreadable() {
    const { [OriginFillStorageKeys.PROFILES]: stored } = await chrome.storage.local.get(OriginFillStorageKeys.PROFILES);
    if (typeof stored !== 'string') return;
    try {
      await OriginFillEncryption.decryptObject(stored);
    } catch (e) {
      await chrome.storage.local.set({ [`${OriginFillStorageKeys.PROFILES}_unreadable`]: stored });
      await chrome.storage.local.remove(OriginFillStorageKeys.PROFILES);
    }
  }

  /**
   * Get a single profile by ID.
   * @param {string} profileId
   * @returns {Promise<Object|null>}
   */
  async function getProfile(profileId) {
    const profiles = await getProfiles();
    return profiles.find(p => p.id === profileId) || null;
  }

  /**
   * The profile to fill with: the selected one, else the default one, else the first.
   * @returns {Promise<Object|null>}
   */
  async function getActiveProfile() {
    const { activeProfileId } = await getSettings();
    const profiles = await getProfiles();
    return profiles.find(p => p.id === activeProfileId) || profiles.find(p => p.isDefault) || profiles[0] || null;
  }

  /**
   * Create a new profile from the default template.
   * @param {string} [label='New Profile']
   * @returns {Promise<Object>} The created profile
   */
  async function createProfile(label = 'New Profile') {
    const profile = await changeProfiles(profiles => addProfile(profiles, label));

    // If first profile, set as active
    if (profile.isDefault) await updateSettings({ activeProfileId: profile.id });

    OriginFillLogger.info(`Profile created: ${label} (${profile.id})`);
    return profile;
  }

  function addProfile(profiles, label) {
    const created = JSON.parse(JSON.stringify(OriginFillDefaultProfile));
    created.id = generateProfileId();
    created.label = label;
    created.isDefault = profiles.length === 0;
    created.colorTag = OriginFillUI.PROFILE_COLORS[profiles.length % OriginFillUI.PROFILE_COLORS.length];
    profiles.push(created);
    return created;
  }

  /**
   * Update a profile by ID (partial update — merges with existing).
   * @param {string} profileId
   * @param {Object} updates - Fields to update
   * @returns {Promise<Object>} Updated profile
   */
  async function updateProfile(profileId, updates) {
    const profile = await changeProfiles(profiles => {
      const index = indexOfProfile(profiles, profileId);
      profiles[index] = deepMerge(profiles[index], updates);
      return profiles[index];
    });
    OriginFillLogger.info(`Profile updated: ${profile.label}`);
    return profile;
  }

  /**
   * Save answers to application questions. `application` and `answers` replace what was there;
   * of the common questions only the given ones change, so an answer given in a page's report, or
   * for another country, isn't lost when Settings is saved from an older copy.
   * @param {string} profileId
   * @param {{ application?: Object, answers?: Object[], faq?: Object<string, string> }} changes -
   *   `faq` maps question ids to answers, '' to remove one
   * @returns {Promise<Object>} Updated profile
   */
  function updateAnswers(profileId, { application, answers, faq = {} }) {
    return changeProfiles(profiles => {
      const index = indexOfProfile(profiles, profileId);
      const profile = { ...profiles[index], faq: { ...(profiles[index].faq || {}) } };
      if (application) profile.application = application;
      if (answers) profile.answers = answers;
      Object.entries(faq).forEach(([id, answer]) => {
        if (answer) profile.faq[id] = answer;
        else delete profile.faq[id];
      });
      profiles[index] = profile;
      return profile;
    });
  }

  /**
   * Delete a profile by ID.
   * @param {string} profileId
   * @returns {Promise<void>}
   */
  async function deleteProfile(profileId) {
    const fallbackId = await changeProfiles(profiles => {
      if (profiles.length <= 1) throw new Error('Cannot delete the last profile');
      profiles.splice(indexOfProfile(profiles, profileId), 1);

      // If deleted profile was default, make first remaining profile default
      if (!profiles.some(p => p.isDefault)) profiles[0].isDefault = true;
      return (profiles.find(p => p.isDefault) || profiles[0]).id;
    });
    await deleteProfileResumes(profileId);

    // Update active profile if it was the deleted one
    if ((await getSettings()).activeProfileId === profileId) await updateSettings({ activeProfileId: fallbackId });

    OriginFillLogger.info(`Profile deleted: ${profileId}`);
  }

  /**
   * Duplicate a profile.
   * @param {string} profileId
   * @returns {Promise<Object>} The duplicated profile
   */
  async function duplicateProfile(profileId) {
    const resumes = await getResumes(profileId);
    const id = generateProfileId();
    const newId = (resume) => `${resume.id}_${id.slice(-6)}`;

    const duplicate = await changeProfiles(profiles => {
      const source = profiles[indexOfProfile(profiles, profileId)];
      const copy = JSON.parse(JSON.stringify(source));
      const chosen = resumes.find(r => r.id === (source.resume || {}).defaultId);
      Object.assign(copy, {
        id,
        label: `${source.label} (Copy)`,
        isDefault: false,
        colorTag: OriginFillUI.PROFILE_COLORS[profiles.length % OriginFillUI.PROFILE_COLORS.length],
        resume: { ...(source.resume || {}), defaultId: chosen ? newId(chosen) : '' }
      });
      profiles.push(copy);
      return copy;
    });

    for (const resume of resumes) await saveResume(id, { ...resume, id: newId(resume) });
    OriginFillLogger.info(`Profile duplicated: ${duplicate.label}`);
    return duplicate;
  }

  /**
   * Set the active profile.
   * @param {string} profileId
   * @returns {Promise<void>}
   */
  async function setActiveProfile(profileId) {
    await updateSettings({ activeProfileId: profileId });
    OriginFillLogger.info(`Active profile set: ${profileId}`);
  }

  // ─── Settings CRUD ─────────────────────────────────────────────

  /**
   * Get extension settings.
   * @returns {Promise<Object>}
   */
  async function getSettings() {
    let settings = await readPlain(OriginFillStorageKeys.SETTINGS);
    if (!settings) {
      settings = await readPlain('settings');
    }
    return settings
      ? { ...OriginFillDefaultSettings, ...settings }
      : { ...OriginFillDefaultSettings };
  }

  /**
   * Save extension settings.
   * @param {Object} settings
   * @returns {Promise<void>}
   */
  async function saveSettings(settings) {
    await writePlain(OriginFillStorageKeys.SETTINGS, settings);

    // Clean up legacy plain 'settings' key if it exists
    try {
      const legacy = await chrome.storage.local.get('settings');
      if (legacy.settings) {
        await chrome.storage.local.remove('settings');
        OriginFillLogger.info('Legacy plaintext settings key removed');
      }
    } catch (e) {
      // Ignore cleanup errors
    }
  }

  /**
   * Update specific settings (partial merge).
   * @param {Object} updates
   * @returns {Promise<Object>}
   */
  function updateSettings(updates) {
    return OriginFillEncryption.oneAtATime('originfill-settings', async () => {
      const updated = { ...(await getSettings()), ...updates };
      await saveSettings(updated);
      return updated;
    });
  }

  // ─── Stats ─────────────────────────────────────────────────────

  /**
   * Get usage stats.
   * @returns {Promise<Object>}
   */
  async function getStats() {
    const stats = await readPlain(OriginFillStorageKeys.STATS);
    return { ...OriginFillDefaultStats, portalsUsed: {}, ...(stats || {}) };
  }

  /**
   * Update stats with delta values.
   * @param {Object} delta - Incremental values to add
   * @returns {Promise<Object>}
   */
  function updateStats(delta) {
    return OriginFillEncryption.oneAtATime('originfill-stats', async () => {
      const stats = await getStats();
      ['totalFills', 'totalFieldsFilled', 'totalRecoveries', 'totalTimeSavedMinutes'].forEach(key => {
        stats[key] += Number(delta[key]) || 0;
      });
      if (delta.portal) stats.portalsUsed = { ...stats.portalsUsed, [delta.portal]: (stats.portalsUsed[delta.portal] || 0) + 1 };
      if (delta.totalFills) {
        // Running average over all fills
        const rate = Number(delta.fillSuccessRate) || 0;
        stats.fillSuccessRate = (stats.fillSuccessRate * (stats.totalFills - 1) + rate) / stats.totalFills;
        stats.lastFillDate = new Date().toISOString();
      }
      await writePlain(OriginFillStorageKeys.STATS, stats);
      return stats;
    });
  }

  // ─── First Run ─────────────────────────────────────────────────

  /**
   * Mark first run as complete.
   * @returns {Promise<void>}
   */
  async function completeFirstRun() {
    await writePlain(OriginFillStorageKeys.FIRST_RUN, false);
  }

  // ─── Data Export / Import ──────────────────────────────────────

  /**
   * Export all data as a plain JSON object.
   * @returns {Promise<Object>}
   */
  async function exportAllData() {
    const profiles = await getProfiles();
    const settings = await getSettings();
    const stats = await getStats();

    // Get resumes from IndexedDB for each profile
    const resumes = {};
    for (const profile of profiles) {
      resumes[profile.id] = await getResumes(profile.id);
    }

    return {
      exportVersion: 1,
      exportDate: new Date().toISOString(),
      profiles,
      settings,
      stats,
      resumes
    };
  }

  const PLAIN_ID = /^[\w-]{1,80}$/;
  const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

  /**
   * Check a backup file before anything is touched.
   * @param {any} data - The parsed JSON of an export
   * @returns {{ profiles: Object[], settings: Object, stats: Object|null, resumes: Object[], date: string }}
   * @throws {Error} Saying what is wrong with the file
   */
  function readBackup(data) {
    if (!isObject(data) || !data.exportVersion) throw new Error('This isn\'t an OriginFill backup file.');
    const found = Array.isArray(data.profiles) ? data.profiles.filter(p => isObject(p) && isObject(p.personal)) : [];
    if (found.length === 0) throw new Error('This file has no profiles in it.');

    const newIds = new Map();
    const profiles = found.map(p => {
      const copy = JSON.parse(JSON.stringify(p));
      copy.id = PLAIN_ID.test(copy.id) && !newIds.has(copy.id) ? copy.id : generateProfileId();
      newIds.set(String(p.id), copy.id);
      copy.label = String(copy.label || 'Profile');
      if (!/^#[0-9a-f]{3,8}$/i.test(copy.colorTag)) copy.colorTag = OriginFillUI.PROFILE_COLORS[0];
      return migrateProfileSchema(copy);
    });
    if (!profiles.some(p => p.isDefault)) profiles[0].isDefault = true;

    // Only settings this version knows, of the right kind
    const settings = { ...OriginFillDefaultSettings };
    Object.keys(settings).forEach(key => {
      if (isObject(data.settings) && typeof data.settings[key] === typeof settings[key]) settings[key] = data.settings[key];
    });
    const active = newIds.get(String(settings.activeProfileId));
    settings.activeProfileId = active || profiles.find(p => p.isDefault).id;

    const resumes = Object.entries(isObject(data.resumes) ? data.resumes : {}).flatMap(([owner, list]) => {
      const profileId = newIds.get(owner);
      if (!profileId || !Array.isArray(list)) return [];
      return list
        .filter(r => isObject(r) && PLAIN_ID.test(r.id) && typeof r.fileName === 'string' && /^[A-Za-z0-9+/=\s]+$/.test(r.fileData || ''))
        .slice(0, OriginFillUI.MAX_RESUME_COUNT)
        .map(r => ({ ...r, profileId }));
    });

    return { profiles, settings, stats: isObject(data.stats) ? { ...OriginFillDefaultStats, ...data.stats } : null, resumes, date: String(data.exportDate || '') };
  }

  /**
   * Replace everything with a backup: all of it, or nothing when any part fails.
   * @param {Object} backup - From readBackup
   * @returns {Promise<void>}
   */
  async function importData({ profiles, settings, stats, resumes }) {
    await setAsideUnreadable();
    const encrypted = await OriginFillEncryption.encryptObject(profiles);
    const before = await getAllResumes();
    await replaceAllResumes(resumes);
    try {
      await chrome.storage.local.set({
        [OriginFillStorageKeys.PROFILES]: encrypted,
        [OriginFillStorageKeys.SETTINGS]: settings,
        ...(stats ? { [OriginFillStorageKeys.STATS]: stats } : {})
      });
    } catch (error) {
      await replaceAllResumes(before);
      throw error;
    }
    OriginFillLogger.success('Data imported successfully');
  }

  /**
   * Clear ALL extension data (profiles, settings, stats, resumes).
   * @returns {Promise<void>}
   */
  async function clearAllData() {
    // Clear chrome.storage.local (except encryption key)
    await chrome.storage.local.remove([
      OriginFillStorageKeys.PROFILES,
      `${OriginFillStorageKeys.PROFILES}_unreadable`,
      'profiles',
      OriginFillStorageKeys.SETTINGS,
      OriginFillStorageKeys.SESSION_RECOVERY,
      OriginFillStorageKeys.STATS,
      OriginFillStorageKeys.FIRST_RUN
    ]);
    await replaceAllResumes([]);
    if (chrome.storage.session) await chrome.storage.session.clear(); // Reports of the last fills

    OriginFillLogger.warn('All data cleared');
  }

  // ─── Initialize ────────────────────────────────────────────────

  /**
   * Initialize storage on extension install/startup.
   * Creates default profile if none exists.
   * @returns {Promise<void>}
   * @throws {Error} With code 'unreadable' when the stored profiles can't be opened
   */
  async function initialize() {
    OriginFillLogger.time('Storage init');

    // Initialize encryption key
    await OriginFillEncryption.initializeKey();

    // Initialize IndexedDB
    await openDB();

    // Create default profile if none exists. Profiles that can't be opened throw here instead.
    // The popup and Settings can both get here first: look again once it's this one's turn
    if ((await getProfiles()).length === 0) {
      await changeProfiles(profiles => { if (profiles.length === 0) addProfile(profiles, 'Default Profile'); });
    }

    // Ensure settings exist
    const settings = await getSettings();
    if (!settings.activeProfileId) {
      const [first] = await getProfiles();
      await updateSettings({ activeProfileId: first ? first.id : '' });
    }

    OriginFillLogger.timeEnd('Storage init');
    OriginFillLogger.success('Storage initialized');
  }

  // ─── Utility: Deep Merge ───────────────────────────────────────

  /**
   * Deep merge two objects. Source values overwrite target values.
   * Arrays are replaced, not merged.
   * @param {Object} target
   * @param {Object} source
   * @returns {Object}
   */
  function deepMerge(target, source) {
    const output = { ...target };

    for (const key of Object.keys(source)) {
      if (
        source[key] &&
        typeof source[key] === 'object' &&
        !Array.isArray(source[key]) &&
        target[key] &&
        typeof target[key] === 'object' &&
        !Array.isArray(target[key])
      ) {
        output[key] = deepMerge(target[key], source[key]);
      } else {
        output[key] = source[key];
      }
    }

    return output;
  }

  // ─── Profile Schema Migration ──────────────────────────────────

  /**
   * Migrate a profile to the latest schema version.
   * Adds missing fields with defaults, preserves all existing data.
   *
   * @param {Object} profile
   * @returns {Object} Migrated profile
   */
  function migrateProfileSchema(profile) {
    if (!profile || typeof profile !== 'object') return profile;
    const currentVersion = profile.schemaVersion || 1;
    if (currentVersion >= 4) return profile; // Already up to date

    // Migration v1 → v2: Add new personal fields
    if (!profile.personal) profile.personal = {};
    if (!profile.personal.middleName) profile.personal.middleName = '';
    if (!profile.personal.prefix) profile.personal.prefix = '';
    if (!profile.personal.github) profile.personal.github = '';
    if (!profile.personal.portfolio) profile.personal.portfolio = '';
    if (!profile.personal.linkedIn) profile.personal.linkedIn = '';

    // Ensure education array exists
    if (!Array.isArray(profile.education)) {
      profile.education = [{ institution: '', degree: '', fieldOfStudy: '', startYear: '', endYear: '', gpa: '', location: '' }];
    }

    // Ensure workExperience array exists
    if (!Array.isArray(profile.workExperience)) {
      profile.workExperience = [{ company: '', jobTitle: '', startDate: '', endDate: '', isCurrent: false, location: '', bullets: [''] }];
    }

    // Ensure resume object exists
    if (!profile.resume) {
      profile.resume = { fileName: '', fileData: '', uploadedAt: '' };
    }

    // Ensure arrays exist
    if (!Array.isArray(profile.skills)) profile.skills = [];
    if (!Array.isArray(profile.certifications)) profile.certifications = [];
    if (!Array.isArray(profile.languages)) profile.languages = [];

    // Migration v2 → v3: Workday phone/address details, application answers
    if (!profile.personal.phoneType) profile.personal.phoneType = 'Mobile';
    if (!profile.personal.phoneCountryCode) profile.personal.phoneCountryCode = '';
    if (!profile.personal.address2) profile.personal.address2 = '';
    if (!Array.isArray(profile.personal.websites)) {
      profile.personal.websites = Array.isArray(profile.websites) ? profile.websites : [];
    }
    if (!profile.application || typeof profile.application !== 'object') {
      profile.application = { referralSource: '', previouslyEmployed: '' };
    }
    if (!Array.isArray(profile.answers)) profile.answers = [];
    if (profile.resume.defaultId === undefined) profile.resume.defaultId = '';

    // Migration v3 → v4: answers to built-in common questions
    if (!profile.faq || typeof profile.faq !== 'object' || Array.isArray(profile.faq)) profile.faq = {};

    profile.schemaVersion = 4;
    return profile;
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({
    // Initialize
    initialize,

    // Profiles
    getProfiles,
    getProfile,
    getActiveProfile,
    createProfile,
    updateProfile,
    updateAnswers,
    deleteProfile,
    duplicateProfile,
    setActiveProfile,

    // Settings
    getSettings,
    saveSettings,
    updateSettings,

    // Stats
    getStats,
    updateStats,

    // Resumes (IndexedDB)
    saveResume,
    getResumes,
    deleteResume,

    // First Run
    completeFirstRun,

    // Data Management
    exportAllData,
    readBackup,
    importData,
    clearAllData,
    setAsideUnreadable,

    // Utility
    generateProfileId,
    migrateProfileSchema
  });
})();
