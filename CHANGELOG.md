# Changelog

本项目遵循语义化版本（`主.次.修订`）。所有时间均为本地发布日。

## 1.7.0 · 悬浮窗重构、AI 运行指示灯、多视频仲裁与答题/切章稳定性修复

**悬浮窗交互重构**

- **底栏主开关接管暂停**：移除「立即答题」蓝色主按钮，底栏改为整行「自动化 · 开/关」总开关（`#cxp-auto`，关闭态转红警示并持久化 `paused`，广播 `pause`/`resume` 到所有 frame）；右上角仅保留折叠键。
- **动作区重排**：「排除故障」（页面快照导出）与「设置」从头部图标按钮迁入底栏动作区；新增「清理日志」按钮（`#cxp-clear`），一次清空浮窗日志区、拖动期暂存缓冲、`CXP.logs` 与待上报队列，设置页日志看板历史不受影响。

**AI 运行指示灯**

- **三处同步点亮**：头栏脉冲小圆点（`.cxp-ai-lamp`，折叠成胶囊时仍可见）、状态行前缀「⚡ AI 答题中 x/y」（本轮已处理题数）、底栏主开关白色扫光；`solver.askAi()` 每批请求发出时置 `running=true`，`finally` 结束即复位，不虚报。

**多视频页面：同章多个视频按任务点顺序单播**

- **任务点排序单播**：`video.js` 新增 `videoRole / isDesignatedVideo`，通过 `window.frameElement.closest('.ans-attach-ct')` 找到本帧所属任务点块，并按页面顺序只把「第一个未完成（无 `.ans-job-finished`）」的视频判为活跃；已完成或排在后面的视频一律暂停并交出租约，播完一个自动接下一个，本章任务点全部完成后才切章。
- **顶层单一租约 + 心跳**：各帧上报 `video_claim`，顶层 `CXP.videoLease` 裁定唯一活跃帧并广播 `video_lease`；`setLease` 对同一 owner 的心跳广播也刷新 `leaseAt`，不再 15 秒后误判过期一起抢播；释放租约（owner 置空）也立即广播，下一个视频马上接棒。
- **防乒乓退让**：恢复播放 4 秒内又被外部暂停即判定为抢焦点，主动让出 30 秒。
- **播完先判整章**：视频结束先看 `nav.allTasksDone()`，本章还有任务点就不请求切章（避免被平台「当前章节还有任务点未完成」弹窗拦下）；全部完成（或 3 秒后状态刷新完成）再请求下一节。
- **关闭自动化真停住**：`canDrive()` 增加 `cfg.paused` 门禁，关闭总开关后误暂停的 900ms 续播、倍速强制与看门狗全部失效。

**切章、文档与答题链路补丁**

- **目录口径判定**：`nav.allTasksDone()` 优先读顶层目录 `.jobUnfinishCount`（本章未完成任务点数）与 `.icon_Completed` / 「已完成」；无任务点容器的页签（如「随堂思考题」）也能正确判定整章完成。
- **任务点弹窗识别**：点击「下一节」被 `#jobFinishTip`「当前章节还有任务点未完成」拦下时只提示一次并取消本轮，不记失败、不触发 5 分钟冷却。
- **已批阅结果页跳过**：`quiz.js` 识别 `selectWorkQuestionYiPiYue`（标题「查看已批阅作业」，只读）直接跳过，不再把已批阅结果页当待答页重答并刷「选项点击没生效 / 答案写入失败」。
- **文档任务点完成后停手**：`reader.js` 检测到自身 / 外层任务点块为 `.ans-job-finished`（跨域 `pan-yz` 子帧由外层 `postMessage({__cxpDocDone:1})` 告知）即停止滚动 / 翻页并只记一次日志。
- **设置页**：「章节与测验」新增「每小时最多切换（次）」（`nav.maxPerHour`，5–200，改动即时保存）；「切换最小间隔」「重试间隔」由毫秒改为按秒显示与填写（存储仍为毫秒，下限 3 秒 / 2 秒）。

**自定义 div 选项兼容（学习通新皮肤）**

- **选项发现**：`readOptions` 追加 `[role=radio/checkbox]` / class 含 option/choice 的最内层节点识别与判断题成对文本兜底。
- **点击生效**：`firePointer` 严格单次 `el.click()`（`addChoice(this)` 为切换式选中，双发会选中又取消）；`isChosen` 补充 `aria-pressed` 等属性/类名判定。
- **诊断日志**：写入失败时输出 `[诊断] 选项结构：`（选项 `tag.class` + 文本 + 首个选项 `outerHTML`），8 秒节流便于排障。

**尾声卡播看门狗**

- **进度停滞检测**：`video.js` 新增 `checkStall(v, now)`（`tick` 内调用），进度 8 秒不动且满足切章/驱动资格、无弹窗题时分级唤醒：先轻推 `currentTime+0.4` 并 `play()`，距结尾 ≤20 秒再推进到 `duration-0.3` 触发 `onEnd` 走切章；换片源/换视频元素自动重置状态。

**后台保活（标签页后台继续播放）**

- **新增 `src/content/core/keepalive.js`**（world:MAIN，document_start，与 net-hook 并列加载）：伪装 `document.hidden` / `visibilityState` / `webkitHidden` / `webkitVisibilityState` 为可见、`hasFocus()` 恒真，并在 window 捕获阶段拦截 `visibilitychange` / `webkitvisibilitychange`，页面自己的「切后台就暂停」逻辑收不到事件。
- **极低音量保活音频（仅顶层 frame）**：WebAudio 输出 ≈ -54 dBFS 的 880Hz 微正弦，让 Chrome 认为标签页在发声，避免隐藏标签页被节流 / 冻结；受自动播放策略约束，首次用户手势（pointer / key / click / scroll）后启动，之后每 5 秒自愈一次。状态写入 `<html data-cxp-keepalive="armed|audio|child|none">` 便于排障。

**开源分发与署名调整（开源定制版）**

- **移除油猴脚本版**：删除 `dist/cx-helper.user.js` 与 `tools/build-userscript.mjs`，移除 `util.js` 的 `GM_getValue / GM_setValue` 沙箱存储分支与对应单测；CI 与 `tools/release.mjs` 不再构建 / 上传油猴脚本，专注 Chrome / Edge MV3 浏览器扩展（Release 附件改为 `git archive` 打包的扩展 zip）。
- **仓库与署名**：仓库迁至 `ZZ6666ZZ/chaoxing-ai-helper`（MIT），`manifest.json` / `package.json` / 设置页署名更新为 `ZZ6666ZZ`，`homepage` / 仓库链接指向新仓库；`LICENSE` 保留原作 `xeit` 版权并新增 `ZZ6666ZZ` 版权行，README 明确基于原作二次开发并补充完整免责声明。
- **开源门面**：新增 `CONTRIBUTING.md`、`SECURITY.md`、GitHub Issue 模板（bug 反馈 + 私密安全报告引导）；`README.md` 安装说明改为 Releases 扩展 zip 下载优先。

