/** Which entry of a list says the same as an answer — and when none does. */
loadContentScripts();

const { pickOption, pickOtherOption, isSameText, normalize, readAmount, levenshteinDistance, degreeName } = OriginFillFuzzyMatch;
const options = (texts) => texts.map(text => ({ el: text, text }));

/** The option picked for an answer with its usual aliases, or null. */
function pick(texts, answer, fieldType, place) {
  const values = Array.isArray(answer) ? answer : OriginFillFieldMapper.getValueAliases(fieldType, answer);
  const match = pickOption(options(texts), values, { fieldType, place });
  return match ? match.text : null;
}

describe('Same text', () => {
  it.each([
    ['LinkedIn', 'linkedin'], ["Bachelor's Degree", 'Bachelors degree'], ['Learning & Development', 'Learning and Development'],
    ['München', 'Munchen'], ['10,00,000', '1000000'], ['東京都', '東京都'], ['हैदराबाद', 'हैदराबाद'], ['Москва', 'москва']
  ])('%s = %s', (a, b) => expect(isSameText(a, b)).toBe(true));

  it.each([
    ['C++', 'C'], ['C#', 'C'], ['5+ years', '5 years'], ['< 1 year', '1 year'], ['8.6', '86'], ['東京都', '北海道'], ['हिंदी', 'हंद'],
    ['', ''], ['—', '-'], ['?', '!'], ['Male', 'Female']
  ])('%s ≠ %s', (a, b) => expect(isSameText(a, b)).toBe(false));

  it('keeps every script', () => {
    expect(normalize('東京都')).toBe('東京都');
    expect(normalize('Île-de-France')).toBe('ile de france');
  });

  it('counts edits', () => {
    expect(levenshteinDistance('kitten', 'sitting')).toBe(3);
    expect(levenshteinDistance('', 'abc')).toBe(3);
  });
});

describe('Yes and no', () => {
  it.each([
    [['Yes', 'No'], 'No', 'No'],
    [['Yes, I am authorized', 'No, I am not authorized'], 'No', 'No, I am not authorized'],
    [['I do', 'No preference', 'Not sure'], 'No', null],
    [['Yes, for any employer', 'Yes, but only for my current employer', 'No'], 'Yes', null],
    [['Yes', 'Yes, but only for my current employer', 'No'], 'Yes', 'Yes'],
    [['Yes, I have a disability', 'No, I do not have a disability', "I don't wish to answer"], 'No', 'No, I do not have a disability']
  ])('%j, %s → %s', (texts, answer, expected) => expect(pick(texts, answer)).toBe(expected));
});

describe('Words', () => {
  it.each([
    [['I am a veteran', 'I am not a veteran'], 'I am not a veteran', 'I am not a veteran'],
    [['I am a veteran', 'I am not a protected veteran', "I don't wish to answer"], 'I am not a veteran', 'I am not a protected veteran'],
    [['I am a veteran', 'I choose not to say'], 'I am not a veteran', null],
    [['Male', 'Female', 'I decline to self identify'], 'Prefer not to say', 'I decline to self identify'],
    [['Male', 'Female', 'I do not want to answer'], 'Prefer not to say', 'I do not want to answer'],
    [['Male', 'Female'], 'Prefer not to say', null],
    [['Male', 'Female'], 'Female', 'Female'],
    [['Female (she/her)', 'Male (he/him)'], 'Female', 'Female (she/her)'],
    [['On-site', 'Hybrid (3 days in the office)', 'Remote'], 'Hybrid', 'Hybrid (3 days in the office)'],
    [['American Indian or Alaska Native', 'Asian', 'White'], 'Indian', null],
    [['American Indian or Alaska Native', 'Asian or Pacific Islander', 'White'], 'Asian', 'Asian or Pacific Islander'],
    [['Job board', 'LinkedIn Jobs', 'Other'], 'LinkedIn', 'LinkedIn Jobs'],
    [['Data Engineer', 'Software Engineer'], 'Engineer', null],
    [['Engineer', 'Other'], 'Astronaut', null],
    [['Immediately available', 'In a month'], 'Immediately', 'Immediately available'],
    [['Willing to relocate', 'Not willing to relocate'], 'I am willing to relocate within India', 'Willing to relocate'],
    [['Single / Never married', 'Married'], 'Single', 'Single / Never married']
  ])('%j, %s → %s', (texts, answer, expected) => expect(pick(texts, answer)).toBe(expected));
});

