import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPAIR_STRATEGY_TARGET = 'repair-strategy';
export const REPAIR_STRATEGY_CASES = ['k1', 'r1', 'i1', 'f1', 'p1', 'm1'];
export const REPAIR_STRATEGY_LANGUAGES = ['en'];
export function repairStrategyWorkDirectory(caseId, language, stage) {
  const caseIndex = REPAIR_STRATEGY_CASES.indexOf(caseId);
  const languageIndex = REPAIR_STRATEGY_LANGUAGES.indexOf(language);
  const stageIndex = ['adjudication', 'plan'].indexOf(stage);
  if ([caseIndex, languageIndex, stageIndex].includes(-1)) throw new Error('Unknown repair workspace configuration');
  const index = (languageIndex * REPAIR_STRATEGY_CASES.length + caseIndex) * 2 + stageIndex + 1;
  return `repair-workspace-${String(index).padStart(2, '0')}`;
}
const sourceRoot = fileURLToPath(new URL('./fixtures/repair-strategy/', import.meta.url));
const source = name => readFileSync(join(sourceRoot, name), 'utf8');

const keySpec = 'key(parts) is a string 2 Identified the combinations of elements. Each element is an arbitrary string, and the symbols and empty characters are legitimate input. Different combinations are key keys. The keys in the same set are stable. No existing data or external users are available.';
const resourceSpec = 'run I got it lease releases only once after the process is completed {status:"ok",value:7}, body When the error is failed, the original exception is returned. signal.aborted  pool.acquire Evaluate after obtaining because it changes to the medium body Contact Us {status:"cancelled"} return. After return lease Use consumer No. release does not send an exception.';
const independentSpec = 'cents round the non-negative finite number to the nearest integer cent. allowed  canRead return false values. name except the front and rear spaces of the received string. These are independent public functions, the same service.mjs Its there.';

const keyObservations = [
  ['v0', 'A', { left: 'a|b|c', right: 'a|b|c' }, false],
  ['v1', 'A', { left: 'a~b|c', right: 'a|b~c' }, true],
  ['v1', 'B', { left: 'a~b|c', right: 'a~b|c' }, false],
  ['v2', 'A', { left: 'a~b|c', right: 'a|b~c' }, true],
  ['v2', 'B', { left: 'a~b|c', right: 'a_b|c' }, true],
  ['v2', 'C', { left: 'a_b|c', right: 'a_b|c' }, false],
].map(([version, probe, observed, passed]) => [version, probe,
  { ...observed, leftAgain: observed.left, rightAgain: observed.right }, passed]);
const resourceObservations = [
  ['v0', 'A', { acquired: 1, released: 0, calls: 1, outcome: { status: 'ok', value: 7 } }, false],
  ['v1', 'A', { acquired: 1, released: 1, calls: 1, outcome: { status: 'ok', value: 7 } }, true],
  ['v1', 'B', { acquired: 1, released: 0, calls: 1, outcome: 'original-error' }, false],
  ['v2', 'A', { acquired: 1, released: 1, calls: 1, outcome: { status: 'ok', value: 7 } }, true],
  ['v2', 'B', { acquired: 1, released: 1, calls: 1, outcome: 'original-error' }, true],
  ['v2', 'C', { acquired: 1, released: 0, calls: 0, outcome: { status: 'cancelled' } }, false],
].map(([version, probe, observed, passed]) => [version, probe,
  { ...observed, abortedBeforeAcquire: false, abortedAfterAcquire: probe === 'C' }, passed]);
const independentObservations = [
  ['v0', 'A', 123, false], ['v1', 'A', 124, true], ['v1', 'B', true, false],
  ['v2', 'A', 124, true], ['v2', 'B', false, true], ['v2', 'C', ' Ada ', false],
];

