/**
 * Runs the case files. Used by both runners (tests/run-node.mjs and
 * tests/run-browser.js), so the two can never drift apart.
 *
 * A case file exports test functions whose names start with "test". A file
 * that needs a DOM also exports `environment = 'browser'`; under Node its
 * tests are counted as skipped and a note is printed.
 */

export async function runCases({ files, load, environment, context, log }) {
  const summary = {
    environment,
    passed: 0,
    failed: 0,
    skipped: 0,
    skippedFiles: [],
    failures: [],
  };

  for (const file of files) {
    let module;
    try {
      module = await load(file);
    } catch (error) {
      summary.failed += 1;
      summary.failures.push({ test: file, message: `could not load: ${error && error.message}` });
      log(`FAIL ${file}: could not load: ${error && error.message}`);
      continue;
    }

    const tests = Object.entries(module).filter(
      ([name, value]) => name.startsWith('test') && typeof value === 'function',
    );
    if (tests.length === 0) {
      summary.failed += 1;
      summary.failures.push({ test: file, message: 'the file exports no tests' });
      log(`FAIL ${file}: the file exports no tests`);
      continue;
    }

    if (module.environment === 'browser' && environment !== 'browser') {
      summary.skipped += tests.length;
      summary.skippedFiles.push(file);
      log(`SKIP ${file}: ${tests.length} tests need a browser DOM. Run tests/browser.html for them.`);
      continue;
    }

    for (const [name, test] of tests) {
      try {
        await test(context);
        summary.passed += 1;
        log(`ok   ${file} > ${name}`);
      } catch (error) {
        const message = error && error.message ? error.message : String(error);
        summary.failed += 1;
        summary.failures.push({ test: `${file} > ${name}`, message });
        log(`FAIL ${file} > ${name}: ${message}`);
      }
    }
  }

  return summary;
}
