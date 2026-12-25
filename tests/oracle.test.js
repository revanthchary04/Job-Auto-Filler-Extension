/** Oracle Recruiting's lists of jobs, schools and skills: what they show, beside what the profile has. */
const path = require('path');

loadContentScripts();
loadExtensionScript(path.join(__dirname, '../content/detector.js'));

const PROFILE = {
  id: 'p',
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', startDate: '2022-07', isCurrent: true },
    { company: 'Acme Analytics', jobTitle: 'Software Intern', startDate: '2022-01', endDate: '2022-06' }
  ],
  education: [
    { institution: 'Osmania University', degree: 'B.Tech', fieldOfStudy: 'Computer Science', startYear: '08/2018', endYear: '05/2022' },
    { institution: 'Narayana Junior College', degree: 'Intermediate', fieldOfStudy: 'MPC', startYear: '06/2016', endYear: '04/2018' }
  ],
  skills: ['Python', 'C++', 'SQL']
};

const TYPES = { work: 129, education: 106, skills: 134 };
const tile = ([title, subtitle = '', state]) => `<li class="apply-flow-profile-item-tile${state === 'open' ? ' apply-flow-profile-item-tile--active' : ''}"${state === 'incomplete' ? ' data-profile-item-invalid="true"' : ''}>
  <div class="apply-flow-profile-item-tile__summary-title">${title}</div><div class="apply-flow-profile-item-tile__summary-subtitle">${subtitle}</div></li>`;
/** A list of its own, with the entries it shows and the form that is open. */
const listOf = (section, tiles = [], { form = '', required = false } = {}) => `<div class="apply-flow-block"><h2 class="apply-flow-block__title${required ? ' apply-flow-block__title--required' : ''}">Your entries</h2>
  <div class="profile-item-container"><ul>${tiles.map(tile).join('')}</ul><button type="button" data-qa="add${TYPES[section]}">Add ${section}</button>${form}</div></div>`;
const formWith = (boxes, save) => `<div class="profile-item-content">${boxes}<button type="button" class="save-btn">${save}</button><button type="button" class="cancel-btn">Cancel</button></div>`;

const item = ([title, subtitle, period = '']) => `<div class="beautiful-timeline-item"><div class="beautiful-timeline-item__title">${title}</div><div class="beautiful-timeline-item__subtitle">${subtitle}</div>
  <div class="beautiful-timeline-item__info"><span class="oj-helper-hidden-accessible">${period}</span></div></div>`;
/** Jobs and schools together, jobs on the left. */
const timelineOf = (jobs, schools, form = '') => `<div class="timeline-container"><button type="button" id="timeline-add-experience-button">Add Experience</button><button type="button" id="timeline-add-education-button">Add Education</button>
  <div class="beautiful-timeline"><div class="beautiful-timeline__column beautiful-timeline__column--left">${jobs.map(item).join('')}</div><div class="beautiful-timeline__column beautiful-timeline__column--right">${schools.map(item).join('')}</div></div>${form}</div>`;

const listsIn = (html) => {
  document.body.innerHTML = html;
  return OriginFillOracle.findLists();
};
/** [entries the list shows, entries it's missing, tiles that aren't from the profile, entries one of those may be] */
const compared = (list, profile = PROFILE) => {
  const { shown, left, others, doubtful } = OriginFillOracle.compare(list, profile);
  return [shown.map(entry => entry.short), left.map(entry => entry.short), others.map(other => other.title), ...(doubtful.length ? [doubtful.map(entry => entry.short)] : [])];
};

