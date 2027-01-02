#!/usr/bin/env node
/**
 * CX Helper 自检：在不启动浏览器的前提下，用最小 DOM 垫片加载全部 content script，
 * 验证 1) 各模块加载期不抛异常；2) 文本归一化 / 相似度 / 题库匹配 逻辑正确。
 * 用法：node tools/selftest.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

/* ---------------- 最小 DOM 垫片 ---------------- */
const noop = () => {};

const makeEl = (tag = 'div') => {
  const el = {
    tagName: String(tag).toUpperCase(),
    style: {},
    dataset: {},
    children: [],
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    appendChild(c) { this.children.push(c); return c; },
    removeChild() {},
    addEventListener: noop,
    removeEventListener: noop,
    querySelector: () => makeEl(),
    querySelectorAll: () => [],
    getAttribute: () => null,
    setAttribute: noop,
    getClientRects: () => [{ width: 1, height: 1 }],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }),
    closest: () => null,
    contains: () => false,
    focus: noop,
    blur: noop,
    click: noop,
    scrollIntoView: noop,
    dispatchEvent: noop,
    isConnected: true,
    offsetWidth: 300,
    offsetHeight: 200,
    innerHTML: '',
    textContent: '',
    innerText: ''
  };
  return el;
};

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};

const document = {
  documentElement: makeEl('html'),
  head: makeEl('head'),
  body: makeEl('body'),
  title: '',
  scrollingElement: makeEl('html'),
  createElement: (t) => makeEl(t),
  getElementById: () => null,
  querySelector: () => makeEl(),
  querySelectorAll: () => [],
  addEventListener: noop,
  removeEventListener: noop
};

const sandbox = {
  console: { log: noop, info: noop, warn: noop, error: noop },
  document,
  localStorage,
  location: { href: 'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1', pathname: '/mycourse/studentstudy', host: 'mooc1.chaoxing.com' },
  navigator: { userAgent: 'node-selftest' },
  getComputedStyle: () => ({ visibility: 'visible', display: 'block', opacity: '1' }),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (t) => clearTimeout(t),
  requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 16),
  cancelAnimationFrame: (t) => clearTimeout(t),
  setInterval: () => 0,
  clearInterval: noop,
  innerWidth: 1280,
  innerHeight: 800,
  addEventListener: noop,
  postMessage: noop,
  URL,
  JSON,
  Math,
  Date,
  Event: class Event { constructor(t) { this.type = t; } },
  MouseEvent: class MouseEvent { constructor(t) { this.type = t; } },
  Promise,
  Map,
  Set,
  Array,
  Object,
  String,
  Number,
  RegExp
};
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.top = sandbox;
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);

/* ---------------- 加载全部模块 ---------------- */
const files = manifest.content_scripts[0].js;
let failed = 0;
for (const f of files) {
  const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
  try {
    vm.runInContext(code, ctx, { filename: f });
    console.log('LOAD  ok   ' + f);
  } catch (e) {
    failed++;
    console.log('LOAD  FAIL ' + f + ' → ' + e.message);
  }
}

const CXP = sandbox.CXP;
if (!CXP) {
  console.log('\nFATAL: window.CXP 未创建');
  process.exit(1);
}

/* 等 boot.js 的异步初始化跑完（它会 loadCfg + bank.load），否则后续断言会被覆盖 */
await new Promise((resolve) => setTimeout(resolve, 60));
console.log('boot 初始化完成，开始断言\n');

/* ---------------- 断言 ---------------- */
const results = [];
const check = (name, actual, expect) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expect);
  results.push({ name, ok, actual, expect });
  if (!ok) console.log('FAIL  ' + name + '\n      actual=' + JSON.stringify(actual) + '\n      expect=' + JSON.stringify(expect));
  else console.log('ok    ' + name);
};

check('norm 去题号/全角/标点',
  CXP.norm('1、[单选题] JavaScript 中声明常量的关键字是（ ）'),
  CXP.norm('[单选题] javascript中声明常量的关键字是'));

check('cleanTitle 去题号与题型标签',
  CXP.cleanTitle('12、【多选题】以下哪些属于 HTTP 方法？'),
  '以下哪些属于 HTTP 方法？');

check('similar 同题不同空格',
  CXP.similar(CXP.norm('OSI 参考模型共有几层'), CXP.norm('OSI参考模型 共有几层')),
  1);

const s1 = CXP.similar(CXP.norm('OSI 参考模型共有几层'), CXP.norm('TCP 三次握手的目的'));
check('similar 不同题低分', s1 < 0.5, true);

check('pageKind 识别学习页', CXP.pageKind(), 'study');

/* ---------------- 考试页判定 ---------------- */
const sLoc = sandbox.location;
sLoc.href = 'https://mooc1.chaoxing.com/exam/test?courseId=1';
check('exam 页面识别', CXP.quiz.isExam(), true);
sLoc.href = 'https://mooc1.chaoxing.com/work/doHomeWorkNew?workId=1';
check('作业页不误判为考试', CXP.quiz.isExam(), false);
sLoc.href = 'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1';

/* ---------------- 选项映射（v1.4.1 修复：无字母皮肤 + 文本兜底） ---------------- */
const OPTS = [
  { letter: 'A', text: 'A. 油液粘度不适应' },
  { letter: 'B', text: 'B. 油温过高' },
  { letter: 'C', text: 'C. 油液污染' },
  { letter: 'D', text: 'D. 系统漏油' }
];

check('mapAnswer 按字母命中 D', CXP.quiz.mapAnswer(OPTS, 'D', '单选').map((o) => o.letter), ['D']);
check('mapAnswer 按选项文本命中', CXP.quiz.mapAnswer(OPTS, '油温过高', '单选').map((o) => o.letter), ['B']);
check('mapAnswer 多选 AB', CXP.quiz.mapAnswer(OPTS, 'AB', '多选').map((o) => o.letter), ['A', 'B']);

const FLAT = OPTS.map((o, i) => ({ letter: 'A', text: 'A. ' + ['油液粘度不适应', '油温过高', '油液污染', '系统漏油'][i] }));
check('mapAnswer 皮肤无字母时按位置兜底',
  CXP.quiz.mapAnswer(FLAT, 'D', '单选').map((o) => o.text), ['A. 系统漏油']);

check('mapAnswer 判断题按语义',
  CXP.quiz.mapAnswer([{ letter: 'A', text: 'A、正确' }, { letter: 'B', text: 'B、错误' }], '错', '判断').map((o) => o.letter), ['B']);

check('mapAnswer 选项为空时返回空', CXP.quiz.mapAnswer([], 'A', '单选'), []);

/* ---------------- v1.4.2：导航重试状态机 + 提交策略 ---------------- */
const DEF = sandbox.CX_DEFAULTS;
check('nav.maxRetries 默认 4', DEF.nav.maxRetries, 4);
check('nav.retryDelayMs 默认 5000', DEF.nav.retryDelayMs, 5000);
check('quiz.submitWaitSeconds 默认 20', DEF.quiz.submitWaitSeconds, 20);

CXP.cfg = Object.assign({}, CXP.cfg, {
  enabled: true,
  nav: Object.assign({}, CXP.cfg.nav, { autoNext: true, maxRetries: 4, retryDelayMs: 5000, maxPerHour: 60 })
});
CXP.nav.clear();

const req1 = CXP.nav.request('单元测试');
const req2 = CXP.nav.request('重复登记');
check('nav 首次登记成功', req1, true);
check('nav 重复登记被拒（幂等，不会叠加）', req2, false);

const navState = CXP.nav.state();
check('nav 状态带重试上限', navState && navState.max, 4);
check('nav 状态初始尝试次数为 0', navState && navState.attempts, 0);

CXP.nav.clear();
check('nav 清空后无待处理', CXP.nav.state(), null);

CXP.cfg.enabled = false;
check('总开关关闭时拒绝登记', CXP.nav.request('关闭状态'), false);
CXP.cfg.enabled = true;

CXP.cfg.nav.autoNext = false;
check('自动下一节关闭时拒绝登记', CXP.nav.request('开关关闭'), false);
CXP.cfg.nav.autoNext = true;

/* 作答状态以 DOM 为准：桩环境没有题目，应返回空进度而不是报错 */
const progress = CXP.quiz.progress();
check('quiz.progress 无题时 total=0', progress.total, 0);
check('quiz.progress 无题时未答为空', progress.unanswered.length, 0);

/* 没有提交按钮时不能假装成功 */
const submitResult = await CXP.quiz.submit();
check('无提交按钮时 submit 返回 false', submitResult, false);
check('submit 未把页面误判为已提交', CXP.quiz.submitted, false);

/* ---------------- v1.4.3：扩展上下文健康度 ---------------- */
check('非扩展环境 hasExt 为 false', CXP.hasExt, false);
check('非扩展环境 ensureFresh 不误报失效', CXP.ensureFresh().stale, false);
check('非扩展环境 settingsUrl 为空', CXP.settingsUrl(), '');
check('markStale 记录原因', (() => {
  CXP.health = { stale: false, reason: '' };
  CXP.markStale('Extension context invalidated');
  const r = CXP.health.stale && /invalidated/.test(CXP.health.reason);
  CXP.health = { stale: false, reason: '' };
  return r;
})(), true);
check('markStale 只记第一次（不刷屏）', (() => {
  CXP.health = { stale: false, reason: '' };
  CXP.markStale('第一次');
  CXP.markStale('第二次');
  const r = CXP.health.reason === '第一次';
  CXP.health = { stale: false, reason: '' };
  return r;
})(), true);
check('settingsUrl 在无 extId 时不抛异常', typeof CXP.settingsUrl(), 'string');

/* ---------------- v1.4.4：不接管课件投屏窗口 + 切章门禁 ---------------- */
const setLocation = (host, pathname) => {
  sandbox.location.host = host;
  sandbox.location.pathname = pathname;
};

setLocation('pan-yz.chaoxing.com', '/m-screen/v2/file_9543e1');
check('课件投屏子域被识别为辅助窗口', CXP.video.isAuxFrame(), true);

setLocation('mooc1.chaoxing.com', '/m-screen/v2/file_9543e1');
check('路径含 m-screen 也识别为辅助窗口', CXP.video.isAuxFrame(), true);

setLocation('mooc1.chaoxing.com', '/mycourse/studentstudy');
check('正常章节学习页不算辅助窗口', CXP.video.isAuxFrame(), false);

setLocation('mooc1.chaoxing.com', '/mycourse/studentstudy');

CXP.video.strong = false;
CXP.video.task = false;
CXP.video.sawPlaying = false;
CXP.cfg.video = { minTaskDurationSec: 10, onlyTaskPoint: true };

check('通用视频不允许触发切章', CXP.video.canNavigate({ duration: 600, loop: false }), false);

CXP.video.strong = true;
check('非任务点视频即使强匹配也不切章', CXP.video.canNavigate({ duration: 600, loop: false }), false);

CXP.video.task = true;
check('没真正播放过就不切章（防进入已完成章节连锁跳）',
  CXP.video.canNavigate({ duration: 600, loop: false }), false);

CXP.video.sawPlaying = true;
check('任务点视频播完允许切章', CXP.video.canNavigate({ duration: 600, loop: false }), true);
check('循环播放的视频不切章', CXP.video.canNavigate({ duration: 600, loop: true }), false);
check('短于阈值的视频不切章', CXP.video.canNavigate({ duration: 5, loop: false }), false);

CXP.video.strong = false;
CXP.video.task = false;
CXP.video.sawPlaying = false;

check('video.minTaskDurationSec 默认 10', sandbox.CX_DEFAULTS.video.minTaskDurationSec, 10);
check('video.onlyTaskPoint 默认开启', sandbox.CX_DEFAULTS.video.onlyTaskPoint, true);

