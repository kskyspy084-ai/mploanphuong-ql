// Tắt máy tính ở quầy từ điện thoại (Cài đặt › Tắt máy quầy từ xa). Cần chạy server/tat_may_tu_xa.sql 1 lần.
// Máy quầy cài 1 lần file "cai-tat-may-tu-xa-....cmd" (tạo ở đây, có mã bí mật riêng của máy): chương trình nhỏ chạy ẩn,
// tự mở cùng Windows, có biểu tượng ở khay hệ thống, cứ 15 giây hỏi máy chủ có lệnh không (tắt máy sau 30 giây / hủy tắt máy).
import { html, useState, useEffect, rpc, toast, attempt, fmtDateTime } from './lib.js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js'

const ONLINE_MS = 60000      // hỏi lệnh trong 1 phút qua = đang bật

/** Chương trình PowerShell chạy trên máy quầy: chạy ẩn, có biểu tượng ở khay hệ thống (góc phải thanh tác vụ) */
export function agentScript(id, secret) {
  return `# BeautyStore: nhận lệnh tắt máy từ web quản lý (Cài đặt › Tắt máy quầy từ xa). Biểu tượng ở khay hệ thống.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$mutex = New-Object System.Threading.Mutex($false, 'Local\\BeautyStoreTatMayTuXa')
if (-not $mutex.WaitOne(0)) { exit }
$url = '${SUPABASE_URL}/rest/v1/rpc/pc_poll'
$h = @{ apikey = '${SUPABASE_ANON_KEY}'; Authorization = 'Bearer ${SUPABASE_ANON_KEY}' }
$body = '{"p_id":"${id}","p_secret":"${secret}"}'
$script:ok = $null; $script:err = ''

function VeBieuTuong {
  $bmp = New-Object Drawing.Bitmap 32, 32
  $g = [Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode = 'AntiAlias'
  $g.FillEllipse((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(211, 47, 47))), 1, 1, 30, 30)
  $pen = New-Object Drawing.Pen ([Drawing.Color]::White), 3
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
  $g.DrawArc($pen, 8, 9, 16, 16, -50, 280)
  $g.DrawLine($pen, 16, 6, 16, 15)
  $g.Dispose()
  return [Drawing.Icon]::FromHandle($bmp.GetHicon())
}
[Windows.Forms.Application]::EnableVisualStyles()
$tray = New-Object Windows.Forms.NotifyIcon
$tray.Icon = VeBieuTuong; $tray.Visible = $true; $tray.Text = 'Tắt máy từ xa: đang kết nối...'
$menu = New-Object Windows.Forms.ContextMenuStrip
$mTT = $menu.Items.Add('Đang kết nối...'); $mTT.Enabled = $false
[void]$menu.Items.Add('-')
$mHuy = $menu.Items.Add('Hủy lệnh tắt máy đang đếm ngược')
$mThoat = $menu.Items.Add('Thoát (không nhận lệnh tắt máy nữa)')
$tray.ContextMenuStrip = $menu
$mHuy.add_Click({ & shutdown.exe /a })
$mThoat.add_Click({ $timer.Stop(); $tray.Visible = $false; $tray.Dispose(); [Windows.Forms.Application]::Exit() })

function HoiLenh {
  $timer.Interval = 15000
  try {
    $r = Invoke-RestMethod -Method Post -Uri $url -Headers $h -ContentType 'application/json' -Body $body -TimeoutSec 10
    $script:ok = Get-Date; $script:err = ''
    if ($r -eq 'shutdown') {
      & shutdown.exe /s /t 30 /c 'Máy tính sẽ tắt sau 30 giây (lệnh từ web quản lý).'
      $tray.ShowBalloonTip(8000, 'Tắt máy từ xa', 'Máy sẽ tắt sau 30 giây. Bấm chuột phải vào biểu tượng › Hủy lệnh tắt máy nếu cần.', [Windows.Forms.ToolTipIcon]::Warning)
    } elseif ($r -eq 'cancel') { & shutdown.exe /a }
    elseif ($r -eq 'unknown') { $script:err = 'Máy đã bị xóa khỏi web quản lý'; $timer.Interval = 300000 }
  } catch { $script:err = 'Mất kết nối mạng'; $timer.Interval = 30000 }
  $t = if ($script:err) { $script:err } elseif ($script:ok) { 'Đã kết nối lúc ' + $script:ok.ToString('HH:mm:ss') } else { 'Đang kết nối...' }
  $mTT.Text = $t
  $tip = 'Tắt máy từ xa: ' + $t
  $tray.Text = $tip.Substring(0, [Math]::Min(63, $tip.Length))
}
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({ HoiLenh })
$timer.Start()
[Windows.Forms.Application]::Run()
`
}

