// Thư viện dùng chung: Preact + htm (không cần build), Supabase, định dạng, hộp thoại, thông báo
// Thư viện đóng gói sẵn trong js/vendor (không phụ thuộc CDN). Phiên bản: xem js/vendor/README.md
import { h, render, useState, useEffect, useMemo, useRef, useCallback } from './vendor/preact.js'
import htm from './vendor/htm.js'
import { createClient } from './vendor/supabase.js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js'

export const html = htm.bind(h)
export { h, render, useState, useEffect, useMemo, useRef, useCallback }
// Gia hạn phiên đăng nhập gặp lỗi tạm thời (máy chủ bận, quá tải, trang lỗi của nhà mạng / wifi): thư viện coi là phiên hỏng và xóa luôn
// -> tự đăng xuất. Đổi các lỗi đó thành 503 để thư viện giữ phiên và thử lại sau.
async function authSafeFetch(input, init) {
  const r = await fetch(input, init)
  if (r.ok || !String(input?.url || input).includes('grant_type=refresh_token')) return r
  const temporary = r.status === 429 || r.status >= 500 || !(r.headers.get('content-type') || '').includes('json')
  return temporary ? new Response('{"message":"temporary"}', { status: 503, headers: { 'content-type': 'application/json' } }) : r
}
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: authSafeFetch } })
/** Máy này còn giữ phiên đăng nhập không (kể cả khi đang mất mạng, chưa gia hạn được) */
export const hasSavedSession = () => { try { return !!localStorage.getItem(sb.auth.storageKey) } catch { return false } }
/** Chỉ đăng xuất máy này. Mặc định của Supabase là đăng xuất tài khoản ở MỌI máy. */
export const signOutHere = async () => {
  try { await sb.auth.signOut({ scope: 'local' }) } catch { /* bỏ qua */ }
  try { localStorage.removeItem(sb.auth.storageKey) } catch { /* bỏ qua */ }      // mất mạng thì thư viện chưa xóa phiên: tự xóa
  try { indexedDB.deleteDatabase('lp-danh-muc') } catch { /* bỏ qua */ }           // danh mục hàng lưu trên máy (catalog.js)
}

// Giá trị giống ứng dụng Android
export const PAYMENT_METHODS = ['Tiền mặt', 'Chuyển khoản', 'Quẹt thẻ', 'Ví điện tử']
export const UNITS = ['Chai', 'Tuýp', 'Hộp', 'Lọ', 'Hũ', 'Thỏi', 'Cây', 'Gói', 'Miếng', 'Bộ', 'Cái']
export const POINT_VALUE = 1000
export const DAY = 86400000

/** Đăng nhập bằng tên: chuyển thành email nội bộ (giống ứng dụng Android) */
export const emailOf = (login) => {
  const s = login.trim().toLowerCase()
  return s.includes('@') ? s : s + '@beautystore.app'
}

// ---------- Trạng thái chung ----------
export const app = { user: null, settings: {}, locations: null }
export const isAdmin = () => app.user?.role === 'ADMIN'
/** Quyền chi tiết của nhân viên đang đăng nhập (quản trị viên có mọi quyền). Máy chủ cũng kiểm tra lại. */
export const can = (perm) => app.user?.role === 'ADMIN' || (app.user?.permissions || []).includes(perm)
export const PERMISSIONS = [
  ['products', 'Sản phẩm & danh mục', 'Thêm, sửa sản phẩm, giá bán, danh mục'],
  ['cost', 'Xem giá vốn & lãi', 'Giá vốn, giá nhập, lãi trên hóa đơn và sản phẩm'],
  ['receipts', 'Nhập kho', 'Tạo phiếu nhập hàng'],
  ['stock', 'Kiểm kê & điều chỉnh tồn', 'Kiểm kê, điều chỉnh lô, xuất hủy hàng hết hạn'],
  ['orders_cancel', 'Hủy hóa đơn', 'Hủy hóa đơn đã bán (hoàn kho, thu hồi điểm)'],
  ['discount', 'Giảm giá khi bán', 'Nhập giảm giá cho hóa đơn tại quầy'],
  ['reservations', 'Đơn giữ hàng', 'Nhận, thanh toán, hủy đơn giữ hàng từ app khách'],
  ['loyalty', 'Tích điểm & quà tặng', 'Hạng, quà, khuyến mại tích điểm, điều chỉnh điểm, hủy phiếu quà'],
  ['deals', 'Khuyến mại & thanh lý', 'Giá khuyến mại, thanh lý, số suất'],
  ['posts', 'Bài đăng & banner', 'Tin và banner trên app khách'],
  ['customers_app', 'Tài khoản app khách', 'Liên kết, khóa, đặt lại mật khẩu tài khoản app của khách'],
  ['reports', 'Báo cáo & sổ thuế', 'Báo cáo kinh doanh, sổ S2a'],
  ['debts', 'Công nợ', 'Xem công nợ khách hàng / nhà cung cấp, thu nợ, trả nợ'],
  ['import', 'Nhập Excel', 'Nhập hàng loạt hàng hóa, khách hàng, nhà cung cấp, đơn hàng'],
  ['settings', 'Cài đặt cửa hàng', 'Thông tin cửa hàng, thuế, máy chủ ảnh']
]
export const PERMISSION_PRESETS = [
  ['Thu ngân', ['discount', 'reservations']],
  ['Thu ngân + kho', ['discount', 'reservations', 'receipts', 'stock']],
  ['Quản lý cửa hàng', ['products', 'cost', 'receipts', 'stock', 'orders_cancel', 'discount', 'reservations', 'loyalty', 'deals', 'posts', 'customers_app', 'reports', 'debts']]
]

