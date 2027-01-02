'use strict';
/**
 * 扩展后台：右键菜单 + 快捷键，避免每次都要开 popup。
 * 收到请求后直接做一遍：注入脚本 → 取页面 → 请求本地服务 → 点选。
 */
importScripts('page-actions.js');
importScripts('frame-reader.js');

const DEFAULT_SERVER = 'http://127.0.0.1:7788';

/**
 * 构建版本。改扩展代码时这里必须跟着 manifest.json 的 version 一起改。
 *
 * 用途：popup 拿它和 `chrome.runtime.getManifest().version` 对比，
 * 若磁盘上的代码已经是新版本、但浏览器里还是旧版本（忘了点「重新加载」），
 * 两个数字就会不一致，popup 直接提示用户去重新加载。
 * 这个坑很隐蔽——用户会以为「功能没生效」，其实是浏览器在跑几天前的旧代码。
 */
const BUILD_VERSION = '2.3.10';

/**
 * 正在监测的标签页（tabId → {url, since, opts}）。
 *
 * 为什么记 opts：考试站常常是「一题一页」，用户点「下一题」是整页跳转，
 * 整页跳转会把 content script（连同浮层和定时器）一起销毁；
 * 现在记下当时的参数，等新页面加载完自动重新注入 watcher 接着监测。
 */
const WATCHING = new Map();

/** 刚刚跳转、正在等新页面加载完的标签页（tabId → opts），防止 stop 之后又把它拉起来 */
const RESUMING = new Map();

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'quiz-solve',
    title: '识别并作答本页选择题',
    contexts: ['page', 'selection'],
  });
  chrome.contextMenus.create({
    id: 'quiz-watch',
    title: '开始/停止监测本页（只看答案，不自动点）',
    contexts: ['page', 'selection'],
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'quiz-solve' && tab?.id) solveTab(tab);
  if (info.menuItemId === 'quiz-watch' && tab?.id) toggleWatch(tab);
});

chrome.commands?.onCommand.addListener((cmd) => {
  if (cmd === 'watch-page') {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab?.id) toggleWatch(tab);
    });
    return;
  }
  if (cmd !== 'solve-page') return;
  chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    if (tab?.id) solveTab(tab);
  });
});

/* ---------------- 监测模式 ---------------- */

/**
 * 读取本标签页所有 frame 的正文（含跨域 iframe）。
 *
 * 为什么必须由 background 来做：content script 受同源策略限制，
 * 跨域 iframe 的 contentDocument 为 null，读不到题干。
 * chrome.scripting.executeScript 配合 allFrames: true 可以注入到每个 frame
 * （扩展有 <all_urls> 权限，不受同源限制）。
 *
 * 每个 frame 只读自己的文档（不递归），由这里按 frame 顺序拼接，
 * 避免顶层已经包含同源子 frame 文字导致重复。
 */
async function grabAllFrames(tabId, limit, rootSel) {
  // readFrame 来自 frame-reader.js（importScripts 已载入），自包含、可序列化。
  // 同一个函数也被测试直接 evaluate 到每个 frame，验证的就是生产代码。
  const readFrame = globalThis.__quizFrameReader.readFrame;

  let results = [];
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: readFrame,
      args: [limit || 100000, rootSel || ''],
    });
  } catch (e) {
    // 某些页面（如 chrome://、扩展商店）禁止注入，退回单 frame
    try {
      results = await chrome.scripting.executeScript({
        target: { tabId },
        func: readFrame,
        args: [limit || 100000, rootSel || ''],
      });
    } catch (_) {
      return null;
    }
  }

  const frames = (results || [])
    .map((r) => r && r.result)
    .filter((r) => r && typeof r === 'object');

  return globalThis.__quizFrameReader.mergeFrames(frames, limit || 100000);
}

/** 注入 watcher.js（幂等）后调用 start / stop */
async function watchCall(tabId, action, opts) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['page-actions.js'] });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['vendor/katex/katex.min.js'] });
  await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      if (!document.querySelector('link[data-qw-katex]')) {
        const l = document.createElement('link');
        l.rel = 'stylesheet';
        l.href = chrome.runtime.getURL('vendor/katex/katex.min.css');
        l.dataset.qwKatex = '1';
        (document.head || document.documentElement).appendChild(l);
      }
    },
  });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['watcher.js'] });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (act, o) => {
      const w = globalThis.__quizWatcher;
      if (!w) return { ok: false, error: '注入失败' };
      return act === 'start' ? w.start(o) : w.stop();
    },
    args: [action, opts || {}],
  });
  return result || { ok: false };
}

