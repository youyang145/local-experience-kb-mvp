# Changelog

本项目遵循 Keep a Changelog 与语义化版本。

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
