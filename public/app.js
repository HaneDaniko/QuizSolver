'use strict';

const $ = (s) => document.querySelector(s);
const state = { tab: 'attach', images: [], selected: '', endpoint: '', model: '' };

/* ---------- 配置信息 ---------- */
fetch('/api/config')
  .then((r) => r.json())
  .then((c) => {
    $('#meta').innerHTML =
      `<span class="m"><span class="m-k">模型</span> <b>${escapeHtml(c.model)}</b></span>` +
      (c.visionModel && c.visionModel !== c.model
        ? `<span class="m"><span class="m-k">视觉</span> <b>${escapeHtml(c.visionModel)}</b></span>`
        : '') +
      `<span class="m m-url" title="${escapeHtml(c.baseURL)}"><span class="m-k">接口</span> <span class="m-v">${escapeHtml(c.baseURL)}</span></span>` +
      `<span class="m m-key ${c.hasKey ? '' : 'bad'}">${c.hasKey ? '密钥已配置' : '密钥未配置'}</span>`;
    state.model = c.model || '';
    if ($('#priceModel')) $('#priceModel').textContent = state.model ? '当前解题模型：' + state.model : '';
    $('#autoClick').checked = !!c.autoClick;
    $('#autoSubmit').checked = !!c.autoSubmit;
    $('#autoAdvance').checked = !!c.autoAdvance;
    if (c.maxPages) $('#maxPages').value = c.maxPages;
    if (c.pageDelayMs) $('#pageDelay').value = c.pageDelayMs;
    if (c.clickMode && $('#clickMode')) $('#clickMode').value = c.clickMode;
    if (c.recognizeMode && $('#recognizeMode')) $('#recognizeMode').value = c.recognizeMode;
    state.endpoint = c.attachURL || 'http://127.0.0.1:9222';
    $('#endpoint').value = state.endpoint;
    refreshTabs({ auto: true });
    if (c.hasKey === false) {
      $('#status').innerHTML = '<span class="err">未检测到 API 密钥：请编辑 config.json 填写 apiKey 后重启服务。</span>';
    } else if (c.hasVisionKey === false) {
      $('#status').innerHTML = '<span class="err">未配置视觉模型密钥：图片模式需要 vision.apiKey（网址/网页模式可退回文本解析）。</span>';
    }
  })
  .catch(() => { refreshTabs({ auto: true }); });

/* ---------- 标签页 ---------- */
const tabButtons = Array.from(document.querySelectorAll('.tab'));
function activateTab(btn) {
  tabButtons.forEach((b) => {
    const on = b === btn;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
  });
  state.tab = btn.dataset.tab;
  document.body.dataset.tab = state.tab;
  $('#pane-attach').classList.toggle('hidden', state.tab !== 'attach');
  $('#pane-url').classList.toggle('hidden', state.tab !== 'url');
  $('#pane-image').classList.toggle('hidden', state.tab !== 'image');
  if (state.tab === 'attach' && !$('#tabs').dataset.loaded) refreshTabs({ auto: true });
}
tabButtons.forEach((btn, i) => {
  btn.addEventListener('click', () => activateTab(btn));
  btn.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let n = i;
    if (e.key === 'ArrowRight') n = (i + 1) % tabButtons.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + tabButtons.length) % tabButtons.length;
    else if (e.key === 'Home') n = 0;
    else n = tabButtons.length - 1;
    tabButtons[n].focus();
    activateTab(tabButtons[n]);
  });
});
tabButtons.forEach((b) => { b.tabIndex = b.classList.contains('active') ? 0 : -1; });

/* ---------- 已打开的标签页 ---------- */
let tabsSeq = 0;
let tabsConnected = false;

function tabsStamp() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

$('#refresh').addEventListener('click', () => refreshTabs());
$('#diag').addEventListener('click', runDiagnose);
$('#endpoint').addEventListener('change', () => {
  const next = $('#endpoint').value.trim() || 'http://127.0.0.1:9222';
  // 失焦/点击刷新按钮时浏览器可能再次触发 change；端口没变就不要把刚选好的页面清掉
  if (next === state.endpoint) return;
  state.endpoint = next;
  state.selected = '';
  refreshTabs();
});

