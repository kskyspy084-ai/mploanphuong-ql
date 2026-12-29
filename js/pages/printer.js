// Máy in hóa đơn: cài máy in nhiệt (mạng Wi-Fi / LAN) cho điện thoại Android hoặc máy tính đang dùng
import { html, useState, useEffect, useRef, toast, app } from '../lib.js'
import { MODELS, isAndroid, isIos, validIp, savedPrinter, savePrinter, scanPrinters, printRows, bridgeOk, bridgeScan, downloadBridgeInstaller } from '../printer.js'

const DRAFT = 'lp_may_in_nhap'   // giữ nội dung đang nhập khi chuyển sang app quét IP
const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT)) } catch { return null } }

export function Printer({ params }) {
  const [saved, setSaved] = useState(savedPrinter())
  const [p, setP] = useState(() => readDraft() || savedPrinter() || { model: 'zy307', ip: '', name: '' })
  const set = (k, v) => setP((old) => ({ ...old, [k]: v }))
  const scanning = useRef(false)
  const needApp = params[0] === 'app'
  const pc = !isAndroid() && !isIos()
  const [bridge, setBridge] = useState(pc ? 'dang-kiem' : null)      // 'dang-kiem' | 'chay' | 'chua'
  const [found, setFound] = useState(null)                           // IP tìm được (máy tính)
  const [finding, setFinding] = useState(false)
  const checkBridge = () => { setBridge('dang-kiem'); bridgeOk().then((ok) => setBridge(ok ? 'chay' : 'chua')) }
  useEffect(() => { if (pc) checkBridge() }, [])
  async function findPc() {
    setFinding(true); setFound(null)
    try {
      const ips = await bridgeScan()
      setFound(ips); setBridge('chay')
      if (ips.length === 1) { set('ip', ips[0]); toast('Đã tìm thấy máy in: ' + ips[0]) }
      else if (!ips.length) toast('Không thấy máy in nào trong mạng. Kiểm tra máy in đã bật và cắm dây mạng.', true)
    } catch (e) { toast(e.message, true); setBridge('chua') }
    setFinding(false)
  }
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
      { c: 'KẾT NỐI MÁY IN THÀNH CÔNG', b: 1 }, { l: 'Máy in', r: c.name }, { l: 'Địa chỉ IP', r: c.ip }, { hr: 1 }, { c: 'Tiếng Việt: ăâđêôơư ẤẬẾỘỮ', i: 1 }], c)
      .then(() => { if (pc) toast('Đã gửi lệnh in thử tới ' + c.ip) }, (e) => toast(e.message, true))
  }
  const remove = () => { savePrinter(null); setSaved(null); setP({ model: 'zy307', ip: '', name: '' }); toast('Đã xóa máy in khỏi máy này') }

  if (isIos()) return html`<div class="col" style="max-width:560px"><h1>Máy in hóa đơn</h1>
    <div class="card col"><b>iPhone chưa in thẳng ra máy in này được</b>
      <div class="muted">Hãy in từ điện thoại Android hoặc máy tính. Trên iPhone, nút <b>In hóa đơn</b> chỉ in được ra máy in có AirPrint.</div></div></div>`

  return html`<div class="col mi" style="max-width:560px">
    <div class="row mi-head"><h1 class="grow" style="margin:0">${saved ? 'Máy in hóa đơn' : 'Thêm máy in'}</h1><button class="mi-link" onClick=${save}>Lưu</button></div>
    ${pc && html`<div class=${'card col small' + (bridge === 'chua' ? ' alert warn' : '')}>
      <div class="row"><b class="grow">Cầu nối máy in trên máy tính này</b>
        <span class=${bridge === 'chay' ? 'ok bold' : bridge === 'chua' ? 'bad bold' : 'muted'}>${bridge === 'chay' ? '● Đang chạy' : bridge === 'chua' ? '● Chưa chạy' : 'Đang kiểm tra...'}</span>
        <button class="ghost sm" onClick=${checkBridge}>Kiểm tra lại</button></div>
      <div class="muted">Máy tính in thẳng ra máy in mạng LAN (vd. KPOS ZY307) qua chương trình nhỏ "Cầu nối máy in", không cần driver Windows.
        Cài một lần: tải file, mở file (nếu Windows hỏi thì bấm <b>Thêm thông tin › Vẫn chạy</b>). Chương trình chạy ẩn, tự mở cùng Windows, biểu tượng máy in màu hồng ở góc phải thanh tác vụ.</div>
      ${bridge === 'chua' && html`<div class="muted">Đã cài mà vẫn báo chưa chạy: khi trình duyệt hỏi <b>"cho phép truy cập thiết bị trong mạng nội bộ"</b> thì bấm Cho phép, rồi bấm Kiểm tra lại.</div>`}
      <div class="row"><button onClick=${() => downloadBridgeInstaller().catch((e) => toast(e.message, true))}>⬇️ Tải file cài Cầu nối máy in</button>
        <a class="small" href="tai/go-cau-noi-may-in.cmd" download="go-cau-noi-may-in.cmd">Tải file gỡ chương trình</a></div>
    </div>`}
    ${needApp && html`<div class="alert warn text">Điện thoại này chưa có app <b>LP Máy in</b>. Tải và cài app ở cuối trang rồi bấm lại.</div>`}
    ${saved && html`<div class="alert ok small text">Đang dùng: <b>${saved.name}</b> • ${saved.ip}</div>`}
    <div class="card col">
      <label class="mi-f"><span>Dòng máy in</span><select value=${p.model} onChange=${(e) => set('model', e.target.value)}>${MODELS.map((m) => html`<option value=${m[0]}>${m[1]}</option>`)}</select></label>
      <div class="mi-f"><label class="grow"><span>Địa chỉ IP</span><input inputmode="decimal" autocomplete="off" placeholder="192.168.1.100" value=${p.ip} onInput=${(e) => set('ip', e.target.value.replace(/,/g, '.'))} /></label>
        ${pc ? html`<button type="button" class="mi-link" disabled=${finding} onClick=${findPc}>${finding ? 'Đang tìm...' : 'Tìm máy in'}</button>`
          : html`<button type="button" class="mi-link" onClick=${() => { scanning.current = true; scanPrinters() }}>Quét IP</button>`}</div>
      ${found?.length > 1 && html`<div class="chips">${found.map((ip) => html`<button type="button" class=${'chip' + (p.ip === ip ? ' on' : '')} onClick=${() => set('ip', ip)}>${ip}</button>`)}</div>`}
      <label class="mi-f"><span>Tên máy in</span><input placeholder="VD: Máy in quầy thu ngân" value=${p.name} onInput=${(e) => set('name', e.target.value)} /></label>
      <button class="soft big" onClick=${test}>🖨️ Kiểm tra kết nối</button>
    </div>
    ${saved && html`<button class="ghost" onClick=${remove}>Xóa máy in này</button>`}
    ${!pc && html`<div class="card col small"><b>Cài app LP Máy in (chỉ một lần trên mỗi điện thoại)</b>
      <div class="muted">App nhỏ này gửi hóa đơn từ web tới máy in. Tải về, mở file và bấm Cài đặt. Nếu điện thoại hỏi, cho phép Chrome cài ứng dụng.</div>
      <a class="mi-dl" href="lp-may-in.apk" download="lp-may-in.apk">⬇️ Tải app LP Máy in</a>
      <div class="muted">Máy in cần cắm dây mạng vào modem, và điện thoại dùng cùng Wi-Fi đó.</div></div>`}
    ${pc && html`<div class="small muted">Máy in cần cắm dây mạng vào cùng modem với máy tính này.</div>`}
  </div>`
}
