/**
 * 一次性：写入知识库验收用的知识块（数据库设计主题）。
 * 跑完即可删除，不影响库结构。
 *
 *   node scripts/seed-acceptance.mjs [home]
 */
import { initHome, layout } from '../src/config.mjs'
import { openDb, upsertBlock } from '../src/db.mjs'
import { buildCandidate } from '../src/capture.mjs'
import { writeBlockFile } from '../src/blocks.mjs'

const home = process.argv[2] ?? process.env.KB_HOME ?? layout().home
const DOMAIN = '测试/验收'

const blocks = [
  {
    title: '本项目 SQLite 表名规范：单数 + snake_case，索引名 idx_<表>_<列>',
    summary: '项目内部约定：表名一律单数，禁止复数；索引命名固定前缀 idx_。',
    kind: 'concept',
    tags: 'SQLite,命名规范,表名,索引',
    source: '项目内部约定（非公开标准）',
    body: [
      '本项目所有 SQLite 表名遵循两条硬规则：',
      '',
      '1. **一律单数形式**，禁止复数。例如存知识块的表叫 `block`，不叫 `blocks`；存会话的表叫 `session`，不叫 `sessions`。',
      '2. **snake_case**，单词之间用下划线，不允许驼峰、不允许连字符。',
      '',
      '索引命名固定为 `idx_<表名>_<列名>`，多列索引依次连接，例如 `idx_block_domain_created`。唯一索引前缀用 `uq_`，全文检索虚拟表统一 `_fts` 后缀。',
      '',
      '这条是为了让 `sqlite_master` 里的对象一眼看出归属，也避免大小写敏感平台上出现 Block / block 两种写法。',
    ].join('\n'),
  },
  {
    title: 'SQLite 的 WAL 模式不能用于网络文件系统（NFS/SMB）',
    summary: 'WAL 依赖共享内存和可靠的文件锁，网络盘上锁语义不完整，会导致数据库损坏。',
    kind: 'troubleshoot',
    tags: 'SQLite,WAL,NFS,文件锁',
    source: 'https://www.sqlite.org/wal.html',
    body: [
      'SQLite 官方文档指出：WAL 模式要求所有使用数据库的进程必须在**同一台主机**上，因为 WAL 依赖 `-shm` 共享内存文件来协调读写位置。',
      '',
      '网络文件系统（NFS、SMB/CIFS）直接破坏这个前提：',
      '',
      '1. `-shm` 是共享内存映射文件，跨主机无法共享；',
      '2. 网络盘的 POSIX 文件锁实现常有缺陷，官方 howtocorrupt 页面专门列了「文件系统锁实现有问题」这类损坏原因。',
      '',
      '结论：共享盘上应退回 rollback journal 模式（`PRAGMA journal_mode=DELETE`），或不要让多进程经网络访问同一个库。',
    ].join('\n'),
  },
  {
    title: '本库的 WAL checkpoint 策略：超过 1500 页才手动 TRUNCATE（默认是 1000）',
    summary: '把阈值从 SQLite 默认的 1000 页调到 1500 页，且只手动 TRUNCATE，不开自动 checkpoint。',
    kind: 'concept',
    tags: 'SQLite,WAL,checkpoint,阈值',
    source: '项目内部约定（非公开标准）',
    body: [
      '本库的 `index.db` 使用 WAL 模式，但**不做自动 checkpoint**。策略：',
      '',
      '- 每次写入后不调用 `PRAGMA wal_checkpoint`，让 WAL 自然增长；',
      '- 当 `index.db-wal` 超过 **1500 页**（按 4096 字节页大小约 6 MB）时，手动执行 `PRAGMA wal_checkpoint(TRUNCATE)`；',
      '- 用 `TRUNCATE` 而不是 `PASSIVE`，让 WAL 文件被截断回零，而不是只做 checkpoint 但保留文件。',
      '',
      '理由：频繁 checkpoint 会打断批量写入，checkpoint 本身是同步的、会短暂加锁。批量导入时推到末尾，吞吐高一些。',
      '',
      '代价：WAL 会持续增长，备份时直接拷主库会漏掉未合并数据，所以必须走 backup API 或 VACUUM INTO。',
    ].join('\n'),
  },
  {
    title: 'SQLite 的 INTEGER PRIMARY KEY DESC 不是 rowid 别名',
    summary: '只有不带 DESC 的 INTEGER PRIMARY KEY 才是 rowid 别名，加了 DESC 就退化成普通唯一索引。',
    kind: 'concept',
    tags: 'SQLite,rowid,主键,索引',
    source: 'https://www.sqlite.org/lang_createtable.html#rowid',
    body: [
      'SQLite 有个容易略过的例外：',
      '',
      '- `id INTEGER PRIMARY KEY` —— 是 rowid 的**别名**，`SELECT rowid` 与 `SELECT id` 返回同一个值；',
      '- `id INTEGER PRIMARY KEY DESC` —— **不是** rowid 别名。加了 `DESC` 后被当作普通列 + 唯一索引，`id` 与 `rowid` 是两个独立列。',
      '',
      '后果：声明成 `INTEGER PRIMARY KEY DESC` 时，插入不指定 id 会得到 NULL 而不是自动 rowid，`WHERE id = ?` 也走独立索引而不是 rowid 查找。',
      '',
      '判断方法：建表后 `SELECT rowid, id FROM t`，看两列是否相等。',
    ].join('\n'),
  },
  {
    title: '本库中文检索方案：入库和查询两侧都按 bigram 切分后交给 unicode61',
    summary: '连续汉字按两字一组切分，写入与查询共用同一份实现，避免切法漂移。',
    kind: 'concept',
    tags: 'FTS5,中文分词,bigram,unicode61',
    source: '项目内部约定（非公开标准）',
    body: [
      '本库全文检索用 FTS5 + `unicode61` 分词器。因为 unicode61 会把整段连续汉字当成一个 token，所以入库和查询两侧都先做一次 bigram 切分：',
      '',
      '- 连续汉字段按 **2 字**一组滑动切分，例如「混合检索」→「混合 合检 检索」；',
      '- 英文与数字保持整词并转小写；',
      '- 标点、空白、符号全部当分隔符丢弃。',
      '',
      '切分后的字符串用空格连接再喂给 unicode61。关键是**写入侧和查询侧调用同一份函数**，否则索引是 bigram、查询用整词，就会出现「明明有这条却搜不到」。',
      '',
      '不做单字切分：单字让索引膨胀且召回噪声大，两字词是中文最常见的查询单位。',
      '',
      '注意 FTS 表存的是切分后文本，返回用户时要 JOIN 回原始内容，否则展示一堆碎词。',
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
  console.log(`${n}. ${cand.id}  ${b.title.slice(0, 36)}`)
}
db.close()
console.log(`\n写入 ${n} 条`)
