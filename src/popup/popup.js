/* CX Helper · 设置页逻辑（popup 与 options 共用同一份页面） */
(() => {
  const $ = (id) => document.getElementById(id);

  const PATH_IDS = [
    'enabled',
    'video.autoPlay', 'video.muted', 'video.speed', 'video.skipIntroSec', 'video.minTaskDurationSec', 'video.onlyTaskPoint', 'video.quizAuto', 'video.guessOnMiss',
    'nav.autoNext', 'nav.delayMs', 'nav.maxPerHour', 'nav.maxRetries', 'nav.retryDelayMs',
    'quiz.autoAnswer', 'quiz.autoSubmit', 'quiz.submitOnlyWhenSolved', 'quiz.submitAnyway', 'quiz.submitWaitSeconds',
    'reader.autoScroll',
    'exam.guard', 'exam.autoAnswer',
    'ai.enabled', 'ai.provider', 'ai.baseUrl', 'ai.apiKey', 'ai.model', 'ai.batchSize'
  ];

  const clone = (o) => JSON.parse(JSON.stringify(o));

  const deepMerge = (base, patch) => {
    if (!patch || typeof patch !== 'object') return base;
    Object.keys(patch).forEach((k) => {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
      const v = patch[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        base[k] = deepMerge(base[k] && typeof base[k] === 'object' ? base[k] : {}, v);
      } else base[k] = v;
    });
    return base;
  };

  const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
  const setPath = (obj, path, val) => {
    const ks = path.split('.');
    const last = ks.pop();
    const t = ks.reduce((o, k) => (o[k] = o[k] || {}), obj);
    t[last] = val;
  };

  /* ---------------- 扩展 API 降级封装 ---------------- */
  const hasChrome = () => typeof chrome !== 'undefined' && !!(chrome.storage && chrome.storage.local);
  let cachedSecrets = { aiApiKey: '' };

  const applySecretsToCfg = (target, sec) => {
    const s = sec && typeof sec === 'object' ? sec : {};
    const key = String(s.aiApiKey || (target.ai && target.ai.apiKey) || '').trim();
    cachedSecrets = { aiApiKey: key };
    if (target.ai) {
      target.ai.apiKey = key;
      target.ai.hasKey = !!key;
    }
    return target;
  };

  const splitCfgAndSecrets = (value) => {
    const pub = clone(value);
    const aiApiKey = String((pub.ai && pub.ai.apiKey) || '').trim();
    cachedSecrets = { aiApiKey };
    if (pub.ai) {
      pub.ai.apiKey = '';
      pub.ai.hasKey = !!aiApiKey;
    }
    /* 本地题库与外部题库已移除：清理历史遗留字段 */
    delete pub.bank;
    delete pub.tiku;
    return { pub, secrets: { aiApiKey } };
  };

  const store = {
    readCfg() {
      return new Promise((resolve) => {
        if (hasChrome()) {
          try {
            chrome.storage.local.get(['cx_cfg', 'cx_secrets'], (r) => {
              if (chrome.runtime && chrome.runtime.lastError) return resolve({ cfg: null, secrets: null });
              resolve({ cfg: (r && r.cx_cfg) || null, secrets: (r && r.cx_secrets) || null });
            });
          } catch (_) {
            resolve({ cfg: null, secrets: null });
          }
          return;
        }
        try {
          resolve({ cfg: JSON.parse(localStorage.getItem('cx_cfg') || 'null'), secrets: null });
        } catch (_) {
          resolve({ cfg: null, secrets: null });
        }
      });
    },
    writeCfg(value) {
      return new Promise((resolve) => {
        if (hasChrome()) {
          const { pub, secrets } = splitCfgAndSecrets(value);
          try {
            chrome.storage.local.set({ cx_cfg: pub, cx_secrets: secrets }, () => {
              if (chrome.runtime && chrome.runtime.lastError) return resolve(false);
              resolve(true);
            });
          } catch (_) {
            resolve(false);
          }
          return;
        }
        try { localStorage.setItem('cx_cfg', JSON.stringify(value)); resolve(true); }
        catch (_) { resolve(false); }
      });
    }
  };

  let cfg = clone(window.CX_DEFAULTS);
  let saveTimer = null;
  let pendingSave = false;

  /* 配置里存毫秒，设置页按秒显示与填写（如 15000ms ↔ 15 秒） */
  const SEC_FIELDS = {
    'nav.delayMs': { min: 3, fallback: 6 },
    'nav.retryDelayMs': { min: 2, fallback: 5 }
  };
  const msToSec = (ms) => Math.round((Number(ms) || 0) / 100) / 10;
  const secToMs = (sec, spec) => Math.round(Math.max(spec.min, Number(sec) || spec.fallback) * 1000);

  const flushSave = async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!pendingSave) return true;
    pendingSave = false;
    return store.writeCfg(cfg);
  };

  const scheduleSave = (delayMs) => {
    pendingSave = true;
    if (saveTimer) clearTimeout(saveTimer);
    if (!delayMs) return flushSave();
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void flushSave();
    }, delayMs);
    return Promise.resolve(true);
  };

  const isLoopbackHost = (host) => {
    const h = String(host || '').toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
  };

  const validateEndpointUrl = (url) => {
    let u;
    try { u = new URL(String(url || '').trim()); } catch (_) { return { ok: false, error: '接口地址格式无效' }; }
    if (u.username || u.password) return { ok: false, error: '接口地址不允许内嵌账号密码' };
    if (u.protocol === 'https:') {
      if (/(?:^|\.)chaoxing\.com$/i.test(u.hostname)) return { ok: false, error: '禁止把课程站域名设为接口地址' };
      return { ok: true, pattern: u.protocol + '//' + u.hostname + '/*' };
    }
    if (u.protocol === 'http:' && isLoopbackHost(u.hostname)) {
      return { ok: true, pattern: u.protocol + '//' + u.hostname + '/*' };
    }
    return { ok: false, error: '仅允许 HTTPS 或本机回环地址（127.0.0.1 / localhost），拒绝明文 HTTP' };
  };

  /** 直接在用户手势中请求权限，避免前置 await 丢失 user gesture；已授权时浏览器会直接返回 true */
  const ensureOrigin = async (url) => {
    const check = validateEndpointUrl(url);
    if (!check.ok) return { ok: false, error: check.error };
    if (!(typeof chrome !== 'undefined' && chrome.permissions)) return { ok: true };
    const pattern = check.pattern;
    try {
      const granted = await chrome.permissions.request({ origins: [pattern] });
      return granted ? { ok: true } : { ok: false, error: '未获得 ' + url + ' 的访问授权' };
    } catch (_) {
      try {
        const has = await chrome.permissions.contains({ origins: [pattern] });
        return has ? { ok: true } : { ok: false, error: '未获得 ' + url + ' 的访问授权' };
      } catch (_2) {
        return { ok: false, error: '未获得 ' + url + ' 的访问授权' };
      }
    }
  };

  const setAiResult = (text, kind) => {
    const el = $('aiResult');
    if (!el) return;
    el.textContent = text;
    el.className = 'hint' + (kind ? ' ' + kind : '');
  };

  const setBatchInfo = (text, kind) => {
    const el = $('batchInfo');
    if (!el) return;
    el.textContent = text;
    el.className = 'hint' + (kind ? ' ' + kind : '');
  };

  const download = (text, filename) => {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const PROVIDERS = window.CX_PROVIDERS || {};

  const fillProviderOptions = () => {
    const sel = $('ai.provider');
    if (!sel) return;
    sel.innerHTML = Object.keys(PROVIDERS)
      .map((k) => '<option value="' + k + '">' + PROVIDERS[k].label + '</option>')
      .join('');
  };

  const refreshSpeed = () => {
    $('speedVal').textContent = Number(cfg.video.speed).toFixed(2).replace(/\.?0+$/, '') + 'x';
  };

  /* ---------------- 配置项绑定 ---------------- */
  const isTextLike = (el) => {
    if (!el || el.tagName === 'SELECT') return false;
    return el.type === 'text' || el.type === 'password' || el.type === 'number' || el.type === 'url' || el.type === 'search';
  };

  const syncModelSelect = () => {
    const sel = $('aiModelList');
    if (!sel) return;
    const m = cfg.ai && cfg.ai.model;
    sel.value = Array.from(sel.options).some((o) => o.value === m) ? m : '';
  };

  const syncInputs = () => {
    const active = document.activeElement;
    PATH_IDS.forEach((path) => {
      const el = $(path);
      if (!el) return;
      if (el === active && isTextLike(el)) return;
      const val = getPath(cfg, path);
      if (el.type === 'checkbox') el.checked = !!val;
      else if (SEC_FIELDS[path]) el.value = val == null || val === '' ? '' : msToSec(val);
      else el.value = val == null ? '' : val;
    });
    refreshSpeed();
    syncModelSelect();
    document.body.classList.toggle('off', !cfg.enabled);
  };

  const bind = () => {
    syncInputs();
    PATH_IDS.forEach((path) => {
      const el = $(path);
      if (!el) return;

      const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
      const debounceMs = isTextLike(el) ? 300 : 0;

      el.addEventListener(ev, async () => {
        let v = el.type === 'checkbox' ? el.checked : el.value;
        if (el.type === 'number' || el.type === 'range') v = Number(v);
        if (SEC_FIELDS[path]) v = secToMs(v, SEC_FIELDS[path]);
        if (path === 'fuzzyThreshold') v = Math.min(1, Math.max(0.5, Number(v) || 0.82));
        if (path === 'ai.batchSize') v = Math.min(10, Math.max(1, Number(v) || 6));
        if (path === 'nav.maxPerHour') v = Math.min(200, Math.max(5, Math.round(Number(v) || 60)));

        setPath(cfg, path, v);
        if (path === 'ai.model') syncModelSelect();
        if (path === 'enabled') document.body.classList.toggle('off', !v);
        if (path === 'video.speed') refreshSpeed();
        if (path === 'exam.guard' && v) setAiResult('');

        if (path === 'ai.provider') {
          const preset = PROVIDERS[v] || {};
          if (preset.baseUrl) {
            cfg.ai.baseUrl = preset.baseUrl;
            cfg.ai.model = preset.model;
            if ($('ai.baseUrl')) $('ai.baseUrl').value = preset.baseUrl;
            if ($('ai.model')) $('ai.model').value = preset.model;
          }
          let perm = { ok: true };
          if (cfg.ai.enabled && cfg.ai.baseUrl) perm = await ensureOrigin(cfg.ai.baseUrl);
          await scheduleSave(0);
          if (cfg.ai.enabled) {
            setAiResult(perm.ok ? '已切换到 ' + preset.label + '，记得填 Key' : perm.error, perm.ok ? 'ok' : 'err');
          }
          return;
        }

        if (path === 'ai.enabled' && v) {
          const perm = await ensureOrigin(cfg.ai.baseUrl);
          await scheduleSave(0);
          setAiResult(perm.ok ? '已授权 ' + cfg.ai.baseUrl : perm.error, perm.ok ? 'ok' : 'err');
          return;
        }

        await scheduleSave(debounceMs);
      });

      if (debounceMs > 0) {
        el.addEventListener('blur', () => { void flushSave(); });
      }

      // URL 输入框只在失焦/回车（change）时申请权限，避免每敲一个字符就弹授权框
      if (path === 'ai.baseUrl') {
        el.addEventListener('change', async () => {
          await flushSave();
          if (!cfg.ai.enabled || !cfg.ai.baseUrl) return;
          const perm = await ensureOrigin(cfg.ai.baseUrl);
          setAiResult(perm.ok ? '已授权 ' + cfg.ai.baseUrl : perm.error, perm.ok ? 'ok' : 'err');
        });
      }
    });

    window.addEventListener('beforeunload', () => { void flushSave(); });
  };

  /* ---------------- AI 自检 ---------------- */
  const bindAi = () => {
    $('aiTest').addEventListener('click', async () => {
      if (!cfg.ai.enabled) return setAiResult('请先打开「启用」开关', 'err');
      if (!cfg.ai.apiKey) return setAiResult('请填写 API Key', 'err');
      if (!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage)) {
        return setAiResult('需要以扩展方式加载后才能测试 AI', 'err');
      }

      setAiResult('测试中…');
      const perm = await ensureOrigin(cfg.ai.baseUrl);
      if (!perm.ok) return setAiResult(perm.error, 'err');
      await scheduleSave(0);

      let res = null;
      try {
        res = await chrome.runtime.sendMessage({
          type: 'cx_ai_answer',
          payload: {
            questions: [{
              i: 1,
              question: 'Python 中用于定义函数的关键字是哪一个？',
              kind: '单选',
              options: ['A. def', 'B. func', 'C. function', 'D. lambda']
            }]
          }
        });
      } catch (e) {
        return setAiResult('后台无响应：' + e.message, 'err');
      }

      if (!res) return setAiResult('后台无响应（service worker 可能未唤醒）', 'err');
      if (res.error) return setAiResult('失败：' + res.error, 'err');
      setAiResult('成功 · ' + (res.model || cfg.ai.model) + ' → ' + res.answer, 'ok');
    });
  };

  /* ---------------- 拉取可用模型列表 ---------------- */
  const MODEL_CACHE_KEY = 'cx_ai_models_cache';

  /* 模型按「能不能拿来答题」分类：翻译 / 向量 / 重排 / 语音 / 审核类不适用于问答，
     选错会被服务商直接拒（HTTP 400），所以在列表里标出来并排到最后 */
  const NON_CHAT_PATTERNS = [
    { re: /translat/i, tag: '翻译类' },
    { re: /(^|[-_.])mt([-_.]|$)/i, tag: '翻译类' },
    { re: /embed|bge|rerank/i, tag: '向量/重排' },
    { re: /tts|asr|speech|whisper|voice|realtime|real-time/i, tag: '语音类' },
    { re: /moderation|safety|guard/i, tag: '内容审核' }
  ];

  const modelTag = (id) => {
    const name = String(id || '');
    for (const p of NON_CHAT_PATTERNS) if (p.re.test(name)) return p.tag;
    return '';
  };

  const readModelCache = () => new Promise((resolve) => {
    if (hasChrome()) {
      try {
        chrome.storage.local.get([MODEL_CACHE_KEY], (r) => {
          if (chrome.runtime && chrome.runtime.lastError) return resolve(null);
          resolve((r && r[MODEL_CACHE_KEY]) || null);
        });
      } catch (_) { resolve(null); }
      return;
    }
    try { resolve(JSON.parse(localStorage.getItem(MODEL_CACHE_KEY) || 'null')); } catch (_) { resolve(null); }
  });

  const writeModelCache = (cache) => new Promise((resolve) => {
    if (hasChrome()) {
      try { chrome.storage.local.set({ [MODEL_CACHE_KEY]: cache }, () => resolve()); } catch (_) { resolve(); }
      return;
    }
    try { localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify(cache)); } catch (_) {}
    resolve();
  });

  const fillModelList = (models, current) => {
    const sel = $('aiModelList');
    if (!sel) return;
    const list = Array.isArray(models) ? models : [];
    sel.innerHTML = '';
    const tip = document.createElement('option');
    tip.value = '';
    tip.textContent = list.length ? '选择模型（' + list.length + ' 个）' : '点「拉取模型」获取';
    sel.appendChild(tip);

    /* 能答题的排前面，不能答题的排后面（同类保持原有顺序） */
    const chat = [];
    const other = [];
    list.forEach((m) => {
      const tag = modelTag(m);
      (tag ? other : chat).push({ id: m, tag: tag });
    });

    chat.concat(other).forEach((it) => {
      const o = document.createElement('option');
      o.value = it.id;
      o.textContent = it.tag ? it.id + '（' + it.tag + '，不适合答题）' : it.id;
      sel.appendChild(o);
    });

    sel.value = current && list.includes(current) ? current : '';
  };

  const bindAiModels = () => {
    if (!$('aiFetchModels')) return;
    $('aiFetchModels').addEventListener('click', async () => {
      if (!cfg.ai.enabled) return setAiResult('请先打开「启用」开关', 'err');
      if (!cfg.ai.apiKey) return setAiResult('请填写 API Key', 'err');
      if (!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage)) {
        return setAiResult('需要以扩展方式加载后才能拉取模型', 'err');
      }

      setAiResult('正在拉取模型列表…');
      const perm = await ensureOrigin(cfg.ai.baseUrl);
      if (!perm.ok) return setAiResult(perm.error, 'err');
      await scheduleSave(0);

      let res = null;
      try { res = await chrome.runtime.sendMessage({ type: 'cx_ai_models' }); }
      catch (e) { return setAiResult('后台无响应：' + e.message, 'err'); }
      if (!res) return setAiResult('后台无响应（service worker 可能未唤醒）', 'err');
      if (res.error) return setAiResult('拉取失败：' + res.error, 'err');

      fillModelList(res.models, cfg.ai.model);
      await writeModelCache({ baseUrl: cfg.ai.baseUrl, models: res.models });
      setAiResult('拉取成功：' + res.models.length + ' 个模型，可直接下拉选择', 'ok');
    });

    const sel = $('aiModelList');
    if (sel) {
      sel.addEventListener('change', async () => {
        const v = sel.value;
        if (!v) return;
        cfg.ai.model = v;
        if ($('ai.model')) $('ai.model').value = v;
        await scheduleSave(0);
        setAiResult('已选用模型：' + v, 'ok');
      });
    }

    /* 上次拉过的列表按 Base URL 缓存，打开设置页就能直接选 */
    void readModelCache().then((cache) => {
      if (cache && cache.baseUrl === cfg.ai.baseUrl && Array.isArray(cache.models)) {
        fillModelList(cache.models, cfg.ai.model);
      } else {
        fillModelList([], cfg.ai.model);
      }
    });
  };

  /* ---------------- 运行日志看板 ---------------- */
  const LOG_KEY = 'cx_logs';
  const LOG_LEVEL_LABEL = { info: '信息', warn: '警告', error: '错误' };
  let logLines = [];
  let logLevel = 'all';
  let logKeyword = '';

  const fmtLogTime = (t) => {
    const d = new Date(Number(t) || Date.now());
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  };

  const readLogs = () => new Promise((resolve) => {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({ type: 'cx_log_read' }, (res) => {
          const err = chrome.runtime && chrome.runtime.lastError;
          if (err || !res || !res.ok) return resolve([]);
          resolve(Array.isArray(res.lines) ? res.lines : []);
        });
        return;
      } catch (_) {}
    }
    resolve(Array.isArray(window.CXP && window.CXP.logs) ? window.CXP.logs.slice() : []);
  });

  const renderLogs = (lines) => {
    logLines = Array.isArray(lines) ? lines : [];
    const box = $('logList');
    if (!box) return;
    const stat = $('logStat');
    if (stat) {
      const errs = logLines.filter((l) => l && l.level === 'error').length;
      const warns = logLines.filter((l) => l && l.level === 'warn').length;
      stat.textContent = logLines.length + ' 条 · 错误 ' + errs + ' · 警告 ' + warns;
    }
    const kw = logKeyword.trim().toLowerCase();
    const shown = logLines.filter((l) => {
      if (!l || typeof l !== 'object') return false;
      if (logLevel !== 'all' && l.level !== logLevel) return false;
      if (kw && !((l.msg || '') + ' ' + (l.from || '') + ' ' + (l.src || '')).toLowerCase().includes(kw)) return false;
      return true;
    }).slice(-200).reverse();

    box.innerHTML = '';
    if (!shown.length) {
      const empty = document.createElement('div');
      empty.className = 'log-empty';
      empty.textContent = logLines.length ? '没有匹配的日志' : '暂无日志，打开学习通页面后会自动汇总到这里';
      box.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    shown.forEach((l) => {
      const row = document.createElement('div');
      row.className = 'log-line';

      const t = document.createElement('span');
      t.className = 'log-t';
      t.textContent = fmtLogTime(l.t);

      const lv = document.createElement('span');
      lv.className = 'log-lv ' + (LOG_LEVEL_LABEL[l.level] ? l.level : 'info');
      lv.textContent = LOG_LEVEL_LABEL[l.level] || '信息';

      const from = document.createElement('span');
      from.className = 'log-from';
      from.textContent = (l.src === 'background' ? '后台/' : '') + (l.from || l.src || '');
      from.title = (l.src || '') + ' · ' + (l.from || '');

      const msg = document.createElement('span');
      msg.className = 'log-msg';
      msg.textContent = String(l.msg || '');

      row.appendChild(t);
      row.appendChild(lv);
      row.appendChild(from);
      row.appendChild(msg);
      frag.appendChild(row);
    });
    box.appendChild(frag);
  };

  const bindLogs = () => {
    if (!$('logList')) return;
    const levels = $('logLevels');
    if (levels) {
      levels.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest && e.target.closest('button[data-level]');
        if (!btn) return;
        logLevel = btn.getAttribute('data-level') || 'all';
        levels.querySelectorAll('button[data-level]').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderLogs(logLines);
      });
    }
    const search = $('logSearch');
    if (search) {
      search.addEventListener('input', () => {
        logKeyword = search.value || '';
        renderLogs(logLines);
      });
    }
    if ($('logRefresh')) $('logRefresh').addEventListener('click', () => { void readLogs().then(renderLogs); });
    if ($('logCopy')) $('logCopy').addEventListener('click', async () => {
      const text = logLines
        .map((l) => fmtLogTime(l.t) + ' [' + (l.level || 'info') + '] ' + (l.from || '') + ' ' + (l.msg || ''))
        .join('\n');
      const btn = $('logCopy');
      try {
        await navigator.clipboard.writeText(text || '暂无日志');
        btn.textContent = '已复制';
      } catch (_) {
        btn.textContent = '复制失败';
      }
      setTimeout(() => { btn.textContent = '复制'; }, 1500);
    });
    if ($('logExport')) $('logExport').addEventListener('click', () => {
      download(JSON.stringify(logLines, null, 2), 'cx-logs-' + new Date().toISOString().slice(0, 10) + '.json');
    });
    if ($('logSnapshot')) $('logSnapshot').addEventListener('click', async () => {
      const btn = $('logSnapshot');
      const prev = btn.textContent;
      const setHint = (t) => { if ($('hint')) $('hint').textContent = t; };
      try {
        if (!(typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query && chrome.tabs.sendMessage)) {
          throw new Error('需以扩展方式加载');
        }
        btn.disabled = true;
        btn.textContent = '生成中…';
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const tab = tabs && tabs[0];
        if (!tab || !tab.id) throw new Error('未找到当前标签页');
        const res = await chrome.tabs.sendMessage(tab.id, { type: 'cx_snapshot' }, { frameId: 0 });
        if (!res || !res.ok || !res.snapshot) throw new Error((res && res.error) || '当前页面未响应');
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
          pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
        download(JSON.stringify(res.snapshot, null, 2), 'cx-snapshot-' + stamp + '.json');
        btn.textContent = '已导出';
        setHint('页面结构快照已保存到下载目录（敏感信息已脱敏）。');
      } catch (e) {
        btn.textContent = '不可用';
        setHint('导出快照失败：' + ((e && e.message) || e) + '（请在已打开的学习通页面使用）');
      }
      setTimeout(() => { btn.disabled = false; btn.textContent = prev; }, 1800);
    });
    let armed = false;
    if ($('logClear')) $('logClear').addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        $('logClear').textContent = '再点一次确认清空';
        setTimeout(() => { armed = false; $('logClear').textContent = '清空'; }, 3500);
        return;
      }
      armed = false;
      $('logClear').textContent = '清空';
      let ok = true;
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        try {
          const res = await chrome.runtime.sendMessage({ type: 'cx_log_clear' });
          ok = !!(res && res.ok);
        } catch (_) { ok = false; }
      } else {
        try { localStorage.removeItem(LOG_KEY); } catch (_) {}
      }
      if (ok) renderLogs([]);
      else setAiResult('日志清空失败', 'err');
    });
    void readLogs().then(renderLogs);
  };

  /* ---------------- 其他 ---------------- */
  const bindMisc = () => {
    $('openTab').addEventListener('click', () => {
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        chrome.tabs.create({ url: chrome.runtime.getURL('src/popup/popup.html') });
      } else {
        window.open(location.href, '_blank');
      }
    });

    let armed = false;
    $('resetCfg').addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        $('resetCfg').textContent = '再点一次确认重置';
        setTimeout(() => { armed = false; $('resetCfg').textContent = '恢复默认设置'; }, 3500);
        return;
      }
      armed = false;
      $('resetCfg').textContent = '恢复默认设置';
      cfg = clone(window.CX_DEFAULTS);
      await store.writeCfg(cfg);
      location.reload();
    });
  };

  /* ---------------- 启动 ---------------- */
  (async () => {
    /* 只有作为「选项页标签」打开时才铺宽；popup 内固定 400px。
       chrome.tabs.getCurrent 在 popup 里拿不到 tab，在标签页里能拿到。 */
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.getCurrent) {
        chrome.tabs.getCurrent((tab) => { if (tab) document.body.classList.add('tab'); });
      }
    } catch (_) {}

    const loaded = await store.readCfg();
    cfg = deepMerge(clone(window.CX_DEFAULTS), (loaded && loaded.cfg) || {});
    applySecretsToCfg(cfg, loaded && loaded.secrets);

    fillProviderOptions();
    bind();
    bindAi();
    bindAiModels();
    bindLogs();
    bindMisc();

    /* 其它上下文（悬浮面板、AI 响应）改了配置，这里跟着刷新 */
    if (hasChrome() && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes.cx_secrets && changes.cx_secrets.newValue) {
          const s = changes.cx_secrets.newValue;
          cachedSecrets = {
            aiApiKey: String((s && s.aiApiKey) || '').trim()
          };
          applySecretsToCfg(cfg, cachedSecrets);
          syncInputs();
        }
        if (changes.cx_cfg && changes.cx_cfg.newValue) {
          cfg = deepMerge(clone(window.CX_DEFAULTS), changes.cx_cfg.newValue || {});
          applySecretsToCfg(cfg, cachedSecrets);
          syncInputs();
        }
        if (changes.cx_logs) renderLogs(changes.cx_logs.newValue || []);
      });
    }

    document.body.classList.toggle('off', !cfg.enabled);
    const manifestVer = (() => { try { return chrome.runtime.getManifest().version; } catch (_) { return ''; } })();
    $('ver').textContent = 'v' + (CXP.VERSION || manifestVer || '1.7.0');
  })();
})();