describe('jobs in a list', () => {
  test.each([
    ['none yet', [], [[], ['Numpy Labs', 'Acme Analytics'], []]],
    ['one of them', [['Software Engineer', 'Numpy Labs 07/2022 - Present']], [['Numpy Labs'], ['Acme Analytics'], []]],
    ['with the company\'s full name', [['Software Engineer', 'Numpy Labs Pvt Ltd 07/2022 - Present']], [['Numpy Labs'], ['Acme Analytics'], []]],
    ['without dates', [['Software Intern', 'Acme Analytics']], [['Acme Analytics'], ['Numpy Labs'], []]],
    ['the same job in other years', [['Software Engineer', 'Numpy Labs 02/2015 - 03/2017']], [[], ['Numpy Labs', 'Acme Analytics'], ['Software Engineer']]],
    ['in other words', [['SWE Intern', 'Acme Analytics 01/2022 - 06/2022']], [[], ['Numpy Labs'], ['SWE Intern'], ['Acme Analytics']]],
    ['under the company\'s other name', [['Software Engineer', 'NL 07/2022 - Present']], [[], ['Acme Analytics'], ['Software Engineer'], ['Numpy Labs']]],
    ['the same title elsewhere', [['Software Engineer', 'Initech 07/2022 - Present']], [[], ['Numpy Labs', 'Acme Analytics'], ['Software Engineer']]]
  ])('%s', (_, tiles, expected) => expect(compared(listsIn(listOf('work', tiles))[0])).toEqual(expected));

  it('two times at one company are two entries', () => {
    const again = { ...PROFILE, workExperience: [{ ...PROFILE.workExperience[0] }, { ...PROFILE.workExperience[0], isCurrent: false, startDate: '2018-02', endDate: '2019-03' }] };
    const [list] = listsIn(listOf('work', [['Software Engineer', 'Numpy Labs 02/2018 - 03/2019']]));
    expect(OriginFillOracle.compare(list, again).left.map(entry => entry.index)).toEqual([0]);
  });
});

describe('schools in a list', () => {
  test.each([
    ['one of them', [['Computer Science', 'Osmania University 08/2018 - 05/2022']], [['Osmania University'], ['Narayana Junior College'], []]],
    ['by its degree', [['Bachelor of Technology', 'Osmania University 08/2018 - 05/2022']], [['Osmania University'], ['Narayana Junior College'], []]],
    ['a college the form doesn\'t have', [['MPC', 'Other 06/2016 - 04/2018']], [['Narayana Junior College'], ['Osmania University'], []]],
    ['the same without dates', [['MPC', 'Other']], [['Narayana Junior College'], ['Osmania University'], []]],
    ['another subject at your college', [['History', 'Osmania University']], [[], ['Narayana Junior College'], ['History'], ['Osmania University']]],
    ['another subject at another school', [['History', 'Stanford University 08/2008 - 05/2012']], [[], ['Osmania University', 'Narayana Junior College'], ['History']]],
    ['all of it in other words, in the same years', [['Computers', 'OU College 08/2018 - 05/2022']], [[], ['Narayana Junior College'], ['Computers'], ['Osmania University']]]
  ])('%s', (_, tiles, expected) => expect(compared(listsIn(listOf('education', tiles))[0])).toEqual(expected));
});

it('skills are told apart by name', () => {
  expect(compared(listsIn(listOf('skills', [['python'], ['C'], ['MySQL']]))[0])).toEqual([['Python'], ['C++', 'SQL'], ['C', 'MySQL']]);
});

describe('jobs and schools in one timeline', () => {
  const JOBS = [['Software Engineer', 'Numpy Labs', 'From 07/2022 to Present'], ['Software Intern', '', 'From 01/2022 to 06/2022']];

  it('each has its side; a job of a few months shows no company', () => {
    const [work, education] = listsIn(timelineOf(JOBS, [['Computer Science', 'Osmania University', 'From 08/2018 to 05/2022']]));
    expect([compared(work), compared(education)]).toEqual([[['Numpy Labs', 'Acme Analytics'], [], []], [['Osmania University'], ['Narayana Junior College'], []]]);
  });

  it('takes one entry at a time', () => {
    const [work, education] = listsIn(timelineOf([], [], `<div class="standard-apply-flow-timeline-form"><input name="employerName"><button type="button" class="save-btn">Add Experience</button></div>`));
    expect([!!OriginFillOracle.formOf(work), OriginFillOracle.formOf(education)]).toEqual([true, null]);
    expect([OriginFillOracle.isBusy(work), OriginFillOracle.isBusy(education)]).toEqual([false, true]);
  });
});

