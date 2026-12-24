/**
 * End-to-end tests: load the extension into a real browser and fill mock applications.
 *
 *   npm run test:e2e                      every part, several at a time
 *   npm run test:e2e -- workday forms     only these parts (files in tests/e2e/parts)
 *   HEADED=1 npm run test:e2e -- forms    watch it
 *   DEBUG=1 …                             also print the extension's own log
 *   CHROME_PATH=/path/to/chrome …         pick the browser (branded Google Chrome ignores --load-extension)
 *
 * Needs playwright-core (devDependency) and a Chromium build: `npx playwright install chromium`.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./harness');

const PARTS_DIR = path.join(__dirname, 'parts');
const all = fs.readdirSync(PARTS_DIR).filter(f => f.endsWith('.js')).map(f => f.replace(/\.js$/, ''));

/** Run one part in its own browser; its output is printed in one piece when it's done. */
async function runPart(name) {
  const lines = [];
  let t = null;
  const outcome = { name, passed: 0, failed: [] };
  const began = Date.now();
  try {
    const part = require(path.join(PARTS_DIR, name));
    t = await start(line => lines.push(line), part.options);
    await part(t);
  } catch (error) {
    lines.push(`  ✗ stopped: ${error.stack || error}`);
    outcome.failed.push('stopped early');
  }
  if (t) {
    const results = await t.finish().catch(error => ({ passed: 0, failed: [String(error)] }));
    outcome.passed += results.passed;
    outcome.failed.push(...results.failed);
  }
  console.log(`\n━━━ ${name} (${Math.round((Date.now() - began) / 1000)} s)${lines.join('\n')}`);
  return outcome;
}

async function main() {
  const asked = process.argv.slice(2);
  const unknown = asked.filter(name => !all.includes(name));
  if (unknown.length) throw new Error(`No such part: ${unknown.join(', ')}. Parts: ${all.join(', ')}`);

  const queue = asked.length ? asked : [...all];
  const lanes = process.env.HEADED ? 1 : Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2)));
  const outcomes = [];
  await Promise.all(Array.from({ length: Math.min(lanes, queue.length) }, async () => {
    while (queue.length) outcomes.push(await runPart(queue.shift()));
  }));

  const passed = outcomes.reduce((n, o) => n + o.passed, 0);
  const failed = outcomes.flatMap(o => o.failed.map(f => `${o.name}: ${f}`));
  console.log(`\n${passed} passed, ${failed.length} failed`);
  failed.forEach(f => console.log(`  ✗ ${f}`));
  if (failed.length) process.exit(1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