/** 诊断：看清页面上到底有什么可点的东西（翻页点不动时用） */
async function runDiagnose() {
  const box = $('#diagOut');
  box.hidden = false;
  box.textContent = '诊断中…';
  try {
    const q =
      '/api/diagnose?endpoint=' +
      encodeURIComponent(state.endpoint) +
      '&match=' +
      encodeURIComponent(state.selected || '');
    const res = await fetch(q);
    const data = await res.json();
    if (!data.ok) {
      box.textContent = '诊断失败：' + (data.error || '未知错误');
      return;
    }
    const info = data.info;
    const lines = [];
    lines.push('网址：' + info.url);
    lines.push('标题：' + info.title);
    lines.push('视口：' + info.viewport.w + '×' + info.viewport.h + '，页面高 ' + info.scroll.h);
    lines.push('选项输入框：' + info.inputs + ' 个');
    lines.push('');
    if (!info.buttons.length) {
      lines.push('⚠ 没找到任何「下一题 / 提交」按钮。');
    } else {
      lines.push('可点的按钮：');
      for (const b of info.buttons) {
        lines.push(
          `  [${b.kind}] <${b.tag}> "${b.text}"  @(${b.x},${b.y}) ${b.w}×${b.h}` +
            (b.disabled ? ' 已禁用' : '') +
            (b.cls ? '  .' + b.cls.split(/\s+/)[0] : '')
        );
      }
    }
    if (info.canvases.length) {
      lines.push('');
      lines.push('⚠ 页面有 canvas（内容画在画布上，DOM 里读不到）：');
      info.canvases.forEach((c) => lines.push(`  ${c.w}×${c.h} .${c.cls}`));
    }
    if (info.iframes.length) {
      lines.push('');
      lines.push('⚠ 页面有 iframe（题目可能在里面）：');
      info.iframes.forEach((f) => lines.push(`  ${f.w}×${f.h} ${f.src}`));
    }
    box.textContent = lines.join('\n');
  } catch (e) {
    box.textContent = '诊断失败：' + e.message;
  }
}

