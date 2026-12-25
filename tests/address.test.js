const path = require('path');

loadExtensionScript(path.join(__dirname, '../utils/address.js'));

describe('Pages of the same application', () => {
  test.each([
    ['https://boards.greenhouse.io/embed/job_app?for=acme&token=111', 'https://boards.greenhouse.io/embed/job_app?for=acme&token=222', false],
    ['https://boards.greenhouse.io/embed/job_app?for=acme&token=111', 'https://boards.greenhouse.io/embed/job_app?for=acme&token=111&utm_source=x', true],
    ['https://career5.successfactors.eu/careers?company=acme&career_job_req_id=5', 'https://career5.successfactors.eu/careers?company=acme&career_job_req_id=6', false],
    ['https://acme.taleo.net/careersection/2/jobapply.ftl?job=123', 'https://acme.taleo.net/careersection/2/jobapply.ftl?job=124', false],
    ['https://careers-acme.icims.com/jobs/1234/engineer/candidate', 'https://careers-acme.icims.com/jobs/1234/engineer/questions', true],
    ['https://x.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/123/apply', 'https://x.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/124/apply', false],
    ['https://careers.oracle.com/en/sites/jobsearch/job/1234/apply/email', 'https://careers.oracle.com/en/sites/jobsearch/job/1234/apply/section/2', true],
    ['https://careers.oracle.com/en/sites/jobsearch/job/1234/apply/section/1', 'https://careers.oracle.com/en/sites/jobsearch/job/5678/apply/section/1', false],
    ['https://acme.wd5.myworkdayjobs.com/en-US/External/job/Pune/Engineer_JR-10023/apply', 'https://acme.wd5.myworkdayjobs.com/en-US/External/job/Pune/Engineer_JR-10023/apply/applyManually', true],
    ['https://acme.wd5.myworkdayjobs.com/en-US/External/job/Pune/Engineer_JR-10023/apply', 'https://acme.wd5.myworkdayjobs.com/en-US/External/job/Pune/Analyst_JR-10024/apply', false],
    ['https://old.site/careers#/jobs/12/apply', 'https://old.site/careers#/jobs/13/apply', false],
    ['https://acme.com/apply', 'https://acme.com/apply/', true],
    ['https://acme.com/apply', 'https://other.com/apply', false],
    ['https://acme.com/apply', 'not an address', false]
  ])('%s and %s: %s', (a, b, same) => {
    expect(OriginFillAddress.isSameApplication(a, b)).toBe(same);
    expect(OriginFillAddress.isSameApplication(b, a)).toBe(same);
  });
});

describe('Whether a page can be the next step', () => {
  test.each([
    ['https://acme.taleo.net/careersection/2/jobapply.ftl?job=123', 'https://acme.taleo.net/careersection/2/questionnaire.ftl', true],
    ['https://careers.acme.com/jobs/1234/apply', 'https://careers.acme.com/application/step-2', true],
    ['https://careers.acme.com/jobs/1234/apply', 'https://careers.acme.com/jobs/5678/apply', false],
    ['https://careers.acme.com/jobs/1234/apply', 'https://careers.acme.com/jobs', false],
    ['https://careers.acme.com/jobs/1234/apply', 'https://careers.acme.com/search-jobs/', false],
    ['https://careers.acme.com/jobs/1234/apply', 'https://careers.acme.com/', false],
    ['https://careers.acme.com/jobs/1234/apply', 'https://www.acme.com/application', false]
  ])('from %s to %s: %s', (begun, current, can) => expect(OriginFillAddress.canContinue(begun, current)).toBe(can));
});
