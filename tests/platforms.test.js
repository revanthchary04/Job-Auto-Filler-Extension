const fs = require('fs');
const path = require('path');

loadContentScripts();
loadExtensionScript(path.join(__dirname, '../utils/faq.js'));

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const classify = (label) => OriginFillFieldMapper.classifyText({ label }).fieldType;
const faqId = (question, context) => (OriginFillFAQ.match(question, context) || {}).id || null;

describe('Job platforms', () => {
  const matchHosts = manifest.content_scripts.flatMap(entry => entry.matches).map(m => m.split('://')[1].split('/')[0]);

  it('every platform OriginFill names is in the manifest', () => {
    OriginFillPlatforms.forEach(platform => platform.hosts.forEach(host => {
      expect(matchHosts.some(m => m === host || m === `*.${host}`)).toBe(true);
    }));
  });

  it('runs in embedded application frames too', () => {
    expect(manifest.content_scripts.every(entry => entry.all_frames)).toBe(true);
  });

  it('only asks for every website when the person turns it on', () => {
    expect(manifest.host_permissions).not.toContain('*://*/*');
    expect(manifest.host_permissions).not.toContain('<all_urls>');
    expect(manifest.optional_host_permissions).toEqual(['*://*/*']);
  });

  it('keeps careers-only platforms to their careers pages', () => {
    const matches = manifest.content_scripts[0].matches;
    expect(matches).toContain('*://*.bamboohr.com/careers*');
    expect(matches).toContain('*://*.oraclecloud.com/hcmUI/CandidateExperience/*');
    expect(matches).toContain('*://careers.oracle.com/*');
    expect(matches.some(m => ['*://*.bamboohr.com/*', '*://*.oraclecloud.com/*', '*://*.oracle.com/*'].includes(m))).toBe(false);
  });
});

describe('More common questions', () => {
  it.each([
    ['Pronouns', 'pronouns'],
    ['What are your pronouns?', 'pronouns'],
    ['Cover Letter', 'coverLetter'],
    ['Summary', 'summary'],
    ['Do you have a valid driver\'s license?', 'driversLicense'],
    ['Do you currently hold an active security clearance?', 'securityClearance'],
    ['Are you willing to undergo a drug screening?', 'drugTest'],
    ['What is your preferred work arrangement?', 'workMode'],
    ['Are you comfortable working from the office three days a week?', 'onsite'],
    ['Are you able to work US Eastern hours?', 'workHours'],
    ['Are you currently serving your notice period?', 'servingNotice'],
    ['What is your notice period?', 'noticePeriod'],
    ['Reason for job change', 'reasonForChange'],
    ['Class 10 percentage', 'tenthScore'],
    ['12th / Intermediate marks (%)', 'twelfthScore'],
    ['Year of passing 10th', 'tenthYear'],
    ['Number of active backlogs', 'backlogs'],
    ['Do you have any gap in your education?', 'educationGap'],
    ['Date of Birth', 'dateOfBirth'],
    ["Father's Name", 'parentName'],
    ['Marital Status', 'maritalStatus'],
    ['Relevant experience (years)', 'totalExperience'],
    ['Which of our offices would you like to work from?', 'preferredLocation'],
    ['Can you confirm that everything in this application is true?', 'consent'],
    ['Do you have experience with React?', 'skillExperience']
  ])('"%s" → %s', (question, expected) => {
    expect(faqId(question)).toBe(expected);
  });

  it('recognises gender from its options', () => {
    expect(faqId('Please select', 'Please select Male Female Decline to self-identify')).toBe('gender');
  });

  it('answers "experience with …" from your skills, and asks nothing otherwise', () => {
    const profile = { skills: ['Python', 'C++', 'React'], faq: {} };
    expect(OriginFillFAQ.find(profile, 'Do you have experience with React?').answer).toBe('Yes');
    expect(OriginFillFAQ.find(profile, 'Do you have professional experience in C++?').answer).toBe('Yes');
    expect(OriginFillFAQ.find(profile, 'Do you have experience with React Native?')).toBeNull();
    expect(OriginFillFAQ.find(profile, 'Do you have experience with Kubernetes?')).toBeNull();
  });

  it('reads 10th / 12th scores from education entries when present', () => {
    const profile = { education: [{ degree: 'B.Tech', gpa: '8.6' }, { degree: '12th / Intermediate', gpa: '91%', endYear: '2018' }], faq: {} };
    expect(OriginFillFAQ.find(profile, '12th percentage').answer).toBe('91%');
    expect(OriginFillFAQ.find(profile, 'Year of passing 12th').answer).toBe('2018');
    expect(OriginFillFAQ.find(profile, '10th percentage').answer).toBe('');
  });

  it('a "0" backlogs answer also answers "Do you have any backlogs?"', () => {
    expect(OriginFillFAQ.find({ faq: { backlogs: '0' } }, 'Do you have any backlogs?').candidates).toEqual(expect.arrayContaining(['0', 'No', 'None']));
  });

  it('keeps school exams away from your degree fields', () => {
    expect(classify('10th CGPA')).toBeNull();
    expect(classify('Year of passing 12th')).toBeNull();
    expect(classify('CGPA')).toBe('gpa');
  });
});

