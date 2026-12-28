/* CX Helper · 页面结构快照
   学习通改版 / 自动化失灵时用来快速定位：页面与框架信息、关键选择器命中数、
   DOM 骨架摘要、各模块运行状态、脱敏后的配置与最近日志，导出为 JSON 文件。
   导出前统一脱敏（Bearer / sk- / apiKey / token 等），不把凭证写进快照。 */
(() => {
  const CXP = window.CXP;
  if (CXP.__snapshotReady) return;
  CXP.__snapshotReady = true;

  const PROBE_SELECTORS = [
    '.questionLi', '.TiMu', '.questionItem', '.mark_item',
    '.ans-videoquiz', '#videoquiz',
    '.ans-job', '.ans-attach-ct', '.ncells', '.posCatalog_select', '.catalog_sbar',
    'video', 'iframe',
    '#submitBtn', '.submitBtn', '.completeBtn', '.tiJiao'
  ];

  const redact = (s) => String(s == null ? '' : s)
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, '$1***')
    .replace(/sk-[A-Za-z0-9._-]{6,}/gi, 'sk-***')
    .replace(/("?(?:api[_-]?key|apikey|secret|password|token)"?\s*[:=]\s*"?)[^"\s,&}]{6,}/gi, '$1***');

  const count = (doc, sel) => {
    try { return doc.querySelectorAll(sel).length; } catch (_) { return 0; }
  };

  /* DOM 骨架：只保留标签 / id / 前两个 class，限制深度与节点数，跳过脚本与面板自身 */
  const outline = (root, opts) => {
    const o = opts || {};
    const maxDepth = o.maxDepth == null ? 3 : o.maxDepth;
    const budget = { n: o.maxNodes || 70 };
    const out = [];
    const skip = /^(script|style|noscript|template|link|meta|svg|path|canvas)$/i;
    const label = (el) => {
      const tag = el.tagName ? String(el.tagName).toLowerCase() : '?';
      let s = tag;
      if (el.id) s += '#' + el.id;
      if (typeof el.className === 'string') {
        const cls = el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2);
        if (cls.length) s += '.' + cls.join('.');
      }
      return s;
    };
    const walk = (el, depth) => {
      if (!el || budget.n <= 0 || depth > maxDepth) return;
      const tag = el.tagName ? String(el.tagName).toLowerCase() : '';
      if (!tag || skip.test(tag) || el.id === 'cxp-panel') return;
      budget.n--;
      out.push('  '.repeat(depth) + label(el));
      if (depth === maxDepth) return;
      const kids = el.children || [];
      for (let i = 0; i < kids.length && budget.n > 0; i++) walk(kids[i], depth + 1);
    };
    walk(root, 0);
    return out;
  };

  const summarizeFrames = (win, depth, out) => {
    if (!win || depth > 4 || out.length > 24) return;
    let doc = null;
    let href = '';
    try {
      doc = win.document;
      href = String(win.location.href || '');
    } catch (_) {
      out.push({ depth: depth, href: '(cross-origin)', sameOrigin: false });
      return;
    }
    try {
      out.push({
        depth: depth,
        href: href.slice(0, 240),
        title: String((doc && doc.title) || '').slice(0, 80),
        sameOrigin: true,
        questions: count(doc, '.questionLi, .TiMu, .questionItem, .mark_item'),
        videos: count(doc, 'video'),
        iframes: count(doc, 'iframe')
      });
      const n = win.frames && win.frames.length ? win.frames.length : 0;
      for (let i = 0; i < n; i++) summarizeFrames(win.frames[i], depth + 1, out);
    } catch (_) {}
  };

  const sanitizeCfg = () => {
    try {
      const c = JSON.parse(JSON.stringify(CXP.cfg || {}));
      if (c.ai) {
        c.ai.hasKey = !!(c.ai.hasKey || c.ai.apiKey);
        c.ai.apiKey = '';
      }
      return c;
    } catch (_) {
      return {};
    }
  };

  const collectState = () => {
    const q = CXP.quiz || {};
    let video = null;
    try {
      const el = CXP.video && CXP.video.el;
      video = el ? {
        present: true,
        time: Number(el.currentTime) || 0,
        dur: Number(el.duration) || 0,
        rate: Number(el.playbackRate) || 0,
        paused: !!el.paused,
        muted: !!el.muted
      } : { present: false };
    } catch (_) { video = null; }
    const nr = CXP.netResult || null;
    return {
      enabled: !!(CXP.cfg && CXP.cfg.enabled),
      paused: !!(CXP.cfg && CXP.cfg.paused),
      quiz: {
        total: q.total || 0,
        answered: q.answered || 0,
        exam: !!q.exam,
        submitted: !!q.submitted,
        running: !!q.running,
        submitAttempts: q.submitAttempts || 0,
        lastSubmitError: q.lastSubmitError || ''
      },
      video: video,
      solver: (CXP.solver && CXP.solver.stats)
        ? { ai: CXP.solver.stats.ai || 0, miss: CXP.solver.stats.miss || 0 }
        : null,
      netResult: nr ? {
        ts: nr.ts,
        ok: !!nr.ok,
        pending: !!nr.pending,
        stuStatus: nr.stuStatus,
        msg: redact(nr.msg || '').slice(0, 120)
      } : null
    };
  };

  const collect = () => {
    const frames = [];
    try { summarizeFrames(window, 0, frames); } catch (_) {}
    const selectors = {};
    PROBE_SELECTORS.forEach((s) => { selectors[s] = count(document, s); });
    return {
      tool: 'cx-helper',
      version: CXP.VERSION || '',
      ts: new Date().toISOString(),
      page: {
        href: String(location.href || '').slice(0, 300),
        title: String(document.title || '').slice(0, 120),
        host: String(location.host || ''),
        kind: CXP.pageKind ? CXP.pageKind() : '',
        isTop: window.top === window
      },
      env: {
        ua: String((typeof navigator !== 'undefined' && navigator.userAgent) || ''),
        viewport: {
          w: Number(window.innerWidth) || 0,
          h: Number(window.innerHeight) || 0,
          dpr: Number(window.devicePixelRatio) || 1
        },
        lang: String((typeof navigator !== 'undefined' && navigator.language) || '')
      },
      frames: frames,
      selectors: selectors,
      dom: outline(document.body, { maxDepth: 3, maxNodes: 70 }),
      state: collectState(),
      cfg: sanitizeCfg(),
      logs: (CXP.logs || []).slice(-100).map((l) => ({
        t: l.t,
        level: l.level || 'info',
        from: l.from || '',
        msg: redact(l.msg || '').slice(0, 300)
      }))
    };
  };

  const pad = (n) => String(n).padStart(2, '0');
  const stamp = () => {
    const d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  };

  const download = () => {
    const snap = collect();
    const json = JSON.stringify(snap, null, 2);
    const filename = 'cx-snapshot-' + stamp() + '.json';
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(() => {
      try { a.remove(); } catch (_) {}
      try { URL.revokeObjectURL(url); } catch (_) {}
    }, 1500);
    return { filename: filename, bytes: json.length, snapshot: snap };
  };

  CXP.snapshot = { collect: collect, download: download, redact: redact };
})();
