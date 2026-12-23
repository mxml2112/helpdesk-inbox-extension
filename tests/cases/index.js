/**
 * The list of case files. A browser page cannot list a folder, so the list is
 * written down once and both runners read it. The Node runner fails if a
 * `*.cases.js` file on disk is missing from it.
 */
export const caseFiles = [
  'rules.cases.js',
  'thresholds.cases.js',
  'unreadable.cases.js',
  'summary.cases.js',
  'dom.cases.js',
  'extension.cases.js',
];
