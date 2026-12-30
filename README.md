# CX Helper · 学习通网课助手（开源定制版）

> **开源增强定制版**（基于 [xeit 原作](https://github.com/hl243163-rgb/cx-helper) 二次开发）· 原生 Chrome / Edge MV3 浏览器扩展
> 零运行时依赖、无第三方 CDN、无远程脚本、无遥测，全部逻辑手写；AI 作答需自备 OpenAI 兼容接口的 API Key（如 DeepSeek）。

[![Release](https://img.shields.io/github/v/release/ZZ6666ZZ/chaoxing-ai-helper?color=46d17f)](https://github.com/ZZ6666ZZ/chaoxing-ai-helper/releases/latest)
[![Version](https://img.shields.io/badge/version-1.7.0-46d17f)](CHANGELOG.md)
[![Selftest](https://img.shields.io/badge/selftest-230%2F230-46d17f)](tools/selftest.mjs)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/manifest-v3-4f9dff)](https://developer.chrome.com/docs/extensions/mv3/)
[![Deps](https://img.shields.io/badge/runtime_dependencies-0-lightgrey)](package.json)
[![ci](https://github.com/ZZ6666ZZ/chaoxing-ai-helper/actions/workflows/ci.yml/badge.svg)](https://github.com/ZZ6666ZZ/chaoxing-ai-helper/actions/workflows/ci.yml)

**快速开始**：到 [Releases](https://github.com/ZZ6666ZZ/chaoxing-ai-helper/releases/latest) 下载扩展 zip，按「[安装](#安装)」解压加载到 Chrome / Edge；随后在设置页填入自己的 AI API Key 即可使用完整刷课与答题功能。

一个把「刷课、答题」做成闭环的学习通（超星 / 泛雅）网页助手：

- **刷课**：自动播放 / 静音 / 倍速 / 断点续播 / 播完自动下一节；同章多个视频按任务点顺序逐个播完；切到后台或最小化窗口也继续播放；
- **答题**：视频弹窗题 + 章节测验 + 作业，统一走 **AI 批量作答**（按批打包，省 token），答完可自动提交；
- **考试**：照样作答，但**绝不自动交卷**，面板弹出复核清单（依次跳转 / 全部标黄），由你手动交卷。

> 一句话：看得见的操作全部自动，需要负责的那一步（交卷）永远留给人。

## 目录

- [功能一览](#功能一览)
- [安装](#安装)
- [AI 答题通道](#ai-答题通道)
- [考试守卫](#考试守卫)
- [目录结构](#目录结构)
- [自检](#自检)
- [调参建议](#调参建议)
- [常见问题](#常见问题)
- [安装状态监控](#安装状态监控)
- [版本记录](#版本记录)
- [开发](#开发)
- [贡献与安全](#贡献与安全)
- [License 与免责声明](#license-与免责声明)

## 功能一览

| 模块 | 能力 |
| --- | --- |
| 视频 | 接管 `<video>`：自动播放、自动静音、1.0–3.0x 倍速（被播放器重置时自动拉回）、误暂停自动续播、跳过片头、播放完成判定；**同章多视频按任务点顺序单播**（按 `.ans-attach-ct` 块顺序只驱动第一个未完成视频，已完成 / 未轮到的视频暂停并让出租约，播完一个自动接下一个，本章全部完成才切章）；进度停滞看门狗自动唤醒 / 收尾；**后台保活**（标签页切后台 / 窗口最小化仍继续播放） |
| 视频弹窗题 | 识别 `.ans-videoquiz` / `#videoquiz`，读题干选项，AI 求解后自动勾选并点确定，答完恢复播放 |
| 章节测验 / 作业 | 整页题目按批打包问 AI（默认 6 题/次），再统一勾选、填空、提交；兼容学习通自定义 div 选项（`addChoice` 切换式选中、`aria-checked` / `aria-pressed` 判定），失败时输出选项结构诊断；已批阅结果页（`selectWorkQuestionYiPiYue`，只读）自动跳过，不重复作答 |
| **考试守卫** | 考试页照样作答，但**拦截自动交卷**；面板弹「考试复核」清单（已答 x/y · 未答 N），支持**逐条点击定位**、**依次跳下一个**、**全部标黄** |
| 章节导航 | 视频结束 / 任务点全部完成自动下一节：优先读目录 `.jobUnfinishCount` 与「已完成」标记（多页签 / 多视频章节不会被误判整章完成），四级选择器兜底 + 冷却 + 生效校验 + 失败重试；被平台「当前章节还有任务点未完成」弹窗拦下时识别并等待，不空转重试 |
| 阅读任务点 | PDF / PPT / 文档阅读器自动滚动与翻页（默认开启）；任务点标记完成后立即停止滚动 / 翻页（只记一次日志） |
| AI 作答 | DeepSeek / OpenAI / 智谱 / Kimi / 通义 / 自定义中转，JSON 模式 + 超时 + 429/5xx 重试；支持拉取模型列表 |
| 面板 | 浅色毛玻璃浮窗（Apple HIG）：磨砂头部（品牌图标 / Helper / 版本 / 页面类型 / AI 运行指示灯 / 折叠按钮）、状态行（AI 请求在途时显示「⚡ AI 答题中 x/y」）、深色控制台日志（过滤例行噪声，警告与错误始终保留）、底栏整行「自动化 · 开/关」总开关 +「排除故障」「设置」「清理日志」；关闭总开关后暂停正在播放的视频且不会再自动续播（手动播放仍可用）；折叠成胶囊；`Alt+X` 显隐；**Shadow DOM 隔离** |
| **页面快照** | 面板底栏「排除故障」/ 设置页日志看板「页面快照」：DOM 骨架摘要 + 关键选择器命中数 + 各 frame 概况 + 模块运行状态 + 脱敏配置与日志，导出 `cx-snapshot-*.json` 便于学习通改版后排障 |

跨 iframe：学习通把播放器、章节内容、测验分装在多层 iframe。扩展 `all_frames: true` 注入，子 frame 与顶层通过隔离世界 `chrome.runtime` / `chrome.tabs` 经由后台中继通信（带 `sender.id` 与 origin 白名单校验，阻断宿主页面伪造指令）。

---

## 安装

> 本项目仅提供 **Chrome / Edge MV3 扩展版**（AI 请求由扩展后台 service worker 代发，绕开页面 CSP，API Key 只存本机 `chrome.storage.local`），不提供油猴脚本版。

### 方式 A：下载 Release 扩展包加载（推荐，无需 Node 环境）

1. 打开 [Releases 最新页](https://github.com/ZZ6666ZZ/chaoxing-ai-helper/releases/latest)，下载 `cx-helper-v1.7.0-extension.zip`。
2. 把 zip **完整解压**到一个不会被移动或删除的位置，得到 `cx-helper-v1.7.0` 文件夹（里面直接包含 `manifest.json`、`src/`、`icons/`）。
3. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）→ 右上角开「开发者模式」。
4. 点「加载已解压的扩展程序」→ 选中 `cx-helper-v1.7.0` 文件夹。
5. 打开学习通课程页面，右下角出现 `Helper` 面板即成功；接着按「[AI 答题通道](#ai-答题通道)」配置你的 API Key 即可。

### 方式 B：克隆源码自行安装（适合开发者与跟进最新修复）

```bash
git clone https://github.com/ZZ6666ZZ/chaoxing-ai-helper.git
cd chaoxing-ai-helper
npm test        # 可选：跑一遍校验与自测（纯 Node 内置模块，无需 npm install）
```

在 `chrome://extensions`「加载已解压的扩展程序」选中 `chaoxing-ai-helper` 仓库根目录（含 `manifest.json`）。更新代码后记得在扩展页点 **↻ 重新加载** 并刷新课程页。

---

## AI 答题通道

所有题目统一走 AI 批量作答。

1. 到服务商控制台创建 API Key（DeepSeek / OpenAI / 智谱 / Kimi / 通义 / 任意 OpenAI 兼容中转）；
2. 设置页「AI 兜底答题」→ 选服务商（自动带出 `baseUrl` + `model`）→ 粘 Key → 打开「启用」；
3. 点「测试连通」看到 `成功 · deepseek-chat → A` 即配置完成；
4. 首次启用会弹一次域名授权（`optional_host_permissions`），允许后 service worker 才能直连；
5. 点「拉取模型」可从服务商 `/models` 接口拉可用模型下拉选择，翻译 / 向量 / 语音类会被标注（不能用来答题）。

要点：`每批合并题数` 默认 6，一页 20 题约 3–4 次请求；带 `response_format: json_object` + `temperature: 0`；同题在当前会话内会命中缓存，不重复请求。

## 考试守卫

### 考试页只作答不交卷

设置页「考试页」两个开关：

- **只作答、拦截自动交卷**（默认开）：识别考试页（URL 含 `/exam/test`、`/mooc2/exam`，或页面有交卷按钮 / 考试计时器）后，即使「答完自动提交」是开的也不提交。
- **考试页也自动作答**（默认开）：关掉则考试页完全不动手，只提示题量。

答完后顶层面板出现红框「考试复核 · 已答 5/8 · 未答 3」，右侧两个小按钮：

- **依次 1/3**：每点一次跳到下一个未答题目并高亮，循环轮转，适合从头扫一遍；
- **全部标黄**：把所有未答题一次性打成橙色虚线框，整页扫一眼就知道哪还空着，再点一次取消。

清单里每条也能单独点，`scrollIntoView` + 红框高亮 2 秒；定位靠 `CXP.broadcast` 递归 postMessage 广播到所有 iframe，题目在子 frame 也能命中。

判定逻辑在 `quiz.isExamPage()`，拦截在 `Q.tick` 收尾：`exam && cfg.exam.guard` 时只写状态、不调 `Q.submit()`。

---

## 目录结构

```
chaoxing-ai-helper/
├── LICENSE / CONTRIBUTING.md / SECURITY.md   开源许可、贡献指南与安全政策
├── manifest.json                  MV3 清单（v1.7.0）
├── icons/
├── src/
│   ├── background.js              AI 批量代答、隔离世界跨帧中继、日志中枢
│   ├── shared/defaults.js         默认配置 + 六家服务商预设
│   ├── content/
│   │   ├── boot.js                入口、指令总线、生命周期
│   │   ├── core/util.js           DOM / 归一化 / 相似度 / 存储 / URL 校验 / 跨 frame 通信
│   │   ├── core/config.js         深度合并 + 热同步（内容脚本剥离明文密钥）
│   │   ├── core/solver.js         AI 单通道调度（批量打包 + 会话内缓存）
│   │   ├── core/keepalive.js      后台保活（world:MAIN：伪装 Page Visibility + 低音量保活音频）
│   │   ├── core/net-hook.js       主世界网络观察器（world:MAIN，抓提交接口真实响应）
│   │   ├── core/snapshot.js       页面结构快照（DOM 摘要 + 选择器 + 脱敏日志）
│   │   ├── core/font-decode.js    动态字体反爬还原（TTF 字形反查）
│   │   ├── modules/video.js       视频与弹窗题
│   │   ├── modules/quiz.js        测验 / 作业 / 考试（AI 求解 + 考试守卫 + 复核定位）
│   │   ├── modules/nav.js         自动下一节
│   │   ├── modules/reader.js      阅读任务点
│   │   └── ui/panel.js|css        悬浮面板（Shadow DOM，含复核清单、八向缩放、AI 运行指示灯、自动化开关、排除故障、设置、清理日志）
│   └── popup/                     设置页（popup + options 同页；含切换间隔 / 每小时切章上限等全部配置）
└── tools/
    ├── make_icons.mjs
    ├── build-panel-css.mjs        由 panel.css 生成 panel-css.js（Shadow DOM 样式字符串）
    ├── selftest.mjs               DOM 垫片自检 + 230 条断言
    ├── validate.mjs               manifest、面板样式同步与引用文件安全校验
    ├── browser-status.mjs         浏览器扩展安装状态监控（只读）
    ├── push-api.mjs               GitHub API 推送兜底工具
    ├── release.mjs / publish.sh   Release 打包（git archive 扩展 zip）与发布脚本
    ├── preview-popup.html         设置页 400px 预览
    └── preview-panel.html         面板预览（含考试复核）
```

---

## 自检

```bash
node tools/validate.mjs && node tools/selftest.mjs
```

```
manifest 校验通过：0 error / 0 warn
模块加载：14/14    断言通过：230/230
```

`selftest.mjs` 先把 `boot.js` 的异步初始化 flush 掉再跑断言（否则 `loadCfg()` 会覆盖测试数据），选项映射、考试判定、AI 求解链路都是真跑逻辑，不是 mock。

---

## 调参建议

- **倍速** `1.25–1.5` 最稳，`2.5x` 以上部分课程判异常。
- **切章节奏**：设置页「章节与测验」可调「切换最小间隔（秒）」「每小时最多切换（次）」（默认 60）「切换失败重试次数」「重试间隔（秒）」；想稳一点就把最小间隔调到 10–15 秒、每小时 10–20 次。
- **未答题目**：默认「有未答题目时不提交」；确认 AI 命中率后再考虑「即使有未答题目也提交」。
- **首次用新课程**先关「答完自动提交」，跑一遍看命中率，再打开。
- **考试页**：守卫保持开启；`exam.autoAnswer` 关掉可退化成「只看不答」。
- **批量题数**：DeepSeek 6–8 题/次最优；4k 上下文模型降到 3–4。
- **超时**：校园网慢就把 `ai.timeoutMs` 从 30000 提到 45000。

---

## 常见问题

**Q：考试页会不会自己交卷？** 守卫开启时不会：`Q.tick` 在 `exam && guard` 分支只写复核状态、不触发 `submit`。

**Q：面板点「设置」没反应？** 1.5.4 起设置页经后台 `cx_open_options`（`chrome.runtime.openOptionsPage` → `chrome.tabs.create` 兜底）打开，不再暴露到页面。如果**同时**出现：设置点了没反应、AI 不工作、抓到的题重启后丢失——说明**扩展上下文已失效**（reload 了扩展但课程页没刷新）。面板顶部会出现红条提示，点「刷新页面」即可恢复（`F5` 同理）。

**Q：改了代码 / 装了新版本，但行为没变、日志文案还是旧的？** `F5` 只刷新网页，**不会**让浏览器重新读取扩展目录。必须在 `chrome://extensions`（Edge 为 `edge://extensions`）对 CX Helper 点 **↻ 重新加载**，再回课程页按 F5。面板标题会显示当前运行版本；页面代码与扩展清单不一致时日志会打红字提醒。

**Q：标签页切到后台 / 窗口最小化，视频会继续播吗？** 会。1.7.0 起 `keepalive.js` 伪装 Page Visibility（`hidden=false`、`visibilityState='visible'`，拦截 `visibilitychange`），并在顶层 frame 输出一路极低音量保活音频（≈ -54 dBFS，听不见），避免隐藏标签页被 Chrome 节流 / 冻结，状态可在 `<html data-cxp-keepalive>` 查看（`armed` 待手势 / `audio` 保活中 / `child` 子帧）。保活音频受浏览器自动播放策略约束，**页面加载后第一次点击 / 按键 / 滚动**才会启动。

**Q：多个视频之间来回跳 / 一直抢播放？** 同章多个视频任务点（并列的 `.ans-attach-ct` 块）按页面顺序**只驱动第一个未完成视频**：已完成（只认 `.ans-job-finished` 类名）或排在后面的视频不自动播放、直接暂停并交出顶层租约；播完一个自动接下一个，本章全部完成后才切章。顶层 `CXP.videoLease` 单一租约每 1.2 秒心跳广播（刷新各帧租约时间，15 秒未续才允许重新竞争），刚恢复播放 4 秒内又被外部暂停则主动让出 30 秒。实测同章 8 个视频时，任一时刻只有 1 个在播，播完一个自动切下一个。

**Q：关掉「自动化」后视频还会自动播放 / 续播吗？** 不会。总开关会保存 `paused=true` 并广播 `pause` 到所有 frame，暂停正在播放的视频；`canDrive()` 带 `cfg.paused` 门禁——误暂停后的 900ms 续播、倍速强制、看门狗续播全部失效，状态栏显示 `⏸ 已暂停`。手动点击播放不受影响。

**Q：视频停在结尾前几秒不动，也不切章？** 1.7.0 起 `video.js` 有「尾声卡播看门狗」：进度停滞 ≥8 秒判定卡播，先轻推恢复播放；距结尾 ≤20 秒时直接推进到结尾并请求切章。日志会写 `视频进度停滞…尝试恢复播放` → `尾声卡播…推进到结尾并请求切章`。

**Q：章节做完了不自动下一节？** `nav.watchDone()` 每 3 秒检查：优先读目录的 `.jobUnfinishCount`（本章未完成任务点数）与 `.icon_Completed` / 「已完成」标记；没有目录信息时再看本页 `.ans-attach-ct/.ans-job` 是否都已标 `.ans-job-finished` 或「任务点已完成」。进页面先等 4 秒，避免瞬间连跳。视频播完时也会先判整章是否全部完成——还有任务点就交给下一个视频，不提前点「下一节」。若触发失败会按「重试次数 / 重试间隔」重试，面板状态栏显示 `下一节重试 2/4`。设置页「章节与测验」可调「切换最小间隔（秒）」「每小时最多切换（次）」「切换失败重试次数」「重试间隔（秒）」：

| 日志 | 原因 | 处理 |
| --- | --- | --- |
| `没找到「下一节」入口` | 不在章节列表页，或改版换了位置 | 改 `nav.js` 的 `NEXT_SELECTORS` |
| `点击后页面没有变化` | 有遮罩拦着 / 章节被锁定（前置任务点没完成平台不让跳） | 手动完成前置任务点 |
| `平台提示「当前章节还有任务点未完成」，暂不切章` | 本章还有未完成任务点（如多视频只播完一个 / 同章测验未做） | 不是故障；剩余任务点完成后会自动再切 |
| `连续失败 N 次，暂时放弃` | 已放弃，5 分钟内不再自动尝试 | 手动切一节即恢复 |

**Q：提交作业后日志还刷「选项点击没生效 / 答案写入失败」？** 1.7.0 起 `quiz.js` 识别 `selectWorkQuestionYiPiYue`（标题「查看已批阅作业」的只读结果页）后直接跳过，只记一行 `已批阅的结果页（只读），跳过自动作答`，不会再把已批阅结果页当成新的待答页重答一遍。

**Q：PPT / 文档类任务点不会自己往下走？** `reader.js` 按页面内容识别（`iframe[src*="pan-yz|m-screen|office|pdf|viewer"]` 或可滚容器），每次滚动 240px，到底后点击「下一页 / 下一张」（间隔 ≥2.5 秒）。任务点块带上 `.ans-job-finished` 后立即停止滚动 / 翻页并只记一次日志（跨域 `pan-yz` 子帧由外层 `postMessage` 告知），不再周期性刷「文档任务点：发送 → 翻页」。设置页可调 `reader.autoScroll`、`reader.scrollStep`。

**Q：答完不自动提交？** 提交判定看**页面真实状态**（每题是否真的选了 / 填了）。按日志分流：

- `仍有 N 题未作答（第 x、y 题）` → 这几题 AI 没答出来。开 AI，或勾上「即使有未答题目也提交」
- `未找到提交按钮` → 该页是练习页没有提交入口，或按钮改版（看 `quiz.js` 的 `SUBMIT_SELECTORS`）
- `点击提交后没检测到成功标记` → 还有必填项没填，或确认弹窗没点到；之后每轮自动重试，最多 3 次

每轮只补「当前仍未作答」的题，晚渲染出来的题、手动补了一半的题，下一轮都会接上，不需要刷新页面。

**Q：AI 答得不准 / 答非所问怎么办？** 先确认模型选对了（点「拉取模型」，翻译 / 向量 / 语音类模型会被标注），再调「每批合并题数」：题少而慢调到 3–4，题多而漏答调到 8–10。DeepSeek 配置参考：

| 字段 | DeepSeek 填法 |
|---|---|
| 启用 | ✅ 勾上 |
| 服务商 | `DeepSeek`（选中后会自动填好下面两项） |
| Base URL | `https://api.deepseek.com/v1` |
| API Key | `sk-...`（在 platform.deepseek.com 创建） |
| 模型 | `deepseek-chat` |
| 每批合并题数 | `6`（越小越准、越费请求；越大越省 token） |

填完点 **「测试连通」**。DeepSeek 报 401/402 是 Key 错或余额不足；报超时先确认 baseUrl 带 `/v1`，并给过域名授权。

**Q：选项 / 填空还是写不进去？** 1.7.0 兼容学习通自定义 div 选项（`addChoice(this)` 切换式选中 → 只点一次；`aria-checked` / `aria-pressed` 判定），失败时会输出 `[诊断] 选项结构：…`（选项 `tag.class` + 文本 + 首个选项 `outerHTML`）。填写失败时日志会打出 `[填空] …` 诊断（容器输入框数量 / 结构）——把诊断行发出来即可对症加策略。

**Q：怎么知道插件在本页到底看到了什么？** 面板底栏点 **「排除故障」** 按钮（设置页日志看板「页面快照」同效），下载的 `cx-snapshot-*.json` 里包含 iframe / 可滚容器 / 任务点块 / 翻页按钮等诊断信息：

```
页面：study · mooc1.chaoxing.com/mycourse/studentstudy?chapterId=...
iframe：pan-yz.chaoxing.com/m-screen/v2/file_9543e1...（跨域，只能外层驱动）
可滚容器：div.docArea 320/1860 | div.content 0/640
任务点块：3 个，其中已完成 1 个
翻页按钮：「下一页」a.nextPage
```

把这份 JSON 发我，就能精确知道该改哪里。

---

## 安装状态监控

装好之后想确认"扩展到底有没有真正跑起来、Key 填没填"，不用开 DevTools：

```bash
node tools/browser-status.mjs          # 单次报告
node tools/browser-status.mjs --watch  # 每 5 秒轮询，只打印变化
node tools/browser-status.mjs --json   # 机器可读
```

它只读，不动任何文件。输出示例：

```
浏览器 : Microsoft Edge / Default
名称   : CX Helper · 学习通网课助手  v1.7.0
状态   : ✓ 已启用
ID     : clmnmdkhjdacieefnmcfdjhbgpaneaeo  （与本仓库路径一致）
后台   : service worker 已启动过
站点权限: *://*.chaoxing.com/*  *://*.fanya.chaoxing.com/*  https://api.deepseek.com/*

配置存储: …\Local Extension Settings\clmnmd…\
  已写入 : cx_cfg
  关键项 : AI 已启用 · deepseek/deepseek-chat · Key 未填
           倍速 2x · 考试守卫 开

待完善 : AI 的 API Key 未填
```

原理（不装任何依赖）：

1. 未打包扩展的 ID = `SHA256(UTF-16LE 绝对路径)` 前 16 字节映射到 `a–p`，脚本据此算出"本仓库应该对应哪个 ID"；
2. 到 `Secure Preferences.extensions.settings` 里按**路径**认领条目，读启用状态、安装时间、已授予的 host 权限、service worker 是否启动过；
3. 再读 `Local Extension Settings/<id>` 的 LevelDB 日志，统计已写入哪些 key，并用括号配对把 `ai / video / exam` 配置片段还原出来（API Key 只报"已填/未填"，不打印值）。

## 版本记录

完整变更记录见 [CHANGELOG.md](CHANGELOG.md)。

- `1.7.0` **开源定制版发布**（仓库 `ZZ6666ZZ/chaoxing-ai-helper`，MIT，Releases 提供扩展 zip 安装包；**移除油猴脚本版，专注 MV3 扩展**）、悬浮窗交互重构（底栏「自动化」总开关接管暂停键，排除故障 / 设置移入底栏，新增清理运行日志，右上角仅留折叠键）、AI 运行指示灯、**同章多视频按任务点顺序单播**（只驱动第一个未完成视频 + 租约 1.2 秒心跳 + 播完自动接下一个）、自定义 div 选项写入修复、尾声卡播看门狗、**视频后台保活**（切后台 / 最小化继续播放）、已批阅结果页跳过自动作答、切章改读目录未完成任务点计数（被平台弹窗拦下时等待不重试）、文档 / PPT 任务点完成后停止翻页、设置页新增「每小时最多切换（次）」且间隔项改按秒填写、关闭自动化后不再自动续播；自检 **230 条断言**。
- `1.6.0` **移除本地题库与外部题库**，答题链路简化为 AI 单通道：删除 `core/bank.js` 与 `modules/collector.js`，删除后台 `queryTiku` 与设置页题库相关区块；新增主世界提交响应观察器（net-hook.js，world:MAIN）、面板 Shadow DOM 隔离（panel-css.js 由 panel.css 生成）、浮窗按 Unipus 工作台风格改版（Apple HIG 毛玻璃）、页面结构快照导出（snapshot.js）；自检 194 条断言。
- `1.5.5` 提交确认链路修复、学习通内联字体反爬明文还原、设置页运行日志看板、AI 兜底「拉取模型」下拉、悬浮窗八向缩放与拖拽性能优化、悬浮窗一键暂停键；修复 TDZ 崩溃与服务商 400 自动降级重试。
- `1.5.4` 防御性安全加固、权限收窄、稳定性与构建工具链修复（密钥独立存储 `cx_secrets`、油猴 `GM_getValue/GM_setValue` 沙箱、隔离世界跨帧通信与白名单、发布脚本与 CI 同步校验）。
- `1.5.3` 深度排障修复：mooc2 选中态、顶层面板状态同步、防误提交、AI 健壮性与跨 iframe 采集。
- `1.5.1` 修正文档 / PPT 帧被错误跳过的缺陷；`1.5.0` 文档 / PPT 自动刷 + 任务点完成即切下一节。
- `1.4.0` 公开发行版：全线 xeit 品牌化、安装状态监控（browser-status）、MIT License、GitHub Actions CI、CHANGELOG。
- `1.3.0` 采集待办、题库冲突检测、复核清单「依次跳转 + 全部标黄」；`1.2.0` 考试守卫 + 复核清单 + 整门课批量采集；`1.1.0` 三通道答题 + 六家服务商预设；`1.0.0` 自研首版。

## 开发

```bash
npm test                          # validate + selftest（CI 同款全量校验）
node tools/selftest.mjs            # 逻辑自检（DOM 垫片 + 230 条断言）
node tools/validate.mjs            # manifest、panel-css 同步与安全/引用文件校验
node tools/build-panel-css.mjs     # 改了 panel.css 后重新生成 panel-css.js（或 npm run css）
node tools/make_icons.mjs          # 生成 icons/*.png（纯标准库）
node tools/browser-status.mjs      # 浏览器安装状态监控（绝不输出密钥原文）
node tools/push-api.mjs            # git 传输不通时用 API 推送（GITHUB_TOKEN=xxx）
```

`git push` 报 `RPC failed` / `Connection was reset` / 连不上 443、但 `api.github.com` 能通时（校园网、代理、运营商常见），改用：

```bash
GITHUB_TOKEN=xxx node tools/push-api.mjs --dry-run   # 先看会推哪些文件
GITHUB_TOKEN=xxx node tools/push-api.mjs             # 实际推送
```

它按 `git ls-tree -r -z HEAD` 与远端 tree 比对，保留真实文件模式，只上传内容有变化的 blob，删除也同步，不会覆盖远端其它文件。

改选择器只动四处：`video.js` 的 `STRONG_VIDEO_SELECTORS / PLAY_SELECTORS / QUIZ_SELECTORS`、`quiz.js` 的 `Q_SELECTORS / SUBMIT_SELECTORS`、`nav.js` 的 `NEXT_SELECTORS`、`reader.js` 的翻页 / 滚动识别规则。

CI（`.github/workflows/ci.yml`）在每次 push / PR 跑 `npm test`（含 `validate` + `selftest` + 面板样式同步校验），断言不全绿不会过。

## 贡献与安全

- 提 Bug / 改版适配 / 功能建议：请先读 [CONTRIBUTING.md](CONTRIBUTING.md)，在 [Issues](https://github.com/ZZ6666ZZ/chaoxing-ai-helper/issues) 提交，并尽量附上「排除故障」导出的 `cx-snapshot-*.json`（注意先把 `cx_cfg` 里自己的 API Key 等敏感值删掉再公开，快照本身已做脱敏）。
- 安全问题 / 隐私泄露风险：请勿直接发公开 Issue，按 [SECURITY.md](SECURITY.md) 说明私下报告。
- API Key 安全：你的 Key 只保存在本机浏览器 `chrome.storage.local`（独立键 `cx_secrets`），项目无任何遥测或第三方中转服务器；请勿在 Issue / PR / 截图中泄露真实 Key。

## License 与免责声明

MIT © 2026 [xeit](https://github.com/hl243163-rgb)（原作）、[ZZ6666ZZ](https://github.com/ZZ6666ZZ)（二次开发与维护）。原作与修改部分均按 MIT 许可证开源，分发时请保留 `LICENSE` 中的版权与许可声明。

1. 本项目为独立的浏览器端自动化工具，**与超星、学习通及其关联公司无任何官方关系**（未获其授权、背书或赞助）。
2. 本项目仅供**个人学习、网页自动化与前端技术研究**交流使用。自动刷课、AI 答题等功能可能违反所在学校或平台的教学管理与用户协议，**使用前请自行评估并遵守相关规定，因使用本项目产生的学习进度异常、成绩处理或账号限制等后果由使用者自行承担**。
3. AI 答题调用第三方大模型服务（DeepSeek / OpenAI 等），需使用者自行注册并承担相应的 Token 费用，答题正确率不作保证。
4. 请尊重任课教师的教学成果与考试纪律，**严禁将本项目用于商业代刷、代考、售卖账号或任何营利性违规用途**。
