// MÀN HÌNH KHÁCH: mở trên một máy riêng đặt trước quầy (máy tính bảng / điện thoại / màn hình phụ), địa chỉ #/man-hinh-khach.
// Đăng nhập bằng một tài khoản nhân viên của cửa hàng (nên tạo riêng, VD "manhinh.kho2", gắn đúng kho).
// Trang Bán hàng của kho đó bấm "Mã QR chuyển khoản" -> màn hình này hiện mã QR to, đúng số tiền + nội dung.
// Bán xong -> hiện "Cảm ơn"; rảnh -> hiện logo cửa hàng.
import { html, useState, useEffect, sb, app, vnd, isAdmin, currentWarehouseId, warehouseName, setTillWarehouse, bankAccounts } from '../lib.js'
import { qrMatrix } from '../khach-qr.js'
import { bankBin, vietQrPayload, cleanContent } from '../vietqr.js'

const QR_TTL = 15 * 60 * 1000          // mã QR hiện tối đa 15 phút rồi tự về màn hình chờ
const PAID_TTL = 12 * 1000             // "Cảm ơn" hiện 12 giây

export function CustomerDisplay() {
  const [wid, setWid] = useState(currentWarehouseId())
  const [row, setRow] = useState(null)
  const [now, setNow] = useState(Date.now())
  const [online, setOnline] = useState(true)
  const [showPick, setShowPick] = useState(false)
  const whs = (app.locations?.warehouses || []).filter((w) => w.active !== false)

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

  const p = row?.payload || null
  const age = p?.at ? now - Number(p.at) : Infinity
  // Chỉ hiện mã QR vào ĐÚNG tài khoản ngân hàng đã khai báo ở Cài đặt (phòng mã giả)
  const bank = p?.kind === 'qr' ? bankAccounts().find((b) => String(b.number) === String(p.bank?.number)) : null
  const mode = p?.kind === 'qr' && bank && age < QR_TTL ? 'qr' : p?.kind === 'paid' && age < PAID_TTL ? 'paid' : 'idle'
  const storeName = app.settings.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG'
  const fullscreen = () => { try { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.() } catch { /* bỏ qua */ } }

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