/* 非章节学习页上的自动切章请求应被拒绝 */
CXP.nav.clear();
CXP.cfg.enabled = true;
CXP.cfg.nav.autoNext = true;
sandbox.location.href = 'https://mooc1.chaoxing.com/exam/test?x=1';
check('考试页忽略 video-ended 自动切章', CXP.nav.request('video-ended'), false);
sandbox.location.href = 'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1';
check('章节学习页接受切章请求', CXP.nav.request('video-ended'), true);
CXP.nav.clear();

/* ---------------- v1.4.7：填空写入 ---------------- */
const makeBlankRoot = (makeInput) => ({
  parentElement: null,
  querySelectorAll: (sel) => (String(sel).indexOf('input') >= 0 ? [makeInput()] : [])
});

const makeInput = (extra) => Object.assign({
  tagName: 'INPUT',
  type: 'text',
  value: '',
  disabled: false,
  isContentEditable: false,
  isConnected: true,
  getClientRects: () => [{ width: 100, height: 20 }],
  focus() {},
  blur() {},
  dispatchEvent() { return true; }
}, extra || {});

check('没有输入框时 blanksOf 返回空', CXP.quiz.blanksOf(null).length, 0);
check('找不到输入框时 fillBlanks 返回 false', CXP.quiz.fillBlanksOf(null, '答案'), false);

const textInput = makeInput();
check('普通 input 能写入', CXP.quiz.fillBlanksOf(makeBlankRoot(() => textInput), '甲'), true);
check('写入后 value 正确', textInput.value, '甲');

const editable = makeInput({ tagName: 'DIV', type: undefined, isContentEditable: true, textContent: '' });
check('contenteditable 也能写入', CXP.quiz.fillBlanksOf(makeBlankRoot(() => editable), '乙'), true);
check('contenteditable 写入内容正确', editable.textContent, '乙');

const hiddenInput = makeInput({ type: 'hidden' });
check('hidden input 不被当成填空框', CXP.quiz.blanksOf(makeBlankRoot(() => hiddenInput)).length, 0);

const radioInput = makeInput({ type: 'radio' });
check('radio 不被当成填空框', CXP.quiz.blanksOf(makeBlankRoot(() => radioInput)).length, 0);

/* 受控组件：元素自身 value 赋值会抛错，只有原型上的原生 setter 能写进去 */
Object.defineProperty(sandbox, 'HTMLInputElement', {
  value: { prototype: {} },
  writable: true,
  configurable: true
});
Object.defineProperty(sandbox.HTMLInputElement.prototype, 'value', {
  configurable: true,
  get() { return this.__native || ''; },
  set(v) { this.__native = v; }
});

const controlled = makeInput();
Object.defineProperty(controlled, 'value', {
  configurable: true,
  get() { return controlled.__own || ''; },
  set() { throw new Error('framework blocked'); }
});
check('受控组件：原生 setter 能绕过拦截写入',
  CXP.quiz.fillBlanksOf(makeBlankRoot(() => controlled), '丙'), true);
check('受控组件写入后回读到值', controlled.__native, '丙');

/* ---------------- v1.5.0：文档/PPT 自动刷 + 任务点完成即切章 ---------------- */
check('reader.scan 返回诊断行', Array.isArray(CXP.reader.scan()), true);
check('reader.scan 含 iframe 行',
  CXP.reader.scan().some((l) => l.indexOf('iframe') >= 0), true);
check('reader.scan 含可滚容器行',
  CXP.reader.scan().some((l) => l.indexOf('可滚容器') >= 0), true);

check('reader.autoScroll 默认开启', sandbox.CX_DEFAULTS.reader.autoScroll, true);
check('reader.scrollStep 提高到 240', sandbox.CX_DEFAULTS.reader.scrollStep, 240);

/* 任务点完成判定：无任务点块时看页面文案 */
CXP.cfg.nav = { autoNext: true, delayMs: 6000, maxPerHour: 60, maxRetries: 4, retryDelayMs: 5000 };
check('没有「任务点已完成」时不判完成', CXP.nav.allTasksDone(), false);

/* 文档查看器 frame 识别：pan-yz / m-screen 必须被认出来，
   否则 PPT 翻页模块会在那个 frame 里直接退出 */
setLocation('pan-yz.chaoxing.com', '/m-screen/v2/file_03f8aab8822d');
check('pan-yz 文档帧被识别', CXP.reader.isDocFrame(), true);

setLocation('mooc1.chaoxing.com', '/m-screen/v2/file_03f8aab8822d');
check('路径含 m-screen 也识别为文档帧', CXP.reader.isDocFrame(), true);

setLocation('mooc1.chaoxing.com', '/mycourse/studentstudy');
check('普通章节页不是文档帧', CXP.reader.isDocFrame(), false);

/* ---------------- 回归：文档查看器滚动与翻页节流 ---------------- */
const realQueryAll = document.querySelectorAll;
const realReadStyle = sandbox.getComputedStyle;
const realDispatchEvent = document.dispatchEvent;
const realNow = Date.now;
const keys = [];
let clicks = 0;
let unrelatedClicks = 0;
const nextPage = Object.assign(makeEl('button'), { innerText: '下一页', click: () => { clicks++; } });
const nextChapter = Object.assign(makeEl('button'), { innerText: '下一节', click: () => { unrelatedClicks++; } });
const wrapper = makeEl();
const oldBodyQueryAll = document.body.querySelectorAll;
let hasPagingButton = true;
let now = realNow();
try {
  sandbox.KeyboardEvent = class KeyboardEvent {
    constructor(type, opts) { this.type = type; this.key = opts.key; }
  };
  document.dispatchEvent = (event) => { if (event.type === 'keydown') keys.push(event.key); };
  document.body.querySelectorAll = (selector) => selector.startsWith('a,')
    ? [nextChapter, ...(hasPagingButton ? [nextPage] : [])] : [];
  document.querySelectorAll = (selector) => selector === 'iframe' ? [] : [wrapper];
  wrapper.parentElement = document.body;
  wrapper.clientHeight = 100;
  wrapper.scrollHeight = 400;
  wrapper.scrollTop = 0;
  sandbox.getComputedStyle = (el) => ({ ...realReadStyle(el), overflowY: el === wrapper ? 'auto' : 'visible' });
  Date.now = () => now;
  CXP.cfg.reader = { autoScroll: true, scrollStep: 240 };
  setLocation('pan-yz.chaoxing.com', '/m-screen/v2/file_fixture');
  CXP.reader.tick();
  check('滚动候选包含匹配到的容器本身', wrapper.scrollTop, 240);
  check('滚动尚未完成时不点击翻页', clicks, 0);
  wrapper.scrollTop = 300;
  CXP.reader.tick();
  check('首次发现下一页立即点击', clicks, 1);
  check('翻页候选不包括下一节', unrelatedClicks, 0);
  CXP.reader.tick();
  check('翻页按钮在冷却期间不会重复点击', clicks, 1);
  check('有可用按钮时不发送翻页键', keys.length, 0);
  now += 2500;
  CXP.reader.tick();
  check('冷却到期允许再次翻页', clicks, 2);
  hasPagingButton = false;
  now += 4000;
  CXP.reader.tick();
  check('无按钮时首次只发送一种翻页键', keys.length, 1);
  CXP.reader.tick();
  check('翻页键受冷却限制', keys.length, 1);
} finally {
  Date.now = realNow;
  document.querySelectorAll = realQueryAll;
  document.body.querySelectorAll = oldBodyQueryAll;
  document.dispatchEvent = realDispatchEvent;
  sandbox.getComputedStyle = realReadStyle;
  setLocation('mooc1.chaoxing.com', '/mycourse/studentstudy');
}

/* 文档/PPT 任务点已完成：不再翻页、不再刷「文档任务点：发送 → 翻页」日志 */
{
  const prevFrameEl = sandbox.frameElement;
  const prevDispatch = document.dispatchEvent;
  const prevQA = document.querySelectorAll;
  let sent = 0;
  try {
    sandbox.KeyboardEvent = class KeyboardEvent {
      constructor(type, opts) { this.type = type; this.key = opts.key; }
    };
    document.dispatchEvent = () => { sent++; };
    document.querySelectorAll = () => [];
    CXP.cfg.reader = { autoScroll: true, scrollStep: 240 };

    const doneHost = { classList: { contains: (c) => c === 'ans-job-finished' } };
    sandbox.frameElement = { closest: (sel) => (String(sel).indexOf('ans-attach-ct') >= 0 ? doneHost : null) };
    setLocation('mooc1.chaoxing.com', '/ananas/modules/pdf/index.html');
    check('文档任务点已完成时 taskDone 为真', CXP.reader.taskDone(), true);
    CXP.reader.tick();
    check('文档任务点已完成时不再投递翻页键', sent, 0);

    const undoneHost = { classList: { contains: () => false }, querySelector: () => null, innerText: '', textContent: '' };
    sandbox.frameElement = { closest: (sel) => (String(sel).indexOf('ans-attach-ct') >= 0 ? undoneHost : null) };
    check('文档任务点未完成时 taskDone 为假', CXP.reader.taskDone(), false);
    CXP.reader.docDone = true;                    // 模拟跨域 pan-yz 收到外层「已完成」通知
    check('子查看器收到外层通知后 taskDone 为真', CXP.reader.taskDone(), true);
    CXP.reader.tick();
    check('子查看器收到通知后同样停止翻页', sent, 0);
  } finally {
    CXP.reader.docDone = false;
    if (prevFrameEl === undefined) delete sandbox.frameElement;
    else sandbox.frameElement = prevFrameEl;
    document.dispatchEvent = prevDispatch;
    document.querySelectorAll = prevQA;
    setLocation('mooc1.chaoxing.com', '/mycourse/studentstudy');
  }
}

/* ---------------- v1.5.3 回归：全模块关键 Bug 修复验证 ---------------- */
/* 1) 顶层窗口 toTop 不再丢弃 status（修复考试复核/视频/批量采集面板不显示） */
CXP.panel.remote = { video: null, exam: null, batch: null };
CXP.toTop({ type: 'status', key: 'exam', value: { total: 5, answered: 3, pending: [{ i: 4, title: 'T4' }] } });
check('顶层 toTop 同步 exam 状态到 panel.remote', CXP.panel.remote.exam && CXP.panel.remote.exam.total, 5);
check('顶层 toTop 同步 status 缓存', CXP.status.exam && CXP.status.exam.answered, 3);

/* 2) mooc2 题型分值标签 (单选题, 5.0分) 清理与归一化 */
check('cleanTitle 去除 mooc2 括号题型分值',
  CXP.cleanTitle('1. (单选题, 5.0分) HTTP 协议默认使用的端口号是'),
  'HTTP 协议默认使用的端口号是');
check('cleanTitle 保留题干中的正常括号内容',
  CXP.cleanTitle('2. （填空题，2分）关于 (TCP/IP) 的描述'),
  '关于 (TCP/IP) 的描述');
check('norm 归一化 mooc2 题型分值后可精确命中种子题库',
  CXP.norm('3. (填空题, 5.0分) HTTP 协议默认使用的端口号是'),
  CXP.norm('HTTP 协议默认使用的端口号是'));

/* 3) 多选题文本拆分（种子题库真实格式）与判断题精确匹配 */
const MULTI_OPTS = [
  { letter: 'A', text: 'A. HTTP' },
  { letter: 'B', text: 'B. FTP' },
  { letter: 'C', text: 'C. SMTP' },
  { letter: 'D', text: 'D. IP' }
];
check('quiz.mapAnswer 多选文本拆分命中全部选项',
  CXP.quiz.mapAnswer(MULTI_OPTS, 'HTTP、FTP、SMTP', '多选').map((o) => o.letter),
  ['A', 'B', 'C']);
