// Mẫu HÓA ĐƠN BÁN HÀNG (khởi tạo từ máy tính tiền) để xem / in từ dữ liệu bảng einvoices.
// Bố cục theo mẫu hóa đơn điện tử thông dụng (người bán, người mua, bảng hàng, tiền bằng chữ, chữ ký, mã tra cứu).
// Đây là BẢN XEM của BeautyStore: hóa đơn chính thức (đã ký số, gửi thuế) là bản PDF của nhà cung cấp HĐĐT.
import { app } from './lib.js'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const money = (n) => (Number(n) || 0).toLocaleString('vi-VN')

// Đọc số tiền bằng chữ tiếng Việt: 1.250.000 -> "Một triệu hai trăm năm mươi nghìn đồng"
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
function readTriple(n, full) {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10, out = []
  if (full || h) out.push(DIGITS[h], 'trăm')
  if (t > 1) { out.push(DIGITS[t], 'mươi'); if (u === 1) out.push('mốt'); else if (u === 4) out.push('tư'); else if (u === 5) out.push('lăm'); else if (u) out.push(DIGITS[u]) }
  else if (t === 1) { out.push('mười'); if (u === 5) out.push('lăm'); else if (u) out.push(DIGITS[u]) }
  else if (u) { if (full || h) out.push('lẻ'); out.push(DIGITS[u]) }
  return out.join(' ')
}
export function moneyWords(value) {
  let n = Math.round(Math.abs(Number(value) || 0))
  if (!n) return 'Không đồng'
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'], groups = []
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000) }
  const parts = []
  for (let i = groups.length - 1; i >= 0; i--) {
    if (!groups[i]) continue
    parts.push(readTriple(groups[i], i < groups.length - 1) + (units[i] ? ' ' + units[i] : ''))
  }
  const s = parts.join(' ').replace(/\s+/g, ' ').trim() + ' đồng'
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const two = (n) => String(n).padStart(2, '0')

