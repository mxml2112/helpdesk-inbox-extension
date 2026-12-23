/**
 * Node runner, used in CI: node tests/run-node.mjs
 *
 * Runs the same case files as tests/browser.html. Cases that need a DOM are
 * skipped with a note. Exit code 1 on any failure. No dependencies.
 */

import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { caseFiles } from './cases/index.js';
import { runCases } from './harness.js';

const casesFolder = fileURLToPath(new URL('./cases/', import.meta.url));
const onDisk = readdirSync(casesFolder).filter((name) => name.endsWith('.cases.js')).sort();
const listed = [...caseFiles].sort();

if (JSON.stringify(onDisk) !== JSON.stringify(listed)) {
  console.error('tests/cases/index.js does not list the case files on disk.');
  console.error(`  on disk: ${onDisk.join(', ')}`);
  console.error(`  listed:  ${listed.join(', ')}`);
  process.exit(1);
}

const summary = await runCases({
  files: caseFiles,
  load: (file) => import(new URL(`./cases/${file}`, import.meta.url).href),
  environment: 'node',
  context: {},
  log: (line) => console.log(line),
});

console.log('');
console.log(
  `${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped (browser only)`,
);

if (summary.failed > 0 || summary.passed === 0) {
  process.exit(1);
}