async function refreshTabs(opts = {}) {
  const auto = !!opts.auto;
  const seq = ++tabsSeq;
  const box = $('#tabs');
  const conn = $('#tabsConn');
  if (conn) conn.classList.add('hidden');
  const keep = auto && (box.querySelector('.alert.wait') || box.querySelector('.tabrow'));
  if (!keep) box.innerHTML = '<div class="hint">正在检测浏览器调试端口…</div>';
  try {
    const res = await fetch('/api/tabs?endpoint=' + encodeURIComponent(state.endpoint));
    const data = await res.json();
    if (seq !== tabsSeq) return;
    if (!data.ok) {
      tabsConnected = false;
      delete box.dataset.loaded;
      const full = String(data.error || '连接失败');
      if (auto) {
        const wait = box.querySelector('.alert.wait');
        if (wait) {
          const note = wait.querySelector('.retry-note');
          if (note) note.textContent = `上次检查 ${tabsStamp()} · 每 5 秒自动重试`;
          return;
        }
        box.innerHTML =
          `<div class="alert wait" role="status">` +
          `<span class="a-ico" aria-hidden="true"><span class="wait-dot"></span></span>` +
          `<div class="a-body"><div class="a-title">等待浏览器调试端口</div>` +
          `<div>暂时连不上 <code>${escapeHtml(state.endpoint)}</code>。先运行 <code>npm run open-browser</code> 启动一个可附加的浏览器，或安装 <code>extension/</code> 扩展；连上后标签页列表会自动出现。</div>` +
          `<div class="a-hint retry-note">上次检查 ${tabsStamp()} · 每 5 秒自动重试</div>` +
          `<details class="a-more"><summary>查看详细错误</summary><div>${escapeHtml(full)}</div></details>` +
          `</div></div>`;
        return;
      }
      const cut = full.indexOf('。');
      const brief = cut > 0 ? full.slice(0, cut + 1) : full;
      box.innerHTML =
        `<div class="alert danger" role="alert">` +
        `<span class="a-ico" aria-hidden="true">!</span>` +
        `<div class="a-body"><div class="a-title">未连接到浏览器</div>` +
        `<div>${escapeHtml(brief)}</div>` +
        `<div class="a-hint">先运行 <code>npm run open-browser</code> 启动一个可附加的浏览器，或安装 <code>extension/</code> 目录下的扩展直接在题目页点图标。</div>` +
        (full.length > brief.length
          ? `<details class="a-more"><summary>查看详细错误</summary><div>${escapeHtml(full)}</div></details>`
          : '') +
        `</div></div>`;
      return;
    }
    if (!data.tabs.length) {
      tabsConnected = false;
      delete box.dataset.loaded;
      box.innerHTML =
        `<div class="alert wait" role="status">` +
        `<span class="a-ico" aria-hidden="true"><span class="wait-dot"></span></span>` +
        `<div class="a-body"><div class="a-title">已连接浏览器，等待题目页</div>` +
        `<div>请在浏览器里打开题目页面，列表会自动刷新。</div>` +
        `<div class="a-hint retry-note">上次检查 ${tabsStamp()} · 每 5 秒自动重试</div></div></div>`;
      return;
    }
    const usable = data.tabs.filter((t) => !t.junk);
    tabsConnected = usable.length > 0;
    box.dataset.loaded = usable.length > 0 ? '1' : '';
    box.innerHTML = data.tabs
      .map((t, i) => {
        const host = (() => { try { return new URL(t.url).host; } catch (_) { return ''; } })();
        // 浏览器自带页（Edge 的新标签页是 https://ntp.msn.cn/edge/ntp?...）也列出来，
        // 但标灰并禁止选中——不然用户会以为「我明明开着页面，怎么没有」。
        const cls = t.junk ? 'tabrow junk' : 'tabrow';
        const tag = t.junk ? '<span class="jtag">浏览器页</span>' : '';
        return `<div class="${cls}" role="button" tabindex="${t.junk ? '-1' : '0'}" aria-disabled="${t.junk ? 'true' : 'false'}" data-url="${escapeHtml(t.url)}" data-junk="${t.junk ? '1' : ''}">
          <span class="idx">${i + 1}</span>
          <span class="t" title="${escapeHtml(t.url)}">${escapeHtml(t.title || '(无标题)')}</span>
          <span class="host">${escapeHtml(host)}${tag}</span>
        </div>`;
      })
      .join('');
    box.querySelectorAll('.tabrow').forEach((row) => {
      const pick = () => {
        if (row.dataset.junk === '1') {
          setStatus('这是浏览器自带的页面（新标签页/空白页），不是题目页。请在浏览器里打开题目页后再点「刷新标签页」。');
          return;
        }
        box.querySelectorAll('.tabrow').forEach((r) => r.classList.remove('sel'));
        row.classList.add('sel');
        state.selected = row.dataset.url;
        setStatus('已选择：' + state.selected.slice(0, 90));
      };
      row.addEventListener('click', pick);
      row.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        pick();
      });
    });

    if (!usable.length) {
      state.selected = '';
      box.insertAdjacentHTML(
        'beforeend',
        '<div class="hint">现在只有浏览器自带的页面。请在浏览器里打开题目页，列表会自动刷新。</div>'
      );
    } else {
      if (conn) {
        conn.innerHTML = `已连接 <span class="ep">${escapeHtml(state.endpoint)}</span> · ${usable.length} 个可选题页`;
        conn.classList.remove('hidden');
      }
      // 自动刷新时保留用户原先选中的页面
      if (state.selected) {
        const prev = [...box.querySelectorAll('.tabrow')].find(
          (r) => r.dataset.url === state.selected && r.dataset.junk !== '1'
        );
        if (prev) prev.classList.add('sel');
        else state.selected = '';
      }
      if (!state.selected && data.picked && data.reason !== 'match') {
        const hit = [...box.querySelectorAll('.tabrow')].find((r) => r.dataset.url === data.picked);
        if (hit) hit.classList.add('sel');
        state.selected = data.picked;
      }
    }
  } catch (e) {
    if (seq !== tabsSeq) return;
    tabsConnected = false;
    delete box.dataset.loaded;
    box.innerHTML = `<div class="err">${escapeHtml(e.message)}</div>`;
  }
}

/* ---------- 图片选择 ---------- */
const drop = $('#drop');
const fileInput = $('#files');
drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  addFiles(Array.from(e.dataTransfer.files || []));
});
fileInput.addEventListener('change', () => {
  addFiles(Array.from(fileInput.files || []));
  fileInput.value = '';
});
drop.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  fileInput.click();
});

function addFiles(files) {
  files.filter((f) => f.type.startsWith('image/')).forEach((f) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      state.images.push({ name: f.name, mime: f.type || 'image/png', dataUrl, base64: dataUrl.split(',')[1] });
      renderThumbs();
    };
    reader.readAsDataURL(f);
  });
}