check('video.pickByAnswer 多选文本拆分命中全部选项',
  CXP.video.pickByAnswer(MULTI_OPTS, 'HTTP、FTP、SMTP', '多选').map((o) => o.letter),
  ['A', 'B', 'C']);
check('quiz.mapAnswer 判断题不把「不正确」误判为「正确」',
  CXP.quiz.mapAnswer([{ letter: 'A', text: 'A. 不正确' }, { letter: 'B', text: 'B. 正确' }], '对', '判断').map((o) => o.letter),
  ['B']);

/* 4) mooc2 子元素 .num_option.check_answer 选中态识别 + 单字选项「对/错」不被过滤 */
const mooc2OptA = Object.assign(makeEl('div'), {
  className: 'clearfix answerBg',
  innerText: '对',
  querySelector: () => null,
  querySelectorAll: (sel) => String(sel).indexOf('check_answer') >= 0
    ? [Object.assign(makeEl('span'), { className: 'num_option check_answer' })] : []
});
const mooc2OptB = Object.assign(makeEl('div'), {
  className: 'clearfix answerBg',
  innerText: '错',
  querySelector: () => null,
  querySelectorAll: () => []
});
const mooc2Q = Object.assign(makeEl('div'), {
  querySelectorAll: (sel) => sel === '.answerBg' ? [mooc2OptA, mooc2OptB] : []
});
check('mooc2 单字选项「对/错」可正常识别', CXP.quiz.readOptionsOf(mooc2Q).length, 2);
check('mooc2 子元素 check_answer 识别为已作答', CXP.quiz.isAnsweredOf(mooc2Q), true);

/* 自定义 div 新皮肤：通用选项发现 + 多目标点击 + 选中态识别 */
{
  const quizJs = fs.readFileSync(path.join(ROOT, 'src/content/modules/quiz.js'), 'utf8');
  check('自定义 div 选项：通用发现与多目标点击增强',
    quizJs.includes('fromOptionLike') && quizJs.includes('fromJudgePair') &&
    quizJs.includes('firePointer') && quizJs.includes('try { el.click(); } catch (_) {}') &&
    quizJs.includes('isAnswered(questionEl)') && quizJs.includes('[诊断] 选项结构：'), true);

  const activeOpt = Object.assign(makeEl('div'), { className: 'custom-option active_option', innerText: 'A. 正确' });
  const plainOpt = Object.assign(makeEl('div'), { className: 'custom-option', innerText: 'B. 错误' });
  const customQ = Object.assign(makeEl('div'), {
    querySelectorAll: (sel) => sel === '.answerBg' ? [activeOpt, plainOpt] : []
  });
  check('新皮肤选中类名 active_option 可识别', CXP.quiz.isAnsweredOf(customQ), true);

  check('新皮肤 addChoice 切换点击只发一次 click 且识别 aria-pressed',
    quizJs.includes('try { el.click(); } catch (_) {}') &&
    !quizJs.includes("new MouseEvent('click'") &&
    quizJs.includes('aria-pressed') &&
    quizJs.includes('onclick="addChoice(this);"'), true);
}

/* 5) 提交按钮跳过 #tempsave 草稿与悬浮面板自身 #cxp-submit，导航跳过面板「下一节」chip */
{
  const prevQA = document.querySelectorAll;
  try {
    const tempSave = Object.assign(makeEl('a'), { id: 'tempsave', innerText: '暂时保存' });
    const panelSubmit = Object.assign(makeEl('button'), { id: 'cxp-submit', innerText: '立即提交', closest: (s) => s === '#cxp-panel' ? {} : null });
    const realSubmit = Object.assign(makeEl('a'), { id: 'submitBtn', innerText: '提交作业' });
    document.querySelectorAll = (sel) => {
      if (sel === '#submitBtn') return [realSubmit];
      if (sel.indexOf('a, button') === 0) return [tempSave, panelSubmit, realSubmit];
      return [];
    };
    check('findSubmitButton 跳过草稿与面板按钮并命中真提交', CXP.quiz.findSubmitButton(), realSubmit);

    const panelChip = Object.assign(makeEl('span'), { innerText: '下一节', closest: (s) => s === '#cxp-panel' ? {} : null });
    const realNext = Object.assign(makeEl('a'), { innerText: '下一节' });
    document.querySelectorAll = (sel) => sel.indexOf('a, button') === 0 ? [panelChip, realNext] : [];
    check('nav.findNext 跳过面板芯片并命中真实下一节', CXP.nav.findNext(), realNext);
  } finally {
    document.querySelectorAll = prevQA;
  }
}

/* 5b) 提交确认弹窗：Element UI(.el-message-box) / 「确 定」空格文案 / 排除取消，成功态全文检测 */
{
  const prevQA = document.querySelectorAll;
  const prevBodyText = document.body.innerText;
  try {
    let clicked = '';
    const cancelBtn = Object.assign(makeEl('button'), {
      innerText: '取消',
      closest: (s) => String(s).indexOf('message-box') >= 0 ? {} : null,
      click() { clicked = 'cancel'; }
    });
    const confirmBtn = Object.assign(makeEl('button'), {
      innerText: '确 定',
      closest: (s) => String(s).indexOf('message-box') >= 0 ? {} : null,
      click() { clicked = 'confirm'; }
    });
    const submitBtn = Object.assign(makeEl('a'), {
      id: 'submitBtn',
      innerText: '提交作业',
      click() { setTimeout(() => { document.body.innerText = '提交成功'; }, 250); }
    });
    document.querySelectorAll = (sel) => {
      if (sel === '#submitBtn') return [submitBtn];
      if (String(sel).indexOf('a, button') === 0) return [cancelBtn, confirmBtn];
      return [];
    };
    document.body.innerText = '';
    check('clickConfirm 点中 Element UI「确 定」而非「取消」', await CXP.clickConfirm(), true);
    check('clickConfirm 实际点击确认按钮', clicked, 'confirm');

    document.body.innerText = '题'.repeat(4000) + '提交成功';
    check('looksSubmitted 能识别 6000 字之后的提交成功', CXP.quiz.looksSubmitted(), true);
    document.body.innerText = '题'.repeat(4000) + '提交失败，请重试';
    check('looksSubmitted 不把提交失败当成功', CXP.quiz.looksSubmitted(), false);
    check('detectSubmitFailure 提取失败提示', /提交失败/.test(CXP.quiz.detectSubmitFailure()), true);

    document.body.innerText = '';
    clicked = '';
    check('Q.submit 异步确认后可判定成功', await CXP.quiz.submit(), true);
  } finally {
    document.querySelectorAll = prevQA;
    document.body.innerText = prevBodyText;
  }
}

/* 5c) 学习通顶层原生确认框（#workpopFocus / #popok「提交」）与跨 frame 代点通道 */
{
  const prevQA = document.querySelectorAll;
  try {
    let clicked = false;
    const popOk = Object.assign(makeEl('a'), {
      innerText: '提交',
      closest: (s) => /\[class\*="pop"\]|\[id\*="pop"\]/.test(String(s)) ? {} : null,
      click() { clicked = true; }
    });
    document.querySelectorAll = (sel) => String(sel).indexOf('a, button') === 0 ? [popOk] : [];
    check('clickConfirm 点中学习通原生「确认提交？」弹窗的「提交」', await CXP.clickConfirm(), true);
    check('学习通原生确认按钮被实际点击', clicked, true);
  } finally {
    document.querySelectorAll = prevQA;
  }
  check('顶层代点通道已注册（boot 注入 _confirmTopModal）', typeof CXP._confirmTopModal, 'function');
}

/* 6) nav 任务点 .ans-job-finished 识别 + 部分未完成不误判 + delayMs 最小间隔 */
{
  const prevQA = document.querySelectorAll;
  const prevBodyText = document.body.innerText;
  try {
    const finBlock = Object.assign(makeEl('div'), {
      classList: { contains: (c) => c === 'ans-job-finished', add: noop, remove: noop, toggle: noop }
    });
    document.querySelectorAll = (sel) => sel === '.ans-attach-ct, .ans-job' ? [finBlock] : [];
    check('nav.allTasksDone 识别 mooc2 .ans-job-finished', CXP.nav.allTasksDone(), true);

    document.querySelectorAll = () => [];
    document.body.innerText = '图例：任务点已完成 / 任务点未完成';
    check('nav.allTasksDone 页面同时含「未完成」时不误判完成', CXP.nav.allTasksDone(), false);
  } finally {
    document.querySelectorAll = prevQA;
    document.body.innerText = prevBodyText;
  }

  CXP.nav.clear();
  CXP.nav.gaveUpAt = 0;
  CXP.nav.lastSwitchAt = Date.now();
  CXP.cfg.nav = { autoNext: true, delayMs: 6000, maxPerHour: 60, maxRetries: 4, retryDelayMs: 5000 };
  CXP.nav.request('test-delay');
  check('nav.request 遵守 nav.delayMs 最小切换间隔',
    CXP.nav.pending && (CXP.nav.pending.nextAt - CXP.nav.lastSwitchAt) >= 6000, true);
  CXP.nav.clear();
  CXP.nav.lastSwitchAt = 0;
}

/* 6b) 章节停在非任务点页签（随堂思考题等）时，退回目录「已完成」标记判定切章 */
{
  const prevQA = document.querySelectorAll;
  const prevBodyText = document.body.innerText;
  try {
    const doneIcon = makeEl('span');
    const doneRow = Object.assign(makeEl('div'), {
      innerText: '10.3 组织文化的塑造 已完成',
      querySelector: (sel) => (String(sel).indexOf('icon_Completed') >= 0 ? doneIcon : null)
    });
    document.querySelectorAll = (sel) => (String(sel).indexOf('posCatalog_active') >= 0 ? [doneRow] : []);
    document.body.innerText = '10.3 组织文化的塑造 已完成';
    check('nav.allTasksDone 无任务点容器时回退识别目录「已完成」标记', CXP.nav.allTasksDone(), true);

    const undoneRow = Object.assign(makeEl('div'), {
      innerText: '10.4 组织文化的变革',
      querySelector: () => null
    });
    document.querySelectorAll = (sel) => (String(sel).indexOf('posCatalog_active') >= 0 ? [undoneRow] : []);
    document.body.innerText = '10.4 组织文化的变革';
    check('nav.allTasksDone 目录行未标「已完成」时不误判', CXP.nav.allTasksDone(), false);

    document.querySelectorAll = (sel) => (String(sel).indexOf('posCatalog_active') >= 0 ? [undoneRow] : []);
    document.body.innerText = '任务点已完成 / 任务点未完成';
    check('nav.allTasksDone 页面含「未完成」时仍不误判', CXP.nav.allTasksDone(), false);
  } finally {
    document.querySelectorAll = prevQA;
    document.body.innerText = prevBodyText;
  }
}

/* 6c) 目录里的未完成任务点计数：跨页签章节（视频完成但测验未完）不得误判整章完成 */
{
  const prevQA = document.querySelectorAll;
  const prevBodyText = document.body.innerText;
  try {
    const cntEl = { value: '1' };
    const activeRow = Object.assign(makeEl('div'), {
      innerText: '11.2 沟通的类型 2个待完成任务点',
      querySelectorAll: (sel) => (String(sel).indexOf('jobUnfinishCount') >= 0 ? [cntEl] : [])
    });
    const finBlock = Object.assign(makeEl('div'), {
      classList: { contains: (c) => c === 'ans-job-finished', add: noop, remove: noop, toggle: noop }
    });
    document.querySelectorAll = (sel) => {
      const s = String(sel);
      if (s.indexOf('posCatalog_active') >= 0) return [activeRow];
      if (s === '.ans-attach-ct, .ans-job') return [finBlock];
      return [];
    };
    document.body.innerText = '';
    check('目录还有未完成任务点时，即使当前页签任务点已勾完也不判整章完成',
      CXP.nav.allTasksDone(), false);
  } finally {
    document.querySelectorAll = prevQA;
    document.body.innerText = prevBodyText;
  }
}

