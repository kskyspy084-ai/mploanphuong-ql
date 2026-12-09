// Đồng bộ hóa đơn bán hàng từ KiotViet sang BeautyStore.
// Đọc hóa đơn KiotViet (qua Worker - khóa API nằm trong Worker), ghép sản phẩm theo mã hàng / mã vạch / tên,
// rồi tạo hóa đơn BeautyStore bằng đúng lõi thanh toán (trừ kho theo lô FEFO/FIFO, giá vốn theo lô, tích điểm).
// Hóa đơn giữ nguyên mã KiotViet nên đồng bộ lại nhiều lần không bị trùng.
import { html, useState, useMemo, useEffect, sb, q, rpc, allRows, app, can, num, vnd, fmtDateTime, toast, imageServer, importImageToServer, saveSetting, PAYMENT_METHODS, Chips } from '../lib.js'
import { readXlsx, toDateTime, toNumber } from './import.js'

const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Chữ không dấu, chữ thường, gộp khoảng trắng - để so tên sản phẩm */
export const normName = (s) => String(s || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim()
const normPhone = (raw) => {
  let d = String(raw || '').replace(/\D/g, '')
  if (d.startsWith('84') && d.length === 11) d = '0' + d.slice(2)
  if (d.length === 9 && !d.startsWith('0')) d = '0' + d
  return d
}
/** Giờ KiotViet (giờ Việt Nam, thường không kèm múi giờ) -> mili-giây */
export const kvTime = (s) => {
  const t = String(s || '')
  return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(t) ? t : t.replace(/(\.\d{3})\d*$/, '$1') + '+07:00')
}

/** Bảng tra sản phẩm: mã hàng (SKU), mã vạch, tên (không dấu), tên + phân loại */
export function productIndex(products) {
  const bySku = new Map(), byBarcode = new Map(), byName = new Map()
  for (const p of products) {
    if (p.sku) bySku.set(String(p.sku).trim().toLowerCase(), p)
    if (p.barcode) byBarcode.set(String(p.barcode).trim(), p)
    const n1 = normName(p.name)
    const n2 = p.variant ? normName(`${p.name} ${p.variant}`) : ''
    for (const n of [n1, n2]) if (n) { if (!byName.has(n)) byName.set(n, []); byName.get(n).push(p) }
  }
  return { bySku, byBarcode, byName }
}
/** Ghép một dòng hóa đơn KiotViet với sản phẩm BeautyStore -> { p, how } hoặc null */
export function matchItem(idx, it) {
  const code = String(it.code || '').trim()
  if (code) {
    const s = idx.bySku.get(code.toLowerCase()); if (s) return { p: s, how: 'mã hàng' }
    const b = idx.byBarcode.get(code); if (b) return { p: b, how: 'mã vạch' }
  }
  const bc = String(it.barcode || '').trim()
  if (bc) {
    const b = idx.byBarcode.get(bc); if (b) return { p: b, how: 'mã vạch' }
    const s = idx.bySku.get(bc.toLowerCase()); if (s) return { p: s, how: 'mã vạch' }
  }
  const byN = idx.byName.get(normName(it.name))
  if (byN?.length === 1) return { p: byN[0], how: 'tên' }
  if (byN?.length > 1) { const active = byN.filter((p) => p.active); if (active.length === 1) return { p: active[0], how: 'tên' } }
  return null
}
/** Đơn giá thực của một dòng (đã trừ giảm giá dòng) */
export const unitPriceOf = (it) => {
  if (it.subTotal != null && it.quantity > 0) return Math.max(0, Math.round(it.subTotal / it.quantity))
  return Math.max(0, Math.round((it.price || 0) - (it.discount || 0)))
}

/**
 * Đọc file Excel "Xuất file › File chi tiết" ở màn Hóa đơn KiotViet -> hóa đơn cùng dạng với API.
 * Mỗi dòng là một sản phẩm; cùng Mã hóa đơn gộp thành một hóa đơn.
 */
export async function parseKiotVietExcel(file) {
  const rows = await readXlsx(file)
  const head = (rows[0] || []).map((h) => normName(h))
  const col = (name) => head.indexOf(normName(name))
  const need = ['Mã hóa đơn', 'Thời gian', 'Mã hàng', 'Tên hàng', 'Số lượng']
  const miss = need.filter((n) => col(n) < 0)
  if (miss.length) throw new Error('File không phải "File chi tiết" hóa đơn KiotViet (thiếu cột: ' + miss.join(', ') + ')')
  const C = Object.fromEntries(['Mã hóa đơn', 'Thời gian', 'Tên khách hàng', 'Điện thoại', 'Người bán', 'Chi nhánh', 'Trạng thái', 'Giảm giá hóa đơn', 'Khách cần trả',
    'Tiền mặt', 'Thẻ', 'Ví', 'Chuyển khoản', 'Mã hàng', 'Mã vạch', 'Tên hàng', 'Số lượng', 'Đơn giá', 'Giảm giá', 'Giá bán', 'Thành tiền'].map((n) => [n, col(n)]))
  const val = (r, n) => (C[n] >= 0 ? r[C[n]] ?? '' : '')
  const num0 = (v) => { const n = toNumber(v); return Number.isFinite(n) ? n : 0 }
  const map = new Map()
  for (const r of rows.slice(1)) {
    const code = String(val(r, 'Mã hóa đơn')).trim()
    if (!code) continue
    let inv = map.get(code)
    if (!inv) {
      const st = normName(val(r, 'Trạng thái'))
      const pays = [['Tiền mặt', num0(val(r, 'Tiền mặt'))], ['Chuyển khoản', num0(val(r, 'Chuyển khoản'))], ['Quẹt thẻ', num0(val(r, 'Thẻ'))], ['Ví điện tử', num0(val(r, 'Ví'))]]
        .sort((a, b) => b[1] - a[1])
      inv = { code, at: toDateTime(val(r, 'Thời gian')), status: st.includes('hoan thanh') || !st ? 1 : st.includes('huy') ? 2 : 3,
        branchName: String(val(r, 'Chi nhánh')), soldByName: String(val(r, 'Người bán')),
        customerName: String(val(r, 'Tên khách hàng')), customerPhone: String(val(r, 'Điện thoại')),
        total: num0(val(r, 'Khách cần trả')), discount: num0(val(r, 'Giảm giá hóa đơn')),
        paymentMethod: pays[0][1] > 0 ? pays[0][0] : 'Tiền mặt', items: [] }
      map.set(code, inv)
    }
    const qty = num0(val(r, 'Số lượng'))
    const sell = C['Giá bán'] >= 0 ? num0(val(r, 'Giá bán')) : num0(val(r, 'Đơn giá')) - num0(val(r, 'Giảm giá'))
    inv.items.push({ code: String(val(r, 'Mã hàng')).trim(), barcode: String(val(r, 'Mã vạch')).trim(), name: String(val(r, 'Tên hàng')),
      quantity: qty, price: num0(val(r, 'Đơn giá')), discount: num0(val(r, 'Giảm giá')), subTotal: qty > 0 ? Math.round(sell * qty) : null })
  }
  return [...map.values()]
}

/** Dấu vân tay của hóa đơn: tổng tiền + sản phẩm:số lượng (để nhận ra hóa đơn đã nhập tay với mã khác) */
const fingerprint = (total, lines) => Math.round(total) + '|' + lines.map(([pid, q2]) => pid + ':' + q2).sort().join(',')

/** Phân tích hóa đơn KiotViet: ghép sản phẩm, khách, phát hiện đã đồng bộ / đã nhập tay / cần hủy */
export async function analyzeInvoices(invoices, onBusy = () => {}) {

  onBusy('Đang ghép sản phẩm...')
  const products = await allRows((f, t2) => sb.from('products').select('id,sku,barcode,name,variant,sale_price,cost_price,active').order('id').range(f, t2))
  const idx = productIndex(products)

  // Hóa đơn đã có trong BeautyStore (cùng mã) -> bỏ qua
  const codes = invoices.map((i) => i.code).filter(Boolean)
  const existing = new Map()     // mã -> hóa đơn BeautyStore
  for (let i = 0; i < codes.length; i += 150) {
    const found = await q(sb.from('orders').select('id,code,status').in('code', codes.slice(i, i + 150)))
    found.forEach((o) => existing.set(o.code, o))
  }
  // Khách theo số điện thoại
  const phones = [...new Set(invoices.map((i) => normPhone(i.customerPhone)).filter((p) => p.length >= 9))]
  const custByPhone = new Map()
  for (let i = 0; i < phones.length; i += 150) {
    const found = await q(sb.from('customers').select('id,name,phone').in('phone', phones.slice(i, i + 150)))
    found.forEach((c) => custByPhone.set(c.phone, c))
  }
  // Khách KiotViet không có số điện thoại nhưng có tên: ghép theo tên (chỉ khi tên khớp đúng 1 khách BeautyStore)
  const custByName = new Map()
  if (invoices.some((i) => !normPhone(i.customerPhone) && i.customerName && normName(i.customerName) !== 'khach le')) {
    const all = await allRows((f, t2) => sb.from('customers').select('id,name,phone').order('id').range(f, t2))
    all.forEach((c) => { const k = normName(c.name); custByName.set(k, custByName.has(k) ? null : c) })
  }

  // Hóa đơn bán trực tiếp trên BeautyStore cùng thời gian (mã khác): có thể chính là hóa đơn KiotViet đã nhập tay
  onBusy('Đang đối chiếu hóa đơn đã nhập tay...')
  const times = invoices.map((i) => i.at).filter(Number.isFinite)
  const manual = new Map()     // dấu vân tay -> [hóa đơn BeautyStore]
  if (times.length) {
    const lo = Math.min(...times) - 36 * 3600000, hi = Math.max(...times) + 36 * 3600000
    const own = (await allRows((f, t2) => sb.from('orders').select('id,code,total,created_at,status').gte('created_at', lo).lte('created_at', hi).order('id').range(f, t2)))
      // bỏ hóa đơn đã đồng bộ từ KiotViet (mã dạng HD037352) - chỉ xét hóa đơn bán trực tiếp trên BeautyStore
      .filter((o) => o.status !== 'CANCELLED' && !codes.includes(o.code) && !/^HD\d{6}$/.test(o.code))
    const items = []
    for (let i = 0; i < own.length; i += 150) items.push(...await q(sb.from('order_items').select('order_id,product_id,quantity').in('order_id', own.slice(i, i + 150).map((o) => o.id))))
    for (const o of own) {
      const agg = new Map()
      items.filter((it) => it.order_id === o.id).forEach((it) => agg.set(it.product_id, (agg.get(it.product_id) || 0) + it.quantity))
      const key = fingerprint(o.total, [...agg.entries()])
      if (!manual.has(key)) manual.set(key, [])
      manual.get(key).push(o)
    }
  }

  return invoices.map((inv) => {
    const lines = inv.items.filter((it) => it.quantity > 0).map((it) => ({ it, m: matchItem(idx, it), price: unitPriceOf(it) }))
    const missing = lines.filter((l) => !l.m)
    const phone = normPhone(inv.customerPhone)
    const subtotal = lines.filter((l) => l.m).reduce((s, l) => s + l.price * l.it.quantity, 0)
    const bs = existing.get(inv.code)
    // Hóa đơn đã đồng bộ nhưng sau đó bị hủy trên KiotViet -> hủy theo bên BeautyStore
    let status = bs ? (inv.status === 2 && bs.status !== 'CANCELLED' ? 'tocancel' : 'done') : inv.status === 2 ? 'cancelled' : inv.status !== 1 ? 'other'
      : !lines.length ? 'empty' : missing.length ? 'missing' : 'ready'
    let manualOf = null
    if (status === 'ready') {
      const agg = new Map()
      lines.forEach((l) => agg.set(l.m.p.id, (agg.get(l.m.p.id) || 0) + l.it.quantity))
      const cands = manual.get(fingerprint(subtotal - Math.min(inv.discount || 0, subtotal), [...agg.entries()])) || []
      // hóa đơn BeautyStore gần giờ nhất, trong vòng 36 giờ; mỗi hóa đơn chỉ khớp một lần
      const best = cands.filter((o) => Math.abs(o.created_at - inv.at) <= 36 * 3600000).sort((a, b) => Math.abs(a.created_at - inv.at) - Math.abs(b.created_at - inv.at))[0]
      if (best) { manualOf = best.code; status = 'manual'; cands.splice(cands.indexOf(best), 1) }
    }
    return { inv, lines, missing, status, manualOf, bsOrder: bs || null, phone, customer: phone ? custByPhone.get(phone) || null : (custByName.get(normName(inv.customerName)) || null), subtotal, at: inv.at }
  })
}

