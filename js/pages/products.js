import { html, useState, useMemo, useAsync, useEffect, useRef, rpc, q, sb, vnd, num, fmtDate, fmtDateTime, dayStart, displayName, initials, isAdmin, can, attempt, toast,
  Modal, Field, MoneyInput, Loading, UNITS, app, DAY, Tag, dealKindLabel, dealRemaining, ProductImg, uploadProductImage,
  catTree, catPath, matchCat, CategoryChips, CategorySelect, allRows, QrIcon, warehouseName, currentWarehouseId, aiReadName } from '../lib.js'
import { DealForm } from './deals.js'
import { XlsxSheet } from '../xlsx.js'
import { useProductSearch } from '../product-search.js'
import { useCatalog } from '../catalog.js'
import { CameraScanner, beep } from './pos.js'
import { DetailsCard, DetailsBulk } from './product-details.js'

/** Ô nhập mã có nút 📷 quét bằng camera. Máy quét cầm tay thì chỉ cần bấm vào ô rồi quét. */
function ScanInput({ value, onChange, onScanned, onGenerate, title = 'Quét mã vạch', disabled = false, placeholder = '', caps = true }) {
  const [open, setOpen] = useState(false)
  const [making, setMaking] = useState(false)
  async function generate() {
    if (String(value || '').trim() && !confirm(`Ô này đang có mã ${String(value).trim()}. Thay bằng mã vạch mới?`)) return
    setMaking(true)
    try { const code = await onGenerate(); if (code) { onChange(code); toast('Đã tạo mã vạch ' + code) } }
    catch (e) { toast('Chưa tạo được mã vạch: ' + (e.message || e), true) }
    setMaking(false)
  }
  return html`<div class="row" style="flex-wrap:nowrap;gap:6px">
    <input class="grow" style="min-width:0" value=${value} disabled=${disabled} inputmode="text" autocapitalize=${caps ? 'characters' : 'sentences'} placeholder=${placeholder}
      onInput=${(e) => onChange(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); if (e.target.value.trim()) { beep(); onScanned?.(e.target.value.trim()) } } }} />
    <button type="button" class="soft qr-btn" title="Quét mã vạch bằng camera" aria-label="Quét mã vạch" disabled=${disabled} onClick=${() => setOpen(true)}><${QrIcon} /></button>
    ${onGenerate && html`<button type="button" class="soft qr-btn" title="Tạo mã vạch mới cho hàng chưa có mã (mã nội bộ cửa hàng, đầu 20)" aria-label="Tạo mã vạch" disabled=${disabled || making} onClick=${generate}>${making ? '…' : html`<${BarcodeIcon} />`}</button>`}
    ${open && html`<${CameraScanner} title=${title} onClose=${() => setOpen(false)} onDetected=${(code) => { setOpen(false); onChange(code); onScanned?.(code) }} />`}
  </div>`
}