describe('an open form', () => {
  it('is for a new entry, or for one in the list', () => {
    const [adding] = listsIn(listOf('work', [], { form: formWith('<input name="employerName">', 'Add work') }));
    expect([OriginFillOracle.isNew(adding), OriginFillOracle.openedEntry(adding, PROFILE)]).toEqual([true, null]);
    const [changing] = listsIn(listOf('work', [['Software Intern', 'Acme Analytics', 'open']], { form: formWith('<input name="employerName">', 'Save') }));
    expect([OriginFillOracle.isNew(changing), OriginFillOracle.openedEntry(changing, PROFILE).short]).toEqual([false, 'Acme Analytics']);
  });

  it('goes with its list, not with the page', () => {
    listsIn(`<label for="a">City</label><input id="a">${listOf('work', [], { form: formWith('<label for="b">Employer Name</label><input id="b" name="employerName">', 'Add work') })}`);
    expect(OriginFillGeneric.getFields({ profile: PROFILE }).map(field => field.fieldType)).toEqual(['city', 'workList']);
  });
});

describe('the plan for a step', () => {
  const planOf = (html, profile = PROFILE) => {
    document.body.innerHTML = html;
    return OriginFillFiller.describeFields(profile, 'generic').map(row => [row.fieldType, row.action, row.value || row.note]);
  };

  it('adds what the lists are missing', () => {
    expect(planOf(listOf('education', [['MPC', 'Other 06/2016 - 04/2018']]) + listOf('work', [['Software Engineer', 'Numpy Labs 07/2022 - Present']]) + listOf('skills', [['SQL']]),
      { ...PROFILE, education: [{ ...PROFILE.education[0], fieldOfStudy: '' }, PROFILE.education[1]] })).toEqual([
      ['educationList', 'fill', 'B.Tech, Osmania University'],
      ['workList', 'fill', 'Software Intern, Acme Analytics'],
      ['skillsList', 'fill', 'Python; C++']
    ]);
  });

  it('leaves a list that has everything, and completes an entry that lacks something', () => {
    const jobs = (state) => listOf('work', [['Software Engineer', 'Numpy Labs 07/2022 - Present', state], ['Software Intern', 'Acme Analytics 01/2022 - 06/2022']]);
    expect(planOf(jobs())).toEqual([['workList', 'leave', '']]);
    expect(planOf(jobs('incomplete'))).toEqual([['workList', 'fill', 'Software Engineer, Numpy Labs']]);
  });

  it('leaves out a job that may be there in other words', () => {
    document.body.innerHTML = listOf('work', [['SWE Intern', 'Acme Analytics 01/2022 - 06/2022']]);
    expect(OriginFillFiller.describeFields(PROFILE, 'generic').map(row => [row.action, row.value, row.note])).toEqual([['fill', 'Software Engineer, Numpy Labs',
      'Not added: Software Intern, Acme Analytics — "SWE Intern" in this list may be it in other words. Add what\'s missing yourself']]);
  });

  it('two degrees in one subject can\'t be told apart by a list without dates', () => {
    const twice = { ...PROFILE, education: [{ institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications' }, { institution: 'Sri Chaitanya Degree College', degree: 'BCA', fieldOfStudy: 'Computer Applications' }] };
    const [list] = listsIn(listOf('education', [['Computer Applications', 'Other']]));
    expect(OriginFillOracle.compare(list, twice).doubtful.map(entry => entry.data.degree)).toEqual(['BCA']);
    const [both] = listsIn(listOf('education', [['Computer Applications', 'Other'], ['Computer Applications', 'Other']]));
    expect(OriginFillOracle.compare(both, twice)).toMatchObject({ left: [], doubtful: [], others: [] });
  });

  it('an empty profile is only worth a word where the step asks for an entry', () => {
    const none = { ...PROFILE, workExperience: [], skills: [] };
    expect(planOf(listOf('work', [], { required: true }) + listOf('skills'), none)).toEqual([
      ['workList', 'skip', 'Your profile has no work experience — add it in Settings → Work Experience'], ['skillsList', 'leave', '']
    ]);
  });
});

describe('a step that only holds lists', () => {
  const APPLY = '/en/sites/jobsearch/job/1234/apply';

  it('is part of the application begun before it', () => {
    window.history.pushState({}, '', `${APPLY}/section/2`);
    document.body.innerHTML = listOf('work');
    expect(OriginFillDetector.looksLikeApplication()).toBe(false);
    sessionStorage.setItem('originfill_application', `${window.location.origin}${APPLY}/section/1`);
    expect(OriginFillDetector.looksLikeApplication()).toBe(true);
    document.body.innerHTML = '<p>Thank you.</p>';
    expect(OriginFillDetector.looksLikeApplication()).toBe(false);
    sessionStorage.clear();
    window.history.pushState({}, '', '/');
  });
});
