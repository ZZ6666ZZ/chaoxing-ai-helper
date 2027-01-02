/* CX Helper · 章节导航：一次性请求 → 幂等重试状态机（点空会自愈，不会永久卡住） */
(() => {
  const CXP = window.CXP;
  if (CXP.__navReady) return;
  CXP.__navReady = true;

  const WINDOW_MS = 3600 * 1000;

  const N = (CXP.nav = {
    pending: null,     // { reason, attempts, nextAt }
    running: false,
    blocked: false,    // 上次点击被学习通「任务点未完成」弹窗拦下（非故障，不计数重试）
    gaveUpAt: 0,       // 放弃时间：短时间内别再来一轮
    lastSwitchAt: 0,   // 上次成功切章时间（配合 nav.delayMs 控制最小间隔）
    history: [],       // 最近一小时的切换时间戳
    count: 0,
    startedAt: Date.now()   // 进入页面的时间：任务点完成判定要等几秒再动手
  });

  const NEXT_SELECTORS = [
    '#prevNextFocusNext',
    '.prev_next a.next',
    '.prev_next .next',
    'a.nextChapter',
    '.nextChapter',
    '#nextChapter',
    '.studyPrevNext .next',
    '.orientationright .next',
    '#nextBtn',
    '.next_btn',
    '.nextBtn'
  ];

  const NEXT_TEXT = /^(下一节|下一章|下一个|下一讲|下一课|下一关|下一单元|下一任务点|下一节内容)$/;

  /* 视频结束常弹的遮罩：只认弹窗容器内的按钮，避免误点页面上的业务按钮 */
  const MODAL = '[class*="layer"],[class*="pop"],[class*="dialog"],[class*="mask"],[class*="confirm"],[class*="tips"],[class*="tip"],[id*="pop"],[id*="confirm"],[id*="dialog"]';
  const DISMISS_TEXT = /^(我知道了|知道了|继续学习|继续观看|确定|确认|关闭|跳过)$/;

  const MAX_RETRIES = () => Math.max(1, Number(CXP.cfg && CXP.cfg.nav.maxRetries) || 4);
  const RETRY_DELAY = () => Math.max(2000, Number(CXP.cfg && CXP.cfg.nav.retryDelayMs) || 5000);
  const MAX_PER_HOUR = () => Math.max(5, Number(CXP.cfg && CXP.cfg.nav.maxPerHour) || 60);

  const pruneHistory = () => {
    const now = Date.now();
    N.history = N.history.filter((t) => now - t < WINDOW_MS);
    N.count = N.history.length;
  };

  const textTargets = () => CXP.qa('a, button, div, span, li, input[type=button]')
    .filter((el) => !CXP.inPanel(el) && CXP.isVisible(el) && el.children.length <= 2);

  /* ---------------- 找入口 ---------------- */
  N.findNext = () => {
    for (let i = 0; i < NEXT_SELECTORS.length; i++) {
      const list = CXP.qa(NEXT_SELECTORS[i]);
      for (let j = 0; j < list.length; j++) {
        if (!CXP.inPanel(list[j]) && CXP.isVisible(list[j])) return list[j];
      }
    }

    const byText = textTargets().filter((el) => NEXT_TEXT.test(CXP.btnText(el)));
    if (byText.length) return byText[0];

    return N.nextFromCatalog();
  };

  /** 目录兜底：按文档顺序找当前激活节点之后的下一个可点节点（支持跨章组与 mooc2 onclick 节点） */
  N.nextFromCatalog = () => {
    const active = CXP.q('.posCatalog_select .posCatalog_active') ||
      CXP.q('.posCatalog_active') ||
      CXP.q('.catalog_points_blue') ||
      CXP.q('.posCatalog_select.active');
    if (!active) return null;

    const activeRow = active.closest('.posCatalog_select, .catalog_sbar, .cells, .ncells, li') || active;
    const allRows = CXP.qa('.posCatalog_select, .catalog_sbar, .cells, .ncells').filter((el) => !CXP.inPanel(el));
    const idx = allRows.indexOf(activeRow);

    if (idx >= 0) {
      for (let i = idx + 1; i < allRows.length; i++) {
        const row = allRows[i];
        if (!CXP.isVisible(row)) continue;
        const clickable = row.querySelector('a[href], .posCatalog_name, [onclick]');
        if (clickable && CXP.isVisible(clickable)) return clickable;
        return row;
      }
    }

    let item = activeRow;
    for (let step = 0; step < 30 && item; step++) {
      item = item.nextElementSibling;
      if (!item || !CXP.isVisible(item)) continue;
      const link = item.querySelector('a[href], .posCatalog_name, [onclick]');
      if (link && CXP.isVisible(link)) return link;
    }
    return null;
  };

  /* ---------------- 遮罩清理 ---------------- */
  N.clearBlockers = () => {
    const cands = CXP.qa('a, button, span, div, input[type=button]').filter((el) => {
      if (CXP.inPanel(el)) return false;
      if (!CXP.isVisible(el)) return false;
      if (!DISMISS_TEXT.test(CXP.btnText(el))) return false;
      return !!el.closest(MODAL);
    });
    if (!cands.length) return 0;
    try {
      cands[cands.length - 1].click();
      CXP.log('关闭了拦截点击的弹窗');
    } catch (_) {}
    return cands.length;
  };

  /* ---------------- 页面状态快照：判断"点到了没" ---------------- */
  const snapshot = () => {
    const active = CXP.q('.posCatalog_active') || CXP.q('.catalog_points_blue');
    const title = CXP.q('#curChapterName, .chapterName, .curChapter, .chapter_title');
    const frame = CXP.q('iframe#iframe, iframe[src*="knowledge/cards"]');
    const video = CXP.video && CXP.video.el;
    return [
      location.href,
      CXP.text(active),
      CXP.text(title),
      (frame && CXP.attr(frame, 'src')) || '',
      (video && (video.currentSrc || video.src)) || ''
    ].join('|');
  };

  const waitChanged = async (before, timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await CXP.sleep(400);
      if (snapshot() !== before) return true;
    }
    return false;
  };

  /* ---------------- 对外接口 ---------------- */
  /** 幂等登记：视频结束、面板按钮、重试都走这里；重复调用不会叠加 */
  N.request = (reason, opts) => {
    if (!CXP.cfg || !CXP.cfg.enabled || !CXP.cfg.nav.autoNext) return false;
    if (N.pending) return false;

    // 视频触发的切章必须来自任务点视频（非任务点播放器播完不算）
    if (reason === 'video-ended' && opts && opts.task === false) {
      CXP.log('非任务点视频结束，不切章');
      return false;
    }

    // 自动触发只认章节学习页；面板手动触发不受限
    if (reason === 'video-ended' && CXP.pageKind && CXP.pageKind() !== 'study') {
      CXP.log('当前不是章节学习页（' + CXP.kindName(CXP.pageKind()) + '），忽略自动切章', 'warn');
      return false;
    }

    if (Date.now() - N.gaveUpAt < 5 * 60 * 1000) {
      CXP.log('自动下一节刚刚连续失败，5 分钟内不再自动尝试');
      return false;
    }
    const delay = Math.max(0, Number(CXP.cfg && CXP.cfg.nav && CXP.cfg.nav.delayMs) || 0);
    const now = Date.now();
    const nextAt = N.lastSwitchAt ? Math.max(now, N.lastSwitchAt + delay) : now;
    N.pending = { reason: reason || '', attempts: 0, nextAt: nextAt };
    return true;
  };

  N.clear = () => { N.pending = null; };

  N.state = () => (N.pending ? { attempts: N.pending.attempts, max: MAX_RETRIES() } : null);

  /** 尝试一次；返回是否真的切走了 */
  N.attempt = async (reason, attemptIndex) => {
    N.blocked = false;
    if (attemptIndex > 0) N.clearBlockers();

    let el = N.findNext();
    if (!el && attemptIndex > 0) {
      // 目录可能被折叠：点一下当前章节标题再找
      const head = CXP.q('.posCatalog_active, .catalog_points_blue');
      const toggle = head && (head.closest('.posCatalog_select') || head).querySelector('.icon, .arrow, i');
      if (toggle) {
        try { toggle.click(); await CXP.sleep(600); } catch (_) {}
        el = N.findNext();
      }
    }
    if (!el) {
      CXP.log('第 ' + (attemptIndex + 1) + ' 次尝试：没找到「下一节」入口', 'warn');
      return false;
    }

    const before = snapshot();
    CXP.log('自动切换下一节（' + (reason || '触发') + '，第 ' + (attemptIndex + 1) + ' 次）');

    // 不做 scrollIntoView：它会把页面滚到"下一节"按钮处，看起来就是界面乱跳。
    // DOM 元素的 click() 不要求可见，直接点即可。
    try { el.click(); } catch (_) {}

    const changed = await waitChanged(before, 4500);
    if (changed) {
      const ts = Date.now();
      N.history.push(ts);
      N.lastSwitchAt = ts;
    } else if (jobTipShown()) {
      // 平台弹「当前章节还有任务点未完成」拦下了这次点击：不是按钮失灵，别白白重试
      N.blocked = true;
      CXP.log('平台提示「当前章节还有任务点未完成」，暂不切章；等任务点完成后会自动再切', 'warn');
    } else {
      CXP.log('点击后页面没有变化：可能是 iframe、章节锁定或有弹窗拦着', 'warn');
    }
    return changed;
  };

  /** 每 2s 由 boot 调用：有 pending 且到点就尝试，失败按间隔重试 */
  /* ---------------- 任务点完成即切下一节（覆盖视频/文档/PPT/测验所有类型）----------------
     原先只有"视频播完"一个触发源，PPT 与文档类任务点永远推不动。 */
  const DONE_MARK = '任务点已完成';
  const UNDONE_MARK = /任务点未完成|未完成任务点/;

  N.doneFiredFor = '';

  const blockIsDone = (b) => {
    if (!b) return false;
    if (b.classList && b.classList.contains('ans-job-finished')) return true;
    if (CXP.q('.ans-job-finished, [aria-label*="任务点已完成"], [title*="任务点已完成"]', b)) return true;
    const text = CXP.text(b);
    return text.indexOf(DONE_MARK) >= 0 && !UNDONE_MARK.test(text);
  };

  /* 目录口径的整章完成信号（读取顶层文档；同源时 cards 子帧也能用）：
     · .jobUnfinishCount 是学习通挂在目录行上的「本章未完成任务点数」
     · .icon_Completed /「已完成」是整章完成标记
     多页签章节（例如「视频+课件」已完成、同章「测验」还没做）只看当前页签的 .ans-job
     会误判整章完成，导致点「下一节」被平台弹窗拦下。 */
  const catalogState = () => {
    let doc = document;
    try {
      const topDoc = window.top && window.top.document;
      if (topDoc) doc = topDoc;
    } catch (_) {}
    try {
      const active = (doc.querySelectorAll ? doc.querySelectorAll('.posCatalog_active, .posCatalog_select.active')[0] : null) || null;
      if (!active) return null;
      const cntEl = CXP.qa('.jobUnfinishCount', active)[0] || null;
      let unfinished = 0;
      if (cntEl) {
        const n = Number(cntEl.value);
        if (Number.isFinite(n) && n > 0) unfinished = n;
      }
      const doneIcon = CXP.qa('.icon_Completed, .ans-job-finished', active).length > 0;
      const t = CXP.text(active);
      const done = doneIcon || (t.indexOf('已完成') >= 0 && !UNDONE_MARK.test(t));
      return { unfinished: unfinished, done: done };
    } catch (_) {
      return null;
    }
  };

  N.allTasksDone = () => {
    /* 目录口径优先：整章还有未完成任务点 → 绝不算完成；目录标「已完成」→ 整章完成 */
    const cat = catalogState();
    if (cat) {
      if (cat.unfinished > 0) return false;
      if (cat.done) return true;
    }
    const blocks = CXP.qa('.ans-attach-ct, .ans-job').filter((el) => !CXP.inPanel(el));
    if (blocks.length) {
      const taskBlocks = blocks.filter((b) =>
        (b.classList && b.classList.contains('ans-job-finished')) ||
        !!CXP.q('.ans-job-icon, .ans-job-finished, [aria-label*="任务点"], [title*="任务点"]', b) ||
        /任务点/.test(CXP.text(b))
      );
      const target = taskBlocks.length ? taskBlocks : blocks;
      return target.every(blockIsDone);
    }
    // 当前页签没有任务点容器：退回页面文案（含"未完成"则不判完成）
    const bodyText = CXP.text(document.body);
    if (bodyText.indexOf(DONE_MARK) >= 0 && !UNDONE_MARK.test(bodyText)) return true;
    return false;
  };

  /* 「当前章节还有任务点未完成，是否去完成？」弹窗（点下一节被平台 checkJob 拦下时弹出） */
  const jobTipShown = () => {
    try {
      const tip = CXP.q('#jobFinishTip, .jobFinishTip');
      if (!tip || !CXP.isVisible(tip)) return false;
      if (CXP.text(tip).indexOf('未完成') < 0) return false;
      const next = CXP.q('.nextChapter', tip);
      return !!(next && CXP.isVisible(next));
    } catch (_) {
      return false;
    }
  };

  /* 多页签章节（1课件 / 2视频1 / 3视频2 / … / 测验）：当前页签的任务点全部完成后
     目录 jobUnfinishCount 仍 >0，watchDone 不会切章，也不会自己进入下一个页签。
     这里按页签顺序自动进入下一个未激活页签，让 video/reader/quiz 模块接管。 */
  const currentTabBlocksFinished = () => {
    try {
      let found = 0;
      const frames = CXP.qa('iframe');
      for (let i = 0; i < frames.length; i++) {
        let doc = null;
        try { doc = frames[i].contentDocument; } catch (_) {}
        if (!doc || !doc.querySelectorAll) continue;
        const blocks = Array.prototype.slice.call(doc.querySelectorAll('.ans-attach-ct, .ans-job'));
        for (let j = 0; j < blocks.length; j++) {
          const b = blocks[j];
          found++;
          const fin = (b.classList && b.classList.contains('ans-job-finished')) ||
            !!(b.querySelector && b.querySelector('.ans-job-finished'));
          if (!fin) return false;
        }
      }
      return found > 0;
    } catch (_) {
      return false;
    }
  };

  N.openNextUnfinishedTab = () => {
    if (!CXP.cfg || !CXP.cfg.enabled || CXP.cfg.paused) return false;
    if (!CXP.cfg.nav || !CXP.cfg.nav.autoNext) return false;
    if (window.top !== window) return false;
    if (CXP.pageKind && CXP.pageKind() !== 'study') return false;
    if (Date.now() - (N.quizTabAt || 0) < 30000) return false;
    const cat = catalogState();
    if (!cat || cat.unfinished <= 0 || cat.done) return false;
    if (!currentTabBlocksFinished()) return false;

    const tabs = CXP.qa('li, .prev_tab, .tabList li').filter((el) =>
      !CXP.inPanel(el) && CXP.isVisible(el) && /^\s*\d+/.test(CXP.btnText(el)));
    const activeIdx = tabs.findIndex((el) => /(^|\s)active(\s|$)/.test(String(el.className || '')));
    if (activeIdx < 0) return false;
    const next = tabs.slice(activeIdx + 1).find((el) =>
      !/(^|\s)active(\s|$)/.test(String(el.className || '')));
    if (!next) return false;
    if (/测验/.test(CXP.btnText(next)) && (!CXP.cfg.quiz || !CXP.cfg.quiz.autoAnswer)) return false;
    N.quizTabAt = Date.now();
    CXP.log('当前页签任务点已完成，自动进入下一页签：' + CXP.btnText(next));
    try { next.click(); } catch (_) {}
    return true;
  };
  N.openUnfinishedQuizTab = N.openNextUnfinishedTab;

  N.watchDone = () => {
    if (!CXP.cfg || !CXP.cfg.enabled || !CXP.cfg.nav.autoNext) return;
    if (CXP.pageKind && CXP.pageKind() !== 'study') return;
    if (!N.allTasksDone()) {
      N.doneFiredFor = '';
      N.openNextUnfinishedTab();
      return;
    }

    const key = snapshot();
    if (N.doneFiredFor === key) return;
    if (Date.now() - N.startedAt < 4000) return;   // 刚进页面先等 4 秒，避免瞬间连跳

    N.doneFiredFor = key;
    CXP.log('本页任务点已全部完成，准备切下一节');
    if (window.top === window) {
      N.goNext('task-done', { task: true });
    } else {
      // knowledge/cards 子 iframe 里没有切章按钮，必须上报给顶层学习页执行
      CXP.toTop({ type: 'cmd', cmd: 'next', reason: 'task-done', task: true });
    }
  };

  N.tick = async () => {
    const p = N.pending;
    if (!p || N.running) return;
    if (Date.now() < p.nextAt) return;

    if (!CXP.cfg || !CXP.cfg.enabled || !CXP.cfg.nav.autoNext) { N.pending = null; return; }

    pruneHistory();
    if (N.history.length >= MAX_PER_HOUR()) {
      CXP.log('最近一小时已自动切换 ' + N.history.length + ' 次，暂停自动跳转', 'warn');
      N.pending = null;
      N.gaveUpAt = Date.now();
      return;
    }

    N.running = true;
    try {
      const ok = await N.attempt(p.reason, p.attempts);
      if (ok) {
        N.pending = null;
        N.gaveUpAt = 0;
        CXP.log('已切换到下一节');
        return;
      }
      if (N.blocked) {
        // 本章确实还有未完成任务点：不记失败、不设 5 分钟冷却，
        // 等任务点做完后 watchDone 会重新触发切章
        N.blocked = false;
        N.pending = null;
        return;
      }

      p.attempts += 1;
      if (p.attempts >= MAX_RETRIES()) {
        CXP.log('自动下一节连续失败 ' + p.attempts + ' 次，暂时放弃；可手动切换或点面板按钮', 'warn');
        N.pending = null;
        N.gaveUpAt = Date.now();
        return;
      }

      p.nextAt = Date.now() + RETRY_DELAY();
      CXP.log(Math.round(RETRY_DELAY() / 1000) + ' 秒后重试（' + p.attempts + '/' + MAX_RETRIES() + '）', 'warn');
    } finally {
      N.running = false;
    }
  };

  /** 兼容旧调用点：登记并立刻跑一次 */
  N.goNext = (reason, opts) => {
    const added = N.request(reason, opts);
    const p = N.tick();
    if (p && typeof p.catch === 'function') p.catch(() => {});
    return added;
  };
})();