/** Tạo khách mới (có số điện thoại) rồi tạo hóa đơn BeautyStore cho các dòng đã phân tích -> { res, newCustomers } */
export async function syncInvoices(todo, { history = false, awardPoints = true } = {}, onBusy = () => {}) {
  const newCust = new Map()
  todo.forEach((r) => { if (!r.customer && r.phone.length >= 9 && r.phone.length <= 11) newCust.set(r.phone, r.inv.customerName || 'Khách ' + r.phone) })
  const custId = new Map()
  const list = [...newCust.entries()]
  for (let i = 0; i < list.length; i += 200) {
    onBusy(`Đang tạo ${list.length} khách hàng mới...`)
    const part = list.slice(i, i + 200)
    await q(sb.from('customers').upsert(part.map(([phone, name]) => ({ name, phone })), { onConflict: 'phone', ignoreDuplicates: true }))
    ;(await q(sb.from('customers').select('id,phone').in('phone', part.map(([phone]) => phone)))).forEach((c) => custId.set(c.phone, c.id))
  }
  const payload = todo.map((r) => {
    const lines = r.lines.filter((l) => l.m)
    const subtotal = lines.reduce((s, l) => s + l.price * l.it.quantity, 0)
    const discount = Math.min(Math.max(0, Math.round(r.inv.discount || 0)), subtotal)
    return {
      code: r.inv.code, created_at: r.at,
      customer_id: r.customer?.id ?? custId.get(r.phone) ?? null,
      discount, points_used: 0,
      payment_method: PAYMENT_METHODS.includes(r.inv.paymentMethod) ? r.inv.paymentMethod : 'Tiền mặt', amount_paid: 0,
      note: ['Đồng bộ từ KiotViet', r.inv.soldByName && 'NV ' + r.inv.soldByName, r.missing.length && `bỏ ${r.missing.length} dòng không khớp`]
        .filter(Boolean).join(' • '),
      deduct_stock: !history, award_points: !history && awardPoints,
      lines: lines.map((l) => ({ product_id: l.m.p.id, quantity: l.it.quantity, unit_price: l.price, unit_cost: history ? l.m.p.cost_price : null }))
    }
  })
  const res = []
  for (let i = 0; i < payload.length; i += 50) {
    onBusy(`Đang tạo hóa đơn ${i + 1}–${Math.min(i + 50, payload.length)} / ${payload.length}...`)
    res.push(...await rpc('import_orders', { p_orders: payload.slice(i, i + 50) }))
  }
  return { res, newCustomers: list.filter(([phone]) => custId.has(phone)).length }
}

/** Hủy trên BeautyStore các hóa đơn đã đồng bộ mà KiotViet đã hủy (hoàn kho, hoàn điểm) -> [{code, ok, error}] */
export async function cancelInvoices(rows, onBusy = () => {}) {
  const out = []
  for (const r of rows) {
    onBusy(`Đang hủy hóa đơn ${r.inv.code}...`)
    try { await rpc('cancel_order', { p_order_id: r.bsOrder.id, p_reason: 'Đã hủy trên KiotViet (đồng bộ)' }); out.push({ code: r.inv.code, ok: true }) }
    catch (e) { out.push({ code: r.inv.code, ok: false, error: e.message || String(e) }) }
  }
  return out
}

const STATUS = { ready: ['Sẵn sàng', 'ok'], done: ['Đã đồng bộ', 'pri'], tocancel: ['Đã hủy trên KiotViet – sẽ hủy theo', 'warn'], cancelledNow: ['Vừa hủy theo KiotViet', 'ok'], manual: ['Đã nhập tay trên MỸ PHẨM LOAN PHƯƠNG', 'pri'], missing: ['Thiếu sản phẩm', 'warn'], cancelled: ['Đã hủy trên KiotViet', 'bad'],
  other: ['Chưa hoàn thành', 'bad'], empty: ['Không có hàng', 'bad'], synced: ['Vừa đồng bộ', 'ok'], failed: ['Lỗi', 'bad'] }

