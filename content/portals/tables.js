/**
 * OriginFill — Boxes in Tables
 * Older portals and college forms put their boxes in a table: "Company | Designation | From | To"
 * over rows of boxes, "10th", "12th" and "Graduation" down the side, or "First name [ ] Last name
 * [ ]" in one row. Such a box has no label of its own. This reads its name from the headings, the
 * start of its row or the text beside it, and says which boxes are about the same job or school.
 *
 * @license AGPL-3.0
 * @author CharyWorld
 */

var OriginFillTables = (() => {
  'use strict';

  const Dom = OriginFillDom;
  const { parentOf } = Dom;

  // ─── What a Page Says ──────────────────────────────────────────

  let notes = null;

  /** What was found out about an element, kept until the code that asks is done: nothing on the page changes before. */
  function once(kind, el, find) {
    if (!notes) {
      const own = {};
      notes = own;
      Promise.resolve().then(() => { if (notes === own) notes = null; });
    }
    const known = notes[kind] || (notes[kind] = new Map());
    if (!known.has(el)) known.set(el, find(el));
    return known.get(el);
  }

  /** Read the page anew from here on. */
  function refresh() {
    notes = null;
  }

  const BOXES = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea, ' +
    '[contenteditable="true"], [role="combobox"]:not(input):not(textarea), [aria-haspopup="listbox"]:not(input):not(textarea)';
  const HEADINGS = 'h1, h2, h3, h4, h5, h6, legend, [role="heading"]';
  const NO_CELL = /^(?:SCRIPT|STYLE|TEMPLATE|NOSCRIPT|BR|HR|LINK|META|COL|COLGROUP)$/;
  const BLOCK = /^(?:P|DIV|H[1-6]|UL|OL|DL|DT|DD|LI|TABLE|T[BHR]|T[BH]ODY|THEAD|TD|SECTION|ARTICLE|HEADER|FIELDSET|LEGEND|FORM)$/;
  // What stands beside a box and doesn't name it: its unit, how to write it, a link that empties the row
  const NO_NAME = /^[\s(]*(?:years?|yrs?|months?|days?|hours?|in\s+(?:years?|months?|lakhs?|%)|lakhs?|lacs?|lpa|per\s+(?:annum|month|year)|p\.?\s?a\.?|n\s*\/\s*a|nil|none|or|and)[\s).]*$/i;
  const ACTION = /^\W*(?:actions?|(?:add|remove|delete|clear|reset|edit|save|copy|upload|browse|view)(?:\s+(?:row|more|another|new|this|entry|file))*|optional|required|mandatory)\W*$/i;
  const A_DATE = /^\d{1,2}[\s./-]\p{L}{3,9}[\s./-]\d{2,4}$/u;

  const shownIn = (box) => (box.tagName === 'SELECT' ? ((box.selectedOptions || [])[0] || {}).text : box.value) || '';
  /** A box that is switched off and only shows something: "10th" at the start of a row. */
  const isLocked = (box) => (box.disabled || box.readOnly) && says(shownIn(box)) && !A_DATE.test(shownIn(box).trim());

  // "1.", "(a)", "ii)": but "X" and "XII" are exams
  const COUNTS = /^\W*(?:\d{1,2}|[a-h]|i{1,3}|iv|vi{0,3}|ix)\W*$/i;
  /** Whether words can stand over a column of boxes. */
  const saysMuch = (text) => /\p{L}/u.test(text || '') && !ACTION.test(text) && !COUNTS.test(text) && !OriginFillDetector.saysNothing(text.replace(/^[\s(]+|[\s)]+$/g, ''));
  /** Whether words beside a box can be its name. */
  const says = (text) => saysMuch(text) && !NO_NAME.test(text);

  const boxesIn = (el) => once('boxes', el, () => (el.matches(BOXES) ? [el] : Dom.deepQueryAll(el, BOXES)).filter(box => !isLocked(box)));

  /** What a cell says beside its boxes and buttons; '' when that is no name. */
  const wordsIn = (el) => once('words', el, () => {
    const text = el.matches(BOXES) ? '' : OriginFillDetector.wordsIn(el);
    if (says(text)) return text;
    const locked = (el.matches(BOXES) ? [el] : Array.from(el.querySelectorAll(BOXES))).find(isLocked);
    return locked ? shownIn(locked).trim() : '';
  });

  /** What a heading says, also when it's a button to sort by or only there for screen readers. */
  const headingWords = (el) => once('heading words', el, () => {
    const text = wordsIn(el) || OriginFillDetector.wordsIn(el, 'input, select, textarea, script, style');
    if (saysMuch(text)) return text;
    if (/^\W*%\W*$/.test(el.textContent)) return 'Percentage';
    return el.matches('th, [role="columnheader"]') && saysMuch(el.textContent) ? el.textContent.replace(/[*✱∗]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  });

  const BARE_DATE = /^(?:from|to|till|until|since|start(?:ed)?|end(?:ed)?|join(?:ed|ing)|left|reliev(?:ed|ing))(?:\s+(?:date|on|year|month))?$/i;

  /** What a name asks for on its own: 'company', 'from', 'tenthScore'…; null when it says nothing. */
  const kindOf = (text) => once('kind', text, () => {
    if (BARE_DATE.test(text)) return text.toLowerCase().split(/\s/)[0];
    const { fieldType } = OriginFillFieldMapper.classifyText({ label: text });
    return fieldType || (OriginFillFAQ.match(text) || {}).id || null;
  });

  // ─── Rows and Columns ──────────────────────────────────────────

  const childrenOf = (el) => once('children', el, () => Array.from(el.children)
    .filter(child => !NO_CELL.test(child.tagName) && !(child.tagName === 'INPUT' && child.type === 'hidden') && Dom.isVisible(child)));
  const asRow = (el, cells) => ({ el, cells: cells.map((cell, i) => ({ el: cell, from: i, to: i + 1 })) });
  const widthOf = (row) => Math.max(0, ...row.cells.map(cell => cell.to));

  /** The rows of a <table>, each cell with the columns it stands in; those that reach down from a row above too. */
  const rowsOfTable = (table) => once('rows', table, () => {
    const reaching = new Map(); // Column → the cell that reaches down there
    return Array.from(table.rows).map(tr => {
      const shown = Array.from(tr.cells).filter(Dom.isVisible);
      const own = shown.length ? shown : Array.from(tr.cells); // Headings can be there for screen readers only
      const cells = [];
      for (let column = 0; own.length || [...reaching.keys()].some(at => at >= column);) {
        const held = reaching.get(column);
        if (held) {
          cells.push(held.cell);
          held.left--;
          if (held.left <= 0) reaching.delete(column);
          column = held.cell.to;
          continue;
        }
        const el = own.shift();
        if (!el) {
          column++;
          continue;
        }
        const cell = { el, from: column, to: column + Math.max(1, el.colSpan || 1) };
        if (el.rowSpan > 1) reaching.set(column, { cell, left: el.rowSpan - 1 });
        cells.push(cell);
        column = cell.to;
      }
      return { el: tr, cells };
    }).filter(row => row.cells.length && (Dom.isVisible(row.el) || row.cells.every(({ el }) => el.tagName === 'TH')));
  });

  /** How many columns the children of an element are laid out in when nothing marks the rows (display: grid). */
  function columnsDrawn(el) {
    const style = window.getComputedStyle(el);
    return /grid/.test(style.display || '') ? String(style.gridTemplateColumns || '').split(/\s+/).filter(size => /^[\d.]+px$/.test(size)).length : 0;
  }

  /** The rows of such an element: its children one after another, wide ones across several columns. */
  function rowsDrawn(el, columns) {
    const rows = [];
    let at = columns;
    childrenOf(el).forEach(child => {
      const { gridColumnStart, gridColumnEnd } = window.getComputedStyle(child);
      const span = `${gridColumnStart} / ${gridColumnEnd}`.match(/span (\d+)/);
      const width = Math.min(columns, span ? Number(span[1]) : /\/ -1$/.test(`${gridColumnStart} / ${gridColumnEnd}`) ? columns : 1);
      if (at + width > columns) {
        rows.push({ el, cells: [] });
        at = 0;
      }
      rows[rows.length - 1].cells.push({ el: child, from: at, to: at + width });
      at += width;
    });
    return rows;
  }

  /**
   * The rows around a row, in order: those of its table, or the elements like it that stand one
   * after another.
   * @param {HTMLElement} el - What may be a row
   * @returns {{ top: HTMLElement, rows: Array<{ el: HTMLElement, cells: Object[] }>, isTable: boolean }|null}
   */
  const gridAround = (el) => once('grid', el, () => {
    if (el.tagName === 'TR') {
      const table = el.closest('table');
      return table ? { top: table, rows: rowsOfTable(table), isTable: true } : null;
    }
    if (/^(?:TABLE|THEAD|TBODY|TFOOT|TD|TH)$/.test(el.tagName)) return null;
    if (el.getAttribute('role') === 'row') {
      const table = el.closest('[role="table"], [role="grid"], [role="treegrid"]') || parentOf(el);
      const cellsOf = (row) => Array.from(row.querySelectorAll('[role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]'));
      const rows = Array.from(table.querySelectorAll('[role="row"]')).filter(Dom.isVisible).map(row => asRow(row, cellsOf(row))).filter(row => row.cells.length);
      return rows.some(row => row.el === el) ? { top: table, rows, isTable: true } : null;
    }
    const own = childrenOf(el).length;
    if (own < 2) return null;
    const columns = columnsDrawn(el);
    if (columns > 1 && own > columns) return { top: el, rows: rowsDrawn(el, columns), isTable: false };

    const siblings = childrenOf(parentOf(el));
    const run = [el];
    [-1, 1].forEach(step => {
      for (let i = siblings.indexOf(el) + step; siblings[i]; i += step) {
        const beside = siblings[i];
        const cells = childrenOf(beside).length;
        if (cells > 1 && Math.abs(cells - own) <= 1) run[step < 0 ? 'unshift' : 'push'](beside);
        else if (boxesIn(beside).length || beside.matches(HEADINGS) || beside.querySelector(HEADINGS)) break;
      }
    });
    return { top: parentOf(el), rows: run.map(row => asRow(row, childrenOf(row))), isTable: false };
  });

  /** Whether a row only has headings in it; `isMarked`: the page says so itself. */
  const headingIn = (row) => once('heading', row, () => {
    const said = row.cells.filter(({ el }) => headingWords(el));
    const marks = (el) => el.matches('th, [role="columnheader"]') || !!el.closest('thead');
    const isMarked = said.length > 0 && said.every(({ el }) => marks(el));
    const hasBoxes = row.cells.some(({ el }) => boxesIn(el).some(box => !(isMarked && box.type === 'checkbox'))); // "Select all"
    return { isHeading: !hasBoxes && (said.length > 1 || (isMarked && row.cells.length === 1)), isMarked };
  });
  const isHeading = (row) => headingIn(row).isHeading;

  const knownIn = (row) => new Set(row.cells.map(({ el }) => kindOf(headingWords(el))).filter(Boolean)).size;

  /** The headings among some rows without boxes. Saved entries can stand there too: "Acme | Engineer | 2024". */
  function chooseHeads(group) {
    const marked = group.filter(row => headingIn(row).isMarked);
    if (marked.length) return marked;
    const best = group.reduce((one, row) => (one && knownIn(one) > knownIn(row) ? one : row), null);
    const above = group[group.indexOf(best) - 1];
    // "Period" over "From" and "To"
    return above && above.cells.some(cell => cell.to - cell.from > 1) ? [above, best] : [best];
  }

  /** The headings over a row: the nearest in its table, or those that stand above the table in a part of their own. */
  function headsOver(grid, at) {
    const isMarked = (row) => isHeading(row) && headingIn(row).isMarked;
    const test = grid.rows.slice(0, at).some(isMarked) ? isMarked : isHeading;
    let last = at - 1;
    while (last >= 0 && !test(grid.rows[last])) last--;
    if (last >= 0) {
      let first = last;
      while (first > 0 && test(grid.rows[first - 1])) first--;
      return chooseHeads(grid.rows.slice(first, last + 1));
    }
    if (!isWhole(grid)) return [];
    const width = widthOf(grid.rows[at]);
    for (let node = grid.top, depth = 0; node && node !== document.body && !node.matches('form, td, th') && depth < 3; node = parentOf(node), depth++) {
      let above = node.previousElementSibling;
      while (above && (!Dom.isVisible(above) || NO_CELL.test(above.tagName))) above = above.previousElementSibling;
      if (!above) continue;
      const rows = boxesIn(above).length ? [] : rowsWithin(above).filter(row => isHeading(row) && Math.abs(widthOf(row) - width) <= 1);
      return rows.length ? chooseHeads(rows) : [];
    }
    return [];
  }

  const A_PART = /^\W*(?:select\s+)?(?:day|month|year|dd|mm|mmm|yy|yyyy)\W*$/i;
  /** Whether there is nothing but rows in a part of the page: the lists for a month and a year in one cell are no row. */
  function isWhole(grid) {
    if (grid.isTable) return true;
    const isPart = (box) => A_PART.test(box.placeholder || (box.options && box.options[0] ? box.options[0].text : ''));
    return childrenOf(grid.top).every(child => boxesIn(child).length === 0 || grid.rows.some(row => row.el === child)) &&
      !grid.rows.some(row => about(row).boxes.length > 0 && about(row).boxes.every(({ el }) => boxesIn(el).every(isPart)));
  }

  /** Whether a heading is drawn over a box and not beside it, as far as the page is drawn. */
  function isAbove(heading, el) {
    const [a, b] = [heading, el].map(node => node.getBoundingClientRect());
    if (a.width < 4 || b.width < 4) return true;
    const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return across > 0.3 * Math.min(a.width, b.width) && down < 0.5 * Math.min(a.height, b.height);
  }

  /** The rows an element holds, however deep, or is. */
  function rowsWithin(el) {
    const table = el.matches('table') ? el : el.querySelector('table');
    if (table) return rowsOfTable(table);
    let box = el;
    while (childrenOf(box).length === 1) [box] = childrenOf(box);
    const inside = childrenOf(box).filter(child => childrenOf(child).length > 1);
    return inside.length ? inside.map(row => asRow(row, childrenOf(row))) : [asRow(box, childrenOf(box))];
  }

  /** What stands over a column: the last of its headings, with the one above it when that alone says little. */
  function headingOver(heads, column) {
    const cells = [...new Set(heads.map(row => (row.cells.find(({ from, to }) => from <= column && column < to) || {}).el).filter(Boolean))];
    const words = cells.map(headingWords).filter((text, i, all) => text && text !== all[i - 1]);
    const [above, last] = words.length > 1 ? words.slice(-2) : ['', words[0] || ''];
    return above && !kindOf(last) ? `${above} ${last}` : last;
  }

  /** What a row holds: the words before its first box, and whether each box after it has words of its own. */
  const about = (row) => once('about', row, () => {
    const boxes = row.cells.filter(({ el }) => boxesIn(el).length > 0);
    const first = row.cells.indexOf(boxes[0]);
    const said = (cells) => cells.map(({ el }) => wordsIn(el)).filter(Boolean);
    const before = row.cells.slice(0, Math.max(0, first));
    return {
      boxes,
      lead: said(before).join(' '),
      leads: before.map(({ el }) => el).filter(wordsIn),
      hasPairs: said(row.cells.slice(first + 1).filter(cell => !boxes.includes(cell))).some(text => !JOINS.test(text))
    };
  });

  const JOINS = /^(?:to|till|until|through|and|[–—-])$/i;

  // ─── Which Way a Table Runs ────────────────────────────────────

  const EXAM = '(?:(?:class|std\\.?|standard)\\s*)?(?:10|12|x|xii)(?:\\s*th)?(?:\\s*(?:std\\.?|standard|class|grade))?|10\\s*\\+\\s*2|\\+\\s*2|plus\\s+two|s\\.?\\s?s\\.?\\s?l?\\.?\\s?c\\.?|h\\.?\\s?s\\.?\\s?c\\.?|matric\\w*|inter(?:mediate)?|puc|' +
    '(?:senior\\s+|higher\\s+)?secondary(?:\\s+school)?|high\\s+school';
  const LEVEL = '(?:under|post)?[\\s-]?graduat(?:e|ion)|[up]\\.?\\s?g\\.?|(?:bachelor|master|doctor)(?:[\'’]?s)?|doctorate|ph\\.?\\s?d\\.?|diploma|iti|polytechnic|degree';
  const REST = '(?:any\\s+)?others?|(?:any\\s+)?(?:other|additional|professional|highest)\\s+(?:qualifications?|degrees?|courses?|examinations?)';
  const STUDIES = new RegExp(`^(?:${EXAM}|${LEVEL}|${REST})(?:\\s+(?:degree|course|level|examination|exam))?$`, 'i');
  const JOBS = /^(?:(?:most\s+)?(?:present|current|previous|last|latest|past|recent|earlier|prior|former)|\d(?:st|nd|rd|th)|first|second|third|fourth|fifth)(?:\s+(?:present|current|previous|last|recent))*(?:\s+(?:company|employer|employment|organi[sz]ation|job|experience|position|one))?\s*[-–#(]?\s*\d?\)?$/i;
  const NUMBERED = /^(?:company|employer|organi[sz]ation|job|experience|school|college|institut(?:e|ion)|qualification|degree|skill|language|entry|row|record|reference|project|no\.?|#)?\s*[-–#(]?\s*(?:\d{1,2}|[ivx]{1,4}|[a-e])\s*[).:]?$/i;
  const RELATIVES = /^(?:father|mother|spouse|husband|wife|brother|sister|son|daughter|guardian|child(?:ren)?|siblings?)\b/i;

  /** Whether a name is of one entry ("10th / SSC", "Graduation (B.Tech)", "Previous employer", "Father"), not of what is asked. */
  function isEntryName(text) {
    if (JOBS.test(text) || NUMBERED.test(text) || RELATIVES.test(text)) return true;
    const parts = text.replace(/\([^)]*\)/g, ' ').split(/\s*[/,&|]\s*|\s+(?:or|and)\s+/i).map(part => part.trim()).filter(Boolean);
    return parts.length > 0 && parts.every(part => STUDIES.test(part) || !!OriginFillFuzzyMatch.degreeName(part, true));
  }

  // "Particulars | Details": what is asked stands at the start of each row
  const SAYS_NOTHING = /^(?:(?:your|candidate['’]?s?|applicant['’]?s?)\s+)?(?:details?|values?|answers?|responses?|information|inputs?|particulars?|descriptions?|data|remarks?|entry|reply|yes\s*\/\s*no|to\s+be\s+filled\b.*|(?:please\s+)?(?:fill|enter|specify|select|choose)\b.*)$/i;

  /** Whether the starts of the rows say what is asked, and the headings whose it is: "Company [ ] [ ]". */
  function runsAcross(columns, leads) {
    if (leads.length === 0) return false;
    if (columns.every(name => SAYS_NOTHING.test(name))) return true;
    const kinds = (names) => new Set(names.map(kindOf).filter(Boolean)).size;
    const entries = (names) => names.filter(isEntryName).length > names.length / 2;
    if (entries(leads) !== entries(columns)) return entries(columns);
    const [down, along] = [kinds(leads), kinds(columns)];
    return down === along ? columns.length < 2 : down > along;
  }

  /**
   * The rows of boxes under the same headings.
   * @returns {{ heads: Object[], rows: Object[], columns: number[], names: string[], leads: string[], isAcross: boolean }|null}
   */
  function blockAround(grid, at) {
    const heads = headsOver(grid, at);
    if (heads.length === 0) return null;
    return once('block', heads[heads.length - 1], () => {
      const start = grid.rows.indexOf(heads[heads.length - 1]);
      let end = start + 1;
      while (end < grid.rows.length && !(isHeading(grid.rows[end]) && (headingIn(grid.rows[end]).isMarked || !headingIn(heads[0]).isMarked))) end++;
      const rows = grid.rows.slice(start + 1, end).filter(row => about(row).boxes.length > 0 && !about(row).hasPairs);
      const columns = [...new Set(rows.flatMap(row => about(row).boxes.map(cell => cell.from)))].sort((a, b) => a - b);
      const names = columns.map(column => headingOver(heads, column)).filter(Boolean);
      const leads = rows.map(row => about(row).lead).filter(Boolean);
      return { grid, heads, rows, columns, names, leads, isAcross: runsAcross(names, leads) };
    });
  }

  // ─── What It Is About ──────────────────────────────────────────

  const THEIRS = /\b(?:family|relatives?|references?|referees?|nominees?|depend[ae]nts?|emergency|siblings?|children|parents?)\b/i;
  // Neither a job nor a school, whatever its columns are called
  const OTHER_THINGS = /\b(?:projects?|trainings?|workshops?|seminars?|conferences?|publications?|papers?|patents?|awards?|achievements?|honou?rs|scholarships?|memberships?|extra-?\s?curricular|co-?curricular|activit(?:y|ies)|hobb(?:y|ies)|sports?|volunteer\w*|gaps?|breaks?|travel\w*|passport|visa|documents?|salary\s+(?:details?|break-?up|structure))\b/i;
  const NAMES = ['fullName', 'firstName', 'lastName'];
  const ABOUT_YOU = /\b(?:current|present|notice|ctc|expected|total|your|candidate|applicant)\b/i;

  /** The nearest line above some rows that isn't about boxes: "Employment details". */
  function titleOf({ grid, heads }) {
    for (let i = grid.rows.indexOf(heads[0]) - 1; i >= 0; i--) {
      const words = grid.rows[i].cells.map(({ el }) => headingWords(el)).filter(Boolean);
      if (words.length === 1 && about(grid.rows[i]).boxes.length === 0) return words[0];
      if (about(grid.rows[i]).boxes.length) break;
    }
    const caption = grid.top.querySelector(':scope > caption');
    if (caption && says(caption.textContent)) return caption.textContent.trim();
    for (let node = grid.top, depth = 0; node && node !== document.body && depth < 6; node = parentOf(node), depth++) {
      for (let above = node.previousElementSibling, i = 0; above && i < 4; above = above.previousElementSibling, i++) {
        if (NO_CELL.test(above.tagName) || !Dom.isVisible(above)) continue;
        if (boxesIn(above).length) return '';
        const titles = above.matches(HEADINGS) ? [] : Array.from(above.querySelectorAll(HEADINGS));
        const text = titles.length ? titles[titles.length - 1].textContent.trim() : wordsIn(above);
        if (text && text.length <= 80 && !(heads.some(row => row.el === above || above.contains(row.el)))) return text;
      }
    }
    return '';
  }

  /** The part of an application some rows are for: 'work', 'education', 'skills'…, or null when they don't say. */
  const sectionOf = (block) => once('section', block, () => {
    const { SOMEONE_ELSE, sectionFromText } = OriginFillFieldMapper;
    const [asked, whose] = block.isAcross ? [block.leads, block.names] : [block.names, block.leads];
    const title = titleOf(block);
    const count = block.isAcross ? block.columns.length : block.rows.length;
    if (THEIRS.test(title) || asked.some(name => /\brelation(?:ship)?\b/i.test(name)) || (whose.length > 0 && whose.every(name => RELATIVES.test(name)))) return SOMEONE_ELSE;
    const { section } = sectionFromText(title) || {};
    if (section) return section;
    if (OTHER_THINGS.test(title) || asked.some(name => OTHER_THINGS.test(name) && !kindOf(name))) return SOMEONE_ELSE;
    const kinds = asked.map(kindOf);
    const has = (...types) => types.some(type => kinds.includes(type));
    // You have one name: a list of them is of other people, and so is one beside a job title
    if (has(...NAMES) && !block.isAcross && (count > 1 || (has('company', 'jobTitle') && !asked.some(name => ABOUT_YOU.test(name))))) return SOMEONE_ELSE;
    if (count < 2) return null;
    const isWork = has('company') || (has('jobTitle') && has('from', 'joining', 'start', 'workPeriod', 'workStartDate'));
    const isSchool = has('institution', 'degree', 'fieldOfStudy', 'gpa', 'eduEndYear');
    return isWork && !isSchool ? 'work' : isSchool && !isWork ? 'education' : null;
  });

  // ─── The Name of a Box ─────────────────────────────────────────

  const isList = (el) => el.matches('select, [role="combobox"], [aria-haspopup="listbox"]');
  // Asked for in parts, or with a beginning and an end: several boxes of one kind share the name
  const IN_PARTS = /\b(?:dates?|to|till|until|duration|period|tenure|experience|birth|dob|from|start(?:ed)?|end(?:ed)?|join(?:ed|ing)?|reliev(?:ed|ing)|pass(?:ed|ing)|graduat\w+|complet\w+|month|year|when|since|valid\w*|expir\w+)\b/i;
  const sharesName = (name, before, input) => before.length <= 3 && (before.every(box => isList(box) !== isList(input)) || IN_PARTS.test(name));

  const ids = new WeakMap();
  let lastId = 0;
  const idOf = (el) => {
    if (!ids.has(el)) ids.set(el, ++lastId);
    return ids.get(el);
  };

  /** The rows of boxes under some headings, with those where the same headings come again: "Company | Designation" for each job. */
  const rowsUnder = (block) => once('under', block, () => {
    const { grid, heads } = block;
    const said = (row) => row.cells.map(({ el }) => headingWords(el)).join('|');
    const [last] = heads.slice(-1);
    const again = grid.rows.filter(row => row === last || (isHeading(row) && said(row) === said(last)));
    if (again.length < 2) return block.rows;
    return again.flatMap(head => {
      const next = grid.rows.slice(grid.rows.indexOf(head) + 1);
      const end = next.findIndex(isHeading);
      return next.slice(0, end < 0 ? next.length : end).filter(row => about(row).boxes.length > 0);
    });
  });

  // Beside "Skill", "Language" or "Certificate": more about that one, not another question
  const DETAILS = /^(?:(?:no\.?|number|total)\s+(?:of\s+)?)?(?:years?|months?|exp(?:erience)?|proficien\w*|level|rating|scale|read\w*|writ\w*|speak\w*|spoken|understand\w*|fluen\w*|versions?|last\s+used|certified|issue[dr]?|issuing|authority|institut\w*|valid\w*|expir\w*|dates?|scores?|grades?|remarks?|since|from|to)\b/i;

  /** What the headings and the start of its row say about a box. */
  function underHeadings(grid, at, cell, input) {
    const row = grid.rows[at];
    if (about(row).hasPairs) return null;
    const block = blockAround(grid, at);
    const heading = block && headingOver(block.heads, cell.from);
    if (!heading) return null;
    const over = (column) => block.heads[block.heads.length - 1].cells.find(({ from, to }) => from <= column && column < to);
    if (!grid.isTable && over(cell.from) && !isAbove(over(cell.from).el, cell.el)) return null;
    const { lead, boxes } = about(row);
    // "Total experience" under a list of jobs, "Address" on a page laid out in a table
    const isAlone = !!lead && boxes.length === 1 && !isEntryName(lead) && (block.isAcross ? block.columns.length === 1 : block.leads.length < block.rows.length / 2 && !!kindOf(lead));
    if (isAlone) return { asks: lead, whose: '', label: lead, isHeaded: true, section: null, entry: null, number: 0, count: 1, source: row.el, named: about(row).leads, cell: cell.el, heading, lead };
    const isAcross = block.isAcross && !!lead;
    const [asks, other] = isAcross ? [lead, heading] : [heading, lead];
    // One heading over two boxes: a list and a text box, or the parts of a date
    const together = isAcross ? [cell] : about(row).boxes.filter(({ from }) => over(from) === over(cell.from));
    const before = together.slice(0, together.findIndex(({ el }) => el === cell.el) + 1).flatMap(({ el }) => boxesIn(el));
    if (!sharesName(asks, before.slice(0, before.indexOf(input)), input)) return null;

    const rows = rowsUnder(block);
    const number = isAcross ? block.columns.indexOf(cell.from) : rows.indexOf(row);
    const count = isAcross ? block.columns.length : rows.length;
    const whose = other && !SAYS_NOTHING.test(other) && !/^\W*(?:no\W*)?\d*\W*$/i.test(other) ? other : '';
    return {
      asks, whose, number, count,
      line: `line-${idOf(grid.top)}-${number}`,
      isDetailed: !isAcross && about(row).boxes.length > 1 && block.names.length > 1 && block.names.filter(name => name !== heading).every(name => DETAILS.test(name)),
      label: whose ? `${whose} – ${asks}` : asks,
      isHeaded: true,
      section: sectionOf(block),
      entry: count > 1 || whose ? `table-${idOf(grid.top)}-${number}` : null,
      source: isAcross ? row.el : (over(cell.from) || {}).el,
      named: isAcross ? about(row).leads : [over(cell.from)].filter(Boolean).map(({ el }) => el),
      cell: cell.el, heading, lead
    };
  }

  /** "Company [ ] [ ]", "Designation [ ] [ ]": a job in each column, though nothing says so above them. */
  function inColumns(grid, at, cell, input) {
    const [row, { lead, boxes, hasPairs }] = [grid.rows[at], about(grid.rows[at])];
    if (!lead || hasPairs || boxes.length < 2) return null;
    const isAlike = (other) => {
      const { lead: name, boxes: own, hasPairs: named } = about(other);
      return !!name && !named && own.length === boxes.length && own.every(({ el }) => boxesIn(el).length === 1 && boxesIn(el)[0].tagName === boxesIn(own[0].el)[0].tagName);
    };
    const rows = grid.rows.filter(isAlike);
    const kinds = rows.map(other => kindOf(about(other).lead));
    const section = kinds.includes('company') && kinds.length > 1 ? 'work' : kinds.includes('institution') && kinds.length > 1 ? 'education' : null;
    if (!section || !rows.includes(row)) return null;
    const number = boxes.findIndex(({ el }) => el === cell.el);
    return { asks: lead, whose: '', label: lead, isHeaded: true, section, number, count: boxes.length, entry: `table-${idOf(grid.top)}-${number}`, source: row.el, named: about(row).leads, cell: cell.el, heading: '', lead };
  }

  /** The cell with the name of a box, beside it in its row, and what it says. */
  function besideIn(grid, at, cell, input) {
    const { cells } = grid.rows[at];
    const own = cells.indexOf(cell);
    // "( ) Male ( ) Female": the words after the last one tell that they follow their button
    if (/^(?:checkbox|radio)$/.test(input.type)) {
      const isAlike = (box) => box.type === input.type && box.name === input.name;
      const after = (i) => (cells[i + 1] && boxesIn(cells[i + 1].el).length === 0 ? wordsIn(cells[i + 1].el) : '');
      const last = Math.max(...cells.map(({ el }, i) => (boxesIn(el).some(isAlike) ? i : -1)));
      if (after(last)) return after(own) ? { words: after(own), el: cells[own + 1].el } : null;
    }
    const before = boxesIn(cell.el).slice(0, boxesIn(cell.el).indexOf(input));
    for (let i = own - 1; i >= 0; i--) {
      const inside = boxesIn(cells[i].el);
      const words = inside.length ? '' : wordsIn(cells[i].el);
      if (words) return isLabel(cells[i].el, words) && !isOfAnother(cells[i].el, before, input) && sharesName(words, before, input) ? { words, el: cells[i].el } : null;
      before.unshift(...inside);
    }
    return null;
  }

  const isLabel = (el, words) => words.length <= 100 && !(/[.!]$/.test(words) && words.split(' ').length > 4) && !OriginFillDetector.isExplanation(el);
  /** Whether some words are the <label> of a box that stands elsewhere. */
  const isOfAnother = (el, before, input) => [el, ...el.querySelectorAll('label')].some(({ control }) => control && control !== input && !before.includes(control));

  /**
   * Whether the boxes of a long list of things each follow their name: "First name", [ ], "Last
   * name", [ ]. Then a line above a box names it; elsewhere it can be a remark or a title.
   */
  function isRegular({ cells }) {
    const boxes = cells.map((cell, i) => i).filter(i => boxesIn(cells[i].el).length > 0);
    const named = boxes.filter(i => i > 0 && boxesIn(cells[i - 1].el).length === 0 && wordsIn(cells[i - 1].el));
    const headed = named.filter(i => cells[i - 1].el.matches(HEADINGS));
    return boxes.length > 1 && named.length >= boxes.length / 2 && (headed.length === 0 || headed.length === boxes.length);
  }

  /**
   * What the table around a box says about it.
   * @param {HTMLElement} input
   * @returns {{ asks: string, whose: string, label: string, isHeaded: boolean, section?: string|null,
   *   entry?: string|null, number?: number, count?: number, source?: HTMLElement, cell?: HTMLElement,
   *   heading?: string, lead?: string }|null} `asks`: what goes in; `whose`: the job, school or
   *   person it is about, as the table calls it ("12th"); `entry`: the same for the boxes of one
   *   entry; `number` is its place among `count`; `named`: the elements with the name
   */
  const placeOf = (input) => once('place', input, () => {
    if (!input.isConnected || !OriginFillDetector.wordsIn) return null;
    let beside = null;
    for (let node = input, row = parentOf(input), depth = 0; row && row !== document.body && depth < 10; node = row, row = parentOf(row), depth++) {
      if (node !== input && (boxesIn(node).length > 4 || namesItself(node, input))) break;
      const grid = gridAround(row);
      const at = grid ? grid.rows.findIndex(({ el, cells }) => el === row && cells.some(cell => cell.el === node)) : -1;
      if (at < 0) continue;
      const cell = grid.rows[at].cells.find(({ el }) => el === node);
      const headed = underHeadings(grid, at, cell, input) || inColumns(grid, at, cell, input);
      if (headed) return headed;
      // Outside a table a text far above a box or in a long list of things can be anything
      const isLoose = !grid.isTable && (depth >= 5 || (grid.rows[at].cells.length > 6 && !isRegular(grid.rows[at])));
      const found = beside || isLoose ? null : besideIn(grid, at, cell, input);
      if (found) beside = { asks: found.words, whose: '', label: found.words, isHeaded: false, named: [found.el] };
      if (row.matches('form, main, [role="dialog"]')) break;
    }
    return beside;
  });

  /** Whether words inside a cell name the box already: "First name" over it. What comes after it is its unit. */
  function namesItself(node, input) {
    const words = OriginFillDetector.wordsIn(node, undefined, input);
    return says(words) && !JOINS.test(words);
  }

  // ─── Words in the Same Line ────────────────────────────────────

  /** The words right before a box, or after it, up to the next box or line; `mark`: with their "*". */
  function inLine(input, isAfter = false, mark = ' ') {
    const next = (node) => (isAfter ? node.nextSibling : node.previousSibling);
    for (let node = input, depth = 0; node && depth < 4; node = parentOf(node), depth++) {
      const parts = [];
      const text = () => (isAfter ? parts : [...parts].reverse()).join(' ').replace(/[*✱∗]/g, mark).replace(/\s+/g, ' ').replace(/^[\s:.–-]+|[\s:–-]+$/g, '');
      let breaks = 0;
      for (let beside = next(node); beside; beside = next(beside)) {
        if (beside.nodeType === Node.TEXT_NODE) parts.push(beside.textContent);
        if (beside.nodeType !== Node.ELEMENT_NODE) continue;
        if (beside.tagName === 'BR') {
          if (says(text()) || isAfter || breaks++) break;
          continue;
        }
        if (NO_CELL.test(beside.tagName) || !Dom.isVisible(beside)) continue;
        if (boxesIn(beside).length) return says(text()) ? text() : '';
        const isBlock = BLOCK.test(beside.tagName);
        if (isBlock && OriginFillDetector.isExplanation(beside)) continue; // "This information is only used for statistics"
        if (!isBlock || (!isAfter && !says(text()))) parts.push(wordsIn(beside));
        if (isBlock) break;
      }
      if (says(text())) return text().slice(0, 200);
      const up = parentOf(node);
      if (!up || BLOCK.test(up.tagName) || boxesIn(up).length > 1) return '';
    }
    return '';
  }

  /** The name of a box that has none of its own and stands under no heading, or ''. */
  function besideOf(input) {
    if (!OriginFillDetector.wordsIn) return '';
    if (/^(?:checkbox|radio)$/.test(input.type)) return optionText(input);
    const line = inLine(input);
    if (line && line.length <= 100) return line;
    const place = placeOf(input);
    return place ? place.label : '';
  }

  /** The name of a box or the question of some options with its "*": in a list of jobs only what the first of them must have. */
  function asWritten([first]) {
    const place = placeOf(first);
    if (place && place.isHeaded && place.number > 0 && !place.whose) return '';
    if (place && place.isHeaded) return place.named.map(el => el.textContent.trim()).join(' ');
    return inLine(first, false, '*') || (place ? place.named[0].textContent.trim() : '');
  }

  /** Whether the words of some options follow them: "( ) Male ( ) Female", not "Male ( ) Female ( )". The last one tells. */
  function comeFirst(input) {
    let last = input;
    for (let beside = input.nextSibling; beside; beside = beside.nextSibling) {
      if (beside.nodeType !== Node.ELEMENT_NODE) continue;
      if (BLOCK.test(beside.tagName) || beside.tagName === 'BR') break;
      const [box] = boxesIn(beside);
      if (box && box.type === input.type) last = box;
      else if (box) break;
    }
    return !!inLine(last, true);
  }

  /**
   * What some radio buttons or tick boxes ask, when it stands before them in their line ("Gender:
   * ( ) Male ( ) Female") or in the table around them: at the start of their row, or over them.
   */
  function questionOf(options) {
    if (!OriginFillDetector.wordsIn || !options.every(option => /^(?:checkbox|radio)$/.test(option.type))) return '';
    const [first] = options;
    const place = placeOf(first);
    if (place && place.isHeaded) {
      const rowOf = (option) => option.closest('tr, [role="row"]') || parentOf((placeOf(option) || {}).cell || option);
      if (options.every(option => place.cell.contains(option))) return place.label;
      if (options.every(option => rowOf(option) === rowOf(first))) return place.lead;
      return isInEachRow(options) ? place.heading : '';
    }
    const line = options.length > 1 ? inLine(first) : '';
    if (!line || comeFirst(first) || first.closest('label')) return line;
    return (line.match(/^(.*[:?])\s*[^:?]+$/) || ['', ''])[1].replace(/[\s:]+$/, ''); // "Gender: Male ( ) Female ( )"
  }

  /** Whether some tick boxes stand under one heading, each in a row of its own: "Current job" beside each job. */
  function isInEachRow(options) {
    const places = options.map(placeOf);
    return places.length > 1 && places.every(place => place && place.isHeaded && place.source === (places[0] || {}).source && !place.source.contains(place.cell)) &&
      new Set(places.map(place => place.number)).size === places.length;
  }

  /** What a tick box or radio button without a label stands for: the words after it, before it, or over its column. */
  function optionText(input) {
    if (!OriginFillDetector.wordsIn) return '';
    const line = comeFirst(input) ? inLine(input, true) : inLine(input);
    if (line && line.length <= 200) return line.replace(/^.*[:?]\s+(?=\S)/, '');
    const place = placeOf(input);
    return place ? place.heading || place.label : '';
  }

  return Object.freeze({ placeOf, besideOf, questionOf, isInEachRow, optionText, asWritten, refresh });
})();