**测试**

- 自检断言为 **230 条**（覆盖 AI 指示灯、清理日志、多视频任务点排序 / 租约心跳 / 选项写入、卡播看门狗、后台保活、设置页每小时上限与秒单位换算等静态与运行时用例；移除 1 条油猴 GM 沙箱用例）；`tools/validate.mjs` 0 error / 0 warn（含 panel-css 同步与版本一致性校验），CI 统一执行 `npm test`。

## 1.6.0 · 移除本地题库与外部题库，答题链路简化为 AI 单通道

**移除本地题库**

- **删除 `src/content/core/bank.js`**（484 行）：课程分库、精确 + Dice 二元组模糊匹配、JSON / 文本导入导出、答案冲突裁决、待补清单等能力整体移除。
- **删除 `src/content/modules/collector.js`**（416 行）：该模块的唯一产出目标就是往题库写答案，题库移除后失去存在意义，一并删除（单页采集、整门课批量遍历、采集待办）。
- **删除 `data/bank.seed.json` / `bank.sample.json`**：种子题库与格式示例随题库一起移除。
- **移除 `cx_bank` / `cx_bank_off` / `cx_conflicts` / `cx_pending` / `cx_todo` / `cx_batch` 存储键**及相关读写逻辑。

**移除外部题库**

- **删除后台 `queryTiku`（`background.js`，80 行）**：TikuAdapter / 8060 适配器代理、`{{q}}` 占位模板、请求体拼装与 JSON 转义、GET 转 query string、URL 校验与域名授权检查一并移除。
- **删除 `cx_tiku_query` 消息通道**：`ALLOWED_CMDS` 在内容脚本与后台双侧同步去掉 `collect` 与 `collect` 相关命令。
- **删除设置页「外部题库接口」区块**（地址 / 方法 / 请求体模板 / 测试接口）及配套的密钥字段 `tikuHeaders`。
- **删除设置页「课程题库」「题库冲突」「采集待办」「批量采集」区块**与 `bindBank` / `bindTiku` / `bindBatch` / `bindTodo` / `bindConflicts` / `renderCourses` / `renderConflicts` 等约 300 行逻辑。

**答题链路重构**

- **AI 成为唯一通道（`solver.js` 重写）**：三通道级联调度简化为 AI 单通道。整页题目直接按 `batchSize`（默认 6 题/次）打包送 AI，省掉「先查题库再问 AI」的两轮遍历。
- **保留会话内缓存（`aiCache`）**：同一题在本次会话内不重复请求 AI；AI 配置（服务商 / baseUrl / 模型）变更时缓存自动失效重算。
- **答案不再回写题库**：AI 返回结果直接用于作答，不再持久化到 storage。
- **统计结构调整**：`solver.stats` 由 `{bank, tiku, ai, miss}` 简化为 `{ai, miss}`，面板状态栏与 `S.summary()` 同步。

**文案与配置同步**

- **启动体检（`boot.js`）**：AI 未开或 Key 为空时，提示改为「所有题目都不会作答」，不再提「本地题库 / 外部题库」。
- **设置页文案**：「题库未命中时盲猜」改为「AI 未答出时盲猜」；删除已无意义的「模糊匹配阈值」。
- **默认配置（`defaults.js`）**：移除 `bank` / `tiku` / `fuzzyThreshold` / `collector` 四组配置项。
- **配置清洗（`config.js` / `background.js`）**：加载旧配置时主动 `delete c.bank` / `delete c.tiku`，并清理历史遗留的 `tikuHeaders` 密钥，避免旧配置复活已移除的功能。
- **安装状态监控（`browser-status.mjs`）**：待完善项由「题库未导入」改为「AI 的 API Key 未填」。

**作业提交响应观察（新增）**

- **主世界网络观察器（`src/content/core/net-hook.js`）**：以 `world: "MAIN"`、`document_start` 注入所有 frame，包住页面自身的 `XMLHttpRequest`（jQuery.ajax 走这里）与 `fetch`，识别 `/work/addStudentWork` / `/work/submitWork` / `/exam/*submit` 提交接口。实测学习通响应：成功 `{"status":true,"msg":"success!","stuStatus":4,"url":"..."}`，被拒 `{"status":false,"msg":"原因"}`，`stuStatus=5` 表示页面还要点一次确认弹窗。观察器解析后通过 `window.postMessage({__cxpNet:1,kind:'work-submit',...})` 回传给隔离世界，并识别 HTTP 429 / 「频繁 / 稍后」类文案标注疑似限流。
- **提交判定升级（`quiz.js` / `boot.js`）**：`boot.js` 监听 `__cxpNet` 消息写入 `CXP.netResult` 并打日志；`Q.submit()` 点击前清空旧结果、以点击时刻为界只认本次响应，成功即直接判定提交成功（不再依赖 DOM「提交成功」文案），`status:false` 时直接带出服务端 `msg`；`stuStatus=5` 时继续轮询点确认弹窗等待第二条响应。`planSubmit` 失败日志附带服务端原因，疑似限流时停止本轮自动重试。
- **兼容面**：`manifest.json` 的 `minimum_chrome_version` 提到 111（`world:MAIN` 的最低要求）；userscript 构建纳入 `net-hook.js` 并新增 `@grant unsafeWindow`，在 Tampermonkey 里同样能挂到页面真实 XHR/fetch。

**面板 Shadow DOM 隔离**

- **面板迁入 Shadow DOM（`panel.js` / `panel.css` / `panel-css.js`）**：宿主仍为页面里的 `#cxp-panel`（布局关键属性内联钉死，避免被页面样式表命中），内部结构全部放进 `attachShadow({mode:'open'})`；样式改由 Shadow 内 `<style>` 注入，`panel.css` 选择器全部改写为 `:host` / 面板内作用域，并加 `:host { all: initial }` 与盒模型重置，页面样式进不来、面板样式也不泄出。
- **样式源文件与产物同步**：新增 `tools/build-panel-css.mjs`（`npm run css`）把 `panel.css` 生成 `panel-css.js`（`CXP.PANEL_CSS`）；`manifest.json` 不再做 document 级 css 注入；`validate.mjs` / `selftest.mjs` 校验二者一致。
- **`inPanel` 穿透影子边界（`util.js`）**：元素在影子树内时沿 `getRootNode().host` 上溯识别面板元素，保持页面扫描过滤逻辑不变；`panel.js` 内部查询统一走 `P.shadow`。

**页面结构快照导出**