// ---------- Định dạng ----------
export const num = (n) => (Number(n) || 0).toLocaleString('vi-VN')
export const vnd = (n) => num(n) + ' đ'
const pad = (x) => String(x).padStart(2, '0')
export const fmtDate = (ms) => { if (!ms) return ''; const d = new Date(Number(ms)); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` }
export const fmtDateTime = (ms) => { if (!ms) return ''; const d = new Date(Number(ms)); return `${fmtDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const dayStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
export const dayEnd = (d = new Date()) => dayStart(d) + DAY - 1
export const toInputDate = (ms) => { if (!ms) return ''; const d = new Date(Number(ms)); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export const fromInputDate = (s) => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
export const displayName = (p) => p.variant ? `${p.name} (${p.variant})` : p.name
export const initials = (s) => (s || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')

/** Khoảng thời gian chọn nhanh */
export function rangeOf(key) {
  const now = new Date()
  const end = dayEnd(now)
  const cr = parseCustomRange(key)
  if (cr) return cr
  switch (key) {
    case 'today': return [dayStart(now), end]
    case 'yesterday': return [dayStart(now) - DAY, dayStart(now) - 1]
    case '7d': return [dayStart(now) - 6 * DAY, end]
    case 'month': return [new Date(now.getFullYear(), now.getMonth(), 1).getTime(), end]
    case 'year': return [new Date(now.getFullYear(), 0, 1).getTime(), end]
    default: return [0, 4102444800000]
  }
}
export const RANGES = [['today', 'Hôm nay'], ['yesterday', 'Hôm qua'], ['7d', '7 ngày'], ['month', 'Tháng này'], ['year', 'Năm nay'], ['all', 'Tất cả']]

/** Khoảng tự chọn mã hóa thành chuỗi 'c:<ngày đầu ms>:<ngày cuối ms>' để dùng chung chỗ với các khoảng chọn nhanh */
const customKey = (a, b) => `c:${a}:${b}`
function parseCustomRange(key) {
  const m = /^c:(\d+):(\d+)$/.exec(String(key || ''))
  if (!m) return null
  const a = Number(m[1]), b = Number(m[2])
  return [Math.min(a, b), Math.max(a, b) + DAY - 1]
}
export const isCustomRange = (key) => !!parseCustomRange(key)
const shortDate = (ms) => { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` + (d.getFullYear() !== new Date().getFullYear() ? '/' + d.getFullYear() : '') }
export function rangeLabel(key) {
  const r = parseCustomRange(key)
  if (!r) return (RANGES.find(([k]) => k === key) || [])[1] || ''
  const a = dayStart(new Date(r[0])), b = dayStart(new Date(r[1]))
  return a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`
}

/** Lịch chọn khoảng ngày: bấm ngày đầu rồi ngày cuối (bấm 1 ngày rồi Áp dụng = chỉ ngày đó) */
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
export function RangeCalendar({ value, onApply, onClose }) {
  const init = parseCustomRange(value)
  const [a, setA] = useState(init ? dayStart(new Date(init[0])) : null)
  const [b, setB] = useState(init ? dayStart(new Date(init[1])) : null)
  const [hover, setHover] = useState(null)
  const base = new Date(init ? init[1] : Date.now())
  const [view, setView] = useState({ y: base.getFullYear(), m: base.getMonth() })
  const today = dayStart()
  function pick(d) {
    if (a == null || b != null) { setA(d); setB(null) }
    else if (d < a) { setB(a); setA(d) }
    else setB(d)
  }
  const lo = a, hi = b ?? (a != null && hover != null ? Math.max(a, hover) : a)
  const lo2 = b == null && a != null && hover != null ? Math.min(a, hover) : lo
  function month(y, m) {
    const first = new Date(y, m, 1)
    const lead = (first.getDay() + 6) % 7
    const days = new Date(y, m + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < lead; i++) cells.push(null)
    for (let d = 1; d <= days; d++) cells.push(new Date(y, m, d).getTime())
    return html`<div class="rc-month"><div class="rc-title">Tháng ${m + 1}/${y}</div>
      <div class="rc-grid">${WEEKDAYS.map((w) => html`<div class="rc-wd">${w}</div>`)}
        ${cells.map((d) => d == null ? html`<div></div>` : html`<button type="button"
          class=${'rc-day' + (d === today ? ' today' : '') + (lo2 != null && d >= lo2 && d <= hi ? ' in' : '') + (d === lo2 || d === hi ? ' end' : '')}
          onClick=${() => pick(d)} onMouseEnter=${() => setHover(d)}>${new Date(d).getDate()}</button>`)}</div></div>`
  }
  const shift = (n) => setView(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() } })
  const prev = new Date(view.y, view.m - 1, 1)
  const quick = (from, to) => { setA(from); setB(to); const d = new Date(to); setView({ y: d.getFullYear(), m: d.getMonth() }) }
  const now = new Date()
  return html`<${Modal} title="Chọn khoảng thời gian" onClose=${onClose}>
    <div class="rc">
      <div class="row rc-nav"><button type="button" class="ghost sm" onClick=${() => shift(-1)}>‹ Tháng trước</button><span class="grow"></span>
        <button type="button" class="ghost sm" onClick=${() => shift(1)}>Tháng sau ›</button></div>
      <div class="rc-months">${month(prev.getFullYear(), prev.getMonth())}${month(view.y, view.m)}</div>
      <div class="chips" style="margin-top:8px">
        <button type="button" class="chip" onClick=${() => quick(new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), new Date(now.getFullYear(), now.getMonth(), 0).getTime())}>Tháng trước</button>
        <button type="button" class="chip" onClick=${() => quick(today - 29 * DAY, today)}>30 ngày</button>
        <button type="button" class="chip" onClick=${() => { const w = (now.getDay() + 6) % 7; quick(today - w * DAY, today) }}>Tuần này</button>
      </div>
      <div class="row" style="margin-top:10px;align-items:center">
        <div class="grow small">${a == null ? 'Bấm chọn ngày bắt đầu' : b == null ? html`Từ <b>${fmtDate(a)}</b> — bấm ngày kết thúc (hoặc Áp dụng để xem 1 ngày)` : html`Từ <b>${fmtDate(a)}</b> đến <b>${fmtDate(b)}</b>`}</div>
        <button type="button" class="ghost" onClick=${onClose}>Hủy</button>
        <button type="button" disabled=${a == null} onClick=${() => onApply(customKey(a, b ?? a))}>Áp dụng</button>
      </div>
    </div>
  <//>`
}

/** Chọn khoảng thời gian: các mục có sẵn + "Tùy chọn" (mở lịch). chipsClass / selectClass: cho trang tự ẩn/hiện theo màn hình */
export function RangePicker({ value, onChange, chipsClass = '', selectClass = '', select = false }) {
  const [open, setOpen] = useState(false)
  const custom = isCustomRange(value)
  const items = [...RANGES, ['custom', custom ? '📅 ' + rangeLabel(value) : '📅 Tùy chọn']]
  const choose = (k) => { if (k === 'custom' || k === 'recustom') setOpen(true); else onChange(k) }
  return html`${!select && html`<span class=${chipsClass}><${Chips} items=${items} value=${custom ? 'custom' : value} onChange=${choose} /></span>`}
    ${(select || selectClass) && html`<select class=${selectClass} value=${custom ? 'custom' : value} onChange=${(e) => choose(e.target.value)} aria-label="Khoảng thời gian">
      ${items.map(([k, l]) => html`<option value=${k}>${l}</option>`)}${custom && html`<option value="recustom">📅 Chọn khoảng khác…</option>`}</select>`}
    ${open && html`<${RangeCalendar} value=${value} onClose=${() => setOpen(false)} onApply=${(k) => { setOpen(false); onChange(k) }} />`}`
}

// ---------- Gọi máy chủ ----------
export function friendly(msg = '') {
  if (/Invalid login credentials/i.test(msg)) return 'Sai tên đăng nhập hoặc mật khẩu'
  if (/already registered/i.test(msg)) return 'Tên đăng nhập đã được dùng'
  if (/duplicate key/i.test(msg) && /phone/i.test(msg)) return 'Số điện thoại đã tồn tại'
  if (/duplicate key/i.test(msg) && /sku/i.test(msg)) return 'Mã SKU đã tồn tại'
  if (/duplicate key/i.test(msg)) return 'Dữ liệu bị trùng với dữ liệu đã có'
  if (/row-level security/i.test(msg)) return 'Tài khoản không có quyền thực hiện thao tác này (nếu chắc chắn có quyền: đăng xuất rồi đăng nhập lại)'
  if (/Failed to fetch/i.test(msg)) return 'Không kết nối được máy chủ. Hãy kiểm tra mạng.'
  return msg
}
/** Chờ kết quả Supabase, lỗi -> ném Error với thông báo dễ hiểu */
export async function q(promise) {
  const { data, error } = await promise
  if (error) throw new Error(friendly(error.message))
  return data
}
export const rpc = (name, args = {}) => q(sb.rpc(name, args))

// ---------- Thông báo ----------
export function toast(message, bad = false) {
  const box = document.getElementById('toasts')
  const el = document.createElement('div')
  el.className = 'toast' + (bad ? ' bad' : '')
  el.textContent = message
  box.appendChild(el)
  setTimeout(() => el.remove(), bad ? 5000 : 2800)
}
/** Chạy thao tác, báo lỗi bằng toast */
export async function attempt(fn, okMessage) {
  try {
    const r = await fn()
    if (okMessage) toast(okMessage)
    return r
  } catch (e) {
    toast(e.message || 'Có lỗi xảy ra', true)
    return undefined
  }
}

// ---------- Thành phần giao diện ----------
export function Modal({ title, onClose, wide, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return html`<div class="modal-bg" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div class=${'modal' + (wide ? ' wide' : '')}>
      <div class="modal-head"><h2 style="margin:0">${title}</h2><button class="x" onClick=${onClose}>×</button></div>
      ${children}
    </div>
  </div>`
}

export function Field({ label, children }) {
  return html`<label class="f">${label}${children}</label>`
}

export function Chips({ items, value, onChange }) {
  return html`<div class="chips">${items.map(([k, label]) => html`
    <button type="button" class=${'chip' + (value === k ? ' on' : '')} onClick=${() => onChange(k)}>${label}</button>`)}</div>`
}

export function Stat({ label, value, sub, cls = '' }) {
  return html`<div class=${'card stat ' + cls}><div class="muted small">${label}</div><div class="v">${value}</div>${sub && html`<div class="small muted">${sub}</div>`}</div>`
}

export function Loading() { return html`<div class="muted" style="padding:20px">Đang tải...</div>` }

/** Tải dữ liệu bất đồng bộ, tự tải lại khi deps đổi */
export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    fn().then((data) => alive && setState({ loading: false, data, error: null }))
      .catch((e) => alive && setState({ loading: false, data: null, error: e.message || String(e) }))
    return () => { alive = false }
  }, [...deps, tick])
  return { ...state, reload: () => setTick((t) => t + 1) }
}

