// Quản lý MÀN HÌNH KHÁCH: video quảng cáo chiếu lúc chưa có khách thanh toán (tải lên kho "display-media"),
// bật / tắt, thứ tự phát, có tiếng hay không. Màn hình khách tự cập nhật trong khoảng 30 giây.
import { html, useState, useEffect, sb, rpc, app, saveSetting, toast, attempt, isAdmin, fmtDateTime } from '../lib.js'

/** Mã file Google Drive từ link chia sẻ (…/file/d/<mã>/view, …open?id=<mã>, hoặc chỉ mã) */
const driveId = (s) => {
  const t = String(s || '').trim()
  const m = t.match(/\/d\/([A-Za-z0-9_-]{20,})/) || t.match(/[?&]id=([A-Za-z0-9_-]{20,})/) || t.match(/^([A-Za-z0-9_-]{20,})$/)
  return m ? m[1] : null
}
const driveUrl = (id, key) => `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key)}`

const BUCKET = 'display-media'
const MAX_MB = 50
const cfgOf = () => ({ on: true, sound: false, videos: [], ...(app.settings.customer_display || {}) })
const mb = (n) => (Number(n || 0) / 1048576).toFixed(1) + ' MB'

export function DisplayAdmin() {
  const [cfg, setCfg] = useState(cfgOf)
  const [busy, setBusy] = useState('')
  const [driveLink, setDriveLink] = useState('')
  const [driveKey, setDriveKey] = useState(() => cfgOf().drive_key || '')
  if (!isAdmin()) return html`<div class="card">Chỉ quản trị viên quản lý màn hình khách.</div>`
  const link = location.origin + location.pathname + '#/man-hinh-khach'

  async function save(next, msg) {
    const v = { ...next, updated_at: Date.now() }
    const ok = await attempt(() => saveSetting('customer_display', v).then(() => true), msg)
    if (ok) setCfg(v)
  }
  async function upload(e) {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    let next = cfg
    for (const f of files) {
      if (!/^video\//.test(f.type)) { toast(`"${f.name}" không phải file video`, true); continue }
      if (f.size > MAX_MB * 1048576) { toast(`"${f.name}" nặng ${mb(f.size)}, quá ${MAX_MB} MB. Hãy cắt ngắn hoặc nén nhỏ video rồi tải lại.`, true); continue }
      setBusy(`Đang tải lên "${f.name}" (${mb(f.size)})…`)
      const ext = (f.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4'
      const path = `video-${Date.now()}.${ext}`
      const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type, cacheControl: '31536000', upsert: false })
      if (error) {
        setBusy('')
        toast(/bucket not found/i.test(error.message) ? 'Máy chủ chưa có kho video: chạy server/video_man_hinh_khach.sql trên Supabase.' : 'Tải video lỗi: ' + error.message, true)
        return
      }
      const url = sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
      next = { ...next, videos: [...next.videos, { id: path, path, url, name: f.name, size: f.size, on: true }] }
    }
    setBusy('')
    if (next !== cfg) await save(next, 'Đã tải video lên. Màn hình khách sẽ tự tải về và chiếu.')
  }
  /** Thêm video từ Google Drive: kiểm tra file qua Google Drive API (tên, dung lượng), máy ở quầy tự tải về */
  async function addDrive() {
    const key = driveKey.trim()
    if (!key) { toast('Nhập khóa API Google Drive trước (xem hướng dẫn bên dưới).', true); return }
    const links = driveLink.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean)
    if (!links.length) { toast('Dán link chia sẻ video Google Drive vào ô', true); return }
    let next = { ...cfg, drive_key: key }
    for (const l of links) {
      const id = driveId(l)
      if (!id) { toast(`Không đọc được mã file trong link: ${l.slice(0, 60)}`, true); continue }
      if (next.videos.some((v) => v.fileId === id)) { toast('Video này đã có trong danh sách', true); continue }
      setBusy('Đang kiểm tra video trên Google Drive…')
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?fields=name,size,mimeType&supportsAllDrives=true&key=${encodeURIComponent(key)}`).catch(() => null)
      const j = r ? await r.json().catch(() => ({})) : {}
      setBusy('')
      if (!r || !r.ok) {
        const m = j?.error?.message || ''
        toast(!r ? 'Không kết nối được Google Drive' : r.status === 404 ? 'Không thấy file: hãy chia sẻ video ở chế độ "Bất kỳ ai có đường liên kết" (Người xem).'
          : /API key|not valid|disabled|has not been used/i.test(m) ? 'Khóa API Google Drive chưa đúng, hoặc chưa bật "Google Drive API" trong Google Cloud.' : 'Google Drive báo lỗi: ' + m, true)
        continue
      }
      if (j.mimeType && !/^video\//.test(j.mimeType)) { toast(`"${j.name}" không phải file video`, true); continue }
      next = { ...next, videos: [...next.videos, { id: 'gd-' + id, source: 'drive', fileId: id, url: driveUrl(id, key), name: j.name || id, size: Number(j.size) || 0, on: true }] }
    }
    if (next.videos.length !== cfg.videos.length || next.drive_key !== cfg.drive_key) {
      // Đổi khóa API: cập nhật đường dẫn các video Drive cũ (máy ở quầy không phải tải lại, vì lưu theo mã video)
      next = { ...next, videos: next.videos.map((v) => (v.source === 'drive' ? { ...v, url: driveUrl(v.fileId, key) } : v)) }
      await save(next, 'Đã thêm video Google Drive. Máy ở quầy sẽ tự tải về rồi chiếu.')
      setDriveLink('')
    }
  }
  const setVideo = (id, patch) => save({ ...cfg, videos: cfg.videos.map((v) => (v.id === id ? { ...v, ...patch } : v)) })
  function move(i, d) {
    const list = [...cfg.videos]; const j = i + d
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    save({ ...cfg, videos: list })
  }
  async function remove(v) {
    if (!confirm(`Xóa video "${v.name}"? Màn hình khách sẽ thôi chiếu video này.`)) return
    if (v.path && v.source !== 'drive') await sb.storage.from(BUCKET).remove([v.path]).catch(() => {})   // video Drive: chỉ bỏ khỏi danh sách, file trên Drive giữ nguyên
    save({ ...cfg, videos: cfg.videos.filter((x) => x.id !== v.id) }, 'Đã xóa video')
  }
  const playing = cfg.videos.filter((v) => v.on)
  const sch = { enabled: false, off: '22:00', on: '08:00', ...(cfg.screen_schedule || {}) }
  const saveSch = (patch) => save({ ...cfg, screen_schedule: { ...sch, ...patch } }, 'Đã lưu giờ tắt / bật màn hình')

  return html`<div class="col">
    <h1>Màn hình khách</h1>
    <${DisplayControl} />
    <div class="card col">
      <div class="small muted">Máy đặt ở quầy, quay về phía khách: hiện <b>mã QR chuyển khoản</b> khi thu ngân bấm "Mã QR chuyển khoản",
        lúc chưa có khách thì <b>chiếu video quảng cáo</b> bên dưới. Mở trên máy đó (đăng nhập bằng tài khoản gắn đúng kho):</div>
      <div class="row" style="gap:8px;flex-wrap:wrap"><code style="word-break:break-all">${link}</code>
        <button class="ghost sm" onClick=${() => navigator.clipboard?.writeText(link).then(() => toast('Đã chép đường dẫn'))}>Chép</button>
        <a class="btn ghost sm" href="#/man-hinh-khach" target="_blank" rel="noopener">Mở thử</a></div>
    </div>

    <div class="card col">
      <label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" style="width:18px;height:18px" checked=${cfg.on} onChange=${(e) => save({ ...cfg, on: e.target.checked }, e.target.checked ? 'Đã bật chiếu video' : 'Đã tắt chiếu video')} />
        <b>Chiếu video khi chưa có khách thanh toán</b></label>
      <label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" style="width:18px;height:18px" checked=${cfg.sound} onChange=${(e) => save({ ...cfg, sound: e.target.checked })} />
        <span>Phát có tiếng <span class="muted small">(trình duyệt chỉ cho bật tiếng sau khi đã chạm vào màn hình khách 1 lần)</span></span></label>
      <label class="row" style="gap:8px;cursor:pointer;flex-wrap:wrap"><input type="checkbox" style="width:18px;height:18px" checked=${!!sch.enabled} onChange=${(e) => saveSch({ enabled: e.target.checked })} />
        <span>Tự tắt màn hình lúc</span>
        <input type="time" style="width:auto" value=${sch.off} onChange=${(e) => e.target.value && saveSch({ off: e.target.value })} />
        <span>và tự bật lúc</span>
        <input type="time" style="width:auto" value=${sch.on} onChange=${(e) => e.target.value && saveSch({ on: e.target.value })} /></label>
      <div class="small muted">${playing.length ? `Đang chiếu lần lượt ${playing.length} video, hết thì quay lại từ đầu.` : 'Chưa có video nào đang bật: màn hình khách hiện logo cửa hàng.'}</div>
    </div>

    <div class="card col">
      <h2 style="margin:0">Thêm video từ Google Drive</h2>
      <div class="small muted">Video để trên Google Drive của bạn (không tốn kho web, không giới hạn 50 MB). Máy ở quầy tự tải về máy rồi chiếu từ máy.</div>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <input class="grow" style="min-width:240px" placeholder="Dán link chia sẻ video Google Drive (nhiều link: cách nhau bằng dấu cách)" value=${driveLink} onInput=${(e) => setDriveLink(e.target.value)} />
        <button disabled=${!!busy} onClick=${addDrive}>➕ Thêm</button></div>
      <details><summary class="small">Khóa API Google Drive ${cfg.drive_key ? '✓ đã có' : '(cần nhập 1 lần)'}</summary>
        <div class="col" style="gap:6px;margin-top:6px">
          <input placeholder="AIza…" value=${driveKey} onInput=${(e) => setDriveKey(e.target.value)} />
          <div class="small muted">Lấy miễn phí 1 lần: vào <b>console.cloud.google.com</b> › tạo dự án › "APIs &amp; Services" › bật <b>Google Drive API</b> ›
            "Credentials" › <b>Create credentials › API key</b>. Nên giới hạn khóa: chỉ "Google Drive API" và chỉ trang <b>${location.host}</b>.
            Mỗi video trên Drive: bấm Chia sẻ › "Bất kỳ ai có đường liên kết" › Người xem, rồi chép link dán vào ô trên.</div>
        </div></details>
    </div>

    <div class="card col">
      <div class="row"><h2 class="grow" style="margin:0">Video quảng cáo</h2>
        <label class=${'btn' + (busy ? ' disabled' : '')} style=${busy ? 'pointer-events:none;opacity:.5' : ''}>⬆️ Tải video lên
          <input type="file" accept="video/mp4,video/webm,video/quicktime,video/*" multiple style="display:none" onChange=${upload} /></label></div>
      <div class="small muted">File MP4 (quay bằng điện thoại là được), mỗi file tối đa ${MAX_MB} MB — khoảng 1–3 phút. Màn hình khách tải mỗi video về máy một lần rồi phát từ máy, mất mạng vẫn chiếu được.</div>
      ${busy && html`<div class="alert pri small">${busy}</div>`}
      ${!cfg.videos.length && html`<div class="muted">Chưa có video nào.</div>`}
      ${cfg.videos.map((v, i) => html`<div class="row" style="gap:12px;align-items:center;border-top:1px solid var(--line);padding-top:10px;flex-wrap:wrap">
        <video src=${v.url} muted preload="metadata" controls style="width:200px;max-width:100%;border-radius:10px;background:#000"></video>
        <div class="grow" style="min-width:160px"><b>${i + 1}. ${v.name}</b><div class="small muted">${v.source === 'drive' ? '🟢 Google Drive' : '☁️ Kho web'} • ${mb(v.size)}</div>
          <label class="row small" style="gap:6px;margin-top:6px;cursor:pointer"><input type="checkbox" style="width:18px;height:18px" checked=${v.on} onChange=${(e) => setVideo(v.id, { on: e.target.checked })} /> Đang chiếu</label></div>
        <div class="row" style="gap:6px">
          <button class="ghost sm" disabled=${i === 0} onClick=${() => move(i, -1)} title="Lên trước">↑</button>
          <button class="ghost sm" disabled=${i === cfg.videos.length - 1} onClick=${() => move(i, 1)} title="Xuống sau">↓</button>
          <button class="ghost sm" onClick=${() => remove(v)}>Xóa</button></div>
      </div>`)}
    </div>
  </div>`
}

/** Điều khiển máy ở quầy từ xa: xem đang chiếu gì, đã tải video chưa; dừng / phát / chuyển video / tiếng */
function DisplayControl() {
  const whs = (app.locations?.warehouses || []).filter((w) => w.active !== false)
  const [wid, setWid] = useState(() => whs.find((w) => w.is_default)?.id || whs[0]?.id || null)
  const [row, setRow] = useState(null)
  const [missing, setMissing] = useState(false)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!wid) return
    let alive = true
    const load = async () => {
      const { data, error } = await sb.from('display_state').select('*').eq('warehouse_id', wid).maybeSingle()
      if (!alive) return
      if (error) { setMissing(/display_state|does not exist|schema cache/i.test(error.message || '')); return }
      setMissing(false); setRow(data || null)
    }
    load()
    const ch = sb.channel('display-admin-' + wid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'display_state', filter: `warehouse_id=eq.${wid}` }, (e) => { if (e.new) setRow(e.new) })
      .subscribe()
    const t = setInterval(load, 10000), t2 = setInterval(() => tick((n) => n + 1), 5000)
    return () => { alive = false; clearInterval(t); clearInterval(t2); sb.removeChannel(ch) }
  }, [wid])
  const st = row?.status || null
  const online = row?.status_at && Date.now() - Number(row.status_at) < 60000
  const last = row?.command || {}
  async function send(action, extra = {}) {
    const cmd = { paused: !!last.paused, muted: typeof last.muted === 'boolean' ? last.muted : (st ? !!st.muted : true), volume: vol, ...extra, action, at: Date.now() }
    await attempt(() => rpc('display_command', { p_warehouse_id: wid, p: cmd }))
    setRow((r) => ({ ...(r || {}), command: cmd, command_at: cmd.at }))
  }
  const paused = st ? !!st.paused : !!last.paused
  const muted = st ? !!st.muted : (typeof last.muted === 'boolean' ? last.muted : true)
  const vol = Number.isFinite(last.volume) && (!st || Number(last.command_at || row?.command_at || 0) > Number(row?.status_at || 0)) ? last.volume : Number.isFinite(st?.volume) ? st.volume : 100
  const setVol = (v) => { v = Math.max(0, Math.min(100, Math.round(v / 10) * 10)); send('volume', { volume: v, ...(v > 0 && muted ? { muted: false } : {}) }) }
  const loading = (st?.videos || []).filter((v) => v.state === 'loading' || v.state === 'wait')
  const errors = (st?.videos || []).filter((v) => v.state === 'error')
  return html`<div class="card col">
    <div class="row" style="gap:8px;flex-wrap:wrap"><h2 class="grow" style="margin:0">Điều khiển máy ở quầy</h2>
      ${whs.length > 1 && html`<select style="width:auto" value=${wid || ''} onChange=${(e) => setWid(Number(e.target.value))}>${whs.map((w) => html`<option value=${w.id}>🏪 ${w.name}</option>`)}</select>`}</div>
    ${missing ? html`<div class="alert warn small">Máy chủ chưa có phần điều khiển: chạy <b>server/dieu_khien_man_hinh_khach.sql</b> trên Supabase.</div>` : html`
    <div class="small">${online ? html`<span class="ok">● Máy đang chạy</span>` : html`<span class="bad">● Không thấy máy</span>`}
      ${row?.status_at ? html` <span class="muted">• báo lúc ${fmtDateTime(row.status_at)}</span>` : html` <span class="muted">• chưa có máy nào mở màn hình khách của kho này</span>`}</div>
    ${st && html`<div>${st.mode === 'qr' ? '📲 Đang hiện mã QR cho khách' : st.mode === 'paid' ? '✓ Đang hiện "Cảm ơn"'
      : st.screenOff ? '🌙 Màn hình đang tắt (màn hình đen)'
      : st.playlist?.length ? html`${paused ? '⏸ Đang dừng' : '▶️ Đang chiếu'}: <b>${st.name}</b> <span class="muted">(${(st.index || 0) + 1}/${st.playlist.length})</span>${muted ? ' 🔇' : ' 🔊'}`
      : '🖼️ Đang hiện logo (chưa có video sẵn sàng)'}</div>`}
    ${st?.mode === 'qr' && html`<div><button class="ghost sm" onClick=${() => rpc('qr_display_set', { p_warehouse_id: wid, p: { kind: 'clear', at: Date.now() } }).then(() => toast('Đã tắt mã QR trên máy ở quầy'), (e) => toast('Lỗi: ' + e.message, true))}>✕ Tắt mã QR đang hiện</button></div>`}
    ${st?.needTouch && html`<div class="small warn">Máy cần được chạm vào màn hình 1 lần thì mới phát được tiếng.</div>`}
    ${loading.length > 0 && html`<div class="small muted">Đang tải về máy: ${loading.map((v) => `${v.name}${v.pct ? ' ' + v.pct + '%' : ''}`).join(', ')}</div>`}
    ${errors.length > 0 && html`<div class="small bad">Không tải được: ${errors.map((v) => `${v.name} (${v.error || 'lỗi'})`).join('; ')}</div>`}
    <div class="cd-ctl">
      <button class="ghost" disabled=${!wid} onClick=${() => send('prev')} title="Video trước">⏮ Trước</button>
      ${paused ? html`<button disabled=${!wid} onClick=${() => send('play', { paused: false })}>▶️ Phát</button>`
        : html`<button disabled=${!wid} onClick=${() => send('pause', { paused: true })}>⏸ Dừng</button>`}
      <button class="ghost" disabled=${!wid} onClick=${() => send('next')} title="Video sau">Sau ⏭</button>
      ${st?.screenOff ? html`<button disabled=${!wid} onClick=${() => send('screen', { screenOff: false })} title="Chiếu lại video / logo">☀️ Bật màn hình</button>`
        : html`<button class="ghost" disabled=${!wid} onClick=${() => send('screen', { screenOff: true })} title="Màn hình đen, dừng video. Khách thanh toán vẫn hiện mã QR">🌙 Tắt màn hình</button>`}
      <button class="ghost" disabled=${!wid} onClick=${() => confirm('Tải lại trang trên máy ở quầy?') && send('reload')} title="Tải lại trang màn hình khách (khi vừa cập nhật web)">⟳ Tải lại máy</button>
    </div>
    <div class="cd-vol">
      <button class="ghost" disabled=${!wid} onClick=${() => send(muted ? 'unmute' : 'mute', { muted: !muted })} title=${muted ? 'Bật tiếng' : 'Tắt tiếng'}>${muted ? '🔇' : '🔊'}</button>
      <button class="ghost" disabled=${!wid || vol <= 0} onClick=${() => setVol(vol - 10)} title="Giảm âm lượng">－</button>
      <input type="range" min="0" max="100" step="10" value=${vol} disabled=${!wid} onChange=${(e) => setVol(Number(e.target.value))} aria-label="Âm lượng" />
      <button class="ghost" disabled=${!wid || vol >= 100} onClick=${() => setVol(vol + 10)} title="Tăng âm lượng">＋</button>
      <b class="cd-vol-num">${muted ? 'Tắt tiếng' : vol + '%'}</b>
    </div>
    ${st?.playlist?.length > 1 && html`<div class="chips">${st.playlist.map((n, i) => html`<button type="button" class=${'chip' + (i === st.index ? ' on' : '')} onClick=${() => send('goto', { index: i, paused: false })}>${i + 1}. ${n}</button>`)}</div>`}`}
  </div>`
}