function renderThumbs() {
  $('#thumbs').innerHTML = state.images
    .map(
      (im, i) =>
        `<div style="position:relative"><img src="${im.dataUrl}" title="${escapeHtml(im.name)}">` +
        `<button data-i="${i}" class="rm" style="position:absolute;top:-6px;right:-6px;border-radius:50%;width:18px;height:18px;border:none;background:#e5534b;color:#fff;cursor:pointer;line-height:1;font-size:11px">×</button></div>`
    )
    .join('');
  $('#thumbs').querySelectorAll('.rm').forEach((b) =>
    b.addEventListener('click', () => {
      state.images.splice(Number(b.dataset.i), 1);
      renderThumbs();
    })
  );
}

/* ---------- 提交 ---------- */
$('#go').addEventListener('click', async () => {
  const url = $('#url').value.trim();
  if (state.tab === 'attach' && !state.selected) return setStatus('请先在列表里选择一个已打开的页面', true);
  if (state.tab === 'url' && !url) return setStatus('请先填写题目页面网址', true);
  if (state.tab === 'image' && !state.images.length) return setStatus('请先选择题目图片', true);

  const body = {
    url: state.tab === 'url' ? url : '',
    attach: state.tab === 'attach' ? state.endpoint : '',
    pageMatch: state.tab === 'attach' ? state.selected : '',
    images: state.tab === 'image' ? state.images.map(({ base64, mime, name }) => ({ base64, mime, name })) : [],
    autoClick: $('#autoClick').checked,
    autoSubmit: $('#autoSubmit').checked,
    autoAdvance: $('#autoAdvance').checked && state.tab !== 'image',
    maxPages: Math.max(1, Number($('#maxPages').value) || 60),
    pageDelayMs: Math.max(300, Number($('#pageDelay').value) || 1200),
    clickMode: ($('#clickMode') && $('#clickMode').value) || 'dom',
    recognizeMode: ($('#recognizeMode') && $('#recognizeMode').value) || 'auto',
    headless: !$('#showBrowser').checked,
  };

  $('#go').disabled = true;
  $('#results').innerHTML = '';
  setProgress(0);
  setStatus('连接中…');

  try {
    const res = await fetch('/api/solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop() || '';
      for (const part of parts) {
        const line = part.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        let evt;
        try { evt = JSON.parse(line.slice(6)); } catch (_) { continue; }
        handleEvent(evt);
      }
    }
  } catch (e) {
    setStatus('请求失败：' + e.message, true);
  } finally {
    $('#go').disabled = false;
  }
});

/* ---------- 监测模式 ---------- */

let watching = false;
let watchAbort = null;

function setWatchBtn(on) {
  watching = on;
  document.body.classList.toggle('watching', on);
  const b = $('#watch');
  if (!b) return;
  b.classList.toggle('on', on);
  b.textContent = on ? '停止实时监测' : '开始实时监测（只看答案，不点页面）';
}

$('#watch').addEventListener('click', async () => {
  if (watching) {
    watchAbort?.abort();
    watchAbort = null;
    setWatchBtn(false);
    $('#watchStatus').textContent = '监测已停止。';
    return;
  }

  const url = $('#url').value.trim();
  if (state.tab === 'attach' && !state.selected) return setStatus('请先在列表里选择一个已打开的页面', true);
  if (state.tab === 'url' && !url) return setStatus('请先填写题目页面网址', true);
  if (state.tab === 'image') return setStatus('监测模式需要网页，不能用图片模式', true);

  const body = {
    url: state.tab === 'url' ? url : '',
    attach: state.tab === 'attach' ? state.endpoint : '',
    pageMatch: state.tab === 'attach' ? state.selected : '',
    watch: true,
    autoClick: false,
    autoAdvance: false,
    headless: !$('#showBrowser').checked,
    watchIntervalMs: 2500,
    watchOnce: !!($('#watchOnce') && $('#watchOnce').checked),
    recognizeMode: ($('#recognizeMode') && $('#recognizeMode').value) || 'auto',
  };

  watchAbort = new AbortController();
  setWatchBtn(true);
  watchCount = 0;
  $('#results').innerHTML = '';
  $('#watchStatus').textContent = '正在启动监测…';
  setProgress(0);

  try {
    const res = await fetch('/api/solve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: watchAbort.signal,
    });
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop() || '';
      for (const part of parts) {
        const line = part.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        let evt;
        try { evt = JSON.parse(line.slice(6)); } catch (_) { continue; }
        if (evt.type === 'progress' && evt.stage === 'watch') {
          if (evt.questions) renderWatch(evt.questions, evt.message);
          else if (evt.message) $('#watchStatus').textContent = evt.message;
          continue;
        }
        if (evt.type === 'progress' && evt.stage === 'ping') continue;
        if (evt.message) $('#watchStatus').textContent = evt.message;
        if (typeof evt.progress === 'number') setProgress(evt.progress);
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') $('#watchStatus').textContent = '监测中断：' + e.message;
  } finally {
    setWatchBtn(false);
    watchAbort = null;
    setProgress(0);
  }
});

