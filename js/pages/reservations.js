import { html, useState, useEffect, useAsync, rpc, q, sb, vnd, num, fmtDateTime, toast, attempt, Modal, Loading, Chips, Tag,
  PAYMENT_METHODS, RES_STATUS, resTypeLabel } from '../lib.js'
import { BillModal } from '../bill.js'

const TABS = [['open', 'Cần xử lý'], ['done', 'Đã thanh toán'], ['closed', 'Hủy / quá hạn']]
const STATUSES = { open: ['PENDING', 'CONFIRMED'], done: ['COMPLETED'], closed: ['CANCELLED', 'EXPIRED'] }

/** Đơn giữ hàng / đặt hàng từ app khách. params[0]: mã GH-... để mở ngay (quét mã ở quầy) */
export function Reservations({ params = [] }) {
  const [tab, setTab] = useState('open')
  const [openId, setOpenId] = useState(null)
  const [paidOrder, setPaidOrder] = useState(null)
  const { data, loading, reload } = useAsync(async () => {
    try { await rpc('staff_expire_reservations') } catch (e) { /* bỏ qua */ }
    return q(sb.from('reservations').select('*').in('status', STATUSES[tab]).order('created_at', { ascending: false }).limit(200))
  }, [tab])
  useEffect(() => { const t = setInterval(reload, 20000); return () => clearInterval(t) }, [tab])
  useEffect(() => {
    const code = params[0]
    if (!code) return
    q(sb.from('reservations').select('id').eq('code', decodeURIComponent(code).toUpperCase()).limit(1))
      .then((r) => r[0] ? setOpenId(r[0].id) : toast('Không tìm thấy đơn giữ hàng ' + code, true)).catch(() => {})
  }, [params[0]])
  return html`<div class="col">
    <h1 style="margin:0">Đơn giữ hàng</h1>
    <${Chips} items=${TABS} value=${tab} onChange=${setTab} />
    ${loading && !data ? html`<${Loading} />` : !data.length ? html`<div class="muted">${tab === 'open' ? 'Không có đơn cần xử lý' : 'Chưa có đơn'}</div>` :
      html`<div class="card table-wrap"><table><tbody>${data.map((r) => html`<tr class="click" onClick=${() => setOpenId(r.id)}>
        <td><b>${r.code}</b> <${Tag} cls=${RES_STATUS[r.status]?.[1]}>${RES_STATUS[r.status]?.[0] || r.status}<//>
          <div class="small">${r.customer_name} • ${r.customer_phone}</div>
          <div class="small muted">${resTypeLabel(r.type)} • ${fmtDateTime(r.created_at)}${STATUSES.open.includes(r.status) ? ' • giữ đến ' + fmtDateTime(r.hold_until) : ''}</div></td>
        <td class="right"><b>${vnd(r.total)}</b></td></tr>`)}</tbody></table></div>`}
    ${openId && html`<${ReservationModal} id=${openId} onClose=${() => setOpenId(null)} onChanged=${reload}
      onPaid=${(oid) => { setOpenId(null); reload(); setPaidOrder(oid) }} />`}
    ${paidOrder && html`<${BillModal} orderId=${paidOrder} justPaid=${true} onClose=${() => setPaidOrder(null)} />`}
  </div>`
}