/** Ô nhập tiền: hiển thị 1.250.000, lưu số */
export function MoneyInput({ value, onChange, placeholder }) {
  return html`<input inputmode="numeric" placeholder=${placeholder || '0'} value=${value ? num(value) : ''}
    onInput=${(e) => onChange(Number(e.target.value.replace(/\D/g, '').slice(0, 12)) || 0)} />`
}

/** Cài đặt dùng chung của cửa hàng (bảng store_settings, giá trị JSON) */
export async function loadSettings() {
  const rows = await q(sb.from('store_settings').select('*'))
  const s = {}
  for (const r of rows) {
    try { s[r.key] = JSON.parse(r.value) } catch { s[r.key] = r.value }
  }
  s.store_info = { name: '', address: '', taxCode: '', location: '', representative: '', ...(s.store_info || {}) }
  if (/^ *beauty *store *$/i.test(s.store_info.name)) s.store_info.name = 'MỸ PHẨM LOAN PHƯƠNG'      // tên cũ còn lưu trong Cài đặt
  s.bill = { phone: '', footer: '', ...(s.bill || {}) }
  s.tax = { vat: 1.5, pit: 0.5, threshold: 1000000000, methods: ['Chuyển khoản', 'Quẹt thẻ'], ...(s.tax || {}) }
  s.expiry_warning_days = Number(s.expiry_warning_days) || 90
  // Cấu hình tích điểm (cùng định dạng với app Android)
  s.loyalty = { enabled: true, earnStep: 100000, pointValue: 1000, minRedeemPoints: 0, maxRedeemPercent: 100, tierMonths: 0, ...(s.loyalty || {}) }
  s.image_server = typeof s.image_server === 'string' ? s.image_server : ''
  // Tài khoản ngân hàng nhận chuyển khoản: [{ id, bank, number, name, active }]
  s.bank_accounts = Array.isArray(s.bank_accounts) ? s.bank_accounts : []
  app.settings = s
  // Chi nhánh & kho (best-effort: chưa chạy SQL thì để trống, không chặn đăng nhập)
  try {
    const [branches, warehouses] = await Promise.all([
      q(sb.from('branches').select('id,name,is_default,active').eq('active', true).order('is_default', { ascending: false }).order('id')),
      q(sb.from('warehouses').select('id,name,branch_id,is_default,active').eq('active', true).order('is_default', { ascending: false }).order('id'))
    ])
    app.locations = { branches, warehouses }
  } catch { app.locations = { branches: [], warehouses: [] } }
  return s
}
/** Chi nhánh / kho mặc định (null nếu chưa thiết lập) */
export const defaultBranchId = () => { const b = app.locations?.branches || []; return (b.find((x) => x.is_default) || b[0])?.id ?? null }
export const defaultWarehouseId = () => { const w = app.locations?.warehouses || []; return (w.find((x) => x.is_default) || w[0])?.id ?? null }
// Kho của MÁY BÁN này (mỗi máy chọn kho cửa hàng mình, nhớ trong trình duyệt). Chưa chọn thì dùng kho mặc định.
const TILL_WH_KEY = 'bs-till-warehouse'
export function setTillWarehouse(id) { try { if (id) localStorage.setItem(TILL_WH_KEY, String(id)); else localStorage.removeItem(TILL_WH_KEY) } catch { /* bỏ qua */ } }
export const currentWarehouseId = () => {
  const ws = app.locations?.warehouses || []
  const valid = (id) => id && ws.some((w) => w.id === id)
  const assigned = app.user?.warehouse_id || null
  // Nhân viên: khóa theo kho admin đã gán cho tài khoản (không tự đổi được)
  if (!isAdmin()) return valid(assigned) ? assigned : defaultWarehouseId()
  // Admin: được tự chuyển kho (nhớ trong máy); chưa chọn thì dùng kho của tài khoản rồi tới kho mặc định
  let id = null; try { id = Number(localStorage.getItem(TILL_WH_KEY)) || null } catch { /* bỏ qua */ }
  if (valid(id)) return id
  return valid(assigned) ? assigned : defaultWarehouseId()
}
export const currentBranchId = () => {
  const w = (app.locations?.warehouses || []).find((x) => x.id === currentWarehouseId())
  return w?.branch_id ?? defaultBranchId()
}
/** Tên kho theo id (để hiển thị) */
export const warehouseName = (id) => (app.locations?.warehouses || []).find((w) => w.id === id)?.name || ''
export async function saveSetting(key, value) {
  await q(sb.from('store_settings').upsert({ key, value: typeof value === 'string' ? value : JSON.stringify(value) }))
  app.settings[key] = value
}

