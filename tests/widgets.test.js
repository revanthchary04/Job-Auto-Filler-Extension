/** Skill boxes that make a tag of each answer, and date boxes that open a calendar: recognised, and read back. */
const path = require('path');

loadContentScripts();
loadExtensionScript(path.join(__dirname, '../content/detector.js'));

const boxIn = (html) => {
  document.body.innerHTML = `<form>${html}</form>`;
  return document.querySelector('#x');
};

describe('boxes that take one answer at a time', () => {
  test.each([
    '<label for="x">Skills</label><input id="x" placeholder="Type a skill and press Enter">',
    '<label for="x">Skills</label><input id="x" placeholder="Add a skill">',
    '<label for="x">Skills</label><input id="x"><small>Hit enter to add each skill</small>',
    '<label for="x">Skills</label><div class="tags-input"><input id="x"></div>',
    '<label for="x">Skills</label><div><span>Java <button type="button" aria-label="Remove Java">×</button></span><input id="x"></div>',
    '<label for="x">Skills</label><div class="tagify"><span id="x" contenteditable="true" data-placeholder="Skills"></span></div>'
  ])('%s', (html) => expect(OriginFillTags.isTagBox(boxIn(html))).toBe(true));

  test.each([
    '<label for="x">Skills</label><input id="x">',
    '<label for="x">Skills (comma separated)</label><input id="x" placeholder="Java, SQL">',
    '<label for="x">Address</label><input id="x" placeholder="Enter your address">',
    '<label for="x">Phone</label><input id="x" type="tel" placeholder="Add a number">',
    '<label for="x">Skills</label><div class="tags-input"><input id="x" role="combobox"></div>', // A list of its own
    '<label for="x">Search</label><div><input id="x"><button type="button" aria-label="Clear search">×</button></div>'
  ])('not %s', (html) => expect(OriginFillTags.isTagBox(boxIn(html))).toBe(false));

  test.each([
    ['a × in each', '<div><span>Java <b>×</b></span><span>SQL <b>×</b></span><input id="x"></div>', ['Java', 'SQL']],
    ['a button with a name', '<ul><li><span>Node.js</span><button type="button" aria-label="Remove Node.js"></button></li></ul><input id="x">', ['Node.js']],
    ['an icon', '<div class="chips"><div class="chip"><span>C++</span><i class="fa fa-times"></i></div><input id="x"></div>', ['C++']],
    ['only the markup to go by', '<div><span class="badge">Java</span><span class="badge">Git</span><input id="x"></div>', ['Java', 'Git']],
    ['suggestions that are no tags', '<div class="tags"><input id="x"><div class="suggested"><span class="tag">+ Python</span><span class="tag">+ Go</span></div></div>', []],
    ['nothing yet', '<div class="tags"><input id="x"></div>', []]
  ])('reads what is there: %s', (_, html, expected) => expect(OriginFillTags.readTags(boxIn(`<label for="x">Skills</label>${html}`)).map(tag => tag.text)).toEqual(expected));
});

describe('date boxes to pick a date for', () => {
  test.each([
    '<label for="x">Start date</label><input id="x" readonly>',
    '<label for="x">Date of birth</label><input id="x" readonly placeholder="dd-mm-yyyy">',
    '<label for="x">Worked from</label><input id="x" readonly placeholder="Select date">',
    '<label for="x">When</label><div class="react-datepicker-wrapper"><input id="x" readonly></div>',
    '<label for="x">When</label><input id="x" class="hasDatepicker" readonly>'
  ])('%s', (html) => expect(OriginFillCalendar.isPicker(boxIn(html))).toBe(true));

  test.each([
    '<label for="x">Referral code</label><input id="x" readonly value="A1B2">',
    '<label for="x">Total experience</label><input id="x" readonly>',
    '<label for="x">Start date</label><input id="x" readonly role="combobox">',
    '<label for="x">Start date</label><input id="x" readonly value="Decided later">',
    '<label for="x">Start date</label><input id="x" type="date" readonly>'
  ])('not %s', (html) => expect(OriginFillCalendar.isPicker(boxIn(html))).toBe(false));

  test.each([
    ['15/07/2024', { year: 2024, month: 7, day: 15 }, true],
    ['07-15-2024', { year: 2024, month: 7, day: 15 }, true],
    ['Mon, 15 Jul 2024', { year: 2024, month: 7, day: 15 }, true],
    ['July 2024', { year: 2024, month: 7, day: 15 }, true], // As far as it says
    ['15 July 2024, 00:00', { year: 2024, month: 7, day: 15 }, true],
    ['15/08/2024', { year: 2024, month: 7, day: 15 }, false],
    ['16/07/2024', { year: 2024, month: 7, day: 15 }, false],
    ['', { year: 2024, month: 7, day: 15 }, false]
  ])('"%s" shows %j: %s', (value, date, expected) => expect(OriginFillCalendar.shows(boxIn(`<input id="x" value="${value}">`), date)).toBe(expected));
});