/* 6c2) 视频完成但目录仍有未完成任务点时，自动切到未激活的测验页签 */
{
  const prevQA = document.querySelectorAll;
  const prevCfg = CXP.cfg;
  const prevTabAt = CXP.nav.quizTabAt;
  try {
    CXP.cfg = Object.assign({}, prevCfg, {
      enabled: true, paused: false,
      nav: Object.assign({}, prevCfg.nav, { autoNext: true }),
      quiz: Object.assign({}, prevCfg.quiz, { autoAnswer: true })
    });
    CXP.nav.quizTabAt = 0;
    const cntEl = { value: '1' };
    const activeRow = Object.assign(makeEl('div'), {
      innerText: '3.3.2.2 风险型决策方法',
      querySelectorAll: (sel) => (String(sel).indexOf('jobUnfinishCount') >= 0 ? [cntEl] : [])
    });
    let clicked = 0;
    let tabText = '';
    const activeTab = Object.assign(makeEl('li'), { innerText: '1课件', className: 'active' });
    const nextTab = Object.assign(makeEl('li'), {
      innerText: '2视频1', className: '', click: () => { clicked++; tabText = '2视频1'; }
    });
    const finBlock = Object.assign(makeEl('div'), {
      classList: { contains: (c) => c === 'ans-job-finished', add: noop, remove: noop, toggle: noop },
      querySelector: () => null
    });
    const videoFrame = { contentDocument: { querySelectorAll: () => [finBlock] } };
    document.querySelectorAll = (sel) => {
      const s = String(sel);
      if (s.indexOf('posCatalog_active') >= 0) return [activeRow];
      if (s === 'iframe') return [videoFrame];
      if (s.indexOf('li, .prev_tab') >= 0) return [activeTab, nextTab];
      return [];
    };
    const ok = CXP.nav.openNextUnfinishedTab();
    check('当前页签任务点完成后自动进入下一个视频页签', ok && clicked === 1 && tabText === '2视频1', true);
    check('页签切换有冷却，不会重复点击', CXP.nav.openNextUnfinishedTab(), false);
    CXP.nav.quizTabAt = 0;
    nextTab.innerText = '2测验';
    check('兼容接口 openUnfinishedQuizTab 仍能切到测验页签',
      CXP.nav.openUnfinishedQuizTab() && clicked === 2, true);
  } finally {
    document.querySelectorAll = prevQA;
    CXP.cfg = prevCfg;
    CXP.nav.quizTabAt = prevTabAt;
  }
}

/* 6d) 已批阅结果页（selectWorkQuestionYiPiYue）只读，跳过自动作答 */
setLocation('mooc1.chaoxing.com', '/mooc-ans/work/selectWorkQuestionYiPiYue');
check('已批阅结果页被识别为只读页', CXP.quiz.isReviewPage(), true);
setLocation('mooc1.chaoxing.com', '/mooc-ans/work/doHomeWorkNew');
check('作答页不被当成已批阅结果页', CXP.quiz.isReviewPage(), false);
setLocation('mooc1.chaoxing.com', '/mycourse/studentstudy');
check('quiz 在已批阅结果页跳过自动作答',
  /跳过自动作答/.test(fs.readFileSync(path.join(ROOT, 'src/content/modules/quiz.js'), 'utf8')), true);
check('nav 识别「任务点未完成」弹窗并取消无效重试',
  /jobTipShown/.test(fs.readFileSync(path.join(ROOT, 'src/content/modules/nav.js'), 'utf8')), true);

/* 7) reader 识别 ananas/modules/pdf 文档帧 + 多容器跳过已到底容器 */
setLocation('mooc1.chaoxing.com', '/ananas/modules/pdf/index.html');
check('ananas/modules/pdf 识别为文档帧', CXP.reader.isDocFrame(), true);
setLocation('mooc1.chaoxing.com', '/mycourse/studentstudy');