- **快照模块（`src/content/core/snapshot.js`）**：`CXP.snapshot.collect()` 汇总页面信息、env、各 frame 概况（同源逐层）、关键选择器命中数、DOM 骨架摘要（限深限量、跳过脚本与面板自身）、各模块运行状态（quiz/video/solver/最近一次提交响应）、配置（`ai.apiKey` 置空、保留 `hasKey`）与最近 100 条日志；`download()` 导出 `cx-snapshot-<时间>.json`。脱敏覆盖 `Bearer` / `sk-` / `apiKey` / `token` 等。
- **两个入口**：面板底栏「导出快照」按钮（`#cxp-snap`）；设置页日志看板新增「页面快照」按钮，经 `cx_snapshot` 消息向当前标签页顶层 frame 拉取后下载；`boot.js` 新增 `cx_snapshot` 消息处理。

**浮窗视觉改版（参考 Unipus 工作台的 Apple HIG 毛玻璃语言）**

- **重做浮窗外观（`panel.css` / `panel.js`）**：浅色毛玻璃面板（`rgba(246,246,248,.90)` + `blur(28px) saturate(1.85)`、18px 圆角、层叠投影）；头部为浅色磨砂工具条：黑曜石圆角品牌图标 + 标题「Helper」+ 版本胶囊 + 页面类型胶囊 + 圆形暂停 / 折叠按钮；标题栏移除原作者署名 `xeit` 与 `CX Helper` 字样，改用中性代号 `Helper`。
- **重排结构与控件**：状态行（带光环的状态点 + 状态文本）独立成行；考试复核为淡红警示卡；日志改为 macOS 控制台深色面（等宽字体，警告黄 / 错误红）；底栏只保留整行蓝色主按钮「立即答题」；折叠态收成胶囊（隐藏状态行与主体，仅留图标 + 标题 + 头部图标按钮 + 展开）。
- **头部图标按钮**：设置（齿轮）与导出快照（下载）从底栏移到头部工具条，做成与暂停 / 折叠一致的 26px 圆形图标按钮，排在暂停键左侧；版本 / 页面类型胶囊允许收缩省略，窄面板下头部不溢出。
- **移除手动「立即提交 / 扫描本页」按钮**：底栏不再提供这两个手动入口，对应点击处理与图标一并删除；自动答题链路中的自动提交、顶层确认框代理等能力不受影响，`cmd: submit / scan` 的底层消息仍保留。面板状态白名单里的 `batch` 采集键同步清理。
- **移除快捷控制卡片**：按个性化需求删除浮窗内的快捷开关（自动播放 / 静音 / 弹窗题 / 下一节 / 自动答题）与倍速滑杆；这些选项仍在设置页可调，浮窗主体只保留考试复核卡、日志区与底部动作按钮。
- **浮窗日志精简**：过滤启动文案（每个 frame 一条）、配置热重载、面板挂载、接管 video、字体还原就绪、关弹窗/切章跳过提示等例行 `info` 噪声；`warn` / `error` 始终保留；过滤只在面板侧生效，设置页日志看板仍收全量日志。
- **宿主布局修正**：`#cxp-panel` 的内联样式由 `display:block` 改为 `display:flex; flex-direction:column`，修复手动定高时底部按钮区被挤出可视区的问题（此前 `:host` 的 flex 列布局被内联样式覆盖）；`showStale` 改为把上下文失效横幅插到 `.cxp-body` 首位以适配新状态行结构。

**测试**

- 自检断言由 231 条重整为 **195 条**（移除题库 / 采集相关用例，新增 8 条反向断言锁死移除结果，8 条 net-hook 静态与行为用例：成功 / 被拒 / stuStatus=5 / 非提交接口不拦截，10 条 Shadow DOM 面板隔离与页面快照用例，3 条浮窗日志与头部按钮用例：日志精简 ×2、头部图标按钮、移除手动提交 / 扫描按钮）。
- `tools/validate.mjs` 增加全量扫描，源码中若重新出现 `CXP.bank` / `CXP.collector` / `cx_tiku_query` / `cx_bank` / `cx_conflicts` 即报错拦截；并校验 `world:MAIN` 的 `net-hook.js` 注入项。
- `tools/validate.mjs` 0 error / 0 warn；`dist/cx-helper.user.js` 重新构建（15 个模块），与源码保持严格同步。

## 1.5.5 · 提交通道修复、字体反爬还原、日志看板、悬浮窗交互升级与 AI 兼容加固

**提交确认链路（学习通「提交未成功」根因）**

- **确认弹窗兼容（`util.js` / `quiz.js`）**：`CXP.clickConfirm()` 新增弹窗容器白名单（`modal` / `message-box` / `role=dialog` 等）与按钮文案归一化；确认文案去空格并排除否定词（`取消` / `否` / `不`），避免把「取消」误判为「确定」。
- **跨 frame 顶层确认代理（`boot.js` / `background.js`）**：题目常在 iframe 内，而确认弹窗渲染在顶层页面。新增 `cx_frame_to_top` 的 `confirm` 消息类型（与 `status` / `log` / `cmd` 并列放行），由顶层 `frameId: 0` 代点确认框；油猴模式走严格校验的 `postMessage` 通道。提交改为轮询确认，成功态扫描全文确认并扩充文案。
- `ALLOWED_STATUS_KEYS` 与 `ALLOWED_CMDS` 在内容脚本与后台**双侧对齐**，避免命令被静默丢弃。

**学习通内联字体反爬还原（新增）**

- **字体还原（`src/content/core/font-decode.js` / `src/content/core/font-table.js`）**：学习通作答页通过内联 `<style id="cxSecretStyle">` 注入 base64 TTF（Source Han Sans CN Normal 子集），以动态 cmap 与随机码位映射文字，导致题面显示为乱码。新增离线 GB2312 字形参考表（6763 汉字）与解码器：解析 TTF 的 `cmap` / `loca` / `glyf`，用浏览器原生 `FontFace` 渲染载体字，归一化位图后以汉明距离匹配还原明文（阈值 48，形近字容错）；缓存字体指纹避免重复解码，并用 `MutationObserver` 监听后续注入。
- `CXP.text()` 接入解码映射，全站文本读取自动走还原结果；`manifest.json` 登记两个新脚本。

**设置页精简与运行日志看板**

- **设置页精简（`popup.html` / `popup.js`）**：移除课程题库、采集待办、题库冲突、批量采集、题库管理五个区块，保留视频、章节与测验、考试页、AI 兜底答题、外部题库接口与调试入口；相关函数补空值保护，避免删除控件后的空引用。
- **运行日志看板（`background.js` / `util.js` / `popup.*`）**：内容脚本日志按 600ms 批量上报，后台写入 `cx_logs`（400 条环形缓冲），`storage.onChanged` 驱动设置页实时刷新。看板提供总数 / 错误 / 警告统计、级别筛选、关键词搜索、刷新、复制、导出 JSON 与二次确认清空；**写盘前自动脱敏** `Bearer` / `sk-` / `api_key`，日志行经 HTML 转义后渲染防止注入。

**AI 兜底答题增强与兼容加固**

