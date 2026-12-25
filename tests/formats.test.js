/** How a profile value is written for one box: dates, numbers, phone numbers, long texts. */
loadContentScripts();

const Formats = OriginFillFormats;
const { parseDate } = OriginFillFieldMapper;

function box(attributes = '') {
  document.body.innerHTML = `<input ${attributes}>`;
  return document.querySelector('input');
}

describe('dates', () => {
  const write = (attributes, value, options) => Formats.dateFor(box(attributes), parseDate(value, (options || {}).order), options);

  it.each([
    // The box says how
    ['type="date"', '06/15/2024', '2024-06-15'],
    ['type="month"', 'June 2024', '2024-06'],
    ['placeholder="MM/YYYY"', '2024-06', '06/2024'],
    ['placeholder="MM/YYYY"', 'Jun 2024', '06/2024'],
    ['placeholder="MM / YY"', '2024-06', '06 / 24'],
    ['placeholder="DD-MM-YYYY"', '2024-06-15', '15-06-2024'],
    ['placeholder="mm/dd/yyyy"', '2024-06-15', '06/15/2024'],
    ['placeholder="YYYY-MM-DD"', '15 June 2024', '2024-06-15'],
    ['placeholder="TT.MM.JJJJ"', '2024-06-15', '15.06.2024'],
    ['placeholder="JJ/MM/AAAA"', '2024-06-15', '15/06/2024'],
    ['placeholder="MMM YYYY"', '2024-06', 'Jun 2024'],
    ['data-date-format="dd/mm/yyyy"', '2024-06-15', '15/06/2024'],
    ['placeholder="YYYY"', '06/2024', '2024'],
    ['maxlength="4"', '06/2024', '2024'],
    // It doesn't
    ['', '2024-06-15', '06/15/2024'],
    ['', '2024-06', '06/2024'],
    ['', '2024', '2024']
  ])('<input %s> with "%s" → %s', (attributes, value, expected) => {
    expect(write(attributes, value)).toEqual({ text: expected, note: '' });
  });

  it('writes the day first for people who do', () => {
    expect(write('', '2024-06-15', { order: 'dmy' })).toEqual({ text: '15/06/2024', note: '' });
  });

  it('says so when day and month could be mixed up', () => {
    expect(write('', '2024-06-05', { order: 'dmy' })).toEqual({ text: '05/06/2024', note: expect.stringMatching(/day\/month\/year/) });
    expect(write('', '2024-06-06').note).toBe('');
  });

  it('says so when the box wants more than the profile has', () => {
    expect(write('type="date"', '06/2024')).toEqual({ text: '2024-06-01', note: expect.stringMatching(/no day/) });
    expect(write('placeholder="DD/MM/YYYY"', '2024')).toEqual({ text: '01/01/2024', note: expect.stringMatching(/no day or month|no month or day/) });
  });

  it('takes the last day of the month for the end of a job or course', () => {
    const [thisMonth, today] = [new Date().toISOString().slice(0, 7), new Date().getDate()];
    expect(write('type="date"', '06/2024', { ends: true })).toEqual({ text: '2024-06-30', note: expect.stringMatching(/no day/) });
    expect(write('type="date"', '02/2024', { ends: true }).text).toBe('2024-02-29');
    expect(write('type="date"', '2024-06-15', { ends: true })).toEqual({ text: '2024-06-15', note: '' });
    expect(Formats.lastDayOf(2023, 2)).toBe(28);
    expect(Formats.lastDayOf(...thisMonth.split('-').map(Number))).toBe(today); // Not a day that is still to come
  });

  it('writes one part of a date', () => {
    expect(write('', '2024-06-15', { part: 'month' }).text).toBe('06');
    expect(write('', '2024-06-15', { part: 'year' }).text).toBe('2024');
    expect(write('', '2024-06-15', { part: 'day' }).text).toBe('15');
  });

  it.each([
    ['Start month', 'month'], ['MM', 'month'], ['graduation_year', 'year'], ['startYear', 'year'], ['Day', 'day'],
    ['Start date', null], ['Month/Year', null], ['Month and year', null], ['MM/YYYY', null]
  ])('"%s" asks for %s', (label, part) => expect(Formats.datePart(label)).toBe(part));

  it('tells what a list offers from its options', () => {
    const numbers = (n) => Array.from({ length: n }, (_, i) => String(i + 1));
    expect(Formats.datePartOfOptions(['Year', '2024', '2023', '2022'])).toBe('year');
    expect(Formats.datePartOfOptions(['Month', 'January', 'February', 'March'])).toBe('month');
    expect(Formats.datePartOfOptions(['MM', ...numbers(12)])).toBe('month');
    expect(Formats.datePartOfOptions(['DD', ...numbers(31)])).toBe('day');
    expect(Formats.datePartOfOptions(['1', '2', '3'])).toBeNull(); // Years of experience?
    expect(Formats.datePartOfOptions(['January 2024', 'February 2024'])).toBeNull();
  });
});

