loadContentScripts();

const show = (html) => { document.body.innerHTML = html; };
const field = (label, attributes = '', value = '') => `<div><label>${label} <input ${attributes} value="${value}"></label></div>`;
const captured = () => OriginFillFiller.captureAnswers();
const values = () => Object.values(captured().fields).map(f => f.value);
const restore = async (saved) => {
  const { report, rest } = await OriginFillFiller.restoreAnswers(saved, 'generic');
  return { rows: report.results.map(r => [r.field, r.status]), rest: Object.keys(rest), report };
};

describe('What is saved while you type', () => {
  it('leaves out passwords, also after "Show password", and files', () => {
    show(field('Email', 'name="email"', 'ada@example.com') + field('Password', 'type="password" name="p1"', 'hunter2') + '<input type="file" name="cv">');
    expect(values()).toEqual(['ada@example.com']);
    document.querySelector('[name=p1]').type = 'text';
    expect(values()).toEqual(['ada@example.com']);
  });

  test.each([
    ['Card number', ''], ['CVV', ''], ['Name on card', ''], ['Account No.', ''], ['IFSC code', ''], ['IBAN', ''],
    ['Social Security Number', ''], ['Aadhaar Number', ''], ['Aadhar', ''], ['PAN', ''], ['PAN number', ''], ['Passport number', ''],
    ['One-time code', ''], ['Enter OTP', ''], ['Verification code', ''], ['Number', 'autocomplete="cc-number"'], ['Code', 'autocomplete="one-time-code"'],
    ['Number', 'name="cardNumber"'], ['Tax ID', '']
  ])('leaves out "%s" %s', (label, attributes) => {
    show(field(label, attributes || 'name="q1"', '123456'));
    expect(values()).toEqual([]);
  });

  test.each(['PIN code', 'Company', 'Do you hold a security clearance?', 'Swift experience (years)', 'Discard reason', 'City', 'Account Manager name', 'Spanish level', 'Postcode'])('keeps "%s"', (label) => {
    show(field(label, 'name="q1"', '123456'));
    expect(values()).toEqual(['123456']);
  });

  it('keeps choices about such things', () => {
    show('<label for="n">What is your national identity?</label><select id="n"><option value=""></option><option value="w" selected>Welsh</option></select>');
    expect(values()).toEqual(['w']);
  });

  it('ignores generated Workday ids', () => {
    show('<label for="input-77">City</label><input id="input-77" name="input-77" value="Austin">');
    expect(Object.keys(captured().fields)).toEqual(['label:city:text']);
  });

  it('gives a group of radio buttons one answer, and says which boxes are empty', () => {
    show(`${field('City', 'name="city"')}
      <label><input type="radio" name="visa" value="y">Yes</label><label><input type="radio" name="visa" value="n" checked>No</label>
      <label><input type="radio" name="shift" value="y">Yes</label><label><input type="radio" name="shift" value="n">No</label>
      <label><input type="checkbox" name="terms">I agree</label>`);
    const { fields, blank } = captured();
    expect(fields).toEqual({ 'name:visa': { value: 'n', type: 'radio', label: 'Yes' } });
    expect(blank).toEqual(['name:city', 'name:shift', 'name:terms']);
  });

  it('tells boxes with the same name apart, whichever of them is empty', () => {
    show(field('School', 'name="school[]"') + field('School', 'name="school[]"', 'JNTU'));
    expect(captured()).toEqual({ fields: { 'name:school[]#2': { value: 'JNTU', type: 'text', label: 'School' } }, blank: ['name:school[]'] });
  });

  it('looks inside web components', () => {
    show('<x-field id="host"></x-field>');
    document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<label for="a">First name</label><input id="a" value="Ada">';
    expect(values()).toEqual(['Ada']);
  });

  it('leaves out the site\'s own search', () => {
    show(`<nav>${field('Find jobs', 'name="q"', 'engineer')}</nav>${field('City', 'name="city"', 'Pune')}`);
    expect(values()).toEqual(['Pune']);
  });
});

describe('Putting answers back', () => {
  const saved = (entries) => Object.fromEntries(Object.entries(entries).map(([key, [value, type, label]]) => [key, { value, type, label }]));

  it('fills text, choices and tick boxes', async () => {
    show(`${field('City', 'name="city"')}
      <label for="deg">Degree</label><select id="deg" name="deg"><option value=""></option><option value="b">B.Tech</option></select>
      <label><input type="radio" name="visa" value="y">Yes</label><label><input type="radio" name="visa" value="n">No</label>
      <label><input type="checkbox" name="terms">I agree</label><label for="why">Why us?</label><textarea id="why" name="why"></textarea>`);
    const answers = saved({
      'name:city': ['Pune', 'text', 'City'], 'name:deg': ['b', 'select-one', 'Degree'], 'name:visa': ['n', 'radio', 'Yes'],
      'name:terms': [true, 'checkbox', 'I agree'], 'name:why': ['Because.\nReally.', 'textarea', 'Why us?']
    });
    expect(OriginFillFiller.countRestorable(answers)).toEqual({ count: 5, missing: 5 });
    const { rows, rest } = await restore(answers);
    expect(rows.map(r => r[1])).toEqual(Array(5).fill('success'));
    expect(rest).toEqual([]);
    expect([document.querySelector('[name=city]').value, document.querySelector('[name=deg]').value, document.querySelector('[name=visa]:checked').value,
      document.querySelector('[name=terms]').checked, document.querySelector('[name=why]').value]).toEqual(['Pune', 'b', 'n', true, 'Because.\nReally.']);
    expect(OriginFillFiller.countRestorable(answers)).toEqual({ count: 0, missing: 0 });
  });

  it('doesn\'t offer what is on the page already, or belongs to another question', () => {
    show(field('City', 'name="q1"', 'Pune') + field('Notice period', 'name="q2"'));
    expect(OriginFillFiller.countRestorable(saved({ 'name:q1': ['Pune', 'text', 'City'], 'name:q2': ['12 LPA', 'text', 'Current salary'] }))).toEqual({ count: 0, missing: 0 });
  });

  it('answers a question that only appears after another one', async () => {
    show(`<label><input type="radio" name="worked" value="y">Yes</label><label><input type="radio" name="worked" value="n">No</label><div id="more"></div>`);
    document.querySelector('[name=worked][value=y]').addEventListener('change', () => {
      setTimeout(() => { document.getElementById('more').innerHTML = field('When?', 'name="when"'); }, 50);
    });
    const { rows, rest } = await restore(saved({ 'name:when': ['2019', 'text', 'When?'], 'name:worked': ['y', 'radio', 'Yes'], 'name:later': ['x', 'text', 'On the next step'] }));
    expect(rows).toEqual([['Yes', 'success'], ['When?', 'success']]);
    expect(rest).toEqual(['name:later']);
  });

  it('keeps an answer its box didn\'t take', async () => {
    show(field('Start date', 'name="start"'));
    const box = document.querySelector('[name=start]');
    box.addEventListener('input', () => { box.value = ''; });
    const { rows, rest } = await restore(saved({ 'name:start': ['Next month', 'text', 'Start date'] }));
    expect([rows, rest]).toEqual([[['Start date', 'failed']], ['name:start']]);
  });

  it('asks to check a box that needs a pick from its list', async () => {
    show(field('Location', 'name="loc" role="combobox"'));
    expect((await restore(saved({ 'name:loc': ['Pune, India', 'text', 'Location'] }))).rows).toEqual([['Location', 'attention']]);
  });
});
