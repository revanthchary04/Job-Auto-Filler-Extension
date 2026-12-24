/**
 * OriginFill — Settings Page
 * Profiles, personal info, education, work experience, résumés, skills, answers, extension
 * settings and backups.
 *
 * Each section shows what's stored until it is edited. What is stored from elsewhere meanwhile
 * (an answer given in a fill report, another profile chosen in the popup, a second Settings tab)
 * shows up by itself, but never over edits that aren't saved yet.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

(async function SettingsInit() {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // ─── State ─────────────────────────────────────────────────────
  let profiles = [];
  let activeProfile = null;   // The one on screen
  let settings = {};
  let noProfile = false;      // Looked, and there is none to show
  let pendingResume = null;   // Chosen, not uploaded yet

  // ─── Initialize ────────────────────────────────────────────────
  async function init() {
    const { version } = chrome.runtime.getManifest();
    $('versionText').textContent = `v${version}`;
    $('aboutVersion').textContent = `Version ${version}`;
    $('countryOptions').innerHTML = countryNames().filter(({ code }) => code !== 'EU')
      .map(({ name }) => `<option value="${escapeHtml(name)}"></option>`).join('');

    applyTheme();
    setupNavigation();
    setupEventListeners();
    checkForUpdatedFiles();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes[OriginFillStorageKeys.PROFILES] || changes[OriginFillStorageKeys.SETTINGS])) refresh();
    });

    await start();
  }

  /** Open the storage and show what's in it. */
  async function start() {
    try {
      await OriginFillStore.initialize();
    } catch (error) {
      if (error.code !== 'unreadable') failed(error);
    }
    await showEverything();
    await OriginFillStore.completeFirstRun();
  }

  function failed(error) {
    console.error('[OriginFill][Settings]', error);
    showToast('❌', `Settings can't be loaded: ${error.message}`);
  }

  /**
   * An unpacked install keeps running its old code after the folder is updated, until the
   * extension is reloaded. This page is read from disk, so compare the two versions.
   */
  async function checkForUpdatedFiles() {
    try {
      const running = chrome.runtime.getManifest().version;
      const response = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
      const onDisk = (await response.json()).version;
      if (!onDisk || onDisk === running) return;
      $('updateMeta').textContent = `Chrome is still running version ${running}, so autofill works the old way. ` +
        `Version ${onDisk} is in the OriginFill folder. Reload it here (this page will close), then reload your job application tab.`;
      $('reloadExtensionBtn').onclick = async () => {
        if (await mayDiscard(edited(), 'Reload without saving')) chrome.runtime.reload();
      };
      $('updateBanner').hidden = false;
    } catch (e) { /* Store installs always match */ }
  }

  // ─── Navigation ────────────────────────────────────────────────

  /** The address says which section is shown, so links from the popup and pages can go to one. */
  function setupNavigation() {
    window.addEventListener('hashchange', showCurrentSection);
    showCurrentSection();
  }

  function goTo(section) {
    window.location.hash = section;
  }

  function showCurrentSection() {
    const wanted = window.location.hash.slice(1);
    const needsProfile = !['extension', 'privacy', 'about'].includes(wanted);
    const name = $(`section-${wanted}`) && !(noProfile && needsProfile) ? wanted : 'profiles';
    document.querySelectorAll('.settings__section').forEach(s => { s.hidden = s.id !== `section-${name}`; });
    document.querySelectorAll('.settings__nav-item').forEach(item => {
      const active = item.dataset.section === name;
      item.classList.toggle('settings__nav-item--active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }

  // ─── Forms and Unsaved Edits ───────────────────────────────────

  /**
   * The sections with a form.
   *   data  what it is filled from, to notice when that changes
   *   show  fills the form
   *   read  what's in the form, to notice edits (and to save)
   */
  const FORMS = {
    personal: { data: () => activeProfile.personal, show: showPersonal, read: readPersonal },
    education: { data: () => [activeProfile.education, activeProfile.personal.country], show: showEducation, read: () => readEntries('education') },
    work: { data: () => [activeProfile.workExperience, activeProfile.personal.country], show: showWork, read: () => readEntries('work') },
    resume: { data: () => [activeProfile.id, activeProfile.resume], show: showResumes, read: () => (pendingResume ? pendingResume.name : '') },
    skills: { data: () => [activeProfile.skills, activeProfile.languages, activeProfile.certifications], show: showSkills, read: readSkills },
    // Suggested answers are worked out from the whole profile
    answers: { data: () => activeProfile, show: showAnswers, read: readAnswers },
    extension: { data: () => settings, show: showExtensionSettings, read: readExtensionSettings }
  };
  const PROFILE_FORMS = Object.keys(FORMS).filter(name => name !== 'extension');

  const shown = {};   // What each form was filled from
  const clean = {};   // What was in it right after: anything else is an edit

  function show(name) {
    keepFocus(FORMS[name].show);
    shown[name] = JSON.stringify(FORMS[name].data());
    clean[name] = JSON.stringify(FORMS[name].read());
  }

  function isEdited(name) {
    return clean[name] !== undefined && JSON.stringify(FORMS[name].read()) !== clean[name];
  }

  /** Sections with edits that aren't saved. */
  function edited() {
    return Object.keys(FORMS).filter(isEdited);
  }

  function markEdited() {
    Object.keys(FORMS).forEach(name => {
      const unsaved = isEdited(name);
      document.querySelector(`.settings__nav-item[data-section="${name}"]`).classList.toggle('settings__nav-item--edited', unsaved);
      const status = $(`section-${name}`).querySelector('.settings__save-status');
      if (status) status.textContent = unsaved ? 'Unsaved changes' : '';
    });
  }

  /** Filling a form replaces some of its controls: the cursor goes back to where it was. */
  function keepFocus(fill) {
    const before = document.activeElement;
    const section = before && before.closest('.settings__section');
    const controls = () => [...section.querySelectorAll('input, textarea, select, button')];
    const index = section ? controls().indexOf(before) : -1;
    fill();
    if (index >= 0 && !before.isConnected && controls()[index]) controls()[index].focus({ preventScroll: true });
  }

  /**
   * Show what's stored now, except over unsaved edits. One at a time, so an older look at the
   * storage never comes last.
   */
  let refreshing = Promise.resolve();
  function refresh() {
    refreshing = refreshing.then(lookAgain).catch(failed);
    return refreshing;
  }

  async function lookAgain() {
    settings = await OriginFillStore.getSettings();
    let unreadable = false;
    const stored = await OriginFillStore.getProfiles().catch(error => {
      if (error.code !== 'unreadable') throw error;
      unreadable = true;
      return [];
    });

    const before = activeProfile && activeProfile.id;
    const unsaved = edited();
    profiles = stored;
    // Edits belong to the profile they were made in
    const keep = unsaved.some(name => PROFILE_FORMS.includes(name)) && profiles.find(p => p.id === before);
    activeProfile = keep || profiles.find(p => p.id === settings.activeProfileId) || profiles[0] || null;
    const isOther = !activeProfile || activeProfile.id !== before;
    if (!activeProfile) discardEdits(PROFILE_FORMS);

    renderProfiles();
    $('addProfileBtn').disabled = unreadable;
    Object.keys(FORMS).forEach(name => {
      const ofProfile = PROFILE_FORMS.includes(name);
      if (ofProfile && !activeProfile) return;
      const changed = JSON.stringify(FORMS[name].data()) !== shown[name];
      if ((ofProfile && isOther) || (changed && !unsaved.includes(name))) show(name);
    });
    markEdited();

    const { firstName, email } = (activeProfile && activeProfile.personal) || {};
    $('welcomeBanner').hidden = !activeProfile || !!(firstName || email);
    $('unreadableBanner').hidden = !unreadable;
    if (noProfile !== !activeProfile) {
      noProfile = !activeProfile;
      showCurrentSection();
    }
  }

  /** Forget the edits in these sections: what's stored is shown again at the next refresh. */
  function discardEdits(names) {
    if (names.includes('resume')) chooseResume(null);
    names.forEach(name => { delete clean[name]; delete shown[name]; });
  }

  function showEverything() {
    discardEdits(Object.keys(FORMS));
    return refresh();
  }

  /** Whether edits may be dropped: asks when there are any. */
  async function mayDiscard(names, confirm) {
    if (names.length === 0) return true;
    const titles = names.map(name => document.querySelector(`.settings__nav-item[data-section="${name}"]`).lastChild.textContent.trim());
    return ask('Unsaved changes', `You have changes in ${titles.join(', ')} that aren't saved yet.`, confirm);
  }

  /**
   * Store a section's form.
   * @param {string} name
   * @param {() => Promise} store
   * @param {string} [message]
   * @returns {Promise<boolean>} Whether it was saved
   */
  async function save(name, store, message) {
    const form = JSON.stringify(FORMS[name].read());
    try {
      await store();
    } catch (error) {
      showToast('❌', `Not saved: ${error.message}`);
      return false;
    }
    // Typed on while it was being saved? That part is still an unsaved edit
    clean[name] = form;
    if (!isEdited(name)) delete shown[name];
    await refresh();
    if (message) showToast('✅', message);
    return true;
  }

  // ─── Profiles ──────────────────────────────────────────────────
  function renderProfiles() {
    const list = $('profilesList');
    list.innerHTML = profiles.map(p => {
      const id = escapeHtml(p.id);
      const inUse = p.id === settings.activeProfileId;
      const action = (name, icon, title) => `<button class="settings__btn settings__btn--sm settings__btn--ghost" data-action="${name}" data-id="${id}" title="${title}" aria-label="${title} ${escapeHtml(p.label)}">${icon}</button>`;
      return `
        <div class="settings__profile-card ${inUse ? 'settings__profile-card--active' : ''}" data-profile-id="${id}">
          <div class="settings__profile-color" style="background: ${escapeHtml(p.colorTag || '#2563EB')}"></div>
          <div class="settings__profile-info">
            <div class="settings__profile-name">${escapeHtml(p.label)}</div>
            ${inUse ? '<div class="settings__profile-default">Used for autofill</div>' : ''}
          </div>
          <div class="settings__profile-actions">
            ${inUse ? '' : action('use', 'Use', 'Use for autofill:')}
            ${action('edit', '✏️', 'Edit')}
            ${action('rename', '🏷️', 'Rename')}
            ${action('duplicate', '📋', 'Duplicate')}
            ${profiles.length > 1 ? action('delete', '🗑️', 'Delete') : ''}
          </div>
        </div>`;
    }).join('');
  }

  const PROFILE_ACTIONS = {
    use: switchProfile,
    edit: async (id) => { if (await switchProfile(id)) goTo('personal'); },
    rename: async (id) => {
      const profile = profiles.find(p => p.id === id);
      const label = (prompt('Profile name:', profile.label) || '').trim();
      if (!label || label === profile.label) return;
      await OriginFillStore.updateProfile(id, { label });
      await refresh();
    },
    duplicate: async (id) => {
      const copy = await OriginFillStore.duplicateProfile(id);
      await refresh();
      showToast('✅', `Profile "${copy.label}" created`);
    },
    delete: async (id) => {
      const profile = profiles.find(p => p.id === id);
      if (!await ask('Delete profile', `Delete "${profile.label}" with its answers and résumés? This cannot be undone.`, 'Delete')) return;
      if (activeProfile.id === id) discardEdits(edited().filter(name => PROFILE_FORMS.includes(name)));
      await OriginFillStore.deleteProfile(id);
      await refresh();
      showToast('🗑️', 'Profile deleted');
    }
  };

  async function onProfileClick(event) {
    const button = event.target.closest('[data-action]');
    const card = event.target.closest('.settings__profile-card');
    if (!card) return;
    try {
      await PROFILE_ACTIONS[button ? button.dataset.action : 'use'](card.dataset.profileId);
    } catch (error) {
      showToast('❌', error.message);
    }
  }

  /** Use a profile for autofill, and show it here. Returns whether that happened. */
  async function switchProfile(id) {
    if (id === activeProfile.id && id === settings.activeProfileId) return true;
    if (id !== activeProfile.id) {
      const unsaved = edited().filter(name => PROFILE_FORMS.includes(name));
      if (!await mayDiscard(unsaved, 'Switch without saving')) return false;
      discardEdits(unsaved);
    }
    await OriginFillStore.setActiveProfile(id);
    await refresh();
    return true;
  }

  async function addProfile() {
    const label = (prompt('Profile name:') || '').trim();
    if (!label) return;
    await OriginFillStore.createProfile(label);
    await refresh();
    showToast('✅', `Profile "${label}" created`);
  }

  // ─── Personal Info ─────────────────────────────────────────────

  const PERSONAL_FIELDS = {
    personalFirstName: 'firstName', personalMiddleName: 'middleName', personalLastName: 'lastName',
    personalFullName: 'fullName', personalPreferredName: 'preferredName', personalPrefix: 'prefix',
    personalEmail: 'email', personalPhone: 'phone', personalPhoneType: 'phoneType', personalPhoneCountryCode: 'phoneCountryCode',
    personalAddress: 'address', personalAddress2: 'address2', personalCity: 'city', personalState: 'state',
    personalZipCode: 'zipCode', personalCountry: 'country', personalLinkedIn: 'linkedIn', personalGithub: 'github'
  };

  const joined = (...names) => names.map(n => (n || '').trim()).filter(Boolean).join(' ');

  function showPersonal() {
    const p = activeProfile.personal;
    Object.entries(PERSONAL_FIELDS).forEach(([id, field]) => { $(id).value = p[field] || ''; });
    if (!$('personalPhoneType').value) $('personalPhoneType').value = 'Mobile';
    // Up to version 1.5 a blank full name was stored as "First Last", and stayed that way when
    // the name was corrected
    if (p.fullName === joined(p.firstName, p.lastName)) $('personalFullName').value = '';
    // …and the first website a second time, as the portfolio
    $('personalWebsites').value = [...new Set([p.portfolio, ...(p.websites || [])].filter(Boolean))].join('\n');
    suggestFullName();
  }

  function readPersonal() {
    const personal = { websites: linesOf($('personalWebsites').value), portfolio: '' };
    Object.entries(PERSONAL_FIELDS).forEach(([id, field]) => { personal[field] = $(id).value.trim(); });
    return personal;
  }

  function suggestFullName() {
    $('personalFullName').placeholder = joined($('personalFirstName').value, $('personalMiddleName').value, $('personalLastName').value) || 'John Doe';
  }

  async function savePersonal() {
    const id = activeProfile.id;
    const personal = readPersonal();
    // Work-permit answers belong to a country
    const from = OriginFillQuestions.countryOf(activeProfile.personal.country);
    const to = OriginFillQuestions.countryOf(personal.country);
    const moves = !!from && from.code !== (to && to.code);
    if (moves && isEdited('answers')) {
      showToast('⚠️', 'Save your changes in Application Answers first: the work-permit answers there depend on your country');
      return;
    }
    const faq = OriginFillFAQ.moveHome(activeProfile.faq || {}, from, to);
    const saved = await save('personal', async () => {
      await OriginFillStore.updateProfile(id, { personal, websites: personal.websites });
      if (Object.keys(faq).length > 0) await OriginFillStore.updateAnswers(id, { faq });
    }, 'Personal info saved');
    if (saved && moves && Object.keys(faq).length > 0) {
      showToast('ℹ️', `Saved. Your work-permit answers were for ${from.name}: check them for ${to ? to.name : personal.country || 'your new country'} in Application Answers`, 9000);
    }
  }

  // ─── Education and Work Experience ─────────────────────────────

  const LISTS = {
    education: {
      field: 'education', container: 'educationEntries', saved: 'Education saved',
      blank: { institution: '', degree: '', fieldOfStudy: '', startYear: '', endYear: '', gpa: '', location: '' },
      title: (edu) => edu.institution || edu.degree
    },
    work: {
      field: 'workExperience', container: 'workEntries', saved: 'Work experience saved',
      blank: { company: '', jobTitle: '', startDate: '', endDate: '', isCurrent: false, location: '', bullets: [] },
      title: (work) => [work.jobTitle, work.company].filter(Boolean).join(' at ')
    }
  };

  const isBlank = (entry) => Object.values(entry).every(value => (Array.isArray(value) ? value.every(v => !v) : !value));

  /** The entries as they are in the form, along with anything stored that the form doesn't show. */
  function readEntries(name) {
    const { field, container } = LISTS[name];
    const stored = activeProfile[field] || [];
    return [...$(container).querySelectorAll('.settings__entry')].map((entry, i) => {
      const values = {};
      entry.querySelectorAll('[data-field]').forEach(control => {
        const key = control.dataset.field;
        if (key === 'isCurrent') values[key] = control.checked;
        else if (key === 'bullets') values[key] = linesOf(control.value).map(line => line.replace(/^[•\-*]\s*/, '')).filter(Boolean);
        else values[key] = control.value.trim();
      });
      if (values.isCurrent) values.endDate = '';
      return { ...(stored[i] || {}), ...values };
    });
  }

  function saveEntries(name, entries = readEntries(name), message = LISTS[name].saved) {
    const id = activeProfile.id;
    return save(name, () => OriginFillStore.updateProfile(id, { [LISTS[name].field]: entries }), message);
  }

  async function addEntry(name) {
    if (!await saveEntries(name, [...readEntries(name), { ...LISTS[name].blank }], '')) return;
    const entries = $(LISTS[name].container).querySelectorAll('.settings__entry');
    entries[entries.length - 1].querySelector('input').focus();
  }

  async function removeEntry(name, index) {
    const entries = readEntries(name);
    const [entry] = entries.splice(index, 1);
    if (!isBlank(entry) && !await ask('Remove this entry?', `"${LISTS[name].title(entry) || 'This entry'}" will be removed from this profile.`, 'Remove')) return;
    if (entries.length === 0) entries.push({ ...LISTS[name].blank });
    await saveEntries(name, entries, 'Entry removed');
  }

  function onEntryClick(name, event) {
    const button = event.target.closest('[data-entry-action]');
    if (!button) return;
    if (button.dataset.entryAction === 'save') saveEntries(name);
    else removeEntry(name, Number(button.dataset.index));
  }

  function entryActions(entry, i, count) {
    return `
        <div class="settings__entry-actions">
          <button class="settings__btn settings__btn--sm settings__btn--ghost" data-entry-action="save" data-index="${i}">Save</button>
          ${count > 1 || !isBlank(entry) ? `<button class="settings__btn settings__btn--sm settings__btn--danger" data-entry-action="remove" data-index="${i}">Remove</button>` : ''}
        </div>`;
  }

  /** A labelled text box of an entry. */
  function entryField(entry, field, label, placeholder, { id, hint = '', attributes = '', date = false } = {}) {
    return `
            <div class="settings__field">
              <label class="settings__label" for="${id}-${field}">${label}${hint ? ` <span class="settings__label-hint">${hint}</span>` : ''}</label>
              <input class="settings__input" type="text" id="${id}-${field}" data-field="${field}" value="${escapeHtml(entry[field])}" placeholder="${escapeHtml(placeholder)}" ${attributes}>
              ${date ? '<span class="settings__date-hint" data-date-hint aria-live="polite"></span>' : ''}
            </div>`;
  }

  function showEducation() {
    const entries = activeProfile.education && activeProfile.education.length ? activeProfile.education : [LISTS.education.blank];
    $('educationEntries').innerHTML = entries.map((edu, i) => {
      const id = `edu${i}`;
      return `
      <div class="settings__entry" data-index="${i}">
        <div class="settings__entry-header">
          <div>
            <div class="settings__entry-title">${escapeHtml(edu.institution || `Education ${i + 1}`)}</div>
            <div class="settings__entry-subtitle">${escapeHtml([edu.degree, edu.fieldOfStudy].filter(Boolean).join(' · '))}</div>
          </div>
        </div>
        <div class="settings__entry-body">
          ${entryField(edu, 'institution', 'College / University', 'Full name, e.g. Vasavi College of Engineering', { id })}
          <div class="settings__row settings__row--2col">
            ${entryField(edu, 'degree', 'Degree / Course', 'B.Tech or Bachelor\'s Degree', { id, attributes: 'list="degreeOptions"' })}
            ${entryField(edu, 'fieldOfStudy', 'Field of Study / Branch', 'Computer Science', { id })}
          </div>
          <div class="settings__row settings__row--3col">
            ${entryField(edu, 'startYear', 'Start Year', '2018', { id, date: true })}
            ${entryField(edu, 'endYear', 'End Year', '2026 or 05/2026', { id, hint: '(or month/year)', date: true })}
            ${entryField(edu, 'gpa', 'GPA / CGPA', '3.8', { id })}
          </div>
          ${entryField(edu, 'location', 'Location', 'San Francisco, CA', { id })}
        </div>
        ${entryActions(edu, i, entries.length)}
      </div>`;
    }).join('');
    $('educationEntries').querySelectorAll('[data-date-hint]').forEach(updateDateHint);
  }

  function showWork() {
    const entries = activeProfile.workExperience && activeProfile.workExperience.length ? activeProfile.workExperience : [LISTS.work.blank];
    $('workEntries').innerHTML = entries.map((work, i) => {
      const id = `work${i}`;
      return `
      <div class="settings__entry" data-index="${i}">
        <div class="settings__entry-header">
          <div>
            <div class="settings__entry-title">${escapeHtml(work.jobTitle || `Position ${i + 1}`)}</div>
            <div class="settings__entry-subtitle">${escapeHtml(work.company)}</div>
          </div>
        </div>
        <div class="settings__entry-body">
          <div class="settings__row settings__row--2col">
            ${entryField(work, 'company', 'Company', 'Google', { id })}
            ${entryField(work, 'jobTitle', 'Job Title', 'Software Engineer', { id })}
          </div>
          <div class="settings__row settings__row--2col">
            ${entryField(work, 'startDate', 'Start Date', '12/2020 or Dec 2020', { id, date: true })}
            ${entryField({ endDate: work.isCurrent ? '' : work.endDate }, 'endDate', 'End Date', work.isCurrent ? 'Present' : END_PLACEHOLDER, { id, date: true, attributes: work.isCurrent ? 'disabled' : '' })}
          </div>
          <div class="settings__toggle-row" style="padding: 8px 0; border: none;">
            <span class="settings__toggle-label" style="font-size: 13px;" id="${id}-isCurrent-label">Currently working here</span>
            <label class="settings__switch">
              <input type="checkbox" data-field="isCurrent" aria-labelledby="${id}-isCurrent-label" ${work.isCurrent ? 'checked' : ''}>
              <span class="settings__switch-slider"></span>
            </label>
          </div>
          ${entryField(work, 'location', 'Location', 'Mountain View, CA', { id })}
          <div class="settings__field">
            <label class="settings__label" for="${id}-bullets">Description / Bullet Points <span class="settings__label-hint">(one per line)</span></label>
            <textarea class="settings__textarea" id="${id}-bullets" data-field="bullets" rows="4" placeholder="• Led development of...">${escapeHtml((work.bullets || []).join('\n'))}</textarea>
          </div>
        </div>
        ${entryActions(work, i, entries.length)}
      </div>`;
    }).join('');
    $('workEntries').querySelectorAll('[data-date-hint]').forEach(updateDateHint);
  }

  const END_PLACEHOLDER = '06/2024 or Jun 2024';
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /**
   * Say how a typed date will be read ("December 2020"), so a day-first or month-first mix-up
   * shows here instead of on an application. "Month of Graduation" questions need the month.
   */
  function updateDateHint(hint) {
    const input = hint.parentElement.querySelector('input');
    const value = input.value.trim();
    let text = '';
    let bad = false;
    if (value && !input.disabled) {
      const date = OriginFillFieldMapper.parseDate(value, OriginFillFieldMapper.dateOrderFor(activeProfile));
      if (!date) {
        bad = true;
        text = 'Can\'t read this date. Try 12/2020 or Dec 2020.';
      } else if (date.current) {
        text = 'Read as: still working here';
      } else {
        const month = date.month ? `${MONTH_NAMES[date.month - 1]} ` : '';
        text = `Read as: ${date.day ? `${date.day} ` : ''}${month}${date.year}`;
      }
    }
    hint.textContent = text;
    hint.classList.toggle('settings__date-hint--bad', bad);
  }

  /** What an edit in an entry changes around it. */
  function onEntryInput({ target }) {
    const entry = target.closest('.settings__entry');
    if (target.dataset.field === 'isCurrent') {
      const end = entry.querySelector('[data-field="endDate"]');
      end.disabled = target.checked;
      end.placeholder = target.checked ? 'Present' : END_PLACEHOLDER;
      if (target.checked) end.value = '';
      updateDateHint(end.parentElement.querySelector('[data-date-hint]'));
    }
    const hint = target.parentElement.querySelector('[data-date-hint]');
    if (hint) updateDateHint(hint);
  }

  // ─── Résumés ───────────────────────────────────────────────────

  const UPLOAD_HINT = $('uploadZone').querySelector('.settings__upload-hint').textContent;

  function showResumes() {
    listResumes().catch(error => showToast('❌', `Résumés can't be loaded: ${error.message}`));
  }

  async function listResumes() {
    const { id } = activeProfile;
    const resumes = await OriginFillStore.getResumes(id);
    if (!activeProfile || activeProfile.id !== id) return; // Switched meanwhile

    resumes.sort((a, b) => String(a.uploadedAt || '').localeCompare(String(b.uploadedAt || '')));
    const chosen = resumes.find(r => r.id === (activeProfile.resume || {}).defaultId) || resumes[0];
    $('resumesList').innerHTML = resumes.map(r => `
      <div class="settings__resume-card" data-resume-id="${escapeHtml(r.id)}">
        <span class="settings__resume-icon">📄</span>
        <div class="settings__resume-info">
          <div class="settings__resume-name">${escapeHtml(r.label || r.fileName)}${r === chosen ? '<span class="settings__resume-badge">Default</span>' : ''}</div>
          <div class="settings__resume-meta">${escapeHtml(r.fileName)} · Uploaded ${new Date(r.uploadedAt).toLocaleDateString()}</div>
        </div>
        ${r === chosen ? '' : '<button class="settings__btn settings__btn--sm settings__btn--ghost resume-default" title="Upload this one to applications">Make default</button>'}
        <button class="settings__btn settings__btn--sm settings__btn--ghost resume-delete" title="Delete" aria-label="Delete ${escapeHtml(r.label || r.fileName)}">🗑️</button>
      </div>
    `).join('') || '<p class="settings__answers-empty">No resume uploaded yet.</p>';

    const isFull = resumes.length >= OriginFillUI.MAX_RESUME_COUNT;
    $('uploadResumeBtn').disabled = isFull || !pendingResume;
    $('uploadResumeBtn').title = isFull ? `Maximum ${OriginFillUI.MAX_RESUME_COUNT} resumes — delete one first` : '';
  }

  async function onResumeClick(event) {
    const card = event.target.closest('.settings__resume-card');
    const id = card && card.dataset.resumeId;
    if (event.target.closest('.resume-default')) {
      await OriginFillStore.updateProfile(activeProfile.id, { resume: { ...(activeProfile.resume || {}), defaultId: id } });
      await refresh();
      await listResumes();
      showToast('✅', 'Default resume updated');
    } else if (event.target.closest('.resume-delete')) {
      const name = card.querySelector('.settings__resume-meta').textContent.split(' · ')[0];
      if (!await ask('Delete resume', `Delete "${name}"? This cannot be undone.`, 'Delete')) return;
      await OriginFillStore.deleteResume(id);
      await listResumes();
      showToast('🗑️', 'Resume deleted');
    }
  }

  /** Take a chosen file, or null to forget it. */
  function chooseResume(file) {
    $('resumeFileInput').value = ''; // The same file can be chosen again
    if (file) {
      const problem = !/\.(pdf|docx?|rtf|txt)$/i.test(file.name) ? 'Use a PDF or Word document'
        : file.size === 0 ? 'This file is empty'
        : file.size > OriginFillUI.MAX_RESUME_SIZE_MB * 1024 * 1024 ? `File too large (max ${OriginFillUI.MAX_RESUME_SIZE_MB}MB)` : '';
      if (problem) return showToast('⚠️', problem);
    }
    const nameOf = ({ name }) => name.replace(/\.[^.]+$/, '');
    const label = $('resumeLabel').value;
    const isTyped = label && !(pendingResume && label === nameOf(pendingResume));
    pendingResume = file;
    $('uploadZone').querySelector('.settings__upload-hint').textContent = file ? `Selected: ${file.name}` : UPLOAD_HINT;
    $('resumeLabel').value = !file ? '' : isTyped ? label : nameOf(file);
    $('uploadResumeBtn').disabled = !file;
    if (activeProfile) markEdited();
  }

  async function uploadResume() {
    const file = pendingResume;
    const { id } = activeProfile;
    if (!file) return;
    const label = $('resumeLabel').value.trim() || file.name;
    $('uploadResumeBtn').disabled = true; // A second click would store it twice
    try {
      await OriginFillStore.saveResume(id, {
        id: `resume_${Date.now().toString(36)}`,
        label,
        fileName: file.name,
        mimeType: file.type || '',
        fileData: await toBase64(file),
        uploadedAt: new Date().toISOString()
      });
    } catch (error) {
      $('uploadResumeBtn').disabled = false;
      showToast('⚠️', error.message);
      return;
    }
    chooseResume(null);
    await listResumes();
    showToast('✅', `Resume "${label}" uploaded`);
  }

  function toBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]); // After "data:…;base64,"
      reader.onerror = () => reject(new Error('This file can\'t be read. Choose it again.'));
      reader.readAsDataURL(file);
    });
  }

  // ─── Skills & Extras ───────────────────────────────────────────

  function showSkills() {
    $('skillsInput').value = (activeProfile.skills || []).join(', ');
    $('languagesInput').value = (activeProfile.languages || []).join(', ');
    $('certificationsInput').value = (activeProfile.certifications || []).join(', ');
  }

  function readSkills() {
    // "Frameworks: React, Vue" copied from a résumé: the part before the colon is a heading
    const skills = linesOf($('skillsInput').value).map(line => line.replace(/^[^,;:|]{1,40}:\s*/, '')).join('\n');
    return {
      skills: itemsOf(skills),
      languages: itemsOf($('languagesInput').value),
      certifications: itemsOf($('certificationsInput').value)
    };
  }

  /** The items of a pasted list, each once. Commas inside brackets belong to the item. */
  function itemsOf(text) {
    const seen = new Set();
    return text.split(/[,;|•·\n\r\t](?![^()\n]*\))/)
      .map(item => item.trim().replace(/\.+$/, '').trim())
      .filter(item => item && !seen.has(item.toLowerCase()) && seen.add(item.toLowerCase()));
  }

  // ─── Application Answers ───────────────────────────────────────

  function showAnswers() {
    const application = activeProfile.application || {};
    $('appReferralSource').value = application.referralSource || '';
    $('appPreviouslyEmployed').value = application.previouslyEmployed || '';
    renderCommonQuestions();
    renderAnswers(activeProfile.answers || []);
  }

  function readAnswers() {
    return {
      application: { referralSource: $('appReferralSource').value.trim(), previouslyEmployed: $('appPreviouslyEmployed').value },
      faq: readCommonQuestions(),
      answers: readSavedAnswers()
    };
  }

  async function saveAnswers() {
    const { application, faq, answers } = readAnswers();
    const incomplete = answers.findIndex(a => !a.question !== !a.answer);
    if (incomplete >= 0) {
      const row = $('answersList').querySelectorAll('.settings__answer-row')[incomplete];
      row.querySelector(answers[incomplete].question ? '.answer-answer' : '.answer-question').focus();
      showToast('⚠️', 'This saved answer needs both a question and an answer');
      return;
    }

    // Only what was changed here: the rest may have been answered on a page since
    const before = JSON.parse(clean.answers).faq;
    const changed = {};
    new Set([...Object.keys(before), ...Object.keys(faq)]).forEach(id => {
      if ((before[id] || '') !== (faq[id] || '')) changed[id] = faq[id] || '';
    });
    const { id } = activeProfile;
    await save('answers', () => OriginFillStore.updateAnswers(id, { application, faq: changed, answers: answers.filter(a => a.question) }), 'Answers saved');
  }

  function renderCommonQuestions() {
    $('faqList').innerHTML = OriginFillFAQ.groupedForSettings(activeProfile).map(({ group, rows }) => `
      <div class="settings__faq-group">
        <div class="settings__faq-group-title">${escapeHtml(group.title)}</div>
        ${rows.map(questionRow).join('')}
        ${rows.some(row => row.entry.byCountry) ? addCountryRow(rows) : ''}
      </div>
    `).join('');
  }

  function questionRow({ id, entry, code, question }) {
    const answers = activeProfile.faq || {};
    const current = answers[id] || '';
    const auto = entry.derive ? String(entry.derive(activeProfile, answers, '', code) || '') : '';
    const controlId = `faq-${escapeHtml(id)}`;
    if (entry.type === 'text') {
      const attributes = `class="${entry.multiline ? 'settings__textarea' : 'settings__input'} settings__faq-input${entry.multiline ? ' settings__faq-textarea' : ''}" id="${controlId}" data-faq-id="${escapeHtml(id)}" placeholder="${escapeHtml(auto ? `Auto: ${auto}` : entry.placeholder)}"`;
      return `
        <div class="settings__faq-row${entry.multiline ? ' settings__faq-row--wide' : ''}">
          <label class="settings__faq-question" for="${controlId}">${escapeHtml(question)}</label>
          ${entry.multiline ? `<textarea ${attributes} rows="5">${escapeHtml(current)}</textarea>` : `<input type="text" ${attributes} value="${escapeHtml(current)}">`}
        </div>`;
    }
    return `
      <div class="settings__faq-row">
        <span class="settings__faq-question" id="${controlId}-label">${escapeHtml(question)}</span>
        <div class="settings__segmented" role="radiogroup" aria-labelledby="${controlId}-label" data-faq-id="${escapeHtml(id)}">
          ${['', ...Object.keys(entry.choices)].map(option => `
            <label class="settings__segment${option ? '' : ' settings__segment--unset'}">
              <input type="radio" name="${controlId}" value="${escapeHtml(option)}" ${option === current ? 'checked' : ''}>
              <span>${escapeHtml(option || (auto ? `Auto: ${auto}` : 'Not set'))}</span>
            </label>`).join('')}
        </div>
      </div>`;
  }

  function addCountryRow(rows) {
    const home = OriginFillQuestions.countryOf(activeProfile.personal.country);
    const taken = new Set([home && home.code, ...rows.map(row => row.code)]);
    return `
      <div class="settings__faq-row">
        <label class="settings__faq-question" for="addCountry">Applying in another country? Add it to answer these for it too</label>
        <select class="settings__select settings__faq-input" id="addCountry">
          <option value="">Choose a country…</option>
          ${countryNames().filter(c => !taken.has(c.code)).map(c => `<option value="${c.code}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
      </div>`;
  }

  function onAddCountry({ target }) {
    if (target.id !== 'addCountry' || !target.value) return;
    const code = target.value;
    target.closest('.settings__faq-row').insertAdjacentHTML('beforebegin', OriginFillFAQ.rowsForCountry(code).map(questionRow).join(''));
    target.querySelector(`option[value="${code}"]`).remove();
    target.value = '';
    $(`faq-${OriginFillFAQ.rowsForCountry(code)[0].id}-label`).nextElementSibling.querySelector('input').focus();
  }

  function countryNames() {
    return OriginFillQuestions.COUNTRIES.map(({ code, name }) => ({ code, name: name.replace(/^the /, '') }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function readCommonQuestions() {
    const faq = {};
    $('faqList').querySelectorAll('[data-faq-id]').forEach(control => {
      const checked = control.matches('.settings__segmented') ? control.querySelector('input:checked') : control;
      if (checked && checked.value.trim()) faq[control.dataset.faqId] = checked.value.trim();
    });
    return faq;
  }

  function renderAnswers(answers) {
    $('answersList').innerHTML = answers.map((a, i) => `
      <div class="settings__answer-row">
        <input class="settings__input answer-question" type="text" value="${escapeHtml(a.question)}" placeholder="Question words, e.g. require sponsorship" aria-label="Question ${i + 1}">
        <textarea class="settings__textarea answer-answer" rows="1" placeholder="Answer, e.g. No" aria-label="Answer ${i + 1}">${escapeHtml(a.answer)}</textarea>
        <button class="settings__btn settings__btn--sm settings__btn--ghost answer-delete" title="Remove" aria-label="Remove answer ${i + 1}">🗑️</button>
      </div>
    `).join('') || '<p class="settings__answers-empty">No saved answers yet.</p>';
  }

  function readSavedAnswers() {
    return [...$('answersList').querySelectorAll('.settings__answer-row')].map(row => ({
      question: row.querySelector('.answer-question').value.trim(),
      answer: row.querySelector('.answer-answer').value.trim()
    }));
  }

  function addAnswer() {
    renderAnswers([...readSavedAnswers(), { question: '', answer: '' }]);
    [...$('answersList').querySelectorAll('.answer-question')].pop().focus();
    markEdited();
  }

  function onAnswerClick(event) {
    const button = event.target.closest('.answer-delete');
    if (!button) return;
    const index = [...$('answersList').children].indexOf(button.closest('.settings__answer-row'));
    renderAnswers(readSavedAnswers().filter((_, i) => i !== index));
    markEdited();
  }

  // ─── Extension Settings ────────────────────────────────────────

  const TOGGLES = {
    toggleAutoFill: 'autoFillOnDetect', toggleFloatingButton: 'showFloatingButton', toggleOverwrite: 'overwriteExisting',
    toggleDebug: 'debugLogging', toggleNotifications: 'showNotifications', toggleRecovery: 'recoveryEnabled'
  };
  const EVERYWHERE = { origins: ['*://*/*'] };

  function showExtensionSettings() {
    Object.entries(TOGGLES).forEach(([id, key]) => { $(id).checked = settings[key] === true; });
    $('toggleEverywhere').checked = settings.runEverywhere === true;
    chrome.permissions.contains(EVERYWHERE).then(granted => {
      if (!granted) $('toggleEverywhere').checked = false;
    }).catch(() => {});
    $('fillDelaySlider').value = settings.fillDelay;
    $('fillDelayValue').textContent = $('fillDelaySlider').value;
    $('themeSelect').value = settings.theme;
  }

  function readExtensionSettings() {
    const values = { fillDelay: Number($('fillDelaySlider').value), theme: $('themeSelect').value };
    Object.entries(TOGGLES).forEach(([id, key]) => { values[key] = $(id).checked; });
    return values;
  }

  async function saveExtensionSettings() {
    await save('extension', () => OriginFillStore.updateSettings(readExtensionSettings()), 'Settings saved');
    applyTheme();
  }

  /** Chrome only asks for a permission in direct response to a click, so this one saves at once. */
  async function onEverywhereToggle({ target }) {
    let on = target.checked;
    try {
      if (on) on = await chrome.permissions.request(EVERYWHERE);
      else await chrome.permissions.remove(EVERYWHERE);
    } catch (e) {
      on = false;
    }
    target.checked = on;
    await OriginFillStore.updateSettings({ runEverywhere: on });
    showToast(on ? '✅' : 'ℹ️', on ? 'OriginFill will look for job forms on every website' : 'OriginFill runs on known job platforms only');
  }

  async function applyTheme() {
    const { theme } = await OriginFillStore.getSettings();
    if (theme === 'dark' || theme === 'light') document.documentElement.setAttribute('data-theme', theme);
    else document.documentElement.removeAttribute('data-theme');
  }

  // ─── Privacy & Data ────────────────────────────────────────────

  async function exportData() {
    try {
      const json = JSON.stringify(await OriginFillStore.exportAllData(), null, 2);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      link.download = `originfill_backup_${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      showToast('✅', edited().length > 0 ? 'Data exported, without your unsaved changes' : 'Data exported');
    } catch (error) {
      showToast('❌', error.message);
    }
  }

  async function importBackup() {
    const input = $('importFileInput');
    const [file] = input.files;
    if (!file) return;
    const text = await file.text().catch(() => '');
    input.value = ''; // The same file can be chosen again

    let backup;
    try {
      backup = OriginFillStore.readBackup(JSON.parse(text));
    } catch (error) {
      showToast('❌', error instanceof SyntaxError ? 'This isn\'t an OriginFill backup file.' : error.message);
      return;
    }

    const date = new Date(backup.date);
    const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
    const names = backup.profiles.map(p => p.label).join(', ');
    const what = `The backup${isNaN(date) ? '' : ` of ${date.toLocaleDateString()}`} has ${count(backup.profiles.length, 'profile')} (${names}) and ${count(backup.resumes.length, 'résumé')}.`;
    if (!await ask('Replace everything with this backup?', `${what} The profiles, answers, résumés and settings you have now will be replaced.`, 'Replace')) return;

    try {
      await OriginFillStore.importData(backup);
    } catch (error) {
      showToast('❌', `Not imported, nothing was changed: ${error.message}`);
      return;
    }
    await showEverything();
    applyTheme();
    showToast('✅', 'Backup imported');
  }

  async function startFresh() {
    if (!await ask('Start with a new profile?', 'You\'ll enter your details again. The profiles that can\'t be opened stay stored, but OriginFill won\'t use them.', 'Start fresh')) return;
    await OriginFillStore.setAsideUnreadable();
    await start();
    goTo('personal');
  }

  async function clearEverything() {
    if (!await ask('Clear all data', 'This permanently deletes all profiles, answers, résumés and settings. It cannot be undone.', 'Delete everything')) return;
    await OriginFillStore.clearAllData();
    await chrome.permissions.remove(EVERYWHERE).catch(() => {});
    await start();
    applyTheme();
    showToast('🗑️', 'All data cleared');
  }

  // ─── Event Listeners ───────────────────────────────────────────
  function setupEventListeners() {
    const on = (id, event, handler) => $(id).addEventListener(event, handler);

    // Edits
    ['input', 'change'].forEach(event => $('main').addEventListener(event, markEdited));
    window.addEventListener('beforeunload', (event) => { if (edited().length > 0) event.preventDefault(); });

    on('profilesList', 'click', onProfileClick);
    on('addProfileBtn', 'click', addProfile);

    on('savePersonalBtn', 'click', savePersonal);
    ['personalFirstName', 'personalMiddleName', 'personalLastName'].forEach(id => on(id, 'input', suggestFullName));

    Object.entries(LISTS).forEach(([name, { container }]) => {
      on(container, 'click', (event) => onEntryClick(name, event));
      on(container, 'input', onEntryInput);
    });
    on('addEducationBtn', 'click', () => addEntry('education'));
    on('addWorkBtn', 'click', () => addEntry('work'));

    // Résumés
    const zone = $('uploadZone');
    on('browseBtn', 'click', () => $('resumeFileInput').click());
    on('resumeFileInput', 'change', ({ target }) => { if (target.files[0]) chooseResume(target.files[0]); });
    on('uploadResumeBtn', 'click', uploadResume);
    on('resumesList', 'click', onResumeClick);
    zone.addEventListener('dragover', (event) => { event.preventDefault(); zone.classList.add('settings__upload-zone--dragover'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('settings__upload-zone--dragover'));
    zone.addEventListener('drop', (event) => {
      event.preventDefault();
      zone.classList.remove('settings__upload-zone--dragover');
      if (event.dataTransfer.files[0]) chooseResume(event.dataTransfer.files[0]);
    });

    on('saveSkillsBtn', 'click', () => {
      const { id } = activeProfile;
      save('skills', () => OriginFillStore.updateProfile(id, readSkills()), 'Skills saved');
    });

    on('saveAnswersBtn', 'click', saveAnswers);
    on('addAnswerBtn', 'click', addAnswer);
    on('answersList', 'click', onAnswerClick);
    on('faqList', 'change', onAddCountry);

    on('fillDelaySlider', 'input', ({ target }) => { $('fillDelayValue').textContent = target.value; });
    on('toggleEverywhere', 'change', onEverywhereToggle);
    on('saveExtSettingsBtn', 'click', saveExtensionSettings);

    on('exportDataBtn', 'click', exportData);
    on('importDataBtn', 'click', () => $('importFileInput').click());
    on('unreadableImportBtn', 'click', () => $('importFileInput').click());
    on('importFileInput', 'change', importBackup);
    on('startFreshBtn', 'click', startFresh);
    on('clearDataBtn', 'click', clearEverything);
  }

  // ─── Dialog and Toast ──────────────────────────────────────────

  /** Ask before something that can't be undone. Resolves to whether it was confirmed. */
  function ask(title, text, confirm) {
    const dialog = $('confirmDialog');
    $('dialogTitle').textContent = title;
    $('dialogText').textContent = text;
    $('dialogConfirmBtn').textContent = confirm;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true }));
  }

  let toastTimer = null;

  function showToast(icon, text, duration = 4000) {
    $('toastIcon').textContent = icon;
    $('toastText').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, duration);
  }

  // ─── Utility ───────────────────────────────────────────────────

  function linesOf(text) {
    return text.split(/[\n\r]+/).map(line => line.trim()).filter(Boolean);
  }

  function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ─── Run ───────────────────────────────────────────────────────
  await init();
})();
