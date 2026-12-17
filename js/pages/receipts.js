import { html, useState, useMemo, useEffect, useAsync, rpc, q, sb, vnd, num, fmtDate, fmtDateTime, toInputDate, fromInputDate, displayName, dayStart, attempt, toast,
  Modal, Field, MoneyInput, Loading, rangeOf, RANGES, Chips, can, ProductImg, QrIcon, currentWarehouseId } from '../lib.js'

const DRAFT_KEY = 'bs-receipt-draft'          // phiếu nhập "Lưu tạm" trên máy này
import { CameraScanner, beep } from './pos.js'
import { ProductForm } from './products.js'
import { useProductSearch } from '../product-search.js'
import { useCatalog } from '../catalog.js'

/** Đọc hết theo trang 1.000 dòng (máy chủ giới hạn 1.000 dòng mỗi lần đọc) */
async function pagesOf(page) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const rows = await q(page(from, from + 999))
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

const WEEKDAYS = ['CHỦ NHẬT', 'THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY']
const dayLabel = (ms) => { const d = new Date(Number(ms)); return `${WEEKDAYS[d.getDay()]}, ${fmtDate(ms)}` }
const hhmm = (ms) => { const d = new Date(Number(ms)); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }

export function Receipts() {
  const [range, setRange] = useState('month')
  const [term, setTerm] = useState('')
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState(null)
  const [editing, setEditing] = useState(null)          // { r, items } phiếu đang sửa
  const { data, loading, reload } = useAsync(async () => {
    const [from, to] = rangeOf(range)
    const receipts = await q(sb.from('purchase_receipts').select('*').gte('created_at', from).lte('created_at', to).order('created_at', { ascending: false }).limit(300))
    // Dòng hàng của các phiếu: để hiện "N mặt hàng • Số lượng" và tên hàng như KiotViet
    const ids = receipts.map((r) => r.id), chunks = []
    for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150))
    // các nhóm phiếu đọc cùng lúc (trước đây đọc lần lượt từng nhóm)
    const items = (await Promise.all(chunks.map((c) => pagesOf((a, b) => sb.from('purchase_items').select('receipt_id,product_name,unit_name,quantity').in('receipt_id', c).order('id').range(a, b))))).flat()
    const byReceipt = {}
    for (const it of items) (byReceipt[it.receipt_id] ||= []).push(it)
    return receipts.map((r) => ({ ...r, items: byReceipt[r.id] || [] }))
  }, [range])
  const shown = useMemo(() => {
    const s = term.trim().toLowerCase()
    if (!data) return []
    if (!s) return data
    return data.filter((r) => [r.code, r.supplier_name, r.user_name, r.note].some((v) => (v || '').toLowerCase().includes(s)) ||
      r.items.some((it) => (it.product_name || '').toLowerCase().includes(s)))
  }, [data, term])
  const sumTotal = shown.reduce((a, r) => a + Number(r.total || 0), 0)
  const sumQty = shown.reduce((a, r) => a + r.items.reduce((b, it) => b + Number(it.quantity || 0), 0), 0)
  // Nhóm theo ngày cho giao diện điện thoại
  const groups = []
  for (const r of shown) {
    const k = fmtDate(r.created_at)
    if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, label: dayLabel(r.created_at), rows: [] })
    groups[groups.length - 1].rows.push(r)
  }
  const itemText = (r) => r.items.map((it) => `${it.product_name}${it.unit_name ? ` (${it.unit_name})` : ''} x${num(it.quantity)}`).join(', ')
  return html`<div class="col rc-page">
    <div class="row"><h1 class="grow" style="margin:0">Nhập kho</h1><button class="rc-create-top" onClick=${() => setCreating(true)}>+ Tạo phiếu nhập</button></div>
    <div class="row rc-toolbar">
      <input class="grow" placeholder="🔍 Tìm mã phiếu, nhà cung cấp, tên hàng" value=${term} onInput=${(e) => setTerm(e.target.value)} />
      <select class="rc-range" value=${range} onChange=${(e) => setRange(e.target.value)}>${RANGES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select>
    </div>
    <div class="rc-chips"><${Chips} items=${RANGES} value=${range} onChange=${setRange} /></div>
    ${loading && !data ? html`<${Loading} />` : html`
      <div class="card rc-summary"><div class="grow"><b>Tổng tiền hàng</b><div class="muted small">${num(shown.length)} phiếu • SL: ${num(sumQty)}</div></div>
        <b class="rc-summary-total">${vnd(sumTotal)}</b></div>
      <div class="card table-wrap rc-table"><table>
        <thead><tr><th>Mã phiếu</th><th>Ngày</th><th>Nhà cung cấp</th><th>Hàng nhập</th><th>Người nhập</th><th class="right">Tổng tiền</th></tr></thead>
        <tbody>${shown.map((r) => html`<tr class="click" onClick=${() => setOpenId(r.id)}><td><b>${r.code}</b></td><td>${fmtDateTime(r.created_at)}</td>
          <td>${r.supplier_name}</td><td class="small" style="max-width:360px"><div>${r.items.length} mặt hàng • SL ${num(r.items.reduce((b, it) => b + Number(it.quantity || 0), 0))}</div><div class="muted rc-clamp">${itemText(r)}</div></td>
          <td class="small">${r.user_name}</td><td class="right bold">${vnd(r.total)}</td></tr>`)}</tbody></table></div>
      <div class="rc-cards">${groups.map((g) => html`<div class="rc-day" key=${g.k}>
        <div class="rc-day-head">${g.label}</div>
        ${g.rows.map((r) => html`<div class="rc-card" key=${r.id} onClick=${() => setOpenId(r.id)}>
          <div class="row" style="flex-wrap:nowrap;align-items:baseline"><b class="grow rc-sup">${r.supplier_name || 'Không xác định'}</b><b class="rc-amt">${vnd(r.total)}</b></div>
          <div class="muted rc-meta">${fmtDate(r.created_at)} ${hhmm(r.created_at)} • ${r.code}</div>
          <div class="muted rc-meta">${r.items.length} mặt hàng • Số lượng: ${num(r.items.reduce((b, it) => b + Number(it.quantity || 0), 0))}</div>
          ${r.items.length > 0 && html`<div class="muted rc-meta rc-clamp">${itemText(r)}</div>`}
        </div>`)}</div>`)}</div>
      ${!shown.length && html`<div class="muted center" style="padding:20px">Chưa có phiếu nhập trong khoảng thời gian này</div>`}`}
    <button class="rc-fab" aria-label="Tạo phiếu nhập" title="Tạo phiếu nhập" onClick=${() => setCreating(true)}>＋</button>
    ${creating && html`<${NewReceipt} onClose=${() => setCreating(false)} onSaved=${() => { setCreating(false); reload() }} />`}
    ${openId && html`<${ReceiptDetail} id=${openId} onClose=${() => setOpenId(null)} onEdit=${(d) => { setOpenId(null); setEditing(d) }} onDeleted=${() => { setOpenId(null); reload() }} />`}
    ${editing && html`<${NewReceipt} editing=${editing} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
  </div>`
}

/** Tạo phiếu nhập mới, hoặc sửa phiếu cũ (editing = { r, items }) */
function NewReceipt({ onClose, onSaved, editing = null }) {
  // Hàng hóa lấy từ danh mục lưu trên máy (dùng chung với Bán hàng, mở phiếu là có ngay); chỉ tải nhà cung cấp
  const cat = useCatalog()
  const sup = useAsync(() => q(sb.from('suppliers').select('*').order('name')))
  const data = useMemo(() => (cat.data && sup.data ? { products: cat.data.products.filter((p) => p.active), units: cat.data.units, cats: cat.data.cats, suppliers: sup.data } : null), [cat.data, sup.data])
  const reload = cat.reload
  const [supplierId, setSupplierId] = useState(editing?.r?.supplier_id ? String(editing.r.supplier_id) : '')
  const [note, setNote] = useState(editing?.r?.note || '')
  // Thanh toán nhà cung cấp (giống KiotViet): giảm giá phiếu, tiền trả NCC, phương thức; phần còn lại tính vào công nợ
  const [rDiscount, setRDiscount] = useState(Number(editing?.r?.discount) || 0)
  const [paid, setPaid] = useState(editing ? (editing.r.paid ?? (Number(editing.r.total) - Number(editing.r.discount || 0))) : 0)
  const [payMethod, setPayMethod] = useState(editing?.r?.payment_method || 'Tiền mặt')
  const [showItems, setShowItems] = useState(false)
  const [showNote, setShowNote] = useState(!!editing?.r?.note)
  const [lines, setLines] = useState([])
  // Nhà cung cấp vừa "Thêm nhanh" trong phiếu (chưa có trong danh sách đã tải)
  const [newSups, setNewSups] = useState([])
  const suppliers = useMemo(() => [...(data?.suppliers || []), ...newSups.filter((n) => !(data?.suppliers || []).some((x) => Number(x.id) === Number(n.id)))]
    .sort((a, b) => a.name.localeCompare(b.name, 'vi')), [data, newSups])
  const addSupplier = (row) => setNewSups((cur) => [...cur, row])
  // Quản lý theo lô (số lô, NSX, HSD) cho phiếu này: mặc định KHÔNG. Sửa phiếu cũ có số lô / NSX thì tự bật.
  const [lotMode, setLotMode] = useState(() => !!editing?.items?.some((it) => it.lot_number || it.manufacture_date))
  // Sửa phiếu: dựng lại các dòng hàng từ phiếu cũ khi đã tải xong danh sách sản phẩm
  const [filled, setFilled] = useState(false)
  const [step, setStep] = useState('items')               // items: chọn hàng • confirm: kiểm tra rồi hoàn thành
  const [askNew, setAskNew] = useState(null)              // mã quét chưa có sản phẩm -> hỏi "Thêm hàng hóa mới?"
  const [help, setHelp] = useState(false)
  const [lineEd, setLineEd] = useState(null)              // { idx, line } màn "nhập số lượng" sau khi quét / chạm vào hàng
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  useEffect(() => {
    if (filled || !data) return
    if (!editing) {
      // Mở lại phiếu đã "Lưu tạm" trên máy này
      let d = null
      try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null') } catch { d = null }
      if (d?.lines?.length) {
        const restored = d.lines.map((x) => {
          const p = data.products.find((y) => Number(y.id) === Number(x.product_id))
          if (!p) return null
          const unit = x.unit_id ? data.units.find((u) => Number(u.id) === Number(x.unit_id)) || null : null
          return { p, unit, quantity: x.quantity, unit_cost: x.unit_cost, lot_number: x.lot_number || '', expiry: x.expiry || '', mfg: x.mfg || '' }
        }).filter(Boolean)
        setLines(restored); setSupplierId(d.supplierId || ''); setNote(d.note || '')
        setRDiscount(Number(d.discount) || 0); setPaid(Number(d.paid) || 0); setPayMethod(d.payMethod || 'Tiền mặt'); setLotMode(!!d.lotMode)
        if (restored.length) toast(`Đã mở phiếu lưu tạm (${restored.length} mặt hàng)`)
      }
      setFilled(true)
      return
    }
    setLines(editing.items.map((it) => {
      const p = data.products.find((x) => Number(x.id) === Number(it.product_id)) ||
        { id: it.product_id, name: it.product_name, variant: '', unit: it.unit_name, track_expiry: it.expiry_date != null, cost_price: it.unit_cost }
      const unit = it.unit_id ? data.units.find((u) => Number(u.id) === Number(it.unit_id)) || null : null
      return { p, unit, quantity: it.quantity, unit_cost: Number(it.unit_cost) || 0, lot_number: it.lot_number || '',
        expiry: toInputDate(it.expiry_date), mfg: toInputDate(it.manufacture_date) }
    }))
    setFilled(true)
  }, [data])
  const [term, setTerm] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [newProduct, setNewProduct] = useState(null)     // sản phẩm chưa có -> mở form tạo mới, lưu xong tự thêm vào phiếu
  // Mã / tên chưa có sản phẩm: hỏi trước giống KiotViet, đồng ý thì mở form tạo hàng (mã điền sẵn), lưu xong tự vào phiếu
  function offerCreate(text) {
    const t = String(text || '').trim()
    if (!t) return
    if (!can('products')) { toast(`Không tìm thấy "${t}". Tài khoản chưa có quyền tạo sản phẩm mới.`, true); return }
    setScanning(false)
    setAskNew(t)
  }
  function createFrom(t) {
    setAskNew(null)
    const isCode = t && !/\s/.test(t)
    // Hàng mới tạo từ phiếu nhập: theo dõi HSD theo lựa chọn "Quản lý theo lô" của phiếu (mặc định không)
    setNewProduct(isCode ? { sku: t, barcode: /^\d{6,}$/.test(t) ? t : '', track_expiry: lotMode } : { name: t, track_expiry: lotMode })
  }
  async function onProductCreated(res) {
    setNewProduct(null)
    if (!res?.id) return
    const p = await attempt(() => q(sb.from('products').select('*').eq('id', res.id)).then((r) => r[0]))
    if (!p) return
    addLine(p, null); beep()
    reload()                                             // cập nhật danh sách để lần quét sau nhận ra mã mới
  }
  const matches = useMemo(() => {
    const s = term.trim().toLowerCase()
    if (!data || s.length < 2) return []
    const rows = data.products.filter((p) => [p.name, p.sku, p.barcode].some((v) => (v || '').toLowerCase().includes(s))).map((p) => ({ p, unit: null }))
    for (const unit of data.units.filter((u) => [u.sku, u.barcode, u.unit_name].some((v) => (v || '').toLowerCase().includes(s)))) {
      const p = data.products.find((x) => Number(x.id) === Number(unit.product_id))
      if (p && !rows.some((x) => x.unit?.id === unit.id)) rows.push({ p, unit })
    }
    return rows
  }, [term, data])
  // Danh sách gợi ý: theo chủ đề, bán chạy trước. "matches" ở trên (đúng chữ đã gõ) dùng khi nhấn Enter.
  const find = useProductSearch(data?.products)
  const suggest = useMemo(() => (term.trim().length < 2 ? []
    : [...find(term).direct.slice(0, 12).map((p) => ({ p, unit: null })), ...matches.filter((x) => x.unit)].slice(0, 12)), [term, find, matches])
  // Đơn vị gốc (hệ số 1) coi như không chọn đơn vị: quét mã sản phẩm hay mã đơn vị gốc đều cộng vào cùng một dòng
  const unitKey = (u) => (u && !u.is_base && Number(u.conversion_factor) !== 1 ? Number(u.id) : null)
  const sameLine = (l, p, unit) => Number(l.p.id) === Number(p.id) && unitKey(l.unit) === unitKey(unit)
  // Thêm hàng: đã có dòng cùng sản phẩm + cùng đơn vị thì cộng thêm 1, chưa có thì thêm dòng mới (setLines dạng hàm để quét liên tục không mất số)
  const addLine = (p, unit = null) => { addMany([{ p, unit, qty: 1 }]); setTerm('') }
  /** Thêm nhiều mã cùng lúc: [{ p, unit, qty, cost? }]. Mã đã có trên phiếu thì cộng số lượng (và cập nhật giá nếu có) */
  function addMany(entries) {
    setLines((cur) => {
      let out = [...cur]
      const added = []
      for (const e of entries) {
        const qty = Math.max(1, Number(e.qty) || 1)
        const i = out.findIndex((l) => sameLine(l, e.p, e.unit))
        if (i >= 0) out[i] = { ...out[i], quantity: (Number(out[i].quantity) || 0) + qty, ...(e.cost != null ? { unit_cost: e.cost } : {}) }
        else {
          const j = added.findIndex((l) => sameLine(l, e.p, e.unit))
          if (j >= 0) added[j] = { ...added[j], quantity: added[j].quantity + qty, ...(e.cost != null ? { unit_cost: e.cost } : {}) }
          else added.push({ p: e.p, unit: e.unit || null, quantity: qty, unit_cost: e.cost ?? e.unit?.cost_price ?? e.p.cost_price, lot_number: '', expiry: '', mfg: '' })
        }
      }
      return [...added, ...out]        // hàng mới hiện ngay dưới ô tìm
    })
  }
  /** Tìm sản phẩm theo mã vạch / SKU (của sản phẩm hoặc đơn vị như hộp, thùng) */
  function findByCode(raw) {
    const low = String(raw || '').trim().toLowerCase()
    if (!low || !data) return null
    const eq = (v) => String(v || '').trim().toLowerCase() === low
    const unit = data.units.find((u) => eq(u.barcode) || eq(u.sku))
    const p = unit ? data.products.find((x) => Number(x.id) === Number(unit.product_id)) : data.products.find((x) => eq(x.barcode) || eq(x.sku))
    return p ? { p, unit: unit || null } : null
  }
  // Mở màn nhập số lượng / giá cho 1 sản phẩm (đã có trên phiếu thì +1 vào số lượng hiện tại)
  function openEditorFor(p, unit) {
    const i = lines.findIndex((l) => sameLine(l, p, unit))
    const base = i >= 0 ? lines[i] : { p, unit: unit || null, quantity: 0, unit_cost: unit?.cost_price ?? p.cost_price, lot_number: '', expiry: '', mfg: '' }
    setLineEd({ idx: i >= 0 ? i : null, line: { ...base, quantity: (Number(base.quantity) || 0) + 1, price: base.price ?? base.unit_cost ?? 0, discount: base.discount ?? 0 } })
    setTerm('')
  }
  function editLine(i) {
    const l = lines[i]
    setLineEd({ idx: i, line: { ...l, price: l.price ?? l.unit_cost ?? 0, discount: l.discount ?? 0 } })
  }
  function commitLine(l) {
    const done = { ...l, unit_cost: Math.max(0, (Number(l.price) || 0) - (Number(l.discount) || 0)) }
    const idx = lineEd?.idx
    setLines((cur) => (idx == null ? [done, ...cur] : cur.map((x, j) => (j === idx ? done : x))))
    setLineEd(null)
  }
  /** Tìm đúng mã vạch / SKU (của sản phẩm hoặc của đơn vị như hộp, thùng) rồi thêm vào phiếu.
   *  Điện thoại / camera: mở màn nhập số lượng (giống KiotViet). Máy tính + máy quét cầm tay: cộng thẳng 1 để quét liên tục. */
  function scanCode(raw, quiet = false, viaCamera = false) {
    const s = String(raw || '').trim()
    if (!s || !data) return false
    const hit = findByCode(s)
    if (!hit) { if (!quiet) offerCreate(s); return false }
    const { p, unit } = hit
    if (touch || viaCamera) { setScanning(false); if (!viaCamera) beep(); openEditorFor(p, unit || null); return true }
    const qty = (lines.filter((l) => sameLine(l, p, unit)).pop()?.quantity || 0)
    addLine(p, unit || null)
    beep()
    toast(`${displayName(p)}${unit ? ' · ' + unit.unit_name : ''}: ${num((Number(qty) || 0) + 1)}`)
    return true
  }
  const upd = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (l.unit_cost || 0), 0)
  const totalQty = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0)
  const payable = Math.max(0, total - Math.min(rDiscount, total))
  const debtNow = payable - Math.max(0, paid)          // > 0: còn nợ NCC

  function validate() {
    if (!lines.length) { toast('Phiếu nhập chưa có sản phẩm', true); return false }
    for (const [i, l] of lines.entries()) {
      if (!(Number(l.quantity) > 0)) { toast(`Số lượng của ${l.p.name} không hợp lệ`, true); if (step === 'items') editLine(i); return false }
      if (l.p.track_expiry && !l.expiry) { toast(`Chưa nhập hạn sử dụng cho ${l.p.name}`, true); if (step === 'items') editLine(i); return false }
      if (l.p.track_expiry && fromInputDate(l.expiry) < dayStart()) { toast(`Lô của ${l.p.name} đã hết hạn`, true); if (step === 'items') editLine(i); return false }
    }
    return true
  }
  function saveDraft() {
    if (!lines.length) return toast('Phiếu chưa có hàng để lưu tạm', true)
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ supplierId, note, discount: rDiscount, paid, payMethod, lotMode, at: Date.now(),
        lines: lines.map((l) => ({ product_id: l.p.id, unit_id: l.unit?.id ?? null, quantity: l.quantity, unit_cost: l.unit_cost, lot_number: l.lot_number, expiry: l.expiry, mfg: l.mfg })) }))
      toast('Đã lưu tạm. Lần sau bấm "Tạo phiếu nhập" trên máy này sẽ mở lại phiếu.')
      onClose()
    } catch { toast('Trình duyệt không cho lưu tạm', true) }
  }
  function close() {
    if (lineEd) { setLineEd(null); return }
    if (step === 'confirm') { setStep('items'); return }
    if (lines.length && !confirm('Thoát phiếu nhập? Hàng đã chọn sẽ không được giữ (bấm "Lưu tạm" nếu muốn giữ lại).')) return
    onClose()
  }
  async function save() {
    if (!validate()) return
    setBusy(true)
    if (debtNow !== 0 && !supplierId) { toast('Phiếu chưa trả đủ: chọn nhà cung cấp để ghi công nợ, hoặc nhập Tiền trả NCC bằng Cần trả NCC', true); return }
    const payload = {
      supplier_id: supplierId ? Number(supplierId) : null, note, warehouse_id: currentWarehouseId(),
      discount: rDiscount, paid: Math.max(0, paid), payment_method: payMethod,
      // Không quản lý theo lô: không gửi số lô / NSX; HSD chỉ gửi cho hàng bắt buộc theo dõi HSD
      lines: lines.map((l) => ({ product_id: l.p.id, unit_id: l.unit?.id ?? null, quantity: Number(l.quantity), unit_cost: l.unit_cost || 0,
        lot_number: lotMode ? String(l.lot_number || '').trim().toUpperCase() : '',
        expiry_date: l.p.track_expiry || (lotMode && l.expiry) ? fromInputDate(l.expiry) : null,
        manufacture_date: lotMode ? fromInputDate(l.mfg) : null }))
    }
    const id = await attempt(() => editing
      ? rpc('update_purchase_receipt', { p_receipt_id: editing.r.id, p: payload })
      : rpc('receive_goods_pay', { p: payload }), editing ? `Đã sửa phiếu ${editing.r.code}` : 'Đã nhập kho')
    setBusy(false)
    if (id) { if (!editing) { try { localStorage.removeItem(DRAFT_KEY) } catch { /* bỏ qua */ } } onSaved() }
  }

  return html`<div class="rc-sheet-bg" onClick=${(e) => e.target === e.currentTarget && close()}>
  <div class="rc-sheet" role="dialog" aria-label="Phiếu nhập hàng">
    ${!lineEd && html`<div class="rc-head">
      <button type="button" class="rc-iconbtn" aria-label=${step === 'confirm' ? 'Quay lại' : 'Đóng'} onClick=${close}>${step === 'confirm' ? '‹' : '✕'}</button>
      <h2>${step === 'confirm' ? 'Thanh toán' : editing ? 'Sửa phiếu ' + editing.r.code : 'Phiếu nhập hàng mới'}</h2>
      <button type="button" class="rc-iconbtn rc-info" aria-label="Hướng dẫn" onClick=${() => setHelp(!help)}>ⓘ</button>
    </div>`}
    ${lineEd ? html`<${LineEditor} line=${lineEd.line} isNew=${lineEd.idx == null} lotMode=${lotMode} onBack=${() => setLineEd(null)} onDone=${commitLine}
        onRemove=${() => { const i = lineEd.idx; setLines((cur) => cur.filter((_, j) => j !== i)); setLineEd(null) }} />`
    : !data || !filled ? html`<div class="rc-body"><${Loading} /></div>` : step === 'items' ? html`
    <div class="rc-top">
      ${help && html`<div class="small muted rc-help">Quét mã vạch (biểu tượng quét bên cạnh ô tìm hoặc máy quét cầm tay) hay gõ tên để thêm hàng. Quét lại cùng mã là cộng số lượng. Mã chưa có sẽ hỏi để thêm hàng hóa mới.</div>`}
      <div class="rc-searchbar">
        <div class="rc-sbox">
          <span class="rc-sicon" aria-hidden="true">⌕</span>
          <input autofocus placeholder="Tên, mã hàng, mã vạch" value=${term} onInput=${(e) => setTerm(e.target.value)}
            onKeyDown=${(e) => { if (e.key !== 'Enter' || !term.trim()) return; e.preventDefault(); if (scanCode(term, true)) return
              if (matches.length === 1) { addLine(matches[0].p, matches[0].unit); beep() }      // gõ tên ra đúng 1 sản phẩm
              else if (!matches.length && suggest.length) toast('Chọn hàng trong danh sách gợi ý, hoặc bấm ＋ để thêm hàng hóa mới')
              else if (!matches.length) { offerCreate(term); setTerm('') } }} />
          ${can('products') && html`<button type="button" class="rc-sbtn" title="Thêm hàng hóa mới" aria-label="Thêm hàng hóa mới" onClick=${() => setNewProduct({ track_expiry: lotMode })}>＋</button>`}
          <button type="button" class="rc-sbtn" title="Quét mã vạch bằng camera" aria-label="Quét mã vạch" onClick=${() => setScanning(true)}><${QrIcon} size=${24} /></button>
        </div>
      </div>
      ${suggest.length > 0 && html`<div class="rc-matches">${suggest.map(({ p, unit }) => html`
        <div class="rc-match" onClick=${() => { beep(); if (touch) openEditorFor(p, unit); else addLine(p, unit) }}><span class="grow">${displayName(p)}${unit ? ` · ${unit.unit_name} ×${unit.conversion_factor}` : ''}</span><span class="muted small">${unit?.barcode || p.barcode || p.sku}</span></div>`)}</div>`}
      <div class="rc-sup-row"><span aria-hidden="true">🏪</span>
        <${SupplierPicker} suppliers=${suppliers} value=${supplierId} onChange=${setSupplierId} onCreated=${addSupplier} /></div>
      <label class="rc-lot-row"><input type="checkbox" checked=${lotMode} onChange=${(e) => setLotMode(e.target.checked)} />
        <span>Quản lý theo lô <span class="muted small">(số lô, ngày sản xuất, hạn sử dụng)</span></span></label>
    </div>
    <div class="rc-body">
      ${!lines.length ? html`<div class="rc-empty"><div class="rc-empty-icon">🧾</div><div>Chưa có hàng trong phiếu</div></div>` : html`
      <div class="rc-items">${lines.map((l, i) => html`<div class="rc-item" key=${l.p.id + '-' + (l.unit?.id || 0) + '-' + i} onClick=${() => editLine(i)}>
        <${ProductImg} p=${l.p} size=${56} />
        <div class="grow" style="min-width:0">
          <div class="rc-item-name">${displayName(l.p)}${l.unit ? ` · ${l.unit.unit_name} ×${l.unit.conversion_factor}` : ''}</div>
          <div class="muted small">${l.unit?.sku || l.p.sku}</div>
          <div class="muted small">Tồn kho: ${num(l.p.stock || 0)} • Giá: ${num(l.unit_cost || 0)}${l.lot_number ? ' • Lô ' + l.lot_number : ''}${l.expiry ? ' • HSD ' + fmtDate(fromInputDate(l.expiry)) : ''}</div>
          ${l.p.track_expiry && !l.expiry && html`<div class="bad small">Chưa nhập hạn sử dụng (chạm để nhập)</div>`}
          <div class="row" style="flex-wrap:nowrap;margin-top:6px">
            <div class="rc-step" onClick=${(e) => e.stopPropagation()}>
              <button type="button" onClick=${() => upd(i, 'quantity', Math.max(1, (Number(l.quantity) || 0) - 1))}>−</button>
              <input type="number" min="1" inputmode="numeric" value=${l.quantity} onInput=${(e) => upd(i, 'quantity', e.target.value)} />
              <button type="button" onClick=${() => upd(i, 'quantity', (Number(l.quantity) || 0) + 1)}>＋</button></div>
            <span class="grow"></span><b>${num((Number(l.quantity) || 0) * (l.unit_cost || 0))}</b></div>
        </div></div>`)}</div>`}
    </div>
    ${lines.length > 0 && html`<div class="rc-totalbar"><div class="row" style="flex-wrap:nowrap"><b class="grow">Tổng tiền hàng</b><b style="font-size:18px">${num(total)}</b></div>
      <div class="muted small">${num(lines.length)} mặt hàng • Số lượng: ${num(totalQty)}</div></div>`}
    <div class="rc-foot">
      ${editing ? html`<button type="button" class="ghost" onClick=${close}>Hủy</button>` : html`<button type="button" class="ghost" onClick=${saveDraft}>Lưu tạm</button>`}
      <button type="button" onClick=${() => validate() && setStep('confirm')}>Tiếp tục</button>
    </div>` : html`
    <div class="rc-body pay">
      <div class="card pay-card"><button type="button" class="pay-link" onClick=${() => setShowItems(!showItems)}>
        <span class="pay-ico">📦</span><span class="grow">Xem hàng trong phiếu</span><span class="muted">${showItems ? '⌄' : '›'}</span></button>
        ${showItems && html`<div style="padding:0 4px 4px">${lines.map((l) => html`<div class="rc-sum-row">
          <div class="grow small" style="min-width:0"><b>${displayName(l.p)}</b>${l.unit ? ` · ${l.unit.unit_name}` : ''}
            <div class="muted">${num(l.quantity)} × ${num(l.unit_cost || 0)}${l.lot_number ? ' • Lô ' + l.lot_number : ''}${l.expiry ? ' • HSD ' + fmtDate(fromInputDate(l.expiry)) : ''}</div></div>
          <b class="small" style="flex:none">${num((Number(l.quantity) || 0) * (l.unit_cost || 0))}</b></div>`)}</div>`}</div>
      <div class="card pay-card">
        <div class="pay-row"><span class="grow">Nhà cung cấp</span>
          <div class="pay-sup"><${SupplierPicker} suppliers=${suppliers} value=${supplierId} onChange=${setSupplierId} onCreated=${addSupplier} placeholder="Tìm nhà cung cấp" /></div></div>
        <div class="pay-row"><div class="grow"><b>Tổng tiền hàng</b><div class="muted small">${num(lines.length)} mặt hàng • Số lượng ${num(totalQty)}</div></div><div class="le-box le-ro">${num(total)}</div></div>
        <div class="pay-row"><span class="grow">Giảm giá</span><div class="le-box"><${MoneyInput} value=${rDiscount} onChange=${(v) => setRDiscount(Math.min(v, total))} /></div></div>
        <div class="pay-row"><b class="grow">Cần trả NCC</b><div class="le-box le-ro pri bold">${num(payable)}</div></div>
        <div class="pay-row"><b class="grow">Tiền trả NCC</b><div class="le-box"><${MoneyInput} value=${paid} onChange=${setPaid} /></div></div>
        <div class="row" style="justify-content:flex-end;margin:-2px 0 6px"><button type="button" class="ghost sm" onClick=${() => setPaid(payable)}>Trả đủ ${num(payable)}</button></div>
        <div class="seg">${['Tiền mặt', 'Chuyển khoản', 'Thẻ'].map((m) => html`<button type="button" class=${payMethod === m ? 'on' : ''} onClick=${() => setPayMethod(m)}>${m}</button>`)}</div>
        <div class="pay-debt"><span class="grow">Tính vào công nợ</span><b class=${debtNow > 0 ? 'bad' : ''}>${debtNow > 0 ? '-' : debtNow < 0 ? '+' : ''}${num(Math.abs(debtNow))}</b></div>
        ${debtNow !== 0 && !supplierId && html`<div class="small bad" style="margin-top:6px">Chọn nhà cung cấp để ghi công nợ, hoặc bấm "Trả đủ".</div>`}
        ${debtNow > 0 && supplierId && html`<div class="small muted" style="margin-top:6px">Còn nợ ${suppliers.find((x) => String(x.id) === String(supplierId))?.name}: ${vnd(debtNow)} (xem ở mục Công nợ)</div>`}
      </div>
      <div class="card pay-card">${showNote ? html`<label class="f">Ghi chú<textarea rows="2" value=${note} placeholder="Ví dụ: hóa đơn NCC số ..." onInput=${(e) => setNote(e.target.value)}></textarea></label>`
        : html`<button type="button" class="pay-link pri" onClick=${() => setShowNote(true)}>Thêm ghi chú</button>`}</div>
    </div>
    <div class="rc-foot">
      ${editing ? html`<button type="button" class="ghost" onClick=${() => setStep('items')}>‹ Quay lại</button>` : html`<button type="button" class="ghost" onClick=${saveDraft}>Lưu tạm</button>`}
      <button type="button" disabled=${busy} onClick=${save}>${busy ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Hoàn thành'}</button>
    </div>`}
    ${askNew && html`<div class="rc-ask-bg" onClick=${(e) => e.target === e.currentTarget && setAskNew(null)}><div class="rc-ask">
      <h3>Thêm hàng hóa mới?</h3>
      <div class="muted">Không tìm thấy <b style="color:var(--text)">${askNew}</b>. Bạn có muốn thêm hàng hóa này vào danh mục hàng hóa?</div>
      <div class="row" style="flex-wrap:nowrap;gap:10px;margin-top:16px"><button type="button" class="ghost" style="flex:1" onClick=${() => setAskNew(null)}>Hủy</button>
        <button type="button" style="flex:1" onClick=${() => createFrom(askNew)}>Thêm mới</button></div></div></div>`}
    ${newProduct && html`<${ProductForm} initial=${newProduct} cats=${data.cats} noOpeningStock onClose=${() => setNewProduct(null)} onSaved=${onProductCreated} />`}
    ${scanning && html`<${CameraScanner} title="Quét mã vạch để nhập kho" onClose=${() => setScanning(false)} onDetected=${(c) => scanCode(c, false, true)} />`}
  </div></div>`
}

/** Chữ thường, bỏ dấu (tìm "loan phuong" ra "Loan Phương") */
const fold = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').trim()
const digitsOf = (v) => String(v || '').replace(/\D/g, '')

/**
 * Chọn nhà cung cấp: gõ tên hoặc SĐT, danh sách lọc ngay theo từng ký tự.
 * Không có trong danh sách -> báo và hỏi "Bạn có muốn thêm không?" -> Thêm nhanh (tên + SĐT).
 */
function SupplierPicker({ suppliers, value, onChange, onCreated, placeholder = 'Tìm nhà cung cấp (tên, SĐT)' }) {
  const cur = suppliers.find((x) => String(x.id) === String(value))
  const [text, setText] = useState(cur?.name || '')
  const [open, setOpen] = useState(false)
  const [quick, setQuick] = useState(null)              // { name, phone } form thêm nhanh
  const [saving, setSaving] = useState(false)
  // Chỉ đồng bộ chữ khi có nhà cung cấp được chọn (đang gõ để tìm thì giữ nguyên chữ đang gõ)
  useEffect(() => { if (cur) setText(cur.name) }, [value, cur?.name])
  const s = fold(text), sd = digitsOf(text)
  const list = useMemo(() => (!s ? suppliers
    : suppliers.filter((x) => fold(x.name).includes(s) || (sd.length >= 3 && digitsOf(x.phone).includes(sd)))).slice(0, 50), [suppliers, s, sd])
  const exact = suppliers.some((x) => fold(x.name) === s)
  const pick = (x) => { onChange(String(x.id)); setText(x.name); setOpen(false) }
  const startQuick = () => { setOpen(false); setQuick({ name: /^\d[\d\s.+-]*$/.test(text.trim()) ? '' : text.trim(), phone: sd.length >= 9 ? sd : '' }) }
  async function addQuick() {
    const name = (quick.name || '').trim(), phone = digitsOf(quick.phone)
    if (!name) return toast('Vui lòng nhập tên nhà cung cấp', true)
    const same = suppliers.find((x) => (phone && digitsOf(x.phone) === phone) || fold(x.name) === fold(name))
    if (same) { toast(`Đã có nhà cung cấp "${same.name}"${same.phone ? ' • ' + same.phone : ''}: đã chọn nhà cung cấp này`); setQuick(null); pick(same); return }
    setSaving(true)
    const row = await attempt(() => q(sb.from('suppliers').insert({ name, phone }).select()).then((r) => r[0]), `Đã thêm nhà cung cấp ${name}`)
    setSaving(false)
    if (!row) return
    setQuick(null)
    onCreated?.(row)
    onChange(String(row.id)); setText(row.name)
  }
  return html`<div class="sp">
    <div class="sp-box">
      <input value=${text} placeholder=${placeholder} autocomplete="off"
        onFocus=${(e) => { setOpen(true); e.target.select() }}
        onBlur=${() => setTimeout(() => setOpen(false), 180)}
        onInput=${(e) => { setText(e.target.value); setOpen(true); if (value) onChange('') }}
        onKeyDown=${(e) => {
          if (e.key === 'Escape') { setOpen(false); return }
          if (e.key !== 'Enter') return
          e.preventDefault()
          if (list.length === 1 || (list.length && exact)) pick(exact ? suppliers.find((x) => fold(x.name) === s) : list[0])
          else if (!list.length && s) startQuick()
        }} />
      ${(text || value) && html`<button type="button" class="sp-clear" aria-label="Bỏ chọn nhà cung cấp" onMouseDown=${(e) => e.preventDefault()}
        onClick=${() => { setText(''); onChange(''); setOpen(true) }}>×</button>`}
    </div>
    ${open && html`<div class="sp-list" onMouseDown=${(e) => e.preventDefault()}>
      ${list.map((x) => html`<div class=${'sp-item' + (String(x.id) === String(value) ? ' on' : '')} key=${x.id} onClick=${() => pick(x)}>
        <span class="grow">${x.name}</span>${x.phone && html`<span class="muted small">${x.phone}</span>`}</div>`)}
      ${s && !list.length && html`<div class="sp-none">
        <div>Không có nhà cung cấp <b>“${text.trim()}”</b> trong danh sách. Bạn có muốn thêm không?</div>
        <button type="button" class="sm" onClick=${startQuick}>＋ Thêm</button></div>`}
      ${s && list.length > 0 && !exact && html`<div class="sp-item sp-add" onClick=${startQuick}>＋ Thêm nhà cung cấp mới “${text.trim()}”</div>`}
      ${!s && !suppliers.length && html`<div class="sp-none"><div class="muted">Chưa có nhà cung cấp nào. Gõ tên để thêm.</div></div>`}
    </div>`}
    ${quick && html`<div class="rc-ask-bg" onClick=${(e) => e.target === e.currentTarget && setQuick(null)}><div class="rc-ask sp-quick">
      <h3>Thêm nhanh nhà cung cấp</h3>
      <label class="f">Tên nhà cung cấp *<input value=${quick.name} autofocus onInput=${(e) => setQuick({ ...quick, name: e.target.value })} /></label>
      <label class="f">Số điện thoại<input value=${quick.phone} inputmode="tel" onInput=${(e) => setQuick({ ...quick, phone: e.target.value })}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); addQuick() } }} /></label>
      <div class="row" style="flex-wrap:nowrap;gap:10px;margin-top:16px"><button type="button" class="ghost" style="flex:1" onClick=${() => setQuick(null)}>Hủy</button>
        <button type="button" style="flex:1" disabled=${saving} onClick=${addQuick}>${saving ? 'Đang thêm…' : 'Thêm'}</button></div>
    </div></div>`}
  </div>`
}

/** Màn nhập số lượng / đơn giá / giảm giá cho một hàng (giống KiotViet), kèm số lô và hạn sử dụng */
function LineEditor({ line, isNew, lotMode = false, onBack, onDone, onRemove }) {
  const [l, setL] = useState(line)
  const set = (k, v) => setL((o) => ({ ...o, [k]: v }))
  const p = l.p, unit = l.unit
  const sale = Number(unit?.sale_price ?? p.sale_price) || 0
  const price = Number(l.price) || 0, discount = Number(l.discount) || 0
  const cost = Math.max(0, price - discount)
  const qty = Number(l.quantity) || 0
  const tooHigh = sale > 0 && price > sale
  function done() {
    if (!(qty > 0)) return toast('Số lượng nhập phải lớn hơn 0', true)
    if (discount > price) return toast('Giảm giá không được lớn hơn đơn giá', true)
    if (p.track_expiry && l.expiry && fromInputDate(l.expiry) < dayStart()) return toast('Hạn sử dụng đã qua', true)
    onDone(l)
  }
  return html`
    <div class="rc-head"><button type="button" class="rc-iconbtn" aria-label="Quay lại" onClick=${onBack}>‹</button><h2>${unit?.sku || p.sku}</h2></div>
    <div class="rc-body le">
      <div class="le-prod"><${ProductImg} p=${p} size=${92} />
        <div class="grow" style="min-width:0"><div class="le-name">${displayName(p)}${unit ? ` · ${unit.unit_name} ×${unit.conversion_factor}` : ''}</div>
          <div class="muted small">Tồn: ${num(p.stock || 0)} ${p.unit || ''}</div></div></div>
      <div class="le-row"><span>Số lượng nhập</span>
        <div class="rc-step le-step"><button type="button" onClick=${() => set('quantity', Math.max(1, qty - 1))}>−</button>
          <input type="number" min="1" inputmode="numeric" value=${l.quantity} onInput=${(e) => set('quantity', e.target.value)} onFocus=${(e) => e.target.select()} />
          <button type="button" onClick=${() => set('quantity', qty + 1)}>＋</button></div></div>
      <div class="le-row"><span>Đơn giá</span><div class=${'le-box' + (tooHigh ? ' le-warn' : '')}><${MoneyInput} value=${l.price} onChange=${(v) => set('price', v)} /></div></div>
      ${tooHigh && html`<div class="le-msg bad">Đơn giá nhập cao hơn giá bán (${num(sale)})</div>`}
      <div class="le-row"><span>Giảm giá</span><div class="le-box"><${MoneyInput} value=${l.discount} onChange=${(v) => set('discount', v)} /></div></div>
      <div class="le-row"><span>Giá nhập</span><div class="le-box le-ro">${num(cost)}</div></div>
      <div class="le-row"><span>Thành tiền</span><div class="le-box le-ro">${num(cost * qty)}</div></div>
      ${(lotMode || p.track_expiry) && html`<div class="le-sep"></div>`}
      ${lotMode && html`<div class="le-row"><span>Số lô</span><div class="le-box"><input value=${l.lot_number} placeholder="Không bắt buộc" onInput=${(e) => set('lot_number', e.target.value)} /></div></div>`}
      ${(lotMode || p.track_expiry) && html`<div class="le-row"><span>Hạn sử dụng${p.track_expiry ? ' *' : ''}</span><div class=${'le-box' + (p.track_expiry && !l.expiry ? ' le-warn' : '')}><input type="date" value=${l.expiry} onInput=${(e) => set('expiry', e.target.value)} /></div></div>`}
      ${lotMode && html`<div class="le-row"><span>Ngày sản xuất</span><div class="le-box"><input type="date" value=${l.mfg} onInput=${(e) => set('mfg', e.target.value)} /></div></div>`}
      ${!lotMode && p.track_expiry && html`<div class="le-msg muted small">Sản phẩm này đang được theo dõi hạn sử dụng nên vẫn cần nhập HSD.</div>`}
      ${!isNew && html`<button type="button" class="ghost bad" style="margin-top:14px;width:100%" onClick=${onRemove}>Xóa hàng này khỏi phiếu</button>`}
    </div>
    <div class="rc-foot"><button type="button" onClick=${done}>Xong</button></div>`
}

function ReceiptDetail({ id, onClose, onEdit, onDeleted }) {
  const [busy, setBusy] = useState(false)
  const { data } = useAsync(async () => {
    const [r, items] = await Promise.all([q(sb.from('purchase_receipts').select('*').eq('id', id)), q(sb.from('purchase_items').select('*').eq('receipt_id', id).order('id'))])
    return { r: r[0], items }
  }, [id])
  return html`<${Modal} title=${data?.r ? 'Phiếu ' + data.r.code : 'Phiếu nhập'} wide onClose=${onClose}>
    ${!data?.r ? html`<${Loading} />` : html`<div class="col">
      <div class="muted">${fmtDateTime(data.r.created_at)} • ${data.r.supplier_name} • ${data.r.user_name}${data.r.note ? ' • ' + data.r.note : ''}</div>
      <table><thead><tr><th>Sản phẩm</th><th>Lô</th><th>HSD</th><th class="right">SL</th><th class="right">Giá nhập</th><th class="right">Thành tiền</th></tr></thead>
        <tbody>${data.items.map((it) => html`<tr><td>${it.product_name}${it.unit_name ? ` · ${it.unit_name}` : ''}</td><td>${it.lot_number || '-'}</td><td>${fmtDate(it.expiry_date) || '-'}</td>
          <td class="right">${it.quantity}</td><td class="right">${vnd(it.unit_cost)}</td><td class="right">${vnd(it.quantity * it.unit_cost)}</td></tr>`)}</tbody></table>
      <div class="right total">${vnd(data.r.total)}</div>
      ${(Number(data.r.discount) > 0 || data.r.paid != null) && html`<div class="card" style="padding:10px 14px">
        ${Number(data.r.discount) > 0 && html`<div class="row"><span class="grow muted">Giảm giá</span><span>-${vnd(data.r.discount)}</span></div>`}
        <div class="row"><span class="grow muted">Cần trả NCC</span><b>${vnd(Number(data.r.total) - Number(data.r.discount || 0))}</b></div>
        ${data.r.paid != null && html`<div class="row"><span class="grow muted">Đã trả NCC${data.r.payment_method ? ' (' + data.r.payment_method + ')' : ''}</span><span>${vnd(data.r.paid)}</span></div>
          ${Number(data.r.total) - Number(data.r.discount || 0) - Number(data.r.paid) > 0 && html`<div class="row"><span class="grow bad">Ghi nợ NCC</span><b class="bad">${vnd(Number(data.r.total) - Number(data.r.discount || 0) - Number(data.r.paid))}</b></div>`}`}
      </div>`}
      ${data.r.updated_at && html`<div class="muted small right">Đã sửa lúc ${fmtDateTime(data.r.updated_at)}</div>`}
      ${can('receipts') && html`<div class="row" style="justify-content:flex-end">
        <button class="ghost bad" disabled=${busy} onClick=${async () => {
          if (!confirm(`Xóa phiếu nhập ${data.r.code}? Tồn kho của các sản phẩm trong phiếu sẽ bị trừ lại. Không hoàn tác được.`)) return
          setBusy(true)
          const ok = await attempt(() => rpc('delete_purchase_receipt', { p_receipt_id: data.r.id }).then(() => true), `Đã xóa phiếu ${data.r.code}`)
          setBusy(false)
          if (ok) onDeleted?.()
        }}>🗑 Xóa phiếu</button>
        <button class="soft" disabled=${busy} onClick=${() => onEdit?.(data)}>✏️ Sửa phiếu</button></div>
      <div class="muted small">Chỉ sửa / xóa được khi hàng của phiếu chưa bán hoặc điều chỉnh. Nhân viên chỉ sửa được phiếu của mình trong ngày.</div>`}</div>`}
  <//>`
}
