/* CX Helper · 启动入口：加载配置 → 挂面板 → 各模块轮询 → 批量采集续跑 */
(async () => {
  const CXP = window.CXP;
  if (CXP.__booted) return;
  CXP.__booted = true;

  /* 主世界网络观察器（net-hook.js）回传作业提交接口的真实响应：
     成功是 { status:true, msg:'success!', stuStatus:4, url }，
     失败是 { status:false, msg:'原因' }，stuStatus=5 表示还要点页面确认框。
     这里只收观察器发出的结构化结果，页面伪造的消息最多影响提交判定，不影响其他指令。 */
  try {
    window.addEventListener('message', (e) => {
      if (e.source && e.source !== window) return;
      const d = e.data;
      if (!d || d.__cxpNet !== 1 || d.kind !== 'work-submit' || typeof d.ts !== 'number') return;
      CXP.netResult = d;
      if (d.pending) {
        CXP.log('提交接口已受理（status=true），页面还要点确认弹窗（stuStatus=5）');
      } else if (d.ok) {
        CXP.log('提交成功（服务端响应：' + (d.msg || 'status=true') + '）');
      } else {
        CXP.log('提交被服务端拒绝：' + (d.msg || ('HTTP ' + d.httpStatus)) +
          (d.rateLimited ? '（疑似限流）' : ''), 'warn');
      }
    });
  } catch (_) {}

  await CXP.loadCfg();

  /* 学习通答题页会在 head 内联加密字体（#cxSecretStyle）混淆题干；
     先解码一次，并监听后续注入，保证题干在入库/送 AI 前已是明文。 */
  if (CXP.fontDecode) {
    try { await CXP.fontDecode(); } catch (_) {}
    try {
      let fontTimer = null;
      const mo = new MutationObserver(() => {
        if (fontTimer) return;
        fontTimer = setTimeout(() => {
          fontTimer = null;
          if (CXP.fontDecodeKey && CXP.fontDecodeKey() !== CXP._fontKeyDone) {
            CXP._fontKeyDone = CXP.fontDecodeKey();
            Promise.resolve(CXP.fontDecode()).catch(() => {});
          }
        }, 120);
      });
      mo.observe(document.head || document.documentElement, { childList: true, subtree: true });
      CXP._fontKeyDone = CXP.fontDecodeKey();
    } catch (_) {}
  }

  if (window.top === window) {
    try { CXP.panel.mount(); } catch (e) { console.warn('[CX Helper] 面板挂载失败', e); }
  }

  const kind = CXP.pageKind();

  /* 比对"页面里跑的代码版本"与"扩展清单版本"：
     目录更新了但没在 edge://extensions 点『重新加载』时，两者会不一致。 */
  const manifestVersion = (() => {
    try { return chrome.runtime.getManifest().version; } catch (_) { return ''; }
  })();

  CXP.log('CX Helper v' + CXP.VERSION + ' 启动' +
    (manifestVersion ? '（扩展清单 v' + manifestVersion + '）' : '') +
    ' · ' + location.host + location.pathname + ' · ' + CXP.kindName(kind));

  if (manifestVersion && manifestVersion !== CXP.VERSION) {
    CXP.log('注意：页面代码 v' + CXP.VERSION + ' 与扩展清单 v' + manifestVersion +
      ' 不一致，请在 edge://extensions 点「重新加载」后再刷新本页', 'error');
  }

  if (!CXP.cfg.enabled) CXP.log('总开关处于关闭状态，仅显示面板', 'warn');

  /* AI 配置体检：没开 AI 或没填 Key，题目就只能靠盲猜，是最常见的"答不出来"原因 */
  if (CXP.cfg.ai && CXP.cfg.ai.enabled) {
    const hasKey = !!(CXP.cfg.ai.hasKey || String(CXP.cfg.ai.apiKey || '').trim());
    if (!hasKey) {
      CXP.log('AI 已开启但 API Key 为空：所有题目都不会作答。去设置页填 Key' +
        '（DeepSeek: https://api.deepseek.com/v1 + deepseek-chat）', 'error');
    }
  } else {
    CXP.log('AI 未开启：所有题目都不会作答（设置页 → AI 兜底答题 可开启）', 'warn');
  }

  const timers = [];
  const stopAllTimers = () => {
    while (timers.length) clearInterval(timers.pop());
  };
  const shouldRun = () => {
    if (CXP.health && CXP.health.stale) {
      stopAllTimers();
      return false;
    }
    /* 暂停键：停掉全部自动化循环（视频/文档/答题/切章），手动按钮不受影响 */
    if (CXP.cfg && CXP.cfg.paused) return false;
    return !!(CXP.cfg && CXP.cfg.enabled);
  };

  /* 视频循环：1.5s 一次 */
  timers.push(setInterval(() => {
    if (!shouldRun()) return;
    try {
      const p = CXP.video.tick();
      if (p && typeof p.catch === 'function') p.catch((e) => CXP.log('video 异常：' + e.message, 'error'));
    } catch (e) {
      CXP.log('video 异常：' + e.message, 'error');
    }
  }, 1500));

  /* 文档循环在配置加载后启动，避免已关闭时按默认值翻页。 */
  timers.push(setInterval(() => {
    if (!shouldRun()) return;
    try { CXP.reader.tick(); } catch (_) {}
  }, 400));

  /* 测验循环：2.5s 一次，异步渲染的题型也能捕到 */
  timers.push(setInterval(() => {
    if (!shouldRun()) return;
    try {
      const p = CXP.quiz.tick();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }, 2500));

  /* 章节导航重试循环：2s 一次，只有存在待处理请求时才真正干活 */
  timers.push(setInterval(() => {
    if (!shouldRun()) return;
    try {
      if (!CXP.nav) return;
      const p = CXP.nav.tick();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }, 2000));

  /* 任务点完成监测：PPT/文档/测验类任务点没有"视频播完"事件，
     靠这条循环在所有任务点都显示已完成时切下一节 */
  timers.push(setInterval(() => {
    if (!shouldRun()) return;
    try {
      if (CXP.nav && CXP.nav.watchDone) CXP.nav.watchDone();
    } catch (_) {}
  }, 3000));

  const ALLOWED_CMDS = new Set(['next', 'scroll', 'mark', 'unmark', 'solve', 'submit', 'scan', 'pause', 'resume', 'video_lease']);
  const setPaused = (on) => {
    if (!CXP.cfg) return;
    CXP.cfg.paused = !!on;
  };
  const runAsync = (fn, label) => {
    try {
      const p = fn();
      if (p && typeof p.catch === 'function') {
        p.catch((e) => CXP.log(label + '异常：' + ((e && e.message) || e), 'error'));
      }
    } catch (e) {
      CXP.log(label + '异常：' + ((e && e.message) || e), 'error');
    }
  };

  const dispatchCmd = (d) => {
    if (!d || d.type !== 'cmd' || !ALLOWED_CMDS.has(d.cmd)) return;
    if (d.cmd === 'next' && CXP.nav) runAsync(() => CXP.nav.goNext(d.reason || 'remote', { task: !!d.task }), '切章');
    else if (d.cmd === 'scroll' && CXP.quiz) runAsync(() => CXP.quiz.scrollTo(d.idx), '定位');
    else if (d.cmd === 'mark' && CXP.quiz) runAsync(() => CXP.quiz.markAll(Array.isArray(d.idx) ? d.idx : []), '标黄');
    else if (d.cmd === 'unmark' && CXP.quiz) runAsync(() => CXP.quiz.clearMarks(), '取消标黄');
    else if (d.cmd === 'solve' && CXP.quiz) runAsync(() => CXP.quiz.runNow(), '答题');
    else if (d.cmd === 'submit' && CXP.quiz) runAsync(() => CXP.quiz.submitNow(), '提交');
    else if (d.cmd === 'scan' && CXP.reader) runAsync(() => CXP.reader.scan(), '扫描');
    else if (d.cmd === 'pause') {
      setPaused(true);
      if (CXP.video && CXP.video.pauseAll) runAsync(() => CXP.video.pauseAll(), '暂停');
    } else if (d.cmd === 'resume') {
      setPaused(false);
      if (CXP.video && CXP.video.resumeAll) runAsync(() => CXP.video.resumeAll(), '恢复');
    } else if (d.cmd === 'video_lease') {
      if (CXP.video && CXP.video.setLease) CXP.video.setLease(d.owner);
    }
  };
  CXP._dispatchCmd = dispatchCmd;

  /* 顶层视频租约：同源多视频 iframe 各自上报，只允许一个活跃帧驱动播放，避免来回抢 */
  CXP.videoLease = { owner: '', ts: 0, lastBroadcast: 0 };

  /* 顶层页面代点确认弹窗：学习通的「确认提交？」等弹窗挂在顶层，
     而提交按钮位于作业 iframe，iframe 的 clickConfirm 扫不到顶层文档。 */
  const confirmTopModal = async () => {
    for (let i = 0; i < 6; i++) {
      await CXP.sleep(400);
      if (await CXP.clickConfirm()) break;
    }
  };
  CXP._confirmTopModal = confirmTopModal;

  /* 仅在非扩展模式（Tampermonkey userscript）下启用严格校验的 postMessage 通道；
     扩展模式全部走隔离世界 chrome.runtime 消息，彻底阻断宿主页面伪造指令。 */
  if (!CXP.hasExt) {
    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || d.__cxp !== 1) return;
      if (!e.source || e.source === window) return;
      if (!CXP.isTrustedOrigin(e.origin)) return;
      if (d.type === 'confirm') {
        if (window.top !== window) return;
        if (!CXP.isDescendantWindow(window, e.source)) return;
        runAsync(() => confirmTopModal(), '确认弹窗');
        return;
      }
      if (d.type !== 'cmd' || !ALLOWED_CMDS.has(d.cmd)) return;
      if (window.top === window) {
        if (d.cmd !== 'next') return;
        if (!CXP.isDescendantWindow(window, e.source)) return;
      } else {
        if (e.source !== window.top) return;
      }
      dispatchCmd(d);
    });
  }

  /* 来自扩展后台/设置页的隔离世界指令（校验 sender.id === chrome.runtime.id） */
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((msg, sender, respond) => {
        if (!msg || !msg.type) return;
        if (!sender || sender.id !== chrome.runtime.id) return;

        if (msg.type === 'cx_cmd_relay') {
          dispatchCmd(msg.payload);
          respond({ ok: true });
          return;
        }

        if (window.top !== window) return;

        if (msg.type === 'cx_top_relay') {
          const p = msg.payload;
          if (p && typeof p === 'object') {
            if (p.type === 'log' && CXP.panel && CXP.panel.push) CXP.panel.push(p.line);
            else if (p.type === 'status') CXP.toTop(p);
            else if (p.type === 'cmd' && p.cmd === 'next') dispatchCmd(p);
            else if (p.type === 'confirm') runAsync(() => confirmTopModal(), '确认弹窗');
            else if (p.type === 'video_claim') {
              const lease = CXP.videoLease;
              const now = Date.now();
              let changed = false;
              if (typeof p.id === 'string' && p.id) {
                if (p.op === 'release' && lease.owner === p.id) {
                  lease.owner = '';
                  lease.ts = 0;
                  changed = true;
                } else if (p.op === 'playing' || !lease.owner || now - lease.ts > 15000) {
                  if (lease.owner !== p.id) changed = true;
                  lease.owner = p.id;
                  lease.ts = now;
                } else if (lease.owner === p.id) {
                  lease.ts = now;
                }
              }
              /* 变更（含释放租约 owner=''）立即广播；持有者未变时按 1.2s 心跳广播，
                 让各帧持续刷新 V.leaseAt，不会 15 秒后误判租约过期又一起抢播 */
              if (changed || (lease.owner && now - lease.lastBroadcast > 1200)) {
                lease.lastBroadcast = now;
                CXP.broadcast({ type: 'cmd', cmd: 'video_lease', owner: lease.owner || '' });
              }
            }
          }
          respond({ ok: true });
          return;
        }

        if (msg.type === 'cx_quiz_run') {
          CXP.broadcast({ type: 'cmd', cmd: 'solve' });
          respond({ ok: true });
          return true;
        }

        /* 设置页「页面快照」按钮：只由顶层 frame 汇总整页信息 */
        if (msg.type === 'cx_snapshot') {
          try {
            if (!CXP.snapshot || !CXP.snapshot.collect) {
              respond({ ok: false, error: '快照模块未加载' });
              return true;
            }
            respond({ ok: true, snapshot: CXP.snapshot.collect() });
          } catch (e) {
            respond({ ok: false, error: String((e && e.message) || e) });
          }
          return true;
        }
      });
    }
  } catch (_) {}
})();
