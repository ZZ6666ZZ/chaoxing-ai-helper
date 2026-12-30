/* CX Helper · 后台保活（world:MAIN, document_start）
   目标：标签页切到后台 / 窗口最小化时，学习通视频仍继续播放、进度照常推进。

   1) Page Visibility 伪装
      - document.hidden=false、visibilityState='visible'（含 webkit 前缀）、hasFocus()=true
      - 在 window 捕获阶段拦截 visibilitychange / webkitvisibilitychange（document_start 先于页面注册）
        页面自己的「切后台就暂停」逻辑永远收不到事件
   2) 极低音量保活音频
      - Chrome 会节流/冻结「隐藏且无声」的标签页；用 WebAudio 输出一路几乎听不见的
        微弱正弦（≈ -54 dBFS），让标签页保持「正在发声」的活跃状态，不被降频/冻结
      - 受自动播放策略限制，用户首次点击/按键/触摸后 resume；此后每 5 秒自愈一次
   状态写在 <html data-cxp-keepalive="armed|audio|none">，便于排障与快照读取 */
(() => {
  const W = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
  if (!W || W.__cxpKeepAlive) return;
  W.__cxpKeepAlive = true;

  const doc = W.document;
  const mark = (v) => {
    try { if (doc && doc.documentElement) doc.documentElement.setAttribute('data-cxp-keepalive', v); } catch (_) {}
  };

  /* ---------- 1) Page Visibility 伪装 ---------- */
  try {
    if (doc) {
      const def = (prop, value) => {
        try { Object.defineProperty(doc, prop, { configurable: true, get: () => value }); } catch (_) {}
      };
      def('hidden', false);
      def('visibilityState', 'visible');
      def('webkitHidden', false);
      def('webkitVisibilityState', 'visible');
      try { doc.hasFocus = () => true; } catch (_) {}
    }
  } catch (_) {}

  try {
    const block = (e) => {
      try { e.stopImmediatePropagation(); } catch (_) {}
      try { e.stopPropagation(); } catch (_) {}
    };
    W.addEventListener('visibilitychange', block, true);
    W.addEventListener('webkitvisibilitychange', block, true);
  } catch (_) {}

  /* ---------- 2) 极低音量保活音频（仅顶层 frame 一路，够整个标签页用） ---------- */
  let isTop = false;
  try { isTop = (W.top === W); } catch (_) { isTop = false; }

  let actx = null;
  let osc = null;
  let gain = null;

  const ensureAudio = () => {
    try {
      if (!actx) {
        const AC = W.AudioContext || W.webkitAudioContext;
        if (!AC) { mark('none'); return false; }
        actx = new AC();
        try {
          actx.onstatechange = () => {
            try { mark(actx.state === 'running' ? 'audio' : 'armed'); } catch (_) {}
          };
        } catch (_) {}
        osc = actx.createOscillator();
        gain = actx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.value = 0.002;   /* ≈ -54 dBFS：听不见，但足以让 Chrome 认为标签页在发声 */
        osc.connect(gain);
        gain.connect(actx.destination);
        osc.start();
      }
      if (actx.state === 'suspended' || actx.state === 'interrupted') {
        try {
          const p = actx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {}
      }
      const running = actx.state === 'running';
      mark(running ? 'audio' : 'armed');
      return running;
    } catch (_) {
      mark('none');
      return false;
    }
  };

  /* 自动播放策略：首次用户手势后启动/恢复；此前保持待命（子 frame 不创建音频） */
  const kick = () => { try { if (isTop) ensureAudio(); } catch (_) {} };
  if (isTop) {
    try {
      ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'click', 'wheel', 'scroll'].forEach((ev) => {
        W.addEventListener(ev, kick, true);
      });
    } catch (_) {}

    /* 后台节流下依然尽量自愈（5 秒一次；若被挂起，用户手势到来也会再次唤醒） */
    try { W.setInterval(kick, 5000); } catch (_) {}
  }

  /* DOM 就绪后再标一次（document_start 时 documentElement 可能还没建好） */
  try {
    if (isTop && doc && doc.readyState === 'loading' && doc.addEventListener) {
      doc.addEventListener('DOMContentLoaded', () => {
        mark(actx && actx.state === 'running' ? 'audio' : 'armed');
      }, { once: true });
    }
  } catch (_) {}

  mark(isTop ? 'armed' : 'child');
})();
