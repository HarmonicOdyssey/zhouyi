# Changelog

本文件记录 `dsh-plugin-zhouyi` 的用户可见变化。版本号遵循 [Semantic Versioning](https://semver.org/)。

## [1.0.1] - 2026-12-20

### Changed

- 清理发布工作流中 setup-node 的无效输入，移除 CI 警告。
- 作为首个 GitHub → npm 发布后的更新验证版本，插件功能与 1.0.0 相同。

## [1.0.0] - 2026-12-19

### Added

- 首个公开版本：三枚铜钱摇卦、本卦与变卦（含动爻）、64 卦离线白话卦辞与 384 条爻辞及用九/用六。
- `/zhouyi` 斜杠命令与 `zhouyi_divination` 工具，共用摇卦、查典与解读提示构造逻辑。
- 直接沿用当前 DSH 会话所选模型，无额外 API 密钥或模型配置。
- 仅依白话经文的解读要求、动爻/变卦规则、固定反思声明、中英文插件元数据与原创图标。
- 通过 GitHub 仓库与 GitHub Actions 发布 npm 包；插件页可检查并应用后续版本更新。
- 客户端自动检查 npm 上的最新版本，有新版本时在输入框下方显示更新提示；点击提示进入 DSH 插件详情的版本区完成升级。
- 一键发布工作流：推送 `v*` 标签后由 GitHub Actions 测试、发布到 npm 并创建 GitHub Release。