function handleEvent(evt) {  if (evt.type === 'progress' || evt.stage) {
    if (evt.stage === 'watch' && Array.isArray(evt.questions)) {
      // 监测模式：每识别出新的一页就刷新结果区，不覆盖进度条
      renderWatch(evt.questions, evt.message);
      return;
    }
    if (evt.message) setStatus(evt.message);
    if (typeof evt.progress === 'number') setProgress(evt.progress);
  }
  if (evt.type === 'result') {
    setProgress(1);
    renderResult(evt.result);
    loadUsage(false);
  }
}

function setStatus(msg, isErr) {
  const el = $('#status');
  el.textContent = msg || '';
  el.className = 'status' + (isErr ? ' err' : '');
}
function setProgress(p) {
  const v = Math.max(0, Math.min(1, p));
  const bar = $('#bar');
  bar.style.width = Math.round(v * 100) + '%';
  if (bar.parentElement) bar.parentElement.classList.toggle('active', v > 0 && v < 1);
}

/* ---------- 监测模式渲染 ---------- */

let watchCount = 0;

/** 复核徽章：多模型复核后给出「复核通过 / 已改答案 / 存疑」标记与票数。 */
function reviewBadge(q) {
  const rv = q && q.review;
  if (!rv) return '';
  const ok = rv.consensus && !rv.viaJudge;
  const cls = ok ? 'ok' : 'warn';
  const label = rv.changed ? '复核改答' : rv.viaJudge ? '复核裁决' : ok ? '复核通过' : '复核存疑';
  const votes = rv.total > 1 ? ` ${rv.agree}/${rv.total}` : '';
  return ` <span class="badge ${cls}">${label}${votes}</span>`;
}

/** 复核详情（可折叠）：各模型给出的答案与原始答案。 */
function reviewDetail(q) {
  const rv = q && q.review;
  if (!rv || !rv.votes) return '';
  const items = rv.votes
    .map((v) => `${escapeHtml(v.model)}：${escapeHtml(v.answer)}${v.primary ? '（主模型）' : ''}`)
    .join(' · ');
  const orig = rv.changed
    ? ` · 原答案 ${escapeHtml(rv.originalAnswer)}（置信度 ${Math.round((rv.originalConfidence || 0) * 100)}%）`
    : '';
  const errs = (rv.errors || []).length ? ` · 失败：${escapeHtml(rv.errors.join('；'))}` : '';
  return `<div class="hint">复核投票：${items}${orig}${errs}</div>`;
}

function renderWatch(questions, message) {
  const box = $('#results');
  if (!questions || !questions.length) {
    setStatus(message || '本页没有识别到题目');
    return;
  }
  watchCount++;
  const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const cards = questions
    .map((q, i) => {
      const conf = Math.round((q.confidence || 0) * 100);
      const picked = String(q.answer || '').toUpperCase().split('');
      return `<div class="q">
        <div class="head">
          <div><span class="no">第 ${i + 1} 题</span>${q.multi ? ' <span class="badge multi">多选</span>' : ''} <span class="badge">置信度 ${conf}%</span>${reviewBadge(q)}</div>
          <div class="ans">答案 ${escapeHtml(q.answer)}${q.answerText ? ' · ' + escapeHtml(q.answerText) : ''}</div>
        </div>
        <div class="stem">${escapeHtml(q.stem)}</div>
        <div class="opts">
          ${(q.options || [])
            .map((o) => `<div class="opt ${picked.includes(o.label) ? 'correct' : ''}"><span class="lb">${escapeHtml(o.label)}</span><span>${escapeHtml(o.text)}</span></div>`)
            .join('')}
        </div>
        ${q.reasoning ? `<div class="reason">${escapeHtml(q.reasoning)}</div>` : ''}
        ${reviewDetail(q)}
      </div>`;
    })
    .join('');

  box.innerHTML = `<div class="q watchcard">
      <div class="head"><div>监测更新 #${watchCount} · ${questions.length} 道题</div><div class="badge ok">实时</div></div>
      <div class="hint">${stamp} · 程序不会点击页面，选项和翻页由你自己操作</div>
    </div>${cards}`;
  setStatus(message || `已更新（${questions.length} 道题）`);
  loadUsage(false);
}

