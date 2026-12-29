import { html, useState, useEffect, useMemo, useRef, rpc, q, sb, vnd, num, dayStart, displayName, initials, toast, attempt, catTree, matchCat, CategoryChips,
  PAYMENT_METHODS, MoneyInput, Modal, Field, Loading, fmtDate, loyalty, dealApplicable, dealRemaining, dealKindLabel, DAY, app,
  parseBirthday, formatBirthday, maskBirthday, isBirthdayToday, GENDERS, Chips, ProductImg, can, fmtDateTime, QrIcon, bankAccounts, bankLabel,
  currentBranchId, currentWarehouseId, warehouseName, setTillWarehouse, isAdmin } from '../lib.js'
import { BillModal } from '../bill.js'
import { KhachQrModal } from '../khach-qr.js'
import { QuickTransferRequest } from './transfer-requests.js'
import { BankQrModal, bankBin, cleanContent } from '../vietqr.js'

const CK_NOTE = 'Chuyển tiền cho e Loan'      // nội dung chuyển khoản mặc định
import { useProductSearch } from '../product-search.js'
import { useCatalog } from '../catalog.js'

/* Tiếng "tít" khi quét mã thành công (giống máy quét ở quầy).
   Trình duyệt chỉ cho phát âm thanh sau khi người dùng chạm / bấm phím, nên "mở loa" ở lần chạm đầu tiên.
   iPhone:
   - chỉ mở loa trong sự kiện chạm XONG (touchend / click), không nhận pointerdown, và phải phát thử 1 âm thanh câm lúc đó;
   - mặc định Web Audio bị tắt khi gạt nút im lặng -> xin kiểu "playback" (iOS 17+) để vẫn kêu như máy quét;
   - mở / tắt camera làm iPhone cấu hình lại loa: Web Audio hay bị "interrupted" và không tự chạy lại được khi không có cú chạm
     (lúc quét xong không có cú chạm nào) -> mất tiếng. Nên có 2 đường phát:
       1) Web Audio (nhanh, chính), được giữ "thức" bằng một nguồn âm câm chạy liên tục trong lúc mở camera;
       2) thẻ <audio> phát tệp tít dựng sẵn, đã được "mở khóa" ở lần chạm đầu: iPhone cho thẻ này phát lại không cần chạm,
          dùng khi Web Audio chưa chạy.
   - quét xong thì kêu TRƯỚC rồi mới tắt camera (tắt camera ngay lúc kêu làm mất tiếng tít). */
let audioCtx = null
let unlocked = false
let keepAlive = null           // nguồn âm câm giữ loa luôn chạy trong lúc mở camera
const FREQ = 2400, DUR = 0.11
// Tệp WAV tiếng tít (giống hệt tiếng Web Audio) cho đường phát dự phòng
function beepWavUrl() {
  const rate = 22050, n = Math.round(rate * (DUR + 0.01)), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf)
  const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) {
    const t = i / rate, env = Math.min(1, t / 0.005, Math.max(0, (DUR - t) / 0.025))
    v.setInt16(44 + i * 2, (Math.sin(2 * Math.PI * FREQ * t) >= 0 ? 1 : -1) * env * 0.35 * 32767, true)
  }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
}
let beepEl = null, elUnlocked = false
function unlockEl() {
  try {
    if (!beepEl) { beepEl = new Audio(beepWavUrl()); beepEl.preload = 'auto'; beepEl.setAttribute('playsinline', '') }
    if (elUnlocked) return
    beepEl.muted = true
    const p = beepEl.play()
    if (p) p.then(() => { beepEl.pause(); beepEl.currentTime = 0; beepEl.muted = false; elUnlocked = true }, () => { beepEl.muted = false })
  } catch { /* bỏ qua */ }
}
function unlockAudio() {
  try {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback' } catch { /* iOS cũ */ }
    // Loa hỏng hẳn (bị đóng) thì tạo lại trong cú chạm này
    if (audioCtx && audioCtx.state === 'closed') { audioCtx = null; unlocked = false; keepAlive = null }
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)()
    if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {})
    if (!unlocked) {   // phát 1 mẫu âm thanh câm ngay trong lúc chạm để iPhone cho phép phát về sau
      const b = audioCtx.createBuffer(1, 1, 22050), s = audioCtx.createBufferSource()
      s.buffer = b; s.connect(audioCtx.destination); s.start(0)
      unlocked = true
    }
  } catch { /* trình duyệt không hỗ trợ âm thanh */ }
  unlockEl()
}
for (const ev of ['touchend', 'click', 'keydown', 'pointerdown']) window.addEventListener(ev, unlockAudio, { passive: true, capture: true })
document.addEventListener('visibilitychange', () => { if (!document.hidden && audioCtx && audioCtx.state !== 'running') audioCtx.resume().catch(() => {}) })

/** Gọi khi mở camera quét: giữ loa chạy liên tục bằng một âm câm (iPhone không tự ngắt loa giữa chừng) */
let holders = 0                 // số máy quét đang mở (mở lại / thử lại có thể chồng lên nhau một chút)
export function holdAudio(on) {
  holders = Math.max(0, holders + (on ? 1 : -1))
  try {
    if (on) {
      unlockAudio()
      if (!audioCtx || keepAlive) return
      const o = audioCtx.createOscillator(), g = audioCtx.createGain()
      g.gain.value = 0.00001; o.frequency.value = 40
      o.connect(g).connect(audioCtx.destination); o.start()
      keepAlive = o
    } else if (!holders && keepAlive) { try { keepAlive.stop() } catch { /* bỏ qua */ } keepAlive = null }
  } catch { /* bỏ qua */ }
}
/** Camera vừa mở xong (iPhone hay làm loa "interrupted" lúc này): thử bật lại loa */
export function wakeAudio() { try { if (audioCtx && audioCtx.state !== 'running') audioCtx.resume().catch(() => {}) } catch { /* bỏ qua */ } }

function playEl() {
  try {
    if (!beepEl) return false
    beepEl.currentTime = 0
    const p = beepEl.play()
    if (p) p.catch(() => {})
    return true
  } catch { return false }
}
export function beep() {
  try {
    unlockAudio()
    if (audioCtx && audioCtx.state === 'running') playTone()
    else {
      // Web Audio đang bị iPhone tạm ngắt: phát bằng thẻ <audio>, đồng thời thử bật lại Web Audio cho lần sau
      const ok = elUnlocked && playEl()
      if (audioCtx) audioCtx.resume().then(() => { if (!ok) playTone() }, () => { if (!ok) playEl() })
      else if (!ok) playEl()
    }
  } catch { /* bỏ qua */ }
  try { navigator.vibrate?.(40) } catch { /* bỏ qua */ }
}
function playTone() {
  try {
    const t = audioCtx.currentTime
    const osc = audioCtx.createOscillator(), gain = audioCtx.createGain()
    osc.type = 'square'; osc.frequency.value = FREQ
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.005)
    gain.gain.setValueAtTime(0.18, t + 0.085)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + DUR)
    osc.connect(gain).connect(audioCtx.destination)
    osc.start(t); osc.stop(t + DUR + 0.01)
  } catch { /* bỏ qua */ }
}

/** Đọc HẾT dữ liệu theo trang 1.000 dòng (máy chủ giới hạn 1.000 dòng mỗi lần đọc; cửa hàng có hơn 3.000 sản phẩm) */
async function allPages(page) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const rows = await q(page(from, from + 999))
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

// ---------- Chọn lô: mô phỏng xuất lô giống hệt máy chủ (dòng đã chọn lô trước, rồi hạn gần nhất) ----------
function lotPlan(cart, lots) {
  const used = {}
  const plan = {}
  const order = [...cart].sort((a, b) => (a.batchId ? 0 : 1) - (b.batchId ? 0 : 1))
  for (const l of order) {
    const list = lots[l.p.id] || []
    const takes = []
    let need = l.qty * (l.unit?.conversion_factor || 1)
    const pool = l.batchId ? list.filter((b) => b.id === l.batchId) : list
    if ((l.unit?.conversion_factor || 1) > 1 && !l.batchId) {
      const b = pool.find((x) => x.quantity - (used[x.id] || 0) >= need)
      if (b) { takes.push({ b, qty: need }); used[b.id] = (used[b.id] || 0) + need; need = 0 }
      plan[l.key] = { takes, missing: need }
      continue
    }
    for (const b of pool) {
      if (need <= 0) break
      const eff = b.quantity - (used[b.id] || 0)
      if (eff <= 0) continue
      const take = Math.min(need, eff)
      takes.push({ b, qty: take })
      used[b.id] = (used[b.id] || 0) + take
      need -= take
    }
    plan[l.key] = { takes, missing: need }
  }
  return plan
}
const lineKey = (pid, dealId, batchId) => `${pid}-${dealId || 'r'}-${batchId || 'auto'}`