/* 10) solver AI 缓存：同题不重复请求 AI */
{
  const prevSend = CXP.send;
  let aiCalls = 0;
  try {
    CXP.cfg = { ai: { enabled: true, batchSize: 6, provider: 'deepseek', model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' } };
    CXP.solver.clearCache();
    CXP.send = async (msg) => {
      if (msg.type === 'cx_ai_answer') {
        aiCalls++;
        return { answers: [{ i: 1, answer: 'C' }] };
      }
      return null;
    };
    const a1 = await CXP.solver.solveMany([{ idx: 0, question: 'AI缓存防重放测试题', kind: '单选' }]);
    const a2 = await CXP.solver.solveMany([{ idx: 0, question: 'AI缓存防重放测试题', kind: '单选' }]);
    check('solver AI 结果命中', a1.get(0)?.answer, 'C');
    check('solver 同题复用 AI 缓存不重复请求', [a2.get(0)?.answer, aiCalls], ['C', 1]);

    /* 运行指示信号：请求在途时 running=true，结束后复位 */
    let release;
    const gate = new Promise((r) => { release = r; });
    CXP.send = async (msg) => {
      if (msg.type === 'cx_ai_answer') {
        aiCalls++;
        await gate;
        return { answers: [{ i: 1, answer: 'A' }] };
      }
      return null;
    };
    CXP.solver.clearCache();
    const pending = CXP.solver.solveMany([{ idx: 0, question: 'AI运行状态指示测试题', kind: '单选' }]);
    check('AI 请求期间 running=true 且 round 有总数',
      [CXP.solver.running, CXP.solver.busy, CXP.solver.round.total], [true, 1, 1]);
    release();
    await pending;
    check('AI 请求结束后 running/busy 复位且 round.done 递增',
      [CXP.solver.running, CXP.solver.busy, CXP.solver.round.done], [false, 0, 1]);
  } finally {
    CXP.send = prevSend;
  }
}

/* 11) background.js 独立 VM 自检：AI 响应解析 + baseUrl 规范化 + 安全守卫 */
{
  let bg = null;
  let onMessageCb = null;
  let bgFetchHandler = null;
  const bgStorage = new Map();
  const bgSandbox = {
    __cxBgTestHook: (api) => { bg = api; },
    importScripts: (rel) => {
      const p = path.join(ROOT, 'src', rel);
      vm.runInContext(fs.readFileSync(p, 'utf8'), bgCtx, { filename: 'src/' + rel });
    },
    chrome: {
      runtime: {
        id: 'cx-self-ext-id',
        onInstalled: { addListener: noop },
        onMessage: { addListener: (cb) => { onMessageCb = cb; } },
        getManifest: () => ({ version: manifest.version })
      },
      storage: {
        local: {
          get: async (keys) => {
            const out = {};
            (Array.isArray(keys) ? keys : [keys]).forEach((k) => { if (bgStorage.has(k)) out[k] = bgStorage.get(k); });
            return out;
          },
          set: async (obj, cb) => {
            Object.keys(obj).forEach((k) => bgStorage.set(k, obj[k]));
            if (typeof cb === 'function') cb();
          },
          remove: async (keys, cb) => {
            (Array.isArray(keys) ? keys : [keys]).forEach((k) => bgStorage.delete(k));
            if (typeof cb === 'function') cb();
          }
        }
      },
      permissions: { contains: async () => true },
      tabs: { create: async () => {}, sendMessage: noop }
    },
    URL, URLSearchParams, JSON, Math, Date, Number, String, Array, Object, RegExp, Error, Promise, Set, setTimeout, clearTimeout,
    AbortController,
    fetch: async (url, opts) => {
      if (typeof bgFetchHandler === 'function') return bgFetchHandler(url, opts);
      return {
        status: 200,
        ok: true,
        text: async () => (String(url || '').indexOf('/chat/completions') >= 0
          ? JSON.stringify({ choices: [{ message: { content: '{"answers":[{"i":1,"answer":"B"}]}' } }] })
          : JSON.stringify({ data: [{ id: 'qwen-plus' }, { id: 'qwen3.5-ocr' }] }))
      };
    }
  };
  bgSandbox.self = bgSandbox;
  bgSandbox.globalThis = bgSandbox;
  const bgCtx = vm.createContext(bgSandbox);
  const bgSrc = fs.readFileSync(path.join(ROOT, 'src/background.js'), 'utf8');
  vm.runInContext(bgSrc, bgCtx, { filename: 'src/background.js' });

  check('background 生产环境不暴露全局 self.__cxBgTest', bgSandbox.__cxBgTest, undefined);

  /* 源码级守卫：questions 的声明必须早于它的首次使用（防止 TDZ 崩溃复发） */
  check('background 源码中 questions 声明先于首次使用（防 TDZ 回归）',
    bgSrc.indexOf('const questions =') >= 0 &&
    bgSrc.indexOf('const questions =') < bgSrc.indexOf("bgLog('AI 请求"), true);

  check('background resolveAi 自动去除误粘贴的 /chat/completions',
    bg.resolveAi({ provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1/chat/completions/' }).baseUrl,
    'https://api.deepseek.com/v1');

  check('background validateEndpointUrl 允许远程 HTTPS',
    bg.validateEndpointUrl('https://api.deepseek.com/v1').ok, true);

  check('background validateEndpointUrl 允许本机回环 HTTP',
    bg.validateEndpointUrl('http://127.0.0.1:8060/adapter-service/search').ok &&
    bg.validateEndpointUrl('http://localhost:11434/v1').ok, true);

  check('background validateEndpointUrl 拒绝远程明文 HTTP',
    bg.validateEndpointUrl('http://api.deepseek.com/v1').ok, false);

  check('background validateEndpointUrl 拒绝课程站域名',
    bg.validateEndpointUrl('https://mooc1.chaoxing.com/v1').ok, false);

  check('background validateEndpointUrl 拒绝内嵌凭证 URL',
    bg.validateEndpointUrl('https://user:pass@api.deepseek.com/v1').ok, false);

  check('background getOrigin 去除端口生成合法 match pattern',
    bg.getOrigin('http://127.0.0.1:8060/adapter-service/search'),
    'http://127.0.0.1/*');

  check('background buildUserPrompt 限制单题与总字数上限', (() => {
    const huge = '题'.repeat(5000);
    const prompt = bg.buildUserPrompt(Array.from({ length: 12 }, (_, i) => ({
      i: i + 1,
      question: huge,
      kind: '单选'.repeat(50),
      options: Array.from({ length: 20 }, (__, j) => 'A. ' + '选'.repeat(1000) + j)
    })));
    return prompt.length <= 12000;
  })(), true);

  check('background onMessage 拒绝非本扩展 sender.id', (() => {
    let resp = null;
    onMessageCb({ type: 'cx_ping' }, { id: 'evil-ext-id' }, (r) => { resp = r; });
    return !!(resp && resp.error);
  })(), true);

  check('background deepMerge 合并默认项并阻断 __proto__ 污染', (() => {
    const merged = bg.deepMerge({ a: { x: 1, y: 2 } }, JSON.parse('{"a":{"y":9},"__proto__":{"polluted":true}}'));
    return merged.a.x === 1 && merged.a.y === 9 && !({}).polluted;
  })(), true);

  check('background parseAnswers 支持 Markdown 代码块包裹的 JSON',
    bg.parseAnswers('```json\n{"answers":[{"i":1,"answer":"B"}]}\n```', 1),
    [{ i: 1, answer: 'B' }]);

  check('background parseAnswers 兼容字符串数组 answers 与 null 项不崩',
    bg.parseAnswers('{"answers":["A", null, ["空1","空2"]]}', 3),
    [{ i: 1, answer: 'A' }, { i: 3, answer: '空1|空2' }]);

  check('background parseAnswers 支持部分数字键映射与填空数组',
    bg.parseAnswers('{"1":"D","2":["原子性","一致性"]}', 3),
    [{ i: 1, answer: 'D' }, { i: 2, answer: '原子性|一致性' }]);

  check('background pickAnswer 不把 msg=未找到答案 误当答案',
    bg.pickAnswer({ code: 0, msg: '未找到答案', data: null }, 0, false), '');

  check('background pickAnswer 不把 message=success/question 误当答案',
    bg.pickAnswer({ code: 1, message: 'success', question: 'HTTP默认端口', data: { answer: '' } }, 0, false), '');

  check('background pickAnswer 支持数字型答案如 80',
    bg.pickAnswer({ code: 1, data: { answer: 80 } }, 0, false), '80');

  check('background pickAnswer 支持技术符号答案如 C++ / TCP/IP',
    bg.pickAnswer({ data: { ans: 'C++' } }, 0, false), 'C++');

  check('background pickAnswer 支持数组多空答案合并',
    bg.pickAnswer({ data: { answers: ['原子性', '一致性'] } }, 0, false), '原子性|一致性');

  const bgCall = (msg) => new Promise((resolve) => { onMessageCb(msg, { id: 'cx-self-ext-id' }, resolve); });
  const pushResp = await bgCall({ type: 'cx_log_push', payload: { lines: [
    { t: 1700000000000, level: 'warn', msg: '请求 Authorization: Bearer sk-abcdefghijklmnop 失败', from: 'quiz.js', src: 'content' },
    { t: 1700000000001, level: 'error', msg: '提交未成功', from: 'quiz.js', src: 'content' },
    { t: 1700000000002, level: 'bogus', msg: '', from: 'x.js' }
  ] } });
  const readResp = await bgCall({ type: 'cx_log_read' });
  check('background 日志看板接收并过滤空/非法级别日志', pushResp.ok && readResp.lines.length === 2, true);
  check('background 日志脱敏 Bearer 与 sk- 密钥',
    readResp.lines[0].msg.indexOf('sk-abcdefghijklmnop') < 0 && readResp.lines[0].msg.indexOf('Bearer ***') >= 0, true);
  const clearResp = await bgCall({ type: 'cx_log_clear' });
  const afterClear = await bgCall({ type: 'cx_log_read' });
  check('background 日志清空后读回为空',
    clearResp.ok && afterClear.lines.length === 0 && !bgStorage.has('cx_logs'), true);

  /* 拉取模型列表 */
  check('background extractModelIds 兼容 OpenAI /models 对象数组并去重排序',
    bg.extractModelIds({ data: [{ id: 'zz' }, { name: 'aa' }, { id: 'zz' }] }), ['aa', 'zz']);
  check('background extractModelIds 兼容嵌套 data 与字符串数组',
    bg.extractModelIds({ data: { data: ['x', 'y'] } }), ['x', 'y']);
  check('background extractModelIds 过滤非法项并兼容 models 字段',
    bg.extractModelIds({ models: [null, 42, {}, 'ok', 'ok'] }), ['ok']);
  check('background extractModelIds 超长列表截断到 300',
    bg.extractModelIds(Array.from({ length: 320 }, (_, i) => 'm' + i)).length, 300);
  bgStorage.set('cx_secrets', { aiApiKey: 'sk-selftest' });
  const modelsResp = await bg.fetchAiModels();
  check('background fetchAiModels 走 /models 且响应不含密钥',
    modelsResp.ok === true && modelsResp.models.includes('qwen3.5-ocr') &&
    !JSON.stringify(modelsResp).includes('sk-selftest'), true);

  /* AI 答题链路端到端：回归「Cannot access 'questions' before initialization」这类 TDZ 崩溃 */
  bgStorage.set('cx_cfg', {
    ai: { enabled: true, provider: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', temperature: 0 }
  });
  let aiResp = null;
  try {
    aiResp = await bg.handleAi({
      questions: [{ i: 1, question: '1+1=?', kind: 'choice', options: ['A. 1', 'B. 2'] }]
    });
  } catch (e) {
    aiResp = { error: String((e && e.message) || e) };
  }
  check('background handleAi 端到端返回答案而非 TDZ 崩溃',
    !!(aiResp && !aiResp.error && aiResp.answers && aiResp.answers[0] &&
      aiResp.answers[0].answer === 'B'), true);
  check('background handleAi 响应不含 API Key',
    JSON.stringify(aiResp || {}).indexOf('sk-selftest') < 0, true);

  let aiEmpty = null;
  try {
    aiEmpty = await bg.handleAi({});
  } catch (e) {
    aiEmpty = { error: String((e && e.message) || e) };
  }
  check('background handleAi 空题目返回「没有题目」而非 TDZ',
    !!(aiEmpty && aiEmpty.error === '没有题目'), true);

  /* 服务商只接受 role=user|assistant（翻译类模型/部分中转）→ 自动去掉 system 角色重试 */
  const seenBodies = [];
  bgFetchHandler = async (url, opts) => {
    let body = null;
    try { body = JSON.parse(String((opts && opts.body) || '')); } catch (_) {}
    seenBodies.push(body);
    if (seenBodies.length === 1) {
      return {
        status: 400,
        ok: false,
        text: async () => JSON.stringify({ error: { code: 'invalid_parameter_error', message: 'Role must be in [user, assistant].' } })
      };
    }
    return {
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ choices: [{ message: { content: '{"answers":[{"i":1,"answer":"B"}]}' } }] })
    };
  };
  let aiRoleResp = null;
  try {
    aiRoleResp = await bg.handleAi({ questions: [{ i: 1, question: '1+1=?', kind: 'choice', options: ['A. 1', 'B. 2'] }] });
  } catch (e) {
    aiRoleResp = { error: String((e && e.message) || e) };
  }
  bgFetchHandler = null;
  check('background 遇「Role must be in」400 自动去掉 system 角色重试并拿到答案',
    !!(aiRoleResp && !aiRoleResp.error && aiRoleResp.answers && aiRoleResp.answers[0] &&
      aiRoleResp.answers[0].answer === 'B'), true);
  check('background 降级重试只用 user 角色且系统提示词并入用户消息',
    seenBodies.length === 2 &&
    !!(seenBodies[0].messages || []).some((m) => m.role === 'system') &&
    !!(seenBodies[1].messages || []).length &&
    (seenBodies[1].messages || []).every((m) => m.role === 'user') &&
    String((seenBodies[1].messages || [])[0].content).indexOf('考试答题引擎') >= 0, true);

  /* 服务商不支持 response_format=json_object → 自动去掉 json 模式重试 */
  const seenBodies2 = [];
  bgFetchHandler = async (url, opts) => {
    let body = null;
    try { body = JSON.parse(String((opts && opts.body) || '')); } catch (_) {}
    seenBodies2.push(body);
    if (seenBodies2.length === 1) {
      return {
        status: 400,
        ok: false,
        text: async () => JSON.stringify({ error: { message: "response_format json_object is not supported" } })
      };
    }
    return {
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ choices: [{ message: { content: '{"answers":[{"i":1,"answer":"B"}]}' } }] })
    };
  };
  let aiJsonResp = null;
  try {
    aiJsonResp = await bg.handleAi({ questions: [{ i: 1, question: '1+1=?', kind: 'choice', options: ['A. 1', 'B. 2'] }] });
  } catch (e) {
    aiJsonResp = { error: String((e && e.message) || e) };
  }
  bgFetchHandler = null;
  check('background 遇 json_object 不支持 400 自动去掉 json 模式重试并拿到答案',
    !!(aiJsonResp && !aiJsonResp.error && aiJsonResp.answers && aiJsonResp.answers[0] &&
      aiJsonResp.answers[0].answer === 'B'), true);
  check('background 降级重试的首请求带 response_format、次请求不带',
    seenBodies2.length === 2 &&
    !!(seenBodies2[0].response_format) &&
    !seenBodies2[1].response_format, true);
}

/* 12) v1.5.4 防御性安全与稳定性回归：存储隔离 / URL 校验 / 状态白名单 / 题库落盘去 _k / 稳定冲突键 */
{
  /* 严格 URL 与 Origin 校验 */
  check('isChaoxingUrl 允许合法超星域名',
    CXP.isChaoxingUrl('https://mooc1.chaoxing.com/work/doHomeWorkNew?workId=1') &&
    CXP.isChaoxingUrl('http://fanya.chaoxing.com/course'), true);
  check('isChaoxingUrl 拒绝查询串伪造与后缀冒充',
    CXP.isChaoxingUrl('https://evil.com/?r=chaoxing.com') ||
    CXP.isChaoxingUrl('https://chaoxing.com.evil.com/x') ||
    CXP.isChaoxingUrl('javascript:alert("chaoxing.com")') ||
    CXP.isChaoxingUrl('https://portal.example.edu.cn/login'), false);
  check('isTrustedOrigin 仅信任 chaoxing.com 合法 origin',
    CXP.isTrustedOrigin('https://mooc1.chaoxing.com') &&
    !CXP.isTrustedOrigin('https://evil.com') &&
    !CXP.isTrustedOrigin('null'), true);

  /* 面板 remote 状态键白名单 */
  CXP.panel.remote = { video: null, exam: null, batch: null };
  CXP.panel.setStatus('evilKey', 'injected');
  CXP.panel.setStatus('__proto__', { polluted: true });
  CXP.toTop({ type: 'status', key: 'evilKey', value: 123 });
  check('panel.setStatus 拒绝白名单之外的键',
    !('evilKey' in CXP.panel.remote) && !('evilKey' in CXP.status) && !({}).polluted, true);

  /* 扩展模式存储失败绝不降级写入宿主 localStorage */
  const prevHasExt = CXP.hasExt;
  const prevChrome = sandbox.chrome;
  const prevHealth = CXP.health;
  store.delete('cx_leak_probe');
  try {
    CXP.hasExt = true;
    CXP.health = { stale: false, reason: '' };
    sandbox.chrome = {
      runtime: { lastError: null, getManifest: () => { throw new Error('Extension context invalidated'); } },
      storage: { local: { set: () => { throw new Error('Extension context invalidated'); } } }
    };
    const okSet = await CXP.store.set('cx_leak_probe', { secret: 'sk-test' });
    check('扩展上下文失效时 store.set 返回 false 且标记 stale', okSet === false && CXP.health.stale === true, true);
    check('扩展上下文失效时绝不降级写入宿主 localStorage', store.has('cx_leak_probe'), false);
  } finally {
    CXP.hasExt = prevHasExt;
    sandbox.chrome = prevChrome;
    CXP.health = prevHealth;
    store.delete('cx_leak_probe');
  }
}

/* 字体反爬还原：参考表完整性 + CXP.text 同步替换 */
{
  const tbl = sandbox.CXP_FONT_TABLE;
  check('字体参考表含 GB2312 全部 6763 汉字', tbl && tbl.chars.length, 6763);
  check('字体参考表位图解压后长度 = 汉字数 × 32',
    zlib.inflateSync(Buffer.from(tbl.b64, 'base64')).length, tbl.chars.length * 32);
  check('CXP.fontDecode 解码入口已注册', typeof CXP.fontDecode, 'function');
  const prev = CXP._fontMap;
  try {
    CXP._fontMap = { '墌': '会', '墎': '经', '墒': '济', '墐': '第', '墏': '二', '墍': '标' };
    check('CXP.text 还原学习通混淆题干',
      CXP.text({ innerText: '企业社墌责任的"社墌墎墒观"，利润最大化是公司的墐墏位目墍' }),
      '企业社会责任的"社会经济观"，利润最大化是公司的第二位目标');
    check('CXP.text 不误伤正常中文', CXP.text({ innerText: '正常题干与选项 A' }), '正常题干与选项 A');
  } finally {
    CXP._fontMap = prev;
  }
}

/* 13) 日志看板：内容脚本批量上报 + 设置页 DOM 与消息协议 */
{
  const msgs = [];
  const prevHasExt = CXP.hasExt;
  const prevChrome = sandbox.chrome;
  const prevHealth = CXP.health;
  const prevSend = CXP.send;
  try {
    CXP.hasExt = true;
    CXP.health = { stale: false, reason: '' };
    sandbox.chrome = { runtime: { lastError: null, sendMessage: (m, cb) => { msgs.push(m); if (cb) cb({ ok: true }); } } };
    CXP.send = (m) => { msgs.push(m); return Promise.resolve({ ok: true }); };
    CXP.log('看板上报测试', 'warn');
    await new Promise((r) => setTimeout(r, 650));
    check('CXP.log 扩展模式批量上报 cx_log_push',
      msgs.length === 1 && msgs[0].type === 'cx_log_push' &&
      msgs[0].payload.lines.some((l) => l.msg === '看板上报测试' && l.level === 'warn' && l.src === 'content'), true);
  } finally {
    CXP.hasExt = prevHasExt;
    CXP.health = prevHealth;
    sandbox.chrome = prevChrome;
    CXP.send = prevSend;
    CXP._logQueue = [];
  }

  const popupHtml = fs.readFileSync(path.join(ROOT, 'src/popup/popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(ROOT, 'src/popup/popup.js'), 'utf8');
  check('设置页含日志看板区块与控件',
    ['id="logBoard"', 'id="logList"', 'id="logStat"', 'id="logSearch"', 'id="logLevels"', 'id="logClear"']
      .every((k) => popupHtml.includes(k)), true);
  check('设置页接入日志读取/清空/实时刷新协议',
    ['cx_log_read', 'cx_log_clear', 'changes.cx_logs'].every((k) => popupJs.includes(k)), true);
  check('AI 区块含拉取模型控件与缓存协议',
    ['id="aiFetchModels"', 'id="aiModelList"'].every((k) => popupHtml.includes(k)) &&
    ['cx_ai_models', 'cx_ai_models_cache', 'fillModelList'].every((k) => popupJs.includes(k)), true);

  check('模型下拉标注不可用于答题的模型（翻译/向量/语音/审核）',
    ['modelTag', '不适合答题', 'translat', 'embed', 'speech'].every((k) => popupJs.includes(k)), true);

  check('设置页可自定义每小时最多切章次数（nav.maxPerHour）',
    popupHtml.includes('id="nav.maxPerHour"') &&
    popupJs.includes("'nav.maxPerHour'") &&
    popupJs.includes("path === 'nav.maxPerHour'"), true);

  check('设置页间隔字段按秒显示与填写（毫秒 ↔ 秒换算）',
    popupHtml.includes('切换最小间隔（秒）') && popupHtml.includes('重试间隔（秒）') &&
    !popupHtml.includes('切换最小间隔（ms）') && !popupHtml.includes('重试间隔（ms）') &&
    popupJs.includes('SEC_FIELDS') && popupJs.includes('msToSec') && popupJs.includes('secToMs'), true);
}

/* ---------------- 悬浮面板尺寸 ---------------- */
{
  const panelJs = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel.js'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel.css'), 'utf8');

  check('默认配置含面板尺寸字段（0 = 用样式表默认）',
    sandbox.CX_DEFAULTS.panel.width === 0 && sandbox.CX_DEFAULTS.panel.height === 0, true);

  check('panel.clampSize 夹紧到最小尺寸',
    CXP.panel.clampSize(100, 100), { w: 240, h: 160 });

  check('panel.clampSize 夹紧到视口内上限',
    CXP.panel.clampSize(5000, 5000), { w: 760, h: 788 });

  check('面板提供八向手柄 + 尺寸持久化 + 双击还原',
    ['cxp-rs-', 'RESIZE_DIRS', 'persistSize', 'resetSize', 'dblclick', 'cxp-sized']
      .every((k) => panelJs.includes(k)) &&
    CXP.panel.RESIZE_DIRS.length === 8, true);

  check('面板样式含手柄与定高自适应布局',
    ['.cxp-rs-se', '.cxp-rs-nw', '.cxp-sized', 'nwse-resize', 'ns-resize', 'ew-resize']
      .every((k) => panelCss.includes(k)), true);

  check('面板拖动走 rAF 节流并在交互期降级渲染',
    ['requestAnimationFrame', 'schedulePointer', 'cxp-dragging', 'applyPointer']
      .every((k) => panelJs.includes(k)) &&
    panelCss.includes('.cxp-dragging') &&
    panelCss.includes('backdrop-filter: none'), true);
}

/* ---------------- 悬浮窗自动化开关 ---------------- */
{
  const panelJs = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel.js'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel.css'), 'utf8');
  const bootJs = fs.readFileSync(path.join(ROOT, 'src/content/boot.js'), 'utf8');
  const bgJs = fs.readFileSync(path.join(ROOT, 'src/background.js'), 'utf8');
  const videoJs = fs.readFileSync(path.join(ROOT, 'src/content/modules/video.js'), 'utf8');

  check('默认配置含暂停开关（默认不暂停）',
    sandbox.CX_DEFAULTS.paused === false, true);

  check('自动化开关在面板底栏且可切换',
    panelJs.includes('id="cxp-auto"') &&
    panelJs.includes('class="cxp-hero"') &&
    panelJs.includes('togglePause') &&
    panelJs.includes("cmd: next ? 'pause' : 'resume'"), true);

  check('自动化关闭态样式存在（警示色 + 按钮高亮）',
    panelCss.includes('.cxp-hero.off') && panelCss.includes(':host(.cxp-paused)'), true);

  check('自动化循环在暂停时全部停摆',
    /cfg\.paused\)\s*return false/.test(bootJs) && videoJs.includes('if (CXP.cfg.paused) return;'), true);

  check('暂停/恢复命令在内容脚本与后台白名单里对齐',
    bootJs.includes("'pause', 'resume'") && bgJs.includes("'pause', 'resume'"), true);

  check('视频支持暂停与恢复（记住是谁暂停的）',
    videoJs.includes('V.pauseAll') && videoJs.includes('V.resumeAll') && videoJs.includes('pausedByUs'), true);

  check('多视频页面有可见性门禁与顶层租约仲裁',
    videoJs.includes('isSelfVisible') &&
    videoJs.includes('V.setLease') &&
    videoJs.includes("type: 'video_claim'") &&
    videoJs.includes('V.yieldUntil') &&
    bootJs.includes('CXP.videoLease') &&
    bootJs.includes("cmd: 'video_lease'") &&
    bgJs.includes("'video_lease'") &&
    bgJs.includes("payload.type === 'video_claim'"), true);

  check('租约仲裁：非活跃帧不驱动，活跃帧与空租约可驱动', (() => {
    const v = CXP.video;
    const saved = { owner: v.leaseOwner, at: v.leaseAt, el: v.el };
    v.el = null;
    v.setLease('other-frame');
    const other = v.hasLease();
    v.setLease(v.id);
    const mine = v.hasLease();
    v.setLease('');
    const empty = v.hasLease();
    v.leaseOwner = saved.owner; v.leaseAt = saved.at; v.el = saved.el;
    return [other, mine, empty, v.isSelfVisible()];
  })(), [false, true, true, true]);

  check('多视频同章：按任务点块顺序只驱动第一个未完成的视频',
    videoJs.includes('videoRole') && videoJs.includes('isDesignatedVideo') &&
    videoJs.includes('ans-job-finished') && videoJs.includes('releaseLease') &&
    videoJs.includes('本章还有未完成任务点') && videoJs.includes('allTasksDone') &&
    videoJs.includes('if (CXP.cfg && CXP.cfg.paused) return false;') &&
    bootJs.includes("owner: lease.owner || ''"), true);

  check('音频任务点 <audio> 纳入自动静音播放范围',
    videoJs.includes('audio#audio_html5_api') && videoJs.includes('audio.vjs-tech') &&
    videoJs.includes("CXP.qa('video, audio')") && videoJs.includes('if (cfg.muted && !v.muted)') &&
    videoJs.includes('modules\\/(video|audio)'), true);

  check('多视频排序运行时：第一个未完成才 active，已完成块跳过，非任务点帧退化为旧行为', (() => {
    const mkBlock = (done) => ({
      className: 'ans-attach-ct videoContainer' + (done ? ' ans-job-finished' : ''),
      classList: { contains: (c) => c === 'ans-job-finished' && !!done },
      querySelector: (sel) => (String(sel).indexOf('ans-job-finished') >= 0 && done ? {} : null),
      querySelectorAll: () => []
    });
    const blocks = [mkBlock(false), mkBlock(false), mkBlock(true)];
    const prevQSA = document.querySelectorAll;
    const prevFE = sandbox.frameElement;
    document.querySelectorAll = () => blocks;
    const ownerOf = (el) => ({ closest: () => el });
    sandbox.frameElement = ownerOf(blocks[0]);
    const r0 = CXP.video.videoRole();
    sandbox.frameElement = ownerOf(blocks[1]);
    const r1 = CXP.video.videoRole();
    sandbox.frameElement = ownerOf(blocks[2]);
    const r2 = CXP.video.videoRole();
    sandbox.frameElement = ownerOf(null);
    const r3 = CXP.video.videoRole();
    document.querySelectorAll = prevQSA;
    if (prevFE === undefined) delete sandbox.frameElement; else sandbox.frameElement = prevFE;
    return [r0.active, r1.active, r2.done, r2.active, r0.index, r0.first, r0.total, r3.known, r3.active];
  })(), [true, false, true, false, 0, 0, 3, false, true]);

  check('平台提前标 ans-job-finished 但目录仍报未完成任务点且视频未播完时不误判完成', (() => {
    const v = { duration: 697, currentTime: 600, ended: false };
    const iframe = {
      getAttribute: () => '/ananas/modules/video/index.html',
      contentDocument: { querySelector: () => v }
    };
    const blk = {
      className: 'ans-attach-ct videoContainer ans-job-finished',
      classList: { contains: (c) => c === 'ans-job-finished' },
      querySelector: (sel) => {
        if (String(sel).indexOf('ans-job-finished') >= 0) return {};
        if (String(sel) === 'iframe') return iframe;
        return null;
      },
      querySelectorAll: () => []
    };
    const prevQSA = document.querySelectorAll;
    const prevQS = document.querySelector;
    const prevFE = sandbox.frameElement;
    document.querySelectorAll = () => [blk];
    document.querySelector = (s) => (String(s).indexOf('.posCatalog_active') >= 0
      ? { querySelector: () => ({ value: '1' }) } : null);
    sandbox.frameElement = { closest: () => blk };
    const unfinished = CXP.video.videoRole();
    v.currentTime = 696.5;
    v.ended = true;
    const finished = CXP.video.videoRole();
    document.querySelectorAll = prevQSA;
    document.querySelector = prevQS;
    if (prevFE === undefined) delete sandbox.frameElement; else sandbox.frameElement = prevFE;
    return [unfinished.done, unfinished.active, unfinished.first, finished.done, finished.active];
  })(), [false, true, 0, true, false]);

  check('视频块尚未加载元数据时，平台提前标 ans-job-finished 也不误判完成', (() => {
    const v = { duration: NaN, currentTime: 0, ended: false };
    const iframe = {
      getAttribute: () => '/ananas/modules/video/index.html',
      contentDocument: { querySelector: () => v }
    };
    const blk = {
      className: 'ans-attach-ct videoContainer ans-job-finished',
      classList: { contains: (c) => c === 'ans-job-finished' },
      querySelector: (sel) => {
        if (String(sel).indexOf('ans-job-finished') >= 0) return {};
        if (String(sel) === 'iframe') return iframe;
        return null;
      },
      querySelectorAll: () => []
    };
    const prevQSA = document.querySelectorAll;
    const prevQS = document.querySelector;
    const prevFE = sandbox.frameElement;
    document.querySelectorAll = () => [blk];
    document.querySelector = (s) => (String(s).indexOf('.posCatalog_active') >= 0
      ? { querySelector: () => ({ value: '7' }) } : null);
    sandbox.frameElement = { closest: () => blk };
    const r = CXP.video.videoRole();
    document.querySelectorAll = prevQSA;
    document.querySelector = prevQS;
    if (prevFE === undefined) delete sandbox.frameElement; else sandbox.frameElement = prevFE;
    return [r.done, r.active];
  })(), [false, true]);

  check('租约心跳：同一 owner 重复广播刷新租约时间，不再 15 秒后误判过期', (() => {
    const v = CXP.video;
    const saved = { owner: v.leaseOwner, at: v.leaseAt, el: v.el };
    v.el = null;
    v.setLease('other-frame');
    v.leaseAt = Date.now() - 20000;
    const stale = v.hasLease();
    v.setLease('other-frame');
    const fresh = v.hasLease();
    v.leaseOwner = saved.owner; v.leaseAt = saved.at; v.el = saved.el;
    return [stale, fresh];
  })(), [true, false]);

  check('尾声卡播看门狗在 tick 内监测进度停滞（分级唤醒 + 收尾）',
    videoJs.includes('checkStall(v, Date.now())') && videoJs.includes('STALL_MS') &&
    videoJs.includes('STALL_TAIL_SEC') && videoJs.includes('尾声卡播') &&
    videoJs.includes('V.checkStall = checkStall'), true);

  check('卡播看门狗运行时：进度前进不打扰，停滞先轻推、尾声推进到结尾', (() => {
    const v = CXP.video;
    const saved = {
      strong: v.strong, task: v.task, sawPlaying: v.sawPlaying, lastEndAt: v.lastEndAt,
      key: v.stallKey, time: v.stallTime, at: v.stallAt, tried: v.stallTried, last: v.stallLastAt
    };
    const fake = {
      currentTime: 498, duration: 503, paused: false, ended: false,
      readyState: 4, loop: false, currentSrc: 'test.mp4', play: () => Promise.resolve()
    };
    v.strong = true; v.task = true; v.sawPlaying = true; v.lastEndAt = 0;
    v.stallKey = ''; v.stallTime = 0; v.stallAt = 0; v.stallTried = 0; v.stallLastAt = 0;

    const init = v.checkStall(fake, 1000);            // 登记片源
    fake.currentTime = 499;
    const moving = v.checkStall(fake, 2000);          // 正常前进
    const before = v.checkStall(fake, 9000);          // 停滞未满 8 秒
    const recover = v.checkStall(fake, 11000);        // 第一次：轻推恢复
    fake.currentTime = 499;                           // 模拟轻推无效
    const tailSoon = v.checkStall(fake, 18000);       // 恢复动作冷却中
    const tail = v.checkStall(fake, 20000);           // 第二次：尾声收尾
    const atEnd = fake.currentTime >= 502.6;

    v.strong = saved.strong; v.task = saved.task; v.sawPlaying = saved.sawPlaying;
    v.lastEndAt = saved.lastEndAt;
    v.stallKey = saved.key; v.stallTime = saved.time; v.stallAt = saved.at;
    v.stallTried = saved.tried; v.stallLastAt = saved.last;
    return [init, moving, before, recover, tailSoon, tail, atEnd];
  })(), [false, false, false, true, false, true, true]);

  check('面板已移除「抓答案」与「批量采集」按钮',
    !panelJs.includes('cxp-collect') && !panelJs.includes('cxp-batch') &&
    !panelJs.includes('updateBatchLabel'), true);
}

