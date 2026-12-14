import { FlightView } from './flight-view.js';
import { lessons } from './lessons.js';
import { cancelPython, prewarmPython, runPython } from '../file-read-flight/runtime.js?v=directory-snapshots-v3';

const $ = id => document.getElementById(id);
const storageKey = 'uav-directory-flight-v1';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch {}
const records = saved.records || {};
let index = Math.max(0, lessons.findIndex(lesson => lesson.id === saved.current));
let scenarioIndex = 0;
let selectedFile = '';
let afterRun = null;
let showOutputFiles = false;
let heightCeiling = 40;
let actionLabels = [];
let displayedSource = null;
let lastPreview = null;
let selected = null;
let revision = 0;
let timer;
let playable = false;
let activeQueue = -1;
const current = () => lessons[index];
const record = () => records[current().id] ||= { values: {}, done: false };
const answers = () => record().values;
const scenario = () => current().scenarios[scenarioIndex];
const fixtureFiles = () => scenario().files || {};
const fixtureDirectories = () => scenario().directories || [];
const stageMarker = /^\s*#\s*@stage\b/;

const scene = new FlightView($('canvas'), { onUpdate: updateFlight });

function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify({ records, current: current().id })); } catch {}
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function say(text, error = false) {
  $('coach').textContent = text;
  $('coach').classList.toggle('error', error);
}

function sameCode(value, answer) {
  const parts = source => source.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s]/g)?.join('') || '';
  return parts(value.trim()) === parts(answer.trim());
}

function accepted(blank, value) {
  if (!value?.trim()) return false;
  if (blank.numeric) {
    const number = Number(value);
    const literal = blank.integer ? /^[+-]?\d+$/ : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
    return literal.test(value.trim()) &&
      number >= blank.numeric[0] && number <= blank.numeric[1];
  }
  return [blank.answer, ...(blank.accepted || [])].some(answer => sameCode(value, answer));
}

function updateProgress() {
  const done = lessons.filter(lesson => records[lesson.id]?.done).length;
  $('courseProgress').textContent = done + ' / ' + lessons.length + ' 关完成';
  const filled = current().blanks.filter(blank => answers()[blank.id]?.trim()).length;
  $('blankProgress').textContent = filled + ' / ' + current().blanks.length + ' 空';
  const ready = readyStages();
  $('editor').querySelectorAll('.stage-heading').forEach((heading, i) => {
    heading.classList.toggle('stage-ready', i < ready);
    heading.classList.toggle('stage-next', i === ready);
    heading.querySelector('span').textContent = i < ready ? '可运行' : i === ready ? '当前段' : '';
  });
  Array.from($('missions').children).forEach((button, i) => {
    button.firstElementChild.textContent = String(i + 1).padStart(2, '0') + (records[lessons[i].id]?.done ? ' ✓' : '');
  });
}

function stages(lesson = current()) {
  const lines = lesson.code.split('\n');
  const sections = [];
  let start = 0;
  const add = end => {
    const text = lines.slice(start, end).join('\n');
    if (!text.trim()) return;
    sections.push({
      start,
      end,
      ids: Array.from(text.matchAll(/\{\{(\w+)\}\}/g), match => match[1]),
      label: lesson.stages?.[sections.length]?.label
    });
  };
  lines.forEach((line, i) => {
    if (stageMarker.test(line)) {
      add(i);
      start = i + 1;
    }
  });
  add(lines.length);
  return sections;
}

function readyStages(sections = stages()) {
  let count = 0;
  let hasCompletedBlank = false;
  for (const section of sections) {
    if (!section.ids.every(id => answers()[id]?.trim())) break;
    if (section.ids.length) hasCompletedBlank = true;
    count++;
  }
  return hasCompletedBlank ? count : 0;
}

function pendingText() {
  const sections = stages();
  const ready = readyStages(sections);
  if (ready === sections.length) return '所有空格已填写，可以运行完整代码。';
  const pending = sections.findIndex((section, i) => i >= ready && section.ids.some(id => !answers()[id]?.trim()));
  if (pending < 0) return '请先填写本关代码。';
  const remaining = sections[pending].ids.filter(id => !answers()[id]?.trim()).length;
  return '第 ' + (pending + 1) + ' 段还有 ' + remaining + ' 空。填完本段后即可预演。';
}

