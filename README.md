# 本地经验库 · 参考实现（MVP）

> **先读骨架**：设计与规范在 [youyang145/local-experience-kb](https://github.com/youyang145/local-experience-kb)。
> 那个仓库回答"应该怎么设计"，这个仓库回答"跑起来长什么样"。

这是一个本地优先经验库的**可运行参考实现**：知识可查、经验会记账、反例会警示、主库写入要人审。
零运行时依赖，只要 Node 22.13+。

> 当前主要验证环境：**DSH 官方桌面端 0.3.0-rc.1**（通过 `dsh-plugin-local-kb` 适配）。核心库本身仍是 host-agnostic，桌面端只是当前主宿主。

## 运行环境

| 项 | 要求 / 实测 |
|---|---|
| Node | **>= 22.13.0**（`node:sqlite` 从 22.13 起不再需要 `--experimental-sqlite`） |
| 运行时依赖 | 无 |
| 操作系统 | Windows 11 x64 实测；Linux / macOS 未测 |
| 验证日期 | 2026-11-21 |

## 30 秒跑起来

```bash
git clone https://github.com/youyang145/local-experience-kb-mvp.git
cd local-experience-kb-mvp
node bin/kb.mjs init
node bin/kb.mjs add --title "示例：长路径要开长路径支持" --domain 工具/Windows --body "超过 260 字符会失败。"
node bin/kb.mjs search 长路径
node bin/kb.mjs serve          # 打开 http://127.0.0.1:7788
```

默认库目录是 `~/local-experience-kb`，不是当前目录；要换位置设 `KB_HOME`。

## 它能做什么

| 能力 | 说明 |
|---|---|
| 存 | 一条知识/经验 = 一个 Markdown 文件，SQLite 只做索引 |
| 查 | 索引摘要 → 按需检索 → 读正文，三层 |
| 记 | 经验有账：用过、成了、复现、补充、人票 |
| 判 | AI 提案必须带理由，人一票决定；推翻保留为反例 |
| 接 | MCP：`POST /mcp`，六个工具（含 kb_read），带连接编号与留痕 |
| 备 | 整库 zip 备份；恢复分增量/覆盖，二次确认 |

写入边界：**主库只能人触发**。`auto` 模式只把 AI 产出放进小经验区；该区可检索、标「未定」、权重低于主库，不等于主库准入。

## 命令

```bash
kb init / add / search / read / list
kb exp add / apply / hit / refine / refute / promote
kb exp propose / proposals / decide
kb backup / backups / restore <zip> [--merge]
kb serve [--port 7788]
```

## 面板

`kb serve` 后打开 `http://127.0.0.1:7788`：

- 知识库：分区树、折叠、详情；
- 经验块：账本与提案入口；
- 索引：矩形树图 + 可拖拽血缘图谱；
- MCP：开关、连接编号、调用留痕；
- 设置：模式、频率、备份与恢复。

## DSH 插件（可选）

DSH 适配器已经独立成库：[dsh-plugin-local-kb](https://github.com/youyang145/dsh-plugin-local-kb)。
七个工具 + 右下角挂件 + 每轮索引注入 + MCP。

```powershell
dsh plugin --profile <profile> add github:youyang145/dsh-plugin-local-kb --ignore-workspace-root-check
```

## 测试

```bash
npm test                   # 66 项库测试（顺序导入，不依赖 test runner 子进程）
node 测试/run-checks.mjs   # 12 项端到端检查（在骨架仓库里）
```

## 验证与边界（2026-12-12）

**真实使用指标：尚未采集。** 比如同一问题 30 天内的重复提问率、反例命中次数、检索零命中率——这些才回答"这套设计有没有用"，现在没有数据。

下面的合成基准只用来划规模边界，**不是有效性证明**，也不跟 Mem0 / Hindsight 的评测分数横比。

### 规模边界

`node scripts/bench-search.mjs`（默认 5000 条；`--count 10000` 可调）。只造索引行，不写文件，测"查索引"的成本：

| 块数 | searchBlocks p95 | consult（含摘要）p95 | 索引文件 |
|---|---|---|---|
| 1,000 | 2.1 ms | 5.7 ms | 1.8 MB |
| 10,000 | 51.4 ms | 94.3 ms | 17.6 MB |

修复前 10k 条时 `consult` 的 p95 是 **955 ms**——瓶颈是索引摘要逐分区回表查，不是检索本身。加了三个覆盖索引（`deleted_at, domain, type` 等）后降到 94 ms。

> 单人小库（1000 条以内）本身不构成瓶颈；10k 只是合成压力参考。

## 文件级深扫（可选）

索引覆盖不到时（零命中、附件/文件类查询、索引缺失），可以走文件级深扫：

```bash
node bin/kb.mjs deep "关键词" --profile balanced
```

- 四方向互助补全 + path/hash 去重 + 预算；
- 输出带 `覆盖 x%｜完整=是/否`，预算用完不会假装扫完；
- 默认不参与 `kb_consult`；`src/search.mjs` 预留了 `auto` 编排接口。

## 与骨架的关系

- 行为是否对齐，看骨架仓库的 [一致性清单](https://github.com/youyang145/local-experience-kb/blob/main/docs/一致性清单.md)；
- 接口契约看 [MCP 工具契约](https://github.com/youyang145/local-experience-kb/blob/main/docs/spec/mcp-tool-contract.md)；
- 用法看 [给 AI 的用法](https://github.com/youyang145/local-experience-kb/blob/main/docs/给AI的用法.md)；
- 三个库怎么分工、改完怎么同步：[联动与同步规矩](https://github.com/youyang145/local-experience-kb/blob/main/docs/联动与同步规矩.md)；
- 作者与 AI 的分工：[人机协作声明](https://github.com/youyang145/local-experience-kb#人机协作声明)。

## 状态与参与

作者高三，平时上课，**周末才有空**，回得慢但都会看。

- 可以提 Issue：bug、想法都行，周末集中看；
- PR 暂时不接：协作流程还没走顺，等我摸熟再开；
- 这是 MVP：接口和字段还会变，升级前先备份。

## 许可

Apache-2.0。设计文档与手稿在骨架仓库，CC BY 4.0。
