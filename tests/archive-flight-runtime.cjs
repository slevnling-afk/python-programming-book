/* Run with Node >= 20: node tests/archive-flight-runtime.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const docs = path.resolve(__dirname, '../docs');
const labs = path.join(docs, '_static/labs');
const origin = 'https://archive-flight-test.invalid';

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
  return async (source, watch = [], files = {}) => {
    await context.onmessage({ data: { kind: 'run', id: ++id, source, watch, files, captureFiles: true } });
    const message = messages.pop();
    assert.equal(message?.kind, 'result');
    assert.equal(message.id, id);
    return message.result;
  };
}

async function verifyFormats(run) {
  const result = await run(String.raw`
import json
import pickle
mission = {"area": "河湾", "point": (5, 7), "approved": True, "alarm": None}
with open("route.pkl", "wb") as file:
    pickle.dump(mission, file)
with open("route.pkl", "rb") as file:
    pickle_point = pickle.load(file)["point"]
with open("route.json", "w", encoding="utf-8") as file:
    json.dump(mission, file, ensure_ascii=False, indent=2)
with open("route.json", "r", encoding="utf-8") as file:
    json_point = json.load(file)["point"]
binary_message = pickle.dumps(mission)
text_message = json.dumps(mission, ensure_ascii=True)
assert pickle.loads(binary_message) == mission
assert json.loads(text_message)["point"] == json_point
commands = [{"action": "move", "x": pickle_point[0], "y": json_point[1]}]
`, ['pickle_point', 'json_point', 'binary_message', 'text_message']);
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(result.commands, [{ action: 'move', x: 5, y: 7 }]);
  assert.deepEqual(result.values.pickle_point, { type: 'tuple', repr: '(5, 7)' });
  assert.deepEqual(result.values.json_point, { type: 'list', repr: '[5, 7]' });
  assert.equal(result.values.binary_message.type, 'bytes');
  assert.equal(result.values.text_message.type, 'str');
  assert.match(result.values.text_message.repr, /\\u6cb3\\*u6e7e/);

  const binary = result.fileSnapshots['route.pkl'];
  const text = result.fileSnapshots['route.json'];
  assert.equal(binary.bytes[0], 0x80);
  assert.equal(binary.size, binary.bytes.length);
  assert.equal(text.size, text.bytes.length);
  const json = Buffer.from(text.bytes).toString('utf8');
  assert.match(json, /\n {2}"area": "河湾"/);
  assert.deepEqual(JSON.parse(json), { area: '河湾', point: [5, 7], approved: true, alarm: null });
  for (const [file, mode, operation, unit, snapshot] of [
    ['route.pkl', 'wb', 'write', 'bytes', binary],
    ['route.pkl', 'rb', 'read', 'bytes', binary],
    ['route.json', 'w', 'write', 'chars', text],
    ['route.json', 'r', 'read', 'chars', text],
  ]) {
    const events = result.fileEvents
      .filter(event => event.path === file && event.mode === mode && event.operation === operation);
    assert.ok(events.length > 0, file + ' ' + operation);
    assert.ok(events.every(event => event.unit === unit && event.line >= 1));
    assert.equal(events.at(-1).after, snapshot.size);
  }

  const missing = await run('with open("route.pkl", "rb") as file:\n    print(file)');
  assert.equal(missing.errorType, 'FileNotFoundError', 'Each preview uses a fresh workspace');
  const wrongMode = await run('import pickle\nwith open("route.pkl", "w") as file:\n    pickle.dump({}, file)');
  assert.equal(wrongMode.errorType, 'TypeError');
  assert.equal(wrongMode.line, 3);
  const mismatched = await run('import json\nwith open("route.json", "wb") as file:\n    json.dump({}, file)');
  assert.equal(mismatched.errorType, 'TypeError');
  assert.equal(mismatched.line, 3);
  const malformed = await run('import json\njson.loads("{missing quotation marks: 1}")');
  assert.equal(malformed.errorType, 'JSONDecodeError');
  assert.equal(malformed.line, 2);
}

async function verifyLessons(run) {
  const { lessons } = await loadModule('archive-flight/lessons.js');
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
          const result = await run(code, lesson.watch, scenario.files);
          assert.equal(result.ok, true, label + ' stage ' + end + ': ' + result.error);
          assert.ok(result.commands.length > 0, label + ': each preview moves the aircraft');
          assert.notDeepEqual(result.commands, previousCommands, label + ': new fill must change the flight plan');
          assert.doesNotThrow(() => buildFlightPlan(result.commands), label);
          previousCommands = result.commands;
          if (end < stages.length) {
            previews++;
            continue;
          }
          cases++;
          assert.deepEqual(Object.keys(result.values), lesson.watch, label);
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
  console.log('Embedded CPython verified Pickle and JSON file/memory formats, type and encoding differences, ' +
    cases + ' complete scenarios and ' + previews + ' stage previews.');
}

(async () => {
  const parent = await fs.realpath(os.tmpdir());
  const prefix = 'archive-flight-';
  const temp = await fs.mkdtemp(path.join(parent, prefix));
  try {
    const run = await startWorker(temp);
    await verifyFormats(run);
    if (process.argv.includes('--formats-only')) console.log('Embedded CPython passed all Pickle and JSON format checks.');
    else await verifyLessons(run);
  } finally {
    const resolved = await fs.realpath(temp);
    if (path.dirname(resolved) === parent && path.basename(resolved).startsWith(prefix)) {
      await fs.rm(resolved, { recursive: true, force: true });
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
