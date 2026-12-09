// Tin nhắn khách hàng: chat trực tiếp với khách từ trang khách ("Hỏi shop"). Nhiều khách cùng lúc, kiểu Messenger / Zalo.
import { html, useState, useEffect, useRef, useMemo, app, sb, q, rpc, vnd, fmtDate, initials, toast, imageServer, uploadChatImage } from '../lib.js'
import { StaffPushBar, clearChatNotice } from '../push.js'

const pad = (n) => String(n).padStart(2, '0')
const hm = (ms) => { const d = new Date(Number(ms)); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
const sameDay = (a, b) => new Date(Number(a)).toDateString() === new Date(Number(b)).toDateString()
function stamp(ms) {
  if (sameDay(ms, Date.now())) return hm(ms)
  if (sameDay(ms, Date.now() - 86400000)) return 'Hôm qua ' + hm(ms)
  return hm(ms) + ' ' + fmtDate(ms)
}
function ago(ms) {
  const m = Math.floor((Date.now() - ms) / 60000)
  if (m < 1) return 'vừa xong'
  if (m < 60) return m + ' phút'
  if (sameDay(ms, Date.now())) return hm(ms)
  const d = Math.floor(m / 1440)
  return d < 7 ? (d || 1) + ' ngày' : fmtDate(ms).slice(0, 5)
}
const norm = (s) => String(s || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '')
const QUICK = ['Dạ shop chào bạn ạ, bạn cần shop tư vấn gì ạ?', 'Dạ sản phẩm này shop còn hàng ạ', 'Dạ shop đã giữ hàng cho bạn rồi ạ', 'Dạ bạn đợi shop kiểm tra chút nhé', 'Cảm ơn bạn nhiều ạ ❤️']

// ---------- Theo dõi tin mới toàn web quản lý: số chưa đọc (chấm đỏ ở menu) + tiếng "ting" ----------
const W = { unread: {}, openThread: null, started: false }
const subs = new Set()
const notify = () => subs.forEach((f) => f())
export const chatUnreadTotal = () => Object.values(W.unread).reduce((s, n) => s + (n || 0), 0)
export function useChatUnread() {
  const [, set] = useState(0)
  useEffect(() => { const f = () => set((x) => x + 1); subs.add(f); return () => subs.delete(f) }, [])
  return chatUnreadTotal()
}
let audio = null
function unlock() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state !== 'running') audio.resume() } catch { /* bỏ qua */ } }
function ding() {
  try {
    if (!audio) return
    if (audio.state !== 'running') audio.resume()
    const t = audio.currentTime
    ;[[880, 0], [1320, 0.12]].forEach(([f, d]) => {
      const o = audio.createOscillator(), g = audio.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35)
      o.connect(g).connect(audio.destination); o.start(t + d); o.stop(t + d + 0.4)
    })
  } catch { /* bỏ qua */ }
  try { navigator.vibrate?.([60, 40, 60]) } catch { /* bỏ qua */ }
}
const baseTitle = document.title
function setTitle() { const n = chatUnreadTotal(); document.title = (n ? `(${n}) ` : '') + baseTitle }

export async function startChatWatch() {
  if (W.started) return
  W.started = true
  ;['pointerdown', 'keydown', 'touchend'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }))
  const load = async () => {
    try {
      const rows = await q(sb.from('chat_threads').select('id, unread_shop').gt('unread_shop', 0))
      W.unread = Object.fromEntries((rows || []).map((r) => [r.id, r.unread_shop])); notify(); setTitle()
    } catch { /* chưa chạy SQL chat: bỏ qua */ }
  }
  await load()
  sb.channel('chat-watch-' + Math.random().toString(36).slice(2))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_threads' }, (p) => {
      if (p.new?.id) { W.unread[p.new.id] = p.new.unread_shop || 0; notify(); setTitle() }
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p) => {
      if (p.new?.sender !== 'customer') return
      const looking = W.openThread === p.new.thread_id && document.visibilityState === 'visible'
      if (!looking) ding()
    })
    .subscribe()
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load() })
}

function Avatar({ name, size = 44 }) {
  return html`<div class="ct-ava" style=${`width:${size}px;height:${size}px;font-size:${Math.round(size / 2.8)}px`}>${initials(name || 'K')}</div>`
}

function ProductBubble({ p }) {
  return html`<a class="ct-prod" href=${'#/products'} title="Sản phẩm khách hỏi">
    ${p.image_url ? html`<img src=${p.image_url} alt="" loading="lazy" />` : html`<div class="ct-prod-ph">💄</div>`}
    <div class="grow"><div class="ct-prod-name">${p.name}</div>${p.price > 0 && html`<div class="pri bold small">${vnd(p.price)}</div>`}</div>
  </a>`
}