- **拉取模型（`background.js` / `popup.*`）**：从服务商 `{Base URL}/models` 拉取可用模型并下拉选择，支持 `{data:[{id}]}` / 嵌套 `data` / `models` 字段 / 字符串数组等多种返回体，去重排序上限 300，只回传模型 id；列表按 Base URL 缓存至 `cx_ai_models_cache`，重开设置页自动恢复并高亮当前模型。
- **模型辨识标记（`popup.js`）**：翻译类、向量 / 重排、语音类、内容审核四类模型自动加「（xxx，不适合答题）」后缀并排至末尾，匹配规则补齐 `-mt-` 等缩写形式；`option.value` 仍为原始模型 id，不影响写入配置。
- **修复 TDZ 崩溃（`background.js`）**：日志语句曾被置于 `const questions` 声明之前，触发 `ReferenceError: Cannot access 'questions' before initialization`，导致 **AI 兜底答题整条链路 100% 失效**。已移至声明与校验之后，并在原处留注释警示该陷阱。
- **服务商 400 自动降级（`background.js`）**：部分服务商 / 模型只接受 `role: user|assistant`，收到 `role must be in [...]` 时自动去掉 `system` 角色（系统提示词并入用户消息，不丢弃约束）并重试；命中 `response_format` / `json_object` 时去掉 JSON 模式重试；两者皆中则一次全去。降级链逐级记录日志，重试预算与总超时受限。

**悬浮窗交互升级**

- **八向缩放（`defaults.js` / `panel.js` / `panel.css`）**：四条边与四个角均可拖拽改大小，右下角带可视化抓手；尺寸写入配置跨页面保留，双击手柄恢复默认；最小 240×160 且不越出视口，收起时高度自动塌回标题栏，面板变高后日志区随之长高。
- **拖拽性能优化（`panel.js` / `panel.css`）**：`mousemove` 经 `requestAnimationFrame` 节流；位移改用 `translate3d()` 纯合成层移动，松手才落回 `left/top`；按下即进入降级渲染（关闭 `backdrop-filter`、轻阴影、禁用过渡与文字选中）；拖动期间静默状态刷新与日志插行，期间日志攒存不丢，松手补写。实测拖动主线程 81.2ms → 64.8ms、布局 2.8ms → 0.1ms，缩放 140.7ms → 70.3ms、样式重算 18.4ms → 2.1ms。
- **一键暂停（`defaults.js` / `boot.js` / `background.js` / `video.js` / `panel.*`）**：头栏新增 `⏸ / ▶` 按钮，卡住即停掉视频自动播放 / 静音恢复、章节测验自动作答、自动提交、自动下一节与文档自动翻页；手动按钮仍可用。暂停状态写入配置并跨页面记忆；视频仅恢复「由扩展暂停」的那一个，不误伤手动暂停。
- **移除「抓答案」与「批量采集」按钮**（`panel.js`），及配套的 3 秒轮询定时器。

**测试**

- 自检断言由 183 条扩至 **231 条**（新增字体解码、跨 frame 确认、日志看板脱敏与筛选、面板缩放、拖拽节流、暂停停摆、命令白名单对齐、TDZ 回归、400 降级等用例）；`tools/validate.mjs` 0 error / 0 warn；`dist/cx-helper.user.js` 与源码保持严格同步（CI 以 `git diff --exit-code dist/` 校验）。

## 1.5.4 · 防御性安全加固、权限收窄、稳定性与构建工具链修复

**防御性安全与隐私保护**

- **监控脚本防明文泄密（`tools/browser-status.mjs`）**：移除 `inspectStorage()` 返回对象上的 `raw` 字段（仅保留局部读取变量），确保 `--json` 绝不泄出含明文 `apiKey` / `tiku.headers` 的原始 LevelDB 内容。
- **密钥隔离与禁止降级宿主存储（`util.js` / `config.js` / `background.js` / `popup.js`）**：
  - `CXP.store.set()` / `getMany()` 严格校验 `chrome.runtime.lastError`；扩展模式（`CXP.hasExt`）出错或上下文失效时调用 `CXP.markStale()` 并返回 `false`，**绝不降级写入宿主网页 `window.localStorage`**；
  - 将 `ai.apiKey` 与 `tiku.headers` 分离至独立存储键 `cx_secrets`（旧版自动迁移），内容脚本侧不持有明文密钥；
  - 油猴构建切换为 `@grant GM_getValue` / `@grant GM_setValue` 沙箱存储，与宿主页面 `localStorage` 隔离。
- **跨 frame 通信加固（`util.js` / `boot.js` / `panel.js` / `background.js`）**：
  - 扩展模式改用隔离世界 `chrome.runtime` / `chrome.tabs` 经由后台中继，彻底停用内容脚本侧 `window.postMessage` 监听，杜绝宿主页面伪造指令；
  - 油猴模式移除 `targetOrigin: '*'`，按 `e.origin` 与窗口父子关系严格校验，并对 `P.remote` 键实行显式白名单（`video` / `exam` / `batch`）。
- **权限收窄与防点击劫持（`manifest.json` / `panel.js` / `background.js`）**：
  - `web_accessible_resources` 移除 `src/popup/*` 与 `src/content/ui/*`，面板「设置」统一经 `cx_open_options` 由后台打开；
  - 静态 `host_permissions` / `content_scripts.matches` 移除泛匹配 `*://*.edu.cn/*`，收窄为显式超星域名（`*://*.chaoxing.com/*`、`*://*.fanya.chaoxing.com/*`）；`optional_host_permissions` 移除明文泛匹配 `http://*/*`（仅允许 `https://*/*` 与本机回环 `127.0.0.1` / `localhost`）；
  - `background.js` 校验 `sender.id === chrome.runtime.id`，强制接口仅允许 HTTPS 或本机回环并拒绝课程站域名，`getCfg()` 深合并默认配置，限制 AI Prompt 字段与总字符长度及总重试预算，移除生产环境 `self.__cxBgTest` 全局暴露。
- **严格 URL 校验（`util.js` / `collector.js` / `popup.js`）**：使用 `new URL()` 严格校验 `http:` / `https:` 协议与 `chaoxing.com` 主机后缀，替换易被查询串绕过的子串正则；待办跳转与批量队列导航前均校验链接合法性。
- **发布脚本凭证与命令注入修复（`tools/publish.sh` / `tools/push-api.mjs` / `PUBLISH.md`）**：
  - `publish.sh` 仅从 `GITHUB_TOKEN` 环境变量读取 token（移除位置参数 `$1`）、`curl` 改用 `--config -` 经 stdin 传鉴权头、`git push` 改用临时 `GIT_ASKPASS`（移除 `base64 -w0` 与 `-c http.extraheader`）、修正 `DEFAULT_OWNER="hl243163-rgb"`、不再使用 `git add -A`；
  - `push-api.mjs` 全面改用 `execFileSync('git', [...])` 消除命令注入，改从 `git ls-tree -r -z HEAD` 读取已提交快照与真实文件模式（`100644`/`100755`），检查 `tree.truncated` 防误删，修复含点仓库名解析；
  - `PUBLISH.md` 移除内嵌 PAT 的 URL 推送示例。