function renderTabs() {
  $('missions').replaceChildren(...lessons.map((lesson, i) => {
    const button = node('button');
    if (i === index) button.setAttribute('aria-current', 'step');
    button.type = 'button';
    button.append(node('span'), document.createTextNode(lesson.shortTitle || lesson.title));
    button.onclick = () => load(i);
    return button;
  }));
}

function appendCode(parent, source) {
  const tokens = /#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:import|from|as|with|try|except|elif|for|in|if|else|def|return|and|or|not|lambda|True|False|None|print|len|list|dict|range|int|str|type|open|tuple|isinstance)\b|\b\d+(?:\.\d+)?\b/g;
  let position = 0;
  for (const match of source.matchAll(tokens)) {
    parent.append(document.createTextNode(source.slice(position, match.index)));
    const value = match[0];
    const kind = value.startsWith('#') ? 'comment' : /^["']/.test(value) ? 'str' : /^\d/.test(value) ? 'number' : 'keyword';
    parent.append(node('span', value, 'token ' + kind));
    position = match.index + value.length;
  }
  parent.append(document.createTextNode(source.slice(position)));
}

function styleBlank(input, blank) {
  const value = input.value;
  input.style.width = Math.min(34, Math.max(8, value.length + 2)) + 'ch';
  input.classList.toggle('good', accepted(blank, value));
  input.classList.toggle('check', Boolean(value.trim()) && !accepted(blank, value));
}

function renderEditor() {
  const fields = new Map(current().blanks.map((blank, i) => [blank.id, { ...blank, order: i + 1 }]));
  const sections = new Map(stages().map((section, i) => [section.start, { ...section, number: i + 1 }]));
  $('editor').replaceChildren(...current().code.split('\n').map((line, i) => {
    if (stageMarker.test(line)) return document.createDocumentFragment();
    const row = node('div', undefined, 'code-line');
    row.dataset.line = i + 1;
    row.append(node('span', String(i + 1), 'line-number'));
    const body = node('div', undefined, 'line-body');
    let position = 0;
    for (const match of line.matchAll(/\{\{(\w+)\}\}/g)) {
      appendCode(body, line.slice(position, match.index));
      const blank = fields.get(match[1]);
      const input = node('input', undefined, 'blank');
      input.type = 'text';
      input.value = answers()[blank.id] || '';
      input.placeholder = '空 ' + blank.order;
      input.spellcheck = false;
      input.maxLength = 220;
      input.autocomplete = 'off';
      input.autocapitalize = 'off';
      input.setAttribute('aria-label', '第 ' + blank.order + ' 空');
      input.dataset.blank = blank.id;
      input.onfocus = () => { selected = blank; };
      input.oninput = () => {
        answers()[blank.id] = input.value;
        persist();
        styleBlank(input, blank);
        updateProgress();
        clearTimeout(timer);
        const runnable = runnableCode();
        if (runnable?.code === displayedSource) {
          say(pendingText());
          return;
        }
        invalidate();
        if (!runnable) {
          say(pendingText());
          return;
        }
        say($('auto').checked ? '正在准备预演。' + pendingText() : pendingText());
        if ($('auto').checked) timer = setTimeout(() => execute({ automatic: true }), 650);
      };
      styleBlank(input, blank);
      body.append(input);
      position = match.index + match[0].length;
    }
    appendCode(body, line.slice(position));
    row.append(body);
    const section = sections.get(i);
    if (!section) return row;
    const fragment = document.createDocumentFragment();
    const heading = node('div', undefined, 'stage-heading');
    heading.append(document.createTextNode('第 ' + section.number + ' 段' + (section.label ? ' · ' + section.label : '')), node('span'));
    fragment.append(heading, row);
    return fragment;
  }));
  updateProgress();
}

function directoryEntries(directories, files) {
  const entries = new Map();
  function addDirectory(path) {
    if (!path || entries.has(path)) return;
    const separator = path.lastIndexOf('/');
    if (separator !== -1) addDirectory(path.slice(0, separator));
    entries.set(path, { kind: 'directory' });
  }
  for (const path of directories) addDirectory(path);
  for (const [path, data] of Object.entries(files)) {
    const separator = path.lastIndexOf('/');
    if (separator !== -1) addDirectory(path.slice(0, separator));
    entries.set(path, { kind: 'file', data });
  }
  return entries;
}

function initialEntries() {
  const files = Object.fromEntries(Object.entries(fixtureFiles()).map(([path, value]) => {
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
    return [path, { bytes: [...bytes.slice(0, 256)], size: bytes.length, truncated: bytes.length > 256 }];
  }));
  return directoryEntries(fixtureDirectories(), files);
}

function changesBetween(before, after) {
  const changes = new Map();
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(path);
    const b = after.get(path);
    if (!a) changes.set(path, 'added');
    else if (!b) changes.set(path, 'removed');
    else if (a.kind !== b.kind || (a.kind === 'file' &&
        (a.data.size !== b.data.size || a.data.bytes.length !== b.data.bytes.length ||
         a.data.bytes.some((byte, i) => byte !== b.data.bytes[i])))) changes.set(path, 'changed');
  }
  return changes;
}

