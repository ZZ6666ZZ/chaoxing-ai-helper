/* CX Helper · 视频模块：接管 <video>、自动播放/静音/倍速/续播、弹窗题作答、结束切章 */
(() => {
  const CXP = window.CXP;
  if (CXP.__videoReady) return;
  CXP.__videoReady = true;

  /* 只在"像任务点播放器"的地方接管；泛型 <video>/<audio> 只做播放控制，不触发切章 */
  const STRONG_VIDEO_SELECTORS = [
    'video#video_html5_api',
    'video.vjs-tech',
    '#video video',
    '.video-js video',
    '.ans-video video',
    '.ans-videoquiz video',
    '#videoContainer video',
    '.videoArea video',
    /* 学习通音频任务点用 Video.js 的 <audio>（如 ananas/modules/audio/index_new.html） */
    'audio#audio_html5_api',
    'audio.vjs-tech',
    '.video-js audio',
    '.audio-js audio',
    '#audio audio'
  ];

  /* 学习通把课件投屏、屏幕共享放在独立子域，这些窗口里的 <video> 不是任务点 */
  const AUX_FRAME = /(^|\.)pan-yz\.chaoxing\.com$|(^|\.)pan-yz\.com$|screenshot|screen-?shot|m-screen|screen-share/i;

  const isAuxFrame = () => {
    try {
      const host = location.host || '';
      const path = location.pathname || '';
      return AUX_FRAME.test(host) || /m-screen|screen-?shot|screenshot/i.test(path);
    } catch (_) {
      return false;
    }
  };

  const PLAY_SELECTORS = [
    '.vjs-big-play-button',
    'button.vjs-play-control',
    '.vjs-play-control',
    '.ans-video-play',
    '.playButton',
    '#video .play-btn'
  ];

  const QUIZ_SELECTORS = [
    '.ans-videoquiz',
    '#ans-videoquiz',
    '.videoquiz',
    '#videoquiz',
    '.ans-videoquiz-box'
  ];

  const V = (CXP.video = {
    /* 多视频页面：每帧唯一 id，由顶层裁定当前唯一可驱动的活跃视频 */
    id: 'v' + Math.random().toString(36).slice(2, 10),
    leaseOwner: '',
    leaseAt: 0,
    yieldUntil: 0,
    pauseRetryAt: 0,
    el: null,
    strong: false,
    task: false,
    sawPlaying: false,
    skipKey: '',
    auxLogged: false,
    busy: false,
    pausedByUs: false,
    lastEndAt: 0,
    lastReport: 0,
    solved: 0,
    missed: 0,
    /* 卡播看门狗：记录上一次前进的进度与首次停滞时间 */
    stallKey: '',
    stallTime: 0,
    stallAt: 0,
    stallTried: 0,
    stallLastAt: 0
  });

  /* ---------------- 元素发现 ---------------- */
  /**
   * @returns {{el: HTMLVideoElement, strong: boolean}|null}
   * strong=true 表示命中任务点播放器的特征选择器，只有这种视频播完才允许切章。
   */
  /* ---------------- 任务点视频判定 ---------------- */
  /* 任务点区域的特征：图标容器，或附近文案里的"任务点/观看时长/完成条件" */
  const TASK_MARKERS = '.ans-job-icon, .ans-attach-ct, .ans-job, [class*="taskpoint"], [class*="task-point"], [class*="jobIcon"]';
  const TASK_TEXT = /任务点|观看时长|完成条件/;

  const nearTaskMarker = (el) => {
    const markers = CXP.qa(TASK_MARKERS);
    for (let i = 0; i < markers.length; i++) {
      const box = markers[i].closest('.ans-attach-ct, .ans-job, li, section') || markers[i].parentElement;
      if (box && box.contains && box.contains(el)) return true;
    }

    let node = el.parentElement;
    for (let depth = 0; depth < 6 && node; depth++) {
      const text = CXP.text(node);
      if (text && text.length < 400 && TASK_TEXT.test(text)) return true;
      node = node.parentElement;
    }
    return false;
  };

  /** 整页有没有任务点线索：没有就退化为"第一个强匹配"，避免误伤旧版页面 */
  const documentHasTaskMarkers = () => {
    if (CXP.qa(TASK_MARKERS).length) return true;
    const body = CXP.text(document.body).slice(0, 4000);
    return TASK_TEXT.test(body);
  };

  const classify = (el, strong) => {
    if (!strong) return false;
    if (nearTaskMarker(el)) return true;
    // 页面根本没有任务点标记时保持旧行为
    return !documentHasTaskMarkers();
  };

  /** 在全部强匹配里挑一个"任务点视频" */
  const findTaskVideo = () => {
    for (let i = 0; i < STRONG_VIDEO_SELECTORS.length; i++) {
      const list = CXP.qa(STRONG_VIDEO_SELECTORS[i]).filter(Boolean);
      for (let j = 0; j < list.length; j++) {
        const v = list[j];
        if (!(v.readyState > 0 || v.currentSrc || v.src)) continue;
        if (classify(v, true)) return v;
      }
    }
    return null;
  };

  const firstStrong = () => {
    for (let i = 0; i < STRONG_VIDEO_SELECTORS.length; i++) {
      const list = CXP.qa(STRONG_VIDEO_SELECTORS[i]).filter(Boolean);
      if (!list.length) continue;
      return list.find((v) => v.readyState > 0 || v.currentSrc || v.src) || list[0];
    }
    return null;
  };

  const onlyTask = () => !(CXP.cfg.video && CXP.cfg.video.onlyTaskPoint === false);

  /**
   * @returns {{el: HTMLVideoElement, strong: boolean, task: boolean}|null}
   * 粘性：选定后只要还挂在 DOM 上就不换，避免页面里两个播放器来回抢；
   * 但若当前锁定的不是任务点视频、而页面里确实有任务点视频，则切过去。
   */
  const findVideo = () => {
    const current = V.el;

    if (current && current.isConnected) {
      if (!V.task && onlyTask()) {
        const better = findTaskVideo();
        if (better && better !== current) return { el: better, strong: true, task: true };
      }
      return { el: current, strong: V.strong, task: V.task };
    }

    if (onlyTask()) {
      const taskVideo = findTaskVideo();
      if (taskVideo) return { el: taskVideo, strong: true, task: true };
    }

    const strong = firstStrong();
    if (strong) return { el: strong, strong: true, task: classify(strong, true) };

    const loose = CXP.qa('video, audio').filter((v) => v && (v.readyState > 0 || v.currentSrc || v.src));
    if (loose.length) return { el: loose[0], strong: false, task: false };

    const any = CXP.qa('video, audio');
    const withSrc = any.find((v) => v && (v.currentSrc || v.src));
    return (withSrc || any[0]) ? { el: withSrc || any[0], strong: false, task: false } : null;
  };

  /** 只有任务点视频、够长、非循环播放，才允许"播完切下一节" */
  const canNavigate = (v) => {
    if (!V.strong) return false;
    if (CXP.cfg.video && CXP.cfg.video.onlyTaskPoint !== false && !V.task) return false;
    // 关键：必须真的在这里播放过。避免"进入已完成的章节 → 视频停在结尾 → 立刻又跳下一节"的连锁
    if (!V.sawPlaying) return false;
    try { if (v.loop) return false; } catch (_) {}
    const minSeconds = Number((CXP.cfg.video && CXP.cfg.video.minTaskDurationSec) || 10);
    return (Number(v.duration) || 0) >= minSeconds;
  };

  /* 自身 iframe 链在顶层是否可见：隐藏的任务点容器不该抢播放 */
  const isSelfVisible = () => {
    let win = window;
    for (let i = 0; i < 6 && win && win !== win.top; i++) {
      let fe = null;
      try { fe = win.frameElement; } catch (_) { return false; }
      if (!fe || !CXP.isVisible(fe)) return false;
      win = win.parent;
    }
    return true;
  };

  /* ---------------- 同章多视频任务点排序 ----------------
     学习通把多个视频作为并列的 .ans-attach-ct 任务点块放在同一个 cards 帧里，
     每个视频 iframe 与 cards 同源，可以用 window.frameElement 找到自己所属的块。
     这里确定「本帧是不是当前第一个未完成的视频任务点」：只有它才能驱动播放，
     已完成或排在后面的帧一律不抢，从根本上避免 8 个视频同时开播 / 来回跳。 */
  const ownTaskBlock = () => {
    try {
      const fe = window.frameElement;
      if (!fe || !fe.closest) return null;
      return fe.closest('.ans-attach-ct, .ans-job');
    } catch (_) {
      return null;
    }
  };

  /* 顶层目录的「本章未完成任务点数」（同源跨帧读取，读不到返回 null）。
     学习通有时会在视频尚未播完（例如 86%）时提前给 .ans-attach-ct 挂 ans-job-finished，
     但目录计数要等视频播完并经服务端确认后才清零。若只信 finished 类名，扩展会立刻
     暂停视频、交出租约，导致任务点永远完不成、目录始终显示未完成、永不切下一节。 */
  const catalogUnfinishedCount = () => {
    try {
      const topDoc = window.top && window.top.document;
      if (!topDoc || !topDoc.querySelector) return null;
      const active = topDoc.querySelector('.posCatalog_active, .posCatalog_select.active');
      if (!active) return null;
      const cnt = active.querySelector('.jobUnfinishCount');
      if (!cnt) return null;
      const n = Number(cnt.value);
      return Number.isFinite(n) ? n : null;
    } catch (_) {
      return null;
    }
  };

  /* 块内视频是否还没播到结尾（仅用于目录仍报未完成任务点时的兜底）。
     视频刚切进来时尚未加载（duration 为 NaN）也不能当已完成，否则 canDrive 一直
     拒绝调用 play()，视频永远不开始加载，形成新的死锁。 */
  const blockVideoUnfinished = (b) => {
    try {
      const f = b && b.querySelector && b.querySelector('iframe');
      if (!f || !/modules\/(video|audio)/i.test(f.getAttribute('src') || '')) return false;
      let doc = null;
      try { doc = f.contentDocument; } catch (_) {}
      const v = (doc && doc.querySelector && doc.querySelector('video, audio')) ||
        (b.querySelector && b.querySelector('video, audio'));
      if (!v) return true;
      if (v.ended) return false;
      if (!Number(v.duration)) return true;
      return Number(v.currentTime) < Number(v.duration) - 0.6;
    } catch (_) {
      return false;
    }
  };

  /* 只看学习通真正维护的完成类名；图标上的 aria-label/文案在未完成块上也可能写着「任务点已完成」，不能作为依据 */
  const blockFinished = (b) => {
    if (!b) return false;
    try {
      const fin = (b.classList && b.classList.contains('ans-job-finished')) ||
        !!(b.querySelector && b.querySelector('.ans-job-finished'));
      if (!fin) return false;
      // 目录仍报有未完成任务点、块内视频却还没播完 → 平台提前标了完成，不能当真
      if (catalogUnfinishedCount() > 0 && blockVideoUnfinished(b)) return false;
      return true;
    } catch (_) {
      return false;
    }
  };

  /**
   * @returns {{known: boolean, done: boolean, active: boolean, index: number, first: number, total: number}}
   * known=false 表示当前帧不在任务点块里（旧版页面/顶层直嵌视频），退化为租约仲裁的旧行为
   */
  const videoRole = () => {
    const own = ownTaskBlock();
    if (!own) return { known: false, done: false, active: true, index: -1, first: -1, total: 0 };
    try {
      const doc = own.ownerDocument || document;
      const all = Array.prototype.slice.call(doc.querySelectorAll('.ans-attach-ct, .ans-job')).filter((b) => {
        if (b === own) return true;
        if (/video/i.test(String(b.className || ''))) return true;
        const f = b.querySelector && b.querySelector('iframe');
        return !!(f && /modules\/video/i.test(f.getAttribute('src') || ''));
      });
      const index = all.indexOf(own);
      let first = -1;
      for (let i = 0; i < all.length; i++) {
        if (!blockFinished(all[i])) { first = i; break; }
      }
      const done = blockFinished(own);
      return { known: true, done: done, active: !done && index === first, index: index, first: first, total: all.length };
    } catch (_) {
      return { known: false, done: false, active: true, index: -1, first: -1, total: 0 };
    }
  };

  const isDesignatedVideo = () => {
    const r = videoRole();
    return !r.known || r.active;
  };

  /* 顶层租约：只有当前活跃帧能驱动播放；租约超时（owner 停报 15s）后可重新竞争 */
  const hasLease = () => {
    if (!V.leaseOwner) return true;
    if (V.leaseOwner === V.id) return true;
    return Date.now() - V.leaseAt > 15000;
  };

  V.setLease = (owner) => {
    const next = owner || '';
    /* 同一 owner 的周期性心跳广播也要刷新时间，否则 15 秒后各帧都会误以为租约过期 */
    if (next === V.leaseOwner) { V.leaseAt = Date.now(); return; }
    V.leaseOwner = next;
    V.leaseAt = Date.now();
    if (next && next !== V.id && V.el && !V.el.paused) {
      try { V.el.pause(); } catch (_) {}
    }
  };

  /** 主动交出播放租约（视频播完/非当前任务点时调用，让下一个视频立即接棒） */
  const releaseLease = () => {
    if (V.leaseOwner !== V.id) return;
    try { CXP.toTop({ type: 'video_claim', op: 'release', id: V.id }); } catch (_) {}
    V.leaseOwner = '';
    V.leaseAt = 0;
  };

  /** 是否允许驱动播放（播放/倍速）。非任务点、隐藏帧、非活跃帧、非当前应播视频只做静音，不抢焦点 */
  const canDrive = () => {
    if (CXP.cfg && CXP.cfg.paused) return false;   // 自动化已关闭：绝不自动续播
    if (!isSelfVisible()) return false;
    if (!isDesignatedVideo()) return false;
    if (!hasLease()) return false;
    if (V.yieldUntil && Date.now() < V.yieldUntil) return false;
    if (CXP.cfg.video && CXP.cfg.video.onlyTaskPoint === false) return true;
    return V.task === true;
  };

  const RESULT_TEXT = /(回答正确|回答错误|你的答案|正确答案\s*[:：])/;

  const quizKey = (box) => CXP.norm(CXP.text(box)).slice(0, 80);

  const markSolved = (box) => {
    box.__cxpKey = quizKey(box);
    box.__cxpAt = Date.now();
  };

  const findQuizBox = () => {
    for (let i = 0; i < QUIZ_SELECTORS.length; i++) {
      const list = CXP.qa(QUIZ_SELECTORS[i]);
      for (let j = 0; j < list.length; j++) {
        const box = list[j];
        if (!CXP.isVisible(box)) continue;

        const hasInput = CXP.qa('input[type=radio],input[type=checkbox]', box).length > 0;
        const hasOpts = CXP.qa('.ans-videoquiz-opt, .ans-videoquiz-opt-con li', box).length >= 2;
        if (!hasInput && !hasOpts) continue;

        // 已出结果的回显框不再作答
        if (RESULT_TEXT.test(CXP.text(box))) continue;

        // 同一道题刚答过（节点被复用的情况）跳过，换题则重新作答
        if (box.__cxpKey === quizKey(box) && Date.now() - (box.__cxpAt || 0) < 25000) continue;

        return box;
      }
    }
    return null;
  };

  /* ---------------- 播放控制 ---------------- */
  const play = async (v) => {
    try {
      await v.play();
      if (!v.paused) return true;
    } catch (_) {}

    const btn = PLAY_SELECTORS.reduce((found, sel) => {
      if (found) return found;
      return CXP.qa(sel).find((el) => !CXP.inPanel(el) && CXP.isVisible(el)) || null;
    }, null);
    if (btn) {
      btn.click();
      CXP.log('点击播放按钮');
      return true;
    }
    try { v.click(); } catch (_) {}
    return false;
  };

  const apply = (v) => {
    const cfg = CXP.cfg.video;

    // 静音对所有视频都做：避免两个播放器同时出声
    if (cfg.muted && !v.muted) {
      try { v.muted = true; } catch (_) {}
    }

    // 倍速与跳片头只对任务点视频生效。
    // 页面上常有第二个播放器（PPT 课件/投屏），改它的速率会跟平台抢焦点。
    if (!canDrive()) return;

    const rate = Number(cfg.speed) || 1;
    if (Math.abs((v.playbackRate || 1) - rate) > 0.01) {
      try { v.playbackRate = rate; } catch (_) {}
    }

    const skip = Number(cfg.skipIntroSec) || 0;
    if (skip > 0 && v.currentTime > 0 && v.currentTime < skip - 1 && v.duration > skip + 5) {
      // 每个视频只跳一次片头：反复 seek 会让播放进度来回蹦
      const key = (v.currentSrc || v.src || '') + '|' + skip;
      if (V.skipKey !== key) {
        V.skipKey = key;
        try { v.currentTime = skip; } catch (_) {}
      }
    }
  };

  /* ---------------- 弹窗题 ---------------- */
  const readQuizOptions = (box) => {
    let nodes = CXP.qa('.ans-videoquiz-opt', box);
    if (!nodes.length) {
      nodes = CXP.qa('.ans-videoquiz-opt-con > li, ul > li', box).filter((el) => CXP.text(el));
    }
    return nodes.map((el, i) => {
      const input = el.querySelector('input[type=radio],input[type=checkbox]');
      const numEl = el.querySelector('.ans-videoquiz-opt-num, .num_option, i, em');
      const numText = CXP.text(numEl);
      const m = numText.match(/^([A-Ha-h])/);
      const letter = (m ? m[1] : String.fromCharCode(65 + i)).toUpperCase();
      return { el, input, letter, text: CXP.text(el) };
    });
  };

  const clickOption = (opt) => {
    try {
      if (opt.input) {
        if (!opt.input.checked) {
          opt.input.click();
          opt.input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      } else {
        opt.el.click();
      }
    } catch (_) {}
  };

  const submitQuiz = (box) => {
    const byClass = CXP.pickVisible(
      ['.ans-videoquiz-submit', '.ans-videoquiz-btn', '.ans-videoquiz-opt-submit', '.ans-videoquiz-btncon'],
      box
    );
    if (byClass) { byClass.click(); return true; }

    const byText = CXP.qa('button, a, div, span, input[type=button]', box).filter(
      (el) => CXP.isVisible(el) && /^(确定|提交|确认|我知道了|继续学习)$/.test(CXP.text(el))
    );
    if (byText.length) { byText[0].click(); return true; }
    return false;
  };

  const stripOptLetter = (t) => String(t || '').replace(/^\s*[A-Ha-h]\s*[、.．)）:：]?\s*/, '');
  const JUDGE_OPT_FALSE_RE = /不正确|不对|错误|错|否|×|\b(?:FALSE|WRONG|NO|F|X)\b/i;
  const JUDGE_OPT_TRUE_RE = /正确|对|是|√|\b(?:TRUE|RIGHT|YES|T)\b/i;

  const matchOptText = (opts, rawPart) => {
    const target = CXP.norm(rawPart);
    if (!target) return null;
    let hit = opts.find((o) => CXP.norm(stripOptLetter(o.text)) === target);
    if (!hit && target.length >= 2) {
      hit = opts.find((o) => {
        const t = CXP.norm(stripOptLetter(o.text));
        return t && t.length >= 2 && (t.indexOf(target) >= 0 || target.indexOf(t) >= 0);
      });
    }
    return hit || null;
  };

  const pickByAnswer = (opts, answer, type) => {
    const raw = String(answer == null ? '' : answer).trim();
    if (!raw || !opts || !opts.length) return [];

    // 1) 纯选项字母
    const compact = raw.toUpperCase().replace(/[\s,，、;；|｜]+/g, '');
    if (/^[A-H]{1,8}$/.test(compact)) {
      return compact.split('').map((ch) => opts.find((o) => o.letter === ch)).filter(Boolean);
    }

    // 2) 判断题语义
    const JUDGE_TRUE = ['对', '正确', '是', '√', 'T', 'TRUE', 'Y', 'YES', 'RIGHT'];
    const JUDGE_FALSE = ['错', '错误', '否', '×', 'X', 'F', 'FALSE', 'N', 'NO', 'WRONG'];
    const up = raw.toUpperCase();
    if (type === '判断' || JUDGE_TRUE.indexOf(up) >= 0 || JUDGE_FALSE.indexOf(up) >= 0) {
      const wantTrue = JUDGE_TRUE.indexOf(up) >= 0 || /^(对|正确|是|√)$/.test(raw);
      const hit = opts.find((o) => {
        const clean = stripOptLetter(o.text).trim();
        if (JUDGE_OPT_FALSE_RE.test(clean)) return !wantTrue;
        if (JUDGE_OPT_TRUE_RE.test(clean)) return wantTrue;
        return false;
      });
      if (hit) return [hit];
      // 兜底：第一个选项为“对”，第二个为“错”
      return opts.length ? [opts[wantTrue ? 0 : Math.min(1, opts.length - 1)]] : [];
    }

    // 3) 文本匹配（支持多选分隔文本）
    const fullTarget = CXP.norm(raw);
    if (!fullTarget) return [];
    const exact = opts.find((o) => CXP.norm(stripOptLetter(o.text)) === fullTarget);
    if (exact) return [exact];

    const parts = raw.split(/[|｜#＃、,，;；\n]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      const matched = [];
      parts.forEach((part) => {
        const hit = matchOptText(opts, part);
        if (hit && matched.indexOf(hit) < 0) matched.push(hit);
      });
      if (matched.length) return matched;
    }

    const single = matchOptText(opts, raw);
    return single ? [single] : [];
  };

  const answerQuiz = async (box) => {
    const titleEl = CXP.q('.ans-videoquiz-title, .ans-videoquiz-question, .videoquiz-title, h3, .title', box);
    const question = CXP.text(titleEl) || CXP.text(box).slice(0, 200);
    const opts = readQuizOptions(box);
    const isMulti = CXP.qa('input[type=checkbox]', box).length > 0;
    const isJudge = !isMulti && opts.length === 2 &&
      opts.every((o) => /^(?:对|错|正确|错误|是|否|√|×|true|false)$/i.test(stripOptLetter(o.text).trim()));
    const type = isMulti ? '多选' : (isJudge ? '判断' : '单选');

    CXP.log('视频弹窗题(' + type + ')：' + question.slice(0, 46) + (question.length > 46 ? '…' : ''));

    let answer = '';
    const packed = {
      question: question,
      kind: type,
      course: CXP.courseName ? CXP.courseName() : '',
      options: opts.map((o) => o.letter + '. ' + o.text)
    };

    const solved = await CXP.solver.solveSingle(packed);
    if (solved && solved.answer) {
      answer = solved.answer;
      CXP.log(solved.source + ' 命中：' + answer + (solved.score ? '（' + Math.round(solved.score * 100) + '%）' : ''));
    }

    if (!answer && CXP.cfg.video.guessOnMiss && opts.length) {
      const pick = opts[Math.floor(Math.random() * opts.length)];
      answer = pick.letter;
      V.missed++;
      CXP.log('AI 未作答，盲猜 ' + answer, 'warn');
    }

    if (!answer) {
      CXP.log('无可用答案，跳过并继续播放', 'warn');
      markSolved(box);
      const v0 = V.el;
      if (v0 && v0.paused) play(v0);
      return false;
    }

    const picked = pickByAnswer(opts, answer, type);
    if (!picked.length) {
      CXP.log('弹窗题答案「' + answer + '」无法匹配任何选项，已跳过', 'warn');
      markSolved(box);
      return false;
    }
    picked.forEach(clickOption);
    await CXP.sleep(350);
    submitQuiz(box);
    markSolved(box);
    V.solved++;
    CXP.log('弹窗题已提交：' + picked.map((o) => o.letter).join(''));

    await CXP.sleep(1200);
    const v = V.el;
    if (v && v.paused) play(v);
    return true;
  };

  /* ---------------- 状态上报 / 完成切换 ---------------- */
  const report = (v) => {
    const now = Date.now();
    if (now - V.lastReport < 900) return;
    V.lastReport = now;
    const payload = {
      time: v.currentTime || 0,
      dur: v.duration || 0,
      rate: v.playbackRate || 1,
      paused: !!v.paused,
      muted: !!v.muted
    };
    CXP.status.video = payload;
    CXP.toTop({ type: 'status', key: 'video', value: payload });
    if (!v.paused && (!V.yieldUntil || Date.now() >= V.yieldUntil) && isDesignatedVideo()) {
      CXP.toTop({ type: 'video_claim', op: 'playing', id: V.id });
    }
  };

  const requestNextChapter = (reason) => {
    if (window.top === window) {
      if (CXP.nav) CXP.nav.goNext(reason, { task: true });
    } else {
      CXP.toTop({ type: 'cmd', cmd: 'next', reason: reason, task: true });
    }
  };

  /* 视频停在结尾时 tick 每 1.5s 都会进来，这里做节流而不是一次性锁死：
     失败后 nav 自己会重试，重试期间 request 幂等；等 nav 放弃后 60s 再来一轮。 */
  const onEnd = (v) => {
    if (!canNavigate(v)) {
      if (!V.skipNavLogged) {
        V.skipNavLogged = true;
        CXP.log('这个 <video> 不是任务点播放器或时长过短（' + CXP.fmt(v.duration) + '），不触发切章');
      }
      return;
    }

    const now = Date.now();
    if (now - (V.lastEndAt || 0) < 60000) return;
    V.lastEndAt = now;

    /* 播完立刻交出播放租约：多视频章节里下一个未完成任务点的视频可以马上接棒 */
    releaseLease();

    /* 本章还有未完成任务点（例：一章里并列多个视频）：绝不请求切章（会被平台
       「当前章节还有任务点未完成」弹窗拦下），只让下一个任务点视频接着播；
       等平台把任务点状态刷新为全部完成后，再补发一次切章请求。 */
    let chapterDone = true;
    try {
      if (CXP.nav && typeof CXP.nav.allTasksDone === 'function') chapterDone = !!CXP.nav.allTasksDone();
    } catch (_) { chapterDone = true; }

    if (!chapterDone) {
      const key = String(v.currentSrc || v.src || '');
      if (V.endRecheckKey !== key) {
        V.endRecheckKey = key;
        CXP.log('本章还有未完成任务点，暂不切章（交由下一个任务点视频继续）');
        setTimeout(() => {
          try {
            const done = CXP.nav && typeof CXP.nav.allTasksDone === 'function' ? !!CXP.nav.allTasksDone() : true;
            if (!done) return;
            CXP.log('任务点视频播放完成（' + CXP.fmt(v.duration) + '），请求切换下一节');
            requestNextChapter('video-ended');
          } catch (_) {}
        }, 3000);
      }
      return;
    }

    CXP.log('任务点视频播放完成（' + CXP.fmt(v.duration) + '），请求切换下一节');
    requestNextChapter('video-ended');
  };

  /* ---------------- 尾声卡播看门狗 ----------------
     学习通偶尔让视频停在结尾前几秒：paused=false 但 currentTime 不再前进，
     timeupdate / ended 都不触发，tick 的 onEnd 判定（距结尾 0.6s）也够不着，
     于是既不播完也不切章。这里独立监测进度停滞，分级唤醒。 */
  const STALL_MS = 8000;        // 进度 8 秒不动才判定停滞
  const STALL_RETRY_MS = 6000;  // 两次恢复动作的最小间隔
  const STALL_TAIL_SEC = 20;    // 只有距结尾 20 秒内才允许推进到结尾

  const checkStall = (v, now) => {
    const t = Number(v.currentTime) || 0;
    const dur = Number(v.duration) || 0;
    if (v.paused || v.ended || !dur) { V.stallAt = 0; V.stallTried = 0; return false; }

    /* 换了片源就重新计时（章节切换时 <video> 元素常被复用） */
    const key = String(v.currentSrc || v.src || '');
    if (key !== V.stallKey) {
      V.stallKey = key;
      V.stallTime = t;
      V.stallAt = now;
      V.stallTried = 0;
      return false;
    }

    /* 有前进就重置，正常播放绝不会被打扰 */
    if (t > V.stallTime + 0.15) {
      V.stallTime = t;
      V.stallAt = now;
      V.stallTried = 0;
      return false;
    }
    if (now - (V.stallAt || now) < STALL_MS) return false;
    if (!canNavigate(v) || !canDrive()) return false;
    if (findQuizBox()) return false;
    if (now - (V.stallLastAt || 0) < STALL_RETRY_MS) return false;

    V.stallLastAt = now;
    V.stallTried++;
    const left = dur - t;

    /* 第一次：轻推 + 唤醒播放，打破解码卡死；不越过长视频的中段 */
    if (V.stallTried === 1 || left > STALL_TAIL_SEC) {
      CXP.log('视频进度停滞（' + CXP.fmt(t) + '/' + CXP.fmt(dur) + '），尝试恢复播放', 'warn');
      try {
        const p = v.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
      try { v.currentTime = Math.max(0, Math.min(dur - 0.5, t + 0.4)); } catch (_) {}
      V.stallAt = now;
      return true;
    }

    /* 尾声卡播：推进到结尾触发 ended / onEnd，让切章链路继续 */
    CXP.log('尾声卡播（' + CXP.fmt(t) + '/' + CXP.fmt(dur) + '），推进到结尾并请求切章', 'warn');
    try { v.currentTime = Math.max(0, dur - 0.3); } catch (_) {}
    V.stallTime = dur;
    V.stallAt = 0;
    V.stallTried = 0;
    /* seek 后若播放器仍不派发 ended，兜底直接走一次完成判定（内部有 60s 节流） */
    setTimeout(() => {
      try {
        if (v.duration > 0 && (v.ended || v.currentTime >= v.duration - 0.8)) onEnd(v);
      } catch (_) {}
    }, 1200);
    return true;
  };

  const bind = (v) => {
    if (v.__cxpBound) return;
    v.__cxpBound = true;

    v.addEventListener('ratechange', () => {
      if (!CXP.cfg || !CXP.cfg.enabled) return;
      // 只对任务点视频强制倍速；否则会改到页面上的课件/投屏播放器
      if (!canDrive()) return;
      const rate = Number(CXP.cfg.video.speed) || 1;
      if (Math.abs(v.playbackRate - rate) > 0.01) {
        try { v.playbackRate = rate; } catch (_) {}
      }
    });

    v.addEventListener('playing', () => { V.sawPlaying = true; });
    v.addEventListener('ended', () => onEnd(v));

    v.addEventListener('pause', () => {
      if (!CXP.cfg.enabled) return;
      if (!canDrive()) return;
      if (!CXP.cfg.video.autoPlay || !CXP.cfg.video.resumeOnPause) return;
      setTimeout(() => {
        if (!v.paused || v.ended) return;
        if (findQuizBox()) return;
        if (!canDrive()) return;
        const now = Date.now();
        /* 刚恢复就被外部暂停 → 多视频在抢焦点，让出 30 秒不再硬抢 */
        if (V.pauseRetryAt && now - V.pauseRetryAt < 4000) {
          V.pauseRetryAt = 0;
          V.yieldUntil = now + 30000;
          CXP.toTop({ type: 'video_claim', op: 'release', id: V.id });
          return;
        }
        V.pauseRetryAt = now;
        CXP.toTop({ type: 'video_claim', op: 'request', id: V.id });
        play(v);
      }, 900);
    });

    v.addEventListener('timeupdate', () => report(v));
    const tag = String(v.tagName || 'video').toLowerCase();
    CXP.log('已接管 <' + tag + '>（' + (V.task ? '任务点播放器' : '非任务点：只静音，不驱动播放/倍速') + '）');
    v.addEventListener('loadedmetadata', () => {
      CXP.log('媒体时长 ' + CXP.fmt(v.duration) + ' · ' + (V.task ? '任务点' : '非任务点'));
    }, { once: true });
  };

  /* ---------------- 主循环 ---------------- */
  V.tick = async () => {
    if (!CXP.cfg || !CXP.cfg.enabled) return;
    if (CXP.cfg.paused) return;

    // 课件投屏 / 屏幕共享窗口里的 <video> 不是任务点：不接管，也不触发切章
    if (isAuxFrame()) {
      if (!V.auxLogged) {
        V.auxLogged = true;
        CXP.log('课件/文档窗口（' + location.host + '）：不接管其中的 <video>，PPT 翻页交给文档模块');
      }
      return;
    }

    if (V.busy) return;
    V.busy = true;

    try {
      const found = findVideo();
      if (!found) return;
      const v = found.el;

      if (v !== V.el) {
        V.el = v;
        V.strong = found.strong;
        V.task = found.task;
        V.lastEndAt = 0;
        V.skipKey = '';
        V.skipNavLogged = false;
        V.sawPlaying = false;
        V.stallKey = '';
        V.stallTime = 0;
        V.stallAt = 0;
        V.stallTried = 0;
        V.stallLastAt = 0;
        bind(v);
      } else {
        V.strong = found.strong;
        V.task = found.task;
      }
      apply(v);

      /* 同章多视频任务点：按页面顺序只驱动「第一个未完成的视频任务点」。
         已完成或排在后面的帧不自动播放/续播，并交出租约，避免多视频同时抢播来回跳。 */
      const role = videoRole();
      V.roleKnown = role.known;
      V.roleDone = role.done;
      V.roleActive = role.active;
      if (role.known && (role.done || !role.active)) {
        if (CXP.cfg.video.autoPlay && !v.paused && !v.ended) {
          try { v.pause(); } catch (_) {}
        }
        releaseLease();
        return;
      }

      if (!v.paused && !v.ended) V.sawPlaying = true;

      if (CXP.cfg.video.quizAuto) {
        const box = findQuizBox();
        if (box) { await answerQuiz(box); return; }
      }

      if (v.paused && !v.ended && CXP.cfg.video.autoPlay && canDrive()) {
        CXP.toTop({ type: 'video_claim', op: 'request', id: V.id });
        await play(v);
        return;
      }

      report(v);

      /* 进度冻住但没触发 ended 时，看门狗先唤醒/收尾，再走常规结束判定 */
      checkStall(v, Date.now());
      if (v.duration > 0 && (v.ended || v.currentTime >= v.duration - 0.6)) onEnd(v);
    } finally {
      V.busy = false;
    }
  };

  /* ---------------- 暂停 / 恢复（悬浮窗暂停键广播到所有 frame） ---------------- */
  const currentVideo = () => {
    if (V.el) return V.el;
    try {
      const found = findVideo();
      return found ? found.el : null;
    } catch (_) {
      return null;
    }
  };

  V.pauseAll = () => {
    const v = currentVideo();
    if (!v) return false;
    if (!v.paused && !v.ended) {
      V.pausedByUs = true;
      try { v.pause(); } catch (_) {}
    }
    return true;
  };

  V.resumeAll = () => {
    const v = currentVideo();
    if (!v) return false;
    if (V.pausedByUs && v.paused && !v.ended) {
      V.pausedByUs = false;
      try {
        const p = v.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
    return true;
  };

  /* 供自检与排障使用 */
  V.isAuxFrame = isAuxFrame;
  V.canNavigate = canNavigate;
  V.pickByAnswer = pickByAnswer;
  V.isSelfVisible = isSelfVisible;
  V.hasLease = hasLease;
  V.checkStall = checkStall;
  V.videoRole = videoRole;
  V.isDesignatedVideo = isDesignatedVideo;
})();
