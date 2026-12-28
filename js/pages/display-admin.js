// Quản lý MÀN HÌNH KHÁCH: video quảng cáo chiếu lúc chưa có khách thanh toán (tải lên kho "display-media"),
// bật / tắt, thứ tự phát, có tiếng hay không. Màn hình khách tự cập nhật trong khoảng 30 giây.
import { html, useState, sb, app, saveSetting, toast, attempt, isAdmin } from '../lib.js'

const BUCKET = 'display-media'
const MAX_MB = 50
const cfgOf = () => ({ on: true, sound: false, videos: [], ...(app.settings.customer_display || {}) })
const mb = (n) => (Number(n || 0) / 1048576).toFixed(1) + ' MB'

export function DisplayAdmin() {
  const [cfg, setCfg] = useState(cfgOf)
  const [busy, setBusy] = useState('')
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
  const setVideo = (id, patch) => save({ ...cfg, videos: cfg.videos.map((v) => (v.id === id ? { ...v, ...patch } : v)) })
  function move(i, d) {
    const list = [...cfg.videos]; const j = i + d
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    save({ ...cfg, videos: list })
  }
  async function remove(v) {
    if (!confirm(`Xóa video "${v.name}"? Màn hình khách sẽ thôi chiếu video này.`)) return
    if (v.path) await sb.storage.from(BUCKET).remove([v.path]).catch(() => {})
    save({ ...cfg, videos: cfg.videos.filter((x) => x.id !== v.id) }, 'Đã xóa video')
  }
  const playing = cfg.videos.filter((v) => v.on)

  return html`<div class="col">
    <h1>Màn hình khách</h1>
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
      <div class="small muted">${playing.length ? `Đang chiếu lần lượt ${playing.length} video, hết thì quay lại từ đầu.` : 'Chưa có video nào đang bật: màn hình khách hiện logo cửa hàng.'}</div>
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
        <div class="grow" style="min-width:160px"><b>${i + 1}. ${v.name}</b><div class="small muted">${mb(v.size)}</div>
          <label class="row small" style="gap:6px;margin-top:6px;cursor:pointer"><input type="checkbox" style="width:18px;height:18px" checked=${v.on} onChange=${(e) => setVideo(v.id, { on: e.target.checked })} /> Đang chiếu</label></div>
        <div class="row" style="gap:6px">
          <button class="ghost sm" disabled=${i === 0} onClick=${() => move(i, -1)} title="Lên trước">↑</button>
          <button class="ghost sm" disabled=${i === cfg.videos.length - 1} onClick=${() => move(i, 1)} title="Xuống sau">↓</button>
          <button class="ghost sm" onClick=${() => remove(v)}>Xóa</button></div>
      </div>`)}
    </div>
  </div>`
}