/** Tài khoản ngân hàng đang dùng để nhận chuyển khoản */
export const bankAccounts = () => (app.settings.bank_accounts || []).filter((b) => b && b.active !== false && b.number)
/** "VIB • 004704060111792" (kèm tên chủ TK nếu muốn) */
export const bankLabel = (b, withName = false) => !b ? '' : `${b.bank || 'Ngân hàng'} • ${b.number || ''}${withName && b.name ? ' • ' + b.name : ''}`

// ---------- Tích điểm, ưu đãi, đơn giữ hàng ----------
export const loyalty = () => app.settings.loyalty || { enabled: true, earnStep: 100000, pointValue: 1000, minRedeemPoints: 0, maxRedeemPercent: 100, tierMonths: 0 }
/** Tiền đã trừ bằng điểm của hóa đơn (hóa đơn cũ chưa ghi: 1 điểm = 1.000đ) */
export const pointMoney = (o) => Number(o.point_discount) > 0 ? Number(o.point_discount) : (o.points_used || 0) * 1000
export const multText = (m) => String(Number(m)).replace('.', ',')
export const TX_LABELS = { EARN: 'Tích điểm', REDEEM_ORDER: 'Dùng điểm khi mua', REDEEM_GIFT: 'Đổi quà', REVERSE: 'Hoàn do hủy đơn',
  GIFT_REFUND: 'Hoàn do hủy đổi quà', REDEEM_VOUCHER: 'Đổi voucher', VOUCHER_REFUND: 'Hoàn do hủy voucher',
  ADJUST: 'Điều chỉnh', OPENING: 'Số dư đầu kỳ', CHECKIN: 'Điểm danh', REVIEW: 'Đánh giá sản phẩm', LIKE: 'Yêu thích sản phẩm' }