/** File .cmd cài đặt: ghi chương trình vào %LOCALAPPDATA%\BeautyStore, cho tự chạy cùng Windows, chạy luôn */
export function installer(id, secret, name) {
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(agentScript(id, secret))))
  const run = 'powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File'
  return [
    '@echo off',
    `rem Cai chuong trinh nhan lenh tat may tu xa cho may: ${slug(name)}`,
    'rem File nay chua ma bi mat cua may. Cai xong hay xoa file nay.',
    'set "BS=%LOCALAPPDATA%\\BeautyStore"',
    'if not exist "%BS%" mkdir "%BS%"',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "[IO.File]::WriteAllText($env:LOCALAPPDATA + '\\BeautyStore\\tat-may-tu-xa.ps1', [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}')), (New-Object Text.UTF8Encoding $true))"`,
    `reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v BeautyStoreTatMayTuXa /d "${run} \\"%BS%\\tat-may-tu-xa.ps1\\"" /f >nul`,
    `start "" ${run} "%BS%\\tat-may-tu-xa.ps1"`,
    'echo.',
    'echo Da cai xong. May nay se nhan lenh tat may tu web quan ly (tu chay moi khi bat may).',
    'echo Mo web quan ly ^> Cai dat ^> Tat may quay tu xa: sau khoang 15 giay may se hien "Dang bat".',
    'echo Hay xoa file cai dat nay sau khi cai xong.',
    'echo.',
    'pause',
    ''
  ].join('\r\n')
}

function download(text, fileName) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }))
  a.download = fileName; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const slug = (s) => String(s || 'may-quay').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'may-quay'

export function RemotePcCard() {
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() {
    try { setList(await rpc('pc_list')); setErr('') } catch (e) { setErr(e.message || String(e)) }
  }
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t) }, [])

  async function add() {
    const name = prompt('Tên máy (VD: Máy quầy):', 'Máy quầy')
    if (name === null) return
    const secret = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('')
    setBusy(true)
    const id = await attempt(() => rpc('pc_register', { p_name: name, p_secret: secret }))
    setBusy(false)
    if (!id) return
    download(installer(id, secret, name), `cai-tat-may-tu-xa-${slug(name)}.cmd`)
    toast('Đã tải file cài. Chép sang máy quầy, bấm đúp để chạy, cài xong thì xóa file.')
    load()
  }
  async function cmd(d, c) {
    if (c === 'shutdown' && !confirm(`Tắt "${d.name}" sau 30 giây?\n\nNgười đang dùng máy đó sẽ thấy thông báo và mất phần chưa lưu.`)) return
    if (c === 'delete' && !confirm(`Xóa "${d.name}" khỏi danh sách? Máy đó sẽ không nhận lệnh nữa (gỡ chương trình trên máy bằng file go-tat-may-tu-xa.cmd).`)) return
    const msg = { shutdown: 'Đã gửi lệnh tắt máy. Máy nhận trong khoảng 15 giây.', cancel: 'Đã gửi lệnh hủy tắt máy', delete: 'Đã xóa máy', none: 'Đã bỏ lệnh' }[c]
    await attempt(() => rpc('pc_command', { p_id: d.id, p_cmd: c }), msg)
    load()
  }

  const CMD = { shutdown: 'tắt máy', cancel: 'hủy tắt máy' }
  return html`<div class="card col"><h2 style="margin:0">📱 Tắt máy quầy từ xa</h2>
    <div class="small muted">Tắt máy tính ở cửa hàng từ điện thoại hoặc máy khác. Mỗi máy cần cài 1 lần: bấm <b>Thêm máy</b>, chép file tải về sang máy đó và bấm đúp để chạy
      (Windows cảnh báo thì bấm <b>More info › Run anyway</b>). Lệnh tắt chỉ có hiệu lực trong 3 phút: máy đang tắt sẽ không bị tắt lại khi mở lên.</div>
    ${err ? html`<div class="alert bad small">${/pc_list|function|schema cache/i.test(err) ? 'Chưa cài trên máy chủ: chạy file server/tat_may_tu_xa.sql trong Supabase › SQL Editor.' : err}</div>`
    : list === null ? html`<div class="small muted">Đang tải...</div>`
    : list.length === 0 ? html`<div class="small muted">Chưa có máy nào.</div>`
    : list.map((d) => {
      const on = d.last_seen && Number(d.now_ms) - Number(d.last_seen) < ONLINE_MS
      return html`<div class="row" key=${d.id} style="gap:10px;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:10px">
        <div class="grow" style="min-width:180px">
          <b>${d.name}</b> ${on ? html`<span class="ok small">● Đang bật</span>` : html`<span class="muted small">○ Đang tắt / mất mạng</span>`}
          <div class="small muted">${d.last_seen ? 'Liên lạc lần cuối ' + fmtDateTime(d.last_seen) : 'Chưa cài chương trình trên máy này'}
            ${d.pending ? html` · <b>Đang chờ máy nhận lệnh ${CMD[d.pending]}</b>` : d.done_at ? ` · Đã nhận lệnh ${CMD[d.done_cmd] || ''} lúc ${fmtDateTime(d.done_at)}` : ''}</div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap">
          <button class="danger sm" disabled=${!on} title=${on ? '' : 'Máy đang tắt hoặc chưa cài'} onClick=${() => cmd(d, 'shutdown')}>⏻ Tắt máy</button>
          <button class="ghost sm" disabled=${!on} onClick=${() => cmd(d, 'cancel')}>Hủy tắt</button>
          ${d.pending && html`<button class="ghost sm" onClick=${() => cmd(d, 'none')}>Bỏ lệnh</button>`}
          <button class="ghost sm" onClick=${() => cmd(d, 'delete')}>Xóa</button>
        </div>
      </div>`
    })}
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="soft" disabled=${busy || !!err} onClick=${add}>+ Thêm máy</button>
      <a class="small" href="tai/go-tat-may-tu-xa.cmd" download="go-tat-may-tu-xa.cmd" style="align-self:center">Tải file gỡ chương trình</a>
    </div>
  </div>`
}
