import { html, useState, useEffect, useAsync, q, sb, rpc, Loading, Modal, Field, attempt, toast, num, fmtDateTime, can, isAdmin, currentWarehouseId } from '../lib.js'

// Điều chuyển kho: chuyển tồn (theo lô, hạn gần xuất trước) từ kho này sang kho khác.
export function StockTransfers() {
  const [creating, setCreating] = useState(false)
  const [detail, setDetail] = useState(null)
  const { data, loading, reload } = useAsync(async () => {
    const [warehouses, transfers] = await Promise.all([
      q(sb.from('warehouses').select('id,name,code,active,is_default').order('is_default', { ascending: false }).order('id')),
      q(sb.from('stock_transfers').select('*').order('created_at', { ascending: false }).limit(100))
    ])
    const whName = Object.fromEntries(warehouses.map((w) => [w.id, w.name]))
    return { warehouses, transfers, whName }
  })

  if (loading && !data) return html`<${Loading} />`
  const active = data.warehouses.filter((w) => w.active)
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Điều chuyển kho</h1>
      ${can('stock') && html`<button disabled=${active.length < 2} onClick=${() => setCreating(true)}>+ Tạo phiếu chuyển</button>`}</div>
    ${active.length < 2 && html`<div class="alert">Cần ít nhất 2 kho đang hoạt động để điều chuyển. Thêm kho ở mục “Chi nhánh & Kho”.</div>`}

    <div class="card table-wrap"><table>
      <thead><tr><th>Mã phiếu</th><th>Thời gian</th><th>Từ kho</th><th>Đến kho</th><th class="right">Số mặt hàng</th><th class="right">Số lượng</th><th>Người tạo</th></tr></thead>
      <tbody>${data.transfers.map((t) => html`<tr class="click" onClick=${() => setDetail(t)}>
        <td><b>${t.code}</b></td><td class="nowrap">${fmtDateTime(t.created_at)}</td>
        <td>${data.whName[t.from_warehouse_id] || '—'}</td><td>${data.whName[t.to_warehouse_id] || '—'}</td>
        <td class="right">${num(t.item_count)}</td><td class="right bold">${num(t.total_quantity)}</td><td class="small">${t.user_name}</td></tr>`)}</tbody>
    </table>
    ${!data.transfers.length && html`<div class="muted" style="padding:10px">Chưa có phiếu điều chuyển nào.</div>`}</div>

    ${creating && html`<${TransferForm} warehouses=${active} onClose=${() => setCreating(false)} onDone=${() => { setCreating(false); reload() }} />`}
    ${detail && html`<${TransferDetail} transfer=${detail} whName=${data.whName} onClose=${() => setDetail(null)} />`}
  </div>`
}

function TransferForm({ warehouses, onClose, onDone }) {
  // nhân viên chỉ chuyển hàng ĐI từ kho của mình; admin chọn tự do
  const lockFrom = !isAdmin()
  const [fromWh, setFromWh] = useState(lockFrom ? currentWarehouseId() : warehouses[0]?.id)
  const [toWh, setToWh] = useState(() => warehouses.find((w) => w.id !== (lockFrom ? currentWarehouseId() : warehouses[0]?.id))?.id)
  const [term, setTerm] = useState('')
  const [results, setResults] = useState([])
  const [lines, setLines] = useState([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { setLines([]) }, [fromWh])  // đổi kho nguồn thì bỏ hàng đã chọn (tồn khác nhau)
  useEffect(() => {
    const t = term.trim()
    if (!t) { setResults([]); return }
    const h = setTimeout(async () => {
      const rows = await q(sb.from('products').select('id,name,variant,unit').eq('active', true)
        .or(`name.ilike.%${t}%,sku.ilike.%${t}%,barcode.ilike.%${t}%`).order('name').limit(20)).catch(() => [])
      setResults(rows)
    }, 300)
    return () => clearTimeout(h)
  }, [term, fromWh])

  async function addProduct(p) {
    if (lines.some((l) => l.p.id === p.id)) { toast('Sản phẩm đã có trong phiếu', true); return }
    const bs = await q(sb.from('batches').select('quantity').eq('product_id', p.id).eq('warehouse_id', fromWh).gt('quantity', 0)).catch(() => [])
    const avail = bs.reduce((s, b) => s + Number(b.quantity || 0), 0)
    if (avail <= 0) { toast(`${p.name} không còn tồn ở kho nguồn`, true); return }
    setLines([...lines, { p, qty: 1, avail }]); setTerm(''); setResults([])
  }
  const setQty = (i, v) => setLines(lines.map((l, j) => j === i ? { ...l, qty: Math.max(1, Math.min(l.avail, Number(v) || 1)) } : l))
  const removeLine = (i) => setLines(lines.filter((_, j) => j !== i))

  async function submit() {
    if (!fromWh || !toWh) return toast('Chọn kho nguồn và kho đích', true)
    if (fromWh === toWh) return toast('Kho nguồn và kho đích phải khác nhau', true)
    if (!lines.length) return toast('Chưa chọn hàng để chuyển', true)
    setBusy(true)
    const id = await attempt(() => rpc('create_stock_transfer', {
      p: { from_warehouse_id: Number(fromWh), to_warehouse_id: Number(toWh), note: note.trim(),
           lines: lines.map((l) => ({ product_id: l.p.id, quantity: l.qty })) }
    }), 'Đã tạo phiếu điều chuyển')
    setBusy(false)
    if (id !== undefined) onDone()
  }

  const name = (p) => p.variant ? `${p.name} (${p.variant})` : p.name
  return html`<${Modal} title="Tạo phiếu điều chuyển kho" wide onClose=${onClose}><div class="col">
    <div class="grid g2">
      <${Field} label="Từ kho (xuất)"><select value=${fromWh} disabled=${lockFrom} onChange=${(e) => setFromWh(Number(e.target.value))}>
        ${warehouses.map((w) => html`<option value=${w.id}>${w.name}</option>`)}</select><//>
      <${Field} label="Đến kho (nhận)"><select value=${toWh} onChange=${(e) => setToWh(Number(e.target.value))}>
        ${warehouses.filter((w) => w.id !== fromWh).map((w) => html`<option value=${w.id}>${w.name}</option>`)}</select><//>
    </div>
    <${Field} label="Thêm sản phẩm">
      <input value=${term} onInput=${(e) => setTerm(e.target.value)} placeholder="Tìm tên / mã / mã vạch sản phẩm" />
      ${results.length > 0 && html`<div class="card" style="max-height:200px;overflow:auto;margin-top:4px">
        ${results.map((p) => html`<div class="click" style="padding:6px 8px;border-bottom:1px solid #eee" onClick=${() => addProduct(p)}>${name(p)}</div>`)}</div>`}
    <//>
    ${lines.length > 0 && html`<div class="card table-wrap"><table>
      <thead><tr><th>Sản phẩm</th><th class="right">Tồn kho nguồn</th><th class="right">Chuyển</th><th></th></tr></thead>
      <tbody>${lines.map((l, i) => html`<tr><td>${name(l.p)}</td><td class="right">${num(l.avail)} ${l.p.unit || ''}</td>
        <td class="right"><input type="number" min="1" max=${l.avail} value=${l.qty} style="width:80px;text-align:right" onInput=${(e) => setQty(i, e.target.value)} /></td>
        <td class="right"><button class="ghost sm" onClick=${() => removeLine(i)}>Xóa</button></td></tr>`)}</tbody>
    </table></div>`}
    <${Field} label="Ghi chú (tùy chọn)"><input value=${note} onInput=${(e) => setNote(e.target.value)} /><//>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button>
      <button disabled=${busy || !lines.length} onClick=${submit}>${busy ? 'Đang chuyển…' : `Chuyển ${lines.length} mặt hàng`}</button></div>
  </div><//>`
}