export function Pos({ params = [] }) {
  const cartStorageKey = `beautystore_pos_cart_${app.user?.id || app.user?.auth_id || 'staff'}`
  const [savedCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem(cartStorageKey) || 'null') || {} } catch { return {} }
  })
  const catalog = useCatalog()
  const products = useMemo(() => (catalog.data ? catalog.data.products.filter((p) => p.active) : null), [catalog.data])
  const [tillWh, setTillWh] = useState(currentWarehouseId())   // kho của máy bán này (bán/nhập trừ kho này)
  const [reqFor, setReqFor] = useState(null)   // xin chuyển nhanh: {p, wid, name, qty}
  const [productUnits, setProductUnits] = useState([])
  const cats = catalog.data?.cats || []
  const [catF, setCatF] = useState({ group: 'all', child: null })
  const [showList, setShowList] = useState(false)   // mặc định ẩn danh sách: quét mã hoặc gõ tìm mới hiện hàng
  const [stock, setStock] = useState({})
  const [deals, setDeals] = useState([])
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState(() => Array.isArray(savedCart.cart) ? savedCart.cart : []) // { key, p, qty, price, dealId, batchId }
  const [customer, setCustomer] = useState(() => savedCart.customer || null)
  const [discount, setDiscount] = useState(() => Number(savedCart.discount) || 0)
  const [voucherCodes, setVoucherCodes] = useState(() => {   // cộng dồn nhiều voucher
    const v = savedCart.voucherCodes || savedCart.voucherCode
    return Array.isArray(v) ? v : v ? [v] : []
  })
  const [vouchers, setVouchers] = useState({})   // { [code]: { discount, error, min_order } }
  const [method, setMethod] = useState(() => savedCart.method || 'Tiền mặt')
  const [given, setGiven] = useState(() => Number(savedCart.given) || 0)
  // Chuyển khoản: tài khoản ngân hàng nhận tiền (Cài đặt › Tài khoản ngân hàng). Mặc định tài khoản dùng lần trước / đầu danh sách.
  const BANK_KEY = 'beautystore_pos_bank'
  const [bankId, setBankId] = useState(() => { const ids = bankAccounts().map((b) => b.id); const saved = savedCart.bankId || (() => { try { return localStorage.getItem(BANK_KEY) } catch { return null } })(); return ids.includes(saved) ? saved : (ids[0] || null) })
  const [busy, setBusy] = useState(false)
  const [paidId, setPaidId] = useState(null)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [scannerPurpose, setScannerPurpose] = useState('all')
  const [lots, setLots] = useState({})
  const [picking, setPicking] = useState(null)   // key dòng đang chọn lô
  const [inStockOnly, setInStockOnly] = useState(true)   // ẩn hàng đã hết (mặc định)
  const [stockLoaded, setStockLoaded] = useState(false)
  const [draft, setDraft] = useState(() => savedCart.draft || null) // đơn tạm đang tiếp tục { id, code, user_name, mine }
  const [drafts, setDrafts] = useState([])
  const [showDrafts, setShowDrafts] = useState(false)
  const [showKhachQr, setShowKhachQr] = useState(false)
  const [ckNote, setCkNote] = useState(() => { try { return localStorage.getItem('bs-pos-ck-note') ?? CK_NOTE } catch { return CK_NOTE } })   // nội dung chuyển khoản, nhớ trên máy này
  const saveCkNote = (v) => { setCkNote(v); try { localStorage.setItem('bs-pos-ck-note', v) } catch { /* bỏ qua */ } }
  const [bankQr, setBankQr] = useState(null)       // { bank, amount, content } đang hiện mã QR chuyển khoản
  const [qrOn, setQrOn] = useState(null)           // mã QR đang hiện trên màn hình khách: { amount, number }
  const searchRef = useRef()
  // Điện thoại: giỏ hàng nằm dưới danh sách sản phẩm -> thanh "Giỏ hàng • Thanh toán" ở cuối màn hình, bấm là cuộn tới giỏ
  const cartRef = useRef(null)
  const [cartInView, setCartInView] = useState(false)
  useEffect(() => {
    const el = cartRef.current
    if (!el || !('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => setCartInView(e.isIntersecting), { rootMargin: '0px 0px -35% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [!!products])
  // Điện thoại: 2 tab "Chọn hàng" / "Giỏ hàng" (máy tính vẫn hiện cả hai cạnh nhau)
  const [mtab, setMtab] = useState('pick')
  const goToCart = () => { setMtab('cart'); window.scrollTo({ top: 0 }) }
  const goToProducts = () => { setMtab('pick'); window.scrollTo({ top: 0 }) }
  const cfg = loyalty()
  useEffect(() => {
    const snapshot = { cart, customer, discount, voucherCodes, method, given, draft, bankId }
    if (!cart.length && !customer && !discount && !voucherCodes.length && !draft) {
      try { localStorage.removeItem(cartStorageKey) } catch { /* storage can be unavailable in private mode */ }
      return
    }
    try { localStorage.setItem(cartStorageKey, JSON.stringify(snapshot)) } catch { /* storage can be unavailable in private mode */ }
  }, [cart, customer, discount, voucherCodes, method, given, draft, bankId, cartStorageKey])
  useEffect(() => { if (params[0] === 'scan') { setScannerPurpose('all'); setScannerOpen(true) } }, [params[0]])
  // Sửa đơn: mở từ trang Đơn hàng (#/pos/edit/<id>) sau khi đã hủy đơn cũ -> nạp lại giỏ theo đơn đó
  const editId = params[0] === 'edit' && params[1] ? Number(params[1]) : null
  const [editInfo, setEditInfo] = useState(null)       // { id, code } đơn đang được sửa lại
  const editLoadedRef = useRef(null)
  function closeScanner() {
    setScannerOpen(false)
    if (params[0] === 'scan') location.hash = '#/pos'
  }
  const loadDrafts = () => rpc('pos_draft_list').then((r) => { setDrafts(r || []); return r || [] }).catch(() => [])

  const liveSign = useRef('')
  async function loadLive() {
    const sellable = (extra) => allPages((from, to) => sb.rpc('sellable_stock', { p_today: dayStart(), ...extra }).range(from, to))
    const [rows, dl] = await Promise.all([
      // DB chưa cập nhật hàm 2 tham số thì dùng hàm cũ (tồn tổng, không tách kho) để màn bán hàng vẫn chạy
      sellable({ p_warehouse_id: currentWarehouseId() }).catch(() => sellable({})),
      q(sb.from('product_deals').select('*').eq('active', true))
    ])
    const sign = JSON.stringify([rows, dl])
    if (sign === liveSign.current) return      // không đổi gì: khỏi vẽ lại cả trang
    liveSign.current = sign
    const m = {}
    rows.forEach((r) => { m[r.product_id] = { qty: Number(r.qty), exp: r.nearest_expiry,
      others: Array.isArray(r.other_breakdown) ? r.other_breakdown : [] } })
    setStock(m)
    setStockLoaded(true)
    setDeals(dl)
  }
  useEffect(() => {
    loadLive().catch((e) => toast(e.message, true))
    loadDrafts()
    const live = () => { if (!document.hidden) loadLive().catch(() => {}) }      // đang để web chạy nền thì không tải
    const t = setInterval(live, 15000)   // tồn kho / suất ưu đãi thay đổi do máy khác bán
    document.addEventListener('visibilitychange', live)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', live) }
  }, [])
  useEffect(() => { if (catalog.error) toast(catalog.error, true) }, [catalog.error])
  useEffect(() => { if (catalog.data) setProductUnits(catalog.data.units) }, [catalog.data])
  // Giỏ hàng có món thêm từ bản đã lưu: bản mới về mà giá niêm yết đổi thì cập nhật giá (giá tự sửa, giá ưu đãi giữ nguyên)
  const repriced = (c, d) => {
    const ps = new Map(d.products.map((p) => [p.id, p])), us = new Map(d.units.map((u) => [u.id, u]))
    let changed = false
    const n = c.map((l) => {
      const p = ps.get(l.p.id), unit = l.unit ? us.get(l.unit.id) || l.unit : null
      const was = l.unit?.sale_price ?? l.p.sale_price, now = unit?.sale_price ?? p?.sale_price
      if (!p || l.dealId || Number(l.price) !== Number(was) || Number(now) === Number(was)) return l
      changed = true
      return { ...l, p, unit, price: now }
    })
    return changed ? n : c
  }
  useEffect(() => {
    if (!catalog.fresh) return
    const n = repriced(cart, catalog.data)
    if (n !== cart) { setCart(n); toast('Giá trong giỏ vừa được cập nhật theo giá mới') }
  }, [catalog.fresh, catalog.data])

  async function refreshUnitForCode(raw) {
    const s = String(raw || '').trim()
    const code = s.toLowerCase()
    const [barcodeUnits, skuUnits] = await Promise.all([
      q(sb.from('product_units').select('*').eq('active', true).eq('barcode', s).order('conversion_factor', { ascending: false }).limit(5)),
      q(sb.from('product_units').select('*').eq('active', true).eq('sku', s).order('conversion_factor', { ascending: false }).limit(5))
    ])
    const freshUnits = [...barcodeUnits, ...skuUnits]
    const alias = barcodeUnits.find((u) => String(u.sku || '').trim().toLowerCase() === code) || barcodeUnits[0] || skuUnits[0]
    if (freshUnits.length) setProductUnits((old) => [...old.filter((u) => !freshUnits.some((fresh) => Number(fresh.id) === Number(u.id))), ...freshUnits])
    return alias
  }
  useEffect(() => {
    const scanned = search.trim()
    if (!/^\d{8,14}$/.test(scanned)) return
    const timer = setTimeout(() => { refreshUnitForCode(scanned).catch(() => {}) }, 180)
    return () => clearTimeout(timer)
  }, [search])

  // Lô bán được của các sản phẩm có HSD trong giỏ
  const lotIds = [...new Set(cart.filter((l) => l.p.track_expiry).map((l) => l.p.id))].sort().join(',')
  useEffect(() => {
    if (!lotIds) { setLots({}); return }
    const ids = lotIds.split(',').map(Number)
    q(sb.from('batches').select('id,product_id,lot_number,expiry_date,quantity,created_at,supplier_name')
      .in('product_id', ids).gt('quantity', 0).or(`expiry_date.is.null,expiry_date.gte.${dayStart()}`)
      .filter('warehouse_id', currentWarehouseId() ? 'eq' : 'not.is', currentWarehouseId() || null)   // chỉ lô ở kho đang bán
      .order('expiry_date', { ascending: true, nullsFirst: false }).order('created_at').order('id'))
      .then((rows) => { const m = {}; rows.forEach((b) => { (m[b.product_id] = m[b.product_id] || []).push(b) }); setLots(m) })
      .catch(() => {})
  }, [lotIds, tillWh])

  // Nạp lại giỏ từ một đơn đã hủy để SỬA (tồn kho đã được hoàn khi hủy nên đủ hàng); giá giữ nguyên theo đơn cũ, lô để tự động (FEFO)
  useEffect(() => {
    if (!editId || !products || !stockLoaded) return
    if (editLoadedRef.current === editId) return
    editLoadedRef.current = editId
    ;(async () => {
      try {
        const [orows, items] = await Promise.all([
          q(sb.from('orders').select('*').eq('id', editId).limit(1)),
          q(sb.from('order_items').select('*').eq('order_id', editId).order('id'))
        ])
        const o = orows[0]
        if (!o) { toast('Không tìm thấy đơn để sửa', true); if (location.hash !== '#/pos') history.replaceState(null, '', '#/pos'); return }
        const ids = items.map((it) => it.product_id)
        let prods = products.filter((p) => ids.includes(p.id))
        const missingIds = ids.filter((i) => !prods.some((p) => p.id === i))
        if (missingIds.length) prods = prods.concat(await q(sb.from('products').select('*').in('id', missingIds)).catch(() => []))
        const notes = []
        const used = {}
        const next = []
        for (const it of items) {
          const p = prods.find((x) => x.id === it.product_id)
          if (!p || !p.active) { notes.push(`${it.product_name || 'SP #' + it.product_id}: đã ngừng bán`); continue }
          const unit = it.unit_id ? productUnits.find((u) => Number(u.id) === Number(it.unit_id) && Number(u.product_id) === Number(p.id)) : null
          if (it.unit_id && !unit) { notes.push(`${it.product_name}: đơn vị bán cũ không còn`); continue }
          const factor = unit?.conversion_factor || 1
          const a = (stock[p.id]?.qty || 0) - (used[p.id] || 0)
          const qty = Math.min(it.quantity, Math.floor(Math.max(0, a) / factor))
          if (qty < it.quantity) notes.push(`${displayName(p)}: chỉ còn ${Math.max(0, a)} (đơn cũ ${it.quantity})`)
          if (qty <= 0) continue
          const key = `${lineKey(p.id, null, null)}-${unit?.id || 'base'}`
          const j = next.findIndex((x) => x.key === key)
          if (j >= 0) next[j] = { ...next[j], qty: next[j].qty + qty }
          else next.push({ key, p, unit, qty, price: Number(it.unit_price) || (unit?.sale_price ?? p.sale_price), dealId: null, batchId: null })
          used[p.id] = (used[p.id] || 0) + qty * factor
        }
        let cus = null
        if (o.customer_id) cus = (await q(sb.from('customers').select('*').eq('id', o.customer_id).limit(1)).catch(() => []))[0] || null
        setCart(next); setCustomer(cus)
        setDiscount(can('discount') ? (Number(o.discount) || 0) : 0)
        setMethod(o.payment_method || 'Tiền mặt'); setVoucherCodes([]); setVouchers({}); setGiven(0); setDraft(null); setOnDebt(false); setPrepaid(0)
        setEditInfo({ id: o.id, code: o.code })
        setMtab('cart')
        if (location.hash !== '#/pos') history.replaceState(null, '', '#/pos')
        toast(notes.length ? `Đã mở đơn ${o.code} để sửa. Lưu ý: ${notes.join('; ')}` : `Đã mở đơn ${o.code} để sửa — chỉnh giỏ rồi bấm Thanh toán để tạo đơn mới`, notes.length > 0)
      } catch (e) { toast(e.message || 'Không mở được đơn để sửa', true) }
    })()
  }, [editId, products, stockLoaded, productUnits])

  const avail = (p) => stock[p.id]?.qty || 0
  const inCart = (id) => cart.filter((l) => l.p.id === id).reduce((s, l) => s + l.qty * (l.unit?.conversion_factor || 1), 0)
  const dealQtyInCart = (dealId) => cart.filter((l) => l.dealId === dealId).reduce((s, l) => s + l.qty, 0)
  /** Ưu đãi đang chạy, còn suất, giá thấp nhất của sản phẩm */
  const dealFor = (p) => deals.filter((d) => d.product_id === p.id && d.deal_price < p.sale_price && dealApplicable(d))
    .sort((a, b) => a.deal_price - b.deal_price)[0]

  function addLine(line) {
    setCart((c) => {
      const i = c.findIndex((l) => l.key === line.key)
      if (i < 0) return [...c, line]
      const n = [...c]; n[i] = { ...n[i], qty: n[i].qty + line.qty }; return n
    })
  }
  function add(p, unit = null) {
    const factor = unit?.conversion_factor || 1
    if (inCart(p.id) + factor > avail(p)) { toast(`${p.name} chỉ còn ${avail(p)} ${p.unit || 'đơn vị gốc'}`, true); return false }
    const d = factor === 1 ? dealFor(p) : null
    const rem = d ? dealRemaining(d) : null
    const price = unit?.sale_price ?? p.sale_price
    // Khóa dòng có unit.id: cùng sản phẩm nhưng quét mã hộp và mã miếng sẽ là hai dòng riêng.
    if (d && (rem == null || rem - dealQtyInCart(d.id) > 0)) {
      addLine({ key: `${lineKey(p.id, d.id, null)}-${unit?.id || 'base'}`, p, unit, qty: 1, price: d.deal_price, dealId: d.id, batchId: null })
    } else {
      if (d) toast('Đã hết suất ưu đãi, tính giá thường')
      addLine({ key: `${lineKey(p.id, null, null)}-${unit?.id || 'base'}`, p, unit, qty: 1, price, dealId: null, batchId: null })
    }
    return true
  }
  function setQty(key, qty) {
    setCart((c) => c.map((l) => {
      if (l.key !== key) return l
      const factor = l.unit?.conversion_factor || 1
      const others = inCart(l.p.id) - l.qty * factor
      return { ...l, qty: Math.max(0, Math.min(qty, Math.floor((avail(l.p) - others) / factor))) }
    }).filter((l) => l.qty > 0))
  }
  /** Chọn lô cho qty sản phẩm của dòng (batchId null = tự động); chọn ít hơn số lượng dòng thì tách dòng */
  function assignLot(key, batchId, qty) {
    setCart((c) => {
      const l = c.find((x) => x.key === key)
      if (!l) return c
      const q2 = Math.max(1, Math.min(qty, l.qty))
      let n = c.filter((x) => x.key !== key)
      if (q2 < l.qty) n = [...n, { ...l, qty: l.qty - q2 }]
      const nk = `${lineKey(l.p.id, l.dealId, batchId)}-${l.unit?.id || 'base'}`
      const j = n.findIndex((x) => x.key === nk)
      if (j >= 0) { n[j] = { ...n[j], qty: n[j].qty + q2 } } else n.push({ ...l, key: nk, qty: q2, batchId })
      return n
    })
    setPicking(null)
  }

  const find = useProductSearch(products)
  // related: sản phẩm liên quan (chỉ hàng còn); literal: khớp đúng chữ đã gõ (nhấn Enter chỉ tự thêm hàng theo danh sách này)
  const { filtered, related, literal } = useMemo(() => {
    if (!products) return { filtered: [], related: [], literal: [] }
    const s = search.trim().toLowerCase()
    // Có chữ tìm kiếm: tìm trên toàn bộ sản phẩm; không có: lọc theo danh mục đang chọn
    const tree = catTree(cats)
    const has = (p) => (stock[p.id]?.qty || 0) > 0
    // Tìm kiếm: tìm cả hàng đã hết (để biết là hết), hàng còn xếp trước; không tìm: ẩn hàng hết nếu bật "Chỉ hàng còn"
    const unitMatches = new Set(productUnits.filter((u) => [u.unit_name, u.sku, u.barcode].some((v) => (v || '').toLowerCase().includes(s))).map((u) => Number(u.product_id)))
    const r = s ? find(s, unitMatches) : null
    const list = r ? [...r.direct] : !showList ? [] : products.filter((p) => matchCat(tree, catF, p.category_id) && (!inStockOnly || !stockLoaded || has(p)))
    if (stockLoaded) list.sort((a, b) => (has(b) ? 1 : 0) - (has(a) ? 1 : 0))
    return { filtered: list.slice(0, 120), related: r ? r.related.filter((p) => !stockLoaded || has(p)).slice(0, 30) : [], literal: r ? r.literal : [] }
  }, [products, find, productUnits, search, cats, catF, showList, stock, stockLoaded, inStockOnly])
  /** Sản phẩm dùng để đếm số trên chip danh mục (theo bộ lọc còn hàng) */
  const chipItems = useMemo(() => (!products ? [] : inStockOnly && stockLoaded ? products.filter((p) => (stock[p.id]?.qty || 0) > 0) : products),
    [products, stock, stockLoaded, inStockOnly])
  const outCount = products && stockLoaded ? products.filter((p) => !((stock[p.id]?.qty || 0) > 0)).length : 0

  /** Xử lý cùng một luồng cho máy quét USB và camera điện thoại */
  // fromCamera: camera đã kêu "bíp" lúc nhận ra mã, không kêu lặp lại
  async function processScannedCode(raw, fromCamera = false) {
    const ok = () => { if (!fromCamera) beep() }
    const s = String(raw || '').trim()
    if (!s) return
    setSearch('')
    if (/^BSC:/i.test(s)) {          // thẻ thành viên app khách -> chọn khách
      const phone = s.slice(4).replace(/\D/g, '')
      const rows = await attempt(() => q(sb.from('customers').select('*').eq('phone', phone).limit(1)))
      if (rows?.[0]) { ok(); setCustomer(rows[0]); toast(`Đã chọn khách ${rows[0].name} (${rows[0].points} điểm)`) }
      else if (rows) toast('Không tìm thấy khách có số ' + phone, true)
      return
    }
    if (/^QT-/i.test(s)) {           // phiếu quà -> giao quà
      const r = await attempt(() => rpc('confirm_redemption', { p_code: s }))
      if (r) { ok(); toast(`Giao quà: ${r.quantity} × ${r.gift_name} cho ${r.customer_name}`) }
      return
    }
    if (/^BV-/i.test(s)) {           // QR voucher giảm giá riêng cho khách (cộng dồn nhiều mã)
      ok()
      const code = s.toUpperCase()
      setVoucherCodes((cs) => cs.includes(code) ? cs : [...cs, code])
      toast(customer ? 'Đã thêm voucher, đang kiểm tra khách và điều kiện đơn hàng' : 'Đã thêm voucher. Hãy chọn đúng khách sở hữu mã này để áp dụng.')
      return
    }
    if (/^BSK:/i.test(s)) {          // mã xác minh tài khoản app khách
      const r = await attempt(() => rpc('link_customer_account', { p_code: s }))
      if (r) { ok(); toast(`Đã xác minh tài khoản app cho ${r.name} (${r.phone})`) }
      return
    }
    if (/^GH-/i.test(s)) { ok(); location.hash = '#/reservations/' + s.toUpperCase(); return }
    const code = s.toLowerCase()
    // Đọc lại đơn vị từ máy chủ tại thời điểm quét để nhận ngay thay đổi vừa lưu,
    // không dùng ánh xạ cũ còn nằm trong bộ nhớ từ lúc mở trang bán hàng.
    let alias
    try {
      alias = await refreshUnitForCode(s)
    } catch {
      toast('Không đọc được đơn vị của mã vừa quét. Hãy thử lại khi có mạng; chưa thêm hàng vào giỏ.', true)
      return
    }
    const exact = alias ? products.find((p) => Number(p.id) === Number(alias.product_id)) : products.find((p) => p.barcode === s || String(p.sku || '').toLowerCase() === code)
    const mismatchedAlias = alias && Number(alias.conversion_factor) > 1 && String(alias.unit_name || '').trim().toLowerCase() === String(exact?.unit || '').trim().toLowerCase()
    const unmappedRootSku = !alias && exact && String(exact.sku || '').toLowerCase() === code && String(exact.barcode || '').trim() && String(exact.barcode).trim() !== s
    if (mismatchedAlias || unmappedRootSku) {
      toast(`Mã ${s} chưa được gán đúng đơn vị bán. Không thêm vào giỏ để tránh trừ nhầm miếng; cần liên kết mã này với hộp và tỷ lệ 10.`, true)
      return
    }
    const pick = exact || (literal.length === 1 ? literal[0] : null)
    if (pick) { if (add(pick, alias || null)) ok() } else toast('Không tìm thấy sản phẩm có mã ' + s, true)
  }
  async function addFromProductCard(p) {
    const code = search.trim()
    const isProductCode = code && [p.sku, p.barcode].some((v) => String(v || '').trim().toLowerCase() === code.toLowerCase())
    const cachedUnit = code && productUnits.find((u) => Number(u.product_id) === Number(p.id) &&
      [u.sku, u.barcode].some((v) => String(v || '').trim().toLowerCase() === code.toLowerCase()))
    let unit = cachedUnit || null
    if (isProductCode || cachedUnit) {
      try { unit = await refreshUnitForCode(code) }
      catch { toast('Chưa kiểm tra được đơn vị của mã vừa quét. Hãy thử quét lại khi có mạng.', true); return }
      if (cachedUnit && !unit) { toast(`Mã ${code} không còn đơn vị liên kết đang hoạt động; chưa thêm vào giỏ.`, true); return }
      if (!unit && isProductCode && String(p.sku || '').toLowerCase() === code.toLowerCase() && String(p.barcode || '').trim() !== code) {
        toast(`Mã ${code} chưa có đơn vị bán được liên kết; không thêm để tránh trừ nhầm miếng.`, true)
        return
      }
      setSearch('')
    }
    const factor = Number(unit?.conversion_factor) || 1
    if (avail(p) - inCart(p.id) < factor) { toast(`${p.name} không đủ tồn cho ${unit?.unit_name || p.unit}`, true); return }
    add(p, unit)
  }
  async function onSearchKey(e) {
    if (e.key !== 'Enter') return
    await processScannedCode(search)
  }

  const plan = useMemo(() => lotPlan(cart, lots), [cart, lots])
  const subtotal = cart.reduce((s, l) => s + l.price * l.qty, 0)
  useEffect(() => {
    if (!voucherCodes.length || !customer) { setVouchers({}); return }
    let live = true
    Promise.all(voucherCodes.map((code) =>
      rpc('preview_post_voucher', { p_code: code, p_customer_id: customer.id, p_subtotal: subtotal })
        .then((v) => [code, { ...v, error: null }])
        .catch((e) => [code, { discount: 0, error: e.message || 'Voucher không hợp lệ' }])
    )).then((pairs) => { if (live) setVouchers(Object.fromEntries(pairs)) })
    return () => { live = false }
  }, [voucherCodes, customer?.id, subtotal])
  const voucherDiscount = voucherCodes.reduce((s, code) => s + (vouchers[code] && !vouchers[code].error ? (vouchers[code].discount || 0) : 0), 0)
  const voucherError = voucherCodes.some((code) => !vouchers[code] || vouchers[code].error)
  const total = Math.max(0, subtotal - discount - voucherDiscount)

  // Bán ghi nợ: khách đã chọn, trả trước một phần (hoặc 0), phần còn lại ghi vào công nợ khách
  const [onDebt, setOnDebt] = useState(false)
  const [prepaid, setPrepaid] = useState(0)
  const debtAmount = onDebt && customer ? Math.max(0, total - Math.min(prepaid, total)) : 0
  async function checkout() {
    if (!cart.length) return
    if (!catalog.fresh && !catalog.error) { toast('Đang cập nhật giá mới nhất, bấm lại sau 1–2 giây'); return }
    if (onDebt && !customer) { toast('Chọn khách hàng để ghi nợ', true); return }
    if (onDebt && debtAmount <= 0) { toast('Khách trả đủ thì bỏ chọn "Khách nợ"', true); return }
    if (!onDebt && method === 'Tiền mặt' && given > 0 && given < total) { toast('Khách đưa chưa đủ tiền', true); return }
    const bank = method === 'Chuyển khoản' ? bankAccounts().find((b) => b.id === bankId) || null : null
    if (method === 'Chuyển khoản' && bankAccounts().length && !bank) { toast('Chọn tài khoản ngân hàng khách chuyển vào', true); return }
    const short = cart.find((l) => l.batchId && (plan[l.key]?.missing || 0) > 0)
    if (short) { toast(`Lô đã chọn của ${short.p.name} không đủ hàng, hãy chọn lại lô`, true); return }
    setBusy(true)
    const ordered = [...cart].sort((a, b) => (a.batchId ? 0 : 1) - (b.batchId ? 0 : 1))   // dòng đã chọn lô trước
    const payload = {
      lines: ordered.map((l) => ({ product_id: l.p.id, quantity: l.qty, unit_id: l.unit?.id ?? null, unit_price: l.price, deal_id: l.dealId, batch_id: l.batchId })),
      customer_id: customer?.id ?? null, discount, points_used: 0, payment_method: method,
      branch_id: currentBranchId(), warehouse_id: currentWarehouseId(),
      amount_paid: onDebt ? Math.min(prepaid, total) : method === 'Tiền mặt' && given > 0 ? given : 0, note: onDebt ? `Khách nợ ${debtAmount}` : (editInfo ? 'Sửa từ ' + editInfo.code : '')
    }
    const result = await attempt(() => voucherCodes.length
      ? rpc('checkout_post_vouchers', { p: payload, p_codes: voucherCodes })
      : rpc('checkout', { p: payload }))
    setBusy(false)
    const id = typeof result === 'object' && result ? Number(result.order_id) : result
    if (id) {
      if (debtAmount > 0) {
        const ok = await attempt(() => rpc('add_order_debt', { p_order_id: id, p_amount: debtAmount }).then(() => true))
        if (ok) toast(`Đã ghi nợ ${vnd(debtAmount)} cho ${customer.name}`)
        else toast('Hóa đơn đã lưu nhưng chưa ghi được nợ. Vào Công nợ để điều chỉnh.', true)
      }
      if (bank) {
        try { localStorage.setItem(BANK_KEY, bank.id) } catch { /* bỏ qua */ }
        const okBank = await rpc('set_order_bank', { p_order_id: id, p_bank: { id: bank.id, bank: bank.bank, number: bank.number, name: bank.name || '' } }).then(() => true, () => false)
        if (!okBank) toast('Hóa đơn đã lưu nhưng chưa ghi được tài khoản nhận. Máy chủ cần chạy server/tai_khoan_nhan_ck.sql; có thể chọn lại trong chi tiết đơn hàng.', true)
      }
      setPaidId(id)
      if (method === 'Chuyển khoản') showOnDisplay({ kind: 'paid', amount: onDebt ? prepaid : total })
      else if (qrOn) showOnDisplay({ kind: 'clear' })   // đã hiện QR nhưng khách trả cách khác
      setQrOn(null)
      if (draft) { await rpc('pos_draft_delete', { p_id: draft.id }).catch(() => {}); loadDrafts() }   // đơn tạm đã hoàn thành
      resetCart()
      setMtab('pick')
      loadLive()
    }
  }
  /** Màn hình khách (#/man-hinh-khach trên máy riêng): hiện mã QR / "Cảm ơn". Máy chủ chưa chạy server/man_hinh_khach.sql thì bỏ qua */
  function showOnDisplay(p) {
    const wid = currentWarehouseId()
    if (wid) rpc('qr_display_set', { p_warehouse_id: wid, p: { ...p, at: Date.now() } }).catch(() => {})
  }
  // Tự tắt mã QR trên màn hình khách khi: đổi sang cách trả khác, đổi tài khoản nhận, số tiền thay đổi, bỏ / hủy đơn, rời trang Bán hàng
  const qrAmt = onDebt ? prepaid : total
  const qrBank = bankAccounts().find((x) => x.id === bankId)?.number
  useEffect(() => {
    if (!qrOn) return
    if (method !== 'Chuyển khoản' || !cart.length || qrAmt !== qrOn.amount || String(qrBank) !== String(qrOn.number)) hideQrOnDisplay()
  }, [qrOn, method, cart.length, qrAmt, qrBank])
  const qrOnRef = useRef(null); qrOnRef.current = qrOn
  useEffect(() => () => { if (qrOnRef.current) showOnDisplay({ kind: 'clear' }) }, [])
  useEffect(() => {
    const bye = () => { if (qrOnRef.current) showOnDisplay({ kind: 'clear' }) }
    window.addEventListener('pagehide', bye)
    return () => window.removeEventListener('pagehide', bye)
  }, [])
  function hideQrOnDisplay() { showOnDisplay({ kind: 'clear' }); setQrOn(null) }
  function resetCart() {
    try { localStorage.removeItem(cartStorageKey) } catch { /* storage can be unavailable in private mode */ }
    setCart([]); setCustomer(null); setDiscount(0); setGiven(0); setMethod('Tiền mặt'); setDraft(null); setVoucherCodes([]); setVouchers({}); setOnDebt(false); setPrepaid(0); setEditInfo(null)
  }

  function cancelCurrentCart() {
    if (!cart.length && !customer && !discount && !voucherCodes.length) return
    if (!confirm('Hủy giỏ hàng hiện tại? Các sản phẩm và thông tin thanh toán trong giỏ sẽ bị xóa.')) return
    resetCart()
    toast('Đã hủy giỏ hàng')
  }

  /** Lưu giỏ hiện tại thành đơn tạm (cập nhật đơn tạm đang tiếp tục nếu có), rồi làm trống giỏ */
  async function saveDraft(quiet) {
    if (!cart.length) return null
    const id = await attempt(() => rpc('pos_draft_save', { p: {
      id: draft?.id ?? null, customer_id: customer?.id ?? null, total, item_count: cart.reduce((s, l) => s + l.qty, 0),
              data: { lines: cart.map((l) => ({ product_id: l.p.id, unit_id: l.unit?.id ?? null, name: displayName(l.p), qty: l.qty, price: l.price, deal_id: l.dealId, batch_id: l.batchId })),
        discount, method, given, voucher_codes: voucherCodes, bank_id: bankId }
    } }))
    if (!id) return null
    const list = await loadDrafts()
    const code = list.find((d) => Number(d.id) === Number(id))?.code || ''
    if (!quiet) toast(`Đã lưu đơn tạm ${code}. Mở "Đơn tạm" để tiếp tục khi cần.`)
    resetCart()
    return id
  }

  /** Tiếp tục đơn tạm: nạp lại giỏ theo giá / tồn kho / ưu đãi HIỆN TẠI */
  async function resumeDraft(d) {
    if (cart.length && draft?.id !== d.id) { if (!(await saveDraft(true))) return; toast('Giỏ đang bán dở đã được lưu thành đơn tạm') }
    const lines = d.data?.lines || []
    const ids = lines.map((l) => l.product_id)
    let prods = products.filter((p) => ids.includes(p.id))
    const missingIds = ids.filter((i) => !prods.some((p) => p.id === i))
    if (missingIds.length) prods = prods.concat(await q(sb.from('products').select('*').in('id', missingIds)).catch(() => []))
    const notes = []
    const used = {}
    const dealUsed = {}
    const next = []
    for (const l of lines) {
      const p = prods.find((x) => x.id === l.product_id)
      if (!p || !p.active) { notes.push(`${l.name || 'Sản phẩm #' + l.product_id}: đã ngừng bán`); continue }
      const a = (stock[p.id]?.qty || 0) - (used[p.id] || 0)
      const unit = l.unit_id ? productUnits.find((x) => Number(x.id) === Number(l.unit_id) && Number(x.product_id) === Number(p.id)) : null
      if (l.unit_id && !unit) { notes.push(`${l.name || displayName(p)}: đơn vị bán cũ không còn tồn tại`); continue }
      const factor = unit?.conversion_factor || 1
      let qty = Math.min(l.qty, Math.floor(Math.max(0, a) / factor))
      if (qty < l.qty) notes.push(`${displayName(p)}: chỉ còn ${Math.max(0, a)} (đơn tạm ${l.qty})`)
      if (qty <= 0) continue
      let dealId = null; let price = p.sale_price
      if (l.deal_id) {
        const dl = deals.find((x) => x.id === l.deal_id && dealApplicable(x))
        const rem = dl ? dealRemaining(dl) : null
        if (dl && (rem == null || rem - (dealUsed[dl.id] || 0) > 0)) {
          const q2 = rem == null ? qty : Math.min(qty, rem - (dealUsed[dl.id] || 0))
          dealUsed[dl.id] = (dealUsed[dl.id] || 0) + q2
          next.push({ key: `${lineKey(p.id, dl.id, l.batch_id)}-${unit?.id || 'base'}`, p, unit, qty: q2, price: dl.deal_price, dealId: dl.id, batchId: l.batch_id || null })
          qty -= q2
          if (qty > 0) notes.push(`${displayName(p)}: hết suất ưu đãi cho ${qty} sp, tính giá thường`)
        } else notes.push(`${displayName(p)}: ưu đãi đã kết thúc, tính giá thường`)
        dealId = null
      }
      if (qty > 0) {
        if (!l.deal_id && l.price !== price) notes.push(`${displayName(p)}: giá đổi ${vnd(l.price)} → ${vnd(price)}`)
        const k = `${lineKey(p.id, dealId, l.batch_id)}-${unit?.id || 'base'}`
        const j = next.findIndex((x) => x.key === k)
        if (j >= 0) next[j] = { ...next[j], qty: next[j].qty + qty }
        else next.push({ key: k, p, unit, qty, price: unit?.sale_price ?? price, dealId, batchId: l.batch_id || null })
      }
      used[p.id] = (used[p.id] || 0) + Math.min(l.qty, Math.floor(Math.max(0, a) / factor)) * factor
    }
    let cus = null
    if (d.customer_id) cus = (await q(sb.from('customers').select('*').eq('id', d.customer_id).limit(1)).catch(() => []))[0] || null
    setCart(next); setCustomer(cus)
    setDiscount(Number(d.data?.discount) || 0)
    setVoucherCodes(Array.isArray(d.data?.voucher_codes) ? d.data.voucher_codes : d.data?.voucher_code ? [d.data.voucher_code] : []); setVouchers({})
    setMethod(d.data?.method || 'Tiền mặt'); setGiven(Number(d.data?.given) || 0)
    if (d.data?.bank_id && bankAccounts().some((b) => b.id === d.data.bank_id)) setBankId(d.data.bank_id)
    setDraft({ id: d.id, code: d.code, user_name: d.user_name, mine: d.mine })
    setShowDrafts(false)
    toast(notes.length ? `Đã mở đơn tạm ${d.code}. Lưu ý: ${notes.join('; ')}` : `Đã mở đơn tạm ${d.code}`, notes.length > 0)
  }
  async function deleteDraft(d) {
    const ok = await attempt(async () => { await rpc('pos_draft_delete', { p_id: d.id }); return true })
    if (ok) {
      if (draft?.id === d.id) setDraft(null)
      loadDrafts(); toast(`Đã xóa đơn tạm ${d.code}`)
    }
  }

  const today = dayStart()
  const warnDays = app.settings.expiry_warning_days || 90
  const pickLine = picking && cart.find((l) => l.key === picking)

  if (!products) return html`<${Loading} />`
  const cartCount = cart.reduce((s, l) => s + l.qty, 0)
  const catName = (id) => { const c = cats.find((x) => Number(x.id) === Number(id)); return c ? c.name : '' }
  return html`<div class="pos" data-tab=${mtab}>
    <div class="pos-head">
      <div class="row"><h1 style="margin:0" class="grow">Bán hàng</h1>
        ${(app.locations?.warehouses?.length > 1) && (isAdmin()
          ? html`<select class="soft" style="max-width:180px" title="Admin: chọn kho đang bán (bán & nhập trừ/cộng vào kho này)"
              value=${tillWh || ''} onChange=${(e) => { const id = Number(e.target.value) || null; setTillWarehouse(id); setTillWh(id); loadLive().catch(() => {}) }}>
              ${app.locations.warehouses.map((w) => html`<option value=${w.id}>🏪 ${w.name}</option>`)}</select>`
          : html`<span class="tag" title="Kho bạn được phân công bán">🏪 ${warehouseName(tillWh) || 'Kho mặc định'}</span>`)}
        <button class="soft" title="Hiện mã QR web khách để khách quét cài app" onClick=${() => setShowKhachQr(true)}>📱 App Khách</button>
        <button class="soft" onClick=${() => { loadDrafts(); setShowDrafts(true) }}>📋 Đơn tạm${drafts.length ? ` (${drafts.length})` : ''}</button></div>
      ${showKhachQr && html`<${KhachQrModal} onClose=${() => setShowKhachQr(false)} />`}
      ${reqFor && html`<${QuickTransferRequest} product=${reqFor.p} fromWh=${reqFor.wid} fromName=${reqFor.name} avail=${reqFor.qty} onClose=${() => setReqFor(null)} />`}
      ${bankQr && html`<${BankQrModal} ...${bankQr} onClose=${() => setBankQr(null)} />`}
      <div class="pos-tabs" role="tablist">
        <button role="tab" class=${mtab === 'pick' ? 'on' : ''} onClick=${goToProducts}>🛍️ Chọn hàng</button>
        <button role="tab" class=${mtab === 'cart' ? 'on' : ''} onClick=${goToCart}>🛒 Giỏ hàng${cartCount ? html` <span class="pos-tab-n">${cartCount}</span>` : ''}</button>
      </div>
    </div>
    <div class="col pos-pick">
      <div class="pos-search-row"><input ref=${searchRef} autofocus placeholder="Tìm tên, mã sản phẩm, quét mã, QR khách hoặc voucher" value=${search}
        onInput=${(e) => setSearch(e.target.value)} onKeyDown=${onSearchKey} />
        <button type="button" class="pos-scan-btn qr-btn" title="Quét mã bằng camera" aria-label="Quét mã bằng camera" onClick=${() => { setScannerPurpose('all'); setScannerOpen(true) }}><${QrIcon} size=${24} /></button></div>
      ${!search.trim() && html`<button type="button" class="soft" aria-expanded=${showList} onClick=${() => setShowList(!showList)}>${showList ? 'Ẩn danh sách sản phẩm' : 'Xem danh sách sản phẩm'}</button>`}
      ${showList && cats.length > 0 && !search.trim() && html`<${CategoryChips} cats=${cats} items=${chipItems} value=${catF} onChange=${setCatF} />`}
      ${showList && !search.trim() && stockLoaded && outCount > 0 && html`<div class="row small muted">
        <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap"><input type="checkbox" style="width:auto;margin:0" checked=${inStockOnly} onChange=${(e) => setInStockOnly(e.target.checked)} />
          Chỉ hiện hàng còn bán</label>
        <span>${inStockOnly ? `(đang ẩn ${num(outCount)} sản phẩm đã hết hàng)` : `(${num(outCount)} sản phẩm đã hết hàng hiện ở cuối)`}</span></div>`}
      <div class="pgrid">${(related.length ? [...filtered, null, ...related] : filtered).map((p) => {
        if (!p) return html`<div class="rel-head" key="rel"><b>Sản phẩm liên quan</b>${filtered.length ? '' : html` <span class="muted small">chưa có món khớp hẳn “${search.trim()}”</span>`}</div>`
        const a = avail(p) - inCart(p.id)
        const scanCode = search.trim().toLowerCase()
        const scanUnit = scanCode && productUnits.find((u) => Number(u.product_id) === Number(p.id) &&
          [u.sku, u.barcode].some((v) => String(v || '').trim().toLowerCase() === scanCode))
        const scanFactor = Number(scanUnit?.conversion_factor) || 1
        const exp = stock[p.id]?.exp
        // Tồn từng kho khác, hiện theo tên kho (để biết xin chuyển ở đâu)
        const others = (stock[p.id]?.others || []).map((o) => ({ wid: Number(o.wid), qty: Number(o.qty), name: warehouseName(Number(o.wid)) || 'Kho #' + o.wid }))
        const d = dealFor(p)
        const rem = d ? dealRemaining(d) : null
        const pct = d ? Math.round((p.sale_price - d.deal_price) * 100 / p.sale_price) : 0
        const cardPrice = scanUnit?.sale_price ?? p.sale_price
        const nIn = inCart(p.id)
        return html`<div key=${p.id} class=${'pcard' + (a < scanFactor ? ' off' : '') + (nIn ? ' incart' : '')} onClick=${() => a >= scanFactor && addFromProductCard(p)}>
          ${d && html`<span class="dealtag">${dealKindLabel(d.kind)} -${pct}%</span>`}
          <div class="pc-img"><${ProductImg} p=${p} ratio=${1.6} /></div>
          <div class="bold small pc-name" style="line-height:1.3">${displayName(p)}</div>
          ${d && !scanUnit ? html`<div class="pc-price"><span class="deal">${vnd(d.deal_price)}</span> <span class="strike">${vnd(p.sale_price)}</span></div>`
              : html`<div class="pri bold pc-price">${vnd(cardPrice)}${scanUnit ? ` / ${scanUnit.unit_name}` : ''}</div>`}
          <div class="small muted pc-meta"><span class="pc-sku">${p.sku}${catName(p.category_id) ? ' · ' + catName(p.category_id) : ''} · </span>${a < scanFactor ? 'hết hàng' : `tồn ${scanUnit ? `${Math.floor(a / scanFactor)} ${scanUnit.unit_name}` : a}`}${others.map((o) => html` · <span class="pc-other">${o.name} ${num(o.qty)}</span>${tillWh ? html`<button class="pc-req" title=${'Xin chuyển từ ' + o.name + ' về kho của bạn'}
            onClick=${(e) => { e.stopPropagation(); setReqFor({ p, ...o }) }}>⇄ Xin</button>` : ''}`)}${exp ? ` • HSD ${fmtDate(exp)}` : ''}${rem != null ? ` • ${Math.max(0, rem - dealQtyInCart(d.id))} suất` : ''}</div>
          <span class="pc-add" aria-hidden="true">${nIn ? nIn : '+'}</span>
        </div>`
      })}</div>
    </div>

    <div class="card cart col" ref=${cartRef}>
      ${!cart.length && html`<div class="pos-cart-empty muted center">Giỏ hàng trống.<br /><button class="soft" style="margin-top:10px" onClick=${goToProducts}>🛍️ Chọn hàng</button></div>`}
      <div class="row"><h2 class="grow" style="margin:0">Giỏ hàng (${cart.reduce((s, l) => s + l.qty, 0)})</h2>
        ${cart.length > 0 && html`<button class="ghost sm" onClick=${cancelCurrentCart}>Hủy giỏ</button>`}</div>
      ${draft && html`<div class="alert pri small row" style="padding:8px 12px;border-radius:10px">
        <span class="grow">📋 Đang tiếp tục đơn tạm <b>${draft.code}</b>${draft.mine ? '' : ` của ${draft.user_name}`}</span>
        <button class="soft sm" title="Hủy giỏ đang mở; đơn tạm vẫn được giữ" onClick=${cancelCurrentCart}>Hủy giỏ</button></div>`}
      ${editInfo && html`<div class="alert warn small row" style="padding:8px 12px;border-radius:10px">
        <span class="grow">✏️ Đang sửa lại đơn <b>${editInfo.code}</b> — đơn cũ đã hủy (hoàn kho + điểm). Chỉnh giỏ rồi bấm <b>Thanh toán</b> để tạo đơn mới.</span></div>`}
      <div>${cart.length === 0 ? html`<div class="muted small">Chọn sản phẩm hoặc quét mã để thêm vào giỏ</div>` :
        cart.map((l) => {
          const pl = plan[l.key]
          const nLots = (lots[l.p.id] || []).length
          return html`<div class="cline" key=${l.key} style="flex-wrap:wrap">
          <div class="grow"><div class="small bold">${displayName(l.p)}</div>
            <div class="small muted">Đơn vị bán: ${l.unit?.unit_name || l.p.unit || ''}${l.unit ? ` · ${l.unit.conversion_factor} ${l.p.unit || 'đơn vị gốc'}/đơn vị` : ''}</div>
            ${l.unit && l.unit.conversion_factor > 1 && html`<div class="small muted">${l.qty} ${l.unit.unit_name} · trừ kho ${num(l.qty * l.unit.conversion_factor)} ${l.p.unit || 'đơn vị gốc'}</div>`}
            <div class="small">${l.dealId ? html`<span class="deal">${vnd(l.price)}</span> <span class="strike">${vnd(l.p.sale_price)}</span>` : html`<span class="muted">${vnd(l.price)}</span>`}</div></div>
          <div class="qty"><button class="soft sm" onClick=${() => setQty(l.key, l.qty - 1)}>−</button>
            <b style="min-width:24px;text-align:center">${l.qty}</b>
            <button class="soft sm" onClick=${() => setQty(l.key, l.qty + 1)}>+</button></div>
          <div class="right small bold" style="min-width:80px">${vnd(l.price * l.qty)}</div>
          ${l.p.track_expiry && html`<div class="lot" style="flex-basis:100%">
            <div class="row"><div class="grow">
              <div class="small muted">${l.batchId ? 'Lô đã chọn' : 'Tự động: hạn gần nhất trước'}</div>
              ${(pl?.takes || []).map((t) => {
                const days = t.b.expiry_date ? Math.round((t.b.expiry_date - today) / DAY) : null
                const cls = days == null ? '' : days <= 30 ? 'late' : days <= warnDays ? 'soon' : ''
                return html`<div class=${cls}>${t.qty} sp • HSD ${t.b.expiry_date ? fmtDate(t.b.expiry_date) : '-'}${t.b.lot_number ? ' • lô ' + t.b.lot_number : ''} • nhập ${fmtDate(t.b.created_at)}</div>`
              })}
              ${(pl?.missing || 0) > 0 && lots[l.p.id] && html`<div class="late">${l.batchId ? `Lô này thiếu ${pl.missing} sản phẩm, hãy chọn lại` : `Thiếu ${pl.missing} sản phẩm còn hạn`}</div>`}
            </div>
            ${(l.unit?.conversion_factor || 1) === 1 && (nLots > 1 || l.batchId) && html`<button class="soft sm" onClick=${() => setPicking(l.key)}>Chọn lô</button>`}</div>
          </div>`}
        </div>`
        })}</div>

      ${!customer && cart.length > 0 && cfg.enabled && html`<div class="alert pri small" style="padding:8px 12px;border-radius:10px">
        💡 Khách có số điện thoại? Nhập SĐT bên dưới để khách được tích${cfg.earnStep > 0 && subtotal >= cfg.earnStep ? ` khoảng ${num(Math.floor(subtotal / cfg.earnStep))} điểm` : ' điểm'} và nhận ưu đãi thành viên.</div>`}
      <${CustomerPicker} customer=${customer} onChange=${(c) => setCustomer(c)} onScan=${() => { setScannerPurpose('customer'); setScannerOpen(true) }} />
      ${voucherCodes.map((code) => { const v = vouchers[code]
        return html`<div key=${code} class=${'alert ' + (v?.error ? 'bad' : v ? 'ok' : 'pri')} style="padding:9px 12px;border-radius:10px">
        <div class="row"><div class="grow"><b>🎟 Voucher ${code}</b>
          ${v?.error ? html`<div class="small">${v.error}</div>` : v ? html`<div class="small">Được giảm ${vnd(v.discount || 0)}${v.min_order ? ` · đơn từ ${vnd(v.min_order)}` : ''} · hết hiệu lực sau khi thanh toán</div>` : html`<div class="small">Chọn đúng khách sở hữu và thêm hàng để kiểm tra</div>`}</div>
          <button class="ghost sm" onClick=${() => setVoucherCodes((cs) => cs.filter((c) => c !== code))}>Bỏ</button></div></div>`
      })}
      <div class="pos-discount-row">
        ${can('discount') ? html`<${Field} label="Giảm giá (đ)"><${MoneyInput} value=${discount} onChange=${(v) => setDiscount(Math.min(v, subtotal))} /><//>`
          : html`<div class="small muted">Quét voucher để giảm giá cho khách</div>`}
        <div class="pos-voucher-control"><div class="small muted">Voucher</div>
          <button class="soft qr-btn" title="Quét mã QR voucher" aria-label="Quét mã QR voucher" onClick=${() => { setScannerPurpose('voucher'); setScannerOpen(true) }}><${QrIcon} /></button></div>
      </div>
      <div class="chips">${PAYMENT_METHODS.map((m) => html`<button class=${'chip' + (method === m ? ' on' : '')} onClick=${() => setMethod(m)}>${m}</button>`)}</div>
      ${method === 'Chuyển khoản' && (bankAccounts().length ? html`<div class="pos-banks" role="radiogroup" aria-label="Tài khoản nhận chuyển khoản">
        <div class="small muted">Khách chuyển vào tài khoản:</div>
        ${bankAccounts().map((b) => html`<button type="button" role="radio" aria-checked=${bankId === b.id} class=${'pos-bank' + (bankId === b.id ? ' on' : '')} onClick=${() => setBankId(b.id)}>
          <span class="pos-bank-dot"></span><span class="grow" style="min-width:0"><b>${b.bank}</b> • ${b.number}${b.name ? html`<span class="muted small" style="display:block">${b.name}</span>` : ''}</span></button>`)}
        ${(() => {
          const b = bankAccounts().find((x) => x.id === bankId), amt = onDebt ? prepaid : total
          if (!b || !cart.length) return null
          const content = ckNote.trim() || CK_NOTE
          return html`<label class="col" style="gap:4px"><span class="small muted">Nội dung chuyển khoản</span>
            <input value=${ckNote} maxLength="25" placeholder=${CK_NOTE} onInput=${(e) => saveCkNote(e.target.value)} />
            ${cleanContent(content) !== content.trim() && html`<span class="small muted">Trong mã QR sẽ là: <b>${cleanContent(content)}</b> (ngân hàng chỉ nhận chữ không dấu)</span>`}</label>
          <button type="button" class="soft" disabled=${!bankBin(b)} title=${bankBin(b) ? '' : 'Chưa nhận ra mã ngân hàng này'}
            onClick=${() => { setBankQr({ bank: b, amount: amt, content }); showOnDisplay({ kind: 'qr', bank: { bank: b.bank, number: b.number, name: b.name || '' }, amount: amt, content }); setQrOn({ amount: amt, number: b.number }) }}>📲 Mã QR chuyển khoản${amt > 0 ? ' ' + vnd(amt) : ''}</button>
          ${qrOn && html`<button type="button" class="ghost sm" onClick=${hideQrOnDisplay} title="Khách không chuyển khoản nữa">✕ Tắt mã QR trên màn hình khách</button>`}`
        })()}
      </div>` : html`<div class="small muted">Chưa khai báo tài khoản nhận chuyển khoản (Cài đặt › Tài khoản ngân hàng).</div>`)}
      ${customer && html`<label class="row small" style="gap:8px;cursor:pointer"><input type="checkbox" checked=${onDebt} onChange=${(e) => { setOnDebt(e.target.checked); setPrepaid(0) }} />
        <span><b>Khách nợ</b> <span class="muted">(ghi phần chưa trả vào công nợ của ${customer.name})</span></span></label>`}
      ${onDebt && customer && html`<div class="grid g2"><${Field} label="Khách trả trước"><${MoneyInput} value=${prepaid} onChange=${setPrepaid} /><//>
        <div class="col" style="justify-content:flex-end"><div class="muted small">Ghi nợ</div><div class="bold bad">${vnd(debtAmount)}</div></div></div>`}
      ${!onDebt && method === 'Tiền mặt' && html`<div class="grid g2"><${Field} label="Khách đưa"><${MoneyInput} value=${given} onChange=${setGiven} /><//>
        <div class="col" style="justify-content:flex-end"><div class="muted small">Tiền thừa</div><div class="bold">${given > total ? vnd(given - total) : '-'}</div></div></div>`}
      <div class="row"><span class="muted grow">Tạm tính</span><span>${vnd(subtotal)}</span></div>
      ${(discount > 0 || voucherDiscount > 0) && html`<div class="row"><span class="muted grow">Giảm trừ</span><span>-${vnd(Math.min(subtotal, discount + voucherDiscount))}</span></div>`}
      <div class="row"><span class="bold grow">Khách cần trả</span><span class="total">${vnd(total)}</span></div>
      ${customer && cfg.enabled && html`<div class="small muted">Điểm được cộng tính theo hạng thành viên và khuyến mại đang chạy</div>`}
      <div class="row">
        <button class="soft big" style="flex:0 0 auto" disabled=${!cart.length || busy} title="Lưu đơn chưa xong để tiếp tục sau" onClick=${() => saveDraft()}>💾 Lưu tạm</button>
        <button class="big grow" disabled=${!cart.length || busy || (voucherCodes.length > 0 && voucherError)} onClick=${checkout}>${busy ? 'Đang thanh toán...' : 'Thanh toán'}</button>
      </div>
    </div>
    ${cart.length > 0 && mtab === 'pick' && html`<button class="pos-cartbar" onClick=${goToCart} aria-label="Đến giỏ hàng để thanh toán">
      <span class="pos-cartbar-icon">🛒<b>${cart.reduce((s, l) => s + l.qty, 0)}</b></span>
      <span class="grow" style="text-align:left"><span class="small" style="opacity:.85">Khách cần trả</span><br /><b style="font-size:17px">${vnd(total)}</b></span>
      <span class="pos-cartbar-go">Thanh toán ›</span>
    </button>`}
    ${showDrafts && html`<${DraftList} drafts=${drafts} current=${draft?.id} onResume=${resumeDraft} onDelete=${deleteDraft} onClose=${() => setShowDrafts(false)} />`}
    ${scannerOpen && html`<${CameraScanner} voucherOnly=${scannerPurpose === 'voucher'} continuous=${scannerPurpose === 'all'}
      title=${scannerPurpose === 'customer' ? 'Quét mã QR thành viên trên app khách' : scannerPurpose === 'all' ? 'Quét mã để bán hàng (liên tục)' : ''} onClose=${closeScanner} onDetected=${(code) => {
      // Bán hàng: quét liên tục, mỗi mã vào giỏ ngay; bấm "Xong" để tắt camera
      if (scannerPurpose === 'all') { if (/^GH-/i.test(String(code).trim())) closeScanner(); processScannedCode(code, true); return }
      closeScanner()
      if (scannerPurpose === 'voucher' && !/^BV-/i.test(String(code).trim())) return toast('Đây không phải mã QR voucher MỸ PHẨM LOAN PHƯƠNG')
      if (scannerPurpose === 'customer' && !/^BSC:/i.test(String(code).trim())) return toast('Đây không phải mã QR thành viên. Mở app khách → Thẻ thành viên để lấy mã QR.', true)
      processScannedCode(code, true)
    }} />`}
    ${pickLine && html`<${LotPicker} line=${pickLine} lots=${lots[pickLine.p.id] || []} cart=${cart} warnDays=${warnDays}
      onPick=${(bid, qn) => assignLot(pickLine.key, bid, qn)} onClose=${() => setPicking(null)} />`}
    ${paidId && html`<${BillModal} orderId=${paidId} justPaid=${true} onClose=${() => { setPaidId(null); searchRef.current?.focus() }} />`}
  </div>`
}

/** Danh sách đơn tạm: nhân viên thấy đơn của mình, quản trị viên thấy tất cả */
function DraftList({ drafts, current, onResume, onDelete, onClose }) {
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(null)
  const run = async (id, f) => { setBusy(id); try { await f() } finally { setBusy(null) } }
  return html`<${Modal} title=${`Đơn tạm (${drafts.length})`} onClose=${onClose} wide>
    ${drafts.length === 0 ? html`<div class="muted">Chưa có đơn tạm. Khi đang bán dở, bấm <b>💾 Lưu tạm</b> để lưu lại và tiếp tục sau.</div>` :
      html`<div class="col">${drafts.map((d) => html`<div key=${d.id} class="card" style=${'padding:10px 12px' + (d.id === current ? ';outline:2px solid var(--pri)' : '')}>
        <div class="row" style="flex-wrap:wrap">
          <div class="grow">
            <div><b>${d.code}</b> • <span class="bold">${vnd(d.total)}</span> • ${d.item_count} sp
              ${d.customer_name ? html` • 👤 ${d.customer_name}${d.customer_phone ? ` (${d.customer_phone})` : ''}` : html` • <span class="muted">Khách lẻ</span>`}</div>
            <div class="small muted">${d.mine ? 'Của bạn' : `Nhân viên: ${d.user_name}`} • lưu ${fmtDateTime(d.updated_at || d.created_at)}</div>
            <div class="small muted" style="margin-top:2px">${(d.data?.lines || []).map((l) => `${l.qty} × ${l.name || '#' + l.product_id}`).join(', ')}</div>
          </div>
          <div class="row">
            ${confirm === d.id ? html`<button class="danger sm" disabled=${busy === d.id} onClick=${() => run(d.id, () => onDelete(d)).then(() => setConfirm(null))}>Chắc chắn xóa</button>
              <button class="soft sm" onClick=${() => setConfirm(null)}>Thôi</button>`
              : html`<button class="soft sm" onClick=${() => setConfirm(d.id)}>Xóa</button>`}
            <button class="sm" disabled=${busy === d.id || d.id === current} onClick=${() => run(d.id, () => onResume(d))}>${d.id === current ? 'Đang mở' : 'Tiếp tục'}</button>
          </div>
        </div></div>`)}</div>`}
  <//>`
}

/** Chọn lô theo HSD in trên hộp khách mua */
function LotPicker({ line, lots, cart, warnDays, onPick, onClose }) {
  const [sel, setSel] = useState(line.batchId)
  const [qty, setQty] = useState(line.qty)
  // Số còn chọn được ở mỗi lô = tồn lô - phần các dòng đã chọn lô khác đang giữ
  const held = {}
  cart.forEach((l) => { if (l.key !== line.key && l.batchId && l.p.id === line.p.id) held[l.batchId] = (held[l.batchId] || 0) + l.qty })
  const free = (b) => Math.max(0, b.quantity - (held[b.id] || 0))
  const selLot = lots.find((b) => b.id === sel)
  const maxQ = selLot ? Math.min(line.qty, free(selLot)) : line.qty
  const today = dayStart()
  return html`<${Modal} title=${'Chọn lô theo HSD trên hộp: ' + displayName(line.p)} onClose=${onClose}>
    <div class="col">
      <div class=${'lotopt' + (sel == null ? ' on' : '')} onClick=${() => { setSel(null); setQty(line.qty) }}>
        <input type="radio" checked=${sel == null} /><div><b>Tự động (hạn gần nhất trước)</b><div class="small muted">Dùng khi không cần biết hộp thuộc lô nào</div></div></div>
      ${lots.map((b) => {
        const f = free(b)
        const days = b.expiry_date ? Math.round((b.expiry_date - today) / DAY) : null
        const color = days == null ? '' : days <= 30 ? '#b42318' : days <= warnDays ? '#b45309' : '#15803d'
        return html`<div class=${'lotopt' + (sel === b.id ? ' on' : '') + (f <= 0 ? ' off' : '')} onClick=${() => { if (f > 0) { setSel(b.id); setQty(Math.min(line.qty, f)) } }}>
          <input type="radio" checked=${sel === b.id} disabled=${f <= 0} />
          <div class="grow"><b style=${'color:' + color}>${b.expiry_date ? 'HSD ' + fmtDate(b.expiry_date) : 'Không có HSD'}</b>
            <div class="small muted">${[b.lot_number && 'Lô ' + b.lot_number, 'Nhập ' + fmtDate(b.created_at), b.supplier_name, days != null && `còn ${days} ngày`].filter(Boolean).join(' • ')}</div></div>
          <b>Còn ${f}</b></div>`
      })}
      ${sel != null && line.qty > 1 && html`<div class="row"><div class="grow">Số hộp thuộc lô này<div class="small muted">Dòng có ${line.qty} sản phẩm; phần còn lại giữ chế độ cũ (tách dòng)</div></div>
        <button class="soft sm" onClick=${() => setQty(Math.max(1, qty - 1))}>−</button><b>${qty}</b><button class="soft sm" onClick=${() => setQty(Math.min(maxQ, qty + 1))}>+</button></div>`}
      <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button>
        <button disabled=${sel != null && maxQ <= 0} onClick=${() => onPick(sel, sel == null ? line.qty : Math.max(1, Math.min(qty, maxQ)))}>Chọn</button></div>
    </div>
  <//>`
}

function CustomerPicker({ customer, onChange, onScan }) {
  const [term, setTerm] = useState('')
  const [results, setResults] = useState([])
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    const t = term.trim()
    if (t.length < 3) { setResults([]); return }
    const h = setTimeout(() => {
      q(sb.from('customers').select('*').or(`phone.ilike.%${t}%,name.ilike.%${t}%`).limit(6)).then(setResults).catch(() => {})
    }, 300)
    return () => clearTimeout(h)
  }, [term])

  if (customer) return html`<div class="row card" style="padding:10px">
    <div class="grow"><b>${customer.name}</b><div class="small muted">${customer.phone} • ${customer.points} điểm</div>
      ${isBirthdayToday(customer.birthday) && html`<div class="small deal">🎂 Hôm nay là sinh nhật khách!</div>`}</div>
    <button class="ghost sm" onClick=${() => onChange(null)}>Bỏ chọn</button></div>`
  return html`<div class="col" style="gap:6px">
    <div class="row"><input class="grow" placeholder="Khách hàng: nhập SĐT hoặc tên (để trống = khách lẻ)" value=${term} onInput=${(e) => setTerm(e.target.value)} />
      ${onScan && html`<button class="soft qr-btn" title="Quét mã QR thành viên trên app khách" aria-label="Quét mã QR thành viên" onClick=${onScan}><${QrIcon} /></button>`}
      <button class="soft sm" onClick=${() => setAdding(true)}>+ Khách</button></div>
    ${results.map((c) => html`<div class="row click" style="padding:6px 8px;border:1px solid var(--line);border-radius:10px;cursor:pointer"
      onClick=${() => { onChange(c); setTerm(''); setResults([]) }}><div class="grow"><b>${c.name}</b> <span class="muted small">${c.phone}</span></div>
      <span class="small muted">${c.points} điểm</span></div>`)}
    ${adding && html`<${CustomerForm} initialPhone=${/^\d+$/.test(term.trim()) ? term.trim() : ''} onClose=${() => setAdding(false)}
      onSaved=${(c) => { setAdding(false); onChange(c); setTerm('') }} />`}
  </div>`
}

