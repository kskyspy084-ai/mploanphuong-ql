// MÀN HÌNH KHÁCH: mở trên một máy riêng đặt trước quầy (máy tính bảng / điện thoại / màn hình phụ), địa chỉ #/man-hinh-khach.
// Đăng nhập bằng một tài khoản nhân viên của cửa hàng (nên tạo riêng, VD "manhinh.kho2", gắn đúng kho).
// Trang Bán hàng của kho đó bấm "Mã QR chuyển khoản" -> màn hình này hiện mã QR to, đúng số tiền + nội dung.
// Bán xong -> hiện "Cảm ơn"; rảnh -> hiện logo cửa hàng.
import { html, useState, useEffect, sb, app, vnd, isAdmin, currentWarehouseId, warehouseName, setTillWarehouse, bankAccounts } from '../lib.js'
import { qrMatrix } from '../khach-qr.js'
import { bankBin, vietQrPayload, cleanContent } from '../vietqr.js'

const QR_TTL = 10 * 60 * 1000          // mã QR hiện tối đa 10 phút rồi tự về màn hình chờ (phòng trang Bán hàng bị tắt ngang)
const PAID_TTL = 12 * 1000             // "Cảm ơn" hiện 12 giây
const VCACHE = 'man-hinh-khach-video'

/** Hẹn giờ màn hình đen: { enabled, off: '22:00', on: '08:00' } -> { off, at } theo mốc giờ gần nhất đã qua, hoặc null */
export function scheduleState(sch, now = Date.now()) {
  const hm = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? [Number(m[1]), Number(m[2])] : null }
  const a = hm(sch?.off), b = hm(sch?.on)
  if (!sch?.enabled || !a || !b) return null
  let best = null
  for (const back of [0, 1]) {
    for (const [t, off] of [[a, true], [b, false]]) {
      const d = new Date(now); d.setDate(d.getDate() - back); d.setHours(t[0], t[1], 0, 0)
      const at = d.getTime()
      if (at <= now && (!best || at > best.at)) best = { off, at }
    }
  }
  return best
}

