const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
class FakeWorker {
  static instances = [];
  constructor() { this.messages = []; this.terminated = false; FakeWorker.instances.push(this); }
  postMessage(message) { this.messages.push(message); }
  terminate() { this.terminated = true; }
  emit(id, kind, extra = {}) { this.onmessage({data:{id,kind,...extra}}); }
  crash() { this.onerror({message:'boom', preventDefault(){}}); }
}
global.Worker = FakeWorker;
(async () => {
  let source = fs.readFileSync(path.join(__dirname, '../docs/_static/labs/module-flight/runtime.js'), 'utf8');
  source = source.replaceAll('import.meta.url', "'https://example.test/runtime.js'");
  const api = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const done = (worker, id, result = {ok:true}) => worker.emit(id, 'done', {result});
  const w1 = FakeWorker.instances[0];
  assert.equal(w1.messages[0].kind,'init');
  const superseded = api.runPython('superseded while loading');
  const first = api.runPython('first');
  assert.equal((await superseded).cancelled,true);
  assert.equal(FakeWorker.instances.length,1, 'concurrent initialization is shared');
  assert.equal(w1.terminated,false);
  w1.emit(0,'ready'); await tick();
  const id1 = w1.messages.at(-1).id;
  w1.emit(id1, 'output', {text:'one'}); done(w1,id1);
  assert.equal((await first).output, 'one');
  const second = api.runPython('second'); await tick();
  assert.equal(FakeWorker.instances.length,1, 'successful runs reuse one worker');
  const id2 = w1.messages.at(-1).id;
  assert.notEqual(id1,id2);
  w1.emit(id1,'output',{text:'STALE'}); done(w1,id1,{ok:false});
  w1.emit(id2,'output',{text:'two'}); done(w1,id2);
  assert.equal((await second).output,'two', 'late responses cannot pollute a later request');

  const pending = api.runPython('cancel'); await tick(); api.cancelPython();
  assert.equal((await pending).cancelled,true); assert.equal(w1.terminated,true);
  const failing = api.runPython('initialization failure');
  const w2 = FakeWorker.instances.at(-1);
  w2.emit(0,'initError',{error:'unavailable'});
  assert.equal((await failing).ok,false); assert.equal(w2.terminated,true);
  const retry = api.runPython('retry');
  const w3 = FakeWorker.instances.at(-1);
  assert.notEqual(w2,w3); w3.emit(0,'ready'); await tick(); done(w3,w3.messages.at(-1).id);
  assert.equal((await retry).ok,true);
  const crashed = api.runPython('crash'); await tick(); w3.crash();
  assert.equal((await crashed).errorType,'WorkerError');
  const afterCrash = api.runPython('recover');
  const w4 = FakeWorker.instances.at(-1);
  assert.notEqual(w3,w4); w4.emit(0,'ready'); await tick(); done(w4,w4.messages.at(-1).id);
  assert.equal((await afterCrash).ok,true);
  const realSetTimeout = global.setTimeout, realClearTimeout = global.clearTimeout;
  let timer; global.setTimeout = (fn, ms) => (timer = {fn,ms}); global.clearTimeout = () => {};
  try {
    const hung = api.runPython('hang'); await tick();
    const id = w4.messages.at(-1).id;
    w4.emit(id,'status',{stage:'running'});
    assert.equal(timer.ms,7000); timer.fn();
    assert.equal((await hung).errorType,'TimeLimitError'); assert.equal(w4.terminated,true);
    const next = api.runPython('after timeout');
    const w5 = FakeWorker.instances.at(-1); w5.emit(0,'ready'); await tick();
    done(w5,w5.messages.at(-1).id); assert.equal((await next).ok,true);
  } finally { global.setTimeout=realSetTimeout; global.clearTimeout=realClearTimeout; }
  console.log('PASS initialization deduplication, worker reuse, stale messages, cancellation, failure, crash and timeout recovery');
})().catch(error => { console.error(error); process.exitCode = 1; });
