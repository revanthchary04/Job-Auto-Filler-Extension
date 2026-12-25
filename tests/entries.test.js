/** Forms that take one job, school or skill at a time: which buttons add one, and what is there already. */
const path = require('path');

loadContentScripts();
loadExtensionScript(path.join(__dirname, '../content/detector.js'));

const PROFILE = {
  id: 'p',
  personal: { firstName: 'Asha', lastName: 'Verma' },
  workExperience: [
    { company: 'Numpy Labs', jobTitle: 'Software Engineer', startDate: '2024-07', isCurrent: true },
    { company: 'Acme Analytics', jobTitle: 'Software Intern', startDate: '2024-01', endDate: '2024-06' }
  ],
  education: [
    { institution: 'Osmania University', degree: 'MCA', fieldOfStudy: 'Computer Applications', startYear: '08/2022', endYear: '05/2024' },
    { institution: 'Sri Chaitanya Degree College', degree: 'BCA', fieldOfStudy: 'Computer Applications', startYear: '06/2019', endYear: '04/2022' }
  ],
  skills: ['Python', 'HTML, CSS']
};

const show = (html) => { document.body.innerHTML = `<form>${html}</form>`; };

describe('the buttons that add an entry', () => {
  const added = (html) => {
    show(html);
    return OriginFillEntries.findAdds().map(({ section }) => section);
  };
  test.each([
    ['<button type="button">Add education</button>', 'education'],
    ['<button type="button">+ Add another job</button>', 'work'],
    ['<button type="button">Add Work Experience</button>', 'work'],
    ['<button type="button">Insert qualification</button>', 'education'],
    ['<button type="button">Add skill</button>', 'skills'],
    ['<a href="#" role="button">Add Employment</a>', 'work'],
    ['<h3>Education</h3><button type="button">Add</button>', 'education'],
    ['<h3>Work Experience</h3><button type="button">+</button>', 'work'],
    ['<fieldset><legend>Employment history</legend><button type="button">Add another</button></fieldset>', 'work'],
    ['<section aria-label="Skills"><button type="button" aria-label="Add">＋</button></section>', 'skills'],
    ['<h3>Education</h3><button type="button" aria-label="Add an entry to the Educational Details section. 0 of 10 used">Add</button>', 'education']
  ])('%s', (html, section) => expect(added(html)).toEqual([section]));

  test.each([
    '<h3>Languages</h3><button type="button">Add</button>',
    '<h3>Certifications</h3><button type="button">Add another</button>',
    '<h3>Education</h3><p>…</p><h3>References</h3><button type="button">Add</button>',
    '<button type="button">Add photo</button>',
    '<button type="button">Add to favourites</button>',
    '<button type="button">Add a company website</button>',
    '<button type="button">Save education</button>',
    '<button type="submit">Submit work experience</button>',
    '<a href="/candidate/education/new">Add education</a>', // Leaves the page
    '<button type="button" disabled>Add experience</button>',
    '<button type="button" aria-expanded="true">Add experience</button>', // Open already: pressed again, it closes
    '<ul role="listbox"><li role="option"><button type="button">Add skill</button></li></ul>'
  ])('not %s', (html) => expect(added(html)).toEqual([]));
});

