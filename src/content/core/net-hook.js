/* CX Helper · 主世界网络观察器：监听学习通作业提交接口的真实响应
   提交接口：POST /mooc-ans/work/addStudentWorkNewWeb
   成功响应：{ "status": true, "msg": "success!", "stuStatus": 4, "url": "...", "backUrl": "" }
   失败响应：{ "status": false, "msg": "失败原因" }
   stuStatus === 5 时页面还会弹确认框（点完才跳转）。
   页面自己的脚本用 jQuery.ajax 提交（走 XMLHttpRequest），这里同时包住
   XMLHttpRequest 与 fetch，拿到响应后通过 window.postMessage 通知隔离世界。 */
(() => {
  const W = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
  if (!W || W.__cxpNetHook) return;
  W.__cxpNetHook = true;

  const SUBMIT_RE = /\/work\/addStudentWork|\/work\/submitWork|\/exam\/[^?#]*submit/i;
  const looksSubmit = (url) => SUBMIT_RE.test(String(url || ''));

  const classify = (url, httpStatus, text) => {
    const raw = String(text == null ? '' : text);
    let data = null;
    try { data = JSON.parse(raw); } catch (_) {}
    const parsed = !!data && typeof data === 'object';
    const ok = parsed && data.status === true;
    const stuStatus = parsed && data.stuStatus != null ? Number(data.stuStatus) : null;
    let msg = parsed && data.msg != null ? String(data.msg) : '';
    if (!msg && !parsed) {
      msg = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    }
    const status = Number(httpStatus) || 0;
    return {
      __cxpNet: 1,
      kind: 'work-submit',
      ts: Date.now(),
      url: String(url || '').slice(0, 300),
      httpStatus: status,
      parsed: parsed,
      ok: ok,
      pending: ok && stuStatus === 5,
      stuStatus: stuStatus,
      msg: msg,
      rateLimited: status === 429 || (!ok && /频繁|太快|稍后|限流|操作过快|休息|稍后再试/.test(msg)),
      nextUrl: parsed && data.url ? String(data.url) : '',
      backUrl: parsed && data.backUrl ? String(data.backUrl) : ''
    };
  };

  const emit = (payload) => {
    try { W.postMessage(payload, '*'); } catch (_) {}
  };

  /* ---- XMLHttpRequest（jQuery.ajax 走这里）---- */
  try {
    const XHR = W.XMLHttpRequest;
    if (XHR && XHR.prototype && !XHR.prototype.__cxpHooked) {
      XHR.prototype.__cxpHooked = true;
      const origOpen = XHR.prototype.open;
      const origSend = XHR.prototype.send;

      XHR.prototype.open = function (method, url) {
        try {
          this.__cxpSubmitUrl = looksSubmit(url) ? String(url) : '';
          this.__cxpDone = false;
        } catch (_) {}
        return origOpen.apply(this, arguments);
      };

      XHR.prototype.send = function () {
        const xhr = this;
        if (xhr.__cxpSubmitUrl) {
          try {
            if (!xhr.__cxpWired) {
              xhr.__cxpWired = true;
              /* 用 readystatechange：它在页面 success/onload 回调之前触发，
                 赶在页面 location.href 跳转之前把结果发出去 */
              xhr.addEventListener('readystatechange', () => {
                if (xhr.readyState !== 4 || xhr.__cxpDone) return;
                xhr.__cxpDone = true;
                let text = '';
                try {
                  if (!xhr.responseType || xhr.responseType === 'text') text = xhr.responseText;
                  else if (xhr.responseType === 'json') text = JSON.stringify(xhr.response);
                  else if (xhr.responseType === 'arraybuffer' && xhr.response) {
                    const TD = W.TextDecoder || (typeof TextDecoder !== 'undefined' ? TextDecoder : null);
                    if (TD) text = new TD().decode(xhr.response);
                  }
                } catch (_) {}
                emit(classify(xhr.__cxpSubmitUrl, xhr.status, text));
              });
            }
          } catch (_) {}
        }
        return origSend.apply(this, arguments);
      };
    }
  } catch (_) {}

  /* ---- fetch ---- */
  try {
    const origFetch = W.fetch;
    if (typeof origFetch === 'function' && !origFetch.__cxpHooked) {
      const wrapped = function (input, init) {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const p = origFetch.apply(this, arguments);
        if (looksSubmit(url) && p && typeof p.then === 'function') {
          try {
            p.then((res) => {
              if (!res) return;
              if (res.status === 429) { emit(classify(url, res.status, '')); return; }
              try {
                res.clone().text().then((text) => emit(classify(url, res.status, text))).catch(() => {});
              } catch (_) {}
            }).catch(() => {});
          } catch (_) {}
        }
        return p;
      };
      wrapped.__cxpHooked = true;
      W.fetch = wrapped;
    }
  } catch (_) {}
})();