function InvoiceSync() {
  const today = ymd(new Date())
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [mode, setMode] = useState('deduct')          // deduct: trừ tồn kho như bán thật | history: chỉ lưu lịch sử
  const [awardPoints, setAwardPoints] = useState(true)
  const [skipMissing, setSkipMissing] = useState(false) // bỏ dòng không ghép được, vẫn tạo hóa đơn với các dòng còn lại
  const [includeManual, setIncludeManual] = useState(false) // vẫn tạo hóa đơn "đã nhập tay" (mặc định bỏ qua để không trừ kho 2 lần)
  const [busy, setBusy] = useState('')
  const [rows, setRows] = useState(null)               // hóa đơn đã phân tích
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')

  const server = imageServer()
  const api = useKvApi()

  async function token() {
    const { data } = await sb.auth.getSession()
    if (!data.session?.access_token) throw new Error('Phiên đăng nhập đã hết, hãy đăng nhập lại')
    return data.session.access_token
  }

  async function load() {
    setError(''); setResult(null); setRows(null)
    if (!server) { setError('Chưa cấu hình máy chủ (Cloudflare Worker) ở Cài đặt › Máy chủ ảnh riêng. Đồng bộ KiotViet qua API chạy qua Worker này. Hoặc dùng "Nhập từ file Excel KiotViet".'); return }
    if (from > to) { setError('Ngày bắt đầu phải trước ngày kết thúc'); return }
    try {
      setBusy('Đang đọc hóa đơn từ KiotViet...')
      const r = await fetch(`${server}/kiotviet/invoices?from=${from}&to=${to}`, { headers: { Authorization: 'Bearer ' + await token() } })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(apiError(j.error) || `Máy chủ báo lỗi (mã ${r.status})`)
      await analyze((j.invoices || []).map((i) => ({ ...i, at: kvTime(i.purchaseDate) })))
    } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
  }

  /** File Excel "File chi tiết" xuất từ màn Hóa đơn KiotViet (không cần khóa API) */
  async function loadFile(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setError(''); setResult(null); setRows(null)
    try {
      setBusy('Đang đọc file ' + f.name + '...')
      const all = await parseKiotVietExcel(f)
      const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T23:59:59').getTime()
      const inRange = all.filter((i) => i.at >= t0 && i.at <= t1)
      if (!inRange.length) throw new Error(`File có ${all.length} hóa đơn nhưng không có hóa đơn nào từ ${from} đến ${to}. Hãy chọn lại ngày.`)
      await analyze(inRange)
    } catch (err) { setError(err.message || String(err)) } finally { setBusy('') }
  }

  async function analyze(invoices) { setRows(await analyzeInvoices(invoices, setBusy)) }

  const canSync = (r) => r.status === 'ready' || (r.status === 'manual' && includeManual) || (r.status === 'missing' && skipMissing && r.lines.some((l) => l.m))
  const todo = useMemo(() => (rows || []).filter(canSync), [rows, skipMissing, includeManual])
  const cancels = (rows || []).filter((r) => r.status === 'tocancel')

  async function sync() {
    if (!todo.length && !cancels.length) return
    if (!confirm((todo.length ? `Tạo ${todo.length} hóa đơn trong MỸ PHẨM LOAN PHƯƠNG${mode === 'deduct' ? ' và TRỪ TỒN KHO' : ' (chỉ lưu lịch sử, không trừ kho)'}` : '') +
      (cancels.length ? `${todo.length ? '\n' : ''}Hủy ${cancels.length} hóa đơn đã bị hủy trên KiotViet (hoàn kho, hoàn điểm)` : '') + '?')) return
    setError(''); setResult(null)
    const history = mode === 'history'
    try {
      const { res, newCustomers } = todo.length ? await syncInvoices(todo, { history, awardPoints }, setBusy) : { res: [], newCustomers: 0 }
      const cres = await cancelInvoices(cancels, setBusy)
      cres.forEach((x) => res.push({ ...x, cancel: true }))
      const byCode = new Map(res.map((x) => [x.code, x]))
      setRows((rs) => rs.map((r) => {
        const x = byCode.get(r.inv.code)
        if (!x) return r
        if (x.ok) return { ...r, status: x.cancel ? 'cancelledNow' : 'synced' }
        return /duplicate|đã có|tồn tại/i.test(x.error || '') ? { ...r, status: 'done' } : { ...r, status: 'failed', err: x.error }
      }))
      const ok = res.filter((x) => x.ok && !x.cancel).length
      setResult({ ok, failed: res.filter((x) => !x.ok).length, newCustomers, cancelled: cres.filter((x) => x.ok).length })
      toast(`Đã đồng bộ ${ok} hóa đơn`)
    } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
  }

  const counts = (rows || []).reduce((m, r) => (m[r.status] = (m[r.status] || 0) + 1, m), {})
  const shown = (rows || []).filter((r) => filter === 'all' || r.status === filter)
  const missingProducts = useMemo(() => {
    const m = new Map()
    ;(rows || []).forEach((r) => r.missing.forEach((l) => { const k = l.it.code || l.it.name; const e = m.get(k) || { ...l.it, invoices: 0 }; e.invoices++; m.set(k, e) }))
    return [...m.values()]
  }, [rows])

  return html`<div class="col">
    <div class="card col">
      <div class="muted small">Lấy hóa đơn đã bán trên KiotViet trong khoảng ngày, ghép sản phẩm theo <b>mã hàng</b>, <b>mã vạch</b> hoặc <b>tên</b>,
        rồi tạo hóa đơn trong MỸ PHẨM LOAN PHƯƠNG. Hóa đơn giữ nguyên mã KiotViet nên đồng bộ lại nhiều lần không bị trùng. Mỗi lần tối đa 31 ngày.
        Khách có số điện thoại mà chưa có trong MỸ PHẨM LOAN PHƯƠNG sẽ được <b>tạo mới</b>; khách không có số điện thoại được ghép theo tên, không có thì ghi là khách lẻ.</div>
      <div class="row">
        <label class="f">Từ ngày<input type="date" value=${from} max=${today} onInput=${(e) => setFrom(e.target.value)} /></label>
        <label class="f">Đến ngày<input type="date" value=${to} max=${today} onInput=${(e) => setTo(e.target.value)} /></label>
        <div class="chips" style="align-self:flex-end">${[['today', 'Hôm nay', 0], ['yesterday', 'Hôm qua', 1], ['7d', '7 ngày', 6]].map(([k, label, n]) => html`
          <button class="chip" onClick=${() => { const d = new Date(); d.setDate(d.getDate() - n); setFrom(ymd(d)); setTo(k === 'yesterday' ? ymd(d) : today) }}>${label}</button>`)}</div>
        ${api !== 'off' && html`<button style="align-self:flex-end" disabled=${!!busy || !api} onClick=${load}>Lấy hóa đơn KiotViet</button>`}
        <label class="btn ghost" style=${'align-self:flex-end;cursor:pointer' + (busy ? ';pointer-events:none;opacity:.5' : '')}>📄 Nhập từ file Excel KiotViet
          <input type="file" accept=".xlsx" style="display:none" onChange=${loadFile} /></label>
      </div>
      ${api === 'off' && NO_API}
      <div class="muted small">Nhập từ file: trên KiotViet vào <b>Đơn hàng › Hóa đơn</b>, chọn thời gian, bấm <b>Xuất file › File chi tiết</b>, tải file về rồi bấm "Nhập từ file Excel KiotViet". Chỉ lấy hóa đơn trong khoảng ngày đã chọn ở trên.</div>
      <div class="row small">
        <label class="row" style="gap:6px"><input type="radio" style="width:auto" checked=${mode === 'deduct'} onChange=${() => setMode('deduct')} />
          <span><b>Trừ tồn kho như bán thật</b> (xuất kho theo lô, giá vốn theo lô)</span></label>
        <label class="row" style="gap:6px"><input type="radio" style="width:auto" checked=${mode === 'history'} onChange=${() => setMode('history')} />
          <span><b>Chỉ lưu lịch sử</b> (không trừ kho, không cộng điểm)</span></label>
      </div>
      <div class="row small">
        ${mode === 'deduct' && html`<label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${awardPoints} onChange=${(e) => setAwardPoints(e.target.checked)} />
          Cộng điểm cho khách có số điện thoại</label>`}
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${skipMissing} onChange=${(e) => setSkipMissing(e.target.checked)} />
          Hóa đơn có sản phẩm không ghép được: vẫn tạo với các sản phẩm còn lại</label>
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${includeManual} onChange=${(e) => setIncludeManual(e.target.checked)} />
          Vẫn tạo hóa đơn "đã nhập tay" (cùng sản phẩm, cùng tiền với hóa đơn MỸ PHẨM LOAN PHƯƠNG gần giờ)</label>
      </div>
    </div>

    ${busy && html`<div class="card">${busy}</div>`}
    ${error && html`<div class="card" style="border-color:#e11d48;color:#9f1239">${error}</div>`}
    ${result && html`<div class="card"><b>✅ Đã tạo ${num(result.ok)} hóa đơn</b>${result.failed ? `, ${num(result.failed)} lỗi (xem cột Trạng thái)` : ''}${result.newCustomers ? `, thêm ${num(result.newCustomers)} khách mới` : ''}${result.cancelled ? `, hủy ${num(result.cancelled)} hóa đơn theo KiotViet` : ''}.</div>`}

    ${rows && html`<div class="card col">
      <div class="row">
        <div class="grow"><b>${num(rows.length)}</b> hóa đơn KiotViet • <b>${num(todo.length)}</b> sẽ tạo • ${num(counts.done || 0)} đã đồng bộ trước đó${counts.manual ? ` • ${num(counts.manual)} đã nhập tay` : ''}${counts.missing ? ` • ${num(counts.missing)} thiếu sản phẩm` : ''}${counts.cancelled ? ` • ${num(counts.cancelled)} đã hủy` : ''}</div>
        <button disabled=${!!busy || (!todo.length && !cancels.length)} onClick=${sync}>Tạo ${num(todo.length)} hóa đơn${cancels.length ? ` • hủy ${cancels.length}` : ''}</button>
      </div>
      <div class="chips">${[['all', 'Tất cả'], ...Object.keys(counts).map((k) => [k, STATUS[k][0]])].map(([k, label]) => html`
        <button class=${'chip' + (filter === k ? ' on' : '')} onClick=${() => setFilter(k)}>${label}${k === 'all' ? '' : ` (${counts[k]})`}</button>`)}</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Mã HĐ</th><th>Thời gian</th><th>Khách</th><th>Sản phẩm</th><th class="right">KiotViet</th><th class="right">MỸ PHẨM LOAN PHƯƠNG</th><th>Trạng thái</th></tr></thead>
        <tbody>${shown.slice(0, 500).map((r) => html`<tr>
          <td><b>${r.inv.code}</b>${r.inv.branchName && html`<div class="small muted">${r.inv.branchName}</div>`}</td>
          <td class="small">${fmtDateTime(r.at)}</td>
          <td class="small">${r.customer ? html`<b>${r.customer.name}</b>` : r.inv.customerName || 'Khách lẻ'}${r.phone && html`<div class="muted">${r.phone}${!r.customer ? ' • khách mới' : ''}</div>`}</td>
          <td class="small">${r.lines.map((l) => html`<div style=${l.m ? '' : 'color:#b45309'}>${l.it.quantity} × ${l.m ? l.m.p.name : l.it.name}
            ${l.m ? html`<span class="muted"> (${l.m.how})</span>` : html`<b> — không tìm thấy (${l.it.code || 'không mã'})</b>`}</div>`)}</td>
          <td class="right small">${vnd(r.inv.total)}</td>
          <td class="right small">${vnd(Math.max(0, r.subtotal - Math.min(r.inv.discount || 0, r.subtotal)))}${r.missing.length === 0 && Math.abs(r.subtotal - (r.inv.discount || 0) - r.inv.total) > 1 && html`<div class="tag warn">lệch</div>`}</td>
          <td><span class=${'tag ' + STATUS[r.status][1]}>${STATUS[r.status][0]}</span>${r.manualOf && html`<div class="small muted">trùng ${r.manualOf}</div>`}${r.err && html`<div class="small" style="color:#9f1239">${r.err}</div>`}</td>
        </tr>`)}</tbody></table>
        ${shown.length > 500 && html`<div class="small muted">Hiển thị 500 / ${num(shown.length)} dòng</div>`}
        ${!shown.length && html`<div class="muted">Không có hóa đơn</div>`}</div>
    </div>`}

    ${missingProducts.length > 0 && html`<div class="card col">
      <b>${num(missingProducts.length)} sản phẩm KiotViet chưa ghép được</b>
      <div class="small muted">Sửa <b>mã SKU</b> hoặc <b>mã vạch</b> của sản phẩm trong MỸ PHẨM LOAN PHƯƠNG cho trùng mã hàng KiotViet, rồi lấy / nhập file hóa đơn lại.</div>
      <div class="table-wrap"><table><thead><tr><th>Mã hàng KiotViet</th><th>Tên trên KiotViet</th><th class="right">Số hóa đơn</th></tr></thead>
        <tbody>${missingProducts.map((m) => html`<tr><td>${m.code || '-'}</td><td>${m.name}</td><td class="right">${m.invoices}</td></tr>`)}</tbody></table></div>
    </div>`}
  </div>`
}

// =====================================================================
// PHIẾU NHẬP HÀNG KIOTVIET -> phiếu nhập BeautyStore (cộng tồn kho theo lô, giá vốn bình quân)
// =====================================================================