describe('what a list holds already', () => {
  /** [entries it shows, entries it lacks, entries that may be there in other words] */
  const compared = (section, inside, add = 'Add') => {
    show(`<input type="email" id="mail"><section aria-label="${{ work: 'Work experience', education: 'Education', skills: 'Skills' }[section]}">${inside}<button type="button">${add}</button></section>`);
    const field = OriginFillGeneric.getFields({ profile: PROFILE }).find(({ control }) => control === 'entries');
    const { shown, left, doubtful } = OriginFillEntries.compare(field.list, PROFILE);
    return [shown, left, doubtful].map(entries => entries.map(entry => entry.short));
  };
  const tile = (...lines) => `<div class="card">${lines.map(line => `<p>${line}</p>`).join('')}<button type="button">Edit</button><button type="button">Delete</button></div>`;
  const row = (...cells) => `<tr>${cells.map(cell => `<td>${cell}</td>`).join('')}</tr>`;
  const [NUMPY, ACME, OSMANIA, CHAITANYA] = ['Numpy Labs', 'Acme Analytics', 'Osmania University', 'Sri Chaitanya Degree College'];

  test.each([
    ['nothing yet', 'work', '', [[], [NUMPY, ACME], []]],
    ['one of two jobs', 'work', tile('Software Intern', ACME, '01/2024 – 06/2024'), [[ACME], [NUMPY], []]],
    ['both, without dates', 'work', tile('Software Engineer', NUMPY) + tile('Software Intern', ACME), [[NUMPY, ACME], [], []]],
    ['a job of someone\'s own', 'work', tile('Sales Associate', 'Bharat Retail', '2015 – 2016'), [[], [NUMPY, ACME], []]],
    ['a job in other words', 'work', tile('SWE Intern', 'Acme Pvt Ltd', '2024'), [[], [NUMPY], [ACME]]],
    ['a school the form calls "Other"', 'education', tile('Computer Applications', 'Other'), [[OSMANIA], [], [CHAITANYA]]],
    ['rows of a table, nothing to press in them', 'work', `<table><tbody>${row('Software Engineer', NUMPY, '07/2024 – Present')}</tbody></table>`, [[NUMPY], [ACME], []]],
    ['skills kept together', 'skills', tile('CSS, HTML'), [['HTML', 'CSS'], ['Python'], []]]
  ])('%s', (_, section, inside, expected) => expect(compared(section, inside)).toEqual(expected));

  const block = (company, title, hidden) => `<div class="job"${hidden ? ' hidden' : ''}><label>Company<input value="${company}"></label><label>Job title<input value="${title}"></label></div>`;
  const tabs = (...names) => `<div role="tablist">${names.map((name, i) => `<button type="button" role="tab" aria-selected="${i === names.length - 1}">${name}</button>`).join('')}</div>`;
  test.each([
    ['an entry folded up under its name', `<button type="button" aria-expanded="false">Software Engineer – ${NUMPY}</button>${block('', '')}`, [[NUMPY], [], []]],
    ['one behind another tab, its boxes still in the page', tabs('1', '2') + block(NUMPY, 'Software Engineer', true) + block('', ''), [[NUMPY], [], []]],
    ['one behind a tab that only has a number', tabs('Job 1', 'Job 2') + block(ACME, 'Software Intern'), [[], [], [NUMPY]]],
    ['an empty copy the page keeps for later', block('', '', true) + block('', ''), [[], [ACME], []]]
  ])('%s', (_, inside, expected) => expect(compared('work', inside, 'Add another')).toEqual(expected)); // The open block has the entry that isn't listed here
});