export const DEAL_KINDS = [['SALE', 'Khuyến mại'], ['DISCOUNT', 'Giảm giá'], ['CLEARANCE', 'Thanh lý']]
export const dealKindLabel = (k) => (DEAL_KINDS.find((x) => x[0] === k) || [k, k])[1]
export const dealRemaining = (d) => d.quantity_limit == null ? null : Math.max(0, d.quantity_limit - d.sold_qty - d.reserved_qty)
/** Ưu đãi đang chạy và còn suất */
export const dealApplicable = (d, now = Date.now()) => d.active && now >= d.start_at && now <= d.end_at && (dealRemaining(d) == null || dealRemaining(d) > 0)
export const RES_STATUS = { PENDING: ['Chờ nhận đơn', 'warn'], CONFIRMED: ['Đã nhận, chờ thanh toán', 'pri'], COMPLETED: ['Đã thanh toán', 'ok'],
  CANCELLED: ['Đã hủy', 'bad'], EXPIRED: ['Quá hạn', 'bad'] }
export const resTypeLabel = (t) => t === 'DELIVERY' ? 'Giao hàng' : 'Giữ hàng tại shop'

export function Tag({ cls = '', children }) { return html`<span class=${'tag ' + cls}>${children}</span>` }

/** Nhãn hạng thành viên (màu của hạng) */
export function TierBadge({ tier }) {
  if (!tier) return null
  return html`<span class="tag" style=${`background:${tier.color || '#6B7280'};color:#fff`}>${tier.name}</span>`
}

/** Thẻ cảnh báo bấm được (Tổng quan) */
export function Alert({ cls = 'warn', title, sub, href }) {
  return html`<a class=${'card alert ' + cls} href=${href}><div class="grow"><b>${title}</b><div class="small muted">${sub}</div></div><span>›</span></a>`
}

/** Ô ngày (yyyy-mm-dd) <-> mili-giây đầu ngày */
export function DateInput({ value, onChange }) {
  return html`<input type="date" value=${toInputDate(value)} onInput=${(e) => onChange(fromInputDate(e.target.value))} />`
}

// ---------- Ngày sinh, giới tính khách hàng (cùng quy tắc với app) ----------
/**
 * Ô nhập ngày sinh: chỉ cần gõ số, tự chèn dấu "/" -> 02 → "02/", 0213 → "02/13/", 02131984 → "02/13/1984".
 * Xóa lùi không bị chèn lại "/"; gõ "2/" (1 chữ số rồi "/") tự thành "02/".
 */