function Lightbox({ url, onClose }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  return html`<div class="ct-zoom" onClick=${onClose}>
    <img src=${url} alt="Ảnh" onClick=${(e) => e.stopPropagation()} />
    <a class="ct-zoom-btn" style="right:66px" href=${url} target="_blank" rel="noopener" onClick=${(e) => e.stopPropagation()} title="Mở ảnh gốc">⤢</a>
    <button class="ct-zoom-btn" aria-label="Đóng" onClick=${onClose}>✕</button>
  </div>`
}

function Conversation({ thread, onBack, onRead }) {
  const [msgs, setMsgs] = useState(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef(null)
  const inputRef = useRef(null)
  const stick = useRef(true)
  const id = thread.id

  const scrollDown = (smooth) => requestAnimationFrame(() => { const el = listRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }) })
  const add = (m) => setMsgs((xs) => (xs || []).some((x) => x.id === m.id) ? xs : [...(xs || []), m].sort((a, b) => a.id - b.id))
  const markRead = () => {
    if (document.visibilityState !== 'visible') return
    W.unread[id] = 0; notify(); setTitle(); onRead?.(id)
    rpc('chat_mark_read', { p_thread: id }).catch(() => {})
    clearChatNotice(id)
  }

  useEffect(() => {
    let alive = true
    W.openThread = id
    setMsgs(null); setText('')
    const load = async () => {
      try {
        const rows = await q(sb.from('chat_messages').select('*').eq('thread_id', id).order('id', { ascending: false }).limit(300))
        if (!alive) return
        setMsgs((rows || []).reverse()); stick.current = true; scrollDown(false); markRead()
      } catch (e) { toast(e.message, true) }
    }
    load()
    const ch = sb.channel('chat-thread-' + id + '-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: 'thread_id=eq.' + id }, (p) => {
        add(p.new)
        if (p.new.sender === 'customer') markRead()
        if (stick.current || p.new.sender === 'shop') scrollDown(true)
      })
      .subscribe()
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    if (matchMedia('(pointer: fine)').matches) setTimeout(() => inputRef.current?.focus(), 50)
    return () => { alive = false; if (W.openThread === id) W.openThread = null; sb.removeChannel(ch); document.removeEventListener('visibilitychange', onVis) }
  }, [id])

  // Điện thoại: bàn phím bật lên thì khung chat co theo phần màn hình còn thấy (iPhone)
  const boxRef = useRef(null)
  useEffect(() => {
    const vv = window.visualViewport
    const box = boxRef.current?.closest('.ct-main')
    if (!vv || !box) return
    const f = () => {
      if (innerWidth <= 860) { box.style.height = vv.height + 'px'; box.style.top = vv.offsetTop + 'px'; box.style.bottom = 'auto' }
      else { box.style.height = ''; box.style.top = ''; box.style.bottom = '' }
      if (stick.current) scrollDown(false)
    }
    f()
    vv.addEventListener('resize', f); vv.addEventListener('scroll', f)
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); box.style.height = ''; box.style.top = ''; box.style.bottom = '' }
  }, [])


  const [pending, setPending] = useState([])   // ảnh đang gửi
  const [zoom, setZoom] = useState(null)
  const canImg = !!imageServer()
  const [drafts, setDrafts] = useState([])     // ảnh đã chọn, chờ bấm Gửi
  // Gửi: ảnh đang chờ (nếu có) + chữ. Mỗi ảnh một tin, chữ đi kèm ảnh cuối.
  async function send(body = text) {
    const b = body.trim()
    const imgs = drafts
    if ((!b && !imgs.length) || sending) return
    setSending(true)
    const keepText = text
    setText(''); setDrafts([]); if (inputRef.current) inputRef.current.style.height = ''
    stick.current = true
    const failed = []
    try {
      if (!imgs.length) add(await rpc('chat_reply', { p_thread: id, p_body: b }))
      else {
        setPending(imgs.map((d, i) => ({ ...d, caption: i === imgs.length - 1 ? b : '' }))); scrollDown(true)
        for (let i = 0; i < imgs.length; i++) {
          const d = imgs[i]
          try {
            const url = await uploadChatImage(d.file)
            add(await rpc('chat_reply', { p_thread: id, p_body: i === imgs.length - 1 ? b : '', p_image: url }))
            URL.revokeObjectURL(d.preview)
          } catch (e) { failed.push(d); toast(e.message, true) }
          setPending((xs) => xs.filter((x) => x.key !== d.key)); scrollDown(true)
        }
      }
      if (failed.length) { setDrafts(failed); setText(keepText) }
    } catch (e) { toast(e.message, true); setDrafts(imgs); setText(keepText) } finally {
      setPending([]); setSending(false); scrollDown(true); inputRef.current?.focus()
    }
  }
  function addDrafts(files) {
    const fs = [...(files || [])].filter((x) => x.type?.startsWith('image/'))
    if (!fs.length) return
    setDrafts((xs) => {
      const room = 6 - xs.length
      if (fs.length > room) toast('Mỗi lần gửi tối đa 6 ảnh', true)
      return [...xs, ...fs.slice(0, Math.max(0, room)).map((file) => ({ key: Math.random().toString(36).slice(2), file, preview: URL.createObjectURL(file) }))]
    })
    setTimeout(() => inputRef.current?.focus(), 50)
  }
  const dropDraft = (k) => setDrafts((xs) => xs.filter((x) => { if (x.key === k) URL.revokeObjectURL(x.preview); return x.key !== k }))
  const onPaste = (e) => {
    const fs = [...(e.clipboardData?.files || [])].filter((x) => x.type.startsWith('image/'))
    if (fs.length) { e.preventDefault(); canImg ? addDrafts(fs) : toast('Chưa cấu hình máy chủ ảnh R2 (Cài đặt) nên chưa gửi ảnh được', true) }
  }
  const onImgLoad = () => { if (stick.current) scrollDown(false) }
  const onKey = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send() } }
  const grow = (e) => { const el = e.target; setText(el.value); el.style.height = ''; el.style.height = Math.min(140, el.scrollHeight) + 'px' }
  const onScroll = () => { const el = listRef.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }
  const lastIsShop = !!msgs?.length && msgs[msgs.length - 1].sender === 'shop'
  // Trợ lý ảo: tạm dừng / bật lại ở cuộc trò chuyện này
  const [paused, setPaused] = useState(thread.bot_paused_until || null)
  useEffect(() => setPaused(thread.bot_paused_until || null), [id, thread.bot_paused_until])
  const botOn = !!app.settings.ai_bot?.enabled
  const isPaused = paused && paused > Date.now()
  async function toggleBot() {
    try { setPaused(await rpc('ai_thread_pause', { p_thread: id, p_hours: isPaused ? 0 : 24 * 30 })); toast(isPaused ? 'Trợ lý ảo trả lời lại khách này' : 'Trợ lý ảo ngừng trả lời khách này') }
    catch (e) { toast(e.message, true) }
  }
  const seen = lastIsShop && thread.customer_read_at && thread.customer_read_at >= msgs[msgs.length - 1].created_at

  return html`<div class="ct-conv" ref=${boxRef}>
    <div class="ct-conv-head">
      <button class="ghost sm ct-back" onClick=${onBack} aria-label="Quay lại">‹</button>
      <${Avatar} name=${thread.name} size=${38} />
      <div class="grow"><div class="bold">${thread.name || 'Khách'}</div>
        <div class="small muted">${thread.phone}${thread.customer_id ? '' : ' · chưa xác minh tại shop'}</div></div>
      ${botOn && html`<button class="ghost sm" title=${isPaused ? 'Trợ lý đang dừng đến ' + stamp(paused) : 'Trợ lý ảo đang trả lời khách này'} onClick=${toggleBot}>${isPaused ? '🤖 Bật lại trợ lý' : '🤖 Dừng trợ lý'}</button>`}
      ${thread.phone && html`<a class="btn-link soft" href=${'tel:' + thread.phone.replace(/\D/g, '')}>📞 Gọi</a>`}
    </div>
    <div class="ct-msgs" ref=${listRef} onScroll=${onScroll}>
      ${!msgs ? html`<div class="muted center" style="margin:auto">Đang tải...</div>`
        : !msgs.length ? html`<div class="muted center" style="margin:auto">Chưa có tin nhắn</div>`
        : msgs.map((m, i) => {
            const prev = msgs[i - 1], next = msgs[i + 1]
            const gap = !prev || m.created_at - prev.created_at > 30 * 60000 || !sameDay(m.created_at, prev.created_at)
            const mine = m.sender === 'shop'
            const first = gap || prev.sender !== m.sender || prev.staff_name !== m.staff_name
            const last = !next || next.sender !== m.sender || next.created_at - m.created_at > 30 * 60000
            return html`<div key=${m.id}>
              ${gap && html`<div class="ct-time">${stamp(m.created_at)}</div>`}
              ${mine && first && m.staff_name && html`<div class="ct-who me">${m.bot ? '🤖 ' : ''}${m.staff_name}</div>`}
              <div class=${'ct-row' + (mine ? ' me' : '') + (last ? ' last' : '')}>
                <div class=${'ct-bub' + (m.image_url && !m.body && !m.product ? ' img-only' : '')} title=${stamp(m.created_at)}>
                  ${m.product && html`<${ProductBubble} p=${m.product} />`}
                  ${m.image_url && html`<button class="ct-img" onClick=${() => setZoom(m.image_url)}><img src=${m.image_url} alt="Ảnh" loading="lazy" onLoad=${onImgLoad} /></button>`}
                  ${m.body && html`<div class="ct-text">${m.body}</div>`}
                </div>
              </div>
            </div>`
          })}
      ${pending.map((p) => html`<div key=${p.key} class="ct-row me last"><div class=${'ct-bub' + (p.caption ? '' : ' img-only')}><div class="ct-img sending"><img src=${p.preview} alt="" onLoad=${onImgLoad} /></div>${p.caption && html`<div class="ct-text">${p.caption}</div>`}</div></div>`)}
      ${lastIsShop && !pending.length && html`<div class="ct-seen">${seen ? 'Khách đã xem' : 'Đã gửi'}</div>`}
    </div>
    <div class="ct-foot">
      <div class="ct-quick">${QUICK.map((t) => html`<button type="button" onClick=${() => send(t)} disabled=${sending}>${t}</button>`)}</div>
      ${drafts.length > 0 && html`<div class="ct-drafts">
        ${drafts.map((d) => html`<div key=${d.key} class="ct-draft"><img src=${d.preview} alt="" /><button type="button" aria-label="Bỏ ảnh" onClick=${() => dropDraft(d.key)}>✕</button></div>`)}
        ${drafts.length < 6 && html`<label class="ct-draft add" title="Thêm ảnh">+<input type="file" accept="image/*" multiple hidden onChange=${(e) => { addDrafts(e.target.files); e.target.value = '' }} /></label>`}
      </div>`}
      <div class="ct-compose">
        ${canImg && html`<label class="ct-pick" title="Gửi ảnh (hoặc dán ảnh bằng Ctrl+V)">🖼️<input type="file" accept="image/*" multiple hidden onChange=${(e) => { addDrafts(e.target.files); e.target.value = '' }} /></label>`}
        <textarea ref=${inputRef} rows="1" placeholder=${drafts.length ? 'Thêm lời nhắn cho ảnh...' : 'Nhập tin nhắn trả lời khách...'} value=${text} onInput=${grow} onKeyDown=${onKey} onPaste=${onPaste} maxlength="2000"></textarea>
        <button class="ct-send" disabled=${sending || (!text.trim() && !drafts.length)} onClick=${() => send()} aria-label="Gửi">➤</button>
      </div>
    </div>
    ${zoom && html`<${Lightbox} url=${zoom} onClose=${() => setZoom(null)} />`}
  </div>`
}