describe('Amounts', () => {
  const NOTICE = ['Immediate', '15 Days or less', '1 Month', '2 Months', '3 Months', 'More than 3 Months'];
  it.each([
    // Notice periods
    [NOTICE, '30 days', '1 Month'], [NOTICE, '60 days', '2 Months'], [NOTICE, '15 days', '15 Days or less'], [NOTICE, '90 days', '3 Months'],
    [NOTICE, 'Immediate', 'Immediate'], [NOTICE, '0 days', 'Immediate'], [NOTICE, '4 months', 'More than 3 Months'], [NOTICE, '4 weeks', '1 Month'],
    [['60 days', '90 days'], '30 days', null],
    [['2 months', '3 months'], '1 month', null],
    [['0-15 days', '15-30 days', '30-60 days'], '30 days', '15-30 days'],
    [['Less than 30 days', '30 days', 'More than 30 days'], '30 days', '30 days'],
    [['Less than a week', 'Two weeks', 'One month', 'More than a month'], '30 days', 'One month'],
    [['Within 15 days', 'Within 30 days', 'Within 60 days'], '30 days', 'Within 30 days'],
    // Years of experience
    [['0-2 years', '3-5 years', '6-10 years', 'More than 10 years'], '4', '3-5 years'],
    [['0-2 years', '3-5 years', '6-10 years', 'More than 10 years'], '12 years', 'More than 10 years'],
    [['Less than 1 year', '1-3 years'], '0', 'Less than 1 year'],
    [['< 2 years', '2 - 5 years', '> 5 years'], '7', '> 5 years'],
    [['1+', '3+', '5+'], '2', '1+'],
    [['Fresher', '1 year', '2 years', '4 years'], '4', '4 years'],
    [['5-10 years', '10+ years'], '3', null],
    // Pay
    [['0-5 LPA', '5-10 LPA', '10-15 LPA', '15+ LPA'], '12 LPA', '10-15 LPA'],
    [['8 LPA', '12 LPA'], '18 LPA', null],
    [['5-10', '10-15', '15-20'], '12.5 LPA', '10-15'],
    [['₹5,00,000 - ₹10,00,000', '₹10,00,000 - ₹15,00,000'], '12 LPA', '₹10,00,000 - ₹15,00,000'],
    [['$50k - $75k', '$75k - $100k', '$100k+'], '$90,000', '$75k - $100k'],
    [['10 to 15 lakhs', '15 to 20 lakhs'], '1800000', '15 to 20 lakhs'],
    // Scores
    [['Below 60%', '60% - 75%', 'Above 75%'], '94%', 'Above 75%'],
    [['6.0 - 7.0', '7.0 - 8.0', '8.0 - 9.0', '9.0 - 10.0'], '8.6', '8.0 - 9.0']
  ])('%j, %s → %s', (texts, answer, expected) => expect(pick(texts, answer)).toBe(expected));

  it('reads amounts', () => {
    expect(readAmount('10,00,000')).toMatchObject({ min: 1000000, max: 1000000 });
    expect(readAmount('12.5 LPA')).toMatchObject({ min: 1250000, kind: 'money' });
    expect(readAmount('no numbers')).toBeNull();
  });

  it('leaves dates and codes alone', () => {
    expect(pick(['5 years', '2 years'], '05/2022')).toBeNull();
    expect(pick(['A1', 'B1', 'B2'], 'B2')).toBe('B2');
  });
});

