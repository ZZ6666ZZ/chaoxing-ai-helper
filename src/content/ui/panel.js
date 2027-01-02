/* CX Helper · 悬浮面板（仅顶层窗口；子 frame 通过 postMessage 上报日志与状态） */
(() => {
  const CXP = window.CXP;
  if (CXP.__panelReady) return;
  CXP.__panelReady = true;
  if (window.top !== window) return;

  const P = (CXP.panel = {
    root: null,
    shadow: null,
    logEl: null,
    statusEl: null,
    remote: { video: null, exam: null },
    lines: [],
    pendingLogs: [],
    reviewCursor: 0,
    marked: false,
    reviewSig: ''
  });

  const mk = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };

  /* 线性小图标（12px，继承 currentColor），与工作台 Apple HIG 风格一致 */
  const svgIcon = (inner) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>';

  const ICON = {
    bolt: '<path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z" fill="currentColor" stroke="none"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
    snap: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>' +
      '<path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/>' +
      '<path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>'
  };

  const ALLOWED_STATUS_KEYS = new Set(['video', 'exam']);

  /* 一键诊断：汇总顶层 + 同源子帧的真实状态，输出人话结论与建议，而不只是倾倒原始 JSON */
  const diagnose = () => {
    const cfg = CXP.cfg || {};
    const nav = CXP.nav || {};
    const activeRow = CXP.q('.posCatalog_active, .posCatalog_select.active');
    const cntEl = activeRow && activeRow.querySelector('.jobUnfinishCount');
    const unfinished = cntEl ? Number(cntEl.value) || 0 : null;
    const chapter = activeRow ? CXP.text(activeRow).slice(0, 60) : '';
    const activeTab = CXP.qa('li, .prev_tab, .tabList li')
      .find((el) => /(^|\s)active(\s|$)/.test(String(el.className || '')) && /^\s*\d+/.test(CXP.btnText(el)));
    const tabName = activeTab ? CXP.btnText(activeTab) : '';
    const medias = [];
    const fmt = typeof CXP.fmt === 'function' ? CXP.fmt : (s) => String(Math.round(s || 0)) + 's';
    const frames = CXP.qa('iframe');
    for (let i = 0; i < frames.length; i++) {
      let doc = null;
      try { doc = frames[i].contentDocument; } catch (_) {}
      if (!doc || !doc.querySelectorAll) continue;
      const list = Array.prototype.slice.call(doc.querySelectorAll('video, audio'));
      for (let j = 0; j < list.length; j++) {
        const m = list[j];
        if (!m.currentSrc && !m.src) continue;
        medias.push({
          tag: String(m.tagName || '').toLowerCase(),
          paused: !!m.paused,
          ended: !!m.ended,
          muted: !!m.muted,
          readyState: Number(m.readyState) || 0,
          t: Number(m.currentTime) || 0,
          dur: Number(m.duration) || 0,
          error: m.error ? (m.error.code + ':' + (m.error.message || '')) : ''
        });
      }
    }
    const allDone = typeof nav.allTasksDone === 'function' ? !!nav.allTasksDone() : false;
    const cooldown = !!(nav.gaveUpAt && Date.now() - nav.gaveUpAt < 5 * 60 * 1000);
    const findings = [];
    const suggestions = [];
    if (!cfg.enabled || cfg.paused) {
      findings.push('自动化已关闭，播放/答题/切章全部停摆');
      suggestions.push('点底栏「自动化」重新开启');
    } else if (cooldown) {
      findings.push('切章刚连续失败，处于 5 分钟冷却期');
      suggestions.push('检查平台弹窗或任务点状态，冷却结束会自动恢复');
    } else if (nav.blocked) {
      findings.push('平台提示「当前章节还有任务点未完成」，拦下了切章');
      suggestions.push('先完成剩余任务点');
    } else if (unfinished === 0 || allDone) {
      findings.push('本页任务点已全部完成，等待自动切下一节');
      if (nav.pending) suggestions.push('切章请求已排队，稍候即可');
    } else if (medias.length) {
      const m = medias[0];
      const kind = m.tag === 'audio' ? '音频' : '视频';
      const pos = m.dur ? fmt(m.t) + '/' + fmt(m.dur) : '未加载时长';
      if (m.readyState === 0) {
        findings.push(kind + '尚未加载（' + pos + '）');
        suggestions.push('重进当前页签，让平台重新签发媒体地址');
      } else if (m.paused && !m.ended) {
        findings.push(kind + '停在中途（' + pos + '），未自动续播');
        suggestions.push('点底栏「自动化」关开一次，或重进当前页签');
      } else if (m.ended) {
        findings.push('媒体已播完，本节还剩 ' + unfinished + ' 个任务点');
        suggestions.push('将自动进入下一个页签（测验/音频等）');
      } else {
        findings.push(kind + '播放中（' + pos + '，' + (m.muted ? '静音' : '有声') + '）');
        suggestions.push('目录还剩 ' + unfinished + ' 个未完成任务点');
      }
    } else {
      findings.push('本页未检测到媒体播放器，目录还剩 ' + unfinished + ' 个任务点');
      suggestions.push('检查是否需要切到任务点页签或答题');
    }
    const evidence = [
      '章节：' + (chapter || '未知'),
      '页签：' + (tabName || '无') + ' · 目录未完成：' + (unfinished == null ? '未知' : unfinished),
      '媒体：' + (medias.length ? medias.map((m) =>
        m.tag + ' ' + (m.paused ? '暂停' : '播放') + (m.muted ? '/静音' : '') + ' ' +
        (m.dur ? fmt(m.t) + '/' + fmt(m.dur) : '未加载')).join('；') : '无'),
      '切章：autoNext=' + (cfg.nav && cfg.nav.autoNext ? '开' : '关') +
        ' · pending=' + (nav.pending ? '有' : '无') + ' · 1小时切换=' + (nav.history || []).length
    ];
    return { findings, suggestions, evidence };
  };
  P.diagnose = diagnose;

  /* 浮窗日志精简：启动/挂载/配置热重载/接管播放器等例行噪声只在设置页日志看板保留；
     警告与错误始终显示，不受过滤影响 */
  const PANEL_NOISE = [
    /^CX Helper v[\d.]+\s*启动/,
    /^收到配置更新，已热重载$/,
    /^面板已挂载（Alt\+X 显隐）$/,
    /^面板尺寸已恢复默认$/,
    /^字体还原就绪：/,
    /^点击播放按钮$/,
    /^已接管 <video>/,
    /^视频时长 /,
    /^这个 <video> 不是任务点播放器/,
    /^非任务点视频结束，不切章$/,
    /^关闭了拦截点击的弹窗$/,
    /^正在打开设置页…$/,
    /^设置页已打开$/,
    /^继续处理剩余 \d+ 题$/
  ];
  const isPanelNoise = (line) =>
    line.level === 'info' && PANEL_NOISE.some((re) => re.test(line.msg));

  let statusTimer = 0;
  let resizing = null;

  /* ---------------- 尺寸：拖边框/边角改大小 ---------------- */
  const SIZE_MIN = { w: 240, h: 160 };
  const SIZE_MAX = { w: 760, h: 900 };
  const RESIZE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

  const clampW = (w) => {
    const vw = window.innerWidth || 1280;
    return Math.max(SIZE_MIN.w, Math.min(Math.min(SIZE_MAX.w, vw - 12), Math.round(Number(w) || 0)));
  };
  const clampH = (h) => {
    const vh = window.innerHeight || 800;
    return Math.max(SIZE_MIN.h, Math.min(Math.min(SIZE_MAX.h, vh - 12), Math.round(Number(h) || 0)));
  };
  const clampSize = (w, h) => ({ w: clampW(w), h: clampH(h) });

  const readSize = () => {
    const p = (CXP.cfg && CXP.cfg.panel) || {};
    const w = Number(p.width) || 0;
    const h = Number(p.height) || 0;
    return { w: w > 0 ? w : 0, h: h > 0 ? h : 0 };
  };

  const applySize = () => {
    if (!P.root) return;
    const cur = readSize();
    P.root.style.width = cur.w > 0 ? clampW(cur.w) + 'px' : '';
    if (cur.h > 0) {
      P.root.style.height = clampH(cur.h) + 'px';
      P.root.classList.add('cxp-sized');
    } else {
      P.root.style.height = '';
      P.root.classList.remove('cxp-sized');
    }
  };

  const persistSize = (w, h) => {
    if (!CXP.cfg) return;
    CXP.cfg.panel = CXP.cfg.panel || {};
    const next = { w: Math.round(w), h: Math.round(h) };
    const cur = readSize();
    if (cur.w === next.w && cur.h === next.h) return;
    CXP.cfg.panel.width = next.w;
    CXP.cfg.panel.height = next.h;
    CXP.saveCfg();
  };

  const resetSize = () => {
    if (!CXP.cfg) return;
    CXP.cfg.panel = CXP.cfg.panel || {};
    const had = Number(CXP.cfg.panel.width) > 0 || Number(CXP.cfg.panel.height) > 0;
    CXP.cfg.panel.width = 0;
    CXP.cfg.panel.height = 0;
    applySize();
    if (had) {
      CXP.log('面板尺寸已恢复默认');
      CXP.saveCfg();
    }
  };

  const stopPanelTimers = () => {
    if (statusTimer) { clearInterval(statusTimer); statusTimer = 0; }
  };

  const showLogEmpty = () => {
    if (!P.logEl) return;
    if (P.logEl.querySelector('.cxp-empty')) return;
    P.logEl.appendChild(mk('div', 'cxp-empty', '暂无日志'));
  };

  /* 清空浮窗运行日志与当前页缓冲（不动设置页日志看板历史） */
  P.clearLogs = () => {
    P.lines.length = 0;
    P.pendingLogs.length = 0;
    if (P.logEl) {
      P.logEl.textContent = '';
      showLogEmpty();
    }
    if (Array.isArray(CXP.logs)) CXP.logs.length = 0;
    if (Array.isArray(CXP._logQueue)) CXP._logQueue.length = 0;
  };

  P.push = (line) => {
    if (!line || typeof line !== 'object' || line.msg == null || !P.logEl) return;
    const level = line.level === 'warn' || line.level === 'error' ? line.level : 'info';
    const ts = Number.isFinite(Number(line.t)) ? Number(line.t) : Date.now();
    const safeLine = { t: ts, level, msg: String(line.msg) };
    if (isPanelNoise(safeLine)) return;

    /* 拖动/缩放期间不插 DOM（会打断手势），先攒着，松手再补写 */
    if (P.root && P.root.classList.contains('cxp-dragging')) {
      P.pendingLogs.push(safeLine);
      if (P.pendingLogs.length > 60) P.pendingLogs.shift();
      return;
    }

    P.lines.push(safeLine);
    if (P.lines.length > 120) P.lines.shift();

    const empty = P.logEl.querySelector('.cxp-empty');
    if (empty) empty.remove();
    const row = mk('div', level === 'warn' ? 'warn' : level === 'error' ? 'error' : '');
    const time = new Date(ts).toTimeString().slice(0, 8);
    row.innerHTML = '<span class="time">' + time + '</span>' + safeLine.msg
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    P.logEl.appendChild(row);
    while (P.logEl.children.length > 60) P.logEl.removeChild(P.logEl.firstChild);
    P.logEl.scrollTop = P.logEl.scrollHeight;
  };

  P.setStatus = (key, value) => {
    if (!ALLOWED_STATUS_KEYS.has(key)) return;
    P.remote[key] = value;
  };

  /* ---------------- 考试复核清单 ---------------- */
  const reviewSignature = (ex) => {
    if (!ex || !ex.total) return 'none';
    const ids = (ex.pending || []).map((p) => p.i).join(',');
    return ex.answered + '/' + ex.total + '|' + ids + '|' + P.reviewCursor + '|' + (P.marked ? 1 : 0);
  };

  const renderReview = () => {
    if (!P.shadow) return;
    const box = P.shadow.querySelector('#cxp-review');
    if (!box) return;

    const ex = P.remote.exam;
    if (!ex || !ex.total) {
      box.style.display = 'none';
      box.innerHTML = '';
      P.reviewSig = 'none';
      return;
    }

    const sig = reviewSignature(ex);
    if (sig === P.reviewSig) { box.style.display = ''; return; }
    P.reviewSig = sig;

    box.style.display = '';
    const pending = ex.pending || [];
    box.innerHTML = '';

    const head = mk('div', 'cxp-review-head');
    const title = mk('span', 'cxp-review-title');
    title.textContent = '考试复核 · 已答 ' + ex.answered + '/' + ex.total +
      (pending.length ? ' · 未答 ' + pending.length : ' · 全部已答');
    head.appendChild(title);

    if (pending.length) {
      const tools = mk('span', 'cxp-review-tools');

      const nextBtn = mk('button', 'mini');
      const cursor = P.reviewCursor % pending.length;
      nextBtn.textContent = '依次 ' + (cursor + 1) + '/' + pending.length;
      nextBtn.title = '依次跳到下一个未答题目';
      nextBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const p = pending[P.reviewCursor % pending.length];
        P.reviewCursor = (P.reviewCursor + 1) % pending.length;
        CXP.broadcast({ type: 'cmd', cmd: 'scroll', idx: p.i });
        renderReview();
      });

      const markBtn = mk('button', 'mini' + (P.marked ? ' on' : ''));
      markBtn.textContent = P.marked ? '取消标黄' : '全部标黄';
      markBtn.title = '一次性把所有未答题目标黄，扫一眼就知道哪还空着';
      markBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        P.marked = !P.marked;
        if (P.marked) CXP.broadcast({ type: 'cmd', cmd: 'mark', idx: pending.map((p) => p.i) });
        else CXP.broadcast({ type: 'cmd', cmd: 'unmark' });
        renderReview();
      });

      tools.appendChild(nextBtn);
      tools.appendChild(markBtn);
      head.appendChild(tools);
    }

    box.appendChild(head);

    pending.slice(0, 6).forEach((p) => {
      const row = mk('div', 'cxp-review-item');
      row.textContent = '[' + p.i + '] ' + p.title;
      row.title = '点击定位到该题';
      row.addEventListener('click', () => {
        CXP.broadcast({ type: 'cmd', cmd: 'scroll', idx: p.i });
      });
      box.appendChild(row);
    });

    if (pending.length > 6) {
      box.appendChild(mk('div', 'cxp-review-more', '还有 ' + (pending.length - 6) + ' 题未答…'));
    }
  };

  /* ---------------- 扩展上下文失效提示 ---------------- */
  const STALE_ID = 'cxp-stale';

  const showStale = (reason) => {
    if (!P.shadow) return;
    let box = P.shadow.querySelector('#' + STALE_ID);
    if (!box) {
      box = mk('div', 'cxp-stale');
      box.id = STALE_ID;
      const text = mk('span', 'cxp-stale-text');
      const btn = mk('button', 'cxp-stale-btn', '刷新页面');
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        location.reload();
      });
      box.appendChild(text);
      box.appendChild(btn);
      const body = P.shadow.querySelector('.cxp-body');
      if (body) body.insertBefore(box, body.firstChild);
    }
    const text = box.querySelector('.cxp-stale-text');
    if (text) text.textContent = reason + '；点右侧刷新后即可正常使用';
    box.style.display = '';
    P.staleShown = true;
  };

  const hideStale = () => {
    if (!P.shadow) return;
    const box = P.shadow.querySelector('#' + STALE_ID);
    if (box) box.style.display = 'none';
    P.staleShown = false;
  };

  /* ---------------- 打开设置页：统一走后台扩展消息（不再暴露 popup 到 web_accessible_resources） ---------------- */
  const openSettings = () => {
    CXP.log('正在打开设置页…');
    if (!CXP.hasExt) {
      CXP.log('当前不在扩展环境中，设置页仅在浏览器扩展模式下可用', 'warn');
      return;
    }

    CXP.send({ type: 'cx_open_options' }).then((res) => {
      if (res && res.ok) {
        CXP.log('设置页已打开');
        return;
      }
      const fresh = CXP.ensureFresh();
      if (fresh.stale) {
        showStale(fresh.reason);
        stopPanelTimers();
      }
      CXP.log('设置页打不开。请先按 F5 刷新页面，或右键扩展图标 →「选项」打开设置页', 'error');
    }).catch(() => {
      CXP.log('设置页打开失败，请右键扩展图标 →「选项」', 'error');
    });
  };

  const refreshStatus = () => {
    if (!P.statusEl) return;
    /* 拖动/缩放期间不刷新状态与复核清单：改 DOM 会打断手势 */
    if (P.root && P.root.classList.contains('cxp-dragging')) return;

    const fresh = CXP.ensureFresh();
    if (fresh.stale) {
      showStale(fresh.reason);
      stopPanelTimers();
    } else if (CXP.health && CXP.health.stale) {
      showStale(CXP.health.reason);
      stopPanelTimers();
    } else if (P.staleShown) {
      hideStale();
    }

    const v = P.remote.video;
    const kind = CXP.kindName(CXP.pageKind());
    const solver = CXP.solver || {};
    const s = solver.stats || { ai: 0 };
    const ex = P.remote.exam;
    const aiRunning = !!solver.running;
    const round = solver.round || { done: 0, total: 0 };

    if (P.root) {
      P.root.classList.toggle('cxp-ai-running', aiRunning);
      const hero = P.shadow && P.shadow.querySelector('#cxp-auto');
      if (hero) hero.classList.toggle('cxp-ai-busy', aiRunning);
    }

    let text;
    if (isPaused()) {
      text = '⏸ 已暂停 · ' + kind;
    } else if (v && v.dur) {
      text = '视频 ' + CXP.fmt(v.time) + '/' + CXP.fmt(v.dur) +
        ' · ' + Number(v.rate).toFixed(2).replace(/\.?0+$/, '') + 'x' +
        ' · ' + (v.paused ? '暂停' : '播放');
    } else {
      text = kind;
    }

    if (aiRunning) {
      text = '⚡ AI 答题中 ' + (round.done || 0) + '/' + (round.total || 0) + ' · ' + text;
    }

    text += ' · 答题 ' + s.ai;

    if (ex && ex.total) text += ' · 考试 ' + ex.answered + '/' + ex.total;

    const navState = CXP.nav && CXP.nav.state ? CXP.nav.state() : null;
    if (navState) text += ' · 下一节重试 ' + navState.attempts + '/' + navState.max;

    P.statusEl.textContent = text;
    renderReview();
  };

  /* ---------------- 自动化开关（底栏主按钮，接管原暂停键） ---------------- */
  const isPaused = () => !!(CXP.cfg && CXP.cfg.paused);

  const syncPauseUI = () => {
    if (!P.root) return;
    const btn = P.shadow && P.shadow.querySelector('#cxp-auto');
    const on = isPaused();
    if (btn) {
      btn.classList.toggle('off', on);
      btn.setAttribute('aria-pressed', String(!on));
      btn.title = on ? '自动化已关闭：点此恢复全部自动化' : '关闭全部自动化（播放/答题/提交/切章）';
      const label = btn.querySelector('span');
      if (label) label.textContent = on ? '自动化 · 关' : '自动化 · 开';
    }
    P.root.classList.toggle('cxp-paused', on);
  };

  const togglePause = async () => {
    const next = !isPaused();
    if (!CXP.cfg) return;
    CXP.cfg.paused = next;
    syncPauseUI();
    try { await CXP.saveCfg(); } catch (_) {}
    /* 广播到所有 frame：各 frame 本地置位 + 暂停/恢复视频 */
    try { CXP.broadcast({ type: 'cmd', cmd: next ? 'pause' : 'resume' }); } catch (_) {}
    CXP.log(next ? '自动化已关闭：自动播放/答题/提交/切章全部停摆，手动按钮仍可用' : '自动化已开启');
    refreshStatus();
  };

  P.mount = () => {
    if (document.getElementById('cxp-panel')) return;
    if (!CXP.cfg || !CXP.cfg.panel || !CXP.cfg.panel.visible) return;

    /* 宿主保留在页面 DOM 里（#cxp-panel）：布局关键属性用内联样式钉死，避免页面样式表
       命中宿主 div 影响定位；内部结构与全部样式隔离在 Shadow DOM 里，页面样式进不来、
       面板样式也泄不出去。 */
    const root = mk('div');
    root.id = 'cxp-panel';
    root.style.cssText =
      'position:fixed;right:18px;bottom:18px;z-index:2147483000;' +
      'margin:0;padding:0;display:flex;flex-direction:column;box-sizing:border-box;';

    const shadow = root.attachShadow({ mode: 'open' });
    P.shadow = shadow;
    shadow.innerHTML =
      '<div class="cxp-head">' +
        '<span class="cxp-brand-icon" aria-hidden="true">' +
          '<svg viewBox="0 0 24 24" fill="none"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z" fill="#fff"/></svg>' +
        '</span>' +
        '<span class="cxp-title">Helper</span>' +
        '<span class="cxp-ver">v' + CXP.VERSION + '</span>' +
        '<span class="cxp-kind">' + CXP.kindName(CXP.pageKind()) + '</span>' +
        '<span class="cxp-spacer"></span>' +
        '<span class="cxp-ai-lamp" title="AI 答题运行中" aria-label="AI 答题运行中"></span>' +
        '<button class="cxp-min" title="收起/展开" aria-label="收起或展开面板">—</button>' +
      '</div>' +
      '<div class="cxp-status-row">' +
        '<span class="cxp-dot"></span>' +
        '<div class="cxp-status">初始化…</div>' +
      '</div>' +
      '<div class="cxp-body">' +
        '<div class="cxp-review" id="cxp-review" style="display:none"></div>' +
        '<div class="cxp-diag" id="cxp-diag" style="display:none"></div>' +
        '<div class="cxp-log" role="log" aria-label="运行日志"></div>' +
        '<div class="cxp-foot">' +
          '<button id="cxp-auto" class="cxp-hero" type="button" aria-pressed="true" title="关闭全部自动化（播放/答题/提交/切章）">' + svgIcon(ICON.bolt) + '<span>自动化 · 开</span></button>' +
          '<button id="cxp-snap" class="cxp-foot-btn" type="button" title="一键诊断：显示当前卡点、目录任务数与媒体状态，并按需导出原始快照">' + svgIcon(ICON.snap) + '<span>排除故障</span></button>' +
          '<button id="cxp-open" class="cxp-foot-btn" type="button" title="打开扩展设置页">' + svgIcon(ICON.gear) + '<span>设置</span></button>' +
          '<button id="cxp-clear" class="cxp-foot-btn" type="button" title="清空悬浮窗与当前页面的运行日志（设置页日志看板保留）">' + svgIcon(ICON.trash) + '<span>清理日志</span></button>' +
        '</div>' +
      '</div>';
    const styleEl = document.createElement('style');
    styleEl.textContent = CXP.PANEL_CSS || '';
    shadow.insertBefore(styleEl, shadow.firstChild);
    const q = (sel) => shadow.querySelector(sel);

    document.documentElement.appendChild(root);
    P.root = root;
    P.logEl = q('.cxp-log');
    P.statusEl = q('.cxp-status');
    showLogEmpty();

    /* 八向拉伸手柄：边框与四角都能拖，双击任意手柄恢复默认尺寸 */
    const handles = RESIZE_DIRS.map((dir) => {
      const h = mk('div', 'cxp-rs cxp-rs-' + dir);
      h.dataset.dir = dir;
      h.title = '拖动调整大小（双击恢复默认）';
      shadow.appendChild(h);
      return h;
    });

    Object.keys(CXP.status || {}).forEach((k) => P.setStatus(k, CXP.status[k]));

    refreshStatus();
    applySize();
    syncPauseUI();

    const syncControls = () => {
      if (!resizing) applySize();
      syncPauseUI();
    };
    syncControls();
    if (CXP.onCfgChange) CXP.onCfgChange(syncControls);

    q('.cxp-min').addEventListener('click', (e) => {
      e.stopPropagation();
      root.classList.toggle('min');
    });

    q('#cxp-auto').addEventListener('click', (e) => {
      e.stopPropagation();
      togglePause();
    });

    q('#cxp-open').addEventListener('click', openSettings);

    const txt = (cls, s) => {
      const n = mk('div', cls);
      n.textContent = s;
      return n;
    };

    const showDiagnosis = () => {
      const box = q('#cxp-diag');
      if (!box) return;
      const d = P.diagnose();
      box.innerHTML = '';
      const head = mk('div', 'cxp-diag-head');
      head.appendChild(txt('cxp-diag-title', '诊断结论'));
      const close = mk('button', 'cxp-diag-close', '收起');
      close.type = 'button';
      close.addEventListener('click', (e) => { e.stopPropagation(); box.style.display = 'none'; });
      head.appendChild(close);
      box.appendChild(head);
      d.findings.forEach((f) => box.appendChild(txt('cxp-diag-finding', f)));
      d.suggestions.forEach((s) => box.appendChild(txt('cxp-diag-tip', '→ ' + s)));
      d.evidence.forEach((e) => box.appendChild(txt('cxp-diag-ev', e)));
      const exp = mk('button', 'cxp-diag-export', '导出原始快照');
      exp.type = 'button';
      exp.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          if (!CXP.snapshot || !CXP.snapshot.download) return CXP.log('快照模块未加载', 'warn');
          const r = CXP.snapshot.download();
          CXP.log('页面结构快照已导出：' + r.filename + '（' + Math.max(1, Math.round(r.bytes / 1024)) + ' KB）');
        } catch (err) {
          CXP.log('导出页面快照失败：' + ((err && err.message) || err), 'error');
        }
      });
      box.appendChild(exp);
      box.style.display = '';
    };

    q('#cxp-snap').addEventListener('click', (e) => {
      e.stopPropagation();
      showDiagnosis();
      CXP.log('已生成一键诊断报告');
    });

    q('#cxp-clear').addEventListener('click', (e) => {
      e.stopPropagation();
      P.clearLogs();
      CXP.log('运行日志已清空');
    });

    /* 拖动 + 拉伸：统一走 rAF 节流，高频 mousemove 只记坐标，每帧最多落一次样式 */
    const head = q('.cxp-head');
    let drag = null;
    let rafId = 0;
    const ptr = { x: 0, y: 0 };

    const applyPointer = () => {
      if (drag) {
        /* 位移走 transform：只动合成层，不触发布局，拖动才不会一顿一顿 */
        const dx = ptr.x - drag.x0;
        const dy = ptr.y - drag.y0;
        const maxDX = (window.innerWidth || 1280) - (drag.baseL + root.offsetWidth);
        const minDX = -drag.baseL;
        const maxDY = (window.innerHeight || 800) - 40 - drag.baseT;
        const minDY = -drag.baseT;
        const cx = Math.max(minDX, Math.min(maxDX, dx));
        const cy = Math.max(minDY, Math.min(maxDY, dy));
        root.style.transform = 'translate3d(' + Math.round(cx) + 'px,' + Math.round(cy) + 'px,0)';
        drag.dx2 = cx;
        drag.dy2 = cy;
      }
      if (!resizing) return;
      const rz = resizing;
      const dx = ptr.x - rz.x;
      const dy = ptr.y - rz.y;
      const hasE = rz.dir.indexOf('e') >= 0;
      const hasW = rz.dir.indexOf('w') >= 0;
      const hasS = rz.dir.indexOf('s') >= 0;
      const hasN = rz.dir.indexOf('n') >= 0;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;

      let l = rz.l;
      let t = rz.t;
      let w = rz.w + (hasE ? dx : 0) - (hasW ? dx : 0);
      let h = rz.h + (hasS ? dy : 0) - (hasN ? dy : 0);

      if (hasW) l = rz.l + (rz.w - w);
      if (hasN) t = rz.t + (rz.h - h);

      /* 最小尺寸 */
      if (w < SIZE_MIN.w) { if (hasW) l = rz.l + (rz.w - SIZE_MIN.w); w = SIZE_MIN.w; }
      if (h < SIZE_MIN.h) { if (hasN) t = rz.t + (rz.h - SIZE_MIN.h); h = SIZE_MIN.h; }

      /* 不拖出视口 */
      if (l < 0) { w += l; l = 0; }
      if (t < 0) { h += t; t = 0; }
      if (l + w > vw) { if (hasW) l = Math.max(0, vw - w); else w = vw - l; }
      if (t + h > vh) { if (hasN) t = Math.max(0, vh - h); else h = vh - t; }
      w = Math.max(SIZE_MIN.w, Math.min(w, vw - l));
      h = Math.max(SIZE_MIN.h, Math.min(h, vh - t));

      root.style.left = Math.round(l) + 'px';
      root.style.top = Math.round(t) + 'px';
      root.style.width = Math.round(w) + 'px';
      root.style.height = Math.round(h) + 'px';
      root.classList.add('cxp-sized');
      rz.cur = { w: Math.round(w), h: Math.round(h) };
    };

    const schedulePointer = () => {
      if (rafId) return;
      const run = () => { rafId = 0; applyPointer(); };
      rafId = (typeof window.requestAnimationFrame === 'function')
        ? window.requestAnimationFrame(run)
        : setTimeout(run, 16);
    };

    head.addEventListener('mousedown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      const rect = root.getBoundingClientRect();
      drag = { dx: e.clientX - rect.left, dy: e.clientY - rect.top, baseL: rect.left, baseT: rect.top, x0: e.clientX, y0: e.clientY, dx2: 0, dy2: 0 };
      root.style.right = 'auto';
      root.style.bottom = 'auto';
      root.style.left = rect.left + 'px';
      root.style.top = rect.top + 'px';
      root.style.transform = '';
      root.classList.add('cxp-dragging');
      try { const sel = window.getSelection && window.getSelection(); if (sel) sel.removeAllRanges(); } catch (_) {}
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!drag && !resizing) return;
      ptr.x = e.clientX;
      ptr.y = e.clientY;
      schedulePointer();
    });

    /* 拉伸改大小：先落成 left/top 定位，再按方向改宽高，对侧边保持不动 */
    handles.forEach((h) => {
      h.addEventListener('mousedown', (e) => {
        if (e.button) return;
        const r = root.getBoundingClientRect();
        resizing = { dir: h.dataset.dir || 'se', x: e.clientX, y: e.clientY, l: r.left, t: r.top, w: r.width, h: r.height, cur: null };
        root.style.right = 'auto';
        root.style.bottom = 'auto';
        root.style.left = r.left + 'px';
        root.style.top = r.top + 'px';
        root.classList.add('cxp-dragging', 'cxp-resizing');
        try { const sel = window.getSelection && window.getSelection(); if (sel) sel.removeAllRanges(); } catch (_) {}
        e.preventDefault();
        e.stopPropagation();
      });
      h.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        resetSize();
      });
    });

    window.addEventListener('mouseup', () => {
      if (!drag && !resizing) return;
      applyPointer();
      if (drag) {
        /* 位移结束再落回 left/top，并清掉 transform */
        root.style.left = Math.round(drag.baseL + (drag.dx2 || 0)) + 'px';
        root.style.top = Math.round(drag.baseT + (drag.dy2 || 0)) + 'px';
        root.style.transform = '';
        drag = null;
      }
      if (resizing) {
        const cur = resizing.cur;
        resizing = null;
        root.classList.remove('cxp-resizing');
        if (cur) persistSize(cur.w, cur.h);
      }
      root.classList.remove('cxp-dragging');
      /* 攒下的日志补写回来 */
      if (P.pendingLogs.length) {
        const queued = P.pendingLogs.slice();
        P.pendingLogs.length = 0;
        queued.forEach((line) => P.push(line));
      }
      if (rafId) {
        try { if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId); else clearTimeout(rafId); } catch (_) {}
        rafId = 0;
      }
    });

    /* 日志与定时刷新 */
    CXP.onLog((line) => P.push(line));
    CXP.logs.slice(-20).forEach((line) => P.push(line));
    statusTimer = setInterval(refreshStatus, 900);

    /* Alt + X 显隐 */
    window.addEventListener('keydown', (e) => {
      if (e.altKey && (e.key === 'x' || e.key === 'X')) {
        root.style.display = root.style.display === 'none' ? '' : 'none';
      }
    });

    /* 非扩展兼容环境才通过严格校验的 postMessage 接收子 frame 日志/状态；
       扩展模式通过 boot.js 的 cx_top_relay 隔离世界消息接收。 */
    if (!CXP.hasExt) {
      window.addEventListener('message', (e) => {
        const d = e.data;
        if (!d || d.__cxp !== 1) return;
        if (!e.source || e.source === window) return;
        if (!CXP.isTrustedOrigin(e.origin)) return;
        if (!CXP.isDescendantWindow(window, e.source)) return;
        if (d.type === 'log') P.push(d.line);
        else if (d.type === 'status' && ALLOWED_STATUS_KEYS.has(d.key)) P.setStatus(d.key, d.value);
      });
    }

    CXP.log('面板已挂载（Alt+X 显隐）');
  };

  /* 供预览与自检使用 */
  P.showStale = showStale;
  P.hideStale = hideStale;
  P.openSettings = openSettings;
  P.clampSize = clampSize;
  P.applySize = applySize;
  P.resetSize = resetSize;
  P.togglePause = togglePause;
  P.isPaused = isPaused;
  P.RESIZE_DIRS = RESIZE_DIRS;
})();
