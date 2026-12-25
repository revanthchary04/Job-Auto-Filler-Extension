/** Which common questions Settings shows, and what moving to another country does to the answers. */
loadContentScripts();

const FAQ = OriginFillFAQ;
const country = (code) => OriginFillQuestions.countryByCode(code);
const rows = (profile) => FAQ.groupedForSettings(profile).flatMap(g => g.rows);
const asked = (profile, start) => rows(profile).filter(r => r.id.startsWith(start)).map(r => [r.id, r.question]);

describe('questions in Settings', () => {
  it('shows each question once', () => {
    const ids = rows({}).map(r => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('noticePeriod');
    expect(ids).not.toContain('authorizedWithoutSponsorship');
    expect(ids).not.toContain('skillExperience');
  });

  test.each(FAQ.CATALOG.map(entry => [entry.id, entry]))('%s has a box or a list to answer in', (_, entry) => {
    if (entry.choices) expect(Object.keys(entry.choices).length).toBeGreaterThan(0);
    else expect([entry.type, typeof entry.placeholder]).toEqual(['text', 'string']);
  });

  it('names the person\'s own country once it is known', () => {
    expect(asked({}, 'authorizedToWork')).toEqual([['authorizedToWork', 'Are you legally authorized to work in your own country?']]);
    expect(asked({ personal: { country: 'India' } }, 'authorizedToWork')).toEqual([['authorizedToWork', 'Are you legally authorized to work in India?']]);
  });

  it('adds other countries that have an answer', () => {
    const profile = { personal: { country: 'India' }, faq: { requireSponsorshipUS: 'Yes' } };
    expect(asked(profile, 'requireSponsorship')).toEqual([
      ['requireSponsorship', 'Will you now or in the future need visa sponsorship to work in India?'],
      ['requireSponsorshipUS', 'Will you now or in the future need visa sponsorship to work in the United States?']
    ]);
    expect(asked(profile, 'authorizedToWorkUS')).toHaveLength(1);
  });

  it('shows a hidden question that was answered in a report', () => {
    expect(asked({ faq: { authorizedWithoutSponsorshipGB: 'No' } }, 'authorizedWithoutSponsorship')).toEqual([
      ['authorizedWithoutSponsorshipGB', 'Are you authorized to work in the United Kingdom without sponsorship?']
    ]);
  });

  it('ignores answers it doesn\'t know', () => {
    expect(rows({ faq: { somethingOld: 'Yes', authorizedToWorkZZ: 'Yes', authorizedToWorkUS: '' } })).toHaveLength(rows({}).length);
  });
});

describe('moving to another country', () => {
  const answers = { authorizedToWork: 'Yes', requireSponsorship: 'No', authorizedToWorkDE: 'No', requireSponsorshipDE: 'Yes', noticePeriod: '30 days' };
  const apply = (changes, to) => {
    const next = { ...to, ...changes };
    Object.keys(next).forEach(id => { if (!next[id]) delete next[id]; });
    return next;
  };

  it('keeps each answer with its country', () => {
    const moved = apply(FAQ.moveHome(answers, country('IN'), country('DE')), answers);
    expect(moved).toEqual({ authorizedToWorkIN: 'Yes', requireSponsorshipIN: 'No', authorizedToWork: 'No', requireSponsorship: 'Yes', noticePeriod: '30 days' });
    expect(apply(FAQ.moveHome(moved, country('DE'), country('IN')), moved)).toEqual(answers);
  });

  it('leaves nothing for a country without answers', () => {
    expect(apply(FAQ.moveHome({ authorizedToWork: 'Yes' }, country('IN'), country('US')), { authorizedToWork: 'Yes' })).toEqual({ authorizedToWorkIN: 'Yes' });
    expect(apply(FAQ.moveHome({ authorizedToWork: 'Yes' }, country('IN'), null), { authorizedToWork: 'Yes' })).toEqual({ authorizedToWorkIN: 'Yes' });
  });

  it('changes nothing when the country stays, or is only now filled in', () => {
    expect(FAQ.moveHome(answers, country('IN'), country('IN'))).toEqual({});
    expect(FAQ.moveHome({ authorizedToWork: 'Yes' }, null, country('IN'))).toEqual({});
  });

  it('takes over answers given for it before it was filled in', () => {
    expect(apply(FAQ.moveHome({ authorizedToWorkIN: 'Yes' }, null, country('IN')), { authorizedToWorkIN: 'Yes' })).toEqual({ authorizedToWork: 'Yes' });
  });
});