/* ---------------- 浮窗日志精简 ---------------- */
{
  const panelJs = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel.js'), 'utf8');

  check('浮窗日志过滤例行噪声且警告/错误始终保留',
    panelJs.includes('PANEL_NOISE') &&
    panelJs.includes('isPanelNoise') &&
    panelJs.includes("line.level === 'info'") &&
    panelJs.includes('if (isPanelNoise(safeLine)) return;') &&
    panelJs.includes('收到配置更新，已热重载') &&
    panelJs.includes('CX Helper v'), true);

  check('日志精简只在面板侧生效（设置页日志看板仍收全量）',
    panelJs.includes('CXP.onLog((line) => P.push(line))') &&
    panelJs.includes('CXP.logs.slice(-20).forEach((line) => P.push(line))'), true);

  {
    const savedLogs = CXP.logs.slice();
    const savedQueue = (CXP._logQueue || []).slice();
    CXP.panel.lines.push({ t: 1, level: 'info', msg: 'test' });
    CXP.panel.pendingLogs.push({ t: 2, level: 'info', msg: 'test' });
    CXP.logs.push({ t: 3, level: 'info', msg: 'test' });
    if (CXP._logQueue) CXP._logQueue.push({ t: 4, level: 'info', msg: 'test' });
    CXP.panel.clearLogs();
    check('清理日志清空面板与当前页日志缓冲',
      [CXP.panel.lines.length, CXP.panel.pendingLogs.length, CXP.logs.length, (CXP._logQueue || []).length],
      [0, 0, 0, 0]);
    CXP.logs.push(...savedLogs);
    if (CXP._logQueue) CXP._logQueue.push(...savedQueue);
  }
}