export function maskBirthday(value, prev = '') {
  const parts = String(value || '').split('/')
  for (let i = 0; i < Math.min(2, parts.length - 1); i++) { const d = parts[i].replace(/\D/g, ''); if (d.length === 1) parts[i] = '0' + d }
  const d = parts.join('').replace(/\D/g, '').slice(0, 8)
  const adding = String(value || '').length > String(prev || '').length
  let s = d.slice(0, 2)
  if (d.length > 2 || (adding && d.length === 2)) s += '/' + d.slice(2, 4)
  if (d.length > 4 || (adding && d.length === 4)) s += '/' + d.slice(4)
  return s
}

// Lưu: '' | '1995-03-14' | '0000-03-14' (không rõ năm)
export function parseBirthday(input) {
  const s = (input || '').trim()
  if (!s) return ''
  let d, m, y = 0
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (r) { y = +r[1]; m = +r[2]; d = +r[3] } else {
    const p = s.split(/[\/\-. ]+/).filter(Boolean)
    if (p.length < 2 || p.length > 3 || p.some((x) => !/^\d+$/.test(x))) return null
    d = +p[0]; m = +p[1]
    if (p.length === 3) { y = +p[2]; if (p[2].length <= 2) y += y > new Date().getFullYear() % 100 ? 1900 : 2000 }
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  if (y && (y < 1900 || y > new Date().getFullYear())) return null
  const t = new Date(y || 2000, m - 1, d)
  if (t.getMonth() !== m - 1) return null
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
export function formatBirthday(b) {
  const r = (b || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!r) return ''
  return r[1] === '0000' ? `${r[3]}/${r[2]}` : `${r[3]}/${r[2]}/${r[1]}`
}
export const birthdayMonth = (b) => { const r = (b || '').match(/^\d{4}-(\d{2})-\d{2}$/); return r ? +r[1] : 0 }
export const isBirthdayToday = (b) => { const r = (b || '').match(/^\d{4}-(\d{2})-(\d{2})$/); const t = new Date(); return !!r && +r[1] === t.getMonth() + 1 && +r[2] === t.getDate() }
export function birthdayAge(b) {
  const r = (b || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!r || r[1] === '0000') return null
  const t = new Date(); let a = t.getFullYear() - +r[1]
  if (t.getMonth() + 1 < +r[2] || (t.getMonth() + 1 === +r[2] && t.getDate() < +r[3])) a--
  return a
}
export const GENDERS = [['', 'Không rõ'], ['FEMALE', 'Nữ'], ['MALE', 'Nam'], ['OTHER', 'Khác']]
export const genderLabel = (g) => (GENDERS.find((x) => x[0] === (g || '')) || ['', 'Không rõ'])[1]

// ---------- Ảnh sản phẩm ----------
/** Ô ảnh sản phẩm: có ảnh thì hiện ảnh (lỗi tải -> quay về chữ viết tắt) */
export function ProductImg({ p, size, ratio = 1, style = '' }) {
  const url = p?.image_url
  const box = `${size ? `width:${size}px;` : ''}aspect-ratio:${ratio};${style}`
  if (!url) return html`<div class="thumb" style=${box + (size ? `font-size:${Math.max(11, Math.round(size / 3))}px` : '')}>${initials(p?.name || '?')}</div>`
  return html`<div class="thumb" style=${box + 'overflow:hidden;padding:0'}>
    <img src=${url} alt=${p.name} loading="lazy" style="width:100%;height:100%;object-fit:cover"
      onError=${(e) => { e.target.replaceWith(document.createTextNode(initials(p.name))) }} /></div>`
}

/** Thu nhỏ ảnh (cạnh dài tối đa 900px, JPEG) rồi tải lên kho ảnh Supabase -> đường dẫn công khai */
export async function uploadProductImage(file, sku = 'sp') {
  if (!file.type.startsWith('image/')) throw new Error('File không phải ảnh')
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, 900 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
  // Máy chủ ảnh riêng: Cloudflare Worker + R2 (nếu đã cấu hình), không thì kho ảnh Supabase
  if (imageServer()) return imageServerPost('/upload?name=' + encodeURIComponent(sku), blob, 'image/jpeg')
  const safe = String(sku).toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40) || 'sp'
  const path = `${safe}-${Date.now()}.jpg`
  const { error } = await sb.storage.from('product-images').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw new Error(error.message.includes('row-level security') ? 'Tài khoản không có quyền tải ảnh (cần chạy lại schema.sql mới)' : error.message)
  return sb.storage.from('product-images').getPublicUrl(path).data.publicUrl
}

// ---------- Máy chủ ảnh riêng (Cloudflare Worker + R2) ----------
/** Địa chỉ máy chủ ảnh riêng, '' nếu chưa cấu hình */
export const imageServer = () => String(app.settings.image_server || '').trim().replace(/\/+$/, '')
async function imageServerPost(path, body, contentType) {
  const { data } = await sb.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Phiên đăng nhập trên web đã hết. Hãy đăng xuất rồi đăng nhập lại')
  let r
  try {
    r = await fetch(imageServer() + path, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': contentType }, body })
  } catch {
    throw new Error('Không kết nối được máy chủ ảnh (kiểm tra mạng, hoặc địa chỉ máy chủ ảnh trong Cài đặt)')
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `Máy chủ ảnh báo lỗi (mã ${r.status})`)
  return j.url
}
/**
 * Nén ảnh trước khi gửi: cạnh dài tối đa 1080px, ưu tiên WebP (nhẹ hơn JPEG ~30%), máy không hỗ trợ thì JPEG.
 * Tự hạ chất lượng / kích thước tới khi ảnh dưới ~200 KB. Ảnh gốc đã nhỏ hơn thì giữ ảnh gốc.
 */
export async function compressImage(file, { max = 1080, target = 200 * 1024 } = {}) {
  if (!file?.type?.startsWith('image/')) throw new Error('File không phải ảnh')
  let bmp
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { bmp = await createImageBitmap(file) }
  const encode = (w, h, type, q) => {
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const g = c.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)            // ảnh PNG nền trong suốt -> nền trắng
    g.imageSmoothingQuality = 'high'
    g.drawImage(bmp, 0, 0, w, h)
    return new Promise((ok) => c.toBlob(ok, type, q))
  }
  let k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  let type = 'image/webp', q = 0.74, out = null
  for (let i = 0; i < 8; i++) {
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k))
    out = await encode(w, h, type, q)
    if (!out || (type === 'image/webp' && out.type !== 'image/webp')) {   // Safari cũ không xuất được WebP
      type = 'image/jpeg'; out = await encode(w, h, type, q)
    }
    if (!out || out.size <= target) break
    if (q > 0.5) q -= 0.08; else k *= 0.82                     // giảm chất lượng trước, rồi mới thu nhỏ
  }
  bmp.close?.()
  if (!out) throw new Error('Không đọc được ảnh')
  const keepOriginal = /^image\/(jpeg|webp)$/.test(file.type) && file.size <= out.size && file.size <= target
  return keepOriginal ? file : out
}
/**
 * Đọc tên sản phẩm + thương hiệu từ ảnh chụp vỏ hộp (Claude, qua Worker máy chủ ảnh: POST /ai-name).
 * examples: vài tên sản phẩm có sẵn để AI viết theo kiểu shop; brands: thương hiệu shop đang bán;
 * categories: [{ id, path }] danh mục của shop để AI chọn mục hợp nhất.
 * -> { name, brand, category_id (null nếu không chọn được), confidence: 'cao' | 'trung bình' | 'thấp', note }
 */