/**
 * 站点配置（chrome.storage.local 的 siteRules）：按域名记住每个站点的偏好。
 *
 * 结构：{ "icourse163.org": { rootSel: ".u-questionItem", recognizeMode: "auto", withShot: true, intervalMs: 2500 } }
 * 匹配：域名相同或是其子域（www.icourse163.org 匹配 icourse163.org），取最长匹配。
 */
async function getSiteRule(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const { siteRules } = await chrome.storage.local.get('siteRules');
    const rules = siteRules && typeof siteRules === 'object' ? siteRules : {};
    let best = '';
    for (const k of Object.keys(rules)) {
      const key = String(k || '').toLowerCase().trim();
      if (!key) continue;
      if (host === key || host.endsWith('.' + key)) {
        if (key.length > best.length) best = k;
      }
    }
    return best ? { key: best, ...(rules[best] || {}) } : null;
  } catch (_) {
    return null;
  }
}

/** 组装某个标签页的监测参数：站点配置优先，其次全局存储的默认值 */
async function watchOptsFor(tab) {
  const server = await getServer();
  const { watchShot, watchInterval, imageOnly, watchOnce, answerOnly } = await chrome.storage.local.get(['watchShot', 'watchInterval', 'imageOnly', 'watchOnce', 'answerOnly']);
  const rule = await getSiteRule(tab?.url || '');
  return {
    server,
    withShot: rule && typeof rule.withShot === 'boolean' ? rule.withShot : watchShot !== false,
    intervalMs: Number(rule && rule.intervalMs) || Number(watchInterval) || 2500,
    recognizeMode: (rule && rule.recognizeMode) || (imageOnly ? 'image' : 'auto'),
    rootSel: (rule && rule.rootSel) || '',
    once: !!watchOnce,
    answerOnly: !!answerOnly,
  };
}

async function toggleWatch(tab) {
  const tabId = tab.id;
  try {
    if (WATCHING.has(tabId) || RESUMING.has(tabId)) {
      // 正在等新页面加载：把等待也取消掉，否则加载完会被自动拉起
      RESUMING.delete(tabId);
      const rec = WATCHING.get(tabId);
      if (rec) await watchCall(tabId, 'stop').catch(() => {});
      WATCHING.delete(tabId);
      chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }
    const opts = await watchOptsFor(tab);
    await watchCall(tabId, 'start', opts);
    WATCHING.set(tabId, { url: tab.url, since: Date.now(), opts });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#1a7f37' });
    chrome.action.setBadgeText({ tabId, text: '看' });
  } catch (e) {
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#d1242f' });
    chrome.action.setBadgeText({ tabId, text: '失败' });
    setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }), 4000);
  }
}

// 标签页关掉：清掉记录
chrome.tabs.onRemoved.addListener((tabId) => {
  WATCHING.delete(tabId);
  RESUMING.delete(tabId);
});