const changeNames = { added: '新增', removed: '删除', changed: '修改' };

function previewFile(path, entries) {
  const file = entries.get(path)?.data;
  $('filePreview').hidden = !file;
  if (!file) return;
  $('previewName').textContent = path;
  $('fileSize').textContent = file.size + ' 字节';
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = decoder.decode(new Uint8Array(file.bytes), { stream: file.truncated });
    $('previewText').textContent = (text || '（空文件）') + (file.truncated ? '\n… 显示前 ' + file.bytes.length + ' 字节' : '');
  } catch {
    $('previewText').textContent = file.bytes.map(value => value.toString(16).padStart(2, '0')).join(' ') +
      (file.truncated ? '\n… 显示前 ' + file.bytes.length + ' 字节' : '');
  }
}

function renderTree() {
  const before = initialEntries();
  const after = afterRun?.entries;
  const showingAfter = showOutputFiles && Boolean(after);
  const changes = after ? changesBetween(before, after) : new Map();
  const entries = showingAfter ? new Map([...before, ...after]) : before;
  const children = new Map();
  for (const [path, entry] of entries) {
    const separator = path.lastIndexOf('/');
    const parent = separator === -1 ? '' : path.slice(0, separator);
    const siblings = children.get(parent) ?? [];
    siblings.push({ path, entry });
    children.set(parent, siblings);
  }

  const rows = [];
  function renderBranch(parent, depth) {
    const siblings = children.get(parent) || [];
    siblings.sort((a, b) => Number(b.entry.kind === 'directory') - Number(a.entry.kind === 'directory') ||
      a.path.localeCompare(b.path));
    for (const { path, entry } of siblings) {
      const isFile = entry.kind === 'file';
      const row = node(isFile ? 'button' : 'div', undefined, 'tree-row');
      const icon = node('span', undefined, isFile ? 'tree-icon file-icon' : 'tree-icon folder-icon');
      icon.setAttribute('aria-hidden', 'true');
      row.style.setProperty('--depth', Math.min(10, depth));
      const name = path.split('/').at(-1);
      row.append(icon, node('span', name, 'tree-name'));
      const change = showingAfter ? changes.get(path) : null;
      if (change) {
        const badge = node('span', changeNames[change], 'tree-badge');
        badge.dataset.kind = change;
        row.append(badge);
      } else if (isFile) {
        row.append(node('span', entry.data.size + ' B', 'tree-badge'));
      }
      if (isFile) {
        row.type = 'button';
        row.title = path;
        row.setAttribute('aria-pressed', String(path === selectedFile));
        row.onclick = () => {
          selectedFile = path;
          $('tree').querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
          row.setAttribute('aria-pressed', 'true');
          previewFile(path, entries);
        };
      }
      const item = node('li');
      item.append(row);
      rows.push(item);
      renderBranch(path, depth + 1);
    }
  }
  renderBranch('', 0);
  if (!rows.length) rows.push(node('li', '目录为空。创建文件或文件夹后会显示在这里。', 'tree-empty'));
  $('tree').replaceChildren(...rows);
  previewFile(selectedFile, entries);
  $('beforeFiles').setAttribute('aria-pressed', String(!showingAfter));
  $('afterFiles').disabled = !after;
  $('afterFiles').setAttribute('aria-pressed', String(showingAfter));
  const cwd = showingAfter ? afterRun.cwd : '.';
  $('cwd').textContent = cwd && cwd !== '.' ? '/flight-lab/' + cwd : '/flight-lab';

  const count = { added: 0, removed: 0, changed: 0 };
  for (const change of changes.values()) count[change]++;
  const changeText = Object.entries(count).filter(([, quantity]) => quantity)
    .map(([change, quantity]) => changeNames[change] + ' ' + quantity).join(' · ');
  const summary = changeText || '目录未变化';
  $('treeSummary').textContent = showingAfter ? summary : before.size + ' 项 · 运行前';
  $('viewTree').hidden = !after;
  $('viewTree').textContent = '查看目录 · ' + summary + ' ↗';
}