**稳定性、构建与 CI**

- **题库与设置页稳定性（`bank.js` / `popup.js`）**：落盘与导出剥离运行期 `_k` 字段节省空间；`bank.import()` 使用 `Map`/`Set` 实现 O(1) 查重与批内去重；采集入库改为单页批量后统一落盘；`popup.js` 文本输入 300ms 防抖保存、`syncInputs()` 跳过正在编辑的 `document.activeElement`、冲突按稳定规范化键裁决、移除重复 `renderConflicts()` 调用并同步版本号。
- **定时器门控与异常处理（`boot.js` / `panel.js`）**：扩展上下文失效时自动停止 `setInterval`，总开关关闭时门控轮询；为全部异步指令处理补充 `.catch()`；修正 `renderReview()` 多余参数。
- **跨平台构建与 CI（`tools/build-userscript.mjs` / `tools/release.mjs` / `tools/validate.mjs` / `.github/workflows/ci.yml`）**：统一归一化 `\n` 换行符保证 Windows/Linux 构建字节一致，新增 `--check` 校验；`release.mjs` 补齐 `--tag` 校验、`CHANGELOG.md` 标题匹配修复与 `dist/` 新鲜度校验；CI 增加 `permissions: contents: read` 与 `dist/` 同步门禁。

**测试**：183 条断言（`node tools/selftest.mjs`），`node tools/validate.mjs` 0 error / 0 warn。

## 1.5.3 · 深度排障修复：mooc2 选中态、顶层面板状态、防误提交与 AI/题库健壮性

**修复**

- **顶层面板状态同步（`util.js` / `panel.js`）**：修复 `CXP.toTop()` 在顶层窗口直接 `return` 导致顶层考试复核清单、顶层视频进度与全部批量采集进度永远不显示的严重缺陷。
- **mooc2 选项与题干兼容（`quiz.js` / `util.js`）**：
  - `isChosen()` 补齐学习通 mooc2 子元素 `.num_option.check_answer` / `.num_option_dx.check_answer_dx` 与 `aria-checked` 识别，修复「已选仍判未答、反复取消多选、答完不提交」问题；
  - `fromBlocks()` 放宽文本长度 `>= 1`，修复单字选项「对/错」「0/1」被过滤；
  - `cleanTitle()` / `norm()` 自动剥离 `(单选题, 5.0分)` 等括号题型分值标签，修复本地题库大面积漏命中；
  - `mapAnswer()` / `video.pickByAnswer()` 支持多选题分隔文本（如种子题库里的 `HTTP、FTP、SMTP`）逐项命中全部选项，并修复判断题「不正确」误匹配「正确」问题；
  - `Q.parse()` / `readType()` / `isAnswered()` 完整覆盖 UEditor 富文本 iframe，写完补发 `change / keyup / blur`。
- **防误点草稿与面板自点（`quiz.js` / `nav.js` / `reader.js` / `util.js`）**：
  - 移除 `SUBMIT_SELECTORS` 中排在首位的 `#tempsave`（暂时保存）与 `saveWork`，按文本屏蔽「暂时保存/保存草稿」按钮；
  - 全面排除 `#cxp-panel` 内部元素，防止「提交」误点自身 `#cxp-submit` 死循环、「下一节」误点面板芯片自关开关；
  - 兼容 `<input type="button|submit">` 的 `value` 文本读取。
- **防 AI 重复调用与题号错位（`quiz.js` / `solver.js`）**：
  - 新增 `aiCache` 与 `Q.tried` 尝试记录，关闭本地题库或遇到简答/失败题时不再每 6 秒重复请求 DeepSeek 烧额度；
  - `askAi` 顺序 `await bank.record`，消除批量回写并发覆盖；
  - 保留 1 基真实题号，考试复核清单直接按 `after.unanswered` 生成。
- **后台 AI / 外部题库引擎（`background.js`）**：
  - `fetchWithRetry` 超时覆盖完整响应体读取；`resolveAi` 自动去除误贴的 `/chat/completions`；支持推理模型与 400 不支持 `response_format` 时自动降级重试；
  - `parseAnswers` 兼容 Markdown 代码块、字符串数组、`null` 容错与部分数字键映射；
  - `pickAnswer` 严格限制在答案/容器键内提取，不再误把 `msg: "未找到答案"` / `message: "success"` 当答案入库，同时支持数字答案（`80`）、数组答案与 `C++` / `TCP/IP` 等符号答案。
- **章节导航与文档翻页（`nav.js` / `reader.js`）**：
  - `nav.watchDone()` 在 `knowledge/cards` 子 iframe 中改为向顶层发 `cmd: 'next'`，并识别 `.ans-job-finished` 与 `[aria-label*="任务点已完成"]`；
  - `nav.nextFromCatalog()` 支持跨章组与 mooc2 `onclick` 目录节点；真正落实 `nav.delayMs` 最小切章间隔；
  - `reader.isDocFrame()` 补充识别 `/ananas/modules/pdf|ppt|doc|office`，多滚动容器跳过已到底容器。
- **答案采集与设置页（`collector.js` / `boot.js` / `popup.js` / `bank.js` / `tools/`）**：
  - 修复采集正则将填空答案 `HTTP` 误截成 `H` 的题库污染问题，新增填空题/多空答案与大小写 `True/False` 采集；`todo.add/remove` 自动先加载存储防覆写；「抓答案」支持跨 iframe 广播；
  - 修复独立标签页打开设置页时批量采集向自身发消息必败问题（改找最近学习通标签页并限定 `{ frameId: 0 }`），`boot.js` 仅顶层响应防多帧竞态；
  - 修复 `chrome.permissions.request` 前置 `await` 丢手势与 URL 逐键弹窗问题；实现面板与设置页配置双向热同步；修复 `bank.import` 课程优先级与冲突污染旧课程问题；
  - `tools/browser-status.mjs` 改为读取全部 `.log/.ldb` 文件，`tools/validate.mjs` 增加跨文件版本一致性检查。

## 1.5.2 · 课件翻页冷却修正 + 题库缓存按课程区分

**修复**

- 课件翻页的冷却判断写反了（原本「冷却中」才点击）。现在滚到底后识别**可滚动的文档容器本身**，并限制外层页面只在文档区域内操作，避免连点或误点「下一节」。
- 题库答题缓存改为按 **课程 + 完整题干** 区分：关闭题库、停用课程、修改答案后都会重新匹配；缓存上限 512 条。
- 内容脚本与设置页改为**直接应用存储变更**（`applyStorageChanges`），连续多次写入也会按顺序生效，设置页能及时刷新题库数量、待补条数与课程启停状态。
- 重新生成用户脚本，允许脚本管理器向匹配规则的课件 iframe 注入。

**测试**：128 条断言（`node tools/selftest.mjs`）。

## 1.5.1 · 修正：文档/PPT 帧不该被跳过

