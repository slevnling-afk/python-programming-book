/* Run with Node >= 20: node tests/directory-flight-runtime.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const docs = path.resolve(__dirname, '../docs');
const labs = path.join(docs, '_static/labs');
const origin = 'https://directory-flight-test.invalid';

async function loadModule(file) {
  const source = await fs.readFile(path.join(labs, file));
  return import('data:text/javascript;base64,' + source.toString('base64'));
}

async function startWorker(temp) {
  const messages = [];
  const context = vm.createContext({ URL, Response, TextEncoder, AbortSignal, crypto: webcrypto, console });
  context.self = context;
  context.location = new URL('/_static/labs/file-read-flight/python-worker.js', origin);
  context.postMessage = message => messages.push(structuredClone(message));
  context.fetch = async (input, options) => {
    const url = new URL(input, context.location);
    assert.equal(url.origin, origin, 'Runtime resources must stay on the book site');
    assert.ok(options?.signal, 'Asset fetch must have a timeout');
    return new Response(await fs.readFile(path.join(docs, decodeURIComponent(url.pathname))));
  };
  context.importScripts = source => {
    assert.equal(new URL(source).origin, origin);
    context.loadPyodide = async ({ indexURL }) => {
      await fs.writeFile(path.join(temp, 'package.json'), '{"type":"commonjs"}');
      const assets = ['pyodide.js', 'pyodide-lock.json', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip'];
      for (const asset of assets) {
        const response = await context.fetch(new URL(asset, indexURL));
        await fs.writeFile(path.join(temp, asset), Buffer.from(await response.arrayBuffer()));
      }
      return require(path.join(temp, 'pyodide.js')).loadPyodide({ indexURL: temp });
    };
  };
  vm.runInContext(await fs.readFile(path.join(labs, 'file-read-flight/python-worker.js'), 'utf8'), context);
  await context.onmessage({ data: { kind: 'warm' } });
  const ready = messages.pop();
  assert.equal(ready?.kind, 'ready', ready?.message);

  let id = 0;
  return async (source, watch = [], options = {}) => {
    await context.onmessage({ data: { kind: 'run', id: ++id, source, watch, captureFiles: true, captureDirectories: true, ...options } });
    const message = messages.pop();
    assert.equal(message?.kind, 'result');
    assert.equal(message.id, id);
    return message.result;
  };
}

async function verifyWorkspace(run) {
  const result = await run([
    'import os',
    'import shutil',
    'assert os.getcwd() == "/flight-lab"',
    'assert os.path.isdir("signals/empty")',
    'assert os.path.isfile("signals/north.log")',
    'os.mkdir("output")',
    'os.makedirs(os.path.join("workspace", "day", "flight"), exist_ok=True)',
    'parents = sorted(os.listdir("."))',
    'tree = sorted(root for root, folders, files in os.walk("workspace"))',
    'os.rmdir("signals/empty")',
    'try:',
    '    os.rmdir("signals")',
    'except OSError:',
    '    nonempty_not_removed = True',
    'os.rename("signals/north.log", "output/flight.log")',
    'os.remove("signals/expired.log")',
    'shutil.rmtree("scratch")',
    'os.chdir("output")',
    'with open("flight.log", "a", encoding="utf-8") as log:',
    '    log.write("巡检")',
    'with open("empty.log", "w", encoding="utf-8"):',
    '    pass',
    'size = os.path.getsize("flight.log")',
    'os.symlink("../workspace", "alias")',
    'commands = [{"action": "altitude", "height": size}]',
  ].join('\n'), ['parents', 'tree', 'nonempty_not_removed', 'size'], {
    directories: ['signals/empty', 'scratch/branch'],
    files: { 'signals/north.log': 'A', 'signals/expired.log': 'old', 'scratch/branch/temp.log': 'disposable' },
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.cwd, 'output');
  assert.deepEqual(result.directorySnapshot, ['output', 'signals', 'workspace', 'workspace/day', 'workspace/day/flight']);
  assert.equal(result.values.parents.repr, "['output', 'scratch', 'signals', 'workspace']");
  assert.equal(result.values.tree.repr, "['workspace', 'workspace/day', 'workspace/day/flight']");
  assert.equal(result.values.nonempty_not_removed.repr, 'True');
  assert.equal(result.values.size.repr, '7', 'getsize counts UTF-8 bytes');
  assert.deepEqual(result.commands, [{ action: 'altitude', height: 7 }]);
  assert.deepEqual(Object.keys(result.fileSnapshots).sort(), ['output/empty.log', 'output/flight.log']);
  assert.equal(result.fileSnapshots['output/empty.log'].size, 0);
  assert.equal(Buffer.from(result.fileSnapshots['output/flight.log'].bytes).toString('utf8'), 'A巡检');
  assert.ok(result.fileEvents.some(event => event.operation === 'write' && event.path === 'output/flight.log'));

  const failed = await run([
    'import os',
    'os.chdir("empty")',
    'os.mkdir("made-before-error")',
    'with open("../../outside.txt", "w"):',
    '    pass',
  ].join('\n'), [], { directories: ['empty'] });
  assert.equal(failed.errorType, 'PermissionError');
  assert.equal(failed.line, 4);
  assert.equal(failed.cwd, 'empty');
  assert.deepEqual(failed.directorySnapshot, ['empty', 'empty/made-before-error']);

  const reset = await run('import os\nassert os.getcwd() == "/flight-lab"\nassert os.listdir(".") == []');
  assert.equal(reset.ok, true, reset.error);
  assert.equal(reset.cwd, '.');
  assert.deepEqual(reset.directorySnapshot, []);
  assert.deepEqual(reset.fileSnapshots, {});

  const directoriesOnly = await run('import os\nos.makedirs("root/nested")', [], { captureFiles: false });
  assert.deepEqual(directoriesOnly.directorySnapshot, ['root', 'root/nested']);
  assert.ok(!Object.hasOwn(directoriesOnly, 'fileSnapshots'));
  const filesOnly = await run('with open("open.txt", "w") as f: f.write("test")', [], { captureDirectories: false });
  assert.ok(!Object.hasOwn(filesOnly, 'directorySnapshot') && !Object.hasOwn(filesOnly, 'cwd'));
  assert.equal(filesOnly.fileSnapshots['open.txt'].size, 4);

  for (const invalid of ['bad', ['/'], ['/tmp'], ['.'], ['..'], ['ok/../bad'], ['x//y'], ['x\\y'], [9], Array(33).fill('folder')]) {
    const rejection = await run('pass', [], { directories: invalid });
    assert.equal(rejection.errorType, 'ValueError');
    assert.deepEqual(rejection.directorySnapshot, []);
    assert.equal(rejection.cwd, null);
  }
}

async function verifyLessons(run) {
  const { lessons } = await loadModule('directory-flight/lessons.js');
  const { buildFlightPlan } = await loadModule('parameter-flight/drone.js');
  const actions = new Set();
  const eights = new Set();
  let cases = 0;
  let previews = 0;
  for (const lesson of lessons) {
    const answers = Object.fromEntries(lesson.blanks.map(blank => [blank.id, blank.answer]));
    const stages = lesson.code.split(/^[ \t]*#[ \t]*@stage\b.*$/m).filter(stage => stage.trim());
    assert.equal(stages.length, lesson.stages.length, lesson.id);
    assert.ok(stages.every(stage => /\{\{\w+\}\}/.test(stage)), lesson.id + ': each stage has an exercise');
    const idsInSource = Array.from(lesson.code.matchAll(/\{\{(\w+)\}\}/g), match => match[1]);
    assert.deepEqual([...new Set(idsInSource)].sort(), Object.keys(answers).sort(), lesson.id);

    const variations = [{}, ...lesson.blanks.filter(blank => blank.numeric)
      .flatMap(blank => blank.numeric.map(value => ({ [blank.id]: String(value) })))];
    const scenarioPlans = new Set();
    for (const scenario of lesson.scenarios) {
      for (const variation of variations) {
        const supplied = { ...answers, ...variation };
        const label = [lesson.id, scenario.label, JSON.stringify(variation)].join(' / ');
        const firstStage = Object.keys(variation).length ? stages.length : 1;
        let previousCommands;
        for (let end = firstStage; end <= stages.length; end++) {
          const code = stages.slice(0, end).join('\n').replace(/\{\{(\w+)\}\}/g, (_, id) => supplied[id]);
          const result = await run(code, lesson.watch, { files: scenario.files, directories: scenario.directories });
          assert.equal(result.ok, true, label + ' stage ' + end + ': ' + result.error);
          assert.ok(result.commands.length > 0, label + ': each preview moves the aircraft');
          assert.notDeepEqual(result.commands, previousCommands, label + ': new fill must change the flight plan');
          assert.doesNotThrow(() => buildFlightPlan(result.commands), label);
          assert.ok(Array.isArray(result.directorySnapshot), label);
          assert.ok(result.cwd !== null, label + ': remain within the virtual workspace');
          previousCommands = result.commands;
          if (end < stages.length) {
            previews++;
            continue;
          }
          cases++;
          assert.ok(Object.keys(result.values).length > 0, label + ': show Python values');
          if (firstStage === 1) scenarioPlans.add(JSON.stringify(result.commands));
          for (const command of result.commands) {
            actions.add(command.action);
            if (command.action === 'figure8') eights.add(command.loops);
          }
        }
      }
    }
    assert.ok(scenarioPlans.size > 1, lesson.id + ': task situations change the flight plan');
  }
  for (const action of ['altitude', 'spin', 'figure8', 'move', 'return']) assert.ok(actions.has(action), action);
  for (const loops of [0.5, 1]) assert.ok(eights.has(loops), '8 字环数 ' + loops);
  console.log('Embedded CPython verified workspace operations, isolation and snapshots, ' +
    cases + ' complete scenarios and ' + previews + ' stage previews.');
}

(async () => {
  const parent = await fs.realpath(os.tmpdir());
  const prefix = 'directory-flight-';
  const temp = await fs.mkdtemp(path.join(parent, prefix));
  try {
    const run = await startWorker(temp);
    await verifyWorkspace(run);
    if (process.argv.includes('--workspace-only')) console.log('Embedded CPython passed virtual workspace operation, snapshot and isolation checks.');
    else await verifyLessons(run);
  } finally {
    const resolved = await fs.realpath(temp);
    if (path.dirname(resolved) === parent && path.basename(resolved).startsWith(prefix)) {
      await fs.rm(resolved, { recursive: true, force: true });
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
