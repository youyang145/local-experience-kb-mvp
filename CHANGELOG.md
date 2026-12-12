# Changelog

本项目遵循 Keep a Changelog 与语义化版本。

## [0.9.0] - 2026-12-13

### Added

- 面板备份外部导入：选择本工具的 zip，先校验 `manifest.json`、格式、文件清单和 sha256，再放进 `_backup/`，不自动恢复。
- 面板备份导出：每个备份包提供下载，走 `/api/backups/download`，只允许 `_backup/` 下的 zip。
- 备份列表显示 **manifest.createdAt**，精确到秒；外部导入的包保留原备份时间，读不到才退回文件 mtime。
- 新增 `test/backup-http.test.mjs`，覆盖合法包上传/下载与普通 zip 拒绝。

### Security / limits

- 导入上限 256 MB；只接受本工具格式，任意 Markdown/JSON/普通 zip 不进入恢复流程；
- 哈希校验只证明完整性，不证明来源可信；恢复仍由人确认。

### Tests

- 67 项库测试通过。

## [0.8.0] - 2026-12-12

### Added

- 经验记账可撤回：`last_event` 只保留最近一次，`undoLastEvent()` 回滚 `used / succeeded / occurrences`；撤回后再撤会报错。
- L1 索引摘要加硬上限：标题最多 36 字，整段最多 1200 字；分区多、标题长时不再无限推高每轮 token。

### Fixed

- 面板端口被占用时，`startServer()` 的 `ready` 现在会 reject，不再把 `EADDRINUSE` 变成未捕获异常打崩宿主。

### Tests

- 66 项库测试通过（新增撤回记账、索引截断、端口冲突用例）。

## [0.7.0] - 2026-12-06

### Added

- 深扫设备计划：按 CPU 核数、文件量、平均文件大小、可用内存选择通道与并发。
- 手动深扫模式：`forward` / `reverse` / `middle` / `binary` / `random`。
- 二分起点：中点 → 1/4、3/4 → 1/8……只改变起点，不切文件。
- 在途去重与低命中通道降权，减少并发重复读。
- 命中时间线：`firstHitAt`、`lastHitAt`、`scanEndedAt`、`timeline`，用于测“最后一条唯一内容出现”。
- 流式深扫：`onHit`、`shouldStop`，以及面板 `/api/deep/start / poll / cancel` 和「深扫」按钮。
- 引用来源：工具输出带块 id 和可点击面板链接，面板支持 `?block=<id>` 深链。
- 面板小窗：可拖动、可收起、可缩放；搜索改为平铺结果，不再显示无关分区树。

### Fixed

- `complete: true` 仍被预算截断，导致没有扫完却返回。
- 搜索命中后仍按全部分区树渲染，看起来像“搜 wal 出了整库”。

### Tests

- 63 项库测试通过。