export async function aiReadName(file, { examples = [], brands = [], categories = [] } = {}) {
  if (!imageServer()) throw new Error('Chưa cấu hình máy chủ ảnh (Cài đặt › Máy chủ ảnh riêng Cloudflare R2), nên chưa đọc ảnh bằng AI được')
  const img = await compressImage(file, { max: 1280, target: 450 * 1024 })
  const b64 = await new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => bad(new Error('Không đọc được ảnh')); r.readAsDataURL(img) })
  const { data } = await sb.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Phiên đăng nhập trên web đã hết. Hãy đăng xuất rồi đăng nhập lại')
  let r
  try {
    r = await fetch(imageServer() + '/ai-name', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: b64, media: img.type || 'image/jpeg', examples, brands, categories }) })
  } catch { throw new Error('Không kết nối được máy chủ ảnh (kiểm tra mạng)') }
  const j = await r.json().catch(() => ({}))
  if (r.status === 404) throw new Error('Máy chủ ảnh chưa có chức năng đọc tên từ ảnh: cập nhật Worker lên bản 1.6.0 (file cloudflare-r2/worker.js)')
  if (!r.ok) throw new Error(j.error || `Máy chủ ảnh báo lỗi (mã ${r.status})`)
  return j
}
/** Ảnh gửi trong chat với khách: nén rồi lưu vào kho ảnh R2 -> đường dẫn ảnh */
export async function uploadChatImage(file) {
  if (!imageServer()) throw new Error('Chưa cấu hình máy chủ ảnh (Cài đặt › Máy chủ ảnh riêng Cloudflare R2) nên chưa gửi ảnh được')
  const blob = await compressImage(file)
  return imageServerPost('/chat-upload', blob, blob.type || 'image/jpeg')
}
/** Chép ảnh từ một đường dẫn (Supabase, KiotViet...) sang máy chủ ảnh riêng -> đường dẫn mới */
export const importImageToServer = (url, name) => imageServerPost('/import-url', JSON.stringify({ url, name }), 'application/json')

/**
 * Phiên đăng nhập TẠM (không lưu, không tự gia hạn): quản trị viên tạo tài khoản nhân viên
 * mà không bị đăng xuất khỏi tài khoản của chính mình.
 */
export function tempAuthClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'bs-tam-' + Date.now() }
  })
}