describe('numbers', () => {
  it.each([
    ['12 LPA', 'Current CTC (in lakhs)', '12'],
    ['12 LPA', 'Annual salary in INR', '1200000'],
    ['$85k', 'Desired salary (USD)', '85000'],
    ['30 days', 'Notice period (in days)', '30'],
    ['30 days', 'Notice period in months', '1'],
    ['3 years', 'Total experience (in months)', '36'],
    ['18 months', 'Total experience in years', '1.5'],
    ['2 months', 'Notice period (days)', '60'],
    ['8.6', 'CGPA', '8.6'],
    ['8.6/10', 'CGPA', '8.6'],
    ['92%', 'Percentage', '92'],
    ['4', 'Years of experience', '4']
  ])('"%s" for "%s" → %s', (value, label, expected) => expect(Formats.numberFor(value, label)).toEqual({ text: expected, note: '' }));

  it('says so when the unit is a guess', () => {
    expect(Formats.numberFor('12 LPA', 'Expected CTC')).toEqual({ text: '12', note: expect.stringMatching(/check the unit/) });
  });

  it('is not a number at all', () => expect(Formats.numberFor('Negotiable', 'Expected CTC')).toBeNull());

  it('a label that names the unit wants the number alone', () => {
    expect(['Notice Period (In days)', 'Please indicate your notice period in Months', 'Expected CTC (Lakhs)', 'Current CTC in LPA'].map(Formats.namesUnit)).toEqual([true, true, true, true]);
    expect(['Notice period', 'Notice period (days or months)', 'How many days do you need?', 'Expected salary in INR', ''].map(Formats.namesUnit)).toEqual([false, false, false, false, false]);
  });

  it('knows a box for digits only', () => {
    expect(['type="number"', 'inputmode="numeric"', 'pattern="[0-9]*"', 'pattern="\\d{10}"'].map(a => Formats.wantsNumber(box(a)))).toEqual([true, true, true, true]);
    expect(['', 'type="tel"', 'pattern="[A-Z]{5}[0-9]{4}"'].map(a => Formats.wantsNumber(box(a)))).toEqual([false, false, false]);
  });
});

describe('phone numbers', () => {
  const first = (attributes, phone, context) => Formats.phoneForms(box(attributes), phone, context)[0];

  it.each([
    ['type="tel"', '+91 98765 43210', { dialCode: '+91' }, '+91 98765 43210'],
    ['type="tel"', '+91 98765 43210', { dialCode: '+91', hasCodeList: true }, '9876543210'],
    ['type="tel" maxlength="10"', '+91 98765 43210', { dialCode: '+91' }, '9876543210'],
    ['type="tel" placeholder="9876543210"', '+91 98765 43210', { dialCode: '+91' }, '9876543210'],
    ['type="number"', '+1 (555) 123-4567', { dialCode: '+1' }, '5551234567'],
    ['type="tel"', '+1 (555) 123-4567', { dialCode: '+1', hasCodeList: true }, '5551234567'],
    ['type="tel"', '+919876543210', { dialCode: '+91', label: 'Mobile (10 digits)' }, '9876543210'],
    ['type="tel"', '98765 43210', { dialCode: '+91' }, '98765 43210']
  ])('<input %s> with %s %j → %s', (attributes, phone, context, expected) => expect(first(attributes, phone, context)).toBe(expected));

  it('never cuts a number short to make it fit', () => {
    expect(Formats.phoneForms(box('type="tel" maxlength="8"'), '+91 98765 43210', { dialCode: '+91' })).toEqual([]);
  });

  it('leaves a number of another country whole', () => {
    expect(Formats.nationalNumber('+44 20 7946 0958', '+91')).toBe('20 7946 0958');
    expect(Formats.nationalNumber('020 7946 0958', '+44')).toBe('020 7946 0958');
  });
});

describe('long texts', () => {
  it('ends at a sentence, and says it was shortened', () => {
    const text = 'I build search engines. I also lead a team of five people. I would like to do more of both.';
    expect(Formats.fitLength(text, 60)).toEqual({ text: 'I build search engines. I also lead a team of five people.', note: expect.stringMatching(/60 characters/) });
    expect(Formats.fitLength(text, 500)).toEqual({ text, note: '' });
    expect(Formats.fitLength(text, -1)).toEqual({ text, note: '' });
  });
});
