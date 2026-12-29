// In thẳng ra máy in nhiệt trong mạng Wi-Fi / LAN, không qua driver.
// Trình duyệt không được nối trực tiếp tới máy in, nên web vẽ hóa đơn thành lệnh in rồi chuyển cho chương trình phụ gửi đi:
//  - điện thoại Android: app "LP Máy in";
//  - máy tính Windows: "Cầu nối máy in" (tai/cau-noi-may-in.ps1) chạy ẩn, nhận lệnh ở http://127.0.0.1:17890.
export const MODELS = [
  ['zy307', 'KPOS ZY307 (80mm)', 576],
  ['t80', 'Máy in nhiệt khác, khổ 80mm', 576],
  ['t58', 'Máy in nhiệt khác, khổ 58mm', 384]
]
export const isAndroid = () => /Android/i.test(navigator.userAgent)
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isPc = () => !isAndroid() && !isIos()
/** Máy này in thẳng được không (Android: app LP Máy in, máy tính: Cầu nối máy in) */
export const canDirect = () => !isIos()

// ---------- Cầu nối máy in trên máy tính ----------
const BRIDGE = 'http://127.0.0.1:17890'
async function bridge(path, init = {}, ms = 4000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms)
  try {
    const r = await fetch(BRIDGE + path, { ...init, signal: ac.signal, cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || j.ok === false) throw new Error(j.error || 'Cầu nối máy in báo lỗi')
    return j
  } catch (e) {
    if (e.name === 'AbortError' || e instanceof TypeError) throw new Error('Chưa kết nối được Cầu nối máy in trên máy tính này. Vào mục Máy in hóa đơn để cài, hoặc cho phép trang truy cập thiết bị trong mạng nội bộ khi trình duyệt hỏi.')
    throw e
  } finally { clearTimeout(t) }
}
/** Cầu nối có đang chạy không (true/false) */
export const bridgeOk = () => bridge('/ping', {}, 1500).then(() => true, () => false)
/**
 * Tải file cài Cầu nối máy in: file .cmd chứa luôn chương trình (tai/cau-noi-may-in.ps1) ở cuối file,
 * nên cài không cần tải gì thêm từ mạng. Phần lệnh cmd chỉ có chữ không dấu; cmd dừng ở "exit /b" nên không đọc phần chương trình.
 */
export async function downloadBridgeInstaller() {
  const r = await fetch('tai/cau-noi-may-in.ps1', { cache: 'no-store' })
  if (!r.ok) throw new Error('Không tải được chương trình Cầu nối máy in')
  const ps1 = (await r.text()).replace(/^\uFEFF/, '')
  const MARK = '::CAU-NOI-MAY-IN-PS1::'
  const extract = `$t = [IO.File]::ReadAllText($env:SELF, [Text.Encoding]::UTF8); $i = $t.LastIndexOf('::CAU-NOI-' + 'MAY-IN-PS1::'); ` +
    `[IO.File]::WriteAllText($env:LOCALAPPDATA + '\\BeautyStore\\cau-noi-may-in.ps1', $t.Substring($i + ${MARK.length}).TrimStart(), (New-Object Text.UTF8Encoding $true))`
  const kill = `powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='powershell.exe'\\" | Where-Object { $_.CommandLine -like '*cau-noi-may-in.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"`
  const run = 'powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File'
  const cmd = [
    '@echo off',
    'rem Cai "Cau noi may in" (BeautyStore): web quan ly tren may tinh in thang ra may in nhiet trong mang LAN (vd. KPOS ZY307).',
    'rem Chuong trinh nho chay an, tu mo cung Windows, chi nhan lenh tu web quan ly cua shop. Chuong trinh nam o cuoi file nay.',
    'set "SELF=%~f0"',
    'set "BS=%LOCALAPPDATA%\\BeautyStore"',
    'if not exist "%BS%" mkdir "%BS%"',
    'rem Dang chay ban cu thi tat de chay ban moi',
    kill,
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "${extract}"`,
    'if errorlevel 1 (',
    '  echo Khong cai duoc chuong trinh.',
    '  pause',
    '  exit /b 1',
    ')',
    `reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v BeautyStoreCauNoiMayIn /d "${run} \\"%BS%\\cau-noi-may-in.ps1\\"" /f >nul`,
    `start "" ${run} "%BS%\\cau-noi-may-in.ps1"`,
    'echo.',
    'echo Da cai xong Cau noi may in (bieu tuong may in mau hong o khay he thong, goc phai thanh tac vu).',
    'echo Chuong trinh tu chay moi khi bat may.',
    'echo Mo web quan ly ^> May in hoa don, bam Kiem tra lai, Tim may in, Luu, roi Kiem tra ket noi.',
    'echo.',
    'pause',
    'exit /b 0',
    MARK,
    ps1
  ].join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([cmd], { type: 'application/octet-stream' }))
  a.download = 'cai-cau-noi-may-in.cmd'; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
/** Tìm máy in trong mạng (cổng 9100) -> danh sách IP */
export const bridgeScan = () => bridge('/quet', {}, 20000).then((j) => j.ips || [])
/** Gửi lệnh in: Android qua app phụ, máy tính qua cầu nối */
async function send(bytes, printer) {
  if (isAndroid()) return openApp(`in?ip=${printer.ip}&d=${await pack(bytes)}`)
  await bridge(`/in?ip=${encodeURIComponent(printer.ip)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes }, 20000)
}
export const validIp = (ip) => /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every((n) => Number(n) <= 255) &&
  /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)