// ---------- Cây danh mục: nhóm lớn (parent_id rỗng) -> danh mục con ----------
const catSort = (a, b) => (a.sort_order || 0) - (b.sort_order || 0) || (a.name || '').localeCompare(b.name || '', 'vi')
/** Dựng cây từ bảng categories; sản phẩm không có danh mục thuộc nhóm "Sản phẩm khác" */
export function catTree(cats = []) {
  const groups = cats.filter((c) => !c.parent_id).sort(catSort)
  const children = {}
  for (const c of cats) if (c.parent_id) (children[c.parent_id] ||= []).push(c)
  Object.values(children).forEach((l) => l.sort(catSort))
  const other = groups.find((g) => g.name === 'Sản phẩm khác')
  return { groups, children, byId: Object.fromEntries(cats.map((c) => [c.id, c])), otherId: other ? other.id : 'other' }
}
/** Nhóm lớn của một danh mục (hoặc nhóm "Sản phẩm khác") */
export function groupIdOf(tree, categoryId) {
  const c = tree.byId[categoryId]
  return c ? (c.parent_id || c.id) : tree.otherId
}
/** "Trang điểm › Môi" */
export function catPath(tree, categoryId) {
  const c = tree.byId[categoryId]
  if (!c) return 'Sản phẩm khác'
  const g = c.parent_id && tree.byId[c.parent_id]
  return g ? `${g.name} › ${c.name}` : c.name
}
/** f = { group: 'all' | id, child: null | id } */
export function matchCat(tree, f, categoryId) {
  if (!f || f.group === 'all') return true
  if (String(groupIdOf(tree, categoryId)) !== String(f.group)) return false
  return !f.child || String(categoryId) === String(f.child)
}

/** Lọc theo cây danh mục: hàng nhóm lớn + hàng danh mục con, có đếm số sản phẩm */
export function CategoryChips({ cats, items, value, onChange }) {
  const tree = useMemo(() => catTree(cats), [cats])
  const counts = useMemo(() => {
    const g = {}, c = {}
    for (const p of items || []) { const gid = groupIdOf(tree, p.category_id); g[gid] = (g[gid] || 0) + 1; c[p.category_id] = (c[p.category_id] || 0) + 1 }
    return { g, c }
  }, [items, tree])
  const groups = tree.groups.filter((gr) => counts.g[gr.id])
  if (tree.otherId === 'other' && counts.g.other) groups.push({ id: 'other', name: 'Sản phẩm khác', icon: '📦' })
  const kids = value.group !== 'all' ? (tree.children[value.group] || []).filter((k) => counts.c[k.id]) : []
  return html`<div class="catbar">
    <div class="catrow">
      <button class=${'chip' + (value.group === 'all' ? ' on' : '')} onClick=${() => onChange({ group: 'all', child: null })}>Tất cả <span class="n">${num((items || []).length)}</span></button>
      ${groups.map((gr) => html`<button class=${'chip' + (String(value.group) === String(gr.id) ? ' on' : '')} onClick=${() => onChange({ group: gr.id, child: null })}>
        ${gr.icon && html`<span>${gr.icon}</span>`}${gr.name} <span class="n">${num(counts.g[gr.id])}</span></button>`)}
    </div>
    ${kids.length > 1 && html`<div class="catrow sub">
      <button class=${'chip' + (!value.child ? ' on' : '')} onClick=${() => onChange({ ...value, child: null })}>Tất cả</button>
      ${kids.map((k) => html`<button class=${'chip' + (String(value.child) === String(k.id) ? ' on' : '')} onClick=${() => onChange({ ...value, child: k.id })}>${k.name} <span class="n">${num(counts.c[k.id])}</span></button>`)}
    </div>`}
  </div>`
}

/** Ô chọn danh mục theo nhóm (dùng trong form sản phẩm) */
export function CategorySelect({ cats, value, onChange }) {
  const tree = useMemo(() => catTree(cats), [cats])
  return html`<select value=${value ?? ''} onChange=${(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
    <option value="">Sản phẩm khác (chưa phân loại)</option>
    ${tree.groups.map((g) => (tree.children[g.id] || []).length
      ? html`<optgroup label=${(g.icon ? g.icon + ' ' : '') + g.name}>${tree.children[g.id].map((c) => html`<option value=${c.id}>${g.name} › ${c.name}</option>`)}</optgroup>`
      : html`<option value=${g.id}>${(g.icon ? g.icon + ' ' : '') + g.name}</option>`)}
  </select>`
}

/** Đọc HẾT theo trang 1.000 dòng (máy chủ giới hạn 1.000 dòng mỗi lần đọc) */
export async function allRows(page) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const rows = await q(page(from, from + 999))
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

/** Biểu tượng quét mã (dùng chung cho mọi nút quét QR / mã vạch) */
export const QrIcon = ({ size = 22 } = {}) => html`<svg viewBox="0 0 24 24" width=${size} height=${size} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V4a1 1 0 0 1 1-1h3M17 3h3a1 1 0 0 1 1 1v3M21 17v3a1 1 0 0 1-1 1h-3M7 21H4a1 1 0 0 1-1-1v-3"/><rect x="7" y="7" width="4" height="4" rx=".6"/><rect x="13" y="7" width="4" height="4" rx=".6"/><rect x="7" y="13" width="4" height="4" rx=".6"/><path d="M13 13h1.6v1.6M17 13v.01M13 17h.01M15.6 15.6H17V17"/></svg>`
