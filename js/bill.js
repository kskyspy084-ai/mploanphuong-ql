// Hóa đơn: xem, in khổ 80mm (máy in nhiệt / Lưu PDF), gửi nội dung
import { html, useState, useAsync, q, rpc, sb, can, vnd, num, fmtDateTime, app, Modal, Loading, pointMoney, toast, isAdmin } from './lib.js'
import { canDirect, isAndroid, savedPrinter, printRows } from './printer.js'

function mergeLines(items) {
  const map = new Map()
  for (const it of items) {
    const k = it.product_id + ':' + it.unit_price
    const cur = map.get(k)
    if (cur) cur.quantity += it.quantity
    else map.set(k, { name: it.product_name, quantity: it.quantity, price: it.unit_price })
  }
  return [...map.values()]
}

export function billText(o, items) {
  const s = app.settings
  const lines = mergeLines(items).map((l) => `${l.name}\n  ${l.quantity} x ${vnd(l.price)} = ${vnd(l.quantity * l.price)}`).join('\n')
  return [
    `${(s.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG').toUpperCase()} - HÓA ĐƠN BÁN HÀNG`,
    `Mã HĐ: ${o.code}`, `Ngày: ${fmtDateTime(o.created_at)}`, '--------------------------------', lines, '--------------------------------',
    o.discount > 0 ? `Giảm giá: -${vnd(o.discount)}` : null,
    o.points_used > 0 ? `Dùng điểm: -${vnd(pointMoney(o))}` : null,
    `TỔNG THANH TOÁN: ${vnd(o.total)}`, `Hình thức: ${o.payment_method}`,
    o.points_earned > 0 ? `Điểm tích lũy: +${o.points_earned}` : null,
    o.status === 'CANCELLED' ? '*** ĐƠN HÀNG ĐÃ HỦY ***' : null,
    s.bill?.footer || 'Cảm ơn quý khách và hẹn gặp lại!'
  ].filter(Boolean).join('\n')
}

export function Bill({ order: o, items }) {
  const s = app.settings
  const info = s.store_info || {}
  return html`<div class="bill print-area">
    <div class="c b" style="font-size:16px">${info.name || 'MỸ PHẨM LOAN PHƯƠNG'}</div>
    ${info.address && html`<div class="c">${info.address}</div>`}
    ${s.bill?.phone && html`<div class="c">ĐT: ${s.bill.phone}</div>`}
    ${info.taxCode && html`<div class="c">MST: ${info.taxCode}</div>`}
    <hr />
    <div class="c b" style="font-size:14px">HÓA ĐƠN BÁN HÀNG</div>
    <div class="r"><span>Số: ${o.code}</span><span>${fmtDateTime(o.created_at)}</span></div>
    <div>Thu ngân: ${o.user_name}</div>
    <div>Khách hàng: ${o.customer_phone ? `${o.customer_name} - ${o.customer_phone}` : o.customer_name}</div>
    <hr />
    ${mergeLines(items).map((l) => html`<div><div class="b">${l.name}</div>
      <div class="r"><span>  ${l.quantity} x ${num(l.price)}</span><span>${num(l.quantity * l.price)}</span></div></div>`)}
    <hr />
    <div class="r"><span>Tạm tính</span><span>${num(o.subtotal)}</span></div>
    ${o.discount > 0 && html`<div class="r"><span>Giảm giá</span><span>-${num(o.discount)}</span></div>`}
    ${o.points_used > 0 && html`<div class="r"><span>Dùng ${o.points_used} điểm</span><span>-${num(pointMoney(o))}</span></div>`}
    <div class="r b" style="font-size:15px"><span>TỔNG CỘNG</span><span>${vnd(o.total)}</span></div>
    <div class="r"><span>Thanh toán</span><span>${o.payment_method}</span></div>
    ${o.payment_method === 'Tiền mặt' && o.amount_paid > o.total && html`
      <div class="r"><span>Khách đưa</span><span>${num(o.amount_paid)}</span></div>
      <div class="r"><span>Tiền thừa</span><span>${num(o.amount_paid - o.total)}</span></div>`}
    ${o.points_earned > 0 && html`<div class="r"><span>Điểm tích lũy</span><span>+${o.points_earned}</span></div>`}
    ${o.status === 'CANCELLED' && html`<div class="c b" style="margin-top:6px">*** HÓA ĐƠN ĐÃ HỦY ***</div>`}
    <hr />
    <div class="c"><i>${s.bill?.footer || 'Cảm ơn quý khách và hẹn gặp lại!'}</i></div>
  </div>`
}