describe('Dates', () => {
  const MONTHS = ['May 2025', 'December 2025', 'May 2026', 'December 2026', 'May 2027'];
  const picked = (options, end, fieldType = 'eduEndYear') => {
    const hit = OriginFillFuzzyMatch.pickOption(options.map(text => ({ text })), OriginFillFieldMapper.getValueAliases(fieldType, end), { fieldType });
    return hit ? hit.text : null;
  };

  test.each([
    ['2026-12', MONTHS, 'December 2026'],
    ['2026-05', MONTHS, 'May 2026'],
    ['2026-07', MONTHS, null],
    ['2026', MONTHS, null],                                            // Which of the two?
    ['2026', ['December 2025', 'May 2026', 'December 2027'], 'May 2026'],
    ['2026-05', ['12/2025', '05/2026', '12/2026'], '05/2026'],
    ['2026-05', ['May/June 2026', 'Nov/Dec 2026'], 'May/June 2026'],
    ['2026-05', ['Spring 2026', 'Fall 2026', 'Spring 2027'], 'Spring 2026'],
    ['2026-12', ['Fall 2026', 'Winter 2026'], null],
    ['2026-05', ['Q1 2026', 'Q2 2026', 'Q3 2026'], 'Q2 2026'],
    ['2026', ['2025', '2026', '2027'], '2026'],
    ['2026-05', ['2025', '2026', '2027'], '2026'],
    ['2026', ['Before 2024', '2024 - 2026', 'After 2026'], '2024 - 2026'],
    ['2027', ['Before 2024', '2024 - 2026', 'After 2026'], 'After 2026'],
    ['2022', ['2025 or earlier', '2026', '2027 or later'], '2025 or earlier'],
    ['2028', ['2025 or earlier', '2026', '2027 or later'], '2027 or later'],
    ['2026-05', ['2024-25', '2025-26', '2026-27'], '2025-26'],
    ['2026', ['Class of 2025', 'Class of 2026'], 'Class of 2026'],
    ['2026-05', ['Class of 2025', 'Class of 2026'], 'Class of 2026'],
    ['2026', ['2022 - 2024', '2024 - 2026', '2026 - 2028'], '2024 - 2026'],
    ['2026-05', ['2022 - 2024', '2024 - 2026', '2026 - 2028'], '2024 - 2026'],
    ['2026', ['2022 - 2026', '2026 - 2028'], '2022 - 2026'],
    ['2026', ['2022 - 2026', '2024 - 2026'], null],                    // Depends on the start
    ['2026', ['2024-25', '2025-26', '2026-27'], '2025-26'],
    ['2022', ['I have already graduated', 'December 2099', 'May 2100'], 'I have already graduated'],
    ['2022', ['I have not graduated yet', 'December 2099'], null],
    ['2099', ['I have already graduated', 'December 2098'], null],
    ['2022', ['2024', '2025'], null]
  ])('graduated %s, of %j → %s', (end, options, expected) => expect(picked(options, end)).toBe(expected));

  it('start dates of jobs', () => {
    expect(picked(['June 2022', 'July 2022', 'July 2023'], '2022-07', 'workStartDate')).toBe('July 2022');
    expect(picked(['2020 - 2022', '2022 - 2024'], '2022-07', 'workStartDate')).toBe('2022 - 2024');
  });

  it('a list of years for any question, but not a list of amounts', () => {
    const pick = (options, value) => (OriginFillFuzzyMatch.pickOption(options.map(text => ({ text })), [value]) || {}).text;
    expect(pick(['2012 or earlier', '2013 - 2015', '2016 or later'], '2014')).toBe('2013 - 2015');
    expect(pick(['$1000 - $2000', '$2000 - $3000', '$3000 or more'], '2500')).toBe('$2000 - $3000');
    expect(pick(['1000 - 2000', '2001 - 3000'], '2010')).toBe('2001 - 3000');
  });
});

describe('Countries and states', () => {
  it.each([
    [['Iraq', 'Ireland'], 'Iran', 'country', null],
    [['Iran (Islamic Republic of)', 'Iraq'], 'Iran', 'country', 'Iran (Islamic Republic of)'],
    [['British Indian Ocean Territory', 'Indonesia'], 'India', 'country', null],
    [['Indonesia', 'India +91', 'British Indian Ocean Territory +246'], 'India', 'country', 'India +91'],
    [['United Arab Emirates', 'United States Minor Outlying Islands', 'United States of America'], 'USA', 'country', 'United States of America'],
    [['United States Minor Outlying Islands', 'United Kingdom'], 'USA', 'country', null],
    [['Nigeria', 'Niger'], 'Niger', 'country', 'Niger'], [['Nigeria'], 'Niger', 'country', null],
    [['Australia'], 'Austria', 'country', null], [['Zambia'], 'Gambia', 'country', null],
    [['Korea, Republic of', "Korea, Democratic People's Republic of"], 'South Korea', 'country', 'Korea, Republic of'],
    [['Hong Kong, China', 'China'], 'China', 'country', 'China'], [['Hong Kong, China'], 'China', 'country', null],
    [['TX - Texas', 'TN - Tennessee'], 'TX', 'state', 'TX - Texas'], [['Texas (TX)', 'Utah (UT)'], 'Texas', 'state', 'Texas (TX)'],
    [['West Virginia'], 'Virginia', 'state', null], [['北海道', '東京都'], '東京都', 'state', '東京都'], [['北海道', '大阪府'], '東京都', 'state', null],
    [['Telangana State', 'Tamil Nadu'], 'Telangana', 'state', 'Telangana State']
  ])('%j, %s (%s) → %s', (texts, answer, type, expected) => expect(pick(texts, answer, type)).toBe(expected));

  it('a state in the other country is another place', () => {
    const texts = ['Punjab, Pakistan', 'Punjab, India'];
    expect(pick(texts, 'Punjab', 'state', { country: 'India' })).toBe('Punjab, India');
    expect(pick(texts.slice(0, 1), 'Punjab', 'state', { country: 'India' })).toBeNull();
  });
});