/** Cài đặt video (web quản lý › Màn hình khách), hỏi lại mỗi 30 giây */
function useDisplayConfig() {
  const [cfg, setCfg] = useState(() => app.settings.customer_display || null)
  useEffect(() => {
    let alive = true
    const load = async () => {
      const { data, error } = await sb.from('store_settings').select('value').eq('key', 'customer_display').maybeSingle()
      if (!alive || error) return
      let v = data?.value ?? null
      try { if (typeof v === 'string') v = JSON.parse(v) } catch { v = null }
      setCfg((old) => (JSON.stringify(old) === JSON.stringify(v) ? old : v))
    }
    load()
    const t = setInterval(load, 30000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return cfg
}

/** Khóa lưu video trong máy: theo id video (không theo đường dẫn — link Drive có thể đổi khóa API) */
const cacheKey = (v) => location.origin + '/__man-hinh-khach-video/' + encodeURIComponent(v.id || v.url)

/**
 * Tải video về lưu trong máy (Cache Storage) một lần, rồi phát từ máy: mất mạng vẫn chiếu.
 * Nguồn: kho Supabase hoặc Google Drive (qua Google Drive API, file chia sẻ "Bất kỳ ai có đường liên kết").
 * Trả về { ready: [{ id, src, name }], states: { [id]: { state: 'ok' | 'loading' | 'error', pct, error } } }
 */
function useLocalVideos(list) {
  const [ready, setReady] = useState([])
  const [states, setStates] = useState({})
  const key = list.map((v) => (v.id || v.url) + '@' + v.url).join('|')
  useEffect(() => {
    let alive = true
    const made = []
    const put = (id, st) => alive && setStates((o) => ({ ...o, [id]: st }))
    ;(async () => {
      let cache = null
      try { cache = await caches.open(VCACHE) } catch { /* không có Cache Storage: phát thẳng từ mạng */ }
      const out = []
      for (const v of list) {
        const id = v.id || v.url
        let src = null
        try {
          let res = cache ? await cache.match(cacheKey(v)) : null
          if (!res) {
            put(id, { state: 'loading', pct: 0 })
            const r = await fetch(v.url, { mode: 'cors' })
            if (!r.ok) {
              const j = await r.json().catch(() => null)
              throw new Error(j?.error?.message || ('lỗi ' + r.status))
            }
            // Đọc dần để biết đã tải bao nhiêu %
            const total = Number(r.headers.get('content-length')) || Number(v.size) || 0
            const reader = r.body.getReader(); const parts = []; let got = 0, lastPct = -1
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              parts.push(value); got += value.length
              const pct = total ? Math.min(99, Math.floor(got * 100 / total)) : 0
              if (pct !== lastPct && pct % 5 === 0) { lastPct = pct; put(id, { state: 'loading', pct }) }
              if (!alive) return
            }
            const blob = new Blob(parts, { type: r.headers.get('content-type') || 'video/mp4' })
            res = new Response(blob, { headers: { 'content-type': blob.type } })
            if (cache) await cache.put(cacheKey(v), res.clone()).catch(() => {})
          }
          src = URL.createObjectURL(await res.blob()); made.push(src)
          put(id, { state: 'ok', pct: 100 })
        } catch (e) {
          put(id, { state: 'error', error: String(e.message || e).slice(0, 160) })
          // Video trên kho Supabase: vẫn thử phát thẳng từ mạng
          if (!v.source || v.source === 'supabase') src = v.url
        }
        if (!alive) return
        if (src) { out.push({ id, src, name: v.name || '' }); setReady([...out]) }
      }
      // Dọn video đã bỏ khỏi danh sách
      if (cache) {
        const keep = new Set(list.map(cacheKey))
        for (const req of await cache.keys()) if (!keep.has(req.url)) cache.delete(req).catch(() => {})
      }
    })()
    return () => { alive = false; made.forEach((u) => URL.revokeObjectURL(u)) }
  }, [key])
  return { ready, states }
}

/** Phát 1 video (điều khiển từ ngoài: đang phát video nào, dừng, tắt tiếng); hết video thì báo onEnded */
function VideoPlayer({ video, paused, muted, volume = 100, single, onEnded, onMuteBlocked }) {
  if (!video) return null
  return html`<video class="cd-video" key=${video.id} src=${video.src} autoplay playsinline
    muted=${muted} loop=${single} onEnded=${onEnded} onError=${onEnded}
    ref=${(el) => {
      if (!el) return
      el.muted = muted
      el.volume = Math.max(0, Math.min(1, volume / 100))
      if (paused) { if (!el.paused) el.pause(); return }
      if (el.paused) el.play().catch(() => { if (!el.muted) { el.muted = true; onMuteBlocked?.(); el.play().catch(() => {}) } })
    }} />`
}

export function CustomerDisplay() {
  const [wid, setWid] = useState(currentWarehouseId())
  const [row, setRow] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [online, setOnline] = useState(true)
  const [showPick, setShowPick] = useState(false)
  const whs = (app.locations?.warehouses || []).filter((w) => w.active !== false)
  const dcfg = useDisplayConfig()
  const videoList = dcfg?.on === false ? [] : (dcfg?.videos || []).filter((v) => v && v.on !== false && v.url)
  const { ready: videos, states: vstates } = useLocalVideos(videoList)
  // Điều khiển phát từ web quản lý (bảng display_state): video đang phát, dừng, tiếng
  const [vi, setVi] = useState(0)
  const [paused, setPaused] = useState(false)
  const [muteCmd, setMuteCmd] = useState(null)          // null = theo cài đặt "Phát có tiếng"
  const [scr, setScr] = useState(() => { try { return JSON.parse(localStorage.getItem('cd-screen')) || null } catch { return null } })   // bật / tắt tay từ web: { off, at }
  const [volume, setVolume] = useState(() => { const v = Number(localStorage.getItem('cd-volume')); return v >= 0 && v <= 100 && localStorage.getItem('cd-volume') != null ? v : 100 })   // âm lượng video 0–100
  const [touched, setTouched] = useState(false)          // đã chạm màn hình: trình duyệt cho phát tiếng
  const [startAt] = useState(Date.now())
  const lastCmd = useState({ at: 0 })[0]

  // Cài như app riêng: đổi manifest sang bản "Màn hình khách" (mở thẳng trang này, toàn màn hình)
  useEffect(() => {
    const link = document.querySelector('link[rel="manifest"]')
    const old = link?.getAttribute('href')
    if (link) link.setAttribute('href', 'man-hinh-khach.webmanifest')
    document.title = 'Màn hình khách – ' + (app.settings.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG')
    document.body.classList.add('cd-body')
    return () => { if (link && old) link.setAttribute('href', old); document.body.classList.remove('cd-body') }
  }, [])

  // Giữ màn hình luôn sáng
  useEffect(() => {
    let lock = null
    const ask = async () => { try { if (document.visibilityState === 'visible' && navigator.wakeLock) lock = await navigator.wakeLock.request('screen') } catch { /* không hỗ trợ */ } }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => { document.removeEventListener('visibilitychange', ask); lock?.release?.().catch(() => {}) }
  }, [])

  // Nhận mã từ trang Bán hàng: realtime + hỏi lại định kỳ (phòng mất kết nối realtime)
  useEffect(() => {
    if (!wid) return
    let alive = true
    const load = async () => {
      const { data, error } = await sb.from('qr_display').select('*').eq('warehouse_id', wid).maybeSingle()
      if (!alive) return
      setOnline(!error)
      if (!error) setRow(data || null)
    }
    load()
    const ch = sb.channel('qr-display-' + wid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'qr_display', filter: `warehouse_id=eq.${wid}` }, (e) => { if (e.new) setRow(e.new) })
      .subscribe()
    const poll = setInterval(load, 15000)
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { alive = false; clearInterval(poll); document.removeEventListener('visibilitychange', onVis); sb.removeChannel(ch) }
  }, [wid])

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  // Nhận lệnh điều khiển (realtime + hỏi lại mỗi 15 giây)
  useEffect(() => {
    if (!wid) return
    let alive = true
    const apply = (r) => {
      const c = r?.command
      const at = Number(r?.command_at || c?.at || 0)
      if (!c || at <= lastCmd.at) return
      lastCmd.at = at
      if (typeof c.paused === 'boolean') setPaused(c.paused)
      if (typeof c.muted === 'boolean') setMuteCmd(c.muted)
      if (c.action === 'screen' && typeof c.screenOff === 'boolean') {
        const v = { off: c.screenOff, at }
        setScr(v); try { localStorage.setItem('cd-screen', JSON.stringify(v)) } catch { /* bỏ qua */ }
      }
      if (Number.isFinite(c.volume)) { const v = Math.max(0, Math.min(100, Math.round(c.volume))); setVolume(v); try { localStorage.setItem('cd-volume', String(v)) } catch { /* bỏ qua */ } }
      if (at < startAt) return                       // lệnh cũ (trước khi mở trang): chỉ giữ trạng thái dừng / tiếng
      if (c.action === 'next') setVi((x) => x + 1)
      else if (c.action === 'prev') setVi((x) => Math.max(0, x - 1))
      else if (c.action === 'goto' && Number.isInteger(c.index)) setVi(c.index)
      else if (c.action === 'reload') setTimeout(() => location.reload(), 300)
    }
    const load = async () => {
      const { data, error } = await sb.from('display_state').select('command,command_at').eq('warehouse_id', wid).maybeSingle()
      if (alive && !error) apply(data)
    }
    load()
    const ch = sb.channel('display-state-' + wid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'display_state', filter: `warehouse_id=eq.${wid}` }, (e) => { if (e.new) apply(e.new) })
      .subscribe()
    const t = setInterval(load, 15000)
    return () => { alive = false; clearInterval(t); sb.removeChannel(ch) }
  }, [wid])
  useEffect(() => {
    const on = () => setTouched(true)
    window.addEventListener('pointerdown', on, { once: true })
    return () => window.removeEventListener('pointerdown', on)
  }, [])

  const p = row?.payload || null
  const age = p?.at ? now - Number(p.at) : Infinity
  // Chỉ hiện mã QR vào ĐÚNG tài khoản ngân hàng đã khai báo ở Cài đặt (phòng mã giả)
  const bank = p?.kind === 'qr' ? bankAccounts().find((b) => String(b.number) === String(p.bank?.number)) : null
  const mode = p?.kind === 'qr' && bank && age < QR_TTL ? 'qr' : p?.kind === 'paid' && age < PAID_TTL ? 'paid' : 'idle'
  const storeName = app.settings.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG'
  const fullscreen = () => { try { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.() } catch { /* bỏ qua */ } }

  const [muteBlocked, setMuteBlocked] = useState(false)
  const wantSound = muteCmd != null ? !muteCmd : !!dcfg?.sound
  const muted = !wantSound || (muteBlocked && !touched)
  const cur = videos.length ? videos[vi % videos.length] : null

  // Báo tình trạng về web quản lý: khi đổi trạng thái và mỗi 20 giây (để web biết máy còn chạy)
  // Màn hình đen: lệnh bật / tắt tay từ web, hoặc hẹn giờ (cái nào mới hơn thì theo cái đó)
  const sched = scheduleState(dcfg?.screen_schedule, now)
  const screenOff = scr && (!sched || Number(scr.at) > sched.at) ? !!scr.off : !!sched?.off
  const statusSig = JSON.stringify([mode, screenOff, cur?.id, paused, muted, volume, videos.length, vstates])
  useEffect(() => {
    if (!wid) return
    const send = () => sb.rpc('display_report', { p_warehouse_id: wid, p: {
      mode, screenOff, paused, muted, volume, index: videos.length ? vi % videos.length : null, name: cur?.name || '',
      playlist: videos.map((v) => v.name), needTouch: wantSound && muteBlocked && !touched,
      videos: videoList.map((v) => ({ id: v.id || v.url, name: v.name, ...(vstates[v.id || v.url] || { state: 'wait' }) })), at: Date.now()
    } }).then(() => {}, () => {})
    send()
    const t = setInterval(send, 20000)
    return () => clearInterval(t)
  }, [wid, statusSig])

  let body
  if (mode === 'qr') {
    const bin = bankBin(bank)
    const content = cleanContent(p.content)
    const svg = bin ? qrMatrix(vietQrPayload({ bin, account: bank.number, amount: p.amount, content })).createSvgTag({ cellSize: 8, margin: 8, scalable: true }) : ''
    body = html`<div class="cd-qr-wrap">
      <div class="cd-title">Quét mã để chuyển khoản</div>
      <div class="cd-qr" dangerouslySetInnerHTML=${{ __html: svg }}></div>
      <div class="cd-amount">${Number(p.amount) > 0 ? vnd(p.amount) : 'Quý khách nhập số tiền'}</div>
      <div class="cd-bank"><b>${bank.bank}</b> • ${bank.number}${bank.name ? html`<div class="cd-owner">${bank.name}</div>` : ''}</div>
      ${content && html`<div class="cd-content">Nội dung: <b>${content}</b></div>`}
      <div class="cd-hint">Mở app ngân hàng bất kỳ › Quét QR: số tiền và nội dung đã điền sẵn</div>
    </div>`
  } else if (mode === 'paid') {
    body = html`<div class="cd-idle"><div class="cd-check">✓</div><div class="cd-thanks">Cảm ơn quý khách!</div>
      ${Number(p.amount) > 0 && html`<div class="cd-sub">Đã thanh toán ${vnd(p.amount)}</div>`}<div class="cd-sub">Hẹn gặp lại 💖</div></div>`
  } else if (screenOff) {
    body = html`<div class="cd-black"></div>`
  } else if (videos.length) {
    body = html`<${VideoPlayer} video=${videos[vi % videos.length]} paused=${paused} muted=${muted} volume=${volume} single=${videos.length === 1}
      onEnded=${() => setVi((x) => x + 1)} onMuteBlocked=${() => setMuteBlocked(true)} />`
  } else {
    body = html`<div class="cd-idle"><img class="cd-logo" src="logo.webp" alt="" /><div class="cd-thanks">${storeName}</div>
      <div class="cd-sub">Kính chào quý khách 💖</div></div>`
  }

  return html`<div class="cd" onDblClick=${fullscreen}>
    ${body}
    <div class="cd-foot">
      <span class=${'cd-dot' + (online ? ' on' : '')}></span>
      <span>${warehouseName(wid) || 'Kho'}</span>
      ${isAdmin() && whs.length > 1 && html`<button class="cd-gear" onClick=${() => setShowPick((x) => !x)} title="Đổi kho">⚙</button>`}
      <button class="cd-gear" onClick=${fullscreen} title="Toàn màn hình">⛶</button>
    </div>
    ${showPick && html`<div class="cd-pick">${whs.map((w) => html`<button class=${w.id === wid ? 'on' : ''}
      onClick=${() => { setTillWarehouse(w.id); setWid(w.id); setShowPick(false) }}>${w.name}</button>`)}</div>`}
  </div>`
}