export function CustomerForm({ initial, initialPhone = '', onClose, onSaved }) {
  const [name, setName] = useState(initial?.name || '')
  const [phone, setPhone] = useState(initial?.phone || initialPhone)
  const [address, setAddress] = useState(initial?.address || '')
  const [birthdayText, setBirthdayText] = useState(formatBirthday(initial?.birthday))
  const [gender, setGender] = useState(initial?.gender || '')
  const birthday = parseBirthday(birthdayText)
  async function save() {
    if (birthday === null) return toast('Ngày sinh không hợp lệ', true)
    const ph = phone.replace(/\D/g, '')
    if (!name.trim()) return toast('Vui lòng nhập tên khách hàng', true)
    if (ph.length < 9 || ph.length > 11) return toast('Số điện thoại không hợp lệ', true)
    const row = { name: name.trim(), phone: ph, address: address.trim(), birthday, gender }
    const saved = await attempt(async () => initial?.id
      ? (await q(sb.from('customers').update(row).eq('id', initial.id).select()))[0]
      : (await q(sb.from('customers').insert(row).select()))[0], 'Đã lưu khách hàng')
    if (saved) onSaved(saved)
  }
  return html`<${Modal} title=${initial ? 'Sửa khách hàng' : 'Thêm khách hàng'} onClose=${onClose}>
    <div class="col">
      <${Field} label="Họ tên"><input value=${name} onInput=${(e) => setName(e.target.value)} /><//>
      <${Field} label="Số điện thoại"><input inputmode="tel" value=${phone} onInput=${(e) => setPhone(e.target.value)} /><//>
      <${Field} label="Địa chỉ"><input value=${address} onInput=${(e) => setAddress(e.target.value)} /><//>
      <${Field} label="Ngày sinh (dd/mm/yyyy hoặc dd/mm nếu không rõ năm)"><input placeholder="14/03/1995" inputmode="numeric" maxlength="10" value=${birthdayText}
        style=${birthday === null ? 'border-color:#b42318' : ''} onInput=${(e) => { const v = maskBirthday(e.target.value, birthdayText); e.target.value = v; setBirthdayText(v) }} /><//>
      ${birthday === null && html`<div class="small deal">Ngày sinh không hợp lệ</div>`}
      <${Field} label="Giới tính"><${Chips} items=${GENDERS} value=${gender} onChange=${setGender} /><//>
      <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
    </div>
  <//>`
}