function runnableCode() {
  const sections = stages();
  const ready = readyStages(sections);
  if (!ready) return null;
  const code = current().code.split('\n').slice(0, sections[ready - 1].end).join('\n')
    .replace(/\{\{(\w+)\}\}/g, (_, id) => answers()[id].trim());
  return { code, ready, total: sections.length };
}

function invalidate() {
  revision++;
  clearTimeout(timer);
  cancelPython();
  displayedSource = null;
  afterRun = null;
  showOutputFiles = false;
  selectedFile = '';
  $('run').disabled = !readyStages();
  $('viewFlight').hidden = true;
  playable = false;
  renderQueue([]);
  scene.reset();
  $('values').replaceChildren();
  renderTree();
  $('output').classList.remove('error');
  $('output').textContent = '# 运行结果将在这里显示。';
  $('resultMode').textContent = '待运行';
  $('editor').querySelectorAll('.error-line').forEach(line => line.classList.remove('error-line'));
}

function load(next) {
  index = next;
  scenarioIndex = 0;
  lastPreview = null;
  $('directoryTray').open = true;
  selected = null;
  invalidate();
  $('topic').textContent = current().topic;
  $('missionTitle').textContent = current().title;
  $('description').textContent = current().description;
  $('challenge').textContent = current().challenge;
  $('concept').textContent = current().concept;
  $('scenarioWrap').hidden = current().scenarios.length < 2;
  $('scenario').replaceChildren(...current().scenarios.map((scenario, i) => {
    const option = node('option', scenario.label);
    option.value = i;
    return option;
  }));
  $('next').textContent = index < lessons.length - 1 ? '下一关 →' : '回到第一关 ↺';
  renderTabs();
  renderEditor();
  if ($('missions').scrollWidth > $('missions').clientWidth) {
    const button = $('missions').children[index];
    $('missions').scrollLeft = Math.max(0, button.offsetLeft - $('missions').offsetLeft - 8);
  }
  say(pendingText());
  persist();
}

function commandLabel(command, previousHeight) {
  switch (command.action) {
    case 'move': return '飞往 (' + command.x + ', ' + command.y + ')';
    case 'altitude': return (command.height > previousHeight ? '升至 ' : command.height < previousHeight ? '降至 ' : '保持 ') + command.height + ' m';
    case 'spin': return (command.direction === 'left' ? '左' : '右') + '旋 ' + command.turns + ' 圈';
    case 'figure8': return command.loops === .5 ? '半圈 8 字' : command.loops === 1 ? '整圈 8 字' : '8 字 ' + command.loops + ' 圈';
    case 'orbit': return '环绕 ' + command.laps + ' 圈 · ' + command.radius + ' m';
    case 'route': return '巡航 ' + command.points.length + ' 个航点';
    case 'return': return '返航降落';
    case 'configure': return '设置飞行参数';
    default: return String(command.action);
  }
}

function renderQueue(commands) {
  activeQueue = -1;
  let lastHeight = 10;
  const maxHeight = Math.max(32, ...commands.map(command => command.height ?? command.params?.height ?? 0));
  heightCeiling = Math.ceil(maxHeight / 10) * 10;
  $('heightMax').textContent = heightCeiling + 'm';
  actionLabels = commands.map(command => {
    const label = commandLabel(command, lastHeight);
    lastHeight = command.action === 'return' ? 0 : command.height ?? command.params?.height ?? lastHeight;
    return label;
  });
  $('queue').replaceChildren(...actionLabels.map((label, i) => node('li', (i + 1) + ' · ' + label)));
  $('queueCount').textContent = commands.length + ' 条';
  $('queueEmpty').hidden = commands.length > 0;
  $('queueEmpty').textContent = '完成第一段代码后查看生成的指令。';
}

