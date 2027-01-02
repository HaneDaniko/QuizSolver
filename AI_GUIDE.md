# quiz-solver · AI 操作手册

> 读者：AI Agent（不是人类教程）。目标：不用读源码就能调用、排错、验证。
> 项目根：`quiz-solver/`，版本见 `package.json`（当前 2.3.10）。运行环境：Windows + Node（本机 v24），唯一依赖 `playwright-core`（已装在本目录 `node_modules/`）。
> 人类向文档在 `README.md`；本文件只写「AI 要执行需要知道的事」。

如果你想进行 Pull Requests 相关动作。请阅读 PullRequestAttentions.md

## 0. 30 秒速查

| 想做什么 | 命令 / 接口 |
| --- | --- |
| 启动服务 | `node server.js` → `http://127.0.0.1:7788`（只监听本机） |
| 看服务是否活着 | `GET /api/config` 返回 JSON（`hasKey:true` 表示密钥已解析） |
| 图片 → 答案 | `node cli.js --img a.png --json` |
| 网址 → 识别+自动点选 | `node cli.js --url "https://..." --json` |
| 已开浏览器里的页面 | `node cli.js --attach http://127.0.0.1:9222 --match 网址片段 --json` |
| 只看答案、不点页面（监测） | `node cli.js --attach http://127.0.0.1:9222 --watch --watch-interval 2500` |
| 逐题翻页 | `--loop --max-pages 60 --page-delay 1200` |
| 题目在 canvas / DOM 读不到 | 加 `--image-only`（只认截图）或 `--visual`（坐标点击） |
| 单次无浏览器调用（扩展同款） | `POST /api/watch`（文本+可选截图，有 30 分钟缓存） |
| 同步全流程 JSON | `POST /api/solve-json`（SSE 版：`POST /api/solve`） |

**硬规则**
- 密钥已配在 `config.json`，值形如 `"dsh:TONGJI_API_KEY"`（运行时从 `~/.dsh/.credentials.yaml` 的 `refs` 段读，不是明文）。**不要把密钥打印/写进日志或回复**；包内不带 `config.json`。
- 默认 `autoSubmit:false`；`--submit` 才会点提交。`--watch` 绝不点击页面（强制 `autoClick=false, autoAdvance=false`）。
- 不要读/改用户正在用的 Edge 默认 profile；附加模式只连带 `--remote-debugging-port` 的独立 profile。CDP 断开（`closeBrowser`）**不会关闭**用户浏览器。
- 输出是 UTF-8 中文；PowerShell 里跑 `node -e` 带引号/反斜杠易坏，**复杂脚本先 write 成 `.js` 再 `node x.js`**。

## 1. 配置（`config.json` / `config.example.json`）

`loadConfig()`（`src/config.js`）合并顺序：`DEFAULTS` ← `config.json` ← 环境变量。`config.json` 是机器相关文件，发布包只带 `config.example.json`；当前机器已配好 tongji 网关。

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `baseURL` / `apiKey` / `model` | deepseek 官方 / '' / `deepseek-chat` | 任意 OpenAI 兼容 `/chat/completions` |
| `vision` / `solver` | `null` | 独立 provider `{baseURL,apiKey,model}`；`vision` 用于识图，`solver` 用于推理；不填复用顶层 |
| `visionModel` | `''` | 无 `vision` 时给顶层模型的视觉模型名 |
| `temperature` / `maxTokens` / `timeoutMs` | 0.2 / 6000 / 90000 | `maxTokens` 不够会自动翻倍重试 |
| `headless` / `browserChannel` / `userDataDir` | true / `chrome` / '' | `browserChannel` 可 `chrome`/`msedge`/'' |
| `attachURL` | `http://127.0.0.1:9222` | 附加模式默认端口 |
| `autoClick` / `autoSubmit` / `autoAdvance` | true / false / false | 点选 / 提交 / 逐题 |
| `maxPages` / `pageDelayMs` / `waitAfterLoadMs` | 60 / 1200 / 1500 | 逐题页数、翻页等待、加载等待 |
| `clickMode` | `dom` | `dom` 读结构点；`visual` 截图坐标点（MAA 式） |
| `recognizeMode` | `auto` | `auto`=截图+文本互补；`image`=只认截图 |
| `watchIntervalMs` / `maxWatchMs` / `watchOnce` | 2500 / 1800000 / false | 监测轮询、上限、识别一次就停 |
| `viewportWidth` / `viewportHeight` / `visualJitter` | 1280 / 900 / 6 | 视觉模式 |
| `maxScreenshotHeight` / `slowMo` / `port` / `extraSystemPrompt` | 6000 / 0 / 7788 / '' | |
| `review` | `null`（关闭） | 低置信度复核：`{enabled, threshold, models[], judge, judgeModel, maxQuestions, includeEssay}`；`enabled` 时对 `confidence < threshold` 的题做多模型独立作答 + 多数表决（无严格多数走裁判），结果写进每题 `review` 字段 |