describe('Cities', () => {
  const india = { city: 'Hyderabad', state: 'Telangana', country: 'India' };
  const texas = { city: 'Austin', state: 'TX', country: 'USA' };
  it.each([
    [['Hyderabad, Sindh, Pakistan', 'Hyderabad, Telangana, India'], 'Hyderabad', india, 'Hyderabad, Telangana, India'],
    [['Hyderabad, Sindh, Pakistan'], 'Hyderabad', india, null],
    [['Hyderabad, India', 'Bengaluru, India'], 'Hyderabad', india, 'Hyderabad, India'],
    [['Hyderabad/Secunderabad', 'Pune'], 'Hyderabad', india, 'Hyderabad/Secunderabad'],
    [['Austin, Indiana, United States', 'Austin, Manitoba, Canada', 'Austin, Texas, United States'], 'Austin', texas, 'Austin, Texas, United States'],
    [['Austin, MN, USA', 'Austin, TX, USA'], 'Austin', texas, 'Austin, TX, USA'],
    [['Austin, Manitoba, Canada'], 'Austin', texas, null],
    [['Austinburg, Ohio, United States'], 'Austin', texas, null],
    [['Bangalore', 'Hyderabad'], 'Bengaluru', { country: 'India' }, 'Bangalore'],
    [['Bengaluru / Bangalore', 'Hyderabad'], 'Bangalore', { country: 'India' }, 'Bengaluru / Bangalore'],
    [['Jaipur', 'Jodhpur'], 'Udaipur', { country: 'India' }, null]
  ])('%j, %s → %s', (texts, answer, place, expected) => expect(pick(texts, answer, 'city', place)).toBe(expected));

  it.each([
    ['Hyderabad', 'exact'], ['Hyderabad, Telangana, India', 'exact'], ['Hyderabad, India', 'exact'], ['Hyderabad (Gachibowli), Telangana, India', 'high'], ['Hyderabad - Secunderabad', 'medium']
  ])('%s: how sure', (text, confidence) => {
    expect(pickOption(options([text]), ['Hyderabad'], { fieldType: 'city', place: india }).confidence).toBe(confidence);
  });

  it('"Where are you located?" takes the country when no city is offered', () => {
    const place = { ...india, whole: true };
    expect(pick(['India', 'United States', 'Other'], 'Hyderabad, Telangana, India', 'currentLocation', place)).toBe('India');
    expect(pick(['Bengaluru, India', 'Hyderabad, India'], 'Hyderabad, Telangana, India', 'currentLocation', place)).toBe('Hyderabad, India');
    expect(pick(['London', 'New York'], 'Hyderabad, Telangana, India', 'currentLocation', place)).toBeNull();
  });

  it('several preferred cities: the first one offered', () => {
    expect(pick(['Mumbai', 'Pune', 'Chennai'], ['Hyderabad', 'Pune', 'Chennai'], undefined, { anyCity: true, country: 'India' })).toBe('Pune');
  });
});

describe('Calling codes', () => {
  it.each([
    [['+1', '+44', '+91'], '+91', { country: 'India' }, '+91'],
    [['Canada (+1)', 'United States (+1)'], '+1', { country: 'USA' }, 'United States (+1)'],
    [['Guernsey +44', 'United Kingdom +44'], '+44', { country: 'UK' }, 'United Kingdom +44'],
    [['American Samoa +1684', 'United States +1'], '+1', { country: 'USA' }, 'United States +1'],
    [['India', 'Indonesia'], '+91', { country: 'India' }, 'India'],
    [['+1', '+44'], '+91', { country: 'India' }, null]
  ])('%j, %s → %s', (texts, answer, place, expected) => expect(pick(texts, answer, 'phoneCountryCode', place)).toBe(expected));
});