/** Lấy cột theo một trong các tên (KiotViet đổi tên cột giữa các phiên bản) */
/** Cột theo một trong các tên. Tên trùng (VD "Giảm giá" của phiếu và của dòng hàng): cột phiếu nằm trước "Mã hàng", cột dòng hàng nằm sau */
const colOf = (head, names, after = -1, before = Infinity) => {
  for (const n of names) { const i = head.findIndex((h, j) => h === normName(n) && j > after && j < before); if (i >= 0) return i }
  return -1
}
const ITEM_COLS = ['pCode', 'pBarcode', 'pName', 'qty', 'price', 'discount', 'cost', 'amount', 'sale', 'unit', 'lot', 'expiry']
const RC = {
  code: ['Mã nhập hàng', 'Mã phiếu nhập', 'Mã phiếu'], time: ['Thời gian', 'Ngày nhập', 'Thời gian tạo', 'Ngày tạo'],
  supCode: ['Mã NCC', 'Mã nhà cung cấp'], supName: ['Nhà cung cấp', 'Tên NCC', 'Tên nhà cung cấp'],
  supPhone: ['Điện thoại', 'Điện thoại NCC', 'SĐT NCC', 'Số điện thoại'], status: ['Trạng thái'], branch: ['Chi nhánh'],
  total: ['Cần trả NCC', 'Tổng cộng', 'Tổng sau giảm giá'], headDiscount: ['Giảm giá phiếu nhập', 'Giảm giá phiếu', 'Giảm giá tổng'],
  pCode: ['Mã hàng'], pBarcode: ['Mã vạch'], pName: ['Tên hàng'], qty: ['Số lượng'], price: ['Đơn giá'], discount: ['Giảm giá'],
  cost: ['Giá nhập'], amount: ['Thành tiền'], sale: ['Giá bán'], unit: ['ĐVT', 'Đơn vị tính'], lot: ['Lô', 'Số lô', 'Lô_1', 'Lô 1'], expiry: ['Hạn sử dụng', 'HSD', 'Hạn sử dụng_1', 'Hạn sử dụng 1']
}
const recStatus = (text, code) => {
  const st = normName(text)
  if (st.includes('huy')) return 2
  if (st.includes('da nhap') || st.includes('hoan thanh')) return 1
  if (st) return 3
  return code === 3 ? 1 : code === 4 ? 2 : code ? 3 : 1
}

/** Đọc file Excel xuất ở màn Nhập hàng KiotViet (file có từng dòng sản phẩm) -> phiếu nhập */
export async function parseKiotVietReceiptExcel(file) {
  const rows = await readXlsx(file)
  const hr = rows.slice(0, 6).findIndex((r) => (r || []).some((h) => normName(h) === 'ma hang'))
  if (hr < 0) throw new Error('File không có cột "Mã hàng". Trên KiotViet vào Mua hàng › Nhập hàng, bấm Xuất file và chọn file CHI TIẾT (có từng sản phẩm).')
  const head = rows[hr].map((h) => normName(h))
  const pc = colOf(head, RC.pCode)
  const C = Object.fromEntries(Object.entries(RC).map(([k, names]) => [k, k === 'pCode' ? pc
    : ITEM_COLS.includes(k) ? (colOf(head, names, pc) >= 0 ? colOf(head, names, pc) : colOf(head, names))
    : (colOf(head, names, -1, pc) >= 0 ? colOf(head, names, -1, pc) : colOf(head, names))]))
  // "Giảm giá" đứng trước "Mã hàng" là giảm giá cả phiếu
  if (C.headDiscount < 0) { const d = colOf(head, ['Giảm giá'], -1, pc); if (d >= 0) C.headDiscount = d }
  const miss = ['code', 'pCode', 'qty'].filter((k) => C[k] < 0).map((k) => RC[k][0])
  if (miss.length) throw new Error('File không phải file chi tiết phiếu nhập KiotViet (thiếu cột: ' + miss.join(', ') + ')')
  const val = (r, k) => (C[k] >= 0 ? r[C[k]] ?? '' : '')
  const num0 = (v) => { const n = toNumber(v); return Number.isFinite(n) ? n : 0 }
  const map = new Map()
  for (const r of rows.slice(hr + 1)) {
    const code = String(val(r, 'code')).trim()
    if (!code) continue
    let rc = map.get(code)
    if (!rc) {
      rc = { code, at: toDateTime(val(r, 'time')), status: recStatus(val(r, 'status')), branchName: String(val(r, 'branch')),
        supplierCode: String(val(r, 'supCode')).trim(), supplierName: String(val(r, 'supName')).trim(), supplierPhone: String(val(r, 'supPhone')),
        total: C.total >= 0 ? num0(val(r, 'total')) : null, discount: num0(val(r, 'headDiscount')), items: [] }
      map.set(code, rc)
    }
    const qty = num0(val(r, 'qty'))
    const price = num0(val(r, 'price')), disc = num0(val(r, 'discount'))
    const cost = C.cost >= 0 ? num0(val(r, 'cost')) : C.amount >= 0 && qty > 0 ? num0(val(r, 'amount')) / qty : price - disc
    rc.items.push({ code: String(val(r, 'pCode')).trim(), barcode: String(val(r, 'pBarcode')).trim(), name: String(val(r, 'pName')).trim(),
      quantity: qty, unitCost: Math.max(0, Math.round(cost)), salePrice: num0(val(r, 'sale')), unit: String(val(r, 'unit')).trim(),
      lot: String(val(r, 'lot')).trim(), expiry: C.expiry >= 0 ? toDateTime(val(r, 'expiry')) || null : null })
  }
  // Giảm giá cả phiếu: nếu file có "Cần trả NCC" thì suy ra từ chênh lệch với tổng các dòng
  for (const rc of map.values()) {
    const sum = rc.items.reduce((s, it) => s + it.unitCost * it.quantity, 0)
    if (!rc.discount && rc.total != null && rc.total > 0 && rc.total < sum) rc.discount = sum - rc.total
  }
  return [...map.values()]
}

/** Phân tích phiếu nhập KiotViet: ghép sản phẩm / nhà cung cấp, phát hiện đã có / đã nhập tay / trước tồn đầu kỳ */
export async function analyzeReceipts(receipts, { createProducts = true } = {}, onBusy = () => {}) {
  onBusy('Đang ghép sản phẩm, nhà cung cấp...')
  const products = await allRows((f, t2) => sb.from('products').select('id,sku,barcode,name,variant,sale_price,cost_price,active').order('id').range(f, t2))
  const idx = productIndex(products)
  const suppliers = await allRows((f, t2) => sb.from('suppliers').select('id,name,phone').order('id').range(f, t2))
  const supByName = new Map(), supByPhone = new Map()
  suppliers.forEach((s) => { const k = String(s.name || '').trim().toLowerCase(); if (!supByName.has(k)) supByName.set(k, s); if (s.phone) supByPhone.set(normPhone(s.phone), s) })

  // Phiếu đã có: cùng mã, hoặc phiếu BeautyStore có ghi chú "KiotViet <mã>"
  const codes = receipts.map((r) => r.code)
  const existing = new Set()
  for (let i = 0; i < codes.length; i += 150) (await q(sb.from('purchase_receipts').select('code').in('code', codes.slice(i, i + 150)))).forEach((x) => existing.add(x.code))
  ;(await allRows((f, t2) => sb.from('purchase_receipts').select('note').ilike('note', 'KiotViet %').order('id').range(f, t2)))
    .forEach((x) => { const m = /^KiotViet\s+(\S+)/.exec(x.note || ''); if (m) existing.add(m[1]) })

  // Ngày chuyển tồn kho đầu kỳ (phiếu "Nhập từ Excel..."): phiếu KiotViet trước ngày này đã nằm trong tồn đầu kỳ
  const op = await q(sb.from('purchase_receipts').select('created_at').ilike('note', 'Nhập từ Excel%').order('created_at', { ascending: false }).limit(1))
  const openingAt = op[0]?.created_at || 0

  // Phiếu nhập tay trên BeautyStore gần ngày (cùng sản phẩm, cùng số lượng) -> có thể chính là phiếu KiotViet
  onBusy('Đang đối chiếu phiếu đã nhập tay...')
  const manual = new Map()
  const times = receipts.map((r) => r.at).filter(Number.isFinite)
  if (times.length) {
    const lo = Math.min(...times) - 72 * 3600000, hi = Math.max(...times) + 72 * 3600000
    const own = (await allRows((f, t2) => sb.from('purchase_receipts').select('id,code,note,created_at').gte('created_at', lo).lte('created_at', hi).order('id').range(f, t2)))
      .filter((x) => !codes.includes(x.code) && !/^KiotViet |^Nhập từ Excel/.test(x.note || ''))
    const items = []
    for (let i = 0; i < own.length; i += 150) items.push(...await q(sb.from('purchase_items').select('receipt_id,product_id,quantity').in('receipt_id', own.slice(i, i + 150).map((x) => x.id))))
    for (const x of own) {
      const agg = new Map()
      items.filter((it) => it.receipt_id === x.id).forEach((it) => agg.set(it.product_id, (agg.get(it.product_id) || 0) + it.quantity))
      const k = recFingerprint([...agg.entries()])
      if (!manual.has(k)) manual.set(k, [])
      manual.get(k).push(x)
    }
  }

  return receipts.map((rc) => {
    const lines = rc.items.filter((it) => it.quantity > 0).map((it) => ({ it, m: matchItem(idx, it) }))
    // chia giảm giá cả phiếu vào giá nhập từng dòng
    const sum = lines.reduce((s, l) => s + l.it.unitCost * l.it.quantity, 0)
    const k = sum > 0 && rc.discount > 0 ? Math.max(0, sum - rc.discount) / sum : 1
    lines.forEach((l) => { l.cost = Math.round(l.it.unitCost * k) })
    const missing = lines.filter((l) => !l.m)
    const supKey = String(rc.supplierName || '').trim().toLowerCase()
    const supplier = (supKey && supByName.get(supKey)) || (normPhone(rc.supplierPhone).length >= 9 && supByPhone.get(normPhone(rc.supplierPhone))) || null
    let status = existing.has(rc.code) ? 'done' : rc.status === 2 ? 'cancelled' : rc.status !== 1 ? 'other' : !lines.length ? 'empty'
      : openingAt && rc.at < openingAt ? 'opening' : missing.length && !createProducts ? 'missing' : 'ready'
    let manualOf = null
    if (status === 'ready' && !missing.length) {
      const agg = new Map()
      lines.forEach((l) => agg.set(l.m.p.id, (agg.get(l.m.p.id) || 0) + l.it.quantity))
      const cands = manual.get(recFingerprint([...agg.entries()])) || []
      const best = cands.sort((a, b) => Math.abs(a.created_at - rc.at) - Math.abs(b.created_at - rc.at))[0]
      if (best) { manualOf = best.code; status = 'manual'; cands.splice(cands.indexOf(best), 1) }
    }
    return { rc, lines, missing, supplier, status, manualOf, total: lines.reduce((s, l) => s + l.cost * l.it.quantity, 0) }
  })
}

