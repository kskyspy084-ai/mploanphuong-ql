// Mã QR web khách (mploanphuong-kh.netlify.app): dùng ở Cài đặt (in dán quầy) và nút "App Khách" ở trang Bán hàng
import { html, Modal, toast } from './lib.js'
import qrcode from './vendor/qrcode.js'

// ?cai=1: khách quét xong thấy ngay màn chào có nút "Cài đặt" (cài app ra màn hình chính + bật thông báo)
export const KHACH_URL = 'https://mploanphuong-kh.netlify.app/?cai=1'
export function qrMatrix(text) { const qr = qrcode(0, 'M'); qr.addData(text); qr.make(); return qr }
export const qrSvg = (text = KHACH_URL, cellSize = 6) => qrMatrix(text).createSvgTag({ cellSize, margin: 12, scalable: true })

/** Hộp hiện mã QR to để khách quét ngay tại quầy */
export function KhachQrModal({ onClose }) {
  return html`<${Modal} title="📱 App Khách" onClose=${onClose}>
    <div class="col" style="align-items:center;gap:12px;text-align:center">
      <div style="width:min(300px,70vw);aspect-ratio:1;background:#fff;border-radius:16px;padding:6px" dangerouslySetInnerHTML=${{ __html: qrSvg() }}></div>
      <div><b>Mời khách quét mã bằng camera điện thoại</b></div>
      <div class="small muted">Mở web khách, bấm "Cài đặt" để cài app ra màn hình chính. Khách xem hàng, tích điểm, nhận ưu đãi và nhắn tin với shop.</div>
      <div class="small" style="word-break:break-all">${KHACH_URL.replace('/?cai=1', '')}</div>
      <div class="row" style="gap:8px;justify-content:center">
        <button class="ghost" onClick=${() => navigator.clipboard?.writeText(KHACH_URL).then(() => toast('Đã chép đường dẫn'))}>Chép link</button>
        <button onClick=${onClose}>Đóng</button>
      </div>
    </div>
  <//>`
}
