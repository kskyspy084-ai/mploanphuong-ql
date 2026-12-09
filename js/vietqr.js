// Mã QR chuyển khoản chuẩn VietQR (NAPAS 247, theo EMVCo): app ngân hàng của khách quét là tự điền ngân hàng, số tài khoản,
// số tiền và nội dung. Tạo ngay trên máy, không gửi dữ liệu ra ngoài.
import { html, Modal, vnd, toast } from './lib.js'
import { qrMatrix } from './khach-qr.js'

// Mã ngân hàng (BIN) của NAPAS, tra theo tên ngân hàng khai báo ở Cài đặt › Tài khoản ngân hàng
const BINS = [
  [/vib|quoc te/, '970441'], [/techcom|tcb/, '970407'], [/vietin|ctg/, '970415'], [/vpbank|vp bank|viet nam thinh vuong/, '970432'],
  [/vietcom|vcb|ngoai thuong/, '970436'], [/bidv|dau tu/, '970418'], [/\bmb\b|mbbank|mb bank|quan doi/, '970422'], [/acb|a chau/, '970416'],
  [/agri|nong nghiep/, '970405'], [/sacom|stb/, '970403'], [/tpbank|tp bank|tien phong/, '970423'], [/hdbank|hd bank/, '970437'],
  [/shb|sai gon ha noi/, '970443'], [/ocb|phuong dong/, '970448'], [/msb|hang hai/, '970426'], [/seabank|sea bank|dong nam a/, '970440'],
  [/exim/, '970431'], [/lpbank|lienviet|loc phat/, '970449'], [/nam a|namabank/, '970428'], [/bac a|bacabank/, '970409'],
  [/abbank|an binh/, '970425'], [/viet a|vietabank/, '970427'], [/bao viet|baoviet/, '970438'], [/pvcom/, '970412'],
  [/kienlong|kien long/, '970452'], [/vietbank/, '970433'], [/ncb|quoc dan/, '970419'], [/saigonbank|sai gon cong thuong/, '970400'],
  [/pgbank|pg bank/, '970430'], [/gpbank/, '970408'], [/\bscb\b|sai gon\b/, '970429'], [/shinhan/, '970424'], [/woori/, '970457'],
  [/cake/, '546034'], [/ubank/, '546035'], [/timo/, '963388'], [/cimb/, '422589'], [/uob/, '970458'], [/public bank/, '970439'], [/hong leong/, '970442']
]
const plain = (s) => String(s || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '')
/** Mã BIN của ngân hàng; tài khoản có trường bin riêng thì dùng trường đó */
export function bankBin(b) {
  if (/^\d{6}$/.test(String(b?.bin || ''))) return String(b.bin)
  const n = plain(b?.bank)
  return (BINS.find(([re]) => re.test(n)) || [])[1] || null
}

/** Nội dung chuyển khoản: bỏ dấu, chỉ giữ chữ, số, khoảng trắng (ngân hàng nào cũng nhận), tối đa 25 ký tự */
export const cleanContent = (s) => String(s || '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 25)

const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v
export function crc16(s) {      // CRC-16/CCITT-FALSE
  let c = 0xffff
  for (let i = 0; i < s.length; i++) {
    c ^= s.charCodeAt(i) << 8
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff
  }
  return c.toString(16).toUpperCase().padStart(4, '0')
}
/** Chuỗi VietQR. amount = 0: mã tĩnh, khách tự nhập số tiền */
export function vietQrPayload({ bin, account, amount, content }) {
  const acc = String(account || '').replace(/\s/g, '')
  const money = Math.round(Number(amount) || 0)
  const info = cleanContent(content)
  let s = tlv('00', '01') + tlv('01', money > 0 ? '12' : '11')
    + tlv('38', tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', acc)) + tlv('02', 'QRIBFTTA'))
    + tlv('53', '704') + (money > 0 ? tlv('54', String(money)) : '') + tlv('58', 'VN')
    + (info ? tlv('62', tlv('08', info)) : '')
  s += '6304'
  return s + crc16(s)
}

/** Hộp mã QR chuyển khoản cho khách quét */
export function BankQrModal({ bank, amount, content, onClose }) {
  const bin = bankBin(bank)
  const info = cleanContent(content)
  const svg = bin ? qrMatrix(vietQrPayload({ bin, account: bank.number, amount, content: info })).createSvgTag({ cellSize: 6, margin: 10, scalable: true }) : ''
  const copy = (t, msg) => navigator.clipboard?.writeText(t).then(() => toast(msg))
  return html`<${Modal} title="Quét mã để chuyển khoản" onClose=${onClose}>
    ${!bin ? html`<div class="alert bad">Chưa nhận ra mã ngân hàng của "${bank?.bank}". Sửa tên ngân hàng ở Cài đặt › Tài khoản ngân hàng (VD: Vietcombank, MB, ACB...).</div>`
    : html`<div class="col" style="align-items:center;gap:10px;text-align:center">
      <div style="width:min(300px,70vw);aspect-ratio:1;background:#fff;border-radius:16px;padding:6px" dangerouslySetInnerHTML=${{ __html: svg }}></div>
      <div style="font-size:26px;font-weight:800">${amount > 0 ? vnd(amount) : 'Khách tự nhập số tiền'}</div>
      <div><b>${bank.bank}</b> • ${bank.number}${bank.name ? html`<div class="small muted">${bank.name}</div>` : ''}</div>
      ${info && html`<div class="small">Nội dung: <b>${info}</b></div>`}
      <div class="small muted">Khách mở app ngân hàng bất kỳ, chọn quét QR: số tiền và nội dung đã điền sẵn. <b>Kiểm tra tiền đã vào tài khoản</b> rồi mới bấm Thanh toán.</div>
      <div class="row" style="gap:8px;justify-content:center;flex-wrap:wrap">
        <button class="ghost" onClick=${() => copy(bank.number, 'Đã chép số tài khoản')}>Chép số TK</button>
        ${info && html`<button class="ghost" onClick=${() => copy(info, 'Đã chép nội dung')}>Chép nội dung</button>`}
        <button onClick=${onClose}>Đóng</button>
      </div>
    </div>`}
  <//>`
}