describe('a form with room for one, saved by the person', () => {
  const row = (label, id, value = '') => `<label for="${id}">${label}</label><input id="${id}" value="${value}">`;
  const SCHOOL = (values = []) => `<h2>Education</h2>${['School', 'Degree', 'Field of study', 'CGPA'].map((label, i) => row(label, `s${i}`, values[i])).join('')}`;
  /** The school that goes in now, or null when the form isn't one of these. */
  const turnOf = (html) => {
    show(html);
    OriginFillTurns.begin();
    OriginFillTurns.assign(OriginFillGeneric.getFields({ profile: PROFILE }), PROFILE);
    const [form] = OriginFillTurns.describe();
    return form ? form.turn : null;
  };
  const press = (html) => {
    document.body.insertAdjacentHTML('beforeend', html);
    return OriginFillTurns.notePress([document.body.lastElementChild], 'click');
  };
  const MCA = SCHOOL(['Osmania University', 'MCA', 'Computer Applications', '']);
  const BCA = SCHOOL(['Sri Chaitanya Degree College', 'BCA', 'Computer Applications', '']);
  let address = 0;
  beforeEach(() => window.history.replaceState(null, '', `/apply/${++address}`)); // What went in counts for one address

  it('gets the next one each time it comes back empty', () => {
    expect(turnOf(SCHOOL())).toBe(0);
    turnOf(MCA);
    OriginFillTurns.settle();
    expect(turnOf(MCA)).toBe(0); // Not saved yet
    expect(press('<button>Save</button>')).toBe(true);
    expect(turnOf(SCHOOL())).toBe(1);
    turnOf(BCA);
    OriginFillTurns.settle();
    press('<button>Save</button>');
    expect(turnOf(SCHOOL())).toBe(2); // None left
    expect(OriginFillTurns.isDone()).toBe(true);
    expect(OriginFillTurns.describe()[0].entries.map(entry => entry.isIn)).toEqual([true, true]);
  });

  it('gets the same one again when nothing was saved', () => {
    turnOf(MCA);
    OriginFillTurns.settle();
    expect(turnOf(SCHOOL())).toBe(0);
    ['<button>Cancel</button>', '<button>Clear form</button>', '<a href="/jobs">See all openings</a>'].forEach(html => expect(press(html)).toBe(false));
    expect(turnOf(SCHOOL())).toBe(0);
  });

  it.each([
    '<button>Save and close</button>', '<button aria-label="Next"></button>', '<input type="submit" value="Weiter">', '<a href="#">Save</a>', '<a href="javascript:void(0)">Update</a>', '<div role="button">+</div>'
  ])('%s may save it', (html) => {
    turnOf(MCA);
    OriginFillTurns.settle();
    expect(press(html)).toBe(true);
  });

  it('starts anew at another address, and goes on where a page was left', () => {
    turnOf(MCA);
    OriginFillTurns.settle();
    press('<button>Save</button>');
    const kept = OriginFillTurns.toKeep();
    window.history.replaceState(null, '', `/apply/${++address}`);
    expect(turnOf(SCHOOL())).toBe(0);
    window.history.replaceState(null, '', `/apply/${++address}`);
    OriginFillTurns.resume(JSON.parse(JSON.stringify(kept)));
    expect(turnOf(SCHOOL())).toBe(1);
  });

  it('starts with the first one again for another application at the same address', () => {
    const page = (name, school) => `${row('First name', 'n', name)}${row('Email', 'm', name && 'asha@example.com')}${school}`;
    turnOf(page('Asha', MCA));
    OriginFillTurns.settle();
    press('<button>Submit</button>');
    expect(turnOf(page('Asha', SCHOOL()))).toBe(1); // Your name is still there
    expect(turnOf(page('', SCHOOL()))).toBe(0);

    turnOf(MCA);
    OriginFillTurns.settle();
    press('<button>Submit</button>');
    OriginFillTurns.forget(); // "Thank you for applying"
    expect(turnOf(SCHOOL())).toBe(0);
  });

  it('holds the one the person picked', () => {
    show(SCHOOL());
    OriginFillTurns.begin({ section: 'education', index: 1 });
    const fields = OriginFillTurns.assign(OriginFillGeneric.getFields({ profile: PROFILE }), PROFILE);
    expect(fields.map(field => field.index)).toEqual([1, 1, 1, 1]);
  });

  it.each([
    ['a question or two about you', `<h2>Education</h2>${row('School', 'a')}${row('Degree', 'b')}`],
    ['the highest degree', `<h2>Education</h2>${row('College', 'a')}${row('Highest degree', 'b')}${row('CGPA', 'c')}`],
    ['the current job', `<h2>Work</h2>${row('Current company', 'a')}${row('Current job title', 'b')}${row('Working there since', 'c')}`],
    ['a form that says which one it is', SCHOOL().replace('Education', 'Education 2')],
    ['a list with a button for more', `${SCHOOL()}<button type="button">Add education</button>`],
    ['two forms', SCHOOL() + SCHOOL().replace(/s(\d)/g, 't$1')]
  ])('not %s', (_, html) => expect(turnOf(html)).toBeNull());
});
