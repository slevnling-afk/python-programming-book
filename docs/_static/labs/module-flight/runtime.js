/** One reusable Python worker per page. */
export const runtimeReady = typeof Worker !== 'undefined';
let worker = null, initialization = null, active = null, nextId = 0;
function discardWorker() { if (worker) worker.terminate(); worker = null; initialization = null; }
function initialize() {
  if (initialization) return initialization;
  const created = new Worker(new URL('./python-worker.js', import.meta.url));
  worker = created;
  initialization = new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => fail(new Error('Python 环境加载超过 90 秒，请检查网络后重试。')), 90000);
    function fail(error) {
      if (worker !== created) return;
      if (!settled) { settled = true; clearTimeout(timer); reject(error); }
      discardWorker();
      active?.finish({ok:false,errorType:'WorkerError',error:'Python 环境启动失败：'+error.message});
    }
    created.onmessage = ({data}) => {
      if (worker !== created) return;
      if (data.kind === 'ready') {
        if (!settled) { settled = true; clearTimeout(timer); resolve(created); }
      } else if (data.kind === 'initError') fail(new Error(data.error));
      else if (active && data.id === active.id) active.message(data);
    };
    created.onerror = event => { event.preventDefault(); fail(new Error(event.message)); };
    created.onmessageerror = () => fail(new Error('Python 环境通信失败，请重试。'));
    created.postMessage({kind:'init',id:0});
  }).catch(error => {
    if (worker === created) discardWorker();
    throw error;
  });
  // Prewarming may finish after the user leaves without making a run.
  initialization.catch(() => {});
  return initialization;
}
export function cancelPython() {
  if (!active) return;
  const job = active;
  if (job.started) discardWorker();
  job.finish({ok:false,cancelled:true,errorType:'CancelledError',error:'本次运行已被新的操作取消。'});
}
export function runPython(code, { files = {}, entry = 'main.py', installCommand = null, onEvent, onOutput, onStatus } = {}) {
  cancelPython();
  if (!runtimeReady) return Promise.resolve({ok:false,events:[],output:'',error:'当前浏览器不支持 Web Worker，请使用新版 Edge 或 Chrome。',errorType:'BrowserError',imports:[],modules:[]});
  return new Promise(resolve => {
    const id = ++nextId, events = [], imports = [];
    let output = '', timer, finished = false;
    const finish = result => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      if (active?.id === id) active = null;
      resolve({events, imports, output, modules:[], ...result});
    };
    const timeout = (ms, error) => {
      clearTimeout(timer);
      timer = setTimeout(() => { discardWorker(); finish({ok:false,errorType:'TimeLimitError',error}); }, ms);
    };
    const job = active = {id, finish, started:false};
    job.message = data => {
      if (finished) return;
      if (data.kind === 'output') {
        output += data.text; events.push({type:'output',text:data.text});
        try { onOutput?.(data.text); } catch {}
      } else if (data.kind === 'event') {
        events.push(data.event); if (data.event.type === 'import') imports.push(data.event);
        try { onEvent?.(data.event); } catch {}
      } else if (data.kind === 'status') {
        if (data.stage === 'running') timeout(7000,'代码运行超过时间限制，已停止。请检查循环或递归是否能够结束。');
        try { onStatus?.({stage:data.stage,message:data.message}); } catch {}
      } else if (data.kind === 'done') {
        if (data.resetWorker) discardWorker();
        finish(data.result);
      }
    };
    try {
      try { onStatus?.({stage:'loading',message:'正在准备本页 Python 环境。'}); } catch {}
      initialize().then(created => {
        if (finished || active !== job || worker !== created) return;
        job.started = true;
        timeout(90000,'Python 环境准备超过 90 秒，请重试。');
        created.postMessage({id,code:String(code),files,entry,installCommand});
      }).catch(error => finish({ok:false,errorType:'WorkerError',error:'Python 环境启动失败：'+error.message}));
    } catch (error) {
      discardWorker();
      finish({ok:false,errorType:'WorkerError',error:'无法启动 Python 环境，请通过网站地址打开实验室。\n'+error.message});
    }
  });
}
if (runtimeReady) { try { initialize(); } catch {} }