/* ---------------- 本地题库与外部题库已移除 ---------------- */
{
  const root = path.join(ROOT, 'src');
  const walk = (dir, out = []) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) walk(p, out);
      else if (/\.(js|html)$/.test(name)) out.push(p);
    }
    return out;
  };
  const files = walk(root);
  const readAll = files.map((p) => fs.readFileSync(p, 'utf8')).join('\n');

  check('题库模块文件已删除',
    !fs.existsSync(path.join(root, 'content/core/bank.js')) &&
    !fs.existsSync(path.join(root, 'content/modules/collector.js')), true);

  check('源码中不再有题库/采集器调用点',
    ['CXP.bank', 'CXP.collector', 'cx_tiku_query', 'cx_bank', 'cx_conflicts']
      .every((k) => readAll.indexOf(k) < 0), true);

  check('manifest 不再加载题库与采集器脚本',
    manifest.content_scripts[0].js.every((f) => !/bank\.js|collector\.js/.test(f)), true);

  check('默认配置已移除 bank / tiku / fuzzyThreshold',
    !('bank' in sandbox.CX_DEFAULTS) && !('tiku' in sandbox.CX_DEFAULTS) &&
    !('fuzzyThreshold' in sandbox.CX_DEFAULTS) && !('collector' in sandbox.CX_DEFAULTS), true);

  const solverJs = fs.readFileSync(path.join(root, 'content/core/solver.js'), 'utf8');
  check('solver 只剩 AI 单通道',
    !solverJs.includes('CXP.bank') && !solverJs.includes('cx_tiku_query') &&
    solverJs.includes('cx_ai_answer'), true);

  const bgJs = fs.readFileSync(path.join(root, 'background.js'), 'utf8');
  check('后台已移除外部题库查询函数',
    !bgJs.includes('queryTiku') && !bgJs.includes('cx_tiku_query'), true);

  const popupJs = fs.readFileSync(path.join(root, 'popup/popup.js'), 'utf8');
  const popupHtml = fs.readFileSync(path.join(root, 'popup/popup.html'), 'utf8');
  check('设置页已移除外部题库区块与题库管理',
    !popupHtml.includes('tiku.') && !popupHtml.includes('外部题库接口') &&
    !popupJs.includes('bindTiku') && !popupJs.includes('bindBank') &&
    !popupJs.includes('renderConflicts'), true);

  check('AI 兜底成为唯一答题通道',
    sandbox.CXP.solver && sandbox.CXP.solver.stats &&
    !('bank' in sandbox.CXP.solver.stats) && !('tiku' in sandbox.CXP.solver.stats), true);
}

/* ---------------- 网络层提交响应观察（net-hook）---------------- */
{
  const hookPath = path.join(ROOT, 'src/content/core/net-hook.js');
  const hookSrc = fs.existsSync(hookPath) ? fs.readFileSync(hookPath, 'utf8') : '';
  const quizJs = fs.readFileSync(path.join(ROOT, 'src/content/modules/quiz.js'), 'utf8');
  const bootJs = fs.readFileSync(path.join(ROOT, 'src/content/boot.js'), 'utf8');
  const mainHook = (manifest.content_scripts || []).find((c) => c.world === 'MAIN');

  check('manifest 用 world:MAIN 在 document_start 注入 net-hook.js',
    !!mainHook && mainHook.run_at === 'document_start' && mainHook.all_frames === true &&
    (mainHook.js || []).some((f) => /net-hook\.js$/.test(f)), true);

  check('net-hook 同时包住 XHR 与 fetch 并识别提交接口',
    hookSrc.includes('XMLHttpRequest') && hookSrc.includes('fetch') &&
    hookSrc.includes('addStudentWork') && hookSrc.includes('__cxpNet'), true);

  check('boot 监听主世界消息并写入 CXP.netResult',
    bootJs.includes('d.__cxpNet !== 1') && bootJs.includes('CXP.netResult = d'), true);

  check('quiz 提交判定优先采信服务端真实响应',
    quizJs.includes('CXP.netResult = null') && quizJs.includes('takeNet') &&
    quizJs.includes('服务端真实响应') && quizJs.includes('Q.lastSubmitError'), true);

  /* 用最小假 window 跑一遍 net-hook：验证成功 / 被拒 / stuStatus=5 三种响应分类 */
  const makeHookWin = () => {
    const posted = [];
    function FakeXHR() { this.readyState = 0; this.status = 0; this.responseText = ''; this._ls = []; }
    FakeXHR.prototype.open = function (m, u) { this._url = u; };
    FakeXHR.prototype.send = function () {};
    FakeXHR.prototype.addEventListener = function (t, fn) { this._ls.push({ t, fn }); };
    FakeXHR.prototype._finish = function (text, status) {
      this.readyState = 4; this.status = status; this.responseText = text;
      this._ls.forEach((x) => { if (x.t === 'readystatechange') x.fn.call(this); });
    };
    const win = {
      XMLHttpRequest: FakeXHR,
      postMessage: (m) => posted.push(m)
    };
    win.window = win;
    return { win, posted, FakeXHR };
  };
  const runHook = (win) => vm.runInNewContext(hookSrc, { window: win, unsafeWindow: win });

  {
    const { win, posted, FakeXHR } = makeHookWin();
    runHook(win);

    const x = new FakeXHR();
    x.open('POST', 'https://mooc1.chaoxing.com/mooc-ans/work/addStudentWorkNewWeb?_classId=1');
    x.send();
    x._finish('{"msg":"success!","stuStatus":4,"backUrl":"","url":"/mooc-ans/api/work?x=1","status":true}', 200);
    const r = posted[0] || {};
    check('net-hook: status=true/stuStatus=4 判为成功',
      [posted.length, r.ok, r.pending, r.stuStatus], [1, true, false, 4]);

    const y = new FakeXHR();
    y.open('POST', 'https://mooc1.chaoxing.com/mooc-ans/work/addStudentWorkNewWeb?_classId=1');
    y.send();
    y._finish('{"status":false,"msg":"请完成所有题目"}', 200);
    const r2 = posted[1] || {};
    check('net-hook: status=false 判为被拒并带出原因',
      [r2.ok, r2.msg, r2.rateLimited], [false, '请完成所有题目', false]);

    const z = new FakeXHR();
    z.open('POST', 'https://mooc1.chaoxing.com/mooc-ans/work/addStudentWorkNewWeb?_classId=1');
    z.send();
    z._finish('{"status":true,"stuStatus":5,"msg":"success!","url":"/x"}', 200);
    const r3 = posted[2] || {};
    check('net-hook: stuStatus=5 标为待确认（pending）', [r3.ok, r3.pending], [true, true]);

    const other = new FakeXHR();
    other.open('POST', 'https://mooc1.chaoxing.com/mooc-ans/other/query');
    other.send();
    other._finish('{"status":true}', 200);
    check('net-hook: 非提交接口不拦截', posted.length, 3);
  }
}