/* ---------- 结果渲染 ---------- */
function renderResult(r) {
  if (!r) return;
  if (!r.ok) {
    $('#results').innerHTML = `<div class="q"><div class="err">失败：${escapeHtml(r.error || '未知错误')}</div></div>`;
    setStatus('失败', true);
    return;
  }
  const clickedMap = new Map((r.clicked || []).map((c) => [c.index, c]));
  const html = [];
  const pages = Array.isArray(r.pages) ? r.pages : [];
  html.push(
    `<div class="q"><div class="head"><div>共 <b>${r.questions.length}</b> 道题${pages.length ? ` · 翻 ${pages.length} 页` : ''} · 用时 ${(r.elapsedMs / 1000).toFixed(1)}s` +
      (r.mode === 'attach' ? ` · 已连接页面` : '') +
      (r.usage && r.usage.total ? ` · 消耗 ${fmtNum(r.usage.total)} token（入 ${fmtNum(r.usage.prompt)} / 出 ${fmtNum(r.usage.completion)}）` : '') +
      `</div><div class="badge ok">完成</div></div>` +
      (r.url ? `<div class="hint">${escapeHtml(r.url)}</div>` : '') +
      (r.screenshots?.length ? `<div class="hint">截图：${r.screenshots.map((s) => `<a href="/shots/${encodeURIComponent(s.split(/[\\/]/).pop())}" target="_blank">${s.split(/[\\/]/).pop()}</a>`).join(' · ')}</div>` : '') +
      (r.warnings?.length ? `<div class="warnings">${r.warnings.map((w) => `<div>⚠ ${escapeHtml(w)}</div>`).join('')}</div>` : '') +
      `</div>`
  );

  // 逐题模式下 clicked 的 index 是按页重置的，用 pages 里的数据来渲染
  const renderOne = (q, globalNo, clickInfo) => {
    const clickBadge = clickInfo
      ? clickInfo.clicked
        ? `<span class="badge ok">已点选 · ${escapeHtml(clickInfo.how)}</span>`
        : `<span class="badge warn">未点选 · ${escapeHtml(clickInfo.how)}</span>`
      : '';
    const conf = Math.round((q.confidence || 0) * 100);
    const picked = String(q.answer || '').toUpperCase().split('');
    return `
      <div class="q">
        <div class="head">
          <div><span class="no">第 ${globalNo} 题</span>${q.multi ? ' <span class="badge multi">多选</span>' : ''} <span class="badge">置信度 ${conf}%</span>${reviewBadge(q)} ${clickBadge}</div>
          <div class="ans">答案 ${escapeHtml(q.answer)}${q.answerText ? ' · ' + escapeHtml(q.answerText) : ''}</div>
        </div>
        <div class="stem">${escapeHtml(q.stem)}</div>
        <div class="opts">
          ${q.options
            .map(
              (o) =>
                `<div class="opt ${picked.includes(o.label) ? 'correct' : ''}"><span class="lb">${escapeHtml(o.label)}</span><span>${escapeHtml(o.text)}</span></div>`
            )
            .join('')}
        </div>
        ${q.reasoning ? `<div class="reason">${escapeHtml(q.reasoning)}</div>` : ''}
        ${reviewDetail(q)}
      </div>`;
  };

  if (pages.length) {
    let no = 0;
    pages.forEach((p) => {
      const advanced = p.advanced;
      const note = advanced
        ? advanced.clicked
          ? `点「${escapeHtml(advanced.text)}」翻页`
          : `停止：${escapeHtml(advanced.reason || '')}`
        : '';
      html.push(`<div class="pagehead">— 第 ${p.page} 页${note ? ' · ' + note : ''} —</div>`);
      p.questions.forEach((q, i) => {
        no++;
        html.push(renderOne(q, no, p.clicked[i]));
      });
    });
  } else {
    r.questions.forEach((q, i) => html.push(renderOne(q, i + 1, clickedMap.get(i + 1))));
  }

  $('#results').innerHTML = html.join('');
  const totalHit = (r.clicked || []).filter((c) => c.clicked).length;
  setStatus(
    `完成：${pages.length ? `翻 ${pages.length} 页 / ` : ''}${r.questions.length} 道题` +
      (r.clicked?.length ? `，点选 ${totalHit}/${r.clicked.length}` : '') +
      (r.submit?.clicked ? `，已点「${r.submit.text}」提交` : '') +
      `，用时 ${(r.elapsedMs / 1000).toFixed(1)}s`
  );
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------- 用量与余额 ---------- */

function fmtNum(n) {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(1) + 'K';
  return String(Math.round(n));
}

function money(v, cur) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const sym = cur === 'USD' ? '$' : cur === 'CNY' ? '¥' : (cur ? cur + ' ' : '');
  return sym + (Math.abs(n) >= 1000 ? n.toFixed(0) : n.toFixed(2));
}