/**
 * 整页跳转后接续监测。
 *
 * 流程：用户点「下一题」→ 标签页开始 loading → content script 被销毁，
 * 但 WATCHING 里还有这条记录（含 opts）→ 记进 RESUMING 等加载完成；
 * 新页面的 status 变成 complete 后重新注入 page-actions.js + watcher.js 并 start。
 * 用户在跳转途中点了「停止」会删掉 RESUMING，这里就不会再拉起来。
 */
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'loading') {
    const rec = WATCHING.get(tabId);
    if (rec) RESUMING.set(tabId, rec.opts || {});
    return;
  }
  if (info.status !== 'complete') return;
  const opts = RESUMING.get(tabId);
  if (!opts) return;
  RESUMING.delete(tabId);
  // 等页面脚本把题目渲染出来再注入
  setTimeout(() => {
    if (!WATCHING.has(tabId) || RESUMING.has(tabId)) return;
    chrome.tabs
      .get(tabId)
      .then((t) => {
        if (!t || !/^https?:|^file:/i.test(t.url || '')) return;
        return watchCall(tabId, 'start', opts);
      })
      .catch(() => {});
  }, 1200);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'watch-post') {
    // 关键：content script 的 fetch 走的是页面自己的源，公网页面访问
    // 127.0.0.1 会被 Chrome/Edge 的本地网络访问（LNA）策略拦掉（Failed to fetch）。
    // 这里由扩展的 background 代发：扩展源 + manifest 里的 host_permissions
    // http://127.0.0.1/*，实测 200。注意 msg.server 只允许本机地址。
    (async () => {
      try {
        const server = String(msg.server || DEFAULT_SERVER).replace(/\/+$/, '');
        if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(server)) {
          return sendResponse({ ok: false, error: '只允许转发到本机服务：' + server });
        }
        const res = await fetch(server + '/api/watch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(msg.payload || {}),
        });
        if (!res.ok) return sendResponse({ ok: false, status: res.status, error: '服务端返回 HTTP ' + res.status });
        const data = await res.json();
        sendResponse({ ok: true, data });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true; // 异步响应
  }
  if (msg?.type === 'watch-grab') {
    const tabId = sender.tab?.id;
    if (tabId == null) return sendResponse({ ok: false });
    grabAllFrames(tabId, msg.limit, msg.rootSel)
      .then((page) => {
        if (!page) return sendResponse({ ok: false });
        // 用标签页的真实地址，不要用 frame 顺序猜（iframe 可能排在前面）
        if (sender.tab?.url) page.url = sender.tab.url;
        if (sender.tab?.title) page.title = sender.tab.title;
        sendResponse({ ok: true, page });
      })
      .catch(() => sendResponse({ ok: false }));
    return true; // 异步
  }
  if (msg?.type === 'watch-shot') {
    const winId = sender.tab?.windowId;
    if (winId == null) return sendResponse({ base64: '' });
    chrome.tabs
      .captureVisibleTab(winId, { format: 'png' })
      .then((dataUrl) => sendResponse({ base64: String(dataUrl || '').split(',')[1] || '' }))
      .catch(() => sendResponse({ base64: '' }));
    return true; // 异步
  }
  if (msg?.type === 'watch-state') {
    const tabId = sender.tab?.id;
    if (tabId != null) {
      if (msg.on) WATCHING.set(tabId, { url: msg.url, since: Date.now(), opts: msg.opts || {} });
      else WATCHING.delete(tabId);
      chrome.action.setBadgeText({ tabId, text: msg.on ? '看' : '' });
      if (msg.on) chrome.action.setBadgeBackgroundColor({ tabId, color: '#1a7f37' });
    }
    return sendResponse({ ok: true });
  }
  if (msg?.type === 'watch-query') {
    sendResponse({ watching: WATCHING.has(msg.tabId) || RESUMING.has(msg.tabId) });
    return false;
  }
  if (msg?.type === 'build-version') {
    sendResponse({ build: BUILD_VERSION });
    return false;
  }
  if (msg?.type === 'watch-toggle') {
    chrome.tabs.get(msg.tabId).then((tab) => toggleWatch(tab)).catch(() => {});
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

async function getServer() {
  const { server } = await chrome.storage.local.get('server');
  return (server || DEFAULT_SERVER).replace(/\/+$/, '');
}

async function solveTab(tab) {
  const tabId = tab.id;
  const notify = (msg) => chrome.action.setBadgeText({ tabId, text: String(msg).slice(0, 4) });

  try {
    notify('答');
    await chrome.scripting.executeScript({ target: { tabId }, files: ['page-actions.js'] });

    // 题目常在（跨域）iframe 里，必须由 background 取每个 frame
    let page = await grabAllFrames(tabId, 100000);
    if (!page || !String(page.text || '').trim()) {
      const [{ result: g }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => globalThis.__quizActions.grabPage(100000),
      });
      page = g;
    }
    if (tab.url) page.url = tab.url;
    if (tab.title) page.title = tab.title;

    let images = [];
    try {
      // 长页（题目排在同一页、需要滚动）只截当前视口会漏题：复用 watcher 整页逐屏截图；
      // 不可滚动时 captureLongPage 返回 null，退回单张可见区截图。
      const [{ result: hasWatcher }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => !!globalThis.__quizWatcher,
      });
      if (!hasWatcher) {
        await chrome.scripting.executeScript({ target: { tabId }, files: ['watcher.js'] });
      }
      const [{ result: full }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => globalThis.__quizWatcher?.captureLongPage?.() || null,
      });
      if (Array.isArray(full) && full.length) {
        images = full.map((base64) => ({ base64, mime: 'image/png' }));
      } else {
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
        const base64 = String(dataUrl).split(',')[1];
        if (base64) images = [{ base64, mime: 'image/png' }];
      }
    } catch (_) {}

    const server = await getServer();
    const res = await fetch(server + '/api/solve-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: page.url, title: page.title, text: page.text, images }),
    });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || '识别失败');

    // 点选也要进每个 frame（跨域 iframe 里的选项在顶层点不到）
    const clickedResults = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: (answers) => {
        if (!globalThis.__quizActions) return null;
        return globalThis.__quizActions.clickInPage(answers);
      },
      args: [out.questions],
    });
    let clicked = [];
    for (const r of clickedResults || []) {
      if (Array.isArray(r && r.result) && r.result.some((c) => c.clicked)) {
        clicked = r.result;
        break;
      }
    }

    const ok = (clicked || []).filter((c) => c.clicked).length;
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#1a7f37' });
    notify(ok + '题');
    setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }), 6000);
  } catch (e) {
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#d1242f' });
    notify('失败');
    setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }), 6000);
  }
}
