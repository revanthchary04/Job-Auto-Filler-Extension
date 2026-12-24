/**
 * OriginFill — Application Addresses
 * Tells from the addresses of two pages whether they belong to the same job application. The
 * site alone says little: every company on jobs.lever.co shares it.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillAddress = (() => {
  'use strict';

  // Query parameters that tell one application from another: ?for=acme&token=4567, ?gh_jid=…
  const ID_PARAM = /^(for|token|gh_jid|jk|jid|id|job|company|client|((career_)?job|req|requisition|posting|position|vacancy|opening|opportunity)(_?(req|posting))?(_?(id|no|number|code))?)$/i;
  // Parts of a path that name one job: /jobs/4567, /JR-10023, a UUID
  const JOB_PART = /\d{3,}|[0-9a-f]{8}-[0-9a-f]{4}-/i;
  // Pages that list jobs: /jobs, /search-jobs, /careers/openings
  const LIST_PAGE = /(^|\/)([\w-]*search[\w-]*|jobs?|careers?|openings?|positions?|vacanc(y|ies)|opportunit(y|ies)|job-?list(ing)?s?)$/i;

  function read(address) {
    try {
      const url = new URL(address);
      // "#/jobs/12/apply" is part of the address on older single-page sites
      const route = /^#!?\//.test(url.hash) ? url.hash.replace(/\?.*$/, '') : '';
      const path = `${url.pathname}${route}`.replace(/\/+$/, '').toLowerCase();
      const ids = new Map([...url.searchParams].filter(([name]) => ID_PARAM.test(name)).map(([name, value]) => [name.toLowerCase(), value]));
      return { host: url.host, path, ids, jobs: path.split('/').filter(part => JOB_PART.test(part)).join('/') };
    } catch (e) {
      return null;
    }
  }

  function sameIds(a, b) {
    for (const [name, value] of a.ids) if (b.ids.has(name) && b.ids.get(name) !== value) return false;
    return true;
  }

  /**
   * @param {string} one
   * @param {string} other
   * @returns {boolean} Both are pages of one application
   */
  function isSameApplication(one, other) {
    const a = read(one);
    const b = read(other);
    if (!a || !b || a.host !== b.host || !sameIds(a, b)) return false;
    return a.path === b.path || (!!a.jobs && a.jobs === b.jobs);
  }

  /**
   * Whether a page can be a later step of an application begun at another address: the same
   * site, not another job and not a list of jobs. Many sites don't name the job in every step.
   * @param {string} begun
   * @param {string} current
   * @returns {boolean}
   */
  function canContinue(begun, current) {
    const a = read(begun);
    const b = read(current);
    if (!a || !b || a.host !== b.host || !sameIds(a, b)) return false;
    if (a.path === b.path) return true;
    if (a.jobs && b.jobs) return a.jobs === b.jobs;
    return !LIST_PAGE.test(b.path) && b.path !== '';
  }

  // ─── Public API ─────────────────────────────────────────────────
  return Object.freeze({ isSameApplication, canContinue });
})();