export function Chat({ params = [] }) {
  const openId = Number(params[0]) || null
  const [threads, setThreads] = useState(null)
  const [err, setErr] = useState('')
  const [search, setSearch] = useState('')
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [contacts, setContacts] = useState([])     // khách đã đăng ký app
  const [more, setMore] = useState(100)
  useChatUnread()

  async function load() {
    try { setThreads(await q(sb.from('chat_threads').select('*').order('last_at', { ascending: false }).limit(300))); setErr('') }
    catch (e) { setErr(/chat_threads/.test(e.message) ? 'Chưa bật chat: hãy chạy file server/chat_khach.sql trong Supabase (SQL Editor).' : e.message) }
    try { setContacts((await rpc('chat_contacts')) || []) } catch { /* chưa chạy SQL mới: chỉ hiện khách đã nhắn */ }
  }
  useEffect(() => {
    load()
    const ch = sb.channel('chat-list-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_threads' }, (p) => {
        if (!p.new?.id) return
        setThreads((xs) => [p.new, ...(xs || []).filter((t) => t.id !== p.new.id)].sort((a, b) => b.last_at - a.last_at))
      })
      .subscribe()
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { sb.removeChannel(ch); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  const k = norm(search.trim())
  const match = (x) => !k || norm(x.name + ' ' + x.phone).includes(k)
  // Đã có tin nhắn: lên đầu; khách đăng ký app chưa nhắn: xếp bên dưới để shop chủ động nhắn
  const shown = useMemo(() => (threads || []).filter((t) => t.last_text && (!onlyUnread || t.unread_shop > 0) && match(t)), [threads, k, onlyUnread])
  const others = useMemo(() => {
    if (onlyUnread) return []
    const talked = new Set((threads || []).filter((t) => t.last_text).map((t) => t.auth_id))
    return contacts.filter((c) => !talked.has(c.auth_id) && match(c))
  }, [contacts, threads, k, onlyUnread])
  async function startWith(c) {
    try {
      const id = c.thread_id || await rpc('chat_open', { p_auth: c.auth_id })
      if (!(threads || []).some((t) => t.id === id)) await load()
      location.hash = '#/chat/' + id
    } catch (e) { toast(e.message, true) }
  }
  const current = (threads || []).find((t) => t.id === openId)
  const open = (t) => { location.hash = '#/chat/' + t.id }
  const unreadCount = (threads || []).filter((t) => t.unread_shop > 0).length

  return html`<div class=${'ct' + (current ? ' has-open' : '')}>
    <div class="ct-side">
      <div class="ct-side-head">
        <h1 style="margin:0">Tin nhắn</h1>
        <${StaffPushBar} />
        <input type="search" placeholder="Tìm tên, số điện thoại khách..." value=${search} onInput=${(e) => setSearch(e.target.value)} />
        <div class="row" style="gap:6px">
          <button class=${'chip' + (!onlyUnread ? ' on' : '')} onClick=${() => setOnlyUnread(false)}>Tất cả</button>
          <button class=${'chip' + (onlyUnread ? ' on' : '')} onClick=${() => setOnlyUnread(true)}>Chưa đọc${unreadCount ? ` (${unreadCount})` : ''}</button>
        </div>
      </div>
      <div class="ct-threads">
        ${err ? html`<div class="bad small" style="padding:14px">${err}</div>`
          : !threads ? html`<div class="muted" style="padding:14px">Đang tải...</div>`
          : !shown.length && !others.length ? html`<div class="muted small" style="padding:14px">${k || onlyUnread ? 'Không có khách phù hợp' : 'Chưa có khách nào đăng ký app.'}</div>`
          : html`${shown.map((t) => html`<button key=${t.id} class=${'ct-item' + (t.id === openId ? ' on' : '') + (t.unread_shop > 0 ? ' unread' : '')} onClick=${() => open(t)}>
              <${Avatar} name=${t.name} />
              <div class="grow">
                <div class="row" style="gap:6px;flex-wrap:nowrap"><span class="ct-name grow">${t.name || 'Khách'}</span><span class="small muted nowrap">${ago(t.last_at)}</span></div>
                <div class="row" style="gap:6px;flex-wrap:nowrap"><span class="ct-last grow">${t.last_from === 'shop' ? 'Shop: ' : ''}${t.last_text || '...'}</span>
                  ${t.unread_shop > 0 && html`<span class="ct-badge">${t.unread_shop}</span>`}</div>
              </div>
            </button>`)}
            ${others.length > 0 && html`<div class="ct-sect">Khách đã đăng ký app · chưa nhắn (${others.length})</div>
              ${others.slice(0, more).map((c) => html`<button key=${'c' + c.auth_id} class=${'ct-item' + (c.thread_id && c.thread_id === openId ? ' on' : '')} onClick=${() => startWith(c)}>
                <${Avatar} name=${c.name} />
                <div class="grow">
                  <div class="ct-name">${c.name}</div>
                  <div class="ct-last">${c.phone}${c.customer_id ? '' : ' · chưa xác minh'}</div>
                </div>
                <span class="small pri nowrap">Nhắn tin ›</span>
              </button>`)}
              ${others.length > more && html`<button class="ghost sm" style="margin:10px 14px" onClick=${() => setMore((n) => n + 200)}>Xem thêm ${others.length - more} khách</button>`}`}`}
      </div>
    </div>
    <div class="ct-main">
      ${current ? html`<${Conversation} key=${current.id} thread=${current} onBack=${() => { location.hash = '#/chat' }}
          onRead=${(tid) => setThreads((xs) => (xs || []).map((t) => t.id === tid && t.unread_shop ? { ...t, unread_shop: 0 } : t))} />`
        : html`<div class="ct-blank"><div style="font-size:44px">💬</div><div class="bold">Chọn một khách để trả lời</div>
            <div class="small muted">Tin nhắn mới hiện ngay và có tiếng "ting" báo.</div></div>`}
    </div>
  </div>`
}
