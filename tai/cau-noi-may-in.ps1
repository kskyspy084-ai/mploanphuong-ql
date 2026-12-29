# BeautyStore - Cầu nối máy in cho máy tính
# Web quản lý (trình duyệt) không tự nối được tới máy in mạng LAN, nên chương trình nhỏ này nhận lệnh in từ web
# qua địa chỉ http://127.0.0.1:17890 (chỉ trong chính máy này) rồi gửi thẳng tới máy in nhiệt (cổng 9100).
# Chỉ nhận lệnh từ trang web quản lý của shop; chỉ gửi tới máy in trong mạng nội bộ. Biểu tượng ở khay hệ thống.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$mutex = New-Object System.Threading.Mutex($false, 'Local\BeautyStoreCauNoiMayIn')
if (-not $mutex.WaitOne(0)) { exit }

$PORT = 17890
$VERSION = 1
$ORIGINS = @('https://mploanphuong-ql.netlify.app')
$script:last = 'Đang chờ lệnh in'

$listener = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, $PORT)
try { $listener.Start() } catch {
  [Windows.Forms.MessageBox]::Show("Cổng $PORT đang bị chương trình khác dùng, Cầu nối máy in không chạy được.", 'Cầu nối máy in') | Out-Null
  exit
}

function OkOrigin([string]$o) { return ($ORIGINS -contains $o) -or ($o -match '^http://(localhost|127\.0\.0\.1)(:\d+)?$') }
# Chỉ địa chỉ IPv4 trong mạng nội bộ: 10.x, 172.16-31.x, 192.168.x
function IsLan([string]$ip) {
  $a = $null
  if (-not [Net.IPAddress]::TryParse($ip, [ref]$a)) { return $false }
  if ($a.AddressFamily -ne 'InterNetwork' -or $a.ToString() -ne $ip) { return $false }
  $b = $a.GetAddressBytes()
  return ($b[0] -eq 10) -or ($b[0] -eq 192 -and $b[1] -eq 168) -or ($b[0] -eq 172 -and $b[1] -ge 16 -and $b[1] -le 31)
}
function Json($o) { return ($o | ConvertTo-Json -Compress) }

function Reply($s, [int]$code, [string]$origin, [string]$body) {
  $b = [Text.Encoding]::UTF8.GetBytes($body)
  $h = "HTTP/1.1 $code X`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($b.Length)`r`nConnection: close`r`nCache-Control: no-store`r`n"
  if ($origin) {
    $h += "Access-Control-Allow-Origin: $origin`r`nVary: Origin`r`nAccess-Control-Allow-Methods: GET, POST, OPTIONS`r`n"
    $h += "Access-Control-Allow-Headers: Content-Type`r`nAccess-Control-Allow-Private-Network: true`r`nAccess-Control-Max-Age: 600`r`n"
  }
  $hb = [Text.Encoding]::ASCII.GetBytes($h + "`r`n")
  $s.Write($hb, 0, $hb.Length); if ($b.Length) { $s.Write($b, 0, $b.Length) }; $s.Flush()
}

function SendToPrinter([string]$ip, [int]$port, [byte[]]$data) {
  $tc = New-Object Net.Sockets.TcpClient
  try {
    $ar = $tc.BeginConnect($ip, $port, $null, $null)
    if (-not $ar.AsyncWaitHandle.WaitOne(3000) -or -not $tc.Connected) { throw "Không kết nối được máy in $ip. Kiểm tra máy in đã bật và cắm dây mạng." }
    $tc.EndConnect($ar)
    $tc.SendTimeout = 10000
    $ns = $tc.GetStream()
    $ns.Write($data, 0, $data.Length); $ns.Flush()
    Start-Sleep -Milliseconds 300
  } finally { $tc.Close() }
}

# Tìm máy in: thử cổng 9100 trên mọi địa chỉ cùng mạng (x.x.x.1 - 254) của máy tính này
function ScanPrinters {
  $prefixes = [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    Where-Object { $_.OperationalStatus -eq 'Up' } |
    ForEach-Object { $_.GetIPProperties().UnicastAddresses } |
    Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } |
    ForEach-Object { $_.Address.ToString() } | Where-Object { IsLan $_ } |
    ForEach-Object { ($_ -split '\.')[0..2] -join '.' } | Select-Object -Unique
  $found = @()
  foreach ($pre in $prefixes) {
    $tries = @()
    for ($i = 1; $i -le 254; $i++) {
      $c = New-Object Net.Sockets.TcpClient
      $tries += , @($c, $c.BeginConnect("$pre.$i", 9100, $null, $null), "$pre.$i")
    }
    Start-Sleep -Milliseconds 1500
    foreach ($t in $tries) { if ($t[1].IsCompleted -and $t[0].Connected) { $found += $t[2] }; try { $t[0].Close() } catch {} }
  }
  return , @($found)
}