**问题**：日志一直打印 `跳过课件投屏窗口（pan-yz.chaoxing.com）`，PPT 一篇都不翻。

**根因**：内容脚本是运行在 `pan-yz` 那个 iframe **内部**的，它自己的 DOM 完全可操作。1.4.4 加的 `isAuxFrame()` 本意只是"别接管那里的 `<video>`"，却把整个 frame 屏蔽了——于是唯一能驱动 PPT 的地方被关掉。同时 1.5.0 的 `R.tick()` 又用 `pageKind()==='study'` 卡门，`pan-yz` 的 pageKind 是 `other`，双重挡死。

**修复**

- `reader.js` 新增 `isDocFrame()`：host 含 `pan-yz|m-screen` 或路径含 `m-screen` 即视为文档查看器
- `R.tick()` 改为 `isStudy() || isDocFrame()` 都放行
- 文档帧里没有翻页按钮时，补发 `ArrowRight / PageDown` 键盘事件（PPT 查看器普遍响应）
- 修掉一个逻辑漏洞：没有可滚容器时 `R.atBottom` 一直为 false，导致翻页分支永不执行
- 日志文案改为 `课件/文档窗口（…）：不接管其中的 <video>，PPT 翻页交给文档模块`，不再误导
- 「扫描本页」改为**广播到所有子框架**，每个 frame 各打一组 `[扫描]`，能看到 iframe 内部的真实结构

**测试**：107 → 110 条（`pan-yz` 帧识别、路径含 `m-screen` 识别、普通章节页不误判）

## 1.5.0 · 文档/PPT 自动刷 + 任务点完成即切下一节

**症状**：PPT 类任务点不会自己往下走；章节做完了也不会自动下一节。

**根因（两个，互相独立）**

1. `reader.js` 靠 URL 关键字 `pdf|ppt|doc|reader|book|office|document` 判断是否工作，而学习通的课件地址是 `pan-yz.chaoxing.com/m-screen/v2/file_<id>` —— 一个关键字都不含，模块从来没启动过。且默认 `autoScroll:false`、步长只有 12px。
2. 切章只有"视频播完"（`video-ended`）一个触发源。PPT/文档/测验类任务点没有 `<video>` 结束事件，所以永远推不动。

**修复**

- `reader.js` 重写：不再看 URL，改为**看页面里有没有文档播放器**（`iframe[src*=pan-yz|m-screen|office|pdf|viewer]`）或**可滚容器**
- `autoScroll` 默认改为 **开**，步长 12px → **240px**（12px 一张 PPT 都翻不完）
- 滚动到底后尝试点击**文档区附近**的「下一页/继续/播放」按钮（只在该任务点容器内找，不会点错）
- 新增 **任务点完成即切章**：`nav.watchDone()` 每 3 秒检查，当本页所有 `.ans-attach-ct/.ans-job` 都含「任务点已完成」时切下一节；没有任务点容器时退化为看页面文案。进入页面先等 4 秒再判，避免瞬间连跳
- 面板新增 **「扫描本页」** 按钮：输出 iframe（含跨域/同源判断）、可滚容器、任务点完成数、可用翻页按钮（带 `tag.class`），便于对症

**测试**：101 → 107 条（scan 输出结构、autoScroll 默认值、步长、完成判定）

## 1.4.9 · 一键停用本地题库 + AI 配置体检

题库内容错配（题干与答案对不上）时，错误答案会**优先于 AI** 被采用，逐门取消勾选很麻烦。

**新增**

- 设置页「课程题库」区顶部新增 **`启用本地题库`** 开关（`bank.enabled`，默认开）。关掉后 `solveOne()` 完全跳过本地题库，链路变成「外部题库 → AI」，不用逐课程取消勾选
- 启动时做 AI 配置体检，直接在面板日志说话：
  - `AI 已开启但 API Key 为空：…未命中就直接跳过`（error）
  - `提示：本地题库仍参与匹配，题库里的错误答案会优先于 AI。题库内容不可靠时，把「启用本地题库」关掉`（warn）
  - `AI 兜底未开启：题库没命中的题会被跳过`（warn）

**测试**：98 → 101 条（关掉题库时不命中、打开时命中、`bank.enabled` 默认值）

## 1.4.8 · 填空写入对齐社区实现（原生 setter / 富文本 / 结构诊断）