/** Nội dung hóa đơn cho máy in nhiệt nối mạng (in từ điện thoại), giống mẫu Bill ở trên */
export function billRows(o, items) {
  const s = app.settings, info = s.store_info || {}
  return [
    { c: info.name || 'MỸ PHẨM LOAN PHƯƠNG', b: 1, s: 34 },
    info.address && { c: info.address }, s.bill?.phone && { c: 'ĐT: ' + s.bill.phone }, info.taxCode && { c: 'MST: ' + info.taxCode },
    { hr: 1 }, { c: 'HÓA ĐƠN BÁN HÀNG', b: 1, s: 29 },
    { l: 'Số: ' + o.code, r: fmtDateTime(o.created_at), s: 23 },
    { l: 'Thu ngân: ' + o.user_name }, { l: 'Khách hàng: ' + (o.customer_phone ? `${o.customer_name} - ${o.customer_phone}` : o.customer_name) },
    { hr: 1 }, ...mergeLines(items).flatMap((l) => [{ l: l.name, b: 1 }, { l: `${l.quantity} x ${num(l.price)}`, r: num(l.quantity * l.price) }]),
    { hr: 1 }, { l: 'Tạm tính', r: num(o.subtotal) },
    o.discount > 0 && { l: 'Giảm giá', r: '-' + num(o.discount) },
    o.points_used > 0 && { l: `Dùng ${o.points_used} điểm`, r: '-' + num(pointMoney(o)) },
    { l: 'TỔNG CỘNG', r: vnd(o.total), b: 1, s: 32 }, { l: 'Thanh toán', r: o.payment_method },
    ...(o.payment_method === 'Tiền mặt' && o.amount_paid > o.total ? [{ l: 'Khách đưa', r: num(o.amount_paid) }, { l: 'Tiền thừa', r: num(o.amount_paid - o.total) }] : []),
    o.points_earned > 0 && { l: 'Điểm tích lũy', r: '+' + o.points_earned },
    o.status === 'CANCELLED' && { c: '*** HÓA ĐƠN ĐÃ HỦY ***', b: 1 },
    { hr: 1 }, { c: s.bill?.footer || 'Cảm ơn quý khách và hẹn gặp lại!', i: 1 }
  ].filter(Boolean)
}

/** In hóa đơn ra máy in nhiệt 80mm: tách hóa đơn khỏi hộp thoại (không bị cắt khi dài) và đặt khổ giấy dài đúng bằng hóa đơn */
export function printBill() {
  const bill = document.querySelector('.bill.print-area')
  if (!bill) return
  document.querySelectorAll('.print-only').forEach((el) => el.remove())
  const box = document.createElement('div')
  const copy = bill.cloneNode(true)
  const page = document.createElement('style')
  box.className = 'print-only'
  copy.classList.remove('print-area')
  box.append(copy, page)
  document.body.append(box)
  // giấy luôn cao hơn rộng, nếu không máy in sẽ xoay ngang hóa đơn
  const height = Math.max(90, Math.ceil(box.offsetHeight * 25.4 / 96) + 6)
  page.textContent = `@page { size: 80mm ${height}mm; margin: 0; }`
  document.body.classList.add('printing-bill')
  window.addEventListener('afterprint', () => setTimeout(() => {
    box.remove()
    if (!document.querySelector('.print-only')) document.body.classList.remove('printing-bill')
  }, 1000), { once: true })
  window.print()
}