/** Chụp ảnh bằng webcam (máy tính). Điện thoại dùng thẳng camera của máy qua ô chọn ảnh có "capture" */
export function PhotoCapture({ onClose, onShot }) {
  const videoRef = useRef(null)
  const [err, setErr] = useState('')
  const [facing, setFacing] = useState('environment')
  useEffect(() => {
    let stream = null, alive = true
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((s) => { if (!alive) { s.getTracks().forEach((t) => t.stop()); return } stream = s; videoRef.current.srcObject = s; videoRef.current.play().catch(() => {}) })
      .catch((e) => setErr(e?.name === 'NotAllowedError' ? 'Chưa được cấp quyền camera. Hãy cho phép camera trong trình duyệt.' : e?.name === 'NotFoundError' ? 'Máy này không có camera.' : (e?.message || 'Không mở được camera')))
    if (!navigator.mediaDevices?.getUserMedia) setErr('Trình duyệt không hỗ trợ camera (cần HTTPS).')
    return () => { alive = false; stream?.getTracks().forEach((t) => t.stop()) }
  }, [facing])
  function shoot() {
    const v = videoRef.current
    if (!v?.videoWidth) return
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    c.toBlob((b) => b && onShot(new File([b], 'chup-' + Date.now() + '.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92)
  }
  return html`<${Modal} title="Chụp ảnh sản phẩm" onClose=${onClose}>
    <div class="col camera-scanner">
      <div class="camera-view"><video ref=${videoRef} playsInline muted></video></div>
      ${err && html`<div class="bad small">${err}</div>`}
      <div class="row"><button type="button" class="ghost" onClick=${() => setFacing(facing === 'environment' ? 'user' : 'environment')}>🔄 Đổi camera</button>
        <button type="button" disabled=${!!err} onClick=${shoot}>📸 Chụp</button></div>
    </div>
  <//>`
}

/** Ô đơn vị tính: gõ tùy ý, hoặc bấm một gợi ý bên dưới (Chai, Tuýp, Hộp…) */
function UnitInput({ value, onChange }) {
  const v = String(value || '')
  const low = v.trim().toLowerCase()
  // Đang gõ: đưa gợi ý khớp lên trước; ô trống: hiện tất cả
  const sugg = low ? [...UNITS.filter((u) => u.toLowerCase().startsWith(low)), ...UNITS.filter((u) => !u.toLowerCase().startsWith(low))] : UNITS
  return html`<div class="unit-input">
    <input value=${v} placeholder="Gõ đơn vị hoặc chọn gợi ý" maxlength="50" onInput=${(e) => onChange(e.target.value)} />
    <div class="unit-sugg">${sugg.map((u) => html`<button type="button" class=${u.toLowerCase() === low ? 'on' : ''} onClick=${() => onChange(u)}>${u}</button>`)}</div>
  </div>`
}

function BarcodeIcon() {
  return html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor"><rect x="3" y="5" width="1.6" height="11"/><rect x="6" y="5" width="0.9" height="11"/><rect x="8.4" y="5" width="2" height="11"/><rect x="11.8" y="5" width="0.9" height="11"/><rect x="14" y="5" width="1.6" height="11"/><rect x="17" y="5" width="0.9" height="11"/><rect x="19.3" y="5" width="1.7" height="11"/><path d="M19 17.5h2v1.5h1.5v2H21v1.5h-2V21h-1.5v-2H19z"/></svg>`
}

/** Số kiểm tra EAN-13 cho 12 chữ số đầu */
export function ean13Check(d12) {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(d12[i]) * (i % 2 ? 3 : 1)
  return String((10 - (sum % 10)) % 10)
}
const isStoreCode = (c) => /^20\d{11}$/.test(String(c || '')) && ean13Check(String(c).slice(0, 12)) === String(c)[12]

/**
 * Mã vạch nội bộ cho hàng chưa có mã: EAN-13 đầu "20" (GS1 dành cho hàng cửa hàng tự dán nhãn, không trùng mã nhà sản xuất)
 * = 20 + số thứ tự 10 chữ số (lớn nhất đang dùng + 1) + số kiểm tra. Kiểm tra lại trên máy chủ để chắc không trùng.
 */
async function nextStoreBarcode(taken = []) {
  const top = async (table, col) => (await q(sb.from(table).select(col).like(col, '20___________').order(col, { ascending: false }).limit(20))).map((r) => r[col])
  const all = (await Promise.all([top('products', 'barcode'), top('products', 'sku'), top('product_units', 'barcode'), top('product_units', 'sku')])).flat().concat(taken)
  let serial = all.filter(isStoreCode).reduce((m, c) => Math.max(m, Number(String(c).slice(2, 12))), 0)
  for (let tries = 0; tries < 20; tries++) {
    serial += 1
    const d12 = '20' + String(serial).padStart(10, '0')
    const code = d12 + ean13Check(d12)
    if (taken.includes(code)) continue
    const [ps, us] = await Promise.all([
      q(sb.from('products').select('id').or(`sku.eq.${code},barcode.eq.${code}`).limit(1)),
      q(sb.from('product_units').select('id').or(`sku.eq.${code},barcode.eq.${code}`).limit(1))
    ])
    if (!ps.length && !us.length) return code
  }
  throw new Error('không tìm được mã trống, thử lại sau')
}

/** Báo nếu mã đã thuộc sản phẩm khác (tránh tạo trùng) */
async function warnIfCodeUsed(code, productId) {
  const c = String(code || '').trim()
  if (!c || !/^[\w.-]+$/.test(c)) return
  try {
    const [ps, us] = await Promise.all([
      q(sb.from('products').select('id,name').or(`sku.ilike.${c},barcode.eq.${c}`).limit(3)),
      q(sb.from('product_units').select('product_id,unit_name').or(`sku.ilike.${c},barcode.eq.${c}`).eq('active', true).limit(3))
    ])
    const other = ps.find((x) => Number(x.id) !== Number(productId))
    const otherUnit = us.find((x) => Number(x.product_id) !== Number(productId))
    if (other) toast(`Mã ${c} đã dùng cho sản phẩm "${other.name}". Kiểm tra lại để không tạo trùng.`, true)
    else if (otherUnit) toast(`Mã ${c} đã dùng cho đơn vị "${otherUnit.unit_name}" của một sản phẩm khác.`, true)
  } catch { /* mất mạng: bỏ qua kiểm tra */ }
}

const whCount = () => (app.locations?.warehouses || []).length
const ROWS = 60      // vẽ dần từng đợt khi cuộn tới cuối, vẽ cả nghìn dòng một lúc làm điện thoại đứng hình
function MoreOnScroll({ onMore }) {
  const ref = useRef()
  useEffect(() => {
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) onMore() }, { rootMargin: '900px 0px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [])
  return html`<button ref=${ref} class="ghost" style="width:100%" onClick=${onMore}>Xem thêm</button>`
}

export function Products() {
  const [term, setTerm] = useState('')
  const [cat, setCat] = useState({ group: 'all', child: null })
  const [editing, setEditing] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [managingCats, setManagingCats] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [bulkDetails, setBulkDetails] = useState(false)
  const { data, fresh, error, reload } = useCatalog()
  const find = useProductSearch(data?.products)
  const { list, related } = useMemo(() => {
    if (!data) return { list: [], related: [] }
    const tree = catTree(data.cats)
    const inCat = (p) => matchCat(tree, cat, p.category_id)
    if (!term.trim()) return { list: data.products.filter(inCat), related: [] }
    const r = find(term)
    return { list: r.direct.filter(inCat), related: r.related.filter((p) => p.active && inCat(p)).slice(0, 40) }
  }, [data, find, term, cat])

  const tree = useMemo(() => catTree(data?.cats), [data])
  const packs = useMemo(() => {                         // đơn vị hộp / thùng của từng sản phẩm
    const m = new Map()
    for (const u of data?.units || []) if (!u.is_base && Number(u.conversion_factor) > 1) { const id = Number(u.product_id); m.has(id) ? m.get(id).push(u) : m.set(id, [u]) }
    return m
  }, [data])
  // Xem theo kho: '' = tất cả kho (tồn tổng); chọn 1 kho thì cột Tồn là tồn của kho đó
  const whs = app.locations?.warehouses || []
  const [wh, setWh] = useState(() => (!isAdmin() && whs.length > 1 && currentWarehouseId() ? String(currentWarehouseId()) : ''))
  const [hideZero, setHideZero] = useState(false)
  const whStock = useAsync(() => whs.length > 1
    ? allRows((from, to) => sb.from('batches').select('product_id,warehouse_id,quantity').gt('quantity', 0).order('id').range(from, to))
      .then((rows) => {
        const m = new Map()                              // product_id -> { warehouse_id: tồn }
        for (const r of rows) { const id = Number(r.product_id); const o = m.get(id) || {}; o[r.warehouse_id] = (o[r.warehouse_id] || 0) + Number(r.quantity); m.set(id, o) }
        return m
      }).catch(() => null)
    : Promise.resolve(null), [data])
  const stockOf = (p) => (wh && whStock.data ? (whStock.data.get(Number(p.id))?.[wh] || 0) : Number(p.stock || 0))
  const whBreak = (p) => (!wh && whStock.data ? Object.entries(whStock.data.get(Number(p.id)) || {}).filter(([, n]) => n > 0)
    .map(([w, n]) => `${warehouseName(Number(w)) || 'Kho #' + w} ${num(n)}`).join(' · ') : '')
  const shown = wh && hideZero ? list.filter((p) => stockOf(p) > 0) : list
  const [limit, setLimit] = useState(ROWS)
  useEffect(() => setLimit(ROWS), [term, cat, wh, hideZero])

  // Quét mã vạch (camera hoặc máy quét cầm tay + Enter): trùng đúng SKU / mã vạch của sản phẩm hay đơn vị -> mở luôn sản phẩm đó
  function openByCode(raw) {
    const code = String(raw || '').trim().toLowerCase()
    if (!code || !data) return
    const same = (v) => String(v || '').trim().toLowerCase() === code
    const ids = new Set(data.products.filter((p) => same(p.sku) || same(p.barcode)).map((p) => Number(p.id)))
    for (const u of data.units) if (same(u.sku) || same(u.barcode)) ids.add(Number(u.product_id))
    setCat({ group: 'all', child: null })            // sản phẩm tìm được có thể nằm ngoài danh mục đang lọc
    if (ids.size === 1) setOpenId([...ids][0])
    else if (!ids.size) toast(`Chưa có sản phẩm nào có mã ${String(raw).trim()}`, true)
    // nhiều sản phẩm trùng mã: để danh sách kết quả tìm kiếm hiện ra cho chọn
  }

  async function exportProducts() {
    if (!data) return
    setExporting(true)
    try {
      const sheet = new XlsxSheet('Danh mục sản phẩm')
      const headers = ['Mã SKU', 'Tên sản phẩm', 'Phân loại / Dung tích', 'Thương hiệu', 'Xuất xứ', 'Danh mục', 'Đơn vị tồn gốc', 'Mã vạch', 'Đơn vị cùng loại (quy đổi; SKU; mã vạch; giá)', 'Thuộc tính', 'Giá bán']
      if (can('cost')) headers.push('Giá vốn')
      headers.push(wh ? `Tồn kho (${warehouseName(Number(wh))})` : 'Tồn kho', 'Tồn tối thiểu', 'Theo dõi HSD', 'Trạng thái', 'Mô tả', 'Ảnh')
      const head = sheet.style({ bold: true, hAlign: 'center', wrap: true, border: true })
      const text = sheet.style({ border: true, wrap: true })
      const number = sheet.style({ hAlign: 'right', border: true })
      const tree = catTree(data.cats)
      const widths = [18, 34, 24, 22, 18, 30, 18, 22, 58, 36, 16]
      if (can('cost')) widths.push(16)
      widths.push(14, 16, 14, 16, 40, 42)
      headers.forEach((name, i) => { sheet.text(1, i + 1, name, head); sheet.width(i + 1, widths[i] || 18) })
      shown.forEach((p, idx) => {
        const row = idx + 2
        const units = data.units.filter((u) => Number(u.product_id) === Number(p.id))
        const unitText = units.map((u) => `${u.unit_name} ×${u.conversion_factor} ${p.unit || ''}; ${u.sku}; ${u.barcode}; ${u.sale_price}`).join(' | ')
        const attrText = (Array.isArray(p.attributes) ? p.attributes : []).map((a) => `${a.name}: ${a.value}`).join(' | ')
        const values = [p.sku, p.name, p.variant || '', p.brand || '', p.origin || '', catPath(tree, p.category_id) || 'Sản phẩm khác', p.unit || '', p.barcode || '', unitText, attrText]
        values.forEach((value, col) => sheet.text(row, col + 1, String(value ?? ''), text))
        let col = 11
        sheet.number(row, col++, Number(p.sale_price || 0), number)
        if (can('cost')) sheet.number(row, col++, Number(p.cost_price || 0), number)
        sheet.number(row, col++, stockOf(p), number)
        sheet.number(row, col++, Number(p.min_stock || 0), number)
        sheet.text(row, col++, p.track_expiry ? 'Có' : 'Không', text)
        sheet.text(row, col++, p.active ? 'Đang kinh doanh' : 'Ngừng bán', text)
        sheet.text(row, col++, p.description || '', text)
        sheet.text(row, col, p.image_url || '', text)
      })
      sheet.freeze = 1
      const blob = await sheet.toBlob()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `Danh_muc_san_pham_${new Date().toISOString().slice(0, 10)}.xlsx`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
      toast(`Đã xuất ${num(shown.length)} sản phẩm ra Excel`)
    } catch (e) { toast(e.message || 'Không thể xuất Excel', true) }
    finally { setExporting(false) }
  }

  if (!data) return error ? html`<div class="card bad">Không tải được sản phẩm: ${error}. <button class="ghost sm" onClick=${reload}>Thử lại</button></div>` : html`<${Loading} />`
  const rows = related.length ? [...shown, null, ...related] : shown
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Sản phẩm (${data.products.length})</h1>
      <button class="ghost" disabled=${exporting} onClick=${exportProducts}>${exporting ? 'Đang xuất…' : '⬇️ Xuất Excel'}</button>
      ${can('products') && html`<button class="ghost" onClick=${() => setBulkDetails(true)}>✨ Chi tiết bằng AI</button>`}
      ${can('products') && html`<button class="ghost" onClick=${() => setManagingCats(true)}>Danh mục</button><a class="btn-link soft" href="#/quick-photo">📸 Thêm ảnh nhanh</a><button onClick=${() => setEditing({})}>+ Thêm sản phẩm</button>`}</div>
    <${ScanInput} title="Quét mã vạch để tìm sản phẩm" caps=${false} placeholder="Tìm tên, nhu cầu (trị mụn, kcn…), SKU, mã vạch — hoặc bấm nút quét"
      value=${term} onChange=${setTerm} onScanned=${openByCode} />
    <${CategoryChips} cats=${data.cats} items=${data.products} value=${cat} onChange=${setCat} />
    ${whs.length > 1 && html`<div class="row" style="flex-wrap:wrap;gap:8px">
      <select value=${wh} style="max-width:240px" onChange=${(e) => setWh(e.target.value)}>
        <option value="">🏢 Tất cả kho (tồn tổng)</option>
        ${whs.map((w) => html`<option value=${String(w.id)}>🏪 ${w.name}</option>`)}</select>
      ${wh && html`<label class="row small" style="cursor:pointer"><input type="checkbox" style="width:auto" checked=${hideZero} onChange=${(e) => setHideZero(e.target.checked)} />Ẩn hàng đã hết ở kho này</label>`}
      ${whStock.loading && html`<span class="muted small">Đang tải tồn theo kho…</span>`}</div>`}
    <div class="muted small">${num(shown.length)} sản phẩm${cat.group !== 'all' ? ' trong ' + (cat.child ? catPath(catTree(data.cats), cat.child) : (catTree(data.cats).byId[cat.group]?.name || 'Sản phẩm khác')) : ''}</div>
    <div class="card table-wrap"><table>
      <thead><tr><th>Sản phẩm</th><th>SKU / Mã vạch</th><th class="right">Giá bán</th>${can('cost') && html`<th class="right">Giá vốn</th>`}<th class="right">Tồn${wh ? html`<div class="muted small" style="font-weight:400">${warehouseName(Number(wh))}</div>` : ''}</th></tr></thead>
      <tbody>${rows.slice(0, limit).map((p) => !p ? html`<tr key="rel"><td colspan="5" class="rel-head"><b>Sản phẩm liên quan</b></td></tr>` : html`<tr class="click" onClick=${() => setOpenId(p.id)}>
        <td><div class="row" style="flex-wrap:nowrap"><${ProductImg} p=${p} size=${40} />
          <div><b>${displayName(p)}</b><div class="muted small">${p.brand}${p.active ? '' : ' • Ngừng bán'}</div>
            <span class="catpath">${catPath(tree, p.category_id)}</span></div></div></td>
        <td class="small">${p.sku}<div class="muted">${p.barcode}</div></td><td class="right">${vnd(p.sale_price)}</td>
        ${can('cost') && html`<td class="right small">${vnd(p.cost_price)}</td>`}
        <td class=${'right bold ' + (stockOf(p) <= p.min_stock ? 'warn' : '')}>${stockOf(p)}<div class="muted small" style="font-weight:400">${(packs.get(Number(p.id)) || []).map((u) => `≈ ${num(stockOf(p) / u.conversion_factor)} ${u.unit_name}`).join(' · ')}</div>
          ${whBreak(p) && html`<div class="small" style="font-weight:400;color:#1e88e5;white-space:nowrap">${whBreak(p)}</div>`}</td></tr>`)}</tbody></table>
      ${rows.length > limit && html`<${MoreOnScroll} key=${limit} onMore=${() => setLimit((n) => n + ROWS)} />`}</div>
    ${editing && !fresh && html`<${Modal} title="Đang tải dữ liệu mới nhất…" onClose=${() => setEditing(null)}><${Loading} /><//>`}
    ${editing && fresh && html`<${ProductForm} initial=${editing} cats=${data.cats} existingUnits=${data.units.filter((u) => Number(u.product_id) === Number(editing.id))} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
    ${openId && html`<${ProductDetail} id=${openId} cats=${data.cats} onClose=${() => setOpenId(null)} onEdit=${(p) => { setOpenId(null); setEditing(p) }} onChanged=${reload} />`}
    ${managingCats && html`<${Categories} cats=${data.cats} onClose=${() => setManagingCats(false)} onChanged=${reload} />`}
    ${bulkDetails && html`<${DetailsBulk} cats=${data.cats} onClose=${() => setBulkDetails(false)} />`}
  </div>`
}

/** noOpeningStock: mở từ phiếu nhập kho -> không hỏi tồn ban đầu (số lượng nhập nằm trên phiếu) */
// Nút đọc tên sản phẩm + thương hiệu từ ảnh chụp vỏ hộp (AI). Kết quả chỉ điền vào ô để người dùng xem, sửa rồi mới lưu.
let nameHints = null       // tên mẫu + thương hiệu của shop, tải 1 lần mỗi lần mở web
async function loadNameHints() {
  if (nameHints) return nameHints
  const [recent, brands] = await Promise.all([
    q(sb.from('products').select('name,brand').eq('active', true).neq('brand', '').order('id', { ascending: false }).limit(15)).catch(() => []),
    q(sb.from('products').select('brand').neq('brand', '').limit(5000)).catch(() => [])
  ])
  const count = new Map()
  brands.forEach((r) => { const b = String(r.brand).trim(); if (b) count.set(b, (count.get(b) || 0) + 1) })
  nameHints = { examples: recent.map((r) => r.name).filter(Boolean), brands: [...count.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, 400) }
  return nameHints
}
function NameFromPhoto({ image, cats = [], onResult }) {
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState(null)
  const [menu, setMenu] = useState(false)
  const fileRef = useRef(null)
  async function run(file) {
    setMenu(false); setBusy(true); setRes(null)
    try {
      const tree = catTree(cats)
      const categories = cats.filter((c) => c.name !== 'Sản phẩm khác').map((c) => ({ id: c.id, path: catPath(tree, c.id) }))
      const r = await aiReadName(file, { ...(await loadNameHints()), categories })
      if (!r.name) { toast('Không đọc được tên sản phẩm từ ảnh này. Chụp rõ mặt trước của vỏ hộp rồi thử lại.', true); return }
      onResult(r); setRes(r)
      toast(r.confidence === 'thấp' ? 'Đã điền tên, nhưng AI không chắc chắn: kiểm tra kỹ trước khi lưu' : 'Đã điền tên từ ảnh, kiểm tra rồi bấm Lưu')
    } catch (e) { toast(e.message || 'Không đọc được ảnh', true) } finally { setBusy(false) }
  }
  async function useSaved() {
    setMenu(false)
    try { const r = await fetch(image); if (!r.ok) throw 0; await run(await r.blob()) } catch { toast('Không tải được ảnh sản phẩm', true) }
  }
  const pick = () => { if (image) setMenu((x) => !x); else fileRef.current?.click() }
  return html`<span style="position:relative;flex:none">
    <button type="button" class="ghost sm" style="height:100%;white-space:nowrap" disabled=${busy} title="Chụp vỏ hộp, AI tự đọc tên sản phẩm và thương hiệu" onClick=${pick}>${busy ? 'Đang đọc…' : '📷 Đọc từ ảnh'}</button>
    <input ref=${fileRef} type="file" accept="image/*" capture="environment" hidden onChange=${(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(f) }} />
    ${menu && html`<div class="card col" style="position:absolute;right:0;top:calc(100% + 4px);z-index:20;padding:8px;gap:6px;min-width:190px;box-shadow:0 8px 24px rgba(0,0,0,.15)">
      <button type="button" class="soft sm" onClick=${() => { setMenu(false); fileRef.current?.click() }}>📷 Chụp / chọn ảnh khác</button>
      <button type="button" class="ghost sm" onClick=${useSaved}>🖼️ Dùng ảnh sản phẩm</button></div>`}
    ${res && (res.note || res.confidence !== 'cao') && html`<div class="small" style="position:absolute;right:0;top:calc(100% + 4px);z-index:19;width:min(320px,80vw);background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px;box-shadow:0 6px 18px rgba(0,0,0,.12)">
      <b class=${res.confidence === 'thấp' ? 'bad' : 'warn'}>AI chắc chắn: ${res.confidence}</b>${res.note && html`<div class="muted">${res.note}</div>`}
      <button type="button" class="ghost sm" style="margin-top:6px" onClick=${() => setRes(null)}>Đã xem</button></div>`}
  </span>`
}

// Dung tích và màu lưu chung một cột "variant" (để web khách, hóa đơn... vẫn hiện như cũ): "50ml · Đỏ 01".
// Giá trị cũ chỉ có một phần: có số + đơn vị đo (ml, g...) thì là dung tích, còn lại là màu.
const VSEP = ' · '
export function splitVariant(v) {
  const parts = String(v || '').split(VSEP).map((x) => x.trim()).filter(Boolean)
  if (parts.length >= 2) return [parts[0], parts.slice(1).join(VSEP)]
  const one = parts[0] || ''
  return /\d\s*(ml|l|g|gr|gram|kg|mg|oz|fl\.? ?oz|miếng|viên|gói|cái|ống|tờ)\b/i.test(one) ? [one, ''] : ['', one]
}
export const joinVariant = (cap, color) => [cap, color].map((x) => String(x || '').trim()).filter(Boolean).join(VSEP)

export function ProductForm({ initial, cats, existingUnits = [], onClose, onSaved, noOpeningStock = false }) {
  const [p, setP] = useState({ sku: '', name: '', brand: '', origin: '', category_id: null, variant: '', unit: 'Chai', barcode: '', cost_price: 0,
    sale_price: 0, min_stock: 3, track_expiry: true, description: '', active: true, image_url: '', ...initial })
  const [units, setUnits] = useState(() => {
    const rows = existingUnits.map((u) => ({ ...u }))
    if (!rows.some((u) => u.is_base)) rows.unshift({ unit_name: initial.unit || 'Chai', sku: initial.sku || '', barcode: initial.barcode || '', conversion_factor: 1,
      sale_price: Number(initial.sale_price || 0), cost_price: Number(initial.cost_price || 0), is_base: true, active: true })
    return rows
  })
  const baseUnit = units.find((u) => u.is_base)
  const [vCap, setVCap] = useState(() => splitVariant(initial?.variant)[0])
  const [vColor, setVColor] = useState(() => splitVariant(initial?.variant)[1])
  const [attributes, setAttributes] = useState(() => Array.isArray(initial.attributes) ? initial.attributes.map((a) => ({ name: a.name || '', value: a.value || '' })) : [])
  const [uploading, setUploading] = useState(false)
  const [shooting, setShooting] = useState(false)
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  async function pickImage(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    await uploadFile(file)
  }
  async function uploadFile(file) {
    if (!file) return
    setUploading(true)
    try { const url = await uploadProductImage(file, p.sku || p.name); setP((o) => ({ ...o, image_url: url })); toast('Đã tải ảnh lên') }
    catch (err) { toast(err.message, true) } finally { setUploading(false) }
  }
  const [openingStock, setOpeningStock] = useState(0)
  const set = (k) => (e) => setP({ ...p, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e })
  const [saving, setSaving] = useState(false)
  async function save() {
    if (saving) return
    setSaving(true)
    try { await doSave() } finally { setSaving(false) }
  }
  async function doSave() {
    if (!p.name.trim() || !p.sku.trim()) return toast('Vui lòng nhập tên và mã SKU', true)
    if (!(Number(units.find((u) => u.is_base)?.sale_price) > 0)) return toast('Giá bán của đơn vị gốc phải lớn hơn 0', true)
    const row = { sku: p.sku.trim().toUpperCase(), name: p.name.trim(), brand: p.brand.trim(), origin: p.origin.trim(),
      category_id: p.category_id ? Number(p.category_id) : null, variant: joinVariant(vCap, vColor), unit: (units.find((u) => u.is_base)?.unit_name || p.unit).trim(), barcode: (units.find((u) => u.is_base)?.barcode || p.barcode).trim(),
      cost_price: Number(units.find((u) => u.is_base)?.cost_price ?? p.cost_price), sale_price: Number(units.find((u) => u.is_base)?.sale_price ?? p.sale_price), min_stock: Number(p.min_stock) || 0, track_expiry: p.track_expiry,
      attributes: attributes.filter((a) => a.name.trim() && a.value.trim()).map((a) => ({ name: a.name.trim(), value: a.value.trim() })),
      description: p.description, active: p.active, image_url: (p.image_url || '').trim() }
    if (row.image_url && !/^https?:\/\//i.test(row.image_url)) return toast('Đường dẫn ảnh phải bắt đầu bằng http:// hoặc https://', true)
    const baseCount = units.filter((u) => u.is_base).length
    if (baseCount !== 1 || Number(units.find((u) => u.is_base)?.conversion_factor) !== 1) return toast('Cần đúng một đơn vị gốc với tỷ lệ quy đổi là 1', true)
    if (units.some((u) => !u.unit_name.trim() || !Number.isInteger(Number(u.conversion_factor)) || Number(u.conversion_factor) < 1 || Number(u.sale_price) < 0 || Number(u.cost_price) < 0)) return toast('Kiểm tra tên đơn vị, tỷ lệ quy đổi và giá của từng đơn vị', true)
    const ok = await attempt(async () => {
      let productId = p.id
      if (productId) await q(sb.from('products').update(row).eq('id', productId))
      else productId = (await q(sb.from('products').insert(row).select()))[0].id
      await rpc('save_product_units', { p_product_id: productId, p_units: units.map((u) => ({ id: u.id || null, unit_name: u.unit_name.trim(), sku: u.sku.trim(), barcode: u.barcode.trim(),
        conversion_factor: Number(u.conversion_factor), sale_price: Number(u.sale_price) || 0, cost_price: Number(u.cost_price) || 0, is_base: !!u.is_base, active: u.active !== false, source_code: u.source_code || `MANUAL:${row.sku}` })) })
      if (!noOpeningStock && !p.track_expiry && openingStock > 0 && !p.id) await rpc('adjust_stock', { p_product_id: productId, p_actual: openingStock, ...(whCount() > 1 && currentWarehouseId() ? { p_warehouse_id: currentWarehouseId() } : {}) })
      return { id: productId }
    }, 'Đã lưu sản phẩm')
    if (ok) onSaved(ok)
  }
  // Nút Hủy / Lưu ngay trên đầu form (luôn thấy, không phải kéo xuống cuối)
  const head = html`<span class="pf-title"><span class="pf-name">${p.id ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}</span>
    <span class="pf-acts"><button type="button" class="ghost sm" onClick=${onClose}>Hủy</button>
      <button type="button" class="sm" disabled=${saving || uploading} onClick=${save}>${saving ? 'Đang lưu…' : 'Lưu'}</button></span></span>`
  // Tạo mã vạch mới: tránh cả các mã đang nhập trong form (chưa lưu)
  const genCode = () => nextStoreBarcode([p.sku, p.barcode, ...units.flatMap((u) => [u.sku, u.barcode])].map((x) => String(x || '').trim()).filter(Boolean))
  return html`<${Modal} title=${head} wide onClose=${onClose}>
    <div class="row pf-expiry" style="margin-bottom:10px">
      <label class="row"><input type="checkbox" style="width:auto" checked=${p.track_expiry} disabled=${p.id && p.stock > 0} onChange=${set('track_expiry')} /><b>Quản lý hạn sử dụng (theo lô)</b></label>
      ${p.track_expiry && !p.id && html`<span class="muted small">Hàng có hạn sử dụng: nhập tồn kho qua mục Nhập kho (ghi số lô, HSD).</span>`}
      ${p.id && p.stock > 0 && html`<span class="muted small">Đang có tồn kho nên không đổi được.</span>`}
    </div>
    <div class="grid g3">
      <${Field} label="Mã SKU * (quét mã vạch)"><${ScanInput} title="Quét mã vạch làm mã SKU" value=${p.sku}
        onChange=${(v) => {
          // SKU là mã vạch: mã vạch đơn vị gốc đang trống hoặc đang giống SKU cũ thì điền theo
          setUnits((us) => us.map((u) => u.is_base && (!String(u.barcode || '').trim() || u.barcode === p.sku) && /^\d{6,}$/.test(v.trim()) ? { ...u, barcode: v.trim() } : u))
          setP((o) => ({ ...o, sku: v }))
        }}
        onScanned=${(code) => warnIfCodeUsed(code, p.id)} onGenerate=${genCode} /><//>
      <${Field} label="Tên sản phẩm *"><div class="row" style="gap:6px;flex-wrap:nowrap"><input class="grow" value=${p.name} onInput=${set('name')} />
        <${NameFromPhoto} image=${p.image_url} cats=${cats} onResult=${(r) => setP((o) => ({ ...o, name: r.name || o.name,
          brand: r.brand && !String(o.brand || '').trim() ? r.brand : o.brand,
          category_id: r.category_id && !o.category_id ? r.category_id : o.category_id }))} /></div><//>
      <${Field} label="Thương hiệu"><input value=${p.brand} onInput=${set('brand')} /><//>
      <${Field} label="Danh mục"><${CategorySelect} cats=${cats} value=${p.category_id} onChange=${(v) => setP((o) => ({ ...o, category_id: v }))} /><//>
      <${Field} label="Đơn vị tính gốc (đơn vị nhỏ nhất) *"><${UnitInput} value=${baseUnit?.unit_name ?? p.unit}
        onChange=${(v) => setUnits((us) => us.map((u) => u.is_base ? { ...u, unit_name: v } : u))} /><//>
      <div class="pf-pair">
        <${Field} label="Dung tích / khối lượng"><input placeholder="VD: 50ml, 100g" value=${vCap} onInput=${(e) => setVCap(e.target.value)} /><//>
        <${Field} label="Màu / mã màu"><input placeholder="VD: Đỏ cam 02" value=${vColor} onInput=${(e) => setVColor(e.target.value)} /><//>
      </div>
      <div class="pf-pair">
        <${Field} label=${'Giá bán' + (baseUnit?.unit_name ? ' / ' + baseUnit.unit_name : '') + ' *'}><${MoneyInput} value=${baseUnit?.sale_price || 0}
          onChange=${(v) => setUnits((us) => us.map((u) => u.is_base ? { ...u, sale_price: v } : u))} placeholder="Nhập giá bán" /><//>
        <${Field} label=${'Giá vốn' + (baseUnit?.unit_name ? ' / ' + baseUnit.unit_name : '')}><${MoneyInput} value=${baseUnit?.cost_price || 0}
          onChange=${(v) => setUnits((us) => us.map((u) => u.is_base ? { ...u, cost_price: v } : u))} placeholder="Nhập giá vốn" /><//>
      </div>
      <${Field} label="Mã vạch đơn vị gốc"><${ScanInput} title="Quét mã vạch đơn vị gốc" value=${units.find((u) => u.is_base)?.barcode || p.barcode}
        onChange=${(v) => setUnits((us) => us.map((u) => u.is_base ? { ...u, barcode: v } : u))} onScanned=${(code) => warnIfCodeUsed(code, p.id)} onGenerate=${genCode} /><//>
      <${Field} label="Xuất xứ"><input value=${p.origin} onInput=${set('origin')} /><//>
      <${Field} label="Tồn tối thiểu (đơn vị gốc)"><input type="number" value=${p.min_stock} onInput=${set('min_stock')} /><//>
      ${!p.id && !p.track_expiry && !noOpeningStock && html`<${Field} label="Tồn kho ban đầu"><input type="number" min="0" value=${openingStock || ''} onInput=${(e) => setOpeningStock(Number(e.target.value) || 0)} /><//>`}
    </div>
    <section class="product-editor-section">
      <div><b>Đơn vị tính</b><div class="muted small">Tồn chỉ lưu một lần theo đơn vị nhỏ nhất. Ví dụ chọn “miếng” làm đơn vị gốc: 1 miếng = 1, 1 hộp 10 miếng = 10 miếng. Hệ thống tự quy đổi khi nhập/bán.</div></div>
      ${p.id && Number(p.stock) > 0 && html`<div class="small warn">Sản phẩm đang có tồn: không đổi tỷ lệ quy đổi để tránh làm sai số lượng lô.</div>`}
      <div class="table-wrap"><table class="product-unit-table"><thead><tr><th>Đơn vị</th><th>Quy đổi ra đơn vị gốc</th><th>Mã hàng</th><th>Mã vạch</th><th>Giá vốn</th><th>Giá bán</th><th>Bán</th><th></th></tr></thead>
        <tbody>${units.map((u, i) => html`<tr><td><input value=${u.unit_name} disabled=${!!u.is_base} onInput=${(e) => setUnits(units.map((x, j) => i === j ? { ...x, unit_name: e.target.value } : x))} /></td>
          <td><input type="number" min="1" step="1" value=${u.conversion_factor} disabled=${!!u.is_base || (u.id && p.id && Number(p.stock) > 0)} onInput=${(e) => setUnits(units.map((x, j) => i === j ? { ...x, conversion_factor: e.target.value } : x))} /> <span class="muted small">${units.find((x) => x.is_base)?.unit_name}</span></td>
          <td><input value=${u.sku} onInput=${(e) => setUnits(units.map((x, j) => i === j ? { ...x, sku: e.target.value } : x))} /></td>
          <td style="min-width:170px"><${ScanInput} title=${'Quét mã vạch ' + (u.unit_name || 'đơn vị')} value=${u.barcode}
            onChange=${(v) => setUnits((us) => us.map((x, j) => i === j ? { ...x, barcode: v } : x))} onScanned=${(code) => warnIfCodeUsed(code, p.id)} onGenerate=${genCode} /></td>
          <td><${MoneyInput} value=${u.cost_price} onChange=${(v) => setUnits(units.map((x, j) => i === j ? { ...x, cost_price: v } : x))} /></td>
          <td><${MoneyInput} value=${u.sale_price} onChange=${(v) => setUnits(units.map((x, j) => i === j ? { ...x, sale_price: v } : x))} /></td>
          <td><input type="checkbox" checked=${u.active !== false} onChange=${(e) => setUnits(units.map((x, j) => i === j ? { ...x, active: e.target.checked } : x))} /></td>
          <td>${!u.is_base && html`<button class="ghost sm" title="Bỏ đơn vị này" onClick=${() => setUnits(units.filter((_, j) => j !== i))}>🗑</button>`}</td></tr>`)}</tbody></table></div>
      <button class="ghost sm" onClick=${() => setUnits([...units, { unit_name: '', sku: '', barcode: '', conversion_factor: 1, sale_price: 0, cost_price: 0, is_base: false, active: true }])}>＋ Thêm đơn vị</button>
    </section>
    <section class="product-editor-section"><div><b>Thuộc tính</b><div class="muted small">Ví dụ: màu sắc, dung tích, hương vị, kích cỡ.</div></div>
      ${attributes.map((a, i) => html`<div class="row product-attribute-row"><select value=${a.name} onChange=${(e) => setAttributes(attributes.map((x, j) => i === j ? { ...x, name: e.target.value } : x))}>
        <option value="">Chọn thuộc tính</option>${['Hương vị', 'Dung tích', 'Màu sắc', 'Kích cỡ', 'Chất liệu', 'Khác'].map((v) => html`<option value=${v}>${v}</option>`)}</select>
        <input placeholder="Nhập giá trị thuộc tính" value=${a.value} onInput=${(e) => setAttributes(attributes.map((x, j) => i === j ? { ...x, value: e.target.value } : x))} />
        <button class="ghost sm" onClick=${() => setAttributes(attributes.filter((_, j) => j !== i))}>🗑</button></div>`)}
      <button class="ghost sm" onClick=${() => setAttributes([...attributes, { name: '', value: '' }])}>＋ Thêm thuộc tính</button>
    </section>
    <section class="product-editor-section"><div class="row"><b>Hàng cùng loại</b><span class="grow"></span><span class="small muted">Các mã dưới đây là các đơn vị của cùng một sản phẩm.</span></div>
      <div class="table-wrap"><table class="product-unit-table"><thead><tr><th>Đơn vị</th><th>Quy đổi</th><th>Mã hàng</th><th>Mã vạch</th><th>Giá vốn</th><th>Giá bán</th></tr></thead><tbody>
        ${units.map((u) => html`<tr><td>${u.unit_name}${u.is_base ? ' (gốc)' : ''}</td><td>${u.conversion_factor} ${units.find((x) => x.is_base)?.unit_name}</td><td>${u.sku || '-'}</td><td>${u.barcode || '-'}</td><td>${vnd(u.cost_price)}</td><td>${vnd(u.sale_price)}</td></tr>`)}</tbody></table></div>
      <div class="small muted">Ví dụ đơn vị gốc là miếng: mỗi miếng trừ 1; mã hộp quy đổi ×10 sẽ trừ 10 miếng. Nhập 3 hộp cộng 30 miếng vào cùng tồn. Tồn và giá trị tồn chỉ ghi nhận một lần theo đơn vị gốc.</div>
    </section>
    <div class="row" style="align-items:flex-start;margin-top:8px">
      <${ProductImg} p=${p} size=${96} />
      <div class="grow col">
        <${Field} label="Ảnh sản phẩm (đường dẫn)"><input placeholder="https://..." value=${p.image_url} onInput=${set('image_url')} /><//>
        <div class="row"><label class="soft sm" style="cursor:pointer;padding:6px 12px;border-radius:10px;background:var(--pri-soft)">
          ${uploading ? 'Đang tải...' : '🖼️ Tải ảnh từ máy'}<input type="file" accept="image/*" style="display:none" disabled=${uploading} onChange=${pickImage} /></label>
          ${touch ? html`<label class="soft sm" style="cursor:pointer;padding:6px 12px;border-radius:10px;background:var(--pri-soft)">📸 Chụp ảnh
              <input type="file" accept="image/*" capture="environment" style="display:none" disabled=${uploading} onChange=${pickImage} /></label>`
            : html`<button type="button" class="soft sm" disabled=${uploading} onClick=${() => setShooting(true)}>📸 Chụp ảnh</button>`}
          ${p.image_url && html`<button class="ghost sm" onClick=${() => setP({ ...p, image_url: '' })}>Bỏ ảnh</button>`}
          <span class="small muted">Ảnh tự thu nhỏ, lưu ở kho ảnh của cửa hàng; hiện trên app khách và màn bán hàng.</span></div>
        ${shooting && html`<${PhotoCapture} onClose=${() => setShooting(false)} onShot=${(f) => { setShooting(false); uploadFile(f) }} />`}
      </div>
    </div>
    <${Field} label="Mô tả"><textarea rows="2" value=${p.description} onInput=${set('description')}></textarea><//>
    <div class="row" style="margin-top:10px">
      <label class="row"><input type="checkbox" style="width:auto" checked=${p.active} onChange=${set('active')} />Đang kinh doanh</label>
      <div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button disabled=${saving || uploading} onClick=${save}>${saving ? 'Đang lưu…' : 'Lưu'}</button></div>
  <//>`
}

/** Chi tiết sản phẩm mở từ trang khác (VD Thêm ảnh nhanh): tự tải danh mục, sửa được ngay tại chỗ */
export function ProductDetailPopup({ id, onClose, onChanged }) {
  const [cats, setCats] = useState(null)
  const [editing, setEditing] = useState(null)
  const [units, setUnits] = useState([])
  const [ver, setVer] = useState(0)
  useEffect(() => { q(sb.from('categories').select('*').order('sort_order')).then(setCats, () => setCats([])) }, [])
  if (!cats) return null
  async function edit(p) {
    const us = await q(sb.from('product_units').select('*').eq('product_id', p.id)).catch(() => [])
    setUnits(us); setEditing(p)
  }
  return editing
    ? html`<${ProductForm} initial=${editing} cats=${cats} existingUnits=${units} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); setVer((v) => v + 1); onChanged?.() }} />`
    : html`<${ProductDetail} key=${ver} id=${id} cats=${cats} onClose=${onClose} onEdit=${edit} onChanged=${onChanged} />`
}

function ProductDetail({ id, cats, onClose, onEdit, onChanged }) {
  const { data, loading, reload } = useAsync(async () => {
    const [p, batches, history, sales, deals, units, whStock] = await Promise.all([
      q(sb.from('products').select('*').eq('id', id)),
      q(sb.from('batches').select('*').eq('product_id', id).order('created_at', { ascending: false }).limit(200)),
      q(sb.from('purchase_items').select('*').eq('product_id', id).order('id', { ascending: false }).limit(50)),
      rpc('product_sales', { p_product_id: id }),
      q(sb.from('product_deals').select('*').eq('product_id', id).eq('active', true).gte('end_at', Date.now()).order('end_at')),
      q(sb.from('product_units').select('*').eq('product_id', id).eq('active', true).order('conversion_factor')),
      rpc('product_warehouse_stock', { p_product_id: id }).catch(() => [])
    ])
    // Gắn thông tin phiếu nhập (truy vấn riêng, không cần khóa ngoại)
    const ids = [...new Set(history.map((h) => h.receipt_id))]
    const receipts = ids.length ? await q(sb.from('purchase_receipts').select('id,code,created_at,supplier_name').in('id', ids)) : []
    const byId = Object.fromEntries(receipts.map((r) => [r.id, r]))
    history.forEach((h) => { h.purchase_receipts = byId[h.receipt_id] })
    return { p: p[0], batches, history, sales: sales[0], deals, units, whStock: whStock || [] }
  }, [id])
  const [dealEditing, setDealEditing] = useState(null)
  /** Khuyến mại (giảm 10%, 14 ngày) / thanh lý (giảm 30%, tiêu đề cận date, chạy tới trước HSD gần nhất, tối đa 30 ngày) */
  function quickDeal(kind) {
    const p = data.p
    const d0 = dayStart()
    if (kind === 'SALE') {
      setDealEditing({ product_id: p.id, kind, deal_price: Math.floor(p.sale_price * 0.9 / 1000) * 1000, title: '', note: '', start_at: d0, end_at: d0 + 14 * DAY - 1, active: true, quantity_limit: null })
      return
    }
    const near = data.batches.filter((b) => b.quantity > 0 && b.expiry_date && b.expiry_date >= d0).map((b) => b.expiry_date).sort((a, b) => a - b)[0]
    const endDay = near ? Math.max(d0, Math.min(dayStart(new Date(near)) - DAY, d0 + 29 * DAY)) : d0 + 29 * DAY
    const dt = near ? new Date(near) : null
    setDealEditing({ product_id: p.id, kind, deal_price: Math.floor(p.sale_price * 0.7 / 1000) * 1000,
      title: dt ? `Cận date ${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}` : '', note: '', start_at: d0, end_at: endDay + DAY - 1, active: true, quantity_limit: null })
  }

  async function adjustBatch(b) {
    const v = prompt(`Số lượng thực tế của lô ${b.lot_number || ''} (hiện ${b.quantity}). Nhập 0 để xuất hủy:`, b.quantity)
    if (v === null) return
    const ok = await attempt(() => rpc('adjust_batch', { p_batch_id: b.id, p_actual: Number(v) }), 'Đã cập nhật lô')
    if (ok !== undefined) { reload(); onChanged() }
  }
  async function adjustStock() {
    const whId = currentWarehouseId()
    const multi = whCount() > 1 && whId
    const cur = multi ? Number(data.whStock.find((w) => Number(w.warehouse_id) === whId)?.qty || 0) : data.p.stock
    const v = prompt(`Tồn kho thực tế${multi ? ' ở ' + warehouseName(whId) : ''} (hiện ${cur}):`, cur)
    if (v === null) return
    const ok = await attempt(() => rpc('adjust_stock', { p_product_id: id, p_actual: Number(v), ...(multi ? { p_warehouse_id: whId } : {}) }), 'Đã cập nhật tồn kho')
    if (ok !== undefined) { reload(); onChanged() }
  }

  if (loading || !data?.p) return html`<${Modal} title="Sản phẩm" onClose=${onClose}><${Loading} /><//>`
  const p = data.p
  const today = dayStart()
  const profit = data.sales.revenue - data.sales.discount - data.sales.cost
  return html`<${Modal} title=${displayName(p)} wide onClose=${onClose}>
    <div class="col">
      ${p.image_url && html`<div><${ProductImg} p=${p} size=${160} /></div>`}
      <div class="grid g4">
        <div class="card"><div class="muted small">Giá bán</div><b>${vnd(p.sale_price)}</b></div>
        <div class="card"><div class="muted small">Tồn kho (quản lý theo đơn vị gốc)</div><b>${p.stock}</b> ${p.unit}
          ${data.units.filter((u) => !u.is_base && Number(u.conversion_factor) > 1).map((u) => html`<div class="muted small">Tương đương ${num(p.stock / u.conversion_factor)} ${u.unit_name}</div>`)}</div>
        ${can('cost') && html`<div class="card"><div class="muted small">Giá vốn BQ</div><b>${vnd(p.cost_price)}</b></div>
          <div class="card"><div class="muted small">Đã bán / Lãi</div><b>${num(data.sales.qty)}</b> <span class="ok small">${vnd(profit)}</span></div>`}
      </div>
      ${data.whStock.length > 1 && html`<div class="card"><b>Tồn theo kho</b>
        <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:6px">${data.whStock.map((w) => html`<span class="tag ${Number(w.qty) > 0 ? 'ok' : ''}">${w.warehouse_name}: <b>${num(w.qty)}</b></span>`)}</div></div>`}
      <div class="muted small">SKU ${p.sku} • Mã vạch ${p.barcode || '-'} • ${p.brand} • ${catPath(catTree(cats), p.category_id) || 'Chưa phân loại'} • ${p.track_expiry ? 'Quản lý HSD' : 'Không HSD'}</div>
      ${Array.isArray(p.attributes) && p.attributes.length > 0 && html`<div class="row">${p.attributes.map((a) => html`<${Tag}>${a.name}: ${a.value}<//>`)}</div>`}
      ${data.units.length > 0 && html`<div class="card col"><b>Đơn vị cùng loại</b><div class="small muted">Các mã này cùng trừ một tồn kho. Giá trị tồn chỉ tính theo sản phẩm gốc một lần.</div>
        <div class="table-wrap"><table><thead><tr><th>Đơn vị</th><th>Quy đổi</th><th>Mã hàng / Mã vạch</th><th class="right">Giá bán</th></tr></thead><tbody>
          ${data.units.map((u) => html`<tr><td>${u.unit_name}${u.is_base ? ' (gốc)' : ''}</td><td>${u.conversion_factor} ${p.unit}</td><td>${u.sku}<div class="muted small">${u.barcode}</div></td><td class="right">${vnd(u.sale_price)}</td></tr>`)}</tbody></table></div></div>`}
      ${(can('products') || can('stock')) && html`<div class="row"><button class="soft" onClick=${() => onEdit(p)}>Sửa thông tin</button>
        ${!p.track_expiry ? html`<button class="ghost" onClick=${adjustStock}>Kiểm kê tồn kho</button>`
          : can('stock') && html`<button class="ghost" title="Sản phẩm quản lý HSD: kiểm kê theo từng lô" onClick=${(e) => {
            const box = e.currentTarget.closest('.modal')?.querySelector('.pd-lots')
            if (box) { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); box.classList.remove('pd-flash'); void box.offsetWidth; box.classList.add('pd-flash') }
            toast('Sản phẩm quản lý HSD: đếm theo từng hạn dùng, bấm "Điều chỉnh" ở lô tương ứng.')
          }}>Kiểm kê tồn kho ↓</button>`}</div>`}
      <${DetailsCard} key=${p.id} p=${p} catName=${(cats || []).find((c) => Number(c.id) === Number(p.category_id))?.name || ''} />
      ${can('deals') && html`<div class="card col"><b>Khuyến mại & thanh lý</b>
        ${data.deals.length === 0 ? html`<div class="small muted">Đang bán giá thường. Chuyển sang khuyến mại hoặc thanh lý để áp giá ưu đãi tại quầy và hiện trên app khách.</div>
          <div class="row"><button onClick=${() => quickDeal('SALE')}>🏷️ Khuyến mại</button><button class="soft" onClick=${() => quickDeal('CLEARANCE')}>🔻 Thanh lý</button></div>`
        : data.deals.map((d) => html`<div class="row"><div class="grow"><${Tag} cls="bad">${dealKindLabel(d.kind)}<//> <span class="deal">${vnd(d.deal_price)}</span>
            <span class="small muted">(-${Math.round((p.sale_price - d.deal_price) * 100 / p.sale_price)}%) • ${fmtDate(d.start_at)} → ${fmtDate(d.end_at)}${d.quantity_limit != null ? ` • còn ${dealRemaining(d)} / ${d.quantity_limit} suất` : ''}</span>
            ${d.title && html`<div class="small">${d.title}</div>`}</div>
          <button class="ghost sm" onClick=${() => setDealEditing(d)}>Sửa</button></div>`)}
      </div>`}
      ${dealEditing && html`<${DealForm} d=${dealEditing} products=${[data.p]} lockProduct=${true} onClose=${() => setDealEditing(null)} onSaved=${() => { setDealEditing(null); reload() }} />`}
      <h3 class="pd-lots">Lô hàng</h3>
      <div class="table-wrap"><table><thead><tr><th>Lô</th><th>HSD</th><th>NCC / Phiếu</th>${whCount() > 1 && html`<th>Kho</th>`}<th class="right">Còn / Nhập</th>${can('cost') && html`<th class="right">Giá nhập</th>`}${can('stock') && html`<th></th>`}</tr></thead>
        <tbody>${data.batches.map((b) => html`<tr style=${b.quantity === 0 ? 'opacity:.5' : ''}>
          <td>${b.lot_number || '-'}</td>
          <td>${b.expiry_date ? html`<span class=${b.expiry_date < today ? 'bad' : b.expiry_date < today + (app.settings.expiry_warning_days || 90) * DAY ? 'warn' : ''}>${fmtDate(b.expiry_date)}</span>` : '-'}</td>
          <td class="small">${b.supplier_name || '-'}<div class="muted">${b.receipt_code} ${fmtDate(b.created_at)}</div></td>
          ${whCount() > 1 && html`<td class="small">${warehouseName(b.warehouse_id) || '-'}</td>`}<td class="right"><b>${b.quantity}</b> / ${b.initial_quantity}</td>
          ${can('cost') && html`<td class="right small">${vnd(b.cost_price)}</td>`}${can('stock') && html`<td>${isAdmin() || whCount() < 2 || Number(b.warehouse_id) === currentWarehouseId() ? html`<button class="ghost sm" onClick=${() => adjustBatch(b)}>Điều chỉnh</button>` : ''}</td>`}</tr>`)}</tbody></table></div>
      <h3>Lịch sử nhập</h3>
      <div class="table-wrap"><table><thead><tr><th>Phiếu</th><th>Ngày</th><th>NCC</th><th class="right">SL</th>${can('cost') && html`<th class="right">Giá nhập</th>`}</tr></thead>
        <tbody>${data.history.map((h) => html`<tr><td>${h.purchase_receipts?.code}</td><td>${fmtDate(h.purchase_receipts?.created_at)}</td>
          <td>${h.purchase_receipts?.supplier_name}</td><td class="right">${h.quantity}</td>${can('cost') && html`<td class="right">${vnd(h.unit_cost)}</td>`}</tr>`)}</tbody></table></div>
    </div>
  <//>`
}

/** Quản lý cây danh mục: nhóm lớn (biểu tượng, thứ tự) -> danh mục con */
function Categories({ cats, onClose, onChanged }) {
  const tree = catTree(cats)
  const [gName, setGName] = useState('')
  const [gIcon, setGIcon] = useState('🛍️')
  const [childFor, setChildFor] = useState(null)
  const [cName, setCName] = useState('')
  const run = async (fn, ok) => { if (await attempt(fn, ok) !== undefined) onChanged() }
  const addGroup = () => gName.trim() && run(() => q(sb.from('categories').insert({ name: gName.trim(), icon: gIcon.trim(), sort_order: tree.groups.length + 1 })), 'Đã thêm nhóm').then(() => setGName(''))
  const addChild = (g) => cName.trim() && run(() => q(sb.from('categories').insert({ name: cName.trim(), parent_id: g.id, sort_order: (tree.children[g.id] || []).length + 1 })), 'Đã thêm danh mục').then(() => { setCName(''); setChildFor(null) })
  async function rename(c) {
    const v = prompt('Tên mới:', c.name); if (!v?.trim()) return
    run(() => q(sb.from('categories').update({ name: v.trim() }).eq('id', c.id)))
  }
  async function setIcon(g) {
    const v = prompt('Biểu tượng (một emoji, VD 💄 ✨ 🌸):', g.icon || ''); if (v === null) return
    run(() => q(sb.from('categories').update({ icon: v.trim() }).eq('id', g.id)))
  }
  /** Đổi thứ tự trong cùng cấp: đánh lại số thứ tự 1..n */
  async function move(list, idx, dir) {
    const j = idx + dir; if (j < 0 || j >= list.length) return
    const arr = [...list]; [arr[idx], arr[j]] = [arr[j], arr[idx]]
    run(() => Promise.all(arr.map((c, k) => q(sb.from('categories').update({ sort_order: k + 1 }).eq('id', c.id)))))
  }
  async function moveTo(c, parentId) { run(() => q(sb.from('categories').update({ parent_id: parentId ? Number(parentId) : null }).eq('id', c.id)), 'Đã chuyển nhóm') }
  async function remove(c) {
    const kids = tree.children[c.id] || []
    if (!confirm(`Xóa "${c.name}"?` + (kids.length ? ` ${kids.length} danh mục con sẽ thành nhóm lớn riêng.` : '') + ' Sản phẩm trong đó chuyển sang "Sản phẩm khác".')) return
    run(() => q(sb.from('categories').delete().eq('id', c.id)), 'Đã xóa')
  }
  const btn = (label, fn, title) => html`<button class="ghost sm" title=${title || label} onClick=${fn}>${label}</button>`
  return html`<${Modal} title="Cây danh mục" onClose=${onClose} wide><div class="col cattree">
    <div class="small muted">Nhóm lớn hiện ở hàng trên (app khách, bán hàng); danh mục con hiện khi bấm vào nhóm. Sản phẩm chưa có danh mục tự vào nhóm "Sản phẩm khác".</div>
    ${tree.groups.map((g, gi) => html`<div class="grp">
      <div class="row" style="flex-wrap:nowrap">
        <button class="ghost ico" title="Đổi biểu tượng" onClick=${() => setIcon(g)}>${g.icon || '·'}</button>
        <b class="grow">${g.name}</b>
        ${btn('↑', () => move(tree.groups, gi, -1), 'Lên')}${btn('↓', () => move(tree.groups, gi, 1), 'Xuống')}
        ${btn('Sửa tên', () => rename(g))}${btn('+ Danh mục con', () => { setChildFor(g.id); setCName('') })}${btn('Xóa', () => remove(g))}
      </div>
      ${(tree.children[g.id] || []).map((c, ci, arr) => html`<div class="child">
        <span class="grow">${c.name}</span>
        ${btn('↑', () => move(arr, ci, -1), 'Lên')}${btn('↓', () => move(arr, ci, 1), 'Xuống')}
        <select style="width:auto" value=${g.id} onChange=${(e) => moveTo(c, e.target.value)} title="Chuyển sang nhóm khác">
          ${tree.groups.map((x) => html`<option value=${x.id}>${x.name}</option>`)}<option value="">(Thành nhóm lớn)</option></select>
        ${btn('Sửa', () => rename(c))}${btn('Xóa', () => remove(c))}</div>`)}
      ${childFor === g.id && html`<div class="child"><input class="grow" placeholder="Tên danh mục con mới" value=${cName} onInput=${(e) => setCName(e.target.value)} />
        <button onClick=${() => addChild(g)}>Thêm</button><button class="ghost" onClick=${() => setChildFor(null)}>Hủy</button></div>`}
    </div>`)}
    <div class="row"><input style="width:60px" value=${gIcon} onInput=${(e) => setGIcon(e.target.value)} title="Biểu tượng" />
      <input class="grow" placeholder="Tên nhóm lớn mới (VD: Chăm sóc bé)" value=${gName} onInput=${(e) => setGName(e.target.value)} /><button onClick=${addGroup}>Thêm nhóm</button></div>
  </div><//>`
}