function Handle($client) {
  $client.ReceiveTimeout = 5000; $client.SendTimeout = 5000
  $s = $client.GetStream()
  $latin = [Text.Encoding]::GetEncoding(28591)
  $buf = New-Object byte[] 65536
  $ms = New-Object IO.MemoryStream
  $end = -1
  while ($end -lt 0) {
    $n = $s.Read($buf, 0, $buf.Length); if ($n -le 0) { return }
    $ms.Write($buf, 0, $n)
    if ($ms.Length -gt 65536) { $i = -1 } else { $i = $latin.GetString($ms.ToArray()).IndexOf("`r`n`r`n") }
    if ($i -ge 0) { $end = $i + 4 } elseif ($ms.Length -gt 65536) { return }
  }
  $all = $ms.ToArray()
  $lines = $latin.GetString($all, 0, $end - 4) -split "`r`n"
  $req = $lines[0] -split ' '
  $method = $req[0]; $path = $req[1]
  $hdr = @{}
  foreach ($l in $lines[1..($lines.Length - 1)]) { $k = $l.IndexOf(':'); if ($k -gt 0) { $hdr[$l.Substring(0, $k).Trim().ToLower()] = $l.Substring($k + 1).Trim() } }
  $origin = $hdr['origin']
  if ($origin -and -not (OkOrigin $origin)) { Reply $s 403 '' (Json @{ ok = $false; error = 'Trang web này không được phép in' }); return }
  if ($method -eq 'OPTIONS') { Reply $s 204 $origin ''; return }
  $route = ($path -split '\?')[0]
  $query = @{}
  if ($path.Contains('?')) { foreach ($p in ($path -split '\?', 2)[1] -split '&') { $kv = $p -split '=', 2; if ($kv.Length -eq 2) { $query[$kv[0]] = [Uri]::UnescapeDataString($kv[1]) } } }

  if ($method -eq 'GET' -and $route -eq '/ping') { Reply $s 200 $origin (Json @{ ok = $true; app = 'cau-noi-may-in'; v = $VERSION }); return }
  if (-not $origin) { Reply $s 403 '' (Json @{ ok = $false; error = 'Chỉ nhận lệnh từ web quản lý' }); return }

  if ($method -eq 'GET' -and $route -eq '/quet') {
    $script:last = 'Đang tìm máy in...'
    $ips = ScanPrinters
    $script:last = 'Tìm thấy ' + $ips.Count + ' máy in lúc ' + (Get-Date).ToString('HH:mm:ss')
    Reply $s 200 $origin (Json @{ ok = $true; ips = $ips }); return
  }
  if ($method -eq 'POST' -and $route -eq '/in') {
    $ip = [string]$query['ip']; $port = 9100
    if ($query['port']) { $port = [int]$query['port'] }
    if (-not (IsLan $ip) -or $port -lt 9100 -or $port -gt 9109) { Reply $s 400 $origin (Json @{ ok = $false; error = 'Địa chỉ máy in không hợp lệ' }); return }
    $len = [int]$hdr['content-length']
    if ($len -le 0 -or $len -gt 16MB) { Reply $s 400 $origin (Json @{ ok = $false; error = 'Lệnh in trống hoặc quá lớn' }); return }
    $body = New-Object byte[] $len
    $have = $all.Length - $end
    [Array]::Copy($all, $end, $body, 0, [Math]::Min($have, $len))
    $client.ReceiveTimeout = 15000
    while ($have -lt $len) { $n = $s.Read($body, $have, $len - $have); if ($n -le 0) { break }; $have += $n }
    if ($have -lt $len) { Reply $s 400 $origin (Json @{ ok = $false; error = 'Lệnh in bị thiếu' }); return }
    try {
      SendToPrinter $ip $port $body
      $script:last = "Đã in tới $ip lúc " + (Get-Date).ToString('HH:mm:ss')
      Reply $s 200 $origin (Json @{ ok = $true })
    } catch {
      $script:last = "Lỗi in tới $ip"
      Reply $s 502 $origin (Json @{ ok = $false; error = $_.Exception.Message })
    }
    return
  }
  Reply $s 404 $origin (Json @{ ok = $false; error = 'Không có lệnh này' })
}

function VeBieuTuong {
  $bmp = New-Object Drawing.Bitmap 32, 32
  $g = [Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode = 'AntiAlias'
  $g.FillEllipse((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(214, 51, 108))), 1, 1, 30, 30)
  $w = New-Object Drawing.SolidBrush ([Drawing.Color]::White)
  $g.FillRectangle($w, 10, 7, 12, 6); $g.FillRectangle($w, 7, 13, 18, 9); $g.FillRectangle($w, 10, 19, 12, 7)
  $g.Dispose()
  return [Drawing.Icon]::FromHandle($bmp.GetHicon())
}
[Windows.Forms.Application]::EnableVisualStyles()
$tray = New-Object Windows.Forms.NotifyIcon
$tray.Icon = VeBieuTuong; $tray.Visible = $true; $tray.Text = 'Cầu nối máy in: đang chạy'
$menu = New-Object Windows.Forms.ContextMenuStrip
$mTT = $menu.Items.Add('Đang chờ lệnh in'); $mTT.Enabled = $false
[void]$menu.Items.Add('-')
$mThoat = $menu.Items.Add('Thoát (web sẽ không in thẳng được nữa)')
$tray.ContextMenuStrip = $menu
$mThoat.add_Click({ $timer.Stop(); $listener.Stop(); $tray.Visible = $false; $tray.Dispose(); [Windows.Forms.Application]::Exit() })

$timer = New-Object Windows.Forms.Timer
$timer.Interval = 60
$timer.add_Tick({
  while ($listener.Pending()) {
    $c = $listener.AcceptTcpClient()
    try { Handle $c } catch {} finally { $c.Close() }
  }
  $mTT.Text = $script:last
  $tip = 'Cầu nối máy in: ' + $script:last
  $tray.Text = $tip.Substring(0, [Math]::Min(63, $tip.Length))
})
$timer.Start()
[Windows.Forms.Application]::Run()