describe('Current location', () => {
  const profile = { personal: { city: 'Hyderabad', state: 'Telangana', country: 'India' } };

  it.each([
    'Where are you currently located?',
    'What is your location?',
    'From where do you intend to work?',
    'Current location',
    'Where do you currently live?'
  ])('"%s"', (label) => {
    expect(classify(label)).toBe('currentLocation');
  });

  it('is "City, State, Country", searched by city in type-ahead boxes', () => {
    const value = OriginFillFieldMapper.resolveFieldValue(profile, 'currentLocation');
    expect(value).toBe('Hyderabad, Telangana, India');
    const aliases = OriginFillFieldMapper.getValueAliases('currentLocation', value);
    expect(aliases[0]).toBe('Hyderabad');
    expect(aliases).toEqual(expect.arrayContaining(['Hyderabad, India', 'India']));
  });

  it('a preferred office is not where you live', () => {
    expect(classify('Office Location (City) First Preference')).toBeNull();
  });
});

describe('Upload boxes', () => {
  const fileField = (label) => {
    document.body.innerHTML = `<label for="f">${label}</label><input type="file" id="f" accept=".pdf,.docx">`;
    return OriginFillFieldMapper.detectFieldType(document.getElementById('f')).fieldType;
  };

  it('only the résumé box gets your résumé', () => {
    expect(fileField('Resume/CV')).toBe('resume');
    expect(fileField('Autofill from resume')).toBeNull();
    expect(fileField('Upload your resume to autofill the application')).toBeNull();
    expect(fileField('Cover letter')).toBeNull();
    expect(fileField('Photograph')).toBeNull();
    expect(fileField('Aadhaar card')).toBeNull();
  });
});

describe('Group questions', () => {
  it('finds the question above tick boxes and radio buttons that have no legend', () => {
    document.body.innerHTML = `
      <div class="q"><div class="label">Pronouns</div>
        <ul><li><label><input type="checkbox" name="p" value="He/him"> He/him</label></li>
            <li><label><input type="checkbox" name="p" value="She/her"> She/her</label></li></ul></div>
      <fieldset><label class="heading">Gender</label>
        <div><input type="radio" id="m" name="g"><label for="m">Male</label></div>
        <div><input type="radio" id="f" name="g"><label for="f">Female</label></div></fieldset>`;
    const fields = OriginFillGeneric.getFields({ profile: { faq: {} } });
    expect(fields.map(f => [f.control, f.label])).toEqual([['checkboxGroup', 'Pronouns'], ['radio', 'Gender']]);
  });
});

describe('Every-website sniffer', () => {
  const sniff = (html, title) => {
    delete window.__originfillSniffer;
    document.body.innerHTML = html;
    document.title = title;
    const sent = [];
    global.chrome = { runtime: { sendMessage: (msg) => { sent.push(msg); return Promise.resolve(); } } };
    loadExtensionScript(path.join(ROOT, 'content/sniffer.js'));
    return sent;
  };

  it('asks for OriginFill on a job application form', () => {
    const sent = sniff('<form><input name="first_name"><input type="email" name="email"><input type="tel"><input type="file" name="resume"></form>', 'Apply — Acme Careers');
    expect(sent).toEqual([{ type: 'INJECT_RUNTIME' }]);
  });

  it('reads the text next to the boxes when their names say nothing', () => {
    const box = (text, type = 'text') => `<div><span>${text}</span><div><input type="${type}" name="q${text.length}"></div></div>`;
    expect(sniff(`<form>${box('Full name')}${box('Email address')}${box('Phone')}${box('City')}</form>`, 'Join us — current openings')).toHaveLength(1);
    expect(sniff('<form><label>Full name <input></label><label>E-mail <input></label><label>Mobile <input></label></form>', 'Careers')).toHaveLength(1);
  });

  it('leaves a page alone where OriginFill is running', () => {
    window.__originfillSummary = () => ({});
    expect(sniff('<form><input name="first_name"><input type="email"><input type="file" name="resume"></form>', 'Apply')).toEqual([]);
    delete window.__originfillSummary;
  });

  it('stays quiet on a newsletter or search box', () => {
    expect(sniff('<form><input type="email" name="email"><button>Subscribe</button></form>', 'Acme blog')).toEqual([]);
    expect(sniff('<form><input type="search" name="q"><input name="location"><select><option>All</option></select></form>', 'Shop')).toEqual([]);
  });
});
