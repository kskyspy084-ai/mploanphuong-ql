import { html, useState, useEffect, useAsync, rpc, q, sb, vnd, fmtDateTime, fmtDate, rangeOf, RANGES, Chips, Loading, isAdmin, can, attempt, Modal, pointMoney, allRows, toast, bankAccounts, bankLabel, app, warehouseName, currentWarehouseId } from '../lib.js'
import { BillModal } from '../bill.js'
import { XlsxSheet } from '../xlsx.js'

const PAGE = 100

/**
 * Bộ lọc ô tìm: mã đơn, tên / SĐT khách, và TÊN SẢN PHẨM (đơn có dòng hàng khớp, trong khoảng ngày đang xem).
 * Trả về chuỗi cho .or() của Supabase.
 */
async function searchFilter(search, from, to) {
  const s = String(search).replace(/[,()*%\\"]/g, ' ').trim()
  const base = `code.ilike.%${s}%,customer_name.ilike.%${s}%,customer_phone.ilike.%${s}%`
  if (!s) return base
  // đơn mới nhất trước (mã đơn tăng dần theo thời gian); danh sách đơn tự lọc lại theo khoảng ngày
  const items = await q(sb.from('order_items').select('order_id').ilike('product_name', `%${s}%`)
    .order('order_id', { ascending: false }).limit(800)).catch(() => [])
  const ids = [...new Set(items.map((x) => x.order_id).filter(Boolean))]
  return ids.length ? `${base},id.in.(${ids.join(',')})` : base
}

export function Orders({ params }) {
  const [range, setRange] = useState('today')
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [paymentFilter, setPaymentFilter] = useState('all')
  const [bankFilter, setBankFilter] = useState('all')            // lọc theo tài khoản nhận chuyển khoản (số tài khoản)
  const whs = app.locations?.warehouses || []
  const [wh, setWh] = useState('')                               // lọc theo kho đã bán ('' = mọi kho)
  const [limit, setLimit] = useState(PAGE)
  const [openId, setOpenId] = useState(params[0] ? Number(params[0]) : null)
  const [exporting, setExporting] = useState(false)
  const [selectedIds, setSelectedIds] = useState([])
  const canCopy = isAdmin()   // tạo bản sao lưu: chỉ quản trị viên
  const [copyingSelected, setCopyingSelected] = useState(false)
  const [copyMessage, setCopyMessage] = useState('')
  useEffect(() => { const h = setTimeout(() => { setSearch(term.trim()); setLimit(PAGE) }, 350); return () => clearTimeout(h) }, [term])
  useEffect(() => { setSelectedIds([]); setCopyMessage('') }, [range, search, paymentFilter, bankFilter, wh])

  // Chỉ tải MỘT TRANG từ máy chủ (mới nhất trước); "Tải thêm" nâng limit rồi tải lại.
  const { data: rows, loading, reload: reloadRows } = useAsync(async () => {
    const [from, to] = rangeOf(range)
    let query = sb.from('orders').select('*').gte('created_at', from).lte('created_at', to).order('created_at', { ascending: false }).range(0, limit - 1)
    if (search) query = query.or(await searchFilter(search, from, to))
    if (paymentFilter !== 'all') query = query.eq('payment_method', paymentFilter)
    if (bankFilter !== 'all') query = query.eq('bank_account->>number', bankFilter)
    if (wh) query = query.eq('warehouse_id', Number(wh))
    return await q(query)
  }, [range, search, paymentFilter, bankFilter, wh, limit])
  // Tổng số đơn + doanh thu tính trên máy chủ (không phụ thuộc số dòng đã tải).
  // Nếu RPC orders_summary chưa được chạy trên máy chủ -> trả null, màn hình tự đếm trên phần đã tải.
  const { data: sum, reload: reloadSum } = useAsync(async () => {
    try {
      const [from, to] = rangeOf(range)
      const r = await rpc('orders_summary', { p_from: from, p_to: to, p_search: search || null, p_payment: paymentFilter, p_bank: bankFilter,
        ...(wh ? { p_warehouse: Number(wh) } : {}) })
      return r?.[0] || { total_count: 0, completed_count: 0, completed_total: 0 }
    } catch { return null }
  }, [range, search, paymentFilter, bankFilter, wh])
  const reload = () => { reloadRows(); reloadSum() }
  const shown = rows || []
  const done = shown.filter((o) => o.status === 'COMPLETED')
  const sumView = sum || { total_count: shown.length, completed_count: done.length, completed_total: done.reduce((n, o) => n + Number(o.total || 0), 0) }
  const hasMore = shown.length >= limit && (!sum || sum.total_count > shown.length)
  const selectableShown = shown.filter((o) => o.status === 'COMPLETED' && ['Chuyển khoản', 'Tiền mặt'].includes(o.payment_method))

  async function copySelectedOrders() {
    if (!selectedIds.length) return
    setCopyingSelected(true); setCopyMessage('')
    try {
      const count = await rpc('archive_kiotviet_transfer_copies_by_ids', { p_order_ids: selectedIds })
      setCopyMessage(`Đã tạo ${Number(count || 0)} bản sao từ ${selectedIds.length} hóa đơn đã chọn.`)
      setSelectedIds([])
      reload()
    } catch (e) { setCopyMessage(e.message || 'Không thể tạo bản sao cho các hóa đơn đã chọn.') }
    finally { setCopyingSelected(false) }
  }

  async function exportOrders() {
    setExporting(true)
    try {
      const [from, to] = rangeOf(range)
      const filter = search ? await searchFilter(search, from, to) : ''
      const rows = await allRows((f, t) => {
        let query = sb.from('orders').select('*').gte('created_at', from).lte('created_at', to)
          .order('created_at', { ascending: false }).range(f, t)
        if (search) query = query.or(filter)
        if (paymentFilter !== 'all') query = query.eq('payment_method', paymentFilter)
        if (bankFilter !== 'all') query = query.eq('bank_account->>number', bankFilter)
        if (wh) query = query.eq('warehouse_id', Number(wh))
        return query
      })
      const sheet = new XlsxSheet('Đơn hàng')
      const head = sheet.style({ bold: true, hAlign: 'center', wrap: true, border: true })
      const cell = sheet.style({ border: true })
      const money = sheet.style({ hAlign: 'right', border: true })
      const headers = ['Mã hóa đơn', 'Ngày giờ', 'Tên khách hàng', 'Số điện thoại', 'Nhân viên', 'Thanh toán', 'Tạm tính', 'Giảm giá', 'Điểm sử dụng', 'Tổng tiền', 'Khách đã trả', 'Trạng thái', 'Ghi chú', 'Tài khoản nhận CK', 'Kho bán']
      headers.forEach((h, i) => { sheet.text(1, i + 1, h, head); sheet.width(i + 1, [18, 21, 28, 18, 24, 18, 16, 16, 15, 16, 16, 16, 36, 40, 20][i]) })
      rows.forEach((o, i) => {
        const r = i + 2
        ;[o.code, fmtDateTime(o.created_at), o.customer_name, o.customer_phone, o.user_name, o.payment_method].forEach((v, c) => sheet.text(r, c + 1, String(v ?? ''), cell))
        ;[o.subtotal, o.discount, o.points_used, o.total, o.amount_paid].forEach((v, c) => sheet.number(r, c + 7, Number(v || 0), money))
        sheet.text(r, 12, o.status === 'CANCELLED' ? 'Đã hủy' : 'Hoàn thành', cell)
        sheet.text(r, 13, o.note || '', cell)
        sheet.text(r, 14, bankLabel(o.bank_account, true), cell)
        sheet.text(r, 15, o.warehouse_id ? warehouseName(o.warehouse_id) : '', cell)
      })
      sheet.freeze = 1
      const blob = await sheet.toBlob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `Don_hang_${range}_${new Date().toISOString().slice(0, 10)}.xlsx`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      toast(`Đã xuất ${rows.length} đơn hàng ra Excel`)
    } catch (e) { toast(e.message || 'Không thể xuất Excel', true) }
    finally { setExporting(false) }
  }

  return html`<div class="col">
    <h1 class="ord-title">Đơn hàng</h1>
    <div class="row ord-filters"><span class="ord-chips"><${Chips} items=${RANGES} value=${range} onChange=${(r) => { setRange(r); setLimit(PAGE) }} /></span>
      <input class="grow ord-search" style="max-width:340px" placeholder="Tìm mã đơn, tên / SĐT khách, tên sản phẩm" value=${term} onInput=${(e) => setTerm(e.target.value)} />
      <select class="ord-range" value=${range} onChange=${(e) => { setRange(e.target.value); setLimit(PAGE) }} aria-label="Khoảng thời gian">
        ${RANGES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select>
      <select class="ord-pay" value=${paymentFilter} onChange=${(e) => { setPaymentFilter(e.target.value); setLimit(PAGE) }} aria-label="Lọc theo phương thức thanh toán">
        <option value="all">Mọi hình thức</option><option value="Chuyển khoản">Chuyển khoản</option><option value="Tiền mặt">Tiền mặt</option>
      </select>
      ${bankAccounts().length > 0 && html`<select class="ord-pay" value=${bankFilter} onChange=${(e) => { setBankFilter(e.target.value); setLimit(PAGE) }} aria-label="Lọc theo tài khoản nhận chuyển khoản">
        <option value="all">Mọi tài khoản</option>${bankAccounts().map((b) => html`<option value=${b.number}>${b.bank} • ${b.number}</option>`)}</select>`}
      ${whs.length > 1 && !isAdmin() && html`<span class="tag" title="Bạn chỉ xem được đơn bán ở kho được phân công">🏪 ${warehouseName(currentWarehouseId()) || 'Kho của bạn'}</span>`}
      ${whs.length > 1 && isAdmin() && html`<select class="ord-pay" value=${wh} onChange=${(e) => { setWh(e.target.value); setLimit(PAGE) }} aria-label="Lọc theo kho bán">
        <option value="">🏢 Mọi kho</option>${whs.map((w) => html`<option value=${String(w.id)}>🏪 ${w.name}</option>`)}</select>`}
      <button class="ghost ord-export" aria-label="Xuất Excel" disabled=${exporting} onClick=${exportOrders}>${exporting ? html`<span class="ord-d">Đang xuất…</span><span class="ord-m">…</span>` : html`⬇️ <span class="ord-d">Xuất Excel</span><span class="ord-m">Excel</span>`}</button></div>
    ${loading && !rows ? html`<${Loading} />` : html`
      <div class="row muted small ord-sum"><span>${sumView.total_count}${!sum && hasMore ? '+' : ''} đơn<span class="ord-d">${paymentFilter !== 'all' ? ' • ' + paymentFilter : ''}${bankFilter !== 'all' ? ' • TK ' + bankFilter : ''}</span>${wh ? ' • ' + warehouseName(Number(wh)) : ''}<span class=${sumView.completed_count === sumView.total_count ? 'ord-d' : ''}> • ${sumView.completed_count} hoàn thành</span> • <span class="ord-d">Doanh thu </span><b class="pri">${vnd(sumView.completed_total)}</b></span>
        ${canCopy && html`<span class="grow"></span><button disabled=${!selectedIds.length || copyingSelected} onClick=${copySelectedOrders}>${copyingSelected ? 'Đang tạo bản sao…' : `Tạo bản sao lưu (${selectedIds.length})`}</button>`}</div>
      ${copyMessage && html`<div class="alert pri small">${copyMessage}</div>`}
      <div class=${'card table-wrap xhd-list ord-list' + (canCopy ? '' : ' no-ck')}><table>
        <thead><tr>${canCopy && html`<th><input type="checkbox" aria-label="Chọn hóa đơn đang hiển thị" checked=${selectableShown.length > 0 && selectableShown.every((o) => selectedIds.includes(o.id))} onClick=${(e) => e.stopPropagation()} onChange=${(e) => setSelectedIds((ids) => e.target.checked ? [...new Set([...ids, ...selectableShown.map((o) => o.id)])] : ids.filter((id) => !selectableShown.some((o) => o.id === id)))} /></th>`}<th><span class="ord-d">Mã đơn</span>${canCopy && html`<span class="ord-m">Chọn tất cả</span>`}</th><th>Thời gian</th><th>Khách hàng</th><th>Thanh toán</th><th>NV</th><th class="right">Tổng</th></tr></thead>
        <tbody>${shown.map((o) => html`<tr class="click" onClick=${() => setOpenId(o.id)}>
          ${canCopy && html`<td class="x-ck"><input type="checkbox" aria-label=${'Chọn hóa đơn ' + o.code} disabled=${o.status !== 'COMPLETED' || !['Chuyển khoản', 'Tiền mặt'].includes(o.payment_method)} checked=${selectedIds.includes(o.id)} onClick=${(e) => e.stopPropagation()} onChange=${(e) => setSelectedIds((ids) => e.target.checked ? [...new Set([...ids, o.id])] : ids.filter((id) => id !== o.id))} /></td>`}
          <td class="x-code"><b>${o.code}</b> ${o.status === 'CANCELLED' && html`<span class="tag bad ord-d">Đã hủy</span>`}<span class="ord-m muted">${fmtDateTime(o.created_at).slice(0, 5)}${fmtDateTime(o.created_at).slice(10)}</span></td>
          <td class="nowrap x-time">${fmtDateTime(o.created_at)}</td><td class="x-cus">${o.customer_name}<div class="muted small">${o.customer_phone}</div></td>
          <td class="x-pay">${o.payment_method}${o.bank_account ? html`<div class="muted small">${o.bank_account.bank} • ${o.bank_account.number}</div>` : ''}</td><td class="small x-user">${o.user_name}${whs.length > 1 && isAdmin() && !wh && o.warehouse_id ? html`<div class="muted">🏪 ${warehouseName(o.warehouse_id)}</div>` : ''}</td><td class="right bold x-total">${vnd(o.total)}${o.status === 'CANCELLED' && html`<div class="ord-m"><span class="tag bad">Đã hủy</span></div>`}</td></tr>`)}</tbody>
      </table>
      ${hasMore && html`<div class="center" style="margin-top:10px"><button class="ghost" disabled=${loading} onClick=${() => setLimit(limit + PAGE)}>${loading ? 'Đang tải…' : 'Tải thêm'}</button></div>`}
      </div>`}
    ${openId && html`<${OrderDetail} id=${openId} onClose=${() => { setOpenId(null); if (location.hash !== '#/orders') history.replaceState(null, '', '#/orders') }} onChanged=${reload} />`}
  </div>`
}

function OrderDetail({ id, onClose, onChanged }) {
  const [showBill, setShowBill] = useState(false)
  const { data, loading, reload } = useAsync(async () => {
    const [o, items] = await Promise.all([q(sb.from('orders').select('*').eq('id', id)), q(sb.from('order_items').select('*').eq('order_id', id).order('id'))])
    return { o: o[0], items }
  }, [id])

  async function cancel() {
    const reason = prompt('Lý do hủy đơn (hàng sẽ được trả về đúng lô):')
    if (reason === null) return
    const ok = await attempt(() => rpc('cancel_order', { p_order_id: id, p_reason: reason }), 'Đã hủy đơn')
    if (ok !== undefined) { reload(); onChanged() }
  }

  // Sửa đơn = hủy đơn cũ (hoàn kho + điểm) rồi mở lại trong màn hình Bán hàng để chỉnh và tạo đơn mới
  async function editOrder() {
    if (!data?.o) return
    if (!confirm(`Sửa đơn ${data.o.code}?\n\nĐơn này sẽ được HỦY (hoàn kho + hoàn/trừ điểm) rồi mở lại trong màn hình Bán hàng để bạn chỉnh và tạo ĐƠN MỚI (mã mới).\n\nNếu bạn không hoàn tất đơn mới, đơn cũ vẫn ở trạng thái đã hủy — giỏ hàng được giữ lại để bạn tiếp tục.`)) return
    const ok = await attempt(() => rpc('cancel_order', { p_order_id: id, p_reason: 'Sửa đơn' }).then(() => true), 'Đã hủy đơn cũ, mở lại ở Bán hàng để sửa')
    if (ok) { onChanged(); location.hash = '#/pos/edit/' + id }
  }

  if (showBill) return html`<${BillModal} orderId=${id} onClose=${() => setShowBill(false)} />`
  return html`<${Modal} title=${data?.o ? 'Đơn ' + data.o.code : 'Đơn hàng'} wide onClose=${onClose}>
    ${loading || !data?.o ? html`<${Loading} />` : html`<div class="col">
      <div class="grid g3">
        <div><div class="muted small">Thời gian</div>${fmtDateTime(data.o.created_at)}</div>
        <div><div class="muted small">Khách hàng</div>${data.o.customer_name} ${data.o.customer_phone}</div>
        <div><div class="muted small">Nhân viên • Thanh toán</div>${data.o.user_name} • ${data.o.payment_method}</div>
      </div>
      ${data.o.payment_method === 'Chuyển khoản' && html`<${OrderBank} order=${data.o} onChanged=${() => { reload(); onChanged() }} />`}
      ${data.o.status === 'CANCELLED' && html`<div class="tag bad">Đã hủy ${data.o.note}</div>`}
      <div class="table-wrap"><table>
        <thead><tr><th>Sản phẩm</th><th>Lô / NCC</th><th class="right">SL</th><th class="right">Đơn giá</th><th class="right">Thành tiền</th>${can('cost') && html`<th class="right">Giá vốn</th><th class="right">Lãi</th>`}</tr></thead>
        <tbody>${data.items.map((it) => {
          const profit = it.unit_price * it.quantity - it.discount_share - it.unit_cost * it.quantity
          return html`<tr><td>${it.product_name}</td>
            <td class="small">${it.lot_number || '-'}${it.expiry_date ? ` • HSD ${fmtDate(it.expiry_date)}` : ''}<div class="muted">${it.supplier_name}</div></td>
            <td class="right">${it.quantity}</td><td class="right">${vnd(it.unit_price)}</td><td class="right">${vnd(it.unit_price * it.quantity)}</td>
            ${can('cost') && html`<td class="right small">${vnd(it.unit_cost)}</td><td class=${'right small ' + (profit >= 0 ? 'ok' : 'bad')}>${vnd(profit)}</td>`}</tr>`
        })}</tbody></table></div>
      <div class="col" style="align-items:flex-end;gap:4px">
        <div>Tạm tính: <b>${vnd(data.o.subtotal)}</b></div>
        ${data.o.discount > 0 && html`<div>Giảm giá: -${vnd(data.o.discount)}</div>`}
        ${data.o.points_used > 0 && html`<div>Dùng ${data.o.points_used} điểm: -${vnd(pointMoney(data.o))}</div>`}
        <div class="total">${vnd(data.o.total)}</div>
        ${can('cost') && html`<div class="small muted">Giá vốn ${vnd(data.o.total_cost)} • Lãi <b class="ok">${vnd(data.o.total - data.o.total_cost)}</b></div>`}
      </div>
      <div class="row"><button onClick=${() => setShowBill(true)}>🧾 Hóa đơn / In / Gửi khách</button><div class="grow"></div>
        ${can('orders_cancel') && data.o.status === 'COMPLETED' && html`<button class="soft" onClick=${editOrder}>✏️ Sửa đơn</button>`}
        ${can('orders_cancel') && data.o.status === 'COMPLETED' && html`<button class="danger" onClick=${cancel}>Hủy đơn</button>`}</div>
    </div>`}
  <//>`
}

/** Tài khoản nhận chuyển khoản của hóa đơn: xem, chọn lại nếu lúc bán chọn nhầm */
function OrderBank({ order, onChanged }) {
  const list = bankAccounts()
  const cur = order.bank_account
  const [busy, setBusy] = useState(false)
  async function change(id) {
    const b = list.find((x) => x.id === id)
    if (!b || (cur && cur.number === b.number && cur.bank === b.bank)) return
    setBusy(true)
    const ok = await attempt(() => rpc('set_order_bank', { p_order_id: order.id, p_bank: { id: b.id, bank: b.bank, number: b.number, name: b.name || '' } }).then(() => true), 'Đã đổi tài khoản nhận')
    setBusy(false)
    if (ok) onChanged()
  }
  const curInList = cur && list.find((x) => x.number === cur.number && x.bank === cur.bank)
  return html`<div class="card row" style="padding:10px 14px;gap:10px;flex-wrap:wrap">
    <div class="grow"><div class="muted small">Tài khoản nhận chuyển khoản</div>
      ${cur ? html`<b>${cur.bank} • ${cur.number}</b>${cur.name ? html`<span class="muted small"> • ${cur.name}</span>` : ''}` : html`<span class="warn">Chưa ghi tài khoản nhận</span>`}</div>
    ${list.length > 0 && order.status === 'COMPLETED' && html`<select style="width:auto;max-width:100%" disabled=${busy} value=${curInList?.id || ''} onChange=${(e) => change(e.target.value)} aria-label="Đổi tài khoản nhận">
      <option value="" disabled>${cur ? 'Đổi tài khoản…' : 'Chọn tài khoản nhận…'}</option>${list.map((b) => html`<option value=${b.id}>${b.bank} • ${b.number}</option>`)}</select>`}
  </div>`
}
