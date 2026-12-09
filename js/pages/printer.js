// Máy in hóa đơn: cài máy in nhiệt (mạng Wi-Fi / LAN) cho điện thoại đang dùng
import { html, useState, useEffect, useRef, toast, app } from '../lib.js'
import { MODELS, isAndroid, isIos, validIp, savedPrinter, savePrinter, scanPrinters, printRows } from '../printer.js'

const DRAFT = 'lp_may_in_nhap'   // giữ nội dung đang nhập khi chuyển sang app quét IP
const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT)) } catch { return null } }

export function Printer({ params }) {
  const [saved, setSaved] = useState(savedPrinter())
  const [p, setP] = useState(() => readDraft() || savedPrinter() || { model: 'zy307', ip: '', name: '' })
  const set = (k, v) => setP((old) => ({ ...old, [k]: v }))
  const scanning = useRef(false)
  const needApp = params[0] === 'app'
  useEffect(() => { sessionStorage.setItem(DRAFT, JSON.stringify(p)) }, [p])

  // Quét xong, app phụ sao chép IP rồi đóng lại: web tự dán vào ô Địa chỉ IP
  useEffect(() => {
    const back = async () => {
      if (!scanning.current || document.visibilityState !== 'visible' || !document.hasFocus()) return
      scanning.current = false
      let ip = ''
      try { ip = (await navigator.clipboard.readText()).trim() } catch { /* không cho đọc bộ nhớ tạm */ }
      if (validIp(ip)) { set('ip', ip); toast('Đã điền IP máy in: ' + ip) }
      else toast('Nếu đã tìm thấy máy in: chạm giữ ô Địa chỉ IP rồi bấm Dán')
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [])

  const clean = () => {
    const ip = p.ip.trim()
    if (!validIp(ip)) { toast('Địa chỉ IP chưa đúng. VD: 192.168.1.100', true); return null }
    return { model: p.model, ip, name: p.name.trim() || MODELS.find((m) => m[0] === p.model)[1] }
  }
  const save = () => { const c = clean(); if (c) { savePrinter(c); setSaved(c); setP(c); toast('Đã lưu máy in. Nút In hóa đơn sẽ in thẳng ra máy này.') } }
  const test = () => {
    const c = clean()
    if (c) printRows([{ c: app.settings.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG', b: 1, s: 32 }, { hr: 1 },
      { c: 'KẾT NỐI MÁY IN THÀNH CÔNG', b: 1 }, { l: 'Máy in', r: c.name }, { l: 'Địa chỉ IP', r: c.ip }, { hr: 1 }, { c: 'Tiếng Việt: ăâđêôơư ẤẬẾỘỮ', i: 1 }], c).catch((e) => toast(e.message, true))
  }
  const remove = () => { savePrinter(null); setSaved(null); setP({ model: 'zy307', ip: '', name: '' }); toast('Đã xóa máy in khỏi máy này') }

  if (!isAndroid()) return html`<div class="col" style="max-width:560px"><h1>Máy in hóa đơn</h1>
    <div class="card col">${isIos() ? html`<b>iPhone chưa in thẳng ra máy in này được</b>
      <div class="muted">Hãy in từ điện thoại Android hoặc máy tính. Trên iPhone, nút <b>In hóa đơn</b> chỉ in được ra máy in có AirPrint.</div>`
      : html`<b>Máy tính: in qua driver của Windows</b>
      <div class="muted">Cài driver máy in, đặt làm máy in mặc định, rồi bấm <b>In hóa đơn</b> như bình thường. Trang này dùng để cài máy in trên điện thoại Android.</div>`}</div></div>`

  return html`<div class="col mi" style="max-width:560px">
    <div class="row mi-head"><h1 class="grow" style="margin:0">${saved ? 'Máy in hóa đơn' : 'Thêm máy in'}</h1><button class="mi-link" onClick=${save}>Lưu</button></div>
    ${needApp && html`<div class="alert warn text">Điện thoại này chưa có app <b>LP Máy in</b>. Tải và cài app ở cuối trang rồi bấm lại.</div>`}
    ${saved && html`<div class="alert ok small text">Đang dùng: <b>${saved.name}</b> • ${saved.ip}</div>`}
    <div class="card col">
      <label class="mi-f"><span>Dòng máy in</span><select value=${p.model} onChange=${(e) => set('model', e.target.value)}>${MODELS.map((m) => html`<option value=${m[0]}>${m[1]}</option>`)}</select></label>
      <div class="mi-f"><label class="grow"><span>Địa chỉ IP</span><input inputmode="decimal" autocomplete="off" placeholder="192.168.1.100" value=${p.ip} onInput=${(e) => set('ip', e.target.value.replace(/,/g, '.'))} /></label>
        <button type="button" class="mi-link" onClick=${() => { scanning.current = true; scanPrinters() }}>Quét IP</button></div>
      <label class="mi-f"><span>Tên máy in</span><input placeholder="VD: Máy in quầy thu ngân" value=${p.name} onInput=${(e) => set('name', e.target.value)} /></label>
      <button class="soft big" onClick=${test}>🖨️ Kiểm tra kết nối</button>
    </div>
    ${saved && html`<button class="ghost" onClick=${remove}>Xóa máy in này</button>`}
    <div class="card col small"><b>Cài app LP Máy in (chỉ một lần trên mỗi điện thoại)</b>
      <div class="muted">App nhỏ này gửi hóa đơn từ web tới máy in. Tải về, mở file và bấm Cài đặt. Nếu điện thoại hỏi, cho phép Chrome cài ứng dụng.</div>
      <a class="mi-dl" href="lp-may-in.apk" download>⬇️ Tải app LP Máy in</a>
      <div class="muted">Máy in cần cắm dây mạng vào modem, và điện thoại dùng cùng Wi-Fi đó.</div></div>
  </div>`
}
