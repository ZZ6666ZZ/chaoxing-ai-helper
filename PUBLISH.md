# 维护者发版指南

本仓库地址：<https://github.com/ZZ6666ZZ/chaoxing-ai-helper>（分支 `main`，仅发布 Chrome / Edge MV3 浏览器扩展，不提供油猴脚本版）。普通使用者直接从 [Releases](https://github.com/ZZ6666ZZ/chaoxing-ai-helper/releases) 下载扩展 zip 即可。

> 安全提示：切勿把 Personal Access Token（PAT）拼进 `https://<user>:<token>@github.com/...` URL 或命令行位置参数（会留在 shell 历史、进程表或 `.git/config`）。请使用 Git Credential Manager、`gh auth login` 或环境变量 `GITHUB_TOKEN`。

## 一键发版（推荐）

确保本地 `main` 已推送到 `origin`（`release.mjs` 默认把标签指向**远端 `main` 当前提交**），然后执行：

```bash
npm test
GITHUB_TOKEN=xxx node tools/release.mjs            # 默认标签为 v + manifest.json 的 version
# 或指定版本标签：
GITHUB_TOKEN=xxx node tools/release.mjs --tag v1.7.0
```

脚本会自动完成：

1. 在远端创建标签 `vX.Y.Z`（已存在则跳过）；
2. 创建 GitHub Release，正文自动提取 `CHANGELOG.md` 中对应版本的小节，并附上扩展安装步骤；
3. 用 `git archive` 从该提交打包 `manifest.json`、`src/`、`icons/` 为 `cx-helper-<tag>-extension.zip`（顶层目录为 `cx-helper-<tag>/`），上传到 Release 附件并清理本地临时 zip。

## 手动发版流程

1. 更新 `manifest.json` 与 `package.json` 的 `version`，在 `CHANGELOG.md` 顶部新增对应小节，同步 `README.md` 中的版本号与自检断言数。
2. 跑自检（`validate` 内含 `panel-css.js` 同步与版本一致性校验）：

   ```bash
   npm test
   ```

3. 提交推送并打标签：

   ```bash
   git push origin main
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

4. 用 `GITHUB_TOKEN=xxx node tools/release.mjs --tag vX.Y.Z` 建 Release 并上传扩展 zip（脚本幂等，已存在的标签 / Release / 同名附件会自动跳过）。

## 其他发版辅助

- `GITHUB_TOKEN=xxx node tools/push-api.mjs`：`git push` 网络不通时通过 Git Data API 推送本地 HEAD。
- `GITHUB_TOKEN=xxx bash tools/publish.sh`：fork 后想发布到自己账号的一键脚本（自动替换仓库链接、建仓、推送、建 Release）。

## CI 自动校验

`.github/workflows/ci.yml` 在每次 push 到 `main`、PR 或手动触发时执行 `npm test`（即 `validate.mjs` + `selftest.mjs`），不通过不会合入。
