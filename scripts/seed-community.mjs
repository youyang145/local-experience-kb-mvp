/**
 * 一次性：写入社区沉淀的工程实践知识（金额精度 / 时间时区 / 深分页 / 大整数）。
 * 选材标准：有权威来源、细节上容易被含糊带过、踩了代价大。
 */
import { initHome, layout } from '../src/config.mjs'
import { openDb, upsertBlock } from '../src/db.mjs'
import { buildCandidate } from '../src/capture.mjs'
import { writeBlockFile } from '../src/blocks.mjs'

const home = process.argv[2] ?? process.env.KB_HOME ?? layout().home

const blocks = [
  {
    domain: '实践/数据建模',
    title: '金额字段到底用什么类型存：float 错在哪，整数分和 DECIMAL 怎么选',
    summary: 'float/double 无法精确表示 0.1 这类十进制小数；金额用整数最小单位或 DECIMAL，舍入规则必须显式写死。',
    kind: 'concept',
    tags: '金额,浮点数,Decimal,精度,IEEE754,舍入',
    source: 'https://github.com/mutouren7/Effective-Java-3rd-edition-Chinese-English-bilingual （Effective Java Item 60）；https://bbs.huaweicloud.cn/blogs/490968',
    body: [
      '**根因**：float/double 是 IEEE 754 二进制浮点，人类货币是十进制。0.1 在二进制里是无限循环小数，必须截断存储。单次看不出，一旦累加、折扣、分摊就会放大。',
      '',
      '```',
      '0.1 + 0.2 = 0.30000000000000004',
      '1.03 - 0.42 = 0.6100000000000001',
      '```',
      '',
      'Joshua Bloch 在 Effective Java Item 60 给了一个更狠的例子：用 double 算「1 美元买 10/20/30…美分的糖」，程序算出能买 3 颗、剩 0.3999…，正确答案是 4 颗、剩 0。**连"买几颗"这种整数判断都会被浮点算错**。',
      '',
      '**两种正确做法**',
      '',
      '| 做法 | 适合 | 注意 |',
      '|---|---|---|',
      '| 整数存最小单位（分/厘） | 金额运算频繁、要极致性能 | 全程保持同一单位，最后一步才转显示；汇率换算注意先乘后除 |',
      '| DECIMAL / BigDecimal / Python Decimal | 需要小数参与计算、要控制舍入 | **一定要从字符串构造**，new BigDecimal(0.1) 会把浮点误差带进来 |',
      '',
      '**三个容易漏的点**',
      '',
      '1. **舍入规则要显式指定**：四舍五入 vs 银行家舍入（round half to even），不同行业法规要求不同，不要依赖语言默认。',
      '2. **分账尾差要有归属规则**：100 元按 3 人平分是 33.33×3=99.99，差的那 1 分给谁必须定死，否则加起来不等于总额。',
      '3. **数据库用了 DECIMAL，代码里却用 double 运算**——等于白改。存储层和运算层要同时管。',
      '',
      '**已经用浮点存了的历史数据**：先加对账监控把差异暴露出来，再定迁移方案，别直接改大表类型。',
    ].join('\n'),
  },
  {
    domain: '实践/数据建模',
    title: 'JSON 返回长整型 ID，前端拿到就是错的：JS 的 Number 只安全到 2^53-1',
    summary: '订单号、雪花 ID 这类超过 16 位整数的值，用 JSON 数字传会在前端静默丢精度。',
    kind: 'troubleshoot',
    tags: 'JSON,大整数,精度,JavaScript,Number,ID',
    source: 'https://www.renrendaima.com/article/25988.html （会议共识 + JS 规范 Number.MAX_SAFE_INTEGER 部分）',
    body: [
      '**现象**：后端返回 `{"orderId": 1234567890123456789}`，前端打印出来变成 `1234567890123456800`，末两位被抹平。不发散、不报错，**静默错误**。',
      '',
      '**原因**：JSON 规范里数字是无限精度的十进制字面量，但 JavaScript 的 `Number` 是 IEEE 754 双精度，能精确表示的最大整数是 `Number.MAX_SAFE_INTEGER = 9007199254740991`（2^53-1，16 位）。超过这个值，JSON.parse 就已经丢精度了，不是显示问题。',
      '',
      '**为什么金额场景经常撞上**：金额用「整数分」存时，大额订单的分数值很容易突破 16 位。比如 1 亿元的分数是 `10000000000`（11 位，安全），但加上毫单位或高精度汇率后就不一定了。',
      '',
      '**做法（任选）**',
      '',
      '1. 长整型 ID / 金额一律以**字符串**返回（`"1234567890123456789"`）；',
      '2. 或者用定点小数字符串（`"12345.67"`）；',
      '3. 前端用 BigInt 或专门的 decimal 库解析，但前提是后端先按字符串发。',
      '',
      '**判据**：任何可能超过 15 位整数的字段，默认按字符串处理。宁可多一次类型转换，不要一次静默截断。',
    ].join('\n'),
  },
  {
    domain: '实践/时间',
    title: '时间该存 UTC 还是本地时间：时刻和重复规则要分成两类存',
    summary: '「全部存 UTC」是常见但错误的简化；周期性规则必须存本地时间 + IANA 时区名。',
    kind: 'concept',
    tags: '时区,UTC,DST,夏令时,IANA,时间戳',
    source: 'https://muneebdev.com/?p=3083/ ；https://converttime.com/en/blog/dst-software-bugs',
    body: [
      '大部分文章只说「全存 UTC，展示时再转本地」，这句话**对一半**。按语义分两类：',
      '',
      '| 类型 | 例子 | 怎么存 | 为什么 |',
      '|---|---|---|---|',
      '| **时刻**（exact moment） | 下单时间、日志、提醒触发点、审计记录 | **UTC** | 它是绝对时间点，不依赖时区规则 |',
      '| **重复规则**（recurring rule） | 营业时间 9:00-18:00、每周一例会、节假日 | **本地时间 + IANA 时区名** | 它的语义是"当地挂钟时间"，DST 变化时应该跟着变 |',
      '',
      '**为什么规则不能存 UTC**：把「每天 9:00 开门」存成 `01:00 UTC`，看起来没问题。但该地区进入夏令时后，当地 9:00 对应 UTC 变了一个小时，而你的存储值没变——门店会在 8:00 或 10:00 开门。',
      '',
      '**为什么偏移量（UTC+8）也不够**：偏移量是死数字，不能表达 DST。澳大利亚悉尼夏令时是 UTC+11，冬令时 UTC+10，写死 `+10` 半年就错。',
      '',
      '**正确做法**：',
      '',
      '- 存 `Asia/Shanghai`、`Australia/Sydney` 这类 **IANA 时区名**，让时区数据库按日期解析出偏移；',
      '- 业务逻辑在该实体的时区里计算，存的时刻再统一转 UTC 落库；',
      '- 定时任务要么全部用 UTC + 明确说明，要么用本地时区并接受 DST 当天会跳过/重复一次（这是设计取舍，不是 bug）。',
      '',
      '**多租户系统特别注意**：时区是**租户级属性**，不是服务器级。服务器在哪不该决定客户的营业规则。',
    ].join('\n'),
  },
  {
    domain: '实践/时间',
    title: '夏令时会让定时任务"少跑一次"或"跑两次"，以及另外三类必踩的坑',
    summary: 'DST 制造四类 bug：缺失小时、重复小时、规则硬编码、把本地时间当存储。',
    kind: 'troubleshoot',
    tags: 'DST,夏令时,定时任务,cron,时区bug',
    source: 'https://converttime.com/en/blog/dst-software-bugs',
    body: [
      '夏令时每年两次切换，制造四类固定模式的 bug，历史上造成过多次真实事故（Apple 闹钟提前一小时、Azure 计划任务偏移、多个电商促销时间错乱）。',
      '',
      '**1. 缺失小时（spring forward）**',
      '当地时间会跳过 02:00–03:00 这一小时。设在这段的 cron `02:30` 那天**不会执行**。',
      '',
      '**2. 重复小时（fall back）**',
      '01:00–02:00 会经历两次。设在这段的定时任务可能**执行两次**，导致重复扣款、重复通知。',
      '',
      '**3. 规则硬编码**',
      '写死「3 月第二个周日开始夏令时」，一旦国家改规则（如美国 2007 年延长 4 周）就错，直到重新编译。应该依赖系统的 tzdata。',
      '',
      '**4. 拿本地时间当存储**',
      '存 `timestamp without time zone` 而语义是本地挂钟时间，跨 DST 比较两个时间间隔会差一小时。经典表现：「加一天」不等于「加 86400 秒」。',
      '',
      '**通用对策**',
      '',
      '- 时间计算不要用 `+ 24*3600`，用库里能识别时区的日期运算（`add(1, "day")`）；',
      '- 定时任务定在 UTC 或避开 00:00–03:00 这个危险窗口；',
      '- 测试用例里显式覆盖 spring forward 和 fall back 的两天——多数团队的 CI 从来没测过这两小时；',
      '- 生产机的 tzdata 要随系统更新，过期的时区库是隐性 bug 源。',
    ].join('\n'),
  },
  {
    domain: '实践/性能',
    title: '分页翻到后面越来越慢，加索引也没用：OFFSET 的代价是"读出来再丢掉"',
    summary: 'LIMIT 100000,20 会真的扫 100000 行再丢弃；索引只能减少每行成本，减不了要丢的行数。',
    kind: 'troubleshoot',
    tags: '分页,OFFSET,keyset,游标,深分页,性能',
    source: 'https://bbs.huaweicloud.cn/blogs/526038 ；https://apifox.com/apiskills/cursor-vs-offset-pagination；Markus Winand《Use The Index, Luke》no-offset 章节',
    body: [
      '**现象**：后台列表第 1 页 50ms，翻到第 5000 页要 3 秒，最后超时。第一反应是「索引没建」，加了索引几乎没变化。',
      '',
      '**原因**：`LIMIT 100000, 20` 的语义是「数够 100000 行，再取 20 行」。数据库没有「第 100001 行在哪」的坐标，只能从头顺着索引一行行走，读出来再丢掉。代价随深度线性增长。',
      '',
      '**为什么加索引不管用**：索引优化的是「每行读多少」，救不了「要丢多少行」。唯一能缓解的是**覆盖索引**（查询的列全在索引里，不用回表），但业务一 `SELECT *` 就没了。',
      '',
      '**还有一笔隐形开销**：列表页通常要显示总数，`SELECT COUNT(*)` 也是全扫。深分页场景下这个 count 常常比数据查询本身还贵，而且每次翻页都重复执行。',
      '',
      '**三种替代**',
      '',
      '| 方案 | 写法 | 适用 |',
      '|---|---|---|',
      '| **keyset / 游标**（推荐） | `WHERE (created_at, id) < (:last_created_at, :last_id) ORDER BY created_at DESC, id DESC LIMIT 20` | 信息流、日志、"加载更多"；不能跳页 |',
      '| 延迟关联 | 先用覆盖索引查出 20 个主键，再用主键回表取整行 | 必须保留页码、又要 `SELECT *` |',
      '| 范围定位 | 让用户按时间/ID 范围筛，绕开页码 | 后台管理 |',
      '',
      '**keyset 的两个必踩坑**：',
      '1. **排序键必须唯一**。只按 `created_at` 排，同一秒的多条记录会漏或重复；必须补 `id` 做次级排序，游标也要带上两列。',
      '2. **不能跳页**。用户点「第 500 页」这种需求，keyset 做不到，要么改交互，要么接受深分页慢。',
    ].join('\n'),
  },
]

initHome(home)
const db = openDb(layout(home).db)
console.log('库:', home, '\n')

let n = 0
for (const b of blocks) {
  const cand = buildCandidate(b)
  const abs = writeBlockFile(home, cand)
  upsertBlock(db, { ...cand, path: abs })
  n += 1
  console.log(`${n}. [${b.domain}] ${cand.id}  ${b.title.slice(0, 34)}`)
}
db.close()
console.log(`\n写入 ${n} 条`)
