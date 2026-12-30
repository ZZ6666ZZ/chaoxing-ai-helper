/* CX Helper · 单一通道答题调度：AI 批量作答（本地题库与外部题库已移除） */
(() => {
  const CXP = window.CXP;
  if (CXP.__solverReady) return;
  CXP.__solverReady = true;

  const aiCache = new Map();
  const CACHE_LIMIT = 512;
  let aiSig = '';

  const putLru = (map, key, result) => {
    map.set(key, result);
    if (map.size > CACHE_LIMIT) map.delete(map.keys().next().value);
  };

  const aiSignature = (cfg) => {
    const ai = (cfg && cfg.ai) || {};
    return JSON.stringify([!!ai.enabled, ai.provider || '', ai.baseUrl || '', ai.model || '']);
  };

  const syncAiCache = () => {
    const sig = aiSignature(CXP.cfg);
    if (sig !== aiSig) {
      aiCache.clear();
      aiSig = sig;
    }
  };

  const aiKeyOf = (item) => JSON.stringify([
    String((item && item.course) || '').trim(),
    CXP.norm((item && item.question) || ''),
    (item && item.kind) || ''
  ]);

  const S = (CXP.solver = {
    stats: { ai: 0, miss: 0 },
    /* 供悬浮窗实时显示「AI 答题中」：busy 为在途批次数，round 为本轮进度 */
    busy: 0,
    running: false,
    round: { done: 0, total: 0 }
  });

  S.resetStats = () => {
    S.stats = { ai: 0, miss: 0 };
  };

  S.clearCache = () => {
    aiCache.clear();
  };

  S.sourceName = { ai: 'AI' };

  /**
   * 单题求解：只走 AI（即时单题请求）
   * 视频弹窗题这种一次只有一题的场景用这个。
   * @param {{question:string, kind?:string, options?:string[]}} item
   */
  S.solveSingle = async (item) => {
    const normalized = CXP.norm(item.question || '');
    if (!normalized) return null;
    if (CXP.cfg.ai && CXP.cfg.ai.enabled) {
      const arr = await S.askAi([item]);
      if (arr[0]) return arr[0];
    }
    S.stats.miss++;
    return null;
  };

  /**
   * 批量求解：整批交给 AI（内部再按 batchSize 分包）
   * @param {Array<{idx:any, question:string, kind?:string, options?:string[]}>} list
   * @returns {Promise<Map<any, {answer:string, source:string}>>}
   */
  S.solveMany = async (list) => {
    const out = new Map();
    const course = CXP.courseName();
    const items = list.map((entry) => Object.assign({}, entry, { course: entry.course || course }));

    if (items.length && CXP.cfg.ai && CXP.cfg.ai.enabled) {
      CXP.log('共 ' + items.length + ' 题，转 AI 批量作答');
      const aiResults = await S.askAi(items);
      items.forEach((item, i) => {
        const r = aiResults[i];
        if (r) out.set(item.idx, r);
        else S.stats.miss++;
      });
    } else {
      S.stats.miss += items.length;
    }

    return out;
  };

  /** 分批请求 AI，返回与 items 等长的数组，未命中为 null */
  S.askAi = async (items) => {
    syncAiCache();
    const size = Math.max(1, Math.min(10, Number(CXP.cfg.ai.batchSize) || 5));
    const results = new Array(items.length).fill(null);
    const toAsk = [];

    for (let i = 0; i < items.length; i++) {
      const k = aiKeyOf(items[i]);
      if (aiCache.has(k)) {
        results[i] = aiCache.get(k);
      } else {
        toAsk.push({ index: i, item: items[i], key: k });
      }
    }

    S.round = { done: 0, total: toAsk.length };

    for (let i = 0; i < toAsk.length; i += size) {
      const chunk = toAsk.slice(i, i + size);
      const payload = {
        questions: chunk.map((entry, j) => ({
          i: j + 1,
          question: entry.item.question,
          kind: entry.item.kind || '',
          options: entry.item.options || []
        }))
      };

      S.busy++;
      S.running = true;
      try {
        const res = await CXP.send({ type: 'cx_ai_answer', payload: payload });

        if (!res || res.error) {
          if (res && res.error) CXP.log('AI 请求失败：' + res.error, 'warn');
          continue;
        }

        const answers = res.answers || (res.answer ? [{ i: 1, answer: res.answer }] : []);
        for (let j = 0; j < chunk.length; j++) {
          const entry = chunk[j];
          const found = answers.find((a) => Number(a.i) === j + 1);
          if (found && found.answer) {
            S.stats.ai++;
            const r = { answer: found.answer, source: 'AI' };
            putLru(aiCache, entry.key, r);
            results[entry.index] = r;
          }
        }
      } finally {
        S.busy = Math.max(0, S.busy - 1);
        S.running = S.busy > 0;
        S.round.done = Math.min(S.round.total, S.round.done + chunk.length);
      }

      await CXP.sleep(150);
    }

    return results;
  };

  /** 面板用：一次问答的总结文本 */
  S.summary = () => {
    const s = S.stats;
    return 'AI ' + s.ai + ' · 未解 ' + s.miss;
  };
})();