/** Tạo phiếu nhập BeautyStore (kèm nhà cung cấp / sản phẩm mới) -> [{code, ok, ...}] */
export async function syncReceipts(todo, onBusy = () => {}) {
  const payload = todo.map((r) => ({
    code: r.rc.code, created_at: r.rc.at,
    ...(r.supplier ? { supplier_id: r.supplier.id } : r.rc.supplierName ? { supplier: { name: r.rc.supplierName, phone: normPhone(r.rc.supplierPhone) } } : {}),
    note: `KiotViet ${r.rc.code} (${fmtDateTime(r.rc.at)})` + (r.rc.branchName ? ' • ' + r.rc.branchName : ''),
    lines: r.lines.map((l) => ({
      ...(l.m ? { product_id: l.m.p.id } : { new_product: { sku: l.it.code || l.it.barcode, barcode: isBarcode(l.it.barcode) ? l.it.barcode : isBarcode(l.it.code) ? l.it.code : '',
        name: l.it.name, unit: l.it.unit, sale_price: l.it.salePrice || 0 } }),
      quantity: l.it.quantity, unit_cost: l.cost, lot_number: l.it.lot || '', expiry_date: l.it.expiry || null
    }))
  }))
  const res = []
  for (let i = 0; i < payload.length; i += 50) {
    onBusy(`Đang tạo phiếu nhập ${i + 1}–${Math.min(i + 50, payload.length)} / ${payload.length}...`)
    res.push(...await rpc('import_receipts', { p_receipts: payload.slice(i, i + 50) }))
  }
  return res
}

const RSTATUS = { ready: ['Sẵn sàng', 'ok'], done: ['Đã có trong MỸ PHẨM LOAN PHƯƠNG', 'pri'], manual: ['Đã nhập tay trên MỸ PHẨM LOAN PHƯƠNG', 'pri'],
  opening: ['Trước ngày chuyển tồn đầu kỳ', 'pri'], missing: ['Thiếu sản phẩm', 'warn'], cancelled: ['Đã hủy trên KiotViet', 'bad'],
  other: ['Phiếu tạm / chưa nhập', 'bad'], empty: ['Không có hàng', 'bad'], synced: ['Vừa đồng bộ', 'ok'], failed: ['Lỗi', 'bad'] }
const recFingerprint = (lines) => lines.map(([pid, q2]) => pid + ':' + q2).sort().join(',')
const isBarcode = (s) => /^\d{8,14}$/.test(String(s || ''))

function ReceiptSync() {
  const today = ymd(new Date())
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [createProducts, setCreateProducts] = useState(true)   // hàng KiotViet chưa có trong BeautyStore: tạo sản phẩm mới
  const [includeManual, setIncludeManual] = useState(false)
  const [includeOpening, setIncludeOpening] = useState(false)
  const [busy, setBusy] = useState('')
  const [rows, setRows] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const server = imageServer()
  const api = useKvApi()

  async function load() {
    setError(''); setResult(null); setRows(null)
    if (!server) { setError('Chưa cấu hình máy chủ (Cloudflare Worker) ở Cài đặt › Máy chủ ảnh riêng. Hoặc dùng "Nhập từ file Excel KiotViet".'); return }
    if (from > to) { setError('Ngày bắt đầu phải trước ngày kết thúc'); return }
    try {
      setBusy('Đang đọc phiếu nhập từ KiotViet...')
      const { data } = await sb.auth.getSession()
      if (!data.session?.access_token) throw new Error('Phiên đăng nhập đã hết, hãy đăng nhập lại')
      const r = await fetch(`${server}/kiotviet/purchaseorders?from=${from}&to=${to}`, { headers: { Authorization: 'Bearer ' + data.session.access_token } })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(r.status === 404 ? 'Worker chưa có chức năng phiếu nhập: dán lại file cloudflare-r2/worker.js mới (bản 1.2.0) rồi Deploy' : apiError(j.error) || `Máy chủ báo lỗi (mã ${r.status})`)
      await analyze((j.receipts || []).map((p) => ({
        ...p, at: kvTime(p.purchaseDate), status: recStatus(p.statusValue, p.status),
        items: p.items.map((it) => ({ ...it, unitCost: Math.max(0, Math.round((it.price || 0) - (it.discount || 0))), salePrice: 0 }))
      })))
    } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
  }

  async function loadFile(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setError(''); setResult(null); setRows(null)
    try {
      setBusy('Đang đọc file ' + f.name + '...')
      const all = await parseKiotVietReceiptExcel(f)
      const t0 = new Date(from + 'T00:00:00').getTime(), t1 = new Date(to + 'T23:59:59').getTime()
      const inRange = all.filter((r) => r.at >= t0 && r.at <= t1)
      if (!inRange.length) throw new Error(`File có ${all.length} phiếu nhập nhưng không có phiếu nào từ ${from} đến ${to}. Hãy chọn lại ngày.`)
      await analyze(inRange)
    } catch (err) { setError(err.message || String(err)) } finally { setBusy('') }
  }

  async function analyze(receipts) { setRows(await analyzeReceipts(receipts, { createProducts }, setBusy)) }

  const canSync = (r) => r.status === 'ready' || (r.status === 'manual' && includeManual) || (r.status === 'opening' && includeOpening && (!r.missing.length || createProducts))
  const todo = useMemo(() => (rows || []).filter(canSync), [rows, includeManual, includeOpening, createProducts])
  const newSuppliers = new Set(todo.filter((r) => !r.supplier && r.rc.supplierName).map((r) => r.rc.supplierName.trim().toLowerCase())).size
  const newProducts = new Set(todo.flatMap((r) => r.missing.map((l) => l.it.code || l.it.name))).size

  async function sync() {
    if (!todo.length) return
    if (!confirm(`Tạo ${todo.length} phiếu nhập trong MỸ PHẨM LOAN PHƯƠNG và CỘNG TỒN KHO?` +
      (newSuppliers ? `\n• Tạo ${newSuppliers} nhà cung cấp mới` : '') + (newProducts ? `\n• Tạo ${newProducts} sản phẩm mới (kiểm tra lại giá bán sau khi tạo)` : ''))) return
    setError(''); setResult(null)
    try {
      const res = await syncReceipts(todo, setBusy)
      const byCode = new Map(res.map((x) => [x.code, x]))
      setRows((rs) => rs.map((r) => {
        const x = byCode.get(r.rc.code)
        if (!x) return r
        if (x.ok) return { ...r, status: 'synced' }
        return /đã tồn tại/i.test(x.error || '') ? { ...r, status: 'done' } : { ...r, status: 'failed', err: x.error }
      }))
      const ok = res.filter((x) => x.ok)
      setResult({ ok: ok.length, failed: res.length - ok.length, sup: ok.filter((x) => x.new_supplier).length, prod: ok.reduce((s, x) => s + (x.new_products || 0), 0) })
      toast(`Đã đồng bộ ${ok.length} phiếu nhập`)
    } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
  }

  const counts = (rows || []).reduce((m, r) => (m[r.status] = (m[r.status] || 0) + 1, m), {})
  const shown = (rows || []).filter((r) => filter === 'all' || r.status === filter)
  const missingProducts = useMemo(() => {
    const m = new Map()
    ;(rows || []).forEach((r) => r.missing.forEach((l) => { const k = l.it.code || l.it.name; const e = m.get(k) || { ...l.it, receipts: 0 }; e.receipts++; m.set(k, e) }))
    return [...m.values()]
  }, [rows])

  return html`<div class="col">
    <div class="card col">
      <div class="muted small">Lấy phiếu nhập hàng trên KiotViet trong khoảng ngày rồi tạo phiếu nhập trong MỸ PHẨM LOAN PHƯƠNG: <b>cộng tồn kho theo lô</b>, tính lại giá vốn bình quân.
        Giữ nguyên mã phiếu và ngày nhập KiotViet nên đồng bộ lại không bị trùng. <b>Nhà cung cấp</b> và <b>sản phẩm</b> chưa có trong MỸ PHẨM LOAN PHƯƠNG sẽ được tạo mới.</div>
      <div class="row">
        <label class="f">Từ ngày<input type="date" value=${from} max=${today} onInput=${(e) => setFrom(e.target.value)} /></label>
        <label class="f">Đến ngày<input type="date" value=${to} max=${today} onInput=${(e) => setTo(e.target.value)} /></label>
        <div class="chips" style="align-self:flex-end">${[['today', 'Hôm nay', 0], ['yesterday', 'Hôm qua', 1], ['7d', '7 ngày', 6]].map(([k, label, n]) => html`
          <button class="chip" onClick=${() => { const d = new Date(); d.setDate(d.getDate() - n); setFrom(ymd(d)); setTo(k === 'yesterday' ? ymd(d) : today) }}>${label}</button>`)}</div>
        ${api !== 'off' && html`<button style="align-self:flex-end" disabled=${!!busy || !api} onClick=${load}>Lấy phiếu nhập KiotViet</button>`}
        <label class="btn ghost" style=${'align-self:flex-end;cursor:pointer' + (busy ? ';pointer-events:none;opacity:.5' : '')}>📄 Nhập từ file Excel KiotViet
          <input type="file" accept=".xlsx" style="display:none" onChange=${loadFile} /></label>
      </div>
      ${api === 'off' && NO_API}
      <div class="muted small">Nhập từ file: trên KiotViet vào <b>Mua hàng › Nhập hàng</b>, chọn thời gian, bấm <b>Xuất file</b> (chọn file chi tiết có từng sản phẩm), rồi bấm "Nhập từ file Excel KiotViet".</div>
      <div class="small" style="color:#9a3412">⚠ Phiếu nhập làm <b>tăng tồn kho</b>. Phiếu KiotViet trước ngày bạn chuyển tồn kho đầu kỳ sang MỸ PHẨM LOAN PHƯƠNG đã nằm trong tồn đầu kỳ nên mặc định bỏ qua.</div>
      <div class="row small">
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${createProducts} onChange=${(e) => setCreateProducts(e.target.checked)} />
          Tạo sản phẩm mới cho hàng chưa có trong MỸ PHẨM LOAN PHƯƠNG</label>
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${includeManual} onChange=${(e) => setIncludeManual(e.target.checked)} />
          Vẫn tạo phiếu "đã nhập tay" (cùng sản phẩm, cùng số lượng trong vòng 3 ngày)</label>
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${includeOpening} onChange=${(e) => setIncludeOpening(e.target.checked)} />
          Vẫn tạo phiếu trước ngày chuyển tồn đầu kỳ</label>
      </div>
    </div>

    ${busy && html`<div class="card">${busy}</div>`}
    ${error && html`<div class="card" style="border-color:#e11d48;color:#9f1239">${error}</div>`}
    ${result && html`<div class="card"><b>✅ Đã tạo ${num(result.ok)} phiếu nhập</b>${result.failed ? `, ${num(result.failed)} lỗi (xem cột Trạng thái)` : ''}${result.sup ? `, thêm ${num(result.sup)} nhà cung cấp mới` : ''}${result.prod ? `, thêm ${num(result.prod)} sản phẩm mới (nhớ kiểm tra giá bán, danh mục)` : ''}.</div>`}

    ${rows && html`<div class="card col">
      <div class="row">
        <div class="grow"><b>${num(rows.length)}</b> phiếu KiotViet • <b>${num(todo.length)}</b> sẽ tạo${newSuppliers ? ` • ${num(newSuppliers)} NCC mới` : ''}${newProducts ? ` • ${num(newProducts)} sản phẩm mới` : ''} • ${num(counts.done || 0)} đã có${counts.manual ? ` • ${num(counts.manual)} đã nhập tay` : ''}${counts.opening ? ` • ${num(counts.opening)} trước tồn đầu kỳ` : ''}</div>
        <button disabled=${!!busy || !todo.length} onClick=${sync}>Tạo ${num(todo.length)} phiếu nhập</button>
      </div>
      <div class="chips">${[['all', 'Tất cả'], ...Object.keys(counts).map((k) => [k, RSTATUS[k][0]])].map(([k, label]) => html`
        <button class=${'chip' + (filter === k ? ' on' : '')} onClick=${() => setFilter(k)}>${label}${k === 'all' ? '' : ` (${counts[k]})`}</button>`)}</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Mã phiếu</th><th>Thời gian</th><th>Nhà cung cấp</th><th>Sản phẩm</th><th class="right">Tổng</th><th>Trạng thái</th></tr></thead>
        <tbody>${shown.slice(0, 500).map((r) => html`<tr>
          <td><b>${r.rc.code}</b>${r.rc.branchName && html`<div class="small muted">${r.rc.branchName}</div>`}</td>
          <td class="small">${fmtDateTime(r.rc.at)}</td>
          <td class="small">${r.supplier ? html`<b>${r.supplier.name}</b>` : r.rc.supplierName ? html`${r.rc.supplierName}<div class="tag warn">NCC mới</div>` : 'Không xác định'}</td>
          <td class="small">${r.lines.map((l) => html`<div style=${l.m ? '' : 'color:#b45309'}>${l.it.quantity} × ${l.m ? l.m.p.name : l.it.name} <span class="muted">@ ${num(l.cost)}</span>
            ${l.m ? html`<span class="muted"> (${l.m.how})</span>` : html`<b> — ${createProducts ? 'sẽ tạo sản phẩm mới' : 'không tìm thấy'} (${l.it.code || 'không mã'})</b>`}</div>`)}</td>
          <td class="right small">${vnd(r.total)}${r.rc.discount ? html`<div class="muted">giảm ${num(r.rc.discount)}</div>` : ''}</td>
          <td><span class=${'tag ' + RSTATUS[r.status][1]}>${RSTATUS[r.status][0]}</span>${r.manualOf && html`<div class="small muted">trùng ${r.manualOf}</div>`}${r.err && html`<div class="small" style="color:#9f1239">${r.err}</div>`}</td>
        </tr>`)}</tbody></table>
        ${!shown.length && html`<div class="muted">Không có phiếu nhập</div>`}</div>
    </div>`}

    ${missingProducts.length > 0 && html`<div class="card col">
      <b>${num(missingProducts.length)} sản phẩm KiotViet chưa có trong MỸ PHẨM LOAN PHƯƠNG</b>
      <div class="small muted">${createProducts ? 'Sẽ được tạo mới với mã hàng, tên và giá nhập của KiotViet. Giá bán lấy từ file nếu có, không có thì để 0 — hãy sửa giá bán và danh mục sau khi đồng bộ.'
        : 'Bật "Tạo sản phẩm mới", hoặc sửa mã SKU / mã vạch của sản phẩm MỸ PHẨM LOAN PHƯƠNG cho trùng mã hàng KiotViet rồi lấy lại.'}</div>
      <div class="table-wrap"><table><thead><tr><th>Mã hàng KiotViet</th><th>Tên trên KiotViet</th><th class="right">Giá nhập</th><th class="right">Giá bán</th><th class="right">Số phiếu</th></tr></thead>
        <tbody>${missingProducts.map((m) => html`<tr><td>${m.code || '-'}</td><td>${m.name}</td><td class="right">${num(m.unitCost)}</td><td class="right">${m.salePrice ? num(m.salePrice) : html`<span class="tag warn">chưa có</span>`}</td><td class="right">${m.receipts}</td></tr>`)}</tbody></table></div>
    </div>`}
  </div>`
}