/** Dựng HTML hóa đơn. inv: dòng einvoices; cfg: einvoice_config (đã parse) */
export function einvoiceHtml(inv, cfg = {}) {
  const info = app.settings?.store_info || {}
  const seller = {
    name: cfg.seller?.name || ('HỘ KINH DOANH ' + (info.name || 'MỸ PHẨM LOAN PHƯƠNG')).toUpperCase(),
    tax_code: cfg.seller?.tax_code || info.taxCode || '',
    address: cfg.seller?.address || info.address || '',
    phone: cfg.seller?.phone || app.settings?.bill?.phone || ''
  }
  const b = inv.buyer || {}
  const test = inv.provider === 'thu' || !inv.invoice_no
  const d = new Date(inv.issued_at || inv.order_at || Date.now())
  const tpl = inv.template_code && inv.template_code !== 'THỬ' ? inv.template_code : (cfg.template_code || '2')
  const series = inv.series && inv.series !== 'THỬ' ? inv.series : (cfg.series || '')
  const items = inv.items || []
  const minRows = 6
  const rows = items.map((it, i) => `<tr><td class="c">${i + 1}</td><td>${esc(it.name)}</td><td class="c">${esc(it.unit)}</td>
    <td class="r">${money(it.quantity)}</td><td class="r">${money(it.price)}</td><td class="r">${money(it.amount)}</td></tr>`).join('')
    + Array.from({ length: Math.max(0, minRows - items.length) }, () => '<tr class="blank"><td></td><td></td><td></td><td></td><td></td><td></td></tr>').join('')
  const logo = location.origin + '/logo.webp'
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Hóa đơn ${esc(inv.invoice_no || inv.order_code)}</title>
<style>
  @page { size: A4; margin: 12mm }
  * { box-sizing: border-box }
  body { margin: 0; background: #e9e9ee; font: 13px/1.45 "Times New Roman", Times, serif; color: #1a1a1a }
  .page { position: relative; width: 210mm; min-height: 297mm; margin: 12px auto; padding: 14mm 14mm 12mm; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.15); overflow: hidden }
  .frame { border: 1.5px solid #1f4e8c; padding: 10px 14px 14px; min-height: 270mm; position: relative }
  .wm { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none }
  .wm img { width: 62%; opacity: .07 }
  .wm-test { position: absolute; top: 44%; left: 0; right: 0; text-align: center; transform: rotate(-24deg); font: bold 44px Arial, sans-serif; color: rgba(200,40,60,.18); letter-spacing: 2px; pointer-events: none }
  .head { display: grid; grid-template-columns: 90px 1fr 170px; gap: 10px; align-items: start }
  .head img { width: 86px; height: 86px; object-fit: contain }
  .title { text-align: center }
  .title h1 { margin: 2px 0 0; font-size: 22px; color: #c8283c; letter-spacing: .5px }
  .title .sub { font-style: italic; font-size: 12.5px }
  .title .date { margin-top: 6px; font-style: italic }
  .meta div { white-space: nowrap }
  .meta b { color: #c8283c }
  .cqt { text-align: center; margin: 4px 0 6px }
  hr { border: 0; border-top: 1px dashed #1f4e8c; margin: 8px 0 }
  .info div { margin: 2px 0 }
  .info .lb { display: inline-block; min-width: 150px }
  .seller-name { font-weight: bold; text-transform: uppercase; color: #1f4e8c }
  table { width: 100%; border-collapse: collapse; margin-top: 8px }
  th, td { border: 1px solid #555; padding: 4px 6px; vertical-align: top }
  th { background: #eef3fa; font-weight: bold; text-align: center }
  th small { display: block; font-weight: normal; font-style: italic }
  tr.idx td { text-align: center; font-style: italic; font-size: 11.5px; padding: 1px }
  tr.blank td { height: 22px }
  .c { text-align: center } .r { text-align: right; white-space: nowrap }
  .sum td { font-weight: bold }
  .words { margin: 8px 0 }
  .sign { display: grid; grid-template-columns: 1fr 1fr; text-align: center; margin-top: 14px }
  .sign i { display: block; font-size: 12px }
  .sigbox { margin: 10px auto 0; width: 230px; border: 1.5px solid #2e8b57; color: #2e8b57; padding: 6px; font-size: 12px; text-align: left }
  .sigbox.none { border-color: #aaa; color: #888; text-align: center }
  .foot { position: absolute; left: 14px; right: 14px; bottom: 10px; text-align: center; font-size: 12px }
  .foot .note { font-style: italic; color: #555 }
  .bar { width: 210mm; margin: 12px auto 0; display: flex; gap: 8px; justify-content: flex-end; font: 14px Arial, sans-serif }
  .bar button { padding: 8px 16px; border: 0; border-radius: 6px; background: #c8283c; color: #fff; font-weight: bold; cursor: pointer }
  .bar span { flex: 1; align-self: center; color: #555 }
  @media print { body { background: #fff } .bar { display: none } .page { margin: 0; box-shadow: none; padding: 0; width: auto; min-height: auto } .frame { min-height: 271mm } }
</style></head><body>
<div class="bar"><span>${test ? 'Bản xem HÓA ĐƠN THỬ — không có giá trị, không gửi cơ quan thuế.' : 'Bản xem của BeautyStore. Hóa đơn chính thức là bản PDF của nhà cung cấp hóa đơn điện tử.'}</span><button id="in">🖨️ In hóa đơn</button></div>
<div class="page"><div class="frame">
  <div class="wm"><img src="${logo}" alt=""></div>
  ${test ? '<div class="wm-test">HÓA ĐƠN THỬ – KHÔNG CÓ GIÁ TRỊ</div>' : ''}
  <div class="head">
    <img src="${logo}" alt="">
    <div class="title"><h1>HÓA ĐƠN BÁN HÀNG</h1><div class="sub">(KHỞI TẠO TỪ MÁY TÍNH TIỀN)</div>
      <div class="sub">Bản thể hiện của hóa đơn điện tử</div>
      <div class="date">Ngày ${two(d.getDate())} tháng ${two(d.getMonth() + 1)} năm ${d.getFullYear()}</div></div>
    <div class="meta"><div>Mẫu số - Ký hiệu: <b>${esc(tpl)}${esc(series)}</b></div><div>Số: <b>${esc(inv.invoice_no || '—')}</b></div>
      <div>Mã đơn: ${esc(inv.order_code)}</div></div>
  </div>
  <div class="cqt">Mã của cơ quan thuế: <b>${esc(test ? '(hóa đơn thử – không có)' : (inv.lookup_code || ''))}</b></div>
  <hr>
  <div class="info">
    <div class="seller-name">${esc(seller.name)}</div>
    <div><span class="lb">Mã số thuế:</span> <b>${esc(seller.tax_code)}</b></div>
    <div><span class="lb">Địa chỉ:</span> ${esc(seller.address)}</div>
    <div><span class="lb">Điện thoại:</span> ${esc(seller.phone)}</div>
  </div>
  <hr>
  <div class="info">
    <div><span class="lb">Họ tên người mua hàng:</span> ${esc(b.name && b.name !== 'Khách lẻ' ? b.name : '')}</div>
    <div><span class="lb">Tên đơn vị:</span> ${esc(b.tax_code ? b.name : '')}</div>
    <div><span class="lb">Mã số thuế:</span> ${esc(b.tax_code || '')}</div>
    <div><span class="lb">Địa chỉ:</span> ${esc(b.address || (!b.tax_code ? 'Bán cho người tiêu dùng' : ''))}</div>
    <div><span class="lb">Số điện thoại:</span> ${esc(b.phone || '')}</div>
    <div><span class="lb">Hình thức thanh toán:</span> ${esc(inv.payment_method || '')}</div>
  </div>
  <table>
    <thead><tr><th style="width:42px">STT</th><th>Tên hàng hóa, dịch vụ</th><th style="width:70px">Đơn vị tính</th><th style="width:70px">Số lượng</th><th style="width:105px">Đơn giá</th><th style="width:115px">Thành tiền</th></tr>
      <tr class="idx"><td>1</td><td>2</td><td>3</td><td>4</td><td>5</td><td>6 = 4 x 5</td></tr></thead>
    <tbody>${rows}
      <tr><td colspan="5" class="r">Cộng tiền hàng:</td><td class="r">${money(inv.subtotal)}</td></tr>
      <tr><td colspan="5" class="r">Chiết khấu thương mại:</td><td class="r">${money(inv.discount)}</td></tr>
      <tr class="sum"><td colspan="5" class="r">Tổng tiền thanh toán:</td><td class="r">${money(inv.total)}</td></tr></tbody>
  </table>
  <div class="words">Số tiền viết bằng chữ: <b><i>${esc(moneyWords(inv.total))}</i></b></div>
  <div class="sign">
    <div><b>Người mua hàng</b><i>(Ký, ghi rõ họ tên)</i></div>
    <div><b>Người bán hàng</b><i>(Ký, ghi rõ họ tên)</i>
      ${test ? '<div class="sigbox none">Hóa đơn thử<br>không có chữ ký số</div>'
        : `<div class="sigbox">Ký bởi: ${esc(seller.name)}<br>Ký ngày: ${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}</div>`}</div>
  </div>
  <div class="foot">
    <div>Mã tra cứu: <b>${esc(inv.lookup_code || '')}</b></div>
    <div class="note">(Cần kiểm tra, đối chiếu khi lập, giao, nhận hóa đơn)</div>
  </div>
</div></div></body></html>`
}

/** Mở hóa đơn trong cửa sổ mới (xem + nút In) */
export function openEInvoice(inv, cfg) {
  const w = window.open('', '_blank')
  if (!w) { alert('Trình duyệt chặn cửa sổ mới. Cho phép cửa sổ bật lên (pop-up) cho trang này rồi thử lại.'); return }
  w.document.open(); w.document.write(einvoiceHtml(inv, cfg)); w.document.close()
  // trang mới không chạy được script riêng (chính sách bảo mật) -> gắn nút In từ đây
  const btn = w.document.getElementById('in')
  if (btn) btn.addEventListener('click', () => w.print())
}
