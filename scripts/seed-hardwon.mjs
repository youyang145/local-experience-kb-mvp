/**
 * 一次性：写入「只有用过才知道」的高价值知识（本项目实测）。
 * 与通用技术文档不同，这些在 RFC / MDN 里查不到。
 */
import { initHome, layout } from '../src/config.mjs'
import { openDb, upsertBlock } from '../src/db.mjs'
import { buildCandidate } from '../src/capture.mjs'
import { writeBlockFile } from '../src/blocks.mjs'

const home = process.argv[2] ?? process.env.KB_HOME ?? layout().home
const DOMAIN = '工具/DSH'

const blocks = [
  {
    title: 'DSH 只对声明了 peerDependencies 的插件做兼容检查，不声明等于免检',
    summary: '不声明版本范围的插件，DSH 既不拦也不警告；宿主 API 变了只会运行时静默失败。',
    kind: 'troubleshoot',
    tags: 'DSH,插件,兼容性,peerDependencies,升级',
    source: '实测 2026-11-29（DSH 0.2.1-rc.3 → 0.2.2-rc.5）',
    body: [
      '**实测现象（同一个 profile 里两种结果）**',
      '',
      '升级到 0.2.2-rc.5 后跑 `--dump-config`，输出：',
      '',
      '```',
      'skipping profile bundle "dsh-prompt-history": incompatible with dsh 0.2.2-rc.5: requirements {"@deepseek-ai/dsh-client-locale":">=0.1.0-rc.6 <0.2.0", ...}',
      'skipping profile bundle "@michengai/dsh-btw": incompatible with dsh 0.2.2-rc.5: requirements {...}',
      '```',
      '',
      '而本地开发的那个插件**没有任何提示**，正常加载。差别只有一个：它没有声明 `peerDependencies`。',
      '',
      '**机制**',
      '',
      '`requirements` 那段就是插件自己声明在 `package.json` 里的依赖范围。没声明 → 没有可检查的约束 → 直接放行。',
      '',
      '**后果**',
      '',
      '免检不等于兼容。宿主换了签名，DSH 不会拦，插件只会在运行时抛 TypeError 或静默降级（见另一条：可选调用的 `?.` 会把缺失吞掉）。这两个叠加，等于升级后没有任何提示。',
      '',
      '**做法**',
      '',
      '```json',
      '"peerDependencies": { "@deepseek-ai/dsh": ">=0.2.1 <0.3.0" }',
      '```',
      '',
      '这样 0.3 出破坏性变更时，会像上面两个插件一样被提前 skip 并打印豁免命令，而不是等到用户发现功能没了。',
    ].join('\n'),
  },
  {
    title: '验证 DSH 插件有没有加载，用 --dump-config 比启动看界面快得多',
    summary: '一条命令几秒出结果，不用起服务、不占端口，改完 patch 立刻能验。',
    kind: 'howto',
    tags: 'DSH,插件,dump-config,验证,调试',
    source: '实测 2026-11-08 起反复使用',
    body: [
      '改完 `cordis.patch.yml` 或 `package.json` 后，不必重启 DSH 看界面，直接：',
      '',
      '```powershell',
      '$env:DSH_HOME = "$env:APPDATA\\dsh-launcher\\dsh-packs\\<你的pack>"',
      'dsh --profile <你的profile> --dump-config > dump.yml 2> dump.err',
      'echo $LASTEXITCODE',
      '```',
      '',
      '**怎么读结果**',
      '',
      '- 退出码 `0` + `dump.yml` 里能看到 `- id: <你的插件>` → 加载成功；',
      '- 被跳过会打到 **stderr**（不在 dump.yml 里），搜 `skipping profile bundle`；',
      '- 退出码非 0 且 stderr 有 `JSON.parse` / `Unexpected token` → 多半是 profile 的 `package.json` 格式坏了（BOM 是头号嫌疑）。',
      '',
      '**为什么比启动好**',
      '',
      '它走完整的 profile 组装流程（解析 bundles、定位每个包的目录、合并 patch），但不 mount 插件、不占端口、不起服务。改一次跑一次，几秒钟。',
      '',
      '**唯一要注意**：`DSH_HOME` 必须指向 pack 目录，否则它会在默认位置找 profile 然后报「找不到」。',
    ].join('\n'),
  },
  {
    title: '插件 home 换路径后，面板、插件、测试脚本会各指一个库，症状是「面板有一百条、AI 查不到」',
    summary: '同一个知识库有三个入口时，最容易出现「我明明入库了却查不到」。',
    kind: 'troubleshoot',
    tags: '知识库,home,路径,多实例,排查',
    source: '实测 2026-11-08',
    body: [
      '**症状**：双击面板能看到上百条种子数据，但 AI 查库返回「0 块」或完全不同的内容。',
      '',
      '**原因**：库路径有三个独立来源，互不知情：',
      '',
      '1. `启动面板.cmd` 里的 `set KB_HOME=...`（可以是测试库）；',
      '2. `cordis.patch.yml` 里插件的 `config.home`（可以是正式库，或干脆不写、回落到 `~/local-experience-kb`）；',
      '3. 跑测试脚本时命令行传的 `--home` / `$env:KB_HOME`（又可以是第三个）。',
      '',
      '**最快排查**：先问服务「你到底用哪个库」',
      '',
      '```',
      'curl http://127.0.0.1:7788/api/overview',
      '# 返回里有 "home":"C:\\Users\\...\\local-experience-kb"',
      '```',
      '',
      '这个 `home` 才是 AI 实际读的库。拿它跟面板脚本、跟 patch 里的值比，不一致就是问题所在。',
      '',
      '**根治**：只留一个可写来源（比如统一读 `KB_HOME` 环境变量），其余地方都引用它，不要各写各的绝对路径。',
    ].join('\n'),
  },
  {
    title: 'kb_consult 传 limit≥3 会把无关条目混进来，要精度就传 limit=1',
    summary: '精确命中不足 limit 时会走软匹配兜底凑数，返回的条数是被"填满"的。',
    kind: 'troubleshoot',
    tags: 'kb_consult,limit,检索精度,softSearch,兜底',
    source: '实测 2026-11-18（库内 15 条时）',
    body: [
      '**实测**：同一个查询「中文搜不到 分词」',
      '',
      '- `limit: 1` → 只返回 FTS5 分词那条，精确；',
      '- `limit: 3` → 第 1 条还是对的，后面跟 2 条毫不相关的（MAX_PATH、IRI）。',
      '',
      '**原因**：精确检索命中后，若条数不足 `limit`，会再走一轮 `softSearch`（逐 token 模糊匹配）把剩余名额填满。所以「返回 3 条」不代表「有 3 条相关」，只代表「要了 3 条」。',
      '',
      '**怎么用**',
      '',
      '- 要判定「库里到底有没有这条」→ `limit: 1`；',
      '- 要「多找几个角度/灵感」→ 调大，但心里清楚后几条是兜底的。',
      '',
      '**取舍**：`limit: 1` 可能漏掉真正相关的第二条（比如同一主题存了两个角度）。判定有无用 1，收集材料用大值再人工筛。',
    ].join('\n'),
  },
  {
    title: '插件里 ctx.webServer?.register 这类可选调用会把 API 缺失静默吞掉，升级后功能消失也没有日志',
    summary: '宿主去掉某个服务时，?. 让整个注册块直接跳过，不报错、不告警。',
    kind: 'troubleshoot',
    tags: 'DSH,插件,可选调用,降级,静默失败',
    source: '代码审查 2026-11-29（对照 0.2.1 / 0.2.2 的行为）',
    body: [
      '**写法**',
      '',
      '```js',
      'if (ctx.webServer?.register) {',
      '  ctx.webServer.register({ kind: "exact", path: "/dsh-kb/widget.js", handler })',
      '}',
      '```',
      '',
      '这段的本意是「宿主有 webServer 就注册，没有就算了」。问题是「算了」这件事**没有任何痕迹**：',
      '',
      '- 插件加载成功，`--dump-config` 通过，日志干净；',
      '- 但页面右下角的按钮不见了，用户只会觉得「今天怎么没了」。',
      '',
      '**为什么危险**：DSH 升级时如果某个宿主服务改名/移除，这类插件不会报「incompatible」，而是安静地少一条腿。配合「没声明 peerDependencies 就免检」这件事，等于升级后零提示。',
      '',
      '**做法**：把静默跳过改成显式降级',
      '',
      '```js',
      'if (!ctx.webServer?.register) {',
      '  console.warn("[local-kb] webServer 不可用，挂件不会出现")',
      '} else {',
      '  ctx.webServer.register({ ... })',
      '}',
      '```',
      '',
      '一条 warn 的成本，换来升级后能立刻从日志看出「哪条腿断了」。',
    ].join('\n'),
  },
  {
    title: 'DSH 的 attachments 目录对 AI 只读，让它把结果写回附件会失败',
    summary: 'attachments/v1/files 下的文件权限是 -r--r--r--，只能投喂、不能回收。',
    kind: 'troubleshoot',
    tags: 'DSH,attachments,只读,写文件,沙箱',
    source: '实测 2026-12-06（让 AI 填答案模板时）',
    body: [
      '**现象**：在 DSH 会话里让 AI「把答案写进附件里的那个模板文件」，它试了几次都失败，最后把结果另存到别的路径，或者干脆把内容打在对话里。',
      '',
      '**原因**：`%APPDATA%\\dsh-launcher\\dsh-packs\\<pack>\\attachments\\v1\\files\\**` 下的文件权限是只读：',
      '',
      '```',
      '-r--r--r--  验收题目.md',
      '```',
      '',
      '这是附件投喂目录，设计上只进不出——DSH 用它把用户选的文件喂给模型，不承担「模型写回」的职责。',
      '',
      '**做法**：给 AI 派「写文件」任务时，目标路径指向**用户可写目录**（项目工作区、临时目录），不要用附件目录。如果它必须读附件，让它「读附件、写到工作区」。',
      '',
      '**判断方法**：`ls -la` 看权限位，没有 `w` 就别指望它能写。',
    ].join('\n'),
  },
]

initHome(home)
const db = openDb(layout(home).db)
console.log('库:', home, '\n分区:', DOMAIN, '\n')

let n = 0
for (const b of blocks) {
  const cand = buildCandidate({ ...b, domain: DOMAIN })
  const abs = writeBlockFile(home, cand)
  upsertBlock(db, { ...cand, path: abs })
  n += 1
  console.log(`${n}. ${cand.id}  ${b.title.slice(0, 40)}`)
}
db.close()
console.log(`\n写入 ${n} 条`)