// =====================================================================
// DANH SÁCH HÀNG HÓA KIOTVIET -> sản phẩm BeautyStore (tạo mới, cập nhật tên / giá bán / mã vạch / ngừng bán)
// =====================================================================
const PC = { code: ['Mã hàng'], barcode: ['Mã vạch'], name: ['Tên hàng'], sale: ['Giá bán'], cost: ['Giá vốn'], stock: ['Tồn kho'],
  unit: ['ĐVT'], group: ['Nhóm hàng(3 Cấp)', 'Nhóm hàng'], image: ['Hình ảnh (url1,url2...)', 'Hình ảnh'], active: ['Đang kinh doanh'],
  type: ['Loại hàng'], brand: ['Thương hiệu'] }

/** Đọc file "Xuất file" ở màn Hàng hóa KiotViet */
export async function parseKiotVietProductExcel(file) {
  const rows = await readXlsx(file)
  const head = (rows[0] || []).map((h) => normName(h))
  const C = Object.fromEntries(Object.entries(PC).map(([k, names]) => [k, colOf(head, names)]))
  if (C.code < 0 || C.name < 0 || C.sale < 0) throw new Error('File không phải danh sách hàng hóa KiotViet (thiếu cột Mã hàng / Tên hàng / Giá bán)')
  const val = (r, k) => (C[k] >= 0 ? r[C[k]] ?? '' : '')
  const num0 = (v) => { const n = toNumber(v); return Number.isFinite(n) ? n : 0 }
  return rows.slice(1).filter((r) => String(val(r, 'code')).trim()).map((r) => ({
    code: String(val(r, 'code')).trim(), barcode: String(val(r, 'barcode')).trim(), name: String(val(r, 'name')).trim(),
    sale: Math.round(num0(val(r, 'sale'))), cost: Math.round(num0(val(r, 'cost'))), stock: Math.round(num0(val(r, 'stock'))),
    unit: String(val(r, 'unit')).trim(), group: String(val(r, 'group')).trim(), brand: String(val(r, 'brand')).trim(),
    image: String(val(r, 'image')).split(',')[0].trim(), type: String(val(r, 'type')).trim(),
    active: C.active < 0 ? true : String(val(r, 'active')).trim() !== '0'
  }))
}

/** So danh sách hàng hóa KiotViet với BeautyStore -> { create, update, nameClash } */
export async function analyzeProducts(kv, onBusy = () => {}) {
  onBusy('Đang so danh sách hàng hóa...')
  const products = await allRows((f, t2) => sb.from('products').select('id,sku,barcode,name,variant,sale_price,cost_price,stock,active,image_url,unit').order('id').range(f, t2))
  const idx = productIndex(products)
  const cats = await allRows((f, t2) => sb.from('categories').select('id,name').order('id').range(f, t2))
  const catByName = new Map(cats.map((c) => [normName(c.name), c.id]))
  const create = [], update = [], nameClash = []
  const seen = new Set()
  for (const k of kv) {
    if (/dich vu|combo/.test(normName(k.type))) continue
    const key = k.code.toLowerCase(); if (seen.has(key)) continue; seen.add(key)
    const p = idx.bySku.get(key) || idx.byBarcode.get(k.code) || (k.barcode && (idx.byBarcode.get(k.barcode) || idx.bySku.get(k.barcode.toLowerCase())))
    if (!p) {
      const byN = idx.byName.get(normName(k.name))
      if (byN?.length) { nameClash.push({ kv: k, p: byN[0] }); continue }
      const groups = k.group.split('>>').map((g) => normName(g)).reverse()
      create.push({ kv: k, category_id: groups.map((g) => catByName.get(g)).find(Boolean) || null })
      continue
    }
    const ch = {}
    const sameName = normName(k.name) === normName(p.name) || (p.variant && normName(k.name) === normName(`${p.name} ${p.variant}`))
    if (k.name && !sameName) ch.name = k.name
    if (k.sale > 0 && k.sale !== Number(p.sale_price)) ch.sale_price = k.sale
    if (!p.barcode && isBarcode(k.barcode || k.code)) ch.barcode = k.barcode || k.code
    if (k.active !== !!p.active) ch.active = k.active
    if (!p.image_url && /^https?:/.test(k.image)) ch._image = k.image
    if (Object.keys(ch).length) update.push({ p, kv: k, ch })
  }
  return { create, update, nameClash }
}

