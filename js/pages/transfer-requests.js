import { html, useState, useEffect, useAsync, q, sb, rpc, Loading, Modal, Field, attempt, toast, num, fmtDateTime, can, currentWarehouseId, isAdmin } from '../lib.js'

const STATUS = { PENDING: ['Chờ duyệt', 'pri'], DONE: ['Đã chuyển', 'ok'], REJECTED: ['Từ chối', 'bad'], CANCELLED: ['Đã hủy', ''] }

// Yêu cầu chuyển kho: cửa hàng hết hàng xin từ cửa hàng còn hàng; cửa hàng nguồn duyệt rồi hàng mới chuyển.
export function TransferRequests() {
  const [tab, setTab] = useState('incoming')
  const [creating, setCreating] = useState(false)
  const myWh = currentWarehouseId()
  const { data, loading, reload } = useAsync(async () => {
    const [warehouses, reqs] = await Promise.all([
      q(sb.from('warehouses').select('id,name,active').order('is_default', { ascending: false }).order('id')),
      q(sb.from('stock_transfer_requests').select('*').order('created_at', { ascending: false }).limit(150))
    ])
    const whName = Object.fromEntries(warehouses.map((w) => [w.id, w.name]))
    return { warehouses: warehouses.filter((w) => w.active), whName, reqs }
  })

  async function approve(r) {
    if (!confirm(`Duyệt yêu cầu ${r.code}? Hàng sẽ được chuyển từ kho của bạn sang ${data.whName[r.to_warehouse_id] || 'kho xin'}.`)) return
    const ok = await attempt(() => rpc('approve_transfer_request', { p_id: r.id }), 'Đã duyệt và chuyển hàng')
    if (ok !== undefined) reload()
  }
  async function reject(r) {
    const reason = prompt('Lý do từ chối (tùy chọn):', '')
    if (reason === null) return
    const ok = await attempt(() => rpc('reject_transfer_request', { p_id: r.id, p_reason: reason }), 'Đã từ chối')
    if (ok !== undefined) reload()
  }
  async function cancel(r) {
    if (!confirm(`Hủy yêu cầu ${r.code}?`)) return
    const ok = await attempt(() => rpc('cancel_transfer_request', { p_id: r.id }), 'Đã hủy yêu cầu')
    if (ok !== undefined) reload()
  }

  if (loading && !data) return html`<${Loading} />`
  if (!myWh) return html`<div class="col"><h1>Yêu cầu chuyển kho</h1>
    <div class="alert bad">Máy này chưa chọn kho. Vào mục Chi nhánh & Kho để tạo kho, rồi chọn kho cho máy ở màn Bán hàng.</div></div>`

  const incoming = data.reqs.filter((r) => r.from_warehouse_id === myWh)   // kho tôi là NGUỒN -> tôi duyệt
  const mine = data.reqs.filter((r) => r.to_warehouse_id === myWh)         // kho tôi là nơi XIN
  const pendingIncoming = incoming.filter((r) => r.status === 'PENDING').length

  const row = (r, kind) => html`<${ReqRow} r=${r} kind=${kind} whName=${data.whName}
    onApprove=${() => approve(r)} onReject=${() => reject(r)} onCancel=${() => cancel(r)} />`

  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Yêu cầu chuyển kho</h1>
      <button onClick=${() => setCreating(true)}>+ Xin hàng từ kho khác</button></div>
    <div class="muted small">Kho của máy này: <b>${data.whName[myWh] || '—'}</b></div>

    <div class="pos-tabs" role="tablist" style="max-width:420px">
      <button role="tab" class=${tab === 'incoming' ? 'on' : ''} onClick=${() => setTab('incoming')}>Đến kho tôi${pendingIncoming ? html` <span class="pos-tab-n">${pendingIncoming}</span>` : ''}</button>
      <button role="tab" class=${tab === 'mine' ? 'on' : ''} onClick=${() => setTab('mine')}>Tôi đã gửi</button>
    </div>

    ${tab === 'incoming' ? html`<div class="col">
      <div class="muted small">Các cửa hàng khác xin hàng từ kho của bạn. Bấm Duyệt để chuyển.</div>
      ${incoming.length ? incoming.map((r) => row(r, 'incoming')) : html`<div class="muted">Chưa có yêu cầu nào đến kho của bạn.</div>`}
    </div>` : html`<div class="col">
      ${mine.length ? mine.map((r) => row(r, 'mine')) : html`<div class="muted">Bạn chưa gửi yêu cầu nào.</div>`}
    </div>`}

    ${creating && html`<${RequestForm} warehouses=${data.warehouses} myWh=${myWh} whName=${data.whName}
      onClose=${() => setCreating(false)} onDone=${() => { setCreating(false); setTab('mine'); reload() }} />`}
  </div>`
}

function ReqRow({ r, kind, whName, onApprove, onReject, onCancel }) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState(null)
  const [st, cls] = STATUS[r.status] || [r.status, '']
  async function toggle() {
    setOpen(!open)
    if (!items) setItems(await q(sb.from('stock_transfer_request_items').select('*').eq('request_id', r.id).order('id')).catch(() => []))
  }
  return html`<div class="card" style="padding:10px">
    <div class="row click" onClick=${toggle}>
      <div class="grow"><b>${r.code}</b> <span class=${'tag sm ' + cls}>${st}</span>
        <div class="muted small">${fmtDateTime(r.created_at)} • ${kind === 'incoming' ? 'Xin bởi' : 'Gửi tới'} <b>${whName[kind === 'incoming' ? r.to_warehouse_id : r.from_warehouse_id] || '—'}</b> • ${num(r.item_count)} mặt hàng, ${num(r.total_quantity)} sp</div>
        ${r.note && html`<div class="muted small">Ghi chú: ${r.note}</div>`}
        ${r.status === 'REJECTED' && r.reject_reason && html`<div class="bad small">Lý do từ chối: ${r.reject_reason}</div>`}
      </div>
      ${kind === 'incoming' && r.status === 'PENDING' && can('stock') && html`<div class="row">
        <button class="sm" onClick=${(e) => { e.stopPropagation(); onApprove() }}>Duyệt</button>
        <button class="ghost sm" onClick=${(e) => { e.stopPropagation(); onReject() }}>Từ chối</button></div>`}
      ${kind === 'mine' && r.status === 'PENDING' && html`<button class="ghost sm" onClick=${(e) => { e.stopPropagation(); onCancel() }}>Hủy</button>`}
    </div>
    ${open && html`<div class="table-wrap" style="margin-top:8px">${items === null ? html`<${Loading} />` : html`<table>
      <thead><tr><th>Sản phẩm</th><th class="right">Số lượng xin</th></tr></thead>
      <tbody>${items.map((it) => html`<tr><td>${it.product_name}</td><td class="right bold">${num(it.quantity)}</td></tr>`)}</tbody></table>`}</div>`}
  </div>`
}

function RequestForm({ warehouses, myWh, whName, onClose, onDone }) {
  const [fromWh, setFromWh] = useState(warehouses.find((w) => w.id !== myWh)?.id)
  const [toWh, setToWh] = useState(myWh)
  const [term, setTerm] = useState('')
  const [results, setResults] = useState([])
  const [lines, setLines] = useState([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [lookup, setLookup] = useState(null)   // tồn toàn hệ thống của sản phẩm đang xem

  useEffect(() => {
    const t = term.trim()
    if (!t) { setResults([]); return }
    const h = setTimeout(async () => {
      setResults(await q(sb.from('products').select('id,name,variant,unit').eq('active', true)
        .or(`name.ilike.%${t}%,sku.ilike.%${t}%,barcode.ilike.%${t}%`).order('name').limit(20)).catch(() => []))
    }, 300)
    return () => clearTimeout(h)
  }, [term])

  async function pick(p) {
    // Xem tồn sản phẩm này ở MỌI kho (để biết xin ở đâu)
    const rows = await rpc('product_warehouse_stock', { p_product_id: p.id }).catch(() => [])
    setLookup({ p, rows })
  }
  function addLine(p, srcWh) {
    if (lines.some((l) => l.p.id === p.id)) { toast('Sản phẩm đã có trong yêu cầu', true); return }
    if (srcWh) setFromWh(srcWh)
    setLines([...lines, { p, qty: 1 }]); setLookup(null); setTerm(''); setResults([])
  }
  const setQty = (i, v) => setLines(lines.map((l, j) => j === i ? { ...l, qty: Math.max(1, Number(v) || 1) } : l))
  const removeLine = (i) => setLines(lines.filter((_, j) => j !== i))

  async function submit() {
    if (!fromWh || !toWh) return toast('Chọn kho nguồn và kho của bạn', true)
    if (fromWh === toWh) return toast('Kho xin và kho nguồn phải khác nhau', true)
    if (!lines.length) return toast('Chưa chọn sản phẩm cần xin', true)
    setBusy(true)
    const id = await attempt(() => rpc('create_transfer_request', {
      p: { from_warehouse_id: Number(fromWh), to_warehouse_id: Number(toWh), note: note.trim(),
           lines: lines.map((l) => ({ product_id: l.p.id, quantity: l.qty })) }
    }), 'Đã gửi yêu cầu, chờ cửa hàng nguồn duyệt')
    setBusy(false)
    if (id !== undefined) onDone()
  }
  const name = (p) => p.variant ? `${p.name} (${p.variant})` : p.name

  return html`<${Modal} title="Xin hàng từ kho khác" wide onClose=${onClose}><div class="col">
    <div class="grid g2">
      <${Field} label="Kho của bạn (nhận)"><select value=${toWh} disabled=${!isAdmin()} onChange=${(e) => setToWh(Number(e.target.value))}>
        ${warehouses.map((w) => html`<option value=${w.id}>${w.name}</option>`)}</select><//>
      <${Field} label="Xin từ kho (nguồn)"><select value=${fromWh} onChange=${(e) => setFromWh(Number(e.target.value))}>
        ${warehouses.filter((w) => w.id !== toWh).map((w) => html`<option value=${w.id}>${w.name}</option>`)}</select><//>
    </div>
    <${Field} label="Tìm sản phẩm (xem kho nào còn hàng)">
      <input value=${term} onInput=${(e) => setTerm(e.target.value)} placeholder="Tên / mã / mã vạch sản phẩm" />
      ${results.length > 0 && html`<div class="card" style="max-height:180px;overflow:auto;margin-top:4px">
        ${results.map((p) => html`<div class="click" style="padding:6px 8px;border-bottom:1px solid #eee" onClick=${() => pick(p)}>${name(p)}</div>`)}</div>`}
    <//>
    ${lookup && html`<div class="card"><div class="row"><b>${name(lookup.p)}</b> — tồn các kho<span class="grow"></span><button class="ghost sm" onClick=${() => setLookup(null)}>Đóng</button></div>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:6px">${lookup.rows.map((w) => html`<span class=${'tag ' + (Number(w.qty) > 0 ? 'ok' : '')}>${w.warehouse_name}: <b>${num(w.qty)}</b>${w.warehouse_id !== toWh && Number(w.qty) > 0 ? html` <button class="ghost sm" onClick=${() => addLine(lookup.p, w.warehouse_id)}>Xin ở đây</button>` : ''}</span>`)}</div></div>`}
    ${lines.length > 0 && html`<div class="card table-wrap"><table>
      <thead><tr><th>Sản phẩm</th><th class="right">Số lượng xin</th><th></th></tr></thead>
      <tbody>${lines.map((l, i) => html`<tr><td>${name(l.p)}</td>
        <td class="right"><input type="number" min="1" value=${l.qty} style="width:80px;text-align:right" onInput=${(e) => setQty(i, e.target.value)} /></td>
        <td class="right"><button class="ghost sm" onClick=${() => removeLine(i)}>Xóa</button></td></tr>`)}</tbody></table></div>`}
    <${Field} label="Ghi chú (tùy chọn)"><input value=${note} onInput=${(e) => setNote(e.target.value)} placeholder="VD: cần gấp cho khách đặt" /><//>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button>
      <button disabled=${busy || !lines.length} onClick=${submit}>${busy ? 'Đang gửi…' : `Gửi yêu cầu (${lines.length})`}</button></div>
  </div><//>`
}