const KEY = 'lp_may_in'   // mỗi điện thoại nhớ máy in riêng
export function savedPrinter() { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } }
export function savePrinter(p) { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY) }

/** Mở app phụ. Chưa cài app thì Chrome chuyển sang trang hướng dẫn cài (#/printer/app) */
function openApp(pathAndQuery) {
  const back = location.href.split('#')[0] + '#/printer/app'
  location.href = `intent://${pathAndQuery}#Intent;scheme=lpmayin;package=com.loanphuong.mayin;S.browser_fallback_url=${encodeURIComponent(back)};end`
}
export const scanPrinters = () => openApp('quet')

/**
 * Vẽ hóa đơn. Mỗi dòng: { c: 'giữa' } | { l: 'trái', r: 'phải' } | { hr: true }, kèm b (đậm), i (nghiêng), s (cỡ chữ, mặc định 25)
 */
export function drawRows(rows, width) {
  const cv = document.createElement('canvas')
  const g = cv.getContext('2d', { willReadFrequently: true })
  const k = width < 500 ? 0.86 : 1, pad = 4
  const ops = []
  let y = 4
  const wrap = (text, max) => {
    const out = []
    let line = ''
    for (let word of String(text).split(/\s+/)) {
      if (line && g.measureText(line + ' ' + word).width > max) { out.push(line); line = '' }
      // một từ dài hơn cả dòng: cắt theo chữ
      while (g.measureText(word).width > max && word.length > 1) {
        let n = word.length
        while (n > 1 && g.measureText(word.slice(0, n)).width > max) n--
        out.push(word.slice(0, n)); word = word.slice(n)
      }
      line = line ? line + ' ' + word : word
    }
    out.push(line)
    return out
  }
  for (const row of rows) {
    if (row.hr) { ops.push({ hr: true, y: y + 9 }); y += 20; continue }
    const size = Math.round((row.s || 25) * k), lh = Math.round(size * 1.28)
    const font = `${row.i ? 'italic ' : ''}${row.b ? 'bold ' : ''}${size}px Arial, Roboto, sans-serif`
    g.font = font
    if (row.c != null) {
      for (const t of wrap(row.c, width - pad * 2)) { ops.push({ t, font, x: width / 2, a: 'center', y: y + size }); y += lh }
      continue
    }
    const right = row.r == null ? '' : String(row.r), rw = right ? g.measureText(right).width + 14 : 0
    const lines = wrap(row.l ?? '', width - pad * 2 - rw)
    lines.forEach((t, n) => ops.push({ t, font, x: pad, a: 'left', y: y + size + n * lh }))
    if (right) ops.push({ t: right, font, x: width - pad, a: 'right', y: y + size })
    y += lh * lines.length
  }
  cv.width = width
  cv.height = y + 8
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height)
  g.fillStyle = '#000'
  for (const o of ops) {
    if (o.hr) { for (let x = pad; x < width - pad; x += 12) g.fillRect(x, o.y, 7, 2); continue }
    g.font = o.font; g.textAlign = o.a; g.fillText(o.t, o.x, o.y)
  }
  return cv
}

/** Ảnh hóa đơn -> lệnh ESC/POS: khởi động, in ảnh theo từng dải, đẩy giấy, cắt */
export function escpos(cv) {
  const w = cv.width, h = cv.height, wb = w / 8, px = cv.getContext('2d').getImageData(0, 0, w, h).data
  const parts = [[0x1b, 0x40]]
  for (let top = 0; top < h; top += 120) {
    const n = Math.min(120, h - top), band = new Uint8Array(wb * n)
    for (let y = 0; y < n; y++) for (let x = 0; x < w; x++) if (px[((top + y) * w + x) * 4] < 150) band[y * wb + (x >> 3)] |= 0x80 >> (x & 7)
    parts.push([0x1d, 0x76, 0x30, 0, wb & 255, wb >> 8, n & 255, n >> 8], band)
  }
  parts.push([0x1b, 0x64, 4], [0x1d, 0x56, 0x42, 0])
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

async function pack(bytes) {
  const z = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
  let s = ''
  for (let i = 0; i < z.length; i += 8192) s += String.fromCharCode(...z.subarray(i, i + 8192))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function payload(rows, printer) {
  const width = (MODELS.find((m) => m[0] === printer.model) || MODELS[0])[2]
  return `in?ip=${printer.ip}&d=${await pack(escpos(drawRows(rows, width)))}`
}
export const printRows = async (rows, printer) => send(escpos(drawRows(rows, (MODELS.find((m) => m[0] === printer.model) || MODELS[0])[2])), printer)
/** In một ảnh đã vẽ sẵn (vd. tem mã vạch), rộng đúng khổ máy in */
export const printCanvas = async (cv, printer) => send(escpos(cv), printer)
export const modelWidth = (printer) => (MODELS.find((m) => m[0] === printer?.model) || MODELS[0])[2]
