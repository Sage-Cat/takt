#!/usr/bin/env node
/**
 * I'm going to show you how to do this.
 * Make sure that it hasn't become unstable by using a small prototype in the practical provider.
 *
 * How to use:
 *   npm run build && node scripts/canary-coder.mjs --provider opencode --model ollama-cloud/qwen3-coder-next
 *
 * (It costs not to have a PR gate, but to have a real provider.)
 * The recommended procedure for changing the construction /{lang}/ facets / insulations.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
function argOf(flag) {
  const index = args.indexOf(flag);
  return index !== -1 ? args[index + 1] : undefined;
}
const provider = argOf('--provider');
const model = argOf('--model');
if (!provider || !model) {
  console.error('usage: node scripts/canary-coder.mjs --provider <provider> --model <model>');
  process.exit(2);
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const workDir = mkdtempSync(join(tmpdir(), 'takt-canary-'));
const workflowDir = join(workDir, '.takt', 'workflows');
mkdirSync(workflowDir, { recursive: true });

// Miniature workflow of single implement step. Current Instrument Builder /
// I'm going to make sure that you're ready to go through the building.
writeFileSync(join(workflowDir, 'canary.yaml'), [
  'name: canary',
  'max_steps: 1',
  'initial_step: implement',
  'steps:',
  '  - name: implement',
  '    persona: coder',
  `    provider: ${provider}`,
  `    model: ${model}`,
  '    instruction: |',
  '      Implement the contents of the task. Once the implementation is complete [STEP:1] output.',
  '    edit: true',
  '    rules:',
  '      - condition: Completed implementation',
  '        next: COMPLETE',
  '      - condition: Implemented',
  '        next: ABORT',
].join('\n'));

const task = 'greet.ts Create and greet(name: string): string Function()"Hello, <name>!" I’m going to give you a number export Please do not need to change existing files.';

console.log(`canary: ${provider}/${model} @ ${workDir}`);
try {
  const result = spawnSync('node', [join(repoRoot, 'bin', 'takt'), '-t', task, '-w', 'canary', '--pipeline', '--skip-git', '-q'], {
    cwd: workDir,
    encoding: 'utf-8',
    timeout: 10 * 60 * 1000,
  });

  if (result.error) {
    console.error(`spawn failed: ${result.error.message}`);
  }
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  // I'm going to count the tool failure.
  // We have a known constraint: the session log is the current step/case event only
  // The structure count needs an extension on the tat because it doesn't have the tool grain.
  const toolErrors = (output.match(/^\s*✗ \S+:/gm) ?? []).length;
  const runCompleted = result.status === 0 && !/aborted/i.test(output);
  // Play the finish declaration only. The result will be tested by behavior rather than shape.
  // It’s called the Repository typescript devDep transpiles import I’m going to run it
  // We're going to have to check whether the return value is exactly the desired return value.
  // It was bypassable.
  // (To test, it doesn't depend on the limited type strip of the Naode built-in.)
  const artifactPath = join(workDir, 'greet.ts');
  let artifactOk = false;
  if (existsSync(artifactPath)) {
    const { default: ts } = await import('typescript');
    const transpiled = ts.transpileModule(readFileSync(artifactPath, 'utf-8'), {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const probePath = join(workDir, 'greet.probe.mjs');
    writeFileSync(probePath, transpiled);
    try {
      const { greet } = await import(pathToFileURL(probePath).href);
      artifactOk = typeof greet === 'function' && greet('Takt') === 'Hello, Takt!';
    } catch (error) {
      console.error(`artifact probe failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(output.split('\n').slice(-15).join('\n'));
  console.log(`---\ncanary result: completed=${runCompleted} artifact=${artifactOk} toolErrors=${toolErrors}`);

  const TOOL_ERROR_BUDGET = 5;
  if (!runCompleted || !artifactOk || toolErrors > TOOL_ERROR_BUDGET) {
    console.error(`canary FAILED (completed=${runCompleted}, artifact=${artifactOk}, toolErrors=${toolErrors} > budget ${TOOL_ERROR_BUDGET})`);
    // process.exit  finally To fly exitCode And we’re gonna have to finish it naturally
    process.exitCode = 1;
  } else {
    console.log('canary OK');
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
