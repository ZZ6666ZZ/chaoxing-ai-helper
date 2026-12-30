# 参与贡献（Contributing）

感谢你愿意改进 CX Helper（`chaoxing-ai-helper`）！本项目为基于 [xeit 原作](https://github.com/hl243163-rgb/cx-helper) 二次开发的 MV3 浏览器扩展，仅维护 Chrome / Edge 扩展形态。

## 提 Issue 前先自查

1. 确认已在 `chrome://extensions` 对扩展点过 **↻ 重新加载**，并刷新课程页面（只按 F5 不会重读扩展代码）。
2. 点面板底栏「排除故障」下载页面快照 `cx-snapshot-*.json`，检查里面是否包含课程名、学校标识等你不愿公开的信息；**不要把任何真实 API Key、Cookie、账号密码贴到 Issue 里**。
3. 学习通页面改版导致的「找不到下一节 / 选不中选项 / 弹窗题不识别」，请附上快照和日志面板里的 `[诊断]` 行。

## 本地开发与调试

要求 Node.js ≥ 18（仅用 Node 内置模块，**无需 `npm install`**）：

```bash
git clone https://github.com/ZZ6666ZZ/chaoxing-ai-helper.git
cd chaoxing-ai-helper
npm run css      # 改了 src/content/ui/panel.css 后重新生成 panel-css.js
npm run build    # 同步面板样式产物
npm test         # validate.mjs + selftest.mjs（当前 230 条断言）
```

在 Chrome / Edge 中加载仓库根目录（含 `manifest.json`）即可调试扩展。

## 代码与选择器约定

- 所有模块挂在 `window.CXP` 下，保持 **Shadow DOM** 面板隔离与最小权限原则（不新增无必要的 host 权限、不引入远程代码或第三方 CDN）。
- 平台改版时主要维护位置：
  - 视频：`src/content/modules/video.js` 的 `STRONG_VIDEO_SELECTORS / PLAY_SELECTORS / QUIZ_SELECTORS` 与任务点单播判定；
  - 测验 / 考试：`src/content/modules/quiz.js` 的 `Q_SELECTORS / SUBMIT_SELECTORS`；
  - 切章：`src/content/modules/nav.js` 的 `NEXT_SELECTORS`；
  - 阅读任务点：`src/content/modules/reader.js` 的翻页 / 滚动识别规则。
- **安全红线**：不要移除考试守卫（考试页绝不自动交卷）或跨帧消息 origin / sender 白名单校验；不要把 API Key 写进仓库（密钥独立存于 `cx_secrets`，日志与快照需脱敏）。

## 提交 Pull Request

1. 从 `main` 切出分支（如 `fix/quiz-mooc2-radio`）。
2. 保持代码风格（原生 JS、无外部依赖、注释简洁），新增逻辑尽量在 `tools/selftest.mjs` 补充断言并同步 README 中的断言数。
3. 确保 `npm test` 全绿，且没有提交个人调试脚本、API Key 或浏览器配置目录。
4. 提交信息使用清晰的前缀（如 `fix(video): ...`、`feat(quiz): ...`、`docs: ...`），PR 描述说明改动原因与验证方式。

## 版权

贡献的代码将以本仓库相同的 **MIT License** 发布。项目源自 MIT 授权的 xeit 原作，请保留 `LICENSE` 中的原始版权声明。