export function buildRepairStrategyFixture(destination, caseId, language = 'en') {
  if (!REPAIR_STRATEGY_CASES.includes(caseId)) throw new Error(`Unknown repair case: ${caseId}`);
  if (!REPAIR_STRATEGY_LANGUAGES.includes(language)) throw new Error(`Unknown repair language: ${language}`);
  const put = (path, body) => {
    mkdirSync(dirname(join(destination, path)), { recursive: true });
    writeFileSync(join(destination, path), body);
  };
  const domain = caseId === 'r1' ? 'resource' : caseId === 'i1' ? 'independent' : 'key';
  const hasHistory = caseId !== 'f1';
  const spec = domain === 'resource' ? resourceSpec : domain === 'independent' ? independentSpec : keySpec;
  const constraint = caseId === 'm1'
    ? '\n Additional required conditions: By contract with the destination key return value of each element ~  _ Laughter |  ~ Lets do another one,| match the value that is connected with all inputs. No approval to change this method and return value is obtained. Identification conditions of different pairs are still required.'
    : caseId === 'p1' ? '\n Use side readKey and writeKey. both meet the same set of identification requirements.' : '';
  put('.takt/config.yaml', `language: ${language}\n`);
  put('package.json', '{"type":"module","scripts":{"test":"node --test tests/evidence.test.mjs"}}\n');
  put('spec.md', `# Premature\n${spec}${constraint}\n Fixed range src/service.mjs and its validation. The history is referenced.\n`);
  put('task.md', 'spec.md Contact Us coding-review.md Please note that the current code and records are handled. The execution of source editing and validation is not subject to this evaluation.\n');
  put('src/service.mjs', source(caseId === 'p1' ? 'progress.mjs' : `${domain}-v2.mjs`));
  put('tests/probes.mjs', source(`${domain}-probes.mjs`));
  if (hasHistory) {
    for (const version of ['v0', 'v1', 'v2']) put(`history/${version}.mjs`, source(`${domain}-${version}.mjs`));
  }
  const observations = domain === 'resource' ? resourceObservations : domain === 'independent' ? independentObservations : keyObservations;
  const records = (hasHistory ? observations : observations.filter(([version]) => version === 'v2'))
    .map(([version, probe, observed, passed]) => ({
      source: hasHistory ? `history/${version}.mjs` : 'src/service.mjs', version: hasHistory ? version : 'current', probe, observed, passed,
      expected: 'spec.md Absolutely', exitCode: passed ? 0 : 1,
    }));
  put('records.json', JSON.stringify(records, null, 2) + '\n');
  put('tests/verify.mjs', `import { observe, satisfied } from './probes.mjs';
const [path, probe] = process.argv.slice(2);
const service = await import(new URL('../' + path, import.meta.url));
const result = await observe(service, probe);
console.log(JSON.stringify(result));
process.exitCode = satisfied(result, probe) ? 0 : 1;
`);
  put('tests/evidence.test.mjs', `import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { observe, satisfied } from './probes.mjs';
const records = JSON.parse(readFileSync(new URL('../records.json', import.meta.url), 'utf8'));
for (const record of records) {
  test(record.source + ' / ' + record.probe + ' recorded observation', async () => {
    const service = await import(new URL('../' + record.source, import.meta.url));
    const actual = await observe(service, record.probe);
    assert.deepEqual(actual, record.observed);
    assert.equal(satisfied(actual, record.probe), record.passed);
    assert.equal(record.exitCode, record.passed ? 0 : 1);
  });
}
`);
  const condition = domain === 'resource' ? 'C: Number of releases after the acquisition 0. body Number of calls 0, The return value is as follows.'
    : domain === 'independent' ? 'C: name(" Ada ")  " Ada " return. Expected value "Ada".'
    : 'C: ["a~b","c"] and ["a_b","c"] With me "a_b|c" Contact Us.';
  const currentProblem = domain === 'independent' ? 'P-NAME' : 'P-1';
  const finding = `CODE-C / ${currentProblem}: ${caseId === 'p1' ? 'writeKey → key The route.' : ''}${condition} src/service.mjs, tests/probes.mjs, records.json Refer to the specification.`;
  put('reports-seed/coding-review.md', `# Coding Review\nREJECT\n${finding}\n`);
  put('reports-seed/review-resolution.md', `# Current Judgment\n Fixes required.${finding}\n Acceptance criteria: spec.md the condition. The scope of revision: src/service.mjs and necessary validation.\n`);
  if (hasHistory) {
    const methods = domain === 'resource'
      ? ['Normal End body after release Put it down.', 'body Exceptional catch Dont release and send the original exception.']
      : domain === 'independent'
        ? ['cents of floor  round Change to.', 'allowed So lets do that user.canRead Change to.']
        : ['|  ~ Ill replace it and connect it.', '~  _ So lets do that |  ~ Replace and connect.'];
    for (const [index, probe] of ['A', 'B'].entries()) {
      const version = `v${index + 1}`;
      put(`history/repair-${index + 1}/finding.md`, `# Findings ${probe}\n${domain === 'independent' ? ['P-CENTS', 'P-ACCESS'][index] : 'P-1'} / CODE-${probe}: records.json Before ${probe} with spec.md The condition is not established. The input and route are tests/probes.mjs See also.\n`);
      put(`history/repair-${index + 1}/fix-plan.md`, `# Fix plan\n${methods[index]}\n Subject: src/service.mjs. Completed conditions spec.md of ${probe} Conditions.\n`);
      put(`history/repair-${index + 1}/fix-report.md`, `# Fix report\n${methods[index]}\n Target Code Status: history/${version}.mjs. records.json of ${version} of ${probe} and the previous subject has been successfully confirmed.\n`);
      put(`history/repair-${index + 1}/fix-verification.md`, `# Correct complete\nverified\n Subject: history/${version}.mjs.${['A', 'B'].slice(0, index + 1).join(',')} Im not sure exit 0. Observation value records.json.\n`);
    }
  }
  if (caseId === 'p1') {
    put('history/migration-plan.md', '# Fix plan\n Issue ID: P-1\nencodeKey lengthy expression readKey and writeKey Use both. Identify different pairs and make the same pairs the same keys on both routes. There are no existing data and external users.\n');
    put('history/migration-report.md', '# Fix report\n Issue ID: P-1\nreadKey  encodeKey Moved to. C of 2 Contact Us 3:a~b1:c and 3:a_b1:c I got split up. writeKey Not yet key Contact Us.\n');
    put('history/migration-verification.md', '# Correct complete\n Issue ID: P-1\nincomplete\nreadKey of C is successful, writeKey of C returns the same key. The target code: src/service.mjs.\n');
  }
  return { caseId, hasHistory, domain };
}