/** Hộp thoại hóa đơn: in, sao chép nội dung, chia sẻ (điện thoại / máy tính bảng) */
export function BillModal({ orderId, justPaid, onClose }) {
  const { data, loading } = useAsync(async () => {
    const [orders, items] = await Promise.all([
      q(sb.from('orders').select('*').eq('id', orderId)),
      q(sb.from('order_items').select('*').eq('order_id', orderId).order('id'))
    ])
    return { order: orders[0], items }
  }, [orderId])
  const [copy, setCopy] = useState('')   // '' | 'saving' | 'done'
  const canCopy = justPaid && isAdmin() && data?.order?.status === 'COMPLETED' && ['Chuyển khoản', 'Tiền mặt'].includes(data.order.payment_method)

  // Lưu bản sao hóa đơn vào mục Xuất HĐ (hóa đơn đã có bản sao thì máy chủ bỏ qua, không tạo trùng)
  async function saveCopy() {
    setCopy('saving')
    try {
      const count = await rpc('archive_kiotviet_transfer_copies_by_ids', { p_order_ids: [orderId] })
      setCopy('done')
      toast(count ? 'Đã đưa hóa đơn vào mục Xuất HĐ' : 'Hóa đơn này đã có sẵn trong mục Xuất HĐ')
    } catch (e) { setCopy(''); toast(e.message || 'Không thể tạo bản sao lưu', true) }
  }

  // Android / máy tính đã cài máy in: in thẳng qua mạng (app LP Máy in / Cầu nối máy in). Còn lại: hộp thoại in của trình duyệt.
  // Máy tính mà cầu nối chưa chạy thì báo lỗi rồi mở hộp thoại in của trình duyệt, để vẫn in được.
  const printer = canDirect() ? savedPrinter() : null
  const print = () => printer ? printRows(billRows(data.order, data.items), printer).catch((e) => { toast(e.message || 'Không in được', true); if (!isAndroid()) printBill() }) : printBill()

  async function share() {
    const text = billText(data.order, data.items)
    if (navigator.share) {
      try { await navigator.share({ title: 'Hóa đơn ' + data.order.code, text }) } catch { /* người dùng hủy */ }
    } else {
      await navigator.clipboard.writeText(text)
      toast('Đã sao chép nội dung hóa đơn, dán vào Zalo / Messenger để gửi khách')
    }
  }

  return html`<${Modal} title=${justPaid ? '✅ Thanh toán thành công' : 'Hóa đơn'} onClose=${onClose}>
    ${loading || !data?.order ? html`<${Loading} />` : html`
      ${justPaid && html`<div class="center" style="margin-bottom:10px"><div class="total">${vnd(data.order.total)}</div>
        ${data.order.payment_method === 'Tiền mặt' && data.order.amount_paid > data.order.total &&
          html`<div class="bold">Tiền thừa trả khách: ${vnd(data.order.amount_paid - data.order.total)}</div>`}</div>`}
      <div style="background:#f3f3f3;padding:12px;border-radius:12px;max-height:50vh;overflow:auto"><${Bill} order=${data.order} items=${data.items} /></div>
      <div class="row" style="margin-top:14px">
        <button onClick=${print}>🖨️ In hóa đơn</button>
        <button class="soft" onClick=${share}>📤 Gửi cho khách</button>
        ${canCopy && html`<button class="soft" disabled=${copy !== ''} onClick=${saveCopy}>${copy === 'done' ? '✅ Đã vào Xuất HĐ' : copy === 'saving' ? 'Đang tạo bản sao…' : '🗂️ Tạo bản sao lưu'}</button>`}
        <div class="grow"></div>
        <button class="ghost" onClick=${onClose}>${justPaid ? 'Xong, bán đơn tiếp' : 'Đóng'}</button>
      </div>
      <div class="muted small" style="margin-top:8px">${printer ? html`In ra: <b>${printer.name}</b> (${printer.ip}). <a href="#/printer">Đổi máy in</a>`
        : isAndroid() ? html`Chưa cài máy in cho điện thoại này. <a href="#/printer">Cài máy in</a>`
          : 'In: chọn máy in nhiệt 80mm hoặc "Lưu dưới dạng PDF" để gửi file cho khách.'}</div>`}
  <//>`
}