describe('Degrees', () => {
  const US = ['High School or equivalent', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Master of Business Administration (M.B.A.)', 'Doctor of Philosophy (Ph.D.)', 'Other'];
  it.each([
    [US, 'B.Tech', "Bachelor's Degree"], [US, 'M.Tech', "Master's Degree"], [US, 'MBA', 'Master of Business Administration (M.B.A.)'],
    [US, 'High School Diploma', 'High School or equivalent'], [US, 'PhD', 'Doctor of Philosophy (Ph.D.)'],
    [US, 'Bachelor of Business Administration', "Bachelor's Degree"],
    [['M.Tech', 'BTech / BE'], 'B.Tech', 'BTech / BE'], [['M.Tech', 'MBA'], 'B.Tech', null],
    [['Bachelor of Science (B.Sc.)', 'Doctorate'], 'M.Sc', null], [['Bachelor of Science (B.Sc.)', 'Master of Science (M.Sc.)'], 'M.Sc', 'Master of Science (M.Sc.)'],
    [["Bachelor's degree or equivalent", "Master's degree or higher"], 'B.Tech', "Bachelor's degree or equivalent"],
    [['Bachelor of Technology (B.Tech)', 'Bachelor of Science (B.Sc)'], 'B.Tech', 'Bachelor of Technology (B.Tech)'],
    [['10th', '12th', 'Graduate', 'Post Graduate'], 'B.Tech', 'Graduate'],
    [['Under Graduate', 'Post Graduate'], 'M.Tech', 'Post Graduate'],
    [['BA - Bachelor of Arts', 'BE - Bachelor of Engineering', 'BT - Bachelor of Technology'], 'B.Tech', 'BT - Bachelor of Technology'],
    [['BE - Bachelor of Engineering', 'BSN - Bachelor of Science in Nursing', 'BS - Bachelor of Science'], 'B.Sc', 'BS - Bachelor of Science'],
    [['Master of Science', 'Master of Technology'], 'MTech in CSE', 'Master of Technology'],
    [['Bachelor of Engineering', 'Bachelor of Technology'], 'B.E.', 'Bachelor of Engineering']
  ])('%j, %s → %s', (texts, answer, expected) => expect(pick(texts, answer, 'degree')).toBe(expected));

  it.each([
    ['B.Tech', 'Bachelor of Technology'], ['BTech in CSE', 'Bachelor of Technology'], ['Bachelors of Technology', 'Bachelor of Technology'], ["Bachelor's degree in Arts", 'Bachelor of Arts'],
    ['Master of Science, Physics', 'Master of Science'], ['MBA', 'Master of Business Administration'], ['Ph.D.', 'Doctor of Philosophy'], ['LL.B', 'Bachelor of Laws'],
    ['Intermediate', null], ['Diploma', null], ['Bachelor', null], ['BPO', null], ['', null]
  ])('%s is a %s', (text, name) => expect(degreeName(text)).toBe(name));

  it('one in a subject of its own is another degree, when all of it counts', () => {
    expect(degreeName('Bachelor of Science in Nursing')).toBe('Bachelor of Science');
    expect(degreeName('Bachelor of Science in Nursing', true)).toBe('Bachelor of Science in Nursing');
    expect([degreeName('BTech', true), degreeName('BTech in CSE', true)]).toEqual(['Bachelor of Technology', null]);
  });
});

describe('Colleges, subjects, companies', () => {
  it('a university named the other way round is another one', () => {
    expect(pick(['Washington University in St. Louis'], 'University of Washington', 'institution')).toBeNull();
    expect(pick(['University of Washington - Seattle'], 'University of Washington', 'institution')).toBe('University of Washington - Seattle');
  });
});

describe('"Other"', () => {
  it('is only picked when asked for', () => {
    expect(pick(['IIT Bombay', 'Other'], 'Osmania University', 'institution')).toBeNull();
    expect(pickOtherOption(options(['IIT Bombay', 'Other'])).text).toBe('Other');
  });
});