/** Ghi thay đổi sản phẩm: cập nhật trước, tạo mới sau (tồn kho 0 - hàng vào kho qua phiếu nhập) */
export async function syncProducts({ create, update }, { maxImages = 40 } = {}, onBusy = () => {}) {
  let images = 0
  const img = async (url, sku) => {
    if (!url || images >= maxImages) return null
    images++
    try { return imageServer() ? await importImageToServer(url, sku) : url } catch { return url }
  }
  const out = { updated: 0, created: 0, errors: [] }
  for (let i = 0; i < update.length; i++) {
    const u = update[i]
    if (i % 20 === 0) onBusy(`Đang cập nhật sản phẩm ${i + 1}–${Math.min(i + 20, update.length)} / ${update.length}...`)
    const { _image, ...ch } = u.ch
    if (_image) { const url = await img(_image, u.p.sku); if (url) ch.image_url = url }
    if (!Object.keys(ch).length) continue
    try { await q(sb.from('products').update(ch).eq('id', u.p.id)); out.updated++ } catch (e) { out.errors.push(`${u.p.sku}: ${e.message}`) }
  }
  for (let i = 0; i < create.length; i++) {
    const { kv: k, category_id } = create[i]
    if (i % 20 === 0) onBusy(`Đang tạo sản phẩm mới ${i + 1}–${Math.min(i + 20, create.length)} / ${create.length}...`)
    try {
      await q(sb.from('products').insert({ sku: k.code, barcode: isBarcode(k.barcode) ? k.barcode : isBarcode(k.code) ? k.code : '', name: k.name,
        unit: k.unit || 'Chai', brand: k.brand || '', category_id, cost_price: k.cost, sale_price: k.sale, stock: 0, min_stock: 0, track_expiry: false,
        active: k.active, image_url: (await img(k.image, k.code)) || '' }))
      out.created++
    } catch (e) { out.errors.push(`${k.code}: ${e.message}`) }
  }
  return out
}

// =====================================================================
// ĐỒNG BỘ TỰ ĐỘNG: nhận 3 file xuất từ KiotViet (đường dẫn tải hoặc File) và làm hết các bước
//   phiếu nhập -> hàng hóa -> hóa đơn -> hủy hóa đơn đã hủy trên KiotViet -> đối chiếu tồn kho
// Tác vụ lịch (Claude) gọi: (await import('/js/pages/kiotviet.js')).autoSync({ invoices, receipts, products })
// =====================================================================
const asFile = async (src, name) => {
  if (!src) return null
  if (typeof src !== 'string') return src
  const r = await fetch(src)
  if (!r.ok) throw new Error(`Không tải được file ${name} từ KiotViet (mã ${r.status})`)
  return new File([await r.blob()], name)
}

export async function autoSync({ invoices, receipts, products, days = 7, fixStock = false, onBusy = () => {}, source = 'tự động' } = {}) {
  const startedAt = Date.now()
  const t1 = new Date(); t1.setHours(23, 59, 59, 999)
  const t0 = new Date(); t0.setDate(t0.getDate() - (days - 1)); t0.setHours(0, 0, 0, 0)
  const inRange = (x) => x.at >= t0.getTime() && x.at <= t1.getTime()
  const rep = { at: startedAt, source, range: [t0.getTime(), t1.getTime()], receipts: null, products: null, invoices: null, stock: null, errors: [] }
  const step = async (name, fn) => { try { await fn() } catch (e) { rep.errors.push(`${name}: ${e.message || e}`) } }

  await step('Phiếu nhập', async () => {
    const f = await asFile(receipts, 'phieunhap.xlsx'); if (!f) return
    const rows = await analyzeReceipts((await parseKiotVietReceiptExcel(f)).filter(inRange), { createProducts: true }, onBusy)
    const todo = rows.filter((r) => r.status === 'ready')
    const res = todo.length ? await syncReceipts(todo, onBusy) : []
    rep.receipts = { total: rows.length, created: res.filter((x) => x.ok).map((x) => x.code), failed: res.filter((x) => !x.ok).map((x) => `${x.code}: ${x.error}`),
      newSuppliers: res.filter((x) => x.ok && x.new_supplier).length, newProducts: res.reduce((s, x) => s + (x.ok ? x.new_products || 0 : 0), 0),
      skipped: rows.filter((r) => ['manual', 'opening', 'missing', 'other'].includes(r.status)).map((r) => `${r.rc.code}: ${RSTATUS[r.status][0]}`) }
  })

  let kvProducts = null
  await step('Hàng hóa', async () => {
    const f = await asFile(products, 'hanghoa.xlsx'); if (!f) return
    kvProducts = await parseKiotVietProductExcel(f)
    const a = await analyzeProducts(kvProducts, onBusy)
    const r = await syncProducts(a, {}, onBusy)
    rep.products = { kv: kvProducts.length, created: a.create.map((x) => `${x.kv.code} ${x.kv.name}`), updated: r.updated,
      changes: a.update.slice(0, 100).map((u) => `${u.p.sku}: ` + Object.keys(u.ch).map((k) => k === 'sale_price' ? `giá ${num(u.p.sale_price)} → ${num(u.ch.sale_price)}`
        : k === 'name' ? `tên → ${u.ch.name}` : k === 'active' ? (u.ch.active ? 'bán lại' : 'ngừng bán') : k === '_image' ? 'ảnh' : k).join(', ')),
      nameClash: a.nameClash.map((x) => `${x.kv.code} "${x.kv.name}" trùng tên với ${x.p.sku}`), errors: r.errors }
  })

  await step('Hóa đơn', async () => {
    const f = await asFile(invoices, 'hoadon.xlsx'); if (!f) return
    const rows = await analyzeInvoices((await parseKiotVietExcel(f)).filter(inRange), onBusy)
    const todo = rows.filter((r) => r.status === 'ready')
    const { res, newCustomers } = todo.length ? await syncInvoices(todo, { history: false, awardPoints: true }, onBusy) : { res: [], newCustomers: 0 }
    const cres = await cancelInvoices(rows.filter((r) => r.status === 'tocancel'), onBusy)
    rep.invoices = { total: rows.length, created: res.filter((x) => x.ok).map((x) => x.code), failed: res.filter((x) => !x.ok).map((x) => `${x.code}: ${x.error}`),
      newCustomers, cancelled: cres.filter((x) => x.ok).map((x) => x.code), cancelFailed: cres.filter((x) => !x.ok).map((x) => `${x.code}: ${x.error}`),
      manual: rows.filter((r) => r.status === 'manual').map((r) => `${r.inv.code} = ${r.manualOf}`),
      missing: rows.filter((r) => r.status === 'missing').map((r) => `${r.inv.code}: thiếu ${r.missing.map((l) => l.it.code || l.it.name).join(', ')}`) }
  })

  // Đối chiếu tồn kho (chỉ báo, không tự sửa): tồn KiotViet lúc xuất file so với tồn BeautyStore sau khi đồng bộ
  await step('Đối chiếu tồn kho', async () => {
    if (!kvProducts) return
    onBusy('Đang đối chiếu tồn kho...')
    const bs = await allRows((f, t2) => sb.from('products').select('id,sku,name,stock,active,track_expiry').order('id').range(f, t2))
    const bySku = new Map(bs.map((p) => [String(p.sku).toLowerCase(), p]))
    const diffs = []
    for (const k of kvProducts) {
      const p = bySku.get(k.code.toLowerCase())
      if (p && Number(p.stock) !== k.stock && !/dich vu|combo/.test(normName(k.type))) diffs.push({ id: p.id, sku: p.sku, name: p.name, kv: k.stock, bs: Number(p.stock), lot: !!p.track_expiry })
    }
    diffs.sort((a, b) => Math.abs(b.kv - b.bs) - Math.abs(a.kv - a.bs))
    rep.stock = { checked: kvProducts.length, diff: diffs.length, top: diffs.slice(0, 300) }
    if (fixStock && diffs.length) {
      const r = await fixStockDiffs(diffs, onBusy)
      rep.stock = { ...rep.stock, fixed: r.fixed, fixErrors: r.errors, diff: diffs.length - r.fixed, top: diffs.filter((d) => !r.done.has(d.id)).slice(0, 300) }
    }
  })

  rep.ms = Date.now() - startedAt
  try {
    const log = Array.isArray(app.settings.kiotviet_auto_log) ? app.settings.kiotviet_auto_log : []
    const brief = { at: rep.at, source, ms: rep.ms, errors: rep.errors.length,
      receipts: rep.receipts?.created.length ?? null, invoices: rep.invoices?.created.length ?? null, cancelled: rep.invoices?.cancelled.length ?? null,
      products: rep.products ? rep.products.created.length + rep.products.updated : null, stockDiff: rep.stock?.diff ?? null }
    await saveSetting('kiotviet_auto_log', [brief, ...log].slice(0, 60))
    await saveSetting('kiotviet_auto_last', rep)
  } catch (e) { rep.errors.push('Lưu nhật ký: ' + (e.message || e)) }
  return rep
}

/** Chỉnh tồn BeautyStore bằng tồn KiotViet (kiểm kê: lô "KK" khi thiếu, trừ lô cũ trước khi thừa) */
export async function fixStockDiffs(diffs, onBusy = () => {}) {
  const done = new Set(), errors = []
  for (let i = 0; i < diffs.length; i++) {
    const d = diffs[i]
    if (i % 10 === 0) onBusy(`Đang chỉnh tồn kho ${i + 1}–${Math.min(i + 10, diffs.length)} / ${diffs.length}...`)
    if (d.lot) { errors.push(`${d.sku}: quản lý theo lô, chỉnh tay từng lô`); continue }
    try { await rpc('adjust_stock', { p_product_id: d.id, p_actual: Math.max(0, d.kv) }); done.add(d.id) } catch (e) { errors.push(`${d.sku}: ${e.message || e}`) }
  }
  return { fixed: done.size, done, errors }
}