**密钥三种写法**：明文 `sk-...`；`dsh:NAME`（读 `~/.dsh/.credentials.yaml` `refs:` 段）；`env:VAR`（环境变量）。
**环境变量**（覆盖文件）：`QUIZ_BASE_URL` `QUIZ_API_KEY` `QUIZ_MODEL` `QUIZ_VISION_MODEL` `QUIZ_PORT` `QUIZ_HEADLESS`（'0'=false） `QUIZ_USER_DATA_DIR` `QUIZ_ATTACH_URL` `QUIZ_AUTO_ADVANCE`（'0'=false） `QUIZ_MAX_PAGES` `QUIZ_CLICK_MODE` `QUIZ_RECOGNIZE_MODE` `QUIZ_WATCH_INTERVAL` `QUIZ_WATCH_ONCE`（'0'=false） `QUIZ_REVIEW`（'0'=关闭复核）。
**离线 mock**：任一 key 为 `mock` 即整体降级为内置模拟（`QUIZ_API_KEY=mock node test/e2e.js`）。mock 图片只返回 2 题，文本返回 3 题（模拟分片漏题）。

## 2. CLI（`cli.js`）

```
node cli.js --url <网址> [--show] [--no-click] [--loop] [--submit] [--json] [--max-pages N] [--page-delay MS]
node cli.js --attach <http://127.0.0.1:9222> [--match <网址片段>] [--loop] [--no-click] [--json]
node cli.js --img <图片1> [图片2 ...] [--json]
```
| 选项 | 效果 |
| --- | --- |
| `--show` | 有头窗口（默认无头） |
| `--no-click` | 只识别推理，不点 |
| `--loop` | 逐题：点「下一题」直到最后一页 |
| `--submit` | 点选后提交（逐题模式=最后一页提交） |
| `--visual` / `--dom` | 坐标点击 / 结构点击（默认 dom） |
| `--image-only` | 只认截图（canvas/iframe） |
| `--watch` `--watch-once` `--watch-interval <ms>` | 监测模式（只看答案，不点击；`--watch-once` 识别一次即停） |
| `--diagnose` | 只输出页面诊断 JSON（按钮/canvas/iframe），不识别不点击 |
| `--json` | stdout 只输出 JSON（进度走 stderr） |

- `--watch` 的进度按页打印在 stderr，stdout 最后给 `result`；`--json` 下 `onEvent` 静默。
- 退出码：`result.ok ? 0 : 1`。无参数/`--help` 打印用法并 exit 1（`--help` exit 0）。
- **`--json` 结果对象**（`run()` 返回）：
```jsonc
{
  "ok": true, "mode": "url|attach|image|watch|visual|page", "url": "",
  "questions": [{ "index": 1, "stem": "…", "multi": false,
    "options": [{"label":"A","text":"…"}],
    "answer": "B", "answerText": "80", "reasoning": "…", "confidence": 0.93 }],
  "screenshots": ["out/shot-…png"], "clicked": [], "submit": null,
  "pages": [], // 仅 --loop：每页 {page,url,questions,clicked,advanced:{clicked,kind:'next'|'submit',text,reason,mouse,point}}
  "warnings": [], "elapsedMs": 10130
}
```
- `clicked` 项（DOM 模式）：`{index, clicked, how:'label-prefix'|'text-match'|'ordinal'|'not-found'|'no-option-input'|'no-answer'|'visual-point'|'no-point', text, checked, labels:[], wantLabels:[], points:[{x,y}], mouse?}`；逐题模式每页 `clicked` 的 `index` 从 1 重计，**必须用 `pages[i].clicked[j]` 对应**。
- `advanced.reason`：`not-found | next-disabled | only-submit | submit-disabled | click-failed | no-change | max-pages`；`advanced.kind`：`next` / `submit`。
- 多选：`answer` 为升序字母连写（`AC`/`ABC`）；`multi:true`。单选项 `answer` 必为单字母。
- `answer` 为空字符串 = 模型没给出有效答案，**不会自动点 A**（不要当成 A）。

## 3. HTTP API（`server.js`，默认 `127.0.0.1:7788`）

