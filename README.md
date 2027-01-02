# QuizSolver

> 浏览器扩展 + 本地服务：自动识别网页里的选择题 / 填空题 / 大题（解答题），推理出答案，并可在页面上自动作答或点选。

![Version](https://img.shields.io/badge/version-2.3.10-blue)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2018-brightgreen)
![Platform](https://img.shields.io/badge/browser-Chrome%20%7C%20Edge-blue)

## 这是什么

QuizSolver 输入一个网址、已打开的网页或题目图片，自动：

1. 识别页面里的题目（选择题 / 多选题 / 填空题 / 大题）；
2. 调用大模型推理出答案与解析（含 LaTeX 公式）；
3. 在网页上自动点选选项、自动填入填空题/大题答案，或只把答案浮在页面角落（监测模式，不碰页面）。

识图与解题可以分离：`vision` 用一个支持图片的模型转录题目，`solver` 用一个擅长推理的模型作答。

## 特性

- 三种入口：已打开的网页（扩展）、网址模式（Playwright 打开）、图片模式（上传截图）
- 多种题型：单选 / 多选 / 填空 / 大题（解答题，输出完整解题过程）
- 公式渲染：MathJax / KaTeX 自动还原成 LaTeX，答案面板里用 KaTeX 显示
- 跨域 iframe：扩展用 `allFrames` 逐帧读取，超星、学习通等把题目塞 iframe 的站也能读
- 长页分段：同一页多题自动滚动逐屏截图，分屏对齐题目边界
- 监测模式：只看答案、绝不点页面，适合正式考试
- 逐题作答：自动点「下一题」/ 答题卡，循环做完一整卷
- 自绘选项：支持 Vue / Element Plus 等纯 `div` 选项、Canvas 视觉坐标模式
- 外观：深色 / 浅色主题、自定义强调色、背景图片与透明度
- 可插拔模型：OpenAI 兼容（`/chat/completions`）与 Anthropic（`/v1/messages`）自动识别

## 快速开始

```bash
cd quiz-solver
npm install                      # 只装 playwright-core，无需下载 Chromium

cp config.example.json config.json   # Windows: copy config.example.json config.json
# 编辑 config.json，至少填写 apiKey（图片模式还需 vision.apiKey）
```

启动服务：

```bash
npm start          # 打开 http://127.0.0.1:7788
```

### AI 托管安装

我们编写了 AI_GUIDE.md 以向 AI 说明安装步骤。将 AI_GUIDE 提交给你的 AI 即可。

### 安装浏览器扩展

1. 打开扩展管理页（Chrome：`chrome://extensions`；Edge：`edge://extensions`），开启「开发者模式」
2. 点「加载已解压的扩展程序」，选择本项目的 `extension/` 目录
3. 点工具栏的扩展图标 → 「识别并作答」

也可以右键菜单「识别并作答本页选择题」，或快捷键 `Alt+Shift+S`（作答）/ `Alt+Shift+W`（监测）。

> 改了扩展代码，必须去扩展页点「重新加载」——「加载已解压的扩展」装的扩展不会自动热更新，这是最容易踩的坑。弹窗底部会显示版本号；磁盘代码比浏览器新时会变黄提醒。

### 命令行 / 网页界面

```bash
node cli.js --url "https://example.com/quiz"          # 网址模式
node cli.js --attach "http://127.0.0.1:9222"          # 附加到已打开的浏览器
node cli.js --img q1.png q2.jpg                       # 图片模式
node cli.js --url "..." --loop                        # 逐题作答（自动下一题）
node cli.js --attach "..." --watch                    # 监测模式（只看答案）
```

附加到浏览器需要它带调试端口启动：

```bash
npm run open-browser                        # 启动 Chrome（端口 9222）
npm run open-browser -- --channel msedge    # 用 Edge（端口 9223）
```

## 配置

`config.json` 主要字段：

```json
{
  "baseURL": "https://api.deepseek.com/v1",
  "apiKey": "sk-xxx",
  "model": "deepseek-chat",
  "vision": { "baseURL": "...", "apiKey": "...", "model": "..." },
  "solver": { "baseURL": "...", "apiKey": "...", "model": "..." }
}
```

- `vision`：识图模型（可读图片），不填复用顶层配置
- `solver`：解题模型（擅长推理），不填复用顶层配置
- `apiKey` 支持 `"dsh:NAME"`（从 DSH 凭据读取，不落盘明文）、`"env:NAME"`（环境变量）、明文三种写法
- `essayPrompt`：大题的作答风格提示词（可选）
- `review`：**低置信度复核**（多模型独立作答 + 投票，默认关闭，见下文）

也可以直接在扩展弹窗的「API 配置」里填 Base URL / API Key / 模型 / 大题风格，预设 DeepSeek Platform 与同济 URL。

环境变量优先：`QUIZ_API_KEY`、`QUIZ_BASE_URL`、`QUIZ_MODEL`、`QUIZ_VISION_MODEL`、`QUIZ_PORT`、`QUIZ_AUTO_ADVANCE=1`、`QUIZ_RECOGNIZE_MODE=image`、`QUIZ_WATCH_INTERVAL` 等。

## 用量与余额（消耗了多少 Token、模型还剩多少钱）

每次模型返回都会带回 `usage`（提示/补全 token 数），QuizSolver 把它累计下来：

- 网页界面顶部有「模型用量与余额」卡片：**余额、累计 Token、今日 Token、累计花费**，以及按模型/按阶段的明细表；
- 浏览器扩展弹窗底部有折叠的「模型用量与余额」面板；
- 监测模式浮层的时间行会显示本次识别的消耗（`本次消耗 N token（入 X / 出 Y）`）；
- 每次作答的结果里也带本次 `usage`（网页结果头部显示「消耗 N token」）。

数据保存在 `out/usage.json`（可用环境变量 `QUIZ_USAGE_FILE` 换路径），累计口径包括：`totals`、`byModel`、`byKind`（vision/extract/solve/review/judge）、`byDay`、最近 60 条 `recent`。网页界面有「清零」按钮（`POST /api/usage/reset`）。

**花费估算**：在 `config.json` 里配单价（单位：`pricing.currency` 每百万 token；`CNY` 显示 `¥`、`USD` 显示 `$`），网页界面也可以直接填：

```json
"pricing": {
  "currency": "CNY",
  "models": {
    "deepseek-chat": { "input": 2, "output": 8 }
  }
}
```

不配单价时 token 照常统计，花费显示「未配置单价」。

网页界面和扩展弹窗的今日 Token 一行会显示今日花费，明细表按模型列出花费；网页界面保存单价时只会更新当前解题模型的条目，其它模型（视觉、复核）已有的单价不会被覆盖，`default` / `*` 兜底单价也会保留。页面在后台标签页时不会每 30 秒轮询用量，切回页面后立即刷新。

**余额**：

- DeepSeek 官方接口（`GET /user/balance`）支持自动查询，60 秒缓存，界面显示总余额/赠送/充值；
- 其它服务（包括同济网关）没有公开余额接口，会显示「不可查询」并提示，此时在 `config.json` 里手填：

  ```json
  "balance": { "amount": 88.5, "currency": "CNY" }
  ```

  或在网页界面的用量卡片里填「手填余额」。手填余额不会自动扣减，只是展示。

接口：`GET /api/usage`（`?balance=0` 只取 token、`?refresh=1` 强制刷新余额）、`POST /api/usage/reset`、`POST /api/usage/config`（保存单价/手填余额）。

## 低置信度复核（多模型投票）

主模型给的 `confidence` 低于阈值时，把这道题再交给几个**不同的模型独立作答**（不给它们看主答案，避免被带偏），然后投票：

| 情况 | 处理 |
| --- | --- |
| 超过半数模型答案一致 | 采用多数答案；一致同意置信度提到 ≥95%，3/4 同意提到 ≥90% |
| 没有严格多数（如 2:1:1） | 调**裁判模型**（默认第一个复核模型，不是出主答案的主模型）在候选答案里裁决，置信度 60% |
| 裁判也失败 / 关闭裁判 | 保留主答案并降低置信度，标「复核存疑」 |
| 某个复核模型报错 | 记入 `review.errors`，不影响其它模型；全部失败时保留原答案 |

配置（`config.json`）：

```json
{
  "review": {
    "enabled": true,
    "threshold": 0.75,
    "models": ["glm-4.7", "kimi-k2", "qwen3-max"],
    "judge": true,
    "judgeModel": null,
    "maxQuestions": 20,
    "includeEssay": false,
    "timeoutMs": 45000
  }
}
```

- `threshold`：置信度低于它才复核；`0` 表示复核所有题，`1` 表示全部复核
- `models`：复核模型名（复用当前 `solver` / 顶层配置的 baseURL 与 apiKey）；也可以写对象 `{"baseURL":"...","apiKey":"...","model":"..."}` 用独立服务
- `judge`：没有严格多数时是否让裁判裁决；`judgeModel` 不填 = 用第一个复核模型
- `timeoutMs`：单次复核调用超时（默认 45000ms）；慢模型不会拖垮整轮（某题领先票数已过半时会早停，不再等剩余慢模型）
- `maxQuestions`：一次最多复核多少道低置信度题（控制花费）；`includeEssay`：是否也复核解答题
- 环境变量 `QUIZ_REVIEW=0` 可临时关闭；`apiKey` 为 `mock` 时不触发复核

结果里每题会多一个 `review` 字段：`{changed, consensus, viaJudge, agree, total, votes:[{model,answer,confidence,primary}], originalAnswer, originalConfidence, errors}`。网页界面与扩展监测浮层会显示「复核通过 / 复核改答 / 复核裁决 / 复核存疑」徽章及每个模型的投票明细。

## 项目结构

```
extension/            浏览器扩展（popup + content script + background）
src/                 服务端核心（识别管线、模型调用、配置）
server.js            本地服务（扩展/网页界面共用）
cli.js               命令行入口
public/              网页界面
test/                回归测试（node test/<name>.js）
```

## 版本更新日志

### v2.3.10（2027.01.02）

Pull Requests from Dr-Jeerry
- 网页界面默认的「已打开的网页」标签页更安静：未启动浏览器调试端口时不再弹大块红色报错，改为一行暖色提示，标明每 5 秒自动重试；浏览器连上后标签页列表自动出现，连上后显示连接状态行。
- 用量与余额卡片默认收起，标题栏一行显示「今日 / 累计 token」速览，点击标题或箭头展开完整明细；静默刷新（`b = null`）时也会更新明细、更新时间和收起时的速览。
- 「图片模式」隐藏网页专用的作答设置和实时监测按钮，只保留主按钮并占满一行；**已选题目页不会因为端点输入框失焦再次触发 `change` 而被清空**。

### v2.3.9（2026.12.31）

Pull Requests from Dr-Jeerry
- 网页界面换新：统一卡片、圆角、配色与间距，顶部改为模型 / 视觉 / 接口 / 密钥状态标签；三块功能合并到一张工作台卡片里，空状态和进度提示更清楚。
- 三个模式改成可键盘操作的标签页（`←` / `→` / `Home` / `End`）；高级选项排成一行，窄屏自动折行，手机上不再横向溢出。
- 结果卡片的答案、多选标记、解析和点选状态重新排版；用量与余额区改成四个指标格 + 价格明细表，手机上也能直接查看和编辑单价。
- 走查与清理：连接失败时只显示简短说明并把完整报错折叠起来，修正了标签页与按钮的 ARIA 状态。

### v2.3.8（2026.12.31）

Pull Requests from Dr-Jeerry
- 修复花费币种显示：`pricing.currency` 为 `USD` 时网页界面和扩展弹窗仍显示 `¥`，现在按配置的币种显示（`public/app.js`、`extension/popup.js`）。
- 今日 Token 一行新增今日花费；明细表新增按模型的花费列。
- 修复在网页界面保存单价时会把其它模型的单价（视觉 / 复核模型）覆盖掉的问题：现在只更新当前解题模型，并保留其它条目。
- 网页界面单价区显示当前解题模型名；页面在后台时不再轮询用量，切回时立即刷新。

### v2.3.7（2026.12.31）

Pull Requests from Dr-Jeerry
- 修复用量卡片在「单价表里没有当前模型」时把 0 元显示成已配置单价的问题：现在只有在实际用过的模型能匹配到单价时才显示花费，否则显示「未配置单价」（`src/usage.js` 的 `getUsage`）。
- 自动清理过期截图：`out/` 下 `page*/watch*/visual*/tab*/shot*` 截图默认只保留最近 100 张（`QUIZ_SHOT_KEEP` 可调，设 0 关闭），不再无限增长；不触碰其它文件（`src/shots.js`）。

### v2.3.6（2026.12.31）

- 新增后台启动 / 停止脚本：`start-bg.bat`（后台隐藏启动，无需保持窗口开启）、`stop.bat`（结束进程）。
- 新增本地宿主（Native Messaging）：`native-host/` 下的 `native-host.js`（启动/停止/状态控制）、`install-host.bat`（安装到 Edge 注册表）、`uninstall-host.bat`（卸载）。
- 扩展面板新增「启动服务 / 停止服务」按钮，并在使用（监测 / 作答）时自动后台启动本地服务。
- `server.js` 启动时写入 `server.pid`，供停止脚本 / 宿主结束进程。
- `.gitignore` 忽略 `server.pid` 与本地宿主配置。

### v2.3.5（2026.12.31）

Pull Requests from Dr-Jeerry
- 新增**模型用量与余额**功能：
  - 每次模型响应按 `usage` 记账并落盘到 `out/usage.json`，统计累计 / 今日 token、按模型、按阶段（vision/extract/solve/review/judge）、按日期与最近 60 条明细；
  - 网页界面顶部新增「模型用量与余额」卡片（余额、累计 Token、今日 Token、累计花费、明细表），支持手填余额与单价、刷新、清零；
  - 扩展弹窗底部新增折叠的「模型用量与余额」面板；监测浮层与作答结果显示本次消耗的 token；
  - `pricing` 配置按每百万 token 估算花费；`balance` 支持手填，DeepSeek 官方支持自动查询 `/user/balance`（其它服务商提示不可查询）；
  - 新增接口 `GET /api/usage`、`POST /api/usage/reset`、`POST /api/usage/config`，`/api/solve-json`、`/api/solve-page`、`/api/watch`、`/api/visual` 返回本次 `usage`。

### v2.3.4（2026.12.30）

Pull Requests from Dr-Jeerry
- 优化**低置信度复核**：
  - 复核调用单独超时（`review.timeoutMs`，默认 45 秒），慢模型不再拖垮整轮；
  - 早停：某题的领先票数已超过「可能总票数」的一半时，不再等待剩余慢模型；
  - 每个复核模型内部按 5 题一批、最多 2 批并发，复核更快也不易触发限流；
  - 裁判默认改为第一个复核模型（`judgeModel` 可指定），避免出主答案的主模型自己裁决；同名/重复模型不重复计票；
  - 置信度分级更保守：只有 2 票一致（其余复核失败）只给 0.85，3 票以上全票一致才给 0.95；
  - 主模型提示词新增 `confidence` 标定要求，按真实把握打分而不是习惯性写 1.0；
  - 复核进度与「改答 N 道 / 置信度提升 N 道」会实时推送到界面。

### v2.3.3（2026.12.30）

Pull Requests from Dr-Jeerry
- 新增**低置信度复核（多模型投票）**：`review.enabled` 打开后，主模型 `confidence` 低于 `threshold` 的题会交给 `review.models` 里的多个模型独立作答（不暴露主答案），按多数表决改答案/提升置信度；没有严格多数时由裁判模型（默认主模型）裁决；个别模型失败不影响整体，全部失败保留原答案。
- 复核结果写入每题的 `review` 字段（票数、各模型答案、原始答案、是否改答、错误），并在网页界面、扩展监测浮层显示「复核通过 / 复核改答 / 复核裁决 / 复核存疑」徽章与投票明细。
- 配置新增 `review` 段（`config.example.json` 有模板），环境变量 `QUIZ_REVIEW=0` 可临时关闭；`mock` 模式不触发复核。

### v2.3.2（2026.12.28）

Pull Requests from Dr-Jeerry
- 修复慕课长页「有时刷不到最后一题」：长页逐屏截图时，若某一屏与上一屏画面完全相同，旧逻辑会直接当作「到底了」而 `break`，导致后面的题（实测第 13~15 题）全部漏识别，同一页有时 15 题、有时 10 题。
  - 同一帧改为最多重试 3 次（间隔 250/500/750ms，重试期间重新对齐滚动位置）；重试后拿到新画面就继续往下拍，重试后仍同帧且页面高度没变才停止。重试次数记录在 `state._long.sameShots`。
  - 滚动到底后先等最多 4×200ms，检查懒加载有没有把页面高度撑长；撑长就继续拍，不再一到底就收工。
  - 滚动被页面弹回（滚不到位）改为重试 3 次（每次等 200ms 再设一次位置），仍滚不动才 `stuck=true` 停止。
- 适用场景：慕课（icourse163）长页在滚动中段因懒加载 / MathJax 重排短暂停在上一帧、或滚到底后题目还要过一会儿才渲染出来。

### v2.3.1（2026.12.25）

- 修复好课平台逐题作答「一次跳两题 / 翻页后内容未变化」的根因：`questionSignature` 之前用 `slice(0,400)` 只截到页头（题干在 400 字符之后），翻页后指纹不变 → 被误判「没翻页」→ 真实鼠标点击后再次补点「下一题」连跳两题。改为对「剔除作答区后的整页文本」做双 32 位 FNV-1a 哈希（不截断）。
- 新增 `currentQuestionNo()`（读答题卡 `.answer-sheet-item.current` 的题号），翻页判定优先用题号、无答题卡时回退指纹；`waitForChange` 重构为 `waitForNav(targetNo, beforeNo, beforeSig, timeout)`，按目标题号幂等验证，彻底消除「点击成功但验证超时 → 二次点下一题」的竞态。

### v2.3.1 Fixed1（2026.12.25）

- 修复好课平台翻页连跳两题的真正根因：该站「下一题」点击会先异步保存答案（耗时数秒）才翻页；上一版在真实鼠标点击后只等 4s 就判定「没翻页」→ 又走 `advancePage` 补点一次 → 两次点击连跳两题。改为：真实鼠标点击派发成功即视为已点，绝不因验证超时补刀；翻页验证超时从 8s 放宽到 15s。
- 新增真实 Vue 3 复现测试（`test/hk-repro.html` + `test/hk-nav-repro.js`）：验证合成 click 能触发 Vue `@click` 翻页；翻页异步 5s 时旧逻辑 7→9（连跳）、修复后 7→8（单步）。

### v2.3.1 Fixed2 (2026.12.28)

- 添加了 PullRequestAttentions.md 用于管理 Pull Requests 的规范。
- 在项目中删除了 Legacy_README.md
- 修改了 README.md 与 AI_GUIDE.md 中关于 Pull Requests 的相关内容。

### v2.3.0（2026.12.25）

- 外观优化：支持深色 / 浅色主题切换、自定义强调色、背景图片上传（自动压缩到 1280px 内）与透明度调整，设置保存在 `chrome.storage.local`。
- 修复好课平台逐题作答不稳定：连跳两题 / 无法下一题 / 不回答——该站没有「下一题」按钮、翻页靠右侧答题卡题号，且单选选中后会异步自动翻页。答题卡翻页改为按题号幂等定位（点「下一页的题号」而不是「当前题 + 1」），并把自动翻页检测从单次 400ms 改成轮询 1.5s，彻底消除竞态。

### v2.2.4（2026.12.25）

- 修复好课平台大题「不填入」：该站大题用 Vditor 富文本编辑器（内容存在 JS 实例里，不认 `innerHTML` + 合成 `input`）。`fillTextInput` 的 contenteditable 分支改用 `document.execCommand('insertText')` 走原生输入管线。
- 修复好课平台「不翻页」：新增 `findAnswerSheetNext()` 从右侧答题卡定位下一题。

### v2.2.3（2026.12.25）

- 修复逐题作答「一次跳两题」：单选选中后部分平台会自动翻页，扩展再手动点「下一题」就跳两题。新增 `questionSignature()`（剔除作答区后计算页面指纹）检测「平台已自动翻页」，命中即跳过手动翻页；同时去掉自绘选项点选里多余的 `el.click()`。

### v2.2.2（2026.12.25）

- 修复好课平台（Vue3 + Element Plus）自绘选项点选失败：选项是纯 `div`（无原生 `radio`/`checkbox`），新增 `PSEUDO_SEL` 收集 `[role=radio/option]`、`.quiz-select-item` 等伪选项后点选。

### v2.2.1（2026.12.25）

- 修复 Canvas RCE（TinyMCE 富文本）大题/填空「空题错位」：填入元素收集后按顶层视口 Y/X 排序，与题目顺序对齐。

### v2.2.0（2026.12.25）

- 新增大题（解答题/计算题）识别与自动作答：输出完整解题过程 + 最终答案，支持 LaTeX；选择题 / 填空题 / 大题混排自动区分。
- 新增 `essayPrompt` 配置项：可注入自定义提示词，主动选择大题的作答风格。

### v2.1.0（2026.12.25）

- 修复「仅作答 10 题」漏题：页面文本识别上限从 15000 字大幅提高，分块读取不再截断后半段题目。
- 填空题格式：默认只填最终答案、不写式子；未说明保留位数时默认两位小数。

### v2.0.0（2026.12.25）

- 建立版本系统：标题改为「QuizSolver + 版本号」；弹窗底部显示 `v版本号 · 发布日期 · 作者`。
- 修复填空题自动作答在 Canvas 页面（多空、混排、不同题型环境）的填入 bug。

---

以下是1.0版本更新日志。由Jeerry更新维护

---

### v1.6.6

- 识别一次就停：新增 `watchOnce` 选项，识别出本页题目后自动停止监测，浮层保留答案。
- 拍照上限提高：长页分屏上限从 12 提到 30。

### v1.6.4

- 修复推理模型输出被截断导致「整页全答 A」：检查 `finish_reason === 'length'`，自动翻倍 `max_tokens` 重试；删掉「没答案就默认选 A」的兜底；默认 `maxTokens` 提到 6000。

### v1.6.3

- 同一次识别里重复的截图只调一次模型（按内容分组去重）；「只认截图」模式 0 题文案修正；长页超上限明确提示。

### v1.6.2

- 长页分屏对齐题目边界：下一屏从「第一道被切断的题」开头开始，不再按固定步长切，避免题目被拦腰截断。

### v1.6.1

- 长页提速：单屏缓存（30 分钟 / 120 屏）、有限并发（3 张）、遮罩图复用、单屏页面不再白滚一遍。

### v1.6.0

- 长页（同页多题需滚动）支持逐屏截图识别，最多 30 屏，拍完滚回原位。

### v1.5.9

- 画面指纹带容差：`visualDiff` 用「至少 6 格差 >24」判断画面变化，抗锯齿 / 光标等渲染噪声不再误判成「新画面」。

### v1.5.8

- 监测浮层「闪」修复：截图不再隐藏浮层，改用 `maskShot` 把浮层区域涂白；画面指纹改成缩略灰度图比较。

### v1.5.7

- 慕课（icourse163）优化：MathJax/KaTeX 公式还原成 LaTeX；站点配置（CSS 选择器只抽题目区）；429/503 自动退避重试；浮层不再进模型截图。

### v1.5.6

- 自绘选项（Element UI 的 el-radio / el-checkbox）点选：`usable(input)` 同时认隐藏 input 的可见外层标签。

### v1.5.5

- 整页跳转后自动接着监测：background 记住监测参数，页面整页跳转后自动重新注入 watcher。

### v1.5.4

- 修复 Chrome/Edge 本地网络访问（LNA）策略导致的 `Failed to fetch`：content script 改经 background 转发请求到本地服务。

### v1.5.3

- 修复「一会识别失败、一会在识别」：失败后不记指纹，4 秒起自动退避重试；倒计时不再算进页面指纹。

### v1.0.0 – v1.5.2

- 初始版本（Jeerry）：选择题识别与推理、自动点选、监测模式、网页界面、命令行，以及逐题作答、图片模式、视觉坐标模式等基础能力。

> 更详细的实现细节、踩坑记录与测试说明见 [Legacy_README.md](Legacy_README.md)；给 AI Agent 用的操作手册见 [AI_GUIDE.md](AI_GUIDE.md)。

## Pull Requests

本项目支持 Pull Requests，最新规则详见 PullRequestAttentions.md

## License

本项目采用 MIT 协议开源。