/* ---------------- 后台保活（keepalive）---------------- */
{
  const kaPath = path.join(ROOT, 'src/content/core/keepalive.js');
  const kaSrc = fs.existsSync(kaPath) ? fs.readFileSync(kaPath, 'utf8') : '';
  const mainHook = (manifest.content_scripts || []).find((c) => c.world === 'MAIN');

  check('manifest 用 world:MAIN 在 document_start 同时注入 keepalive.js',
    !!mainHook && mainHook.run_at === 'document_start' && mainHook.all_frames === true &&
    (mainHook.js || []).some((f) => /keepalive\.js$/.test(f)), true);

  check('keepalive 静态包含可见性伪装、事件拦截与低音量音频保活',
    kaSrc.includes('visibilityState') && kaSrc.includes('visibilitychange') &&
    kaSrc.includes('stopImmediatePropagation') && kaSrc.includes('AudioContext') &&
    kaSrc.includes('data-cxp-keepalive'), true);

  /* 运行时：最小假 window 跑 keepalive，验证 getter / 事件拦截 / 手势后音频启动 */
  const listeners = [];
  const attrs = {};
  const fakeDoc = {
    documentElement: { setAttribute: (k, v) => { attrs[k] = v; } },
    readyState: 'complete',
    hasFocus: () => false
  };
  let audioResumed = 0;
  function FakeAC() {
    this.state = 'suspended';
    this.destination = {};
    this.createOscillator = () => ({ type: '', frequency: { value: 0 }, connect() {}, start() {} });
    this.createGain = () => ({ gain: { value: 0 }, connect() {} });
    this.resume = () => { audioResumed++; this.state = 'running'; return Promise.resolve(); };
  }
  const kaWin = {
    document: fakeDoc,
    addEventListener: (t, fn, cap) => listeners.push({ t, fn, cap }),
    setInterval: () => 0,
    AudioContext: FakeAC
  };
  kaWin.window = kaWin;
  kaWin.top = kaWin;
  vm.runInNewContext(kaSrc, { window: kaWin, unsafeWindow: kaWin });

  const kaHidden = fakeDoc.hidden;
  const kaVis = fakeDoc.visibilityState;
  const kaFocus = fakeDoc.hasFocus();

  let stopped = 0;
  const visListeners = listeners.filter((x) => x.t === 'visibilitychange');
  visListeners.forEach((x) => x.fn({ stopImmediatePropagation: () => stopped++, stopPropagation: () => {} }));
  const kaBlocked = visListeners.length > 0 && stopped > 0;

  const click = listeners.find((x) => x.t === 'click');
  if (click) click.fn();

  check('keepalive 运行时：页面永远认为可见且 visibilitychange 被拦截',
    [kaHidden, kaVis, kaFocus, kaBlocked], [false, 'visible', true, true]);

  check('keepalive 运行时：首次用户手势后启动保活音频并标记 audio',
    [audioResumed > 0, attrs['data-cxp-keepalive']], [true, 'audio']);

  /* 子 frame：只伪装可见性，不创建音频（避免多层 iframe 叠加 AudioContext） */
  {
    const subListeners = [];
    const subAttrs = {};
    const subDoc = {
      documentElement: { setAttribute: (k, v) => { subAttrs[k] = v; } },
      readyState: 'complete',
      hasFocus: () => false
    };
    let subResumed = 0;
    function SubAC() {
      this.state = 'suspended';
      this.destination = {};
      this.createOscillator = () => ({ type: '', frequency: { value: 0 }, connect() {}, start() {} });
      this.createGain = () => ({ gain: { value: 0 }, connect() {} });
      this.resume = () => { subResumed++; this.state = 'running'; return Promise.resolve(); };
    }
    const subWin = {
      document: subDoc,
      top: {},
      addEventListener: (t, fn) => subListeners.push({ t, fn }),
      setInterval: () => 0,
      AudioContext: SubAC
    };
    subWin.window = subWin;
    vm.runInNewContext(kaSrc, { window: subWin, unsafeWindow: subWin });
    const subClick = subListeners.find((x) => x.t === 'click');
    if (subClick) subClick.fn();
    check('keepalive 子 frame 只做可见性伪装、不创建音频',
      [subDoc.hidden, subDoc.visibilityState, subResumed, subAttrs['data-cxp-keepalive']],
      [false, 'visible', 0, 'child']);
  }
}

/* ---------------- Shadow DOM 面板隔离 + 页面结构快照 ---------------- */
{
  const panelJs = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel.js'), 'utf8');
  const panelCss = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel.css'), 'utf8');
  const panelCssJs = fs.readFileSync(path.join(ROOT, 'src/content/ui/panel-css.js'), 'utf8');
  const popupHtml = fs.readFileSync(path.join(ROOT, 'src/popup/popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(ROOT, 'src/popup/popup.js'), 'utf8');
  const bootJs = fs.readFileSync(path.join(ROOT, 'src/content/boot.js'), 'utf8');

  check('面板挂到 Shadow DOM 并注入 PANEL_CSS',
    panelJs.includes('attachShadow') && panelJs.includes("mode: 'open'") &&
    panelJs.includes('CXP.PANEL_CSS') && panelJs.includes('styleEl.textContent = CXP.PANEL_CSS'), true);

  check('panel.css 改为 Shadow DOM 选择器（:host，不再依赖 document 级 #cxp-panel）',
    panelCss.includes(':host {') && panelCss.includes(':host(.cxp-paused)') &&
    panelCss.includes(':host(.min)') &&
    !/#cxp-panel[\s.{]/i.test(panelCss.replace(/\/\*[\s\S]*?\*\//g, '')), true);

  check('manifest 不再 document 级注入 panel.css 且加载 panel-css.js',
    !(manifest.content_scripts[0].css || []).some((f) => /panel\.css$/.test(f)) &&
    manifest.content_scripts[0].js.some((f) => /ui\/panel-css\.js$/.test(f)), true);

  check('面板样式字符串与 panel.css 同步',
    panelCssJs.includes('CXP.PANEL_CSS = ') &&
    panelCssJs.includes(JSON.stringify(panelCss.replace(/\r\n/g, '\n').trim() + '\n')), true);

  check('inPanel 能穿透 Shadow DOM 找到面板宿主', (() => {
    const host = { id: 'cxp-panel', closest: (s) => (s === '#cxp-panel' ? host : null), getRootNode: () => ({}) };
    const inner = { closest: () => null, getRootNode: () => ({ host: host }) };
    return CXP.inPanel(inner) === true && CXP.inPanel({ closest: () => null, getRootNode: () => ({}) }) === false;
  })(), true);

  check('面板底栏提供「排除故障 / 设置」按钮并调用 CXP.snapshot.download',
    (() => {
      const footAt = panelJs.indexOf('class="cxp-foot"');
      const autoAt = panelJs.indexOf('id="cxp-auto"');
      const openAt = panelJs.indexOf('id="cxp-open"');
      const snapAt = panelJs.indexOf('id="cxp-snap"');
      return footAt >= 0 && autoAt > footAt && openAt > footAt && snapAt > footAt &&
        panelJs.includes('CXP.snapshot.download');
    })(), true);

  check('「排除故障」改为一键诊断报告：显示结论/建议/证据并按需导出快照',
    panelJs.includes('id="cxp-diag"') &&
    panelJs.includes('P.diagnose = diagnose') &&
    panelJs.includes('showDiagnosis();') &&
    panelJs.includes('cxp-diag-export') &&
    panelJs.includes('CXP.snapshot.download') &&
    panelCss.includes('.cxp-diag-finding') &&
    panelCssJs.includes('.cxp-diag-finding'), true);

  check('面板底栏已移除「立即答题」按钮',
    !panelJs.includes('id="cxp-solve"') && !panelJs.includes("cmd: 'solve'"), true);

  check('浮窗提供 AI 答题运行指示（头栏脉冲灯 + 状态行 + 底栏扫光）',
    panelJs.includes('cxp-ai-lamp') && panelJs.includes('cxp-ai-running') &&
    panelJs.includes('⚡ AI 答题中') && panelJs.includes('cxp-ai-busy') &&
    panelCss.includes(':host(.cxp-ai-running)') && panelCss.includes('@keyframes cxp-pulse') &&
    panelCss.includes('@keyframes cxp-sweep'), true);

  check('浮窗底栏提供「清理日志」按钮并整行排布',
    panelJs.includes('id="cxp-clear"') && panelJs.includes('P.clearLogs()') &&
    panelCss.includes('#cxp-clear'), true);

  check('面板已移除「立即提交 / 扫描本页」按钮及对应点击处理',
    !panelJs.includes('id="cxp-submit"') && !panelJs.includes('id="cxp-scan"') &&
    !panelJs.includes("cmd: 'submit'") && !panelJs.includes("cmd: 'scan'"), true);

  check('snapshot 模块提供 collect / download 且脱敏',
    typeof CXP.snapshot === 'object' && typeof CXP.snapshot.collect === 'function' &&
    typeof CXP.snapshot.download === 'function' &&
    CXP.snapshot.redact('Authorization: Bearer abcdef12345678 sk-1234567890abcdef token=abcdef123').includes('***') &&
    !CXP.snapshot.redact('Bearer abcdef12345678').includes('abcdef12345678'), true);

  const snap = CXP.snapshot.collect();
  check('snapshot.collect 产出页面/框架/选择器/DOM/状态/配置/日志',
    snap.tool === 'cx-helper' && !!snap.version && typeof snap.page.href === 'string' &&
    Array.isArray(snap.frames) && snap.frames.length >= 1 &&
    Array.isArray(snap.dom) && typeof snap.selectors === 'object' &&
    !!snap.state && !!snap.state.quiz && !!snap.cfg && Array.isArray(snap.logs), true);

  check('snapshot 不含明文 apiKey 且配置里保留 hasKey 布尔',
    (() => {
      sandbox.CXP.cfg = sandbox.CXP.cfg || {};
      const orig = sandbox.CXP.cfg.ai;
      sandbox.CXP.cfg.ai = Object.assign({}, orig, { apiKey: 'sk-test-1234567890', hasKey: true });
      const s = CXP.snapshot.collect();
      sandbox.CXP.cfg.ai = orig;
      return s.cfg.ai.apiKey === '' && s.cfg.ai.hasKey === true &&
        !JSON.stringify(s).includes('sk-test-1234567890');
    })(), true);

  check('设置页提供页面快照按钮并经 cx_snapshot 拉取当前页',
    popupHtml.includes('id="logSnapshot"') && popupJs.includes("type: 'cx_snapshot'") &&
    popupJs.includes('cx-snapshot-') && bootJs.includes("msg.type === 'cx_snapshot'"), true);
}

/* ---------------- 汇总 ---------------- */
const okCount = results.filter((r) => r.ok).length;
console.log('\n──── 结果 ────');
console.log('模块加载：' + (files.length - failed) + '/' + files.length);
console.log('断言通过：' + okCount + '/' + results.length);
process.exit(failed || okCount !== results.length ? 1 : 0);