所有 POST body 为 JSON；`POST /api/solve-json`、`/api/solve`、`/api/watch`、`/api/solve-page`、`/api/visual` 均带 `Access-Control-Allow-Origin: *` 与 OPTIONS 204。body 上限 40MB。

### 3.1 `POST /api/solve-json` → `run()` 完整结果（同 CLI `--json`）
```json
{ "url":"https://…", "attach":"http://127.0.0.1:9222", "pageMatch":"…",
  "images":[{"base64":"…","mime":"image/png","name":"q1.png"}],
  "autoClick":true, "autoSubmit":false, "autoAdvance":false, "maxPages":60, "pageDelayMs":1200,
  "clickMode":"dom", "recognizeMode":"auto", "headless":true,
  "watch":false, "watchIntervalMs":2500, "watchOnce":false, "maxWatchMs":1800000 }
```
- 字段校验：`url` 必须 `^(https?|file)://`，否则 400 `{ok:false,error:"网址必须以 http:// 或 https:// 开头"}`；`attach:true` 取 `cfg.attachURL`，无协议自动补 `http://`。
- 空输入报「缺少输入」。`autoClick` 等只有 `typeof` 匹配才覆盖配置。
- ⚠️ `watch:true` 走 `/api/solve-json` 会同步阻塞到监测结束（最长 30 分钟）→ 监测用 SSE 或 `/api/watch`。

### 3.2 `POST /api/solve` → SSE（`text/event-stream`）
- 每帧 `data: {json}\n\n`。类型：
  - `{type:'progress', stage, message, progress}`；`stage` ∈ `browser|recognize|solve|click|page|warn|error|done|watch`（`watch` 帧带 `questions` 数组，每页一次）
  - `{type:'result', result}` 最后一帧
  - 心跳 `{stage:'ping'}` 每 15s（无 `type`，可忽略）
- 客户端 `AbortController` 断开 → 服务端 `res.on('close')` abort → `run()` 收 `signal` 停止（监测模式用）。

### 3.3 `POST /api/watch` — 扩展监测的「单次识别」入口（无浏览器）
- 请求：`{ url, title, text, shotHash, images:[{base64,mime}], recognizeMode, changeHint }`
- 返回：`{ ok, questions:[{stem,multi,options:[{label,text}],answer,answerText,reasoning,confidence}], warnings, error, elapsedMs, cached }`
- **不点任何东西**，只识别推理。缓存：`WATCH_CACHE` TTL 30 分钟、最多 200 条 LRU；key = `sha1(recognizeMode + '|' + url + '|' + shotHash + '|' + sha1(整段 text))`。命中时返回 `cached:true`（几 ms）。
- 失败也返回 HTTP 200 + `{ok:false,error}`（扩展按 body 判断）。
- 每次请求记一行到 `out/watch.log`（>2MB 轮转 `watch.old.log`）。

### 3.4 `POST /api/solve-page` — 扩展「识别并作答」的识别阶段
- 请求 `{url,title,text,images:[{base64,mime}],recognizeMode}` → 返回 `runPageContent` 结果：`{ok, mode:'page', url, title, questions, screenshots, clicked:[], submit:null, warnings, elapsedMs}`（服务端不点，点选由扩展 `clickInPage` 完成）。

### 3.5 `POST /api/visual` — 截图 → 坐标
- 请求 `{ screenshot(base64 或 data URL), dpr, imgWidth, imgHeight, cssWidth, cssHeight }`（缺 screenshot → 400）。
- 返回 `{ok, mode:'visual', questions:[{…, options:[{label,text,point:{x,y}|null}]}], nav, pixels:{circles,groups,buttons}}`。坐标由图像算法算（不靠模型猜），`point` 为 CSS 像素。

### 3.6 GET
| 路由 | 返回 |
| --- | --- |
| `/api/config` | `{model, visionModel, baseURL, hasKey, hasVisionKey, autoClick, autoSubmit, autoAdvance, maxPages, pageDelayMs, clickMode, recognizeMode, viewportWidth, viewportHeight, headless, browserChannel, attachURL, watchIntervalMs, watchOnce}` |
| `/api/ext-version` | `{ok, disk, build, error}`（磁盘扩展版本 vs background 内 BUILD_VERSION） |
| `/api/tabs?endpoint=&match=` | `{ok, endpoint, tabs:[{url,title,junk}], picked, reason}`（连不上时 HTTP 200 `{ok:false,error,tabs:[]}`） |
| `/api/diagnose?endpoint=&match=` | `{ok, endpoint, url, info:{url,title,viewport,scroll,inputs,buttons:[{tag,cls,text,kind,disabled,x,y,w,h}],canvases,iframes}}` |
| `/shots/<file>.png` | 读 `out/<file>`；其余静态路径读 `public/`（`/` → `public/index.html`）；`/favicon.ico` 204 |