function updateFlight(state) {
  for (const [key, unit] of [['x', 'm'], ['y', 'm'], ['z', 'm'], ['yaw', '°']]) {
    const value = Math.abs(state[key]) < 0.045 ? 0 : state[key];
    const formatted = value.toFixed(key === 'yaw' ? 0 : 1) + ' ';
    const element = $(key);
    if (element.firstChild.textContent !== formatted) element.replaceChildren(document.createTextNode(formatted), node('small', unit));
  }
  $('heightMark').style.bottom = Math.min(100, Math.max(0, state.z / heightCeiling * 100)).toFixed(1) + '%';
  $('flightProgress').value = state.totalProgress || 0;
  $('pause').disabled = !state.playing;
  $('pause').textContent = state.paused ? '继续' : '暂停';
  $('replay').disabled = !playable;
  const label = !playable ? '等待指令' : state.paused ? '已暂停' : state.playing ? '执行 ' + (state.index + 1) + ' / ' + state.total : '回放完成';
  if ($('flightStatus').textContent !== label) $('flightStatus').textContent = label;
  const action = playable ? (actionLabels[state.index] || '准备回放') : '待起飞';
  const caption = playable && !state.playing ? '最后动作' : '当前动作';
  if ($('actionLabel').textContent !== action) $('actionLabel').textContent = action;
  if ($('actionCaption').textContent !== caption) $('actionCaption').textContent = caption;
  const activated = state.playing ? state.index : -1;
  if (activated !== activeQueue) {
    $('queue').children[activeQueue]?.classList.remove('active');
    $('queue').children[activated]?.classList.add('active');
    activeQueue = activated;
  }
}

function renderValues(values) {
  $('values').replaceChildren(...Object.entries(values || {}).map(([name, value]) => {
    const line = node('div');
    const term = node('dt', name);
    term.append(node('small', value.type));
    line.append(term, node('dd', value.repr));
    return line;
  }));
}



async function execute({ jump = false, automatic = false } = {}) {
  const runnable = runnableCode();
  invalidate();
  if (!runnable) {
    say(pendingText());
    return;
  }
  const token = revision;
  const lesson = current();
  const { code, ready, total } = runnable;
  displayedSource = code;
  const complete = ready === total;
  const matched = complete && lesson.blanks.every(blank => accepted(blank, answers()[blank.id]));
  $('run').disabled = true;
  $('resultMode').textContent = '运行中';
  say(complete ? '正在运行完整代码。' : '正在预演已完成的前 ' + ready + ' 段。');
  let result;
  try {
    result = await runPython(code, lesson.watch, { files: fixtureFiles(), directories: fixtureDirectories(), captureFiles: true, captureDirectories: true, onStatus: ({ stage }) => {
      if (token === revision) $('resultMode').textContent = stage === 'loading' ? '加载 Python' : '运行中';
    } });
  } catch (error) {
    result = { ok: false, error: error.message };
  }
  if (token !== revision) return;
  $('run').disabled = false;
  if (result.cancelled) {
    $('resultMode').textContent = '已取消';
    say('本次执行已取消，可以重新运行。');
    return;
  }
  if (Array.isArray(result.directorySnapshot) && result.fileSnapshots) {
    afterRun = {
      entries: directoryEntries(result.directorySnapshot, result.fileSnapshots),
      cwd: result.cwd
    };
    showOutputFiles = true;
  }
  renderValues(result.values);
  renderTree();
  const errorDetail = [result.errorType, result.error].filter(Boolean).join(' · ');
  $('output').textContent = [result.output, errorDetail].filter(Boolean).join('\n') || '# 本次代码没有 print() 输出。';
  if (!result.ok) {
    lastPreview = null;
    $('resultMode').textContent = '运行错误';
    $('output').classList.add('error');
    const line = result.line;
    const row = line > 0 ? $('editor').querySelector('[data-line="' + line + '"]') : null;
    row?.classList.add('error-line');
    say('Python 运行失败。' + (line > 0 ? '请查看代码第 ' + line + ' 行及右侧错误信息。' : '请查看右侧错误信息。'), true);
    return;
  }
  const commands = result.commands || [];
  const previous = lastPreview;
  const continues = automatic && previous && ready > previous.ready &&
    commands.length > previous.commands.length &&
    previous.commands.every((command, i) => JSON.stringify(command) === JSON.stringify(commands[i]));
  $('resultMode').textContent = complete ? '完整运行' : '已预演 ' + ready + ' / ' + total + ' 段';
  try {
    playable = commands.length > 0;
    renderQueue(commands);
    scene.play(commands, continues ? previous.commands.length : 0);
    lastPreview = { ready, commands };
  } catch (error) {
    lastPreview = null;
    playable = false;
    scene.reset();
    renderQueue([]);
    say('指令格式或范围需调整：' + error.message, true);
    return;
  }
  if (matched) {
    record().done = true;
    persist();
    updateProgress();
  }
  if (!commands.length) {
    $('flightStatus').textContent = '无飞行动作';
    $('queueEmpty').textContent = complete ? '这次操作没有生成飞行指令。可以检查目录或切换情境。' :
      '这段代码尚未生成飞行指令。查看目录，再继续完成下一段。';
  }
  if (matched) say('本关完成。试试换一个情境或数值，预测它会怎样改变航迹。');
  else if (!complete) say('已运行前 ' + ready + ' 段。' + pendingText());
  else say('Python 已运行。可点一个待核对的空格，再按“提示”检查本关知识点。');
  $('viewFlight').hidden = !playable;
  if (playable && jump && matchMedia('(max-width: 750px)').matches) $('flightPanel').scrollIntoView({ block: 'start' });
}

