/**
 * 引用格式：把命中的块变成可点击的本地面板深链。
 *
 * 只在工具返回里给"可复制的来源块"，强制力靠提示 + UI；
 * 不在核心检索逻辑里判断模型到底用了哪条。
 */

export function panelBlockUrl(panelUrl, id) {
  const base = String(panelUrl || 'http://127.0.0.1:7788').replace(/\/+$/, '')
  const key = encodeURIComponent(String(id))
  if (base.endsWith('/dsh-kb/block')) return `${base}?id=${key}`
  return `${base}/?block=${key}`
}

export function citationType(row) {
  if (row?.type !== 'experience') return '知识'
  return row?.status === 'refuted' ? '反例' : '经验'
}

export function citationLine(row, index, panelUrl) {
  const label = citationType(row)
  const id = String(row?.id ?? '')
  const title = String(row?.title ?? id)
  return `[${index}] ${label}｜${title}｜id ${id}｜[打开](${panelBlockUrl(panelUrl, id)})`
}

/**
 * 生成"用到才保留"的来源块；没有行返回空串。
 * @param {Array<object>} rows
 * @param {string} panelUrl
 * @param {{max?:number, heading?:string}} [options]
 */
export function citationFooter(rows, panelUrl, { max = 3, heading = '引用（用到哪条保留哪条，最多 3 条；更多点 K 搜 id）' } = {}) {
  const all = (Array.isArray(rows) ? rows : []).filter((row) => row?.id)
  if (!all.length) return ''
  const picked = all.slice(0, max)
  const extra = all.length - picked.length
  return [
    '',
    heading,
    ...picked.map((row, i) => citationLine(row, i + 1, panelUrl)),
    ...(extra > 0 ? [`（还有 ${extra} 条未列出，点 K 搜关键词）`] : []),
  ].join('\n')
}