function TransferDetail({ transfer, whName, onClose }) {
  const { data, loading } = useAsync(() => q(sb.from('stock_transfer_items').select('*').eq('transfer_id', transfer.id).order('id')), [transfer.id])
  return html`<${Modal} title=${'Phiếu ' + transfer.code} wide onClose=${onClose}><div class="col">
    <div class="muted small">${fmtDateTime(transfer.created_at)} • Người tạo: ${transfer.user_name}</div>
    <div class="row"><b>${whName[transfer.from_warehouse_id] || '—'}</b> <span class="muted">→</span> <b>${whName[transfer.to_warehouse_id] || '—'}</b></div>
    ${transfer.note && html`<div class="muted small">Ghi chú: ${transfer.note}</div>`}
    ${loading && !data ? html`<${Loading} />` : html`<div class="card table-wrap"><table>
      <thead><tr><th>Sản phẩm</th><th>Lô / HSD</th><th class="right">Số lượng</th></tr></thead>
      <tbody>${(data || []).map((it) => html`<tr><td>${it.product_name}</td>
        <td class="small muted">${it.lot_number || '—'}${it.expiry_date ? ' • ' + new Date(it.expiry_date).toLocaleDateString('vi-VN') : ''}</td>
        <td class="right bold">${num(it.quantity)}</td></tr>`)}</tbody>
    </table></div>`}
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Đóng</button></div>
  </div><//>`
}