$('beforeFiles').onclick = () => { showOutputFiles = false; renderTree(); };
$('afterFiles').onclick = () => { showOutputFiles = true; renderTree(); };
$('viewTree').onclick = () => {
  $('directoryTray').open = true;
  showOutputFiles = true;
  renderTree();
  $('directoryTray').querySelector('summary').focus();
  $('directoryTray').scrollIntoView({ block: 'nearest' });
};

$('scenario').onchange = () => {
  scenarioIndex = Number($('scenario').value);
  lastPreview = null;
  invalidate();
  if (!readyStages()) say('情境已换好。' + pendingText());
  else if ($('auto').checked) execute();
  else say('情境已换好，运行同一段代码观察差异。');
};
$('auto').onchange = () => {
  clearTimeout(timer);
  const runnable = runnableCode();
  if ($('auto').checked && runnable && runnable.code !== displayedSource) execute();
  else if (runnable?.code !== displayedSource) say(pendingText());
};
$('run').onclick = () => execute({ jump: true });
$('viewFlight').onclick = () => {
  $('flightPanel').scrollIntoView({ block: 'start' });
  if (playable && !scene.state.playing) scene.replay();
};
$('hint').onclick = () => {
  const blank = selected || current().blanks.find(item => !accepted(item, answers()[item.id])) || current().blanks[0];
  say('第 ' + (current().blanks.findIndex(item => item.id === blank.id) + 1) + ' 空：' + blank.hint);
  $('editor').querySelector('[data-blank="' + blank.id + '"]')?.focus();
};
$('reset').onclick = () => {
  record().values = {};
  record().done = false;
  lastPreview = null;
  persist();
  invalidate();
  selected = null;
  renderEditor();
  say('本关填空已清空。');
};
$('pause').onclick = () => scene.setPaused($('pause').textContent === '暂停');
$('replay').onclick = () => { if (playable) scene.replay(); };
$('rate').onchange = () => scene.setPlaybackRate(Number($('rate').value));
$('camera').onclick = () => {
  scene.resetCamera();
  $('altimeter').hidden = false;
  $('camera').setAttribute('aria-pressed', 'true');
  $('topView').setAttribute('aria-pressed', 'false');
};
$('topView').onclick = () => {
  scene.topView();
  $('altimeter').hidden = true;
  $('camera').setAttribute('aria-pressed', 'false');
  $('topView').setAttribute('aria-pressed', 'true');
};
$('next').onclick = () => { load((index + 1) % lessons.length); $('missionTitle').scrollIntoView({ block: 'nearest' }); };
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    execute({ jump: true });
  }
});
window.addEventListener('pagehide', event => {
  if (!event.persisted) {
    cancelPython();
    scene.destroy();
  }
});
scene.setPlaybackRate(Number($('rate').value));
load(index);
prewarmPython().catch(() => {});