## 4. 模块化调用（Node）

```js
const { loadConfig } = require('./src/config');
const { LLM } = require('./src/llm');
const { run, runPageContent } = require('./src/pipeline');
const cfg = loadConfig();
const llm = new LLM(cfg);
const result = await run({
  url: '', attach: 'http://127.0.0.1:9222', pageMatch: 'quiz', images: [], watch: false,
  cfg, llm, overrides: { autoClick: false, autoAdvance: true, maxPages: 10 },
  onEvent: (e) => {},          // {stage,message,progress,questions?}
  signal: abortController.signal, // 可选
});
```
- `run()` 自动启动/附加浏览器并在 `finally` 关闭（CDP 只断开）；**图片模式**不需要浏览器也能跑（但仍会启动，除非…实际会 `launchBrowser`；测试里用 mock 时正常）。
- `runPageContent({url,title,text,images,cfg,llm,onEvent,shotCache})`：纯识别，不碰浏览器。
- `new LLM(cfg)`：`.enabled`、`.isMock`、`.hasVision`、`.extractQuestionsFromText(text)`、`.extractQuestionsFromImage(base64,mime,hint)`、`.solveQuestions(questions)`、`.chat(messages,{model,temperature,maxTokens,json,provider})`。
- `src/llm.js` 还导出 `extractJSON, repairJSON, normalizeQuestions, toLabelList, MOCK_BANK`。
- `src/browser.js` 导出 `launchBrowser, attachBrowser, listPages, pickPage, isJunkPage, closeBrowser, captureScreenshots, extractPageText, autoScroll, clickAnswers, clickSubmit, clickNext, getPageSignature, inspectNavigation, ensureActions, realClick, waitForChange, diagnose, grabPng`。
- 注意：`attachBrowser` 返回 `{browser, context, persistent, attached, endpoint}`，**没有 `pages` 字段**；取页用 `listPages(handle)` 或 `handle.context.pages()`。
- `page-actions.js` 被 Playwright 用 `addScriptTag` 整包注入到 `globalThis.__quizActions`（`ensureActions`）；扩展端也注入同一文件（唯一真源）。**Playwright `page.evaluate(fn)` 会序列化函数，函数体不能引用模块级变量**——要引用就调 `__quizActions.xxx`。

## 5. 模式与行为要点

| 模式 | 触发 | 行为 |
| --- | --- | --- |
| 图片 | `images` 非空、无 url/attach | 视觉模型识图（`auto` 时仅截图）→ 推理 → 无点击 |
| 网址 | `url` | 启动无头浏览器 → 截图 → 识别（文本交叉校验补全）→ 可选点击/翻页 |
| 附加 | `attach` | CDP 连已开调试端口的浏览器，选页（`pageMatch` 包含匹配；跳过 junk 页）→ 同上；结束只断开 |
| 监测 | `watch:true` | 固定间隔轮询指纹；变化才识别；`seen` 缓存；绝不点击；`result.mode='watch'` |
| 逐题 | `autoAdvance:true` | 每页识别→点选→`clickNext`（真实鼠标优先→DOM 事件→再真实鼠标；`waitForChange` 轮询指纹最多 20×250ms）→ 重复指纹/无按钮/提交/maxPages 停止 |
| 视觉 | `clickMode:'visual'` | 固定视口 1280×900 → 截图 → `readFromShot` 找圆圈/按钮 → 坐标点击（`visual-point`） |
| 只认截图 | `recognizeMode:'image'` | 完全不用文本，适合 canvas/iframe |

**点击可靠性**（`src/browser.js` + `extension/page-actions.js`）：
- `clickAnswers`：注入 `clickInPage` → 对 `clicked && !checked` 用 `realClick`（CDP `page.mouse`，isTrusted=true）补点 → 逐 frame 回读 `input:checked` 总数校正 `checked`。
- 分组：先按 `name`（≥2 同 name）；剩下的按「最近含 2~8 个 input 的祖先」；再按 DOM 顺序平均切分兜底。checkbox 组先取消不该选的项；已 checked 的不再点。
- `clickNext`：`locateNext` → 被遮罩挡住（`hittable:false`）时 `clearOverlays` 临时 `pointer-events:none`，`finally` 还原 → 真实鼠标 → 指纹变化确认 → 失败退 `advancePage` 事件序列 → 再补真实鼠标。**不要同时调 `fireSequence` 和 `el.click()`（会翻两页）**。
- 文本抽取必须用 `innerText`（克隆节点挂到屏幕外容器），否则选项会糊成一行。