/** Xin chuyển nhanh 1 sản phẩm ngay từ màn Bán hàng: từ kho có hàng về kho của máy/tài khoản này */
export function QuickTransferRequest({ product, fromWh, fromName, avail, onClose }) {
  const toWh = currentWarehouseId()
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const name = product.variant ? `${product.name} (${product.variant})` : product.name
  async function submit() {
    const n = Math.floor(Number(qty) || 0)
    if (n <= 0) return toast('Nhập số lượng cần xin', true)
    if (n > avail) return toast(`${fromName} chỉ còn ${num(avail)}`, true)
    if (!toWh || toWh === fromWh) return toast('Kho của bạn chưa xác định hoặc trùng kho nguồn', true)
    setBusy(true)
    const id = await attempt(() => rpc('create_transfer_request', {
      p: { from_warehouse_id: fromWh, to_warehouse_id: toWh, note: note.trim(), lines: [{ product_id: product.id, quantity: n }] }
    }), `Đã gửi yêu cầu, chờ ${fromName} duyệt`)
    setBusy(false)
    if (id !== undefined) onClose()
  }
  return html`<${Modal} title="Xin chuyển hàng" onClose=${onClose}><div class="col">
    <div><b>${name}</b><div class="muted small">Xin từ <b>${fromName}</b> (còn ${num(avail)}) về kho của bạn</div></div>
    <${Field} label="Số lượng xin"><input type="number" min="1" max=${avail} value=${qty} autofocus
      onInput=${(e) => setQty(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && submit()} /><//>
    <${Field} label="Ghi chú (tùy chọn)"><input value=${note} onInput=${(e) => setNote(e.target.value)} placeholder="VD: khách đang chờ" /><//>
    <div class="muted small">Kho nguồn duyệt xong hàng mới chuyển. Theo dõi ở mục Yêu cầu chuyển kho.</div>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button>
      <button disabled=${busy} onClick=${submit}>${busy ? 'Đang gửi…' : 'Gửi yêu cầu'}</button></div>
  </div><//>`
}