参照 [学习通回填助手](https://scriptcat.org/zh-CN/script-show-page/9284)、[学神助手](https://greasyfork.org/ru/scripts/585106)、[chaoxing-ai-assistant#6](https://github.com/zhu-hailin/chaoxing-ai-assistant/pull/6) 的做法重写填空写入。

**写入**

- 普通输入框改用**原生 value setter**（`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el, v)`），绕过 React/Vue 受控组件对 `el.value =` 的拦截
- 读回同样加原生 getter 兜底：框架自己的 getter 吞掉值时仍能读回
- 事件序列补齐 `input → change → keyup → blur`
- 富文本用 `createRange + selectAll + execCommand('insertText')`，失败回退 `textContent`
- **新增 iframe 内富文本**（UEditor 等）支持：进 `contentDocument` 执行 `selectAll/delete/insertText`
- 空位选择器扩充：`.fillAnswer input`、`.blankList2`、`[data-editorindex]`、`.tkInput`、`.blankItem input`、`.inputWrap input`、`input[type=number|search|tel]`
- `readOnly` 的输入框不再被误判为可填空位

**诊断**（失败时一次打全，便于对症）

```
[填空] 容器内没有可写入的输入框（input=0 textarea=0 contenteditable=0 iframe=0）
[填空] 整页：input=0 textarea=0 contenteditable=0 iframe=0
[填空] 结构：li.questionLi 子节点[div.Zy_TItle, ul.Zy_ulTop, div.Py_answer]
```

结构那行会打印容器及其子节点的 `tag.class`，直接暴露该皮肤的 DOM 形状。

**测试**：96 → 98 条（受控组件用原生 setter 写入、原生 getter 回读）

## 1.4.7 · 修复「填空题答案取到了但写不进去」

**症状**：日志显示 `[12] 答案写入失败：…`，答案明明拿到了，空里却是白的。

**根因**：旧实现只认 `input[type=text]` / `input:not([type])` / `textarea`，并且要求元素**在题目容器内**且可见。部分皮肤（如 `studentstudyAjax` 的这套）把填空框做成富文本 `contenteditable`、或把答题区放在题目容器外层，于是 `blankInputs()` 返回空数组，`fillBlanks()` 直接 false。

**修复**

- 填空框识别改为多策略：`input` / `textarea` / `[contenteditable]` / `.tkInput` / `[class*="blank"|"tiankong"|"fill"]`，并用 `isBlank()` 排除 hidden / radio / checkbox / submit 等
- 可见性不再一票否决：没有可见候选时退回全部候选（有的皮肤用透明 input 承载输入）
- **写入支持富文本**：`contenteditable` 走 `textContent` + `InputEvent('input')` + `change` + `keyup`，普通输入框走 `value` + `input` + `change`
- 写入后**回读校验**（`readBlank`），读不回来才算失败
- 题目容器里找不到时，向父层扩一次，但**父层出现第二个题目标题就停止**，避免把答案灌进别的题
- 失败时打印诊断：容器内 `input/textarea/contenteditable` 各几个，以及**整页**的数量——整页为 0 就直接说明"这不是真正的输入框"
- 作答状态判定 `isAnswered` 同步改用同一套识别与 `readBlank`，否则填空写进去也不算"已作答"，永远不会提交

**测试**：88 → 96 条（普通 input 写入、contenteditable 写入、hidden/radio 排除、无输入框返回空）

## 1.4.6 · 让"更新没生效"一眼可见

**问题**：修完 bug 用户反馈"还是一样的"，日志文案却仍是上一版的——因为 `F5` 只刷新网页，不会让浏览器重新读取扩展目录，必须到扩展页点「重新加载」。外观上完全看不出跑的是哪一版。

**修复**

- 面板标题栏常驻版本号 `v1.4.6`，一眼确认浏览器里实际运行的是哪一版
- 启动日志改为 `CX Helper v1.4.6 启动（扩展清单 v1.4.6）· <页面>`
- 页面代码版本与扩展清单版本不一致时，额外打一条红色提示：
  `页面代码 v1.4.5 与扩展清单 v1.4.6 不一致，请在 edge://extensions 点「重新加载」后再刷新本页`
  （这正是"目录已更新、但没点重新加载"的状态）

## 1.4.5 · 修复「两个视频之间来回跳」

**症状**：章节页里有两个播放器（上方任务点视频 + 下方 PPT 课件播放器），插件在两个之间反复切换——一会儿接管这个、一会儿接管那个，画面和焦点来回跳。

**根因**：`findVideo()` 每次 tick 都重新挑"第一个强匹配"，页面里有两个 `<video>` 时结果不稳定；而且**两个都会被驱动**（强制 play + 1.5x + 暂停续播），两个播放器互相抢焦点。

**修复**

- **粘性选择**：一旦接管某个 `<video>`，只要它还挂在 DOM 上就不再换
- **任务点判定** `classify()`：容器附近有 `任务点 / 观看时长 / 完成条件` 文案，或命中 `.ans-job-icon`、`.ans-attach-ct` 等标记，才算任务点视频
- **只驱动任务点视频**（新配置 `video.onlyTaskPoint`，默认开）：非任务点视频仅静音，不改倍速、不强制播放、不自动续播
- 若当前锁定的不是任务点视频、而页面里确实存在任务点视频 → 自动切到任务点视频（避免锁死在 PPT 播放器上）
- **切章需"真的播放过"**（`V.sawPlaying`）：进入一个已完成的章节、视频停在结尾时不再连锁跳到下一章
- 跨 frame 也带上 `task` 标记：非任务点视频结束不会触发顶层切章
- 接管日志拆成两行：`已接管 <video>（任务点视频）` + `视频时长 11:17 · 任务点`，不再出现"时长 0:00"的误导（元数据加载后才打印）

**测试**：85 → 88 条（非任务点不切章、未播放过不切章、`onlyTaskPoint` 默认值）

## 1.4.4 · 修复「界面乱跳」

**症状**：章节页里画面/滚动位置会自己跳，有时甚至跳到别的章节。

**根因**：学习通把「课件投屏」放在独立子域（`pan-yz.chaoxing.com/m-screen/…`），那里也有一个 `<video>`。插件原来用泛型 `video` 选择器接管了**所有** `<video>`，投屏视频播完就向顶层发「下一节」指令；顶层据此滚动定位并点击「下一节」——看起来就是界面乱跳、章节被跳过。

**修复**

- 新增辅助窗口识别 `isAuxFrame()`：`pan-yz.*` 子域与含 `m-screen / screenshot` 的路径一律不接管，日志说明「跳过课件投屏窗口」
- 视频选择拆成两档：命中任务点播放器特征（`#video_html5_api`、`.vjs-tech`、`#video video`、`.ans-video video` 等）的才算 `strong`；泛型 `<video>` 只做播放控制，**永不触发切章**
- 新增 `canNavigate()` 门禁：非 strong、`loop` 循环播放、时长低于 `video.minTaskDurationSec`（默认 10 秒）都不切章
- 自动切章只认章节学习页（`pageKind() === 'study'`）；考试页/作业页收到 `video-ended` 直接忽略并记日志
- **去掉 nav 里的 `scrollIntoView`**：它会把页面滚到「下一节」按钮处，是"乱跳"的直接观感来源；DOM `click()` 不要求元素可见
- 跳过片头改为**每个视频只跳一次**（`V.skipKey`），避免反复 seek 导致进度来回蹦
- 「已接管 `<video>`」日志补充类型与时长：`（任务点播放器，时长 4:47）` / `（通用视频，不触发切章，时长 0:12）`

**新增配置**：`video.minTaskDurationSec`（默认 10）

**测试**：75 → 85 条断言（辅助窗口识别、strong/泛型判定、循环与过短视频门禁、非学习页拒绝切章）

## 1.4.3 · 修复「设置页打不开」，并把扩展上下文失效变可见

**症状**：面板里点「设置」毫无反应，其它按钮（抓答案、批量采集）都正常。

**根因**：扩展被重新加载/升级后，已经打开的页面失去扩展上下文——`chrome.runtime.sendMessage` 抛 `Extension context invalidated`。面板里的纯 JS 功能（日志、答题、采集）照旧能用，任何走 `chrome.*` 的动作（开设置、AI、storage 落盘）全部静默失败。

**修复**

- 设置页改为**双通道**：先同步 `window.open(chrome-extension://<id>/src/popup/popup.html)`（保住用户手势、不依赖 service worker），被拦截再走后台 `openOptionsPage`；后台再失败则 `tabs.create` 兜底
- `manifest.web_accessible_resources` 放行 `src/popup/*`，让上面这条直开通道成立
- 加载时记住 `chrome.runtime.id`，即使上下文失效也能拼出设置页地址
- 新增 `CXP.ensureFresh()`：对比 `chrome.runtime.getManifest().version` 与页面内的 `CXP.VERSION`，不一致或调用抛错即判定失效
- 面板顶部出现红色横幅：`插件已升级到 vX，本页仍运行 vY；点右侧刷新后即可正常使用`，带「刷新页面」按钮（见 `docs/stale.png`）
- `CXP.send()` 捕获失效异常并调用 `markStale()`，日志里明确写「请按 F5 刷新本页」，不再静默
- 设置页真打不开时，日志直接给出可复制的 `chrome-extension://…` 地址与「右键图标 → 选项」的手动路径

**测试**

- 自检 69 → 75 条：非扩展环境不误报失效、`settingsUrl` 不抛异常、`markStale` 记录原因且只记第一次（防刷屏）

## 1.4.2 · 修复「有时不自动下一节 / 有时不自动提交」

两个症状同源：都是**单次触发、失败不重试**，一次没点成功就永久停住。这一版把两处都改成可自愈的状态机。

**自动下一节**

- 引入幂等登记 + 重试：`nav.request()` 只登记一次，`nav.tick()` 每 2 秒检查，失败按 `retryDelayMs`（默认 5s）重试，最多 `maxRetries`（默认 4）次
- 去掉 `doneKey` 一次性锁死：视频停在结尾时每 60s 允许再来一轮，nav 放弃后 5 分钟内不再骚扰
- 点击前会关掉拦截点击的遮罩（"任务点已完成 / 我知道了 / 继续学习"），只认弹窗容器内的按钮，不误点业务按钮
- 判断"真的切走了"改为四要素快照（URL + 目录激活项 + 章节标题 + 视频源），比原来只看 URL 更可靠
- `maxPerHour` 改为**最近一小时滑动窗口**，原来的实现是"本页累计 60 次"且永不重置
- 目录兜底会先展开折叠的章节再找下一个；新增 `#nextBtn / .next_btn / .nextBtn` 选择器
- 面板状态栏显示 `下一节重试 2/4`

**自动提交**

- 提交门槛改为**以 DOM 为准**：新增 `quiz.progress()` 直接统计每题是否真的选了/填了，不再用插件自己的记账
- 每轮只补**当前仍未作答**的题：题库没命中的、晚渲染出来的、用户手动补了一半的，下一轮都能接上（原来 `Q.done` 一次性，扫过一次就不再扫）
- 还有未答题时先**等** `submitWaitSeconds`（默认 20 秒），期间每分钟复查；等不到再按设置决定提不提交
- 提交后**验证结果**（提交成功 / 已提交 / 查看结果等文案），失败则下一轮自动重试，最多 3 次
- 提交按钮选择器扩到 `#submitBtn / .submitBtn / #submit / .tiJiao` 等，并支持二次确认弹窗（`确定/确认/交卷`）

**新增配置**

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `nav.maxRetries` | 4 | 切换失败重试次数 |
| `nav.retryDelayMs` | 5000 | 重试间隔 |
| `quiz.submitWaitSeconds` | 20 | 未答完时最多等多久 |

**测试**

- 自检 55 → 69 条：新增导航状态机（幂等登记、重试上限、开关联动）与提交策略（无按钮不假装成功、未被误判为已提交）

## 1.4.1 · 修复「有题不答」与新增立即提交

**修复**
- **选项识别降级链**：旧版只认 `input[type=radio]`，新版泛雅把 A/B/C/D 渲染成纯 `div` 行时识别为 0 个选项，导致每题都报 `[未写入] 答案与选项不匹配`。现在按 `input → .answerBg → .answerList li → ul.Zy_ulTop li → ul > li` 五级降级，任一级拿到 ≥2 个带字母的选项即采用。
- **字母缺失兜底**：皮肤不渲染 `A、B、` 前缀时，`mapAnswer` 会按 `A=0,B=1…` 位置映射，不再直接把答案丢掉。
- **点击策略**：先点整行（div 皮肤靠容器事件），再点 `input`，最后强制 `checked` 并派发 `input/change`；并用 `checked / class 含 active|on|selected` 双重判断「是否选中」。
- **题干污染**：题目容器把选项一起包进去时，在第一个 ` A、` 处截断，避免拿整段去查题库导致错配。
- **日志可诊断**：未写入时打印答案、识别到的选项字母与数量；选项数为 0 时明确提示结构变更。

**新增**
- **立即提交**：面板底部新增按钮（3×2 布局），广播到所有 frame 后由持有题目的那层执行 `Q.submit()`，不看自动提交开关。
- **配置项** `quiz.submitAnyway`：即使有未答题目也自动提交，覆盖 `submitOnlyWhenSolved`。
- 提交按钮选择器扩到 `#submitBtn / .submitBtn / .btnSubmit / .tiJiao / a[onclick*=submit]`，文本兜底增加「提交答案 / 交卷 / 立即提交」。

**测试**
- 自检扩到 55 条断言（新增 mapAnswer 字母命中、文本兜底、无字母按位置、判断题语义、空选项）。

## 1.4.0 · 首个公开发行版

**品牌**
- 全线 xeit 品牌化：包名 `CX Helper · 学习通网课助手（xeit 出品）`、`author: xeit`、面板与设置页加 `xeit` 标记、userscript 头补齐 `@author / @license / @homepageURL / @supportURL`。
- 新增 `LICENSE`（MIT）、`CHANGELOG.md`、`.github/workflows/ci.yml`。

**新增**
- `tools/browser-status.mjs`：浏览器安装状态监控。按 UTF-16LE 路径反算未打包扩展 ID，读取 `Secure Preferences` 判定启用状态、授予的 host 权限、service worker 是否启动；再解析 `Local Extension Settings` 的 LevelDB 日志，还原 `ai / video / exam` 配置并统计已写入的 storage key。支持 `--json` 与 `--watch`。
- README 增加徽章、目录、截图分区、开发说明与 License 段。

## 1.3.0

- 采集待办：批量采集遇到「未批改」页面自动写入 `cx_todo`（按 `workId` 去重、记录 `tries`），支持「重跑待办」补采，采集成功自动移出。
- 题库冲突（版本 diff）：`bank.record()` 增加 `force` 语义——采集器权威覆盖，AI/外部/导入写入异答案时进 `cx_conflicts`，设置页可逐条「用新/留旧」或批量裁决、可导出。
- 复核清单增强：`依次 1/N` 轮转跳转 + `全部标黄` 一次性标记未答题；清单按签名比对，无变化不重建 DOM。
- 题库热重载：监听 `chrome.storage.onChanged`，设置页裁决后课程页 1.2s 内重载题库。
- 自检扩到 49 条断言（新增冲突、待办、课程过滤、考试判定）。

## 1.2.0

- 考试守卫：识别考试页，作答但拦截自动交卷；面板弹出「考试复核」清单，条目可点击定位（跨 iframe 广播）。
- 课程题库：题目带 `course`，支持分组统计、单课启停、单课导出/删除；匹配时先本课程、再全局。
- 批量采集：列表页启动，导航队列逐页遍历回看页，队列存 storage，跨子域续跑，完成后回列表页。

## 1.1.0

- 三通道答题：本地题库 → 外部题库接口（TikuAdapter/8060 协议）→ DeepSeek（OpenAI 兼容）批量兜底。
- 六家服务商预设（DeepSeek / OpenAI / 智谱 / Kimi / 通义 / 自定义），JSON 模式 + 超时 + 429/5xx 重试。
- 回看页答案采集、种子题库 100 条。

## 1.0.0

- 自研首版：视频自动播放/静音/倍速/续播、视频弹窗题、章节测验自动作答、自动下一节、悬浮面板、题库导入导出、userscript 构建与无浏览器自检。