/** Máy quét camera trên mobile (Android và iPhone): BarcodeDetector của trình duyệt, không có thì dùng bộ đọc zxing; cùng xử lý mã như máy quét USB. */
/** continuous = quét liên tục (nhập kho): không đóng sau mỗi mã, bỏ qua cùng một mã lặp lại trong 2 giây */
export function CameraScanner({ onClose, onDetected, voucherOnly = false, title = '', continuous = false }) {
  const videoRef = useRef(null)
  const onDetectedRef = useRef(onDetected)
  const [status, setStatus] = useState('Đang chuẩn bị camera...')
  const [error, setError] = useState('')
  const [manual, setManual] = useState('')
  const [retry, setRetry] = useState(0)
  // Điều khiển camera (nếu máy hỗ trợ): zoom và đèn flash. iPhone Pro không lấy nét được ở khoảng gần -> zoom 2x để đứng xa hơn mà mã vẫn to, nét.
  const trackRef = useRef(null)
  const [zoomCap, setZoomCap] = useState(null)        // { min, max, step }
  const [zoom, setZoom] = useState(1)
  const [torchCap, setTorchCap] = useState(false)
  const [torch, setTorch] = useState(false)
  const applyZoom = (z) => { setZoom(z); trackRef.current?.applyConstraints({ advanced: [{ zoom: z }] }).catch(() => {}) }
  const toggleTorch = () => { const on = !torch; setTorch(on); trackRef.current?.applyConstraints({ advanced: [{ torch: on }] }).catch(() => setTorch(!on)) }
  useEffect(() => { onDetectedRef.current = onDetected }, [onDetected])

  useEffect(() => {
    let active = true
    let stream = null
    let timer = null
    let lastCode = '', lastAt = 0
    holdAudio(true)
    // Tắt camera chậm lại một nhịp (vừa kêu tít xong mà tắt ngay thì iPhone nuốt mất tiếng)
    const stop = () => {
      active = false
      if (timer != null) clearTimeout(timer)
      const s = stream, v = videoRef.current
      setTimeout(() => {
        s?.getTracks().forEach((track) => track.stop())
        if (v && v.srcObject === s) v.srcObject = null
        holdAudio(false)
      }, 300)
    }
    async function start() {
      setError('')
      setStatus('Đang mở camera sau...')
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Trình duyệt cần HTTPS và quyền camera. Bạn vẫn có thể nhập mã bên dưới hoặc dùng máy quét cầm tay.')
        return
      }
      try {
        const all = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code', 'data_matrix']
        // Có BarcodeDetector (Chrome Android) thì dùng của trình duyệt; không có (Safari iPhone, Firefox...) thì dùng bộ đọc zxing đóng gói sẵn
        let supported = []
        if ('BarcodeDetector' in window) {
          try { supported = window.BarcodeDetector.getSupportedFormats ? await window.BarcodeDetector.getSupportedFormats() : all } catch { supported = [] }
        }
        let formats = all.filter((format) => supported.includes(format))
        let detector
        if (formats.length) detector = new window.BarcodeDetector({ formats })
        else {
          setStatus('Đang tải bộ đọc mã...')
          const { ZxingDetector } = await import('../vendor/zxing.js')
          formats = all
          detector = new ZxingDetector({ formats })
        }
        if (!active) return
        // Xin độ phân giải cao: mặc định Safari iPhone chỉ cho ~640×480 nên mã vạch nhỏ bị nhòe, khó đọc
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
        } catch (e) {
          if (e?.name === 'NotAllowedError') throw e
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        }
        if (!active) { stream.getTracks().forEach((track) => track.stop()); return }
        // Lấy nét liên tục + zoom gợi ý (máy có camera zoom quang học / iPhone Pro) + đèn flash nếu có
        const track = stream.getVideoTracks()[0]
        trackRef.current = track
        try {
          const caps = track.getCapabilities ? track.getCapabilities() : {}
          const adv = []
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) adv.push({ focusMode: 'continuous' })
          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            const z = Math.min(caps.zoom.max, Math.max(caps.zoom.min, caps.zoom.max >= 3 ? 2 : caps.zoom.min))
            setZoomCap({ min: caps.zoom.min, max: Math.min(caps.zoom.max, 5), step: caps.zoom.step || 0.1 })
            setZoom(z)
            adv.push({ zoom: z })
          } else setZoomCap(null)
          setTorchCap(!!caps.torch); setTorch(false)
          if (adv.length) await track.applyConstraints({ advanced: adv }).catch(() => {})
        } catch { /* trình duyệt không cho điều khiển camera: vẫn quét bình thường */ }
        videoRef.current.srcObject = stream
        await videoRef.current.play()
        wakeAudio()
        if (!active) return
        setStatus('Đưa mã vạch hoặc mã QR vào giữa khung hình, cách khoảng 15–25 cm cho nét')
        const scan = async () => {
          if (!active || !videoRef.current || videoRef.current.readyState < 2) { timer = setTimeout(scan, 180); return }
          try {
            const found = await detector.detect(videoRef.current)
            if (found.length && found[0].rawValue) {
              const code = found[0].rawValue.trim()
              if (continuous) {
                const now = Date.now()
                if (code !== lastCode || now - lastAt > 2000) { lastCode = code; lastAt = now; beep(); onDetectedRef.current?.(code); setStatus(`Đã quét ${code}. Đưa mã tiếp theo vào khung hình`) }
                else lastAt = now
                timer = setTimeout(scan, 400)
                return
              }
              // Kêu trước, tắt camera sau một nhịp: tắt camera đúng lúc kêu làm iPhone nuốt mất tiếng tít
              beep()
              stop()
              onDetectedRef.current?.(code)
              return
            }
          } catch { /* frame chưa đọc được; thử khung hình kế tiếp */ }
          if (active) timer = setTimeout(scan, 180)
        }
        scan()
      } catch (e) {
        const message = e?.name === 'NotAllowedError' ? 'Chưa được cấp quyền camera. Hãy cho phép camera trong trình duyệt rồi bấm Thử lại.'
          : e?.name === 'NotFoundError' ? 'Không tìm thấy camera trên thiết bị này.'
            : e?.message || 'Không mở được camera.'
        setError(message)
        setStatus('Camera chưa sẵn sàng')
      }
    }
    start()
    return stop
  }, [retry])

  return html`<${Modal} title=${title || (voucherOnly ? 'Quét QR voucher riêng cho khách' : 'Quét mã để bán hàng')} onClose=${onClose}>
    <div class="col camera-scanner">
      <div class="camera-view">
        <video ref=${videoRef} playsInline muted aria-label="Hình ảnh camera quét mã"></video>
        ${!error && html`<div class="camera-guide" aria-hidden="true"></div>`}
        ${!error && torchCap && html`<button type="button" class=${'camera-torch' + (torch ? ' on' : '')} aria-label="Bật/tắt đèn" title="Bật/tắt đèn" onClick=${toggleTorch}>🔦</button>`}
      </div>
      ${!error && zoomCap && html`<div class="camera-zoom">
        <span class="small muted">Zoom</span>
        ${[1, 1.5, 2, 3].filter((z) => z >= zoomCap.min - 0.01 && z <= zoomCap.max + 0.01).map((z) => html`<button type="button" class=${Math.abs(zoom - z) < 0.05 ? 'on' : ''} onClick=${() => applyZoom(z)}>${String(z).replace('.', ',')}x</button>`)}
        <input type="range" min=${zoomCap.min} max=${zoomCap.max} step=${zoomCap.step} value=${zoom} aria-label="Mức zoom" onInput=${(e) => applyZoom(Number(e.target.value))} />
      </div>`}
      <div class=${error ? 'small bad' : 'small muted'}>${error || (voucherOnly ? 'Đưa QR voucher của đúng khách vào giữa khung hình' : status)}</div>
      ${error && html`<button class="soft" onClick=${() => setRetry((n) => n + 1)}>Thử mở camera lại</button>`}
      <div class="camera-manual">
        <label class="f">Hoặc nhập mã / dùng máy quét cầm tay
          <input value=${manual} onInput=${(e) => setManual(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && manual.trim()) { beep(); onDetectedRef.current?.(manual.trim()); if (continuous) setManual('') } }} />
        </label>
        ${!continuous && html`<button disabled=${!manual.trim()} onClick=${() => { beep(); onDetectedRef.current?.(manual.trim()) }}>Dùng mã này</button>`}
      </div>
      ${continuous && html`<button onClick=${onClose}>Xong</button>`}
    </div>
  <//>`
}
