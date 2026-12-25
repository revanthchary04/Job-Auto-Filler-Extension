/**
 * OriginFill — Pop-up Calendars
 * Some date boxes can't be typed in: a click opens a calendar to pick from. Calendars look
 * different on every site but work alike, so this goes by what one shows (days, months, years, a
 * title, arrows) instead of who made it: open it, go to the month, pick the day, and check that
 * the box shows the date that was meant.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillCalendar = (() => {
  'use strict';

  const Dom = OriginFillDom;

  const DAY = /^(?:0?[1-9]|[12]\d|3[01])$/;
  const YEAR = /^(?:19|20|21)\d{2}$/;
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MONTH = `(${MONTHS.join('|')})[a-z]{0,6}\\.?`;
  const MONTH_NAME = new RegExp(`^${MONTH}$`, 'i');

  const attr = (el, name) => el.getAttribute(name) || '';
  /** What an element is called in the markup, as words: "prevMonthDay" → "prev month day". */
  const namesOf = (el) => ['class', 'id', 'aria-label', 'title', 'data-handler', 'data-action'].map(name => attr(el, name)).join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9«»‹›<>]+/g, ' ').toLowerCase();
  const ownText = (el) => Array.from(el.childNodes).filter(node => node.nodeType === 3).map(node => node.textContent).join('').trim();
  const monthOf = (text) => {
    const found = String(text).trim().match(MONTH_NAME);
    return found ? MONTHS.indexOf(found[1].toLowerCase()) + 1 : 0;
  };

  // ─── Date Boxes ────────────────────────────────────────────────

  const LIBRARY = /\b(?:has ?date ?picker|date ?picker\w*|flatpickr\w*|pikaday|calendar|date ?time ?picker|month ?picker|year ?picker|date ?range ?picker|litepicker)\b/;
  const LOOKS_LIKE_DATE = /\b(?:dd|mm|yy(?:yy)?)\b|\b\d{1,2}[-/. ](?:\d{1,2}|[a-z]{3,9})[-/., ]+\d{2,4}\b|\b(?:select|choose|pick)\b.*\b(?:date|month|year)\b|^\W*(?:date|month\s*(?:&|and|\/|-)?\s*year)\W*$/i;
  const SAYS_DATE = /\b(?:date|dob|day|month|year|from|to|since|until|start(?:ed)?|end(?:ed)?|joining|relieving|birth(?:day)?)\b/i;

  /**
   * Whether a read-only box is one to pick a date for, not one that only shows something.
   * @param {HTMLElement} box
   * @returns {boolean}
   */
  function isPicker(box) {
    if (box.tagName !== 'INPUT' || !/^(?:text|search|tel|)$/.test(box.type)) return false;
    if (box.readOnly && (attr(box, 'aria-haspopup') === 'listbox' || attr(box, 'role') === 'combobox')) return false; // A drop-down: "Select"
    if ([box.placeholder, box.title, attr(box, 'aria-label')].some(hint => LOOKS_LIKE_DATE.test(hint || ''))) return true;
    for (let el = box, depth = 0; el && depth < 4 && el.querySelectorAll('input:not([type="hidden"]), select, textarea').length < 2; el = Dom.parentOf(el), depth++) {
      if (LIBRARY.test(namesOf(el))) return true;
    }
    if (box.value) return false;
    return SAYS_DATE.test(OriginFillDetector.getInputLabel(box));
  }

  /** Whether a box you can type in has a calendar that knows how the date must be written. */
  const isAttached = (box) => box.matches('.hasDatepicker, .flatpickr-input');

  /** The date a box shows, read the way that fits: 05/06/2020 can be May or June. */
  function readings(text) {
    const plain = String(text).trim().replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i, '').replace(/(\d)(?:st|nd|rd|th)\b/i, '$1').replace(/[T\s]+\d{1,2}:\d{2}.*$/, '');
    const written = /[a-z]{3}/i.test(plain) ? plain.replace(/[-/.,\s]+/g, ' ').trim() : plain;
    return ['dmy', 'mdy'].map(order => OriginFillFieldMapper.parseDate(written, order)).filter(date => date && !date.current);
  }

  /** Whether a box shows a date, as far as it shows one ("July 2024" has no day). */
  function shows(box, date) {
    return readings(box.value).some(shown => shown.year === date.year &&
      (!shown.month || !date.month || shown.month === date.month) && (!shown.day || !date.day || shown.day === date.day));
  }

  // ─── Reading a Calendar ────────────────────────────────────────

  const CELLS = 'td, th, button, a, span, div, li, p, em, b, i, abbr, time, [role="gridcell"], [role="button"]';
  // A month has 28 days at least, a list of months twelve
  const ENOUGH = { day: 28, month: 12, year: 8 };

  /** Everything on show that could be a day, a month or a year to pick. */
  function cellsOf(root) {
    return Dom.deepQueryAll(root, CELLS).flatMap(el => {
      const text = ownText(el);
      if (!text || text.length > 10) return [];
      const kind = DAY.test(text) ? 'day' : YEAR.test(text) ? 'year' : monthOf(text) ? 'month' : '';
      return kind && Dom.isVisible(el) ? [{ el, text, kind }] : [];
    });
  }

  /**
   * The calendar that has opened: an element with a month of days, or a year of months.
   * @param {HTMLElement} box
   * @param {Set<Element>} before - What was on show before
   */
  function findCalendar(box, before) {
    const cells = cellsOf(document).filter(({ el }) => !before.has(el));
    for (const [kind, enough] of Object.entries(ENOUGH)) {
      const own = cells.filter(cell => cell.kind === kind);
      if (own.length < enough) continue;
      let frame = own[Math.floor(own.length / 2)].el;
      while (frame && own.filter(({ el }) => frame.contains(el)).length < enough) frame = Dom.parentOf(frame);
      if (!frame || frame.contains(box) || frame.matches('body, html')) continue;
      // Its title and arrows stand around the days
      const length = wordsOf(frame, new Set()).length;
      for (let up = Dom.parentOf(frame), depth = 0; up && depth < 7 && !up.contains(box) && !up.matches('body, html, form'); up = Dom.parentOf(up), depth++) {
        if (wordsOf(up, new Set()).length > length * 2 + 400) break;
        frame = up;
      }
      return frame;
    }
    return null;
  }

  function wordsOf(frame, without) {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === 3) parts.push(node.textContent);
      if (node.nodeType !== 1 || without.has(node) || /^(?:select|script|style|svg)$/i.test(node.tagName) || (node !== frame && !Dom.isVisible(node))) return;
      node.childNodes.forEach(walk);
    };
    walk(frame);
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  const NAMED = new RegExp(`\\b${MONTH}[\\s,./–-]*((?:19|20)\\d{2})\\b`, 'i');
  const TURNED = new RegExp(`\\b((?:19|20)\\d{2})[\\s,./–-]*\\b${MONTH}`, 'i');
  const NUMBERED = /\b(0?[1-9]|1[0-2])\s*[/.-]\s*((?:19|20)\d{2})\b/;

  /** The month and year a calendar's title says. */
  function titleOf(words) {
    let found = words.match(NAMED);
    if (found) return { month: monthOf(found[1]), year: Number(found[2]) };
    found = words.match(TURNED);
    if (found) return { month: monthOf(found[2]), year: Number(found[1]) };
    found = words.match(NUMBERED);
    if (found) return { month: Number(found[1]), year: Number(found[2]) };
    const month = words.match(new RegExp(`\\b${MONTH}(?=\\W|$)`, 'i'));
    const year = words.match(/\b(?:19|20)\d{2}\b/);
    return { month: month ? monthOf(month[1]) : 0, year: year ? Number(year[0]) : 0 };
  }

  const choicesOf = (list) => Array.from(list.options).map(option => option.textContent.trim()).filter(Boolean);

  /** What a calendar shows now: which days, months or years, and what it is on. */
  function read(frame) {
    const cells = cellsOf(frame);
    const [days, months, years] = Object.keys(ENOUGH).map(kind => cells.filter(cell => cell.kind === kind));
    const kind = days.length >= ENOUGH.day ? 'days' : months.length >= ENOUGH.month ? 'months' : years.length >= ENOUGH.year ? 'years' : '';
    const lists = Array.from(frame.querySelectorAll('select')).filter(list => Dom.isVisible(list) && list.options.length);
    const yearList = lists.find(list => choicesOf(list).every(text => YEAR.test(text)));
    const monthList = lists.find(list => choicesOf(list).every(monthOf)) || lists.find(list => list !== yearList && list.options.length === 12);
    const yearBox = Array.from(frame.querySelectorAll('input')).find(el => YEAR.test(el.value) && Dom.isVisible(el));
    const title = titleOf(wordsOf(frame, new Set((kind === 'days' ? days : kind === 'months' ? months : []).map(cell => cell.el))));
    const picked = (list) => (list.options[list.selectedIndex] ? list.options[list.selectedIndex].textContent.trim() : '');
    return {
      kind, days, months, years, yearList, monthList, yearBox,
      year: yearList ? Number(picked(yearList)) : yearBox ? Number(yearBox.value) : title.year,
      month: monthList ? monthOf(picked(monthList)) || monthList.selectedIndex + 1 : title.month
    };
  }

  const isOpen = (frame) => !!frame && frame.isConnected && Dom.isVisible(frame) && !!read(frame).kind;

  // ─── Turning the Pages ─────────────────────────────────────────

  const POINTS = '\\b(?:arrow|chevron|angle|caret|triangle|nav|icon)\\b';
  const WAYS = {
    back: [/\bprev(?:ious)?\b|\bbackwards?\b|\bearlier\b/, new RegExp(`${POINTS}.*\\b(?:left|w)\\b|\\bleft\\b.*${POINTS}`), /^[‹«<❮◀←⟨◄]+$/],
    on: [/\bnext\b|\bforwards?\b|\blater\b/, new RegExp(`${POINTS}.*\\b(?:right|e)\\b|\\bright\\b.*${POINTS}`), /^[›»>❯▶→⟩►]+$/]
  };
  const BY_YEAR = /\b(?:super|double|years?|fast)\b|«|»|<<|>>/;

  const isOff = (el) => {
    for (let node = el, depth = 0; node && depth < 3 && !node.matches('table, tr, [role="grid"], [role="row"]'); node = node.parentElement, depth++) {
      if (node.disabled || attr(node, 'aria-disabled') === 'true' || /\b(?:disabled|unselectable|unavailable|off|blocked)\b/.test(namesOf(node))) return true;
    }
    return false;
  };

  /** The arrows that go one way: `{ el, byYear }`. */
  function arrowsOf(frame, way) {
    const [name, points, sign] = WAYS[way];
    const found = Array.from(frame.querySelectorAll('button, a, th, td, span, div, i, [role="button"]')).filter(el => {
      const text = Dom.getText(el);
      if (text.length > 16 || DAY.test(text) || YEAR.test(text) || monthOf(text) || el.querySelector('td, table, select, input, [role="gridcell"]')) return false;
      const names = `${namesOf(el)} ${text.toLowerCase()}`;
      return (sign.test(text) || name.test(names) || points.test(names)) && Dom.isVisible(el) && !isOff(el);
    });
    return found.filter(el => !found.some(other => other !== el && el.contains(other)))
      .map(el => ({ el, byYear: BY_YEAR.test(`${namesOf(el)} ${Dom.getText(el)} ${el.parentElement ? namesOf(el.parentElement) : ''}`) }));
  }

  /** The title to click for the list of months or years. */
  function titleControl(frame, state) {
    const names = /\b(?:switch|title|header|heading|label|period|current|view|month|year|btn|button)\b/;
    const says = (el) => {
      const text = Dom.getText(el);
      return text.length <= 24 && (YEAR.test(text) || !!monthOf(text) || NAMED.test(text) || TURNED.test(text) || NUMBERED.test(text));
    };
    const found = Array.from(frame.querySelectorAll('button, a, th, span, div, [role="button"]')).filter(el => says(el) && Dom.isVisible(el) && !state.months.some(cell => state.kind === 'months' && cell.el.contains(el)) &&
      !el.closest('td, [role="gridcell"]') && (el.matches('button, a, [role="button"]') || names.test(namesOf(el)) || window.getComputedStyle(el).cursor === 'pointer'));
    const innermost = found.filter(el => !found.some(other => other !== el && el.contains(other)));
    return innermost.find(el => YEAR.test(Dom.getText(el))) || innermost[0] || null;
  }

  function choose(list, isWanted) {
    const option = Array.from(list.options).find((o, i) => isWanted(o.textContent.trim(), i) && !o.disabled);
    if (!option) return false;
    list.value = option.value;
    list.dispatchEvent(new Event('input', { bubbles: true }));
    list.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function typeYear(input, year) {
    Dom.focus(input);
    Dom.setNativeValue(input, String(year));
    ['input', 'change'].forEach(type => input.dispatchEvent(new Event(type, { bubbles: true })));
    Dom.pressKey(input, 'Enter');
  }

  /**
   * Turn the pages until the month is on show, or pick it where only months are offered.
   * @returns {Promise<'ready'|'closed'|string>} 'ready' for the day; anything else is a problem
   */
  async function goTo(frame, date) {
    const began = Date.now();
    const useless = new Set();
    const signOf = (state) => `${state.kind}|${state.year}|${state.month}|${state.years.length ? state.years[0].text : ''}`;

    for (let turn = 0; turn < 500 && Date.now() - began < 12000; turn++) {
      if (!isOpen(frame)) return 'closed';
      const state = read(frame);
      const sign = signOf(state);
      const act = async (key, action, timeout = 700) => {
        action();
        const moved = await Dom.waitFor(() => !isOpen(frame) || signOf(read(frame)) !== sign, { timeout, interval: 12 });
        if (!moved) useless.add(key);
        return !!moved;
      };
      const isYear = state.year === date.year;
      if (state.kind === 'years') {
        const cell = state.years.find(({ text }) => Number(text) === date.year);
        if (cell && !isOff(cell.el) && !useless.has(cell.el)) {
          if (!await act(cell.el, () => Dom.click(cell.el)) && !date.month) return 'closed';
          continue;
        }
        if (cell) return `The calendar doesn't offer ${date.year}`;
        const [first, last] = [state.years[0], state.years[state.years.length - 1]].map(({ text }) => Number(text));
        const [arrow] = arrowsOf(frame, date.year < Math.min(first, last) ? 'back' : 'on').filter(({ el }) => !useless.has(el));
        if (!arrow) return `The calendar doesn't offer ${date.year}`;
        await act(arrow.el, () => Dom.click(arrow.el));
        continue;
      }
      if (state.kind === 'days' && isYear && state.month === date.month) return 'ready';
      if (!state.year) return 'The calendar can\'t be read';

      if (!isYear && state.yearList && !useless.has(state.yearList)) {
        if (!choicesOf(state.yearList).includes(String(date.year))) return `The calendar doesn't offer ${date.year}`;
        await act(state.yearList, () => choose(state.yearList, text => Number(text) === date.year));
        continue;
      }
      if (!isYear && state.yearBox && !useless.has('year box')) {
        await act('year box', () => typeYear(state.yearBox, date.year));
        continue;
      }
      if (state.kind === 'months' && isYear) {
        const cell = state.months.find(({ text }) => monthOf(text) === date.month);
        if (!cell || isOff(cell.el)) return 'The calendar doesn\'t offer this month';
        if (!await act('month', () => Dom.click(cell.el))) return 'closed'; // It stays open with the month picked
        continue;
      }
      if (isYear && state.monthList && !useless.has(state.monthList)) {
        if (!await act(state.monthList, () => choose(state.monthList, (text, i) => (monthOf(text) || i + 1) === date.month))) return 'The calendar doesn\'t offer this month';
        continue;
      }

      const distance = (date.year - state.year) * 12 + (state.kind === 'days' ? date.month - state.month : 0);
      const title = Math.abs(distance) > 6 && !useless.has('title') ? titleControl(frame, state) : null;
      if (title) {
        await act('title', () => Dom.click(title), 350);
        continue;
      }
      const arrows = arrowsOf(frame, distance < 0 ? 'back' : 'on').filter(({ el }) => !useless.has(el));
      const byYear = state.kind === 'days' && Math.abs(distance) < 12 ? false : arrows.some(arrow => arrow.byYear);
      const arrow = arrows.find(one => one.byYear === byYear) || arrows[0];
      if (!arrow) return `The calendar doesn't go to ${date.month ? `${MONTHS[date.month - 1].replace(/^./, c => c.toUpperCase())} ` : ''}${date.year}`;
      await act(arrow.el, () => Dom.click(arrow.el));
    }
    return 'The calendar took too long';
  }

  // ─── Picking a Date ────────────────────────────────────────────

  const TRIGGER = /\b(?:calendar|date ?picker|picker|open|trigger|toggle)\b/;

  /** The icon beside a box that opens its calendar. */
  function triggerOf(box) {
    for (let up = Dom.parentOf(box), depth = 0; up && depth < 4 && up.querySelectorAll('input:not([type="hidden"]), select, textarea').length < 2; up = Dom.parentOf(up), depth++) {
      const found = Array.from(up.querySelectorAll('button, [role="button"], a, i, svg, img, span')).find(el => !el.contains(box) && TRIGGER.test(namesOf(el)) && Dom.isVisible(el) && Dom.getText(el).length < 30);
      if (found) return found;
    }
    return null;
  }

  async function open(box) {
    const already = findCalendar(box, new Set());
    if (already && !already.closest('form')) await close(box, already); // Of the box before
    const before = new Set(cellsOf(document).map(({ el }) => el));
    const trigger = triggerOf(box);
    const ways = [() => Dom.click(box, { andFocus: true }), trigger && (() => Dom.click(trigger)), () => Dom.pressKey(box, 'ArrowDown'), () => Dom.pressKey(box, 'Enter')].filter(Boolean);
    for (const way of ways) {
      Dom.withoutSubmitting(box, way);
      const frame = await Dom.waitFor(() => findCalendar(box, before), { timeout: 700 });
      if (frame) return frame;
    }
    return null;
  }

  const CONFIRMS = /^(?:ok(?:ay)?|done|apply|set|select|confirm|save|choose|close)$/i;

  /** Press the calendar's own "OK", for those that wait for it. */
  function confirm(box, frame) {
    for (let up = frame, depth = 0; up && depth < 4 && !up.contains(box) && !up.matches('body, html'); up = Dom.parentOf(up), depth++) {
      const button = Array.from(up.querySelectorAll('button, a, [role="button"]')).find(el => CONFIRMS.test(Dom.getText(el)) && Dom.isVisible(el));
      if (!button) continue;
      Dom.click(button);
      return true;
    }
    return false;
  }

  async function close(box, frame) {
    const isClosed = () => Dom.waitFor(() => !isOpen(frame), { timeout: 300 });
    if (!isOpen(frame)) return;
    Dom.blur(box);
    if (await isClosed()) return;
    Dom.click(document.body);
    if (await isClosed() || box.closest('dialog, [role="dialog"]')) return; // Escape would close the form too
    Dom.pressKey(box, 'Escape');
    await isClosed();
  }

  /**
   * Pick a date from a box's calendar.
   * @param {HTMLElement} box
   * @param {{ year: number, month?: number, day?: number }} date
   * @param {{ ends?: boolean }} [options] - ends: take the month's last day when none is known
   * @returns {Promise<{ success: boolean, note: string, skip?: boolean }>}
   */
  async function pick(box, date, { ends = false } = {}) {
    const was = box.value;
    Dom.scrollIntoView(box);
    const frame = await open(box);
    if (!frame) return { success: false, note: 'The calendar didn\'t open — pick this date yourself' };

    if (!date.month && read(frame).kind !== 'years') {
      await close(box, frame);
      return { success: false, skip: true, note: 'Your profile has only the year here — add the month in Settings' };
    }
    const reached = await goTo(frame, date);
    let problem = ['ready', 'closed'].includes(reached) ? '' : reached;
    if (reached === 'ready') {
      const { days } = read(frame);
      // Days of the months before and after may be there too: this one begins at its 1
      const own = days.slice(days.findIndex(({ text }) => Number(text) === 1)).slice(0, new Date(date.year, date.month, 0).getDate());
      const last = OriginFillFormats.lastDayOf(date.year, date.month);
      const offered = own.filter(({ text, el }) => !isOff(el) && (!ends || Number(text) <= last));
      const cell = date.day ? own.find(({ text }) => Number(text) === date.day) : offered[ends ? offered.length - 1 : 0];
      if (!cell || isOff(cell.el)) problem = 'The calendar doesn\'t offer this day';
      else Dom.click(cell.el);
    }
    const isSet = () => box.value !== was && !!box.value;
    if (!problem && !await Dom.waitFor(isSet, { timeout: 500 }) && isOpen(frame) && confirm(box, frame)) await Dom.waitFor(isSet, { timeout: 900 });
    await close(box, frame);
    if (problem) return { success: false, note: `${problem} — pick this date yourself` };
    if (!shows(box, date)) return { success: false, note: box.value ? `The calendar gave "${box.value}" — please check` : 'The calendar didn\'t take the date — pick it yourself' };
    const needsDay = !date.day && readings(box.value).some(shown => shown.day);
    return { success: true, note: needsDay ? 'Your profile has no day for this — please check' : '' };
  }

  // ─── Public API ────────────────────────────────────────────────
  return Object.freeze({ isPicker, isAttached, pick, shows });
})();