let usageTimer = null;
let lastUsage = null;

async function loadUsage(refresh) {
  try {
    const r = await fetch('/api/usage' + (refresh ? '?refresh=1' : ''));
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || '读取失败');
    renderUsage(d.usage, d.balance);
  } catch (e) {
    $('#usageBalance').textContent = '—';
    $('#usageBalanceSub').textContent = '读取用量失败：' + e.message;
    if ($('#usageQuick')) $('#usageQuick').textContent = '用量读取失败';
  }
}

function renderUsage(u, b) {
  u = u || {};
  lastUsage = u;
  const t = u.totals || {};
  // 单价的币种由用户配置决定（CNY / USD / …），不能写死成人民币
  const cur = (u.pricing && u.pricing.currency) || 'CNY';
  $('#usageTotal').textContent = fmtNum(t.total);
  $('#usageTotalSub').textContent = `输入 ${fmtNum(t.prompt)} · 输出 ${fmtNum(t.completion)} · ${t.requests || 0} 次请求` + (t.cached ? ` · 缓存命中 ${fmtNum(t.cached)}` : '');
  const today = u.today || {};
  $('#usageToday').textContent = fmtNum(today.total);
  $('#usageTodaySub').textContent = `${today.date || ''} · 输入 ${fmtNum(today.prompt)} · 输出 ${fmtNum(today.completion)}` + (u.priced ? ` · 花费 ${money(today.cost, cur)}` : '');
  const priced = !!u.priced;
  $('#usageCost').textContent = priced ? money(t.cost, cur) : '未配置单价';
  $('#usageCostSub').textContent = priced ? '按 config.json 的 pricing 折算（估算）' : '在下方填写每百万 token 单价后自动估算';

  // b === null 表示只刷新 token 统计，此时不动余额显示；
  // 但明细、更新时间、手填区仍然要更新，不能提前 return。
  if (b !== null) {
    // 余额：手填优先显示，同时列出各服务商自动查询结果
    const manual = b && b.manual;
    const provs = (b && b.providers) || [];
    const okProv = provs.find((p) => p.supported);
    if (okProv) {
      $('#usageBalance').textContent = money(okProv.total, okProv.currency);
      $('#usageBalance').className = 'usage-val ' + (okProv.total > 0 ? 'ok' : 'err');
      $('#usageBalanceSub').textContent = `${okProv.label} · ${okProv.baseURL} · 赠送 ${okProv.granted} / 充值 ${okProv.toppedUp}` + (okProv.cached ? ' · 缓存' : '');
    } else if (manual) {
      $('#usageBalance').textContent = money(manual.amount, manual.currency);
      $('#usageBalance').className = 'usage-val';
      $('#usageBalanceSub').textContent = '手填余额' + (manual.note ? ' · ' + manual.note : '') + (provs.length ? ' · ' + provs[0].error : '');
    } else if (provs.length) {
      $('#usageBalance').textContent = '不可查询';
      $('#usageBalance').className = 'usage-val warn';
      $('#usageBalanceSub').textContent = (provs[0].label || '') + '：' + (provs[0].error || '服务商未提供余额接口') + '，可在下方手填余额';
    } else {
      $('#usageBalance').textContent = '—';
      $('#usageBalanceSub').textContent = '未配置模型密钥';
    }
  }
  const detail = [];
  const models = Object.entries(u.byModel || {}).sort((a, b2) => b2[1].total - a[1].total);
  if (models.length) {
    detail.push('<table><tr><th>模型</th><th>请求</th><th>输入</th><th>输出</th><th>合计</th>' + (priced ? '<th>花费</th>' : '') + '</tr>' +
      models.map(([m, x]) => `<tr><td>${escapeHtml(m)}</td><td>${x.requests}</td><td>${fmtNum(x.prompt)}</td><td>${fmtNum(x.completion)}</td><td>${fmtNum(x.total)}</td>` + (priced ? `<td>${x.cost ? money(x.cost, cur) : '—'}</td>` : '') + '</tr>').join('') +
      '</table>');
  }
  $('#usageDetail').innerHTML = detail.join('');
  $('#usageWhen').textContent = u.updatedAt ? '最近更新 ' + new Date(u.updatedAt).toLocaleString('zh-CN', { hour12: false }) : '';
  // 手填区回显当前配置
  if (b && b.manual && document.activeElement !== $('#manualBalance')) $('#manualBalance').value = b.manual.amount;
  if (u.pricing) {
    const pm = u.pricing.models || {};
    const first = pm[state.model] || Object.values(pm)[0] || u.pricing.default || u.pricing['*'] || null;
    if (first && document.activeElement !== $('#priceIn')) $('#priceIn').value = first.input != null ? first.input : '';
    if (first && document.activeElement !== $('#priceOut')) $('#priceOut').value = first.output != null ? first.output : '';
    if (u.pricing.currency && $('#priceCurrency')) $('#priceCurrency').value = u.pricing.currency;
  }
  // 收起状态下的速览：今日 / 累计 / 今日花费，优先显示手填或查询到的余额
  if ($('#usageQuick')) {
    const balText = ($('#usageBalance').textContent || '').trim();
    const bal = balText && balText !== '—' ? `余额 ${balText} · ` : '';
    $('#usageQuick').textContent =
      bal +
      `今日 ${fmtNum(today.total)} token · 累计 ${fmtNum(t.total)} token` +
      (priced ? ` · 今日 ${money(today.cost, cur)}` : '');
  }
}

