/**
 * 本地知识库挂件（宿主半端注入到 DSH Web 页面）。
 *
 * 行为：右下角一枚可拖动的小按钮；点开是一个小弹窗，里面加载 7788 面板。
 * 不抢焦点、不遮输入框；位置记在 localStorage；面板没启动时给提示。
 */
(function () {
  if (window.__dshKbWidgetLoaded) return
  window.__dshKbWidgetLoaded = true

  const BASE = 'http://127.0.0.1:7788'
  const POS_KEY = 'dsh-kb-widget-pos-v1'
  const SIZE = 44

  const style = document.createElement('style')
  style.textContent = `
    .dsh-kb-btn {
      position: fixed; z-index: 2147483000; width: ${SIZE}px; height: ${SIZE}px;
      border-radius: 50%; display: grid; place-items: center;
      background: linear-gradient(160deg, #2b3448, #171c28);
      border: 1px solid #3a4560; color: #cfe0ff;
      box-shadow: 0 8px 24px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.08);
      cursor: grab; user-select: none; font: 600 17px/1 system-ui, sans-serif;
      transition: transform .12s, box-shadow .12s;
    }
    .dsh-kb-btn:hover { transform: translateY(-1px); box-shadow: 0 10px 28px rgba(0,0,0,.55), 0 0 0 3px rgba(110,168,254,.18); }
    .dsh-kb-btn.dragging { cursor: grabbing; transition: none; }
    .dsh-kb-btn .dot { position:absolute; right:5px; top:5px; width:7px; height:7px; border-radius:50%; background:#7ee0c2; box-shadow:0 0 8px rgba(126,224,194,.8); }
    .dsh-kb-panel {
      position: fixed; z-index: 2147483000; width: 920px; height: 620px;
      min-width: 320px; min-height: 220px;
      max-width: calc(100vw - 24px); max-height: calc(100vh - 24px);
      background: #0f1219; border: 1px solid #2a3145; border-radius: 14px;
      box-shadow: 0 24px 60px rgba(0,0,0,.6); overflow: hidden;
      display: none; flex-direction: column;
    }
    .dsh-kb-panel.open { display: flex; }
    .dsh-kb-panel.collapsed { height: 38px !important; width: 280px !important; min-height: 38px; }
    .dsh-kb-panel.collapsed .dsh-kb-body { display: none; }
    .dsh-kb-panel.collapsed .dsh-kb-resize { display: none; }
    .dsh-kb-panel.expanded {
      width: calc(100vw - 32px) !important;
      height: calc(100vh - 32px) !important;
      left: 16px !important;
      top: 16px !important;
      max-width: none; max-height: none;
    }
    .dsh-kb-panel.dragging { transition: none; }
    .dsh-kb-resize {
      position: absolute; right: 0; bottom: 0; width: 18px; height: 18px;
      cursor: nwse-resize; z-index: 5;
      background: linear-gradient(135deg, transparent 48%, #3a4560 48%, #3a4560 56%, transparent 56%);
    }
    .dsh-kb-head {
      display: flex; align-items: center; gap: 8px; padding: 8px 10px;
      border-bottom: 1px solid #2a3145; color: #cfe0ff; font: 600 12px/1 system-ui, sans-serif;
      letter-spacing: .04em; background: #141822;
    }
    .dsh-kb-head .grow { flex: 1; }
    .dsh-kb-head button {
      background: none; border: 0; color: #8b93a7; cursor: pointer;
      font-size: 15px; line-height: 1; padding: 4px 6px; border-radius: 6px;
    }
    .dsh-kb-head button:hover { color: #e7eaf2; background: rgba(255,255,255,.06); }
    .dsh-kb-body { flex: 1; min-height: 0; display: flex; }
    .dsh-kb-frame { flex: 1; width: 100%; height: 100%; border: 0; background: #0b0d12; }
    .dsh-kb-empty { flex: 1; display: grid; place-items: center; color: #8b93a7; font: 12px/1.7 system-ui, sans-serif; text-align: center; padding: 20px; }
    .dsh-kb-empty code { color: #cfe0ff; background: #1a2030; padding: 2px 6px; border-radius: 5px; }
  `
  document.head.appendChild(style)

  const btn = document.createElement('div')
  btn.className = 'dsh-kb-btn'
  btn.title = '本地知识库'
  btn.innerHTML = 'K<span class="dot"></span>'
  document.body.appendChild(btn)

  const panel = document.createElement('div')
  panel.className = 'dsh-kb-panel'
  panel.innerHTML = `
    <div class="dsh-kb-head">
      <span>本地知识库</span><span class="grow"></span>
      <button data-act="collapse" title="收起/展开">—</button>
      <button data-act="expand" title="放大/还原面板">⤢</button>
      <button data-act="close" title="收起">✕</button>
    </div>
    <div class="dsh-kb-body"></div>
    <div class="dsh-kb-resize" title="拖动调整大小"></div>`
  document.body.appendChild(panel)
  const body = panel.querySelector('.dsh-kb-body')

  function loadPos() {
    try {
      const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null')
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return saved
    } catch { /* ignore */ }
    return { x: window.innerWidth - SIZE - 20, y: window.innerHeight - SIZE - 150 }
  }

  function clamp(x, y) {
    return {
      x: Math.max(8, Math.min(x, window.innerWidth - SIZE - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - SIZE - 8)),
    }
  }

  function place(pos) {
    btn.style.left = pos.x + 'px'
    btn.style.top = pos.y + 'px'
  }

  let pos = clamp(loadPos().x, loadPos().y)
  place(pos)

  const PANEL_POS_KEY = 'dsh-kb-panel-pos-v1'
  let panelPos = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PANEL_POS_KEY) || 'null')
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return saved
    } catch { /* ignore */ }
    return null
  })()

  function savePos() {
    try { localStorage.setItem(POS_KEY, JSON.stringify(pos)) } catch { /* ignore */ }
  }

  function clampPanel(x, y) {
    const rect = panel.getBoundingClientRect()
    return {
      x: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)),
    }
  }

  function savePanelPos() {
    if (!panelPos) return
    try { localStorage.setItem(PANEL_POS_KEY, JSON.stringify(panelPos)) } catch { /* ignore */ }
  }

  function placePanel(useSaved = true) {
    const rect = panel.getBoundingClientRect()
    let x
    let y
    if (useSaved && panelPos) {
      ;({ x, y } = clampPanel(panelPos.x, panelPos.y))
    } else {
      x = pos.x - rect.width + SIZE
      y = pos.y - rect.height - 10
      if (y < 8) y = pos.y + SIZE + 10
      x = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))
      y = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))
    }
    panel.style.left = x + 'px'
    panel.style.top = y + 'px'
  }

  function errorHtml(error) {
    return `<div class="dsh-kb-empty">
      面板没启动。<br>在 PowerShell 里跑：<br>
      <code>npm run serve</code><br>
      或双击「启动面板.cmd」。<br>
      <span style="opacity:.6">（${String(error && error.message || error)}）</span>
    </div>`
  }

  async function ensurePanel() {
    try {
      const res = await fetch('/dsh-kb/start', { cache: 'no-store' })
      const data = await res.json()
      if (data?.url) return String(data.url).replace(/\/+$/, '')
    } catch { /* 独立页面测试时没有这条路由，回退到固定地址 */ }
    return BASE
  }

  async function open(blockId) {
    panel.classList.remove('collapsed')
    panel.classList.add('open')
    placePanel()
    const base = await ensurePanel()
    const target = base + '/?embed=1' + (blockId ? '&block=' + encodeURIComponent(blockId) : '')
    const frame = body.querySelector('iframe')
    if (frame) {
      frame.src = target
    } else {
      // 先把 iframe 放进去，别等健康检查——否则服务慢时会一直卡在“连接中”
      body.innerHTML = `<iframe class="dsh-kb-frame" src="${target}" title="本地知识库面板"></iframe>`
    }
    fetch(base + '/api/overview', { mode: 'cors', cache: 'no-store' })
      .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status) })
      .catch((error) => {
        // 只有确认连不上才换成提示
        body.innerHTML = errorHtml(error)
      })
  }

  function close() { panel.classList.remove('open') }

  // 引用链接：拦截新标签行为，直接在当前页的小弹窗里定位到对应块。
  document.addEventListener('click', (event) => {
    const link = event.target?.closest?.('a[href]')
    if (!link) return
    let url
    try { url = new URL(link.getAttribute('href'), location.href) } catch { return }
    const isBlockRoute = url.pathname === '/dsh-kb/block'
    const isPanelLink = url.port === '7788' && url.pathname === '/'
    if (!isBlockRoute && !isPanelLink) return
    const id = url.searchParams.get('id') || url.searchParams.get('block')
    if (!id) return
    event.preventDefault()
    event.stopPropagation()
    open(id)
  }, true)

  window.__dshKbOpenBlock = open

  panel.querySelector('[data-act="close"]').onclick = close
  panel.querySelector('[data-act="collapse"]').onclick = () => {
    panel.classList.remove('expanded')
    panel.classList.toggle('collapsed')
    placePanel()
  }
  panel.querySelector('[data-act="expand"]').onclick = () => {
    panel.classList.remove('collapsed')
    panel.classList.toggle('expanded')
    placePanel()
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close() })

  // 标题栏拖动：按住标题空白处移动，按钮不触发。
  const head = panel.querySelector('.dsh-kb-head')
  let panelDrag = null
  head.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button')) return
    const rect = panel.getBoundingClientRect()
    panelDrag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top }
    panel.classList.add('dragging')
    event.preventDefault()
  })
  window.addEventListener('pointermove', (event) => {
    if (!panelDrag) return
    panelPos = clampPanel(event.clientX - panelDrag.dx, event.clientY - panelDrag.dy)
    panel.style.left = panelPos.x + 'px'
    panel.style.top = panelPos.y + 'px'
  })
  window.addEventListener('pointerup', () => {
    if (!panelDrag) return
    panelDrag = null
    panel.classList.remove('dragging')
    savePanelPos()
  })

  // 右下角显式缩放手柄：iframe 会挡住原生 resize 角，所以用覆盖层。
  const grip = panel.querySelector('.dsh-kb-resize')
  let panelResize = null
  grip.addEventListener('pointerdown', (event) => {
    const rect = panel.getBoundingClientRect()
    panelResize = { w: rect.width, h: rect.height, x: event.clientX, y: event.clientY }
    event.preventDefault()
  })
  window.addEventListener('pointermove', (event) => {
    if (!panelResize) return
    const w = Math.max(320, Math.min(window.innerWidth - 16, panelResize.w + event.clientX - panelResize.x))
    const h = Math.max(220, Math.min(window.innerHeight - 16, panelResize.h + event.clientY - panelResize.y))
    panel.style.width = w + 'px'
    panel.style.height = h + 'px'
  })
  window.addEventListener('pointerup', () => { panelResize = null })

  let drag = null
  let suppressClick = false
  btn.addEventListener('pointerdown', (e) => {
    drag = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: 0 }
    suppressClick = false
    btn.classList.add('dragging')
  })
  window.addEventListener('pointermove', (e) => {
    if (!drag) return
    drag.moved = Math.max(drag.moved, Math.abs(e.clientX - pos.x - drag.dx) + Math.abs(e.clientY - pos.y - drag.dy))
    if (drag.moved > 4) suppressClick = true
    pos = clamp(e.clientX - drag.dx, e.clientY - drag.dy)
    place(pos)
    if (panel.classList.contains('open')) placePanel()
  })
  window.addEventListener('pointerup', () => {
    if (!drag) return
    drag = null
    btn.classList.remove('dragging')
    savePos()
  })
  btn.addEventListener('click', (e) => {
    e.preventDefault()
    if (suppressClick) { suppressClick = false; return }
    if (panel.classList.contains('open')) close()
    else open()
  })

  window.addEventListener('resize', () => {
    pos = clamp(pos.x, pos.y)
    place(pos)
    if (panel.classList.contains('open')) placePanel()
  })
})()