function ReservationModal({ id, onClose, onChanged, onPaid }) {
  const { data, reload } = useAsync(async () => {
    const [r, items] = await Promise.all([q(sb.from('reservations').select('*').eq('id', id)), q(sb.from('reservation_items').select('*').eq('reservation_id', id).order('id'))])
    return { r: r[0], items }
  }, [id])
  const [mode, setMode] = useState('')          // '' | 'pay' | 'cancel'
  const [method, setMethod] = useState('Tiền mặt')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  if (!data?.r) return html`<${Modal} title="Đơn giữ hàng" onClose=${onClose}><${Loading} /><//>`
  const r = data.r
  const open = r.status === 'PENDING' || r.status === 'CONFIRMED'
  async function act(fn, ok) {
    setBusy(true)
    const res = await attempt(fn, ok)
    setBusy(false)
    return res
  }
  return html`<${Modal} title=${r.code} onClose=${onClose}><div class="col">
    <div><${Tag} cls=${RES_STATUS[r.status]?.[1]}>${RES_STATUS[r.status]?.[0] || r.status}<//></div>
    <div class="grid g2"><div><div class="small muted">Khách hàng</div><b>${r.customer_name}</b><div>${r.customer_phone}</div></div>
      <div><div class="small muted">Hình thức</div><b>${resTypeLabel(r.type)}</b>${r.type === 'DELIVERY' && html`<div class="small">${r.address}</div>`}</div></div>
    ${r.note && html`<div class="small">Ghi chú: ${r.note}</div>`}
    <div class="small muted">Đặt lúc ${fmtDateTime(r.created_at)}${open ? ' • giữ đến ' + fmtDateTime(r.hold_until) : ''}</div>
    ${!r.customer_id && html`<div class="small" style="color:#b45309">Khách chưa xác minh tài khoản: hóa đơn ghi là khách lẻ (không tích điểm).</div>`}
    <table><tbody>${data.items.map((i) => html`<tr><td>${i.quantity} × ${i.product_name}${i.deal_id && html`<div class="small deal">Giá ưu đãi đã chốt</div>`}</td>
      <td class="right">${vnd(i.unit_price * i.quantity)}</td></tr>`)}
      <tr><td><b>Tổng tiền</b></td><td class="right total">${vnd(r.total)}</td></tr></tbody></table>
    ${(r.status === 'CANCELLED' || r.status === 'EXPIRED') && html`<div class="small">Lý do: ${r.cancel_reason}</div>`}
    ${r.order_id && html`<a href=${'#/orders/' + r.order_id}>Xem hóa đơn →</a>`}
    ${mode === 'pay' && html`<div class="col"><b>Khách thanh toán bằng</b>
      <div class="chips">${PAYMENT_METHODS.map((m) => html`<button class=${'chip' + (method === m ? ' on' : '')} onClick=${() => setMethod(m)}>${m}</button>`)}</div>
      <div class="small muted">Xác nhận sẽ tạo hóa đơn, trừ kho và tích điểm cho khách.</div></div>`}
    ${mode === 'cancel' && html`<input placeholder="Lý do hủy" value=${reason} onInput=${(e) => setReason(e.target.value)} />`}
    ${open && html`<div class="row"><div class="grow"></div>
      ${mode === '' && html`
        <button class="ghost" onClick=${() => setMode('cancel')}>Hủy đơn</button>
        ${r.status === 'PENDING' && html`<button class="soft" disabled=${busy} onClick=${async () => { if (await act(() => rpc('accept_reservation', { p_id: r.id }), 'Đã nhận đơn') !== undefined) { reload(); onChanged() } }}>Nhận đơn</button>`}
        <button onClick=${() => setMode('pay')}>Thanh toán</button>`}
      ${mode === 'pay' && html`<button class="ghost" onClick=${() => setMode('')}>Quay lại</button>
        <button disabled=${busy} onClick=${async () => { const oid = await act(() => rpc('complete_reservation', { p_id: r.id, p_payment_method: method }), 'Đã thanh toán, tạo hóa đơn'); if (oid) onPaid(oid) }}>Xác nhận thanh toán</button>`}
      ${mode === 'cancel' && html`<button class="ghost" onClick=${() => setMode('')}>Quay lại</button>
        <button disabled=${busy} onClick=${async () => { if (await act(() => rpc('cancel_reservation', { p_id: r.id, p_reason: reason }), 'Đã hủy đơn') !== undefined) { onChanged(); onClose() } }}>Hủy đơn</button>`}
    </div>`}
  </div><//>`
}