/** Báo cáo một lần đồng bộ tự động */
function AutoReport({ rep, onFix }) {
  if (!rep) return null
  const L = (title, list, bad) => list?.length ? html`<details><summary class=${bad ? 'bad' : ''}>${title} (${list.length})</summary><div class="small">${list.slice(0, 200).map((x) => html`<div>${x}</div>`)}</div></details>` : ''
  return html`<div class="card col">
    <b>Lần chạy ${fmtDateTime(rep.at)} (${rep.source}) • ${Math.round((rep.ms || 0) / 1000)} giây</b>
    ${rep.errors?.length > 0 && html`<div style="color:#9f1239">${rep.errors.map((e) => html`<div>⚠ ${e}</div>`)}</div>`}
    ${rep.receipts && html`<div><b>Phiếu nhập:</b> ${rep.receipts.total} phiếu trong kỳ • tạo ${rep.receipts.created.length}${rep.receipts.newSuppliers ? ` • ${rep.receipts.newSuppliers} NCC mới` : ''}${rep.receipts.newProducts ? ` • ${rep.receipts.newProducts} SP mới` : ''}
      ${L('Đã tạo', rep.receipts.created)}${L('Lỗi', rep.receipts.failed, true)}${L('Bỏ qua', rep.receipts.skipped)}</div>`}
    ${rep.products && html`<div><b>Hàng hóa:</b> ${rep.products.kv} mã KiotViet • tạo ${rep.products.created.length} • cập nhật ${rep.products.updated}
      ${L('Sản phẩm mới (tồn 0, cần kiểm giá / danh mục)', rep.products.created)}${L('Thay đổi', rep.products.changes)}${L('Trùng tên khác mã – không tạo', rep.products.nameClash, true)}${L('Lỗi', rep.products.errors, true)}</div>`}
    ${rep.invoices && html`<div><b>Hóa đơn:</b> ${rep.invoices.total} hóa đơn trong kỳ • tạo ${rep.invoices.created.length}${rep.invoices.newCustomers ? ` • ${rep.invoices.newCustomers} khách mới` : ''}${rep.invoices.cancelled.length ? ` • hủy ${rep.invoices.cancelled.length}` : ''}
      ${L('Đã tạo', rep.invoices.created)}${L('Hủy theo KiotViet', rep.invoices.cancelled)}${L('Lỗi', [...rep.invoices.failed, ...(rep.invoices.cancelFailed || [])], true)}${L('Thiếu sản phẩm', rep.invoices.missing, true)}${L('Đã nhập tay – bỏ qua', rep.invoices.manual)}</div>`}
    ${rep.stock && html`<div><b>Tồn kho:</b> ${rep.stock.fixed ? `đã chỉnh ${rep.stock.fixed} mã theo KiotViet • ` : ''}${rep.stock.diff ? html`<span class="tag warn">${rep.stock.diff} mã lệch</span> so với KiotViet lúc xuất file` : 'khớp KiotViet'}
      ${rep.stock.diff > 0 && onFix && html` <button class="ghost" onClick=${onFix}>Chỉnh tồn MỸ PHẨM LOAN PHƯƠNG theo KiotViet</button>`}
      ${L('Lỗi chỉnh tồn', rep.stock.fixErrors, true)}
      ${rep.stock.top?.length > 0 && html`<details><summary>Xem hàng lệch</summary><div class="table-wrap"><table><thead><tr><th>Mã</th><th>Tên</th><th class="right">KiotViet</th><th class="right">MỸ PHẨM LOAN PHƯƠNG</th></tr></thead>
        <tbody>${rep.stock.top.map((d) => html`<tr><td>${d.sku}</td><td class="small">${d.name}</td><td class="right">${d.kv}</td><td class="right">${d.bs}</td></tr>`)}</tbody></table></div></details>`}</div>`}
  </div>`
}

/** Thẻ "Tự động": nhật ký các lần đồng bộ + chạy tay bằng 3 file Excel */
function AutoSyncTab() {
  const [busy, setBusy] = useState('')
  const [rep, setRep] = useState(app.settings.kiotviet_auto_last || null)
  const [error, setError] = useState('')
  const log = Array.isArray(app.settings.kiotviet_auto_log) ? app.settings.kiotviet_auto_log : []
  async function runFiles(e) {
    const files = [...(e.target.files || [])]; e.target.value = ''
    if (!files.length) return
    const pick = (re) => files.find((f) => re.test(normName(f.name)))
    const src = { invoices: pick(/hoa ?don/), receipts: pick(/nhap ?hang|phieu ?nhap/), products: pick(/san ?pham|hang ?hoa/) }
    if (!src.invoices && !src.receipts && !src.products) { setError('Không nhận ra file. Tên file KiotViet thường là DanhSachChiTietHoaDon…, DanhSachChiTietNhapHang…, DanhSachSanPham…'); return }
    if (!confirm('Đồng bộ ngay: ' + [src.receipts && 'phiếu nhập', src.products && 'hàng hóa', src.invoices && 'hóa đơn'].filter(Boolean).join(', ') + ' (7 ngày gần nhất)?')) return
    setError('')
    try { setRep(await autoSync({ ...src, onBusy: setBusy, source: 'chạy tay' })); toast('Đã đồng bộ xong') } catch (err) { setError(err.message || String(err)) } finally { setBusy('') }
  }
  async function fix() {
    const list = rep?.stock?.top || []
    if (!list.length || !confirm(`Chỉnh tồn kho ${list.length} sản phẩm của MỸ PHẨM LOAN PHƯƠNG cho bằng KiotViet (theo file lúc ${fmtDateTime(rep.at)})?\nNếu sau lúc đó có bán thêm, hãy chạy đồng bộ lại trước.`)) return
    try {
      const r = await fixStockDiffs(list, setBusy)
      const next = { ...rep, stock: { ...rep.stock, fixed: (rep.stock.fixed || 0) + r.fixed, fixErrors: r.errors, diff: rep.stock.diff - r.fixed, top: list.filter((d) => !r.done.has(d.id)) } }
      setRep(next); await saveSetting('kiotviet_auto_last', next); toast(`Đã chỉnh tồn ${r.fixed} sản phẩm`)
    } catch (e) { setError(e.message || String(e)) } finally { setBusy('') }
  }
  return html`<div class="col">
    <div class="card col">
      <div class="small">Tác vụ lịch của Claude chạy <b>2 lần mỗi ngày (12:47 và 22:47)</b> trên máy tính của bạn: mở KiotViet trong trình duyệt của Claude, xuất 3 file
        (<b>hóa đơn</b>, <b>phiếu nhập</b>, <b>hàng hóa</b>) rồi đồng bộ sang đây theo thứ tự: phiếu nhập → hàng hóa (tạo mới, cập nhật tên / giá bán / ngừng bán) → hóa đơn (trừ kho, tạo khách mới)
        → hủy hóa đơn đã hủy trên KiotViet → đối chiếu tồn kho. Mỗi lần xét 7 ngày gần nhất, phiếu / hóa đơn đã có thì bỏ qua.</div>
      <div class="small muted">Cần: máy tính bật, ứng dụng Claude mở, KiotViet và web MỸ PHẨM LOAN PHƯƠNG đã đăng nhập sẵn trong trình duyệt của Claude.</div>
      <div class="row"><label class="btn ghost" style=${'cursor:pointer' + (busy ? ';pointer-events:none;opacity:.5' : '')}>📄 Chạy ngay bằng file Excel (chọn 1–3 file)
        <input type="file" accept=".xlsx" multiple style="display:none" onChange=${runFiles} /></label></div>
    </div>
    ${busy && html`<div class="card">${busy}</div>`}
    ${error && html`<div class="card" style="border-color:#e11d48;color:#9f1239">${error}</div>`}
    <${AutoReport} rep=${rep} onFix=${fix} />
    ${log.length > 0 && html`<div class="card col"><b>Nhật ký</b><div class="table-wrap"><table>
      <thead><tr><th>Thời gian</th><th>Cách chạy</th><th class="right">Phiếu nhập</th><th class="right">Hóa đơn</th><th class="right">Hủy</th><th class="right">Sản phẩm</th><th class="right">Lệch tồn</th><th>Lỗi</th></tr></thead>
      <tbody>${log.map((r) => html`<tr><td class="small">${fmtDateTime(r.at)}</td><td class="small">${r.source}</td><td class="right">${r.receipts ?? '-'}</td><td class="right">${r.invoices ?? '-'}</td>
        <td class="right">${r.cancelled ?? '-'}</td><td class="right">${r.products ?? '-'}</td><td class="right">${r.stockDiff ?? '-'}</td><td>${r.errors ? html`<span class="tag bad">${r.errors}</span>` : ''}</td></tr>`)}</tbody></table></div></div>`}
  </div>`
}

/**
 * KiotViet có API (Worker đã cấu hình khóa) không: 'on' | 'off' | null (đang kiểm tra).
 * Gói KiotViet không có API thì ẩn nút "Lấy ... KiotViet", chỉ dùng file Excel / thẻ Tự động.
 */
let kvApiCache = null
function useKvApi() {
  const [api, setApi] = useState(kvApiCache)
  useEffect(() => {
    if (kvApiCache) return
    const srv = imageServer()
    if (!srv) { kvApiCache = 'off'; setApi('off'); return }
    ;(async () => {
      try {
        const { data } = await sb.auth.getSession()
        const r = await fetch(`${srv}/kiotviet/health`, { headers: { Authorization: 'Bearer ' + (data.session?.access_token || '') } })
        const j = await r.json().catch(() => ({}))
        kvApiCache = r.ok ? 'on' : (r.status === 404 || /chưa cấu hình|từ chối/i.test(j.error || '')) ? 'off' : 'on'
      } catch { kvApiCache = 'off' }
      setApi(kvApiCache)
    })()
  }, [])
  return api
}
const NO_API = html`<div class="small" style="background:var(--pri-soft);border-radius:10px;padding:8px 10px">KiotViet của shop <b>chưa có API</b> nên không lấy trực tiếp được.
  Dùng nút <b>📄 Nhập từ file Excel KiotViet</b> bên cạnh, hoặc thẻ <b>⚡ Tự động</b> (Claude tự xuất file KiotViet và đồng bộ 2 lần mỗi ngày).</div>`
const apiError = (msg) => /chưa cấu hình KiotViet/i.test(msg || '') ? 'KiotViet chưa có API (Worker chưa có khóa KiotViet). Hãy dùng "Nhập từ file Excel KiotViet" hoặc thẻ ⚡ Tự động.' : msg

/** Trang Đồng bộ KiotViet cũ: giữ nguyên các công cụ đã có. */
export function KiotViet() {
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('kv-tab') || 'auto' } catch { return 'auto' } })
  const pick = (t) => { setTab(t); try { localStorage.setItem('kv-tab', t) } catch { /* bỏ qua */ } }
  if (!can('import')) return html`<div class="card">Cần quyền "Nhập dữ liệu" để đồng bộ KiotViet.</div>`
  return html`<div class="col" style="max-width:1100px">
    <h1>Đồng bộ KiotViet</h1>
    <${Chips} items=${[['auto', '⚡ Tự động'], ['invoices', '🧾 Hóa đơn bán hàng'], ['receipts', '📦 Phiếu nhập hàng']]} value=${tab} onChange=${pick} />
    ${tab === 'auto' ? html`<${AutoSyncTab} />` : tab === 'invoices' ? html`<${InvoiceSync} />` : html`<${ReceiptSync} />`}
  </div>`
}