**监测（`runWatch`）**：间隔下限 800ms；`maxMs` 下限 10s；`watchOnce` 识别出题即 break；URL 变了会跟随（attach 且给了 pageMatch 时切到匹配新标签页）；退出 `result.ok = questions.length>0`，无题时 error=「监测结束，期间没有识别到选择题」。

**浏览器附加前提**：Chromium 136+ 禁止默认 profile 开调试端口 → 必须独立 `--user-data-dir`。一键启动：`node open-browser.js [url] [--channel msedge] [--port N] [--profile dir]`（Chrome 默认 9222 / `~/.quiz-solver-profile-chrome`；Edge 9223 / `~/.quiz-solver-profile-msedge`）。扩展（`extension/`，MV3，version 2.3.10）可替代：加载解压目录 → 点图标/右键/`Alt+Shift+S`（作答）/`Alt+Shift+W`（监测）；permissions 含 `debugger`（扩展里用 CDP 做真实鼠标）。

## 6. 排错表

| 现象 | 原因 / 处理 |
| --- | --- |
| `EADDRINUSE` | 7788 被占：`Get-NetTCPConnection -LocalPort 7788 -State Listen` 找 PID → `taskkill /F /PID <pid>` → 重启 |
| `/api/config` 打不开 | 服务没跑：在 `quiz-solver` 下 `node server.js` |
| `hasKey:false` / 提示未配置密钥 | `config.json` 的 `apiKey` 为空，或 `dsh:NAME` 在 `~/.dsh/.credentials.yaml` 不存在，或 `env:VAR` 未设 |
| 连不上调试端口 | 浏览器不是带 `--remote-debugging-port` + 独立 `--user-data-dir` 启动的 → `node open-browser.js` |
| 「没有可用的题目页面」 | 只开了 Edge 新标签页（`ntp.msn.cn`，被判 junk）或目标标签页被关 |
| 识别到 0 题 | 登录页/验证码、题目在 canvas/iframe → `--image-only` 或 `--diagnose` 看结构；`recognizeMode:'image'` |
| 点选了但 `checked:false` | 结构不匹配（`how:'not-found'`/`no-option-input`）→ `--diagnose`、`--visual`；或 `--no-click` 人工点 |
| 翻页没反应 | 页面只认 isTrusted → 已用真实鼠标；仍失败看 `advanced.reason`；`--diagnose` 确认按钮识别 |
| 模型超时 | `timeoutMs` 默认 90s；AbortError → 「模型请求超时（Nms）」 |
| 回答被截断 | `maxTokens` 6000 自动翻倍重试；仍空 `answer` 会留空不猜 A |
| 扩展「连不上本地服务」 | 用 popup 或 background 转发（`watch-post`）；改完磁盘文件需在 `edge://extensions` 点「重新加载」 |
| `npm` 在 PowerShell 被拦 | 用 `cmd /c "npm ..."` |

## 7. 验证 / 测试

```bash
npm test            # 33 套串联，约 509 项（离线；用 mock + 本地 HTML fixture）
npm run test:watch  # watch.js + watch-ext.js + watch-edge.js + ui-watch.js
node test/e2e.js    # 单套示例：LLM + 浏览器 + 服务层
```
- 测试全程离线（`apiKey:"mock"`）；会真实启动本机 Chrome/Edge（需要能启动浏览器）。UI 冒烟（`test/ui-*.js`）需要 7788 服务在跑（部分用 7799：`QUIZ_PORT=7799 node server.js`）。
- 改代码后最小回归：`node test/e2e.js && node test/multi.js && node test/advance.js && node test/trusted.js && node test/overlay.js && node test/extension.js`。
- 真实模型冒烟：`node test/multi-real.js`、`node test/recognize-mode-real.js`（无密钥则跳过）。

## 8. 目录

```
quiz-solver/
├── server.js  cli.js  open-browser.js  start.bat  config.example.json  README.md  AI_GUIDE.md
├── src/        config.js llm.js browser.js pipeline.js visual.js image.js shots.js
├── extension/  manifest.json popup.* background.js watcher.js frame-reader.js page-actions.js
├── public/     index.html app.js style.css（网页界面）
├── test/       48 个 js + html fixture（离线测试）
├── tools/      check-ext.js（其余为开发期辅助，未随发布包）
└── out/        运行时生成：截图、watch.log（不入包）
```