if ($('#usageCard')) {
  $('#usageRefresh').addEventListener('click', () => loadUsage(true));
  $('#saveUsageCfg').addEventListener('click', async () => {
    const msg = $('#usageCfgMsg');
    try {
      // 取当前解题模型名，作为单价表的 key
      const cfg = await (await fetch('/api/config')).json();
      const model = cfg.model || 'default';
      state.model = model;
      // 在已有单价表的基础上只更新当前解题模型，避免把视觉/复核等其它模型的单价覆盖掉
      const prev = (lastUsage && lastUsage.pricing) || {};
      const pricing = Object.assign({}, prev);
      pricing.currency = $('#priceCurrency').value || prev.currency || 'CNY';
      pricing.models = Object.assign({}, prev.models || {});
      const pIn = Number($('#priceIn').value);
      const pOut = Number($('#priceOut').value);
      if ($('#priceIn').value !== '' || $('#priceOut').value !== '') {
        pricing.models[model] = { input: Number.isFinite(pIn) ? pIn : 0, output: Number.isFinite(pOut) ? pOut : 0 };
      } else {
        delete pricing.models[model];
      }
      const body = { pricing: Object.keys(pricing.models).length ? pricing : (prev.default != null || prev['*'] != null ? pricing : null) };
      if ($('#manualBalance').value !== '') body.balance = { amount: Number($('#manualBalance').value), currency: $('#priceCurrency').value || 'CNY' };
      const r = await fetch('/api/usage/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || '保存失败');
      msg.textContent = '已保存（' + model + '）';
      loadUsage(true);
    } catch (e) {
      msg.textContent = '保存失败：' + e.message;
    }
  });
  $('#resetUsage').addEventListener('click', async () => {
    if (!confirm('清零累计 Token 统计？此操作不可恢复（只清统计，不影响 config.json）。')) return;
    await fetch('/api/usage/reset', { method: 'POST' });
    loadUsage(false);
  });
  loadUsage(false);
  // 每 30 秒刷新一次 token 统计（不重新查余额，避免频繁打接口）
  usageTimer = setInterval(async () => {
    if (document.hidden) return; // 页面在后台时不白白轮询
    try {
      const d = await (await fetch('/api/usage?balance=0')).json();
      if (d.ok) renderUsage(d.usage, null);
    } catch (_) {}
  }, 30000);
  // 切回页面时立刻刷新一次（不用等下一个 30 秒）
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadUsage(false);
  });
}

/* 每 5 秒自动重试附加模式；连上并列出可选题页后停止（首次调用在配置加载后发起） */
setInterval(() => {
  if (state.tab !== 'attach' || document.hidden || tabsConnected) return;
  refreshTabs({ auto: true });
}, 5000);
