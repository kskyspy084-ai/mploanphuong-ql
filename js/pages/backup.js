// Sao lưu toàn bộ dữ liệu máy chủ về máy tính (.json.gz) và khôi phục từ file.
// Cùng định dạng file với app quản lý Android và iOS: file tạo ở nơi nào cũng khôi phục được ở nơi khác.
import { html, useState, useEffect, sb, q, rpc, app, isAdmin, num, fmtDateTime, loadSettings, toast, Loading } from '../lib.js'
import { SUPABASE_URL } from '../../config.js'
import { setExporter, saveToDir, dirPermission, folderSupported, getDir, pickDir, forgetDir, getCfg, setCfg, lastAuto, fmtNext, runAuto, useAuto, AUTO_PREFIX } from '../auto-backup.js'

/** Các bảng được nạp lại khi khôi phục (trùng danh sách public.backup_restore_tables() trên máy chủ) */
export const RESTORE_TABLES = ['store_settings', 'categories', 'suppliers', 'customers', 'products', 'product_units', 'batches',
  'purchase_receipts', 'purchase_items', 'orders', 'order_items', 'point_transactions',
  'loyalty_tiers', 'gifts', 'gift_redemptions', 'promotions', 'posts', 'post_vouchers', 'product_deals',
  'reservations', 'reservation_items']
/** Chỉ lưu để tham khảo, KHÔNG nạp lại (gắn với tài khoản đăng nhập) */
export const REFERENCE_TABLES = ['users', 'customer_accounts']
const ORDER_KEY = { store_settings: 'key', customer_accounts: 'auth_id' }
const LABELS = {
  store_settings: 'Cài đặt cửa hàng', categories: 'Danh mục', suppliers: 'Nhà cung cấp', customers: 'Khách hàng',
  products: 'Sản phẩm', product_units: 'Đơn vị và mã vạch sản phẩm', batches: 'Lô hàng', purchase_receipts: 'Phiếu nhập', purchase_items: 'Dòng phiếu nhập',
  orders: 'Hóa đơn', order_items: 'Dòng hóa đơn', point_transactions: 'Nhật ký điểm', loyalty_tiers: 'Hạng thành viên',
  gifts: 'Quà tặng', gift_redemptions: 'Phiếu đổi quà', promotions: 'Khuyến mại tích điểm', posts: 'Bài đăng', post_vouchers: 'Voucher QR khách hàng',
  product_deals: 'Hàng khuyến mại', reservations: 'Đơn giữ hàng', reservation_items: 'Dòng đơn giữ hàng',
  users: 'Nhân viên (tham khảo)', customer_accounts: 'Tài khoản app khách (tham khảo)',
}
const PAGE = 1000
const CHUNK = 1000
const CONFIRM_WORD = 'KHOI PHUC'

const pad = (n) => String(n).padStart(2, '0')
const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}` }

// ---------- Đọc dữ liệu từ máy chủ ----------
async function readTable(table, onPage) {
  const out = []
  const key = ORDER_KEY[table] || 'id'
  for (let from = 0; ; from += PAGE) {
    const rows = await q(sb.from(table).select('*').order(key).range(from, from + PAGE - 1))
    out.push(...rows)
    onPage?.(out.length)
    if (rows.length < PAGE) return out
  }
}

export async function buildBackup(onProgress) {
  const tables = {}
  const all = [...RESTORE_TABLES, ...REFERENCE_TABLES]
  for (let i = 0; i < all.length; i++) {
    const t = all[i]
    tables[t] = await readTable(t, (n) => onProgress?.(`Đang đọc ${LABELS[t]}: ${num(n)} dòng`, i / all.length))
  }
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]))
  return {
    format: 'beautystore-backup', version: 1,
    created_at: Date.now(), created_by: app.user?.username || '', source: 'web',
    server: SUPABASE_URL.replace(/^https?:\/\//, '').split('.')[0],
    counts, tables,
  }
}

// ---------- Nén / giải nén gzip ----------
async function gzip(text) {
  if (typeof CompressionStream === 'undefined') return { blob: new Blob([text], { type: 'application/json' }), ext: 'json' }
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return { blob: await new Response(stream).blob(), ext: 'json.gz' }
}
export async function readBackupFile(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  let text
  if (head[0] === 0x1f && head[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Trình duyệt quá cũ, không đọc được file nén. Hãy dùng Chrome / Edge mới.')
    text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()
  } else {
    text = await file.text()
  }
  let data
  try { data = JSON.parse(text) } catch { throw new Error('File không đúng định dạng sao lưu MỸ PHẨM LOAN PHƯƠNG') }
  if (data?.format !== 'beautystore-backup' || !data.tables) throw new Error('File không phải bản sao lưu MỸ PHẨM LOAN PHƯƠNG')
  if (Number(data.version) > 1) throw new Error('File được tạo từ phiên bản mới hơn. Hãy cập nhật ứng dụng.')
  if (!Array.isArray(data.tables.products) || !Array.isArray(data.tables.orders)) throw new Error('File sao lưu bị thiếu dữ liệu')
  return data
}

function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

/** Sao lưu: có thư mục sao lưu (và được phép ghi) thì lưu thẳng vào đó, không thì tải về như bình thường.
 *  folderOnly: sao lưu tự động, không được tải về thư mục Tải xuống */
export async function exportToFile(prefix, onProgress, { folderOnly = false } = {}) {
  const data = await buildBackup(onProgress)
  onProgress?.('Đang nén file...', 1)
  const { blob, ext } = await gzip(JSON.stringify(data))
  const name = `${prefix}-${stamp(data.created_at)}.${ext}`
  let folder = null
  try { if (await saveToDir(blob, name)) folder = (await getDir()).name } catch (e) { if (folderOnly) throw e }
  if (!folder) {
    if (folderOnly) throw new Error('Chưa được phép ghi vào thư mục sao lưu')
    download(blob, name)
  }
  return { name, size: blob.size, counts: data.counts, folder }
}
setExporter(exportToFile)
/** Gọi ngay trong lần bấm: xin quyền ghi thư mục sao lưu (trình duyệt chỉ cho hỏi lúc người dùng bấm) */
const askFolder = () => (folderSupported() ? dirPermission(true).catch(() => null) : null)

// ---------- Khôi phục ----------
export async function restore(data, fileName, onProgress) {
  await rpc('restore_begin', { p_confirm: CONFIRM_WORD })
  const total = RESTORE_TABLES.reduce((s, t) => s + (data.tables[t]?.length || 0), 0) || 1
  let done = 0
  for (const t of RESTORE_TABLES) {
    const rows = data.tables[t] || []
    // Danh mục nạp một lần để gắn đúng nhóm cha
    const size = t === 'categories' ? Math.max(rows.length, 1) : CHUNK
    for (let i = 0; i < rows.length; i += size) {
      const part = rows.slice(i, i + size)
      await rpc('restore_rows', { p_table: t, p_rows: part })
      done += part.length
      onProgress?.(`Đang nạp ${LABELS[t]}: ${num(Math.min(i + size, rows.length))} / ${num(rows.length)}`, done / total)
    }
  }
  return rpc('restore_finish', { p_info: { file: fileName, created_at: data.created_at, created_by: data.created_by, source: data.source } })
}

// ---------- Giao diện ----------
function Progress({ text, value }) {
  return html`<div class="col" style="gap:6px">
    <div class="small">${text}</div>
    <div style="height:8px;border-radius:6px;background:var(--line);overflow:hidden">
      <div style=${`height:100%;width:${Math.round((value || 0) * 100)}%;background:var(--pri);transition:width .2s`}></div>
    </div></div>`
}

function CountTable({ counts, compare }) {
  const keys = [...RESTORE_TABLES, ...REFERENCE_TABLES].filter((k) => counts[k] !== undefined)
  return html`<div class="table-wrap"><table>
    <thead><tr><th>Dữ liệu</th><th class="right">Trong file</th>${compare && html`<th class="right">Hiện tại</th>`}</tr></thead>
    <tbody>${keys.map((k) => html`<tr><td>${LABELS[k] || k}</td><td class="right">${num(counts[k])}</td>
      ${compare && html`<td class="right">${compare[k] === undefined ? '' : num(compare[k])}</td>`}</tr>`)}</tbody>
  </table></div>`
}

async function currentCounts() {
  const out = {}
  await Promise.all(RESTORE_TABLES.map(async (t) => {
    const { count } = await sb.from(t).select('*', { count: 'exact', head: true })
    out[t] = count ?? 0
  }))
  return out
}

export function Backup() {
  const [busy, setBusy] = useState(null)        // { text, value }
  const [lastExport, setLastExport] = useState(null)
  const [file, setFile] = useState(null)        // { name, data }
  const [compare, setCompare] = useState(null)
  const [word, setWord] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const pending = app.settings.restore_started_at
  let lastRestore = null
  try { lastRestore = typeof app.settings.last_restore === 'string' ? JSON.parse(app.settings.last_restore) : app.settings.last_restore } catch {}

  useEffect(() => { if (file) currentCounts().then(setCompare).catch(() => setCompare(null)) }, [file])
  // Cảnh báo khi đóng / tải lại trang lúc đang sao lưu hoặc khôi phục
  useEffect(() => {
    if (!busy) return
    const stop = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [!!busy])

  if (!isAdmin()) return html`<div class="card">Chỉ quản trị viên được sao lưu và khôi phục dữ liệu.</div>`

  const progress = (text, value) => setBusy({ text, value })

  async function doExport() {
    setError(''); setResult(null)
    await askFolder()
    try {
      const r = await exportToFile('beautystore-saoluu', progress)
      setLastExport(r)
      toast(`Đã lưu ${r.name}`)
    } catch (e) { setError(e.message || String(e)) } finally { setBusy(null) }
  }

  async function pick(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setError(''); setResult(null); setWord(''); setFile(null); setCompare(null)
    try {
      progress('Đang đọc file...', 0)
      setFile({ name: f.name, data: await readBackupFile(f) })
    } catch (err) { setError(err.message || String(err)) } finally { setBusy(null) }
  }

  async function doRestore() {
    if (word.trim().toUpperCase() !== CONFIRM_WORD) return
    setError(''); setResult(null)
    await askFolder()
    try {
      // 1. Luôn sao lưu dữ liệu hiện tại trước, phòng khi chọn nhầm file
      progress('Bước 1/2: sao lưu dữ liệu hiện tại trước khi khôi phục...', 0)
      await exportToFile('beautystore-truoc-khoi-phuc', (t, v) => progress('Bước 1/2: ' + t, v))
      // 2. Thay toàn bộ dữ liệu
      const counts = await restore(file.data, file.name, (t, v) => progress('Bước 2/2: ' + t, v))
      await loadSettings()
      setResult(counts); setFile(null); setWord('')
      toast('Khôi phục xong')
    } catch (e) {
      setError(`Khôi phục bị dừng: ${e.message || e}. Dữ liệu trên máy chủ có thể chưa đầy đủ. ` +
        'Hãy chọn lại file và khôi phục lần nữa (an toàn khi làm lại), hoặc khôi phục file "beautystore-truoc-khoi-phuc" vừa tải về.')
      await loadSettings().catch(() => {})
    } finally { setBusy(null) }
  }

  const d = file?.data
  return html`<div class="col" style="max-width:860px">
    <h1>Sao lưu & khôi phục</h1>

    ${pending && html`<div class="card" style="border-color:#e11d48;background:#fde8e8">
      <b>Lần khôi phục trước chưa hoàn tất</b> (bắt đầu ${fmtDateTime(Number(pending))}).
      Dữ liệu có thể đang thiếu. Hãy khôi phục lại từ file sao lưu.</div>`}

    <div class="card col">
      <h2 style="margin:0">Sao lưu về máy tính</h2>
      <div class="muted small">Tải toàn bộ dữ liệu trên máy chủ (sản phẩm, lô, tồn kho, hóa đơn, khách hàng, điểm, nhà cung cấp, khuyến mại, cài đặt...) thành một file <b>.json.gz</b>.
        Nên sao lưu mỗi ngày hoặc mỗi tuần và cất file ở 2 nơi (máy tính + Google Drive / USB). Ảnh sản phẩm không nằm trong file (đã lưu trên kho ảnh).</div>
      <div class="row"><button disabled=${!!busy} onClick=${doExport}>⬇️ Sao lưu ngay</button></div>
      ${lastExport && html`<div class="small">✅ ${lastExport.folder ? html`Đã lưu vào thư mục <b>${lastExport.folder}</b>:` : 'Đã tải về'} <b>${lastExport.name}</b> (${num(Math.round(lastExport.size / 1024))} KB) —
        ${num(lastExport.counts.products)} sản phẩm, ${num(lastExport.counts.orders)} hóa đơn, ${num(lastExport.counts.customers)} khách hàng.</div>`}
    </div>

    <${AutoBackupCard} busy=${!!busy} />

    <div class="card col">
      <h2 style="margin:0">Khôi phục từ file</h2>
      <div class="muted small">Thay <b>toàn bộ</b> dữ liệu trên máy chủ bằng dữ liệu trong file. Tài khoản đăng nhập của nhân viên và khách giữ nguyên.
        Trước khi khôi phục, ứng dụng tự tải về một bản sao lưu của dữ liệu hiện tại. Nên khôi phục khi cửa hàng <b>tạm ngừng bán</b>.
        App Android tự tải lại dữ liệu sau khoảng 15 giây.</div>
      ${lastRestore?.at && html`<div class="small muted">Lần khôi phục gần nhất: ${fmtDateTime(lastRestore.at)}${lastRestore.by ? ' bởi ' + lastRestore.by : ''}${lastRestore.file?.file ? ' — file ' + lastRestore.file.file : ''}</div>`}
      <div class="row"><label class="btn" style=${busy ? 'pointer-events:none;opacity:.5' : ''}>📂 Chọn file sao lưu...
        <input type="file" accept=".gz,.json,application/json,application/gzip" style="display:none" onChange=${pick} /></label></div>

      ${d && html`<div class="col">
        <div><b>${file.name}</b></div>
        <div class="small">Tạo lúc <b>${fmtDateTime(d.created_at)}</b>${d.created_by ? ' bởi ' + d.created_by : ''} từ ${d.source === 'android' ? 'app Android' : d.source === 'ios' ? 'app iPhone' : 'bản web'}.</div>
        <${CountTable} counts=${d.counts || Object.fromEntries(Object.entries(d.tables).map(([k, v]) => [k, v.length]))} compare=${compare} />
        <div class="small">Gõ <b>${CONFIRM_WORD}</b> để xác nhận thay toàn bộ dữ liệu hiện tại:</div>
        <div class="row"><input value=${word} onInput=${(e) => setWord(e.target.value)} placeholder=${CONFIRM_WORD} style="max-width:200px" />
          <button disabled=${!!busy || word.trim().toUpperCase() !== CONFIRM_WORD} style="background:#e11d48" onClick=${doRestore}>Khôi phục</button>
          <button class="ghost" disabled=${!!busy} onClick=${() => { setFile(null); setWord('') }}>Hủy</button></div>
      </div>`}
    </div>

    ${busy && html`<div class="card"><${Progress} text=${busy.text} value=${busy.value} /><div class="small muted" style="margin-top:6px">Đừng đóng trang cho tới khi xong.</div></div>`}
    ${error && html`<div class="card" style="border-color:#e11d48;color:#9f1239">${error}</div>`}
    ${result && html`<div class="card col"><b>✅ Khôi phục xong</b><${CountTable} counts=${result} /></div>`}
  </div>`
}

// ---------- Thư mục sao lưu + sao lưu tự động ----------
const HOURS = [1, 2, 3, 4, 6, 8, 12]
const KEEPS = [[7, '7 bản'], [14, '14 bản'], [30, '30 bản'], [60, '60 bản'], [0, 'Giữ tất cả']]
function AutoBackupCard({ busy }) {
  const st = useAuto()
  const [cfg, setC] = useState(getCfg)
  const [dir, setDir] = useState(undefined)       // undefined: đang đọc; null: chưa chọn
  const [perm, setPerm] = useState('none')
  const refresh = async () => { const h = await getDir(); setDir(h); setPerm(h ? await dirPermission().catch(() => 'prompt') : 'none') }
  useEffect(() => { refresh() }, [st.running, st.needPermission])
  const save = (patch) => { const c = { ...cfg, ...patch }; setC(c); setCfg(c) }

  if (!folderSupported()) return html`<div class="card col"><h2 style="margin:0">Sao lưu tự động</h2>
    <div class="small muted">Cần mở web quản lý bằng <b>Chrome</b> hoặc <b>Edge</b> trên máy tính để chọn thư mục lưu (VD <code>E:\\beautystore-gpt\\sao luu</code>) và sao lưu tự động.</div></div>`

  async function choose() {
    try { await pickDir(); await refresh(); toast('Đã chọn thư mục sao lưu') }
    catch (e) { if (e?.name !== 'AbortError') toast(e.message || String(e), true) }
  }
  async function allow() { await dirPermission(true).catch(() => null); refresh() }
  async function now() { await runAuto(true); refresh(); if (!st.error && !st.needPermission) toast('Đã sao lưu tự động vào ' + (dir?.name || 'thư mục')) }
  const last = lastAuto()

  return html`<div class="card col">
    <h2 style="margin:0">📁 Thư mục sao lưu & sao lưu tự động</h2>
    <div class="small muted">Chọn thư mục trên máy tính này (VD <b>E:\\beautystore-gpt\\sao luu</b>). Nút "Sao lưu ngay" và sao lưu tự động sẽ lưu file thẳng vào đó, không cần chọn lại.</div>
    <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
      ${dir ? html`<span>📂 Thư mục: <b>${dir.name}</b></span>` : dir === null ? html`<span class="muted">Chưa chọn thư mục (file sẽ tải về thư mục Tải xuống)</span>` : ''}
      <button class=${dir ? 'ghost sm' : 'sm'} disabled=${busy} onClick=${choose}>${dir ? 'Đổi thư mục' : 'Chọn thư mục...'}</button>
      ${dir && perm !== 'granted' && html`<button class="sm" onClick=${allow}>Cho phép ghi</button>`}
      ${dir && html`<button class="ghost sm" onClick=${() => forgetDir().then(refresh)}>Bỏ chọn</button>`}
    </div>
    ${dir && perm !== 'granted' && html`<div class="small" style="color:#b45309">Trình duyệt cần bạn cho phép ghi vào thư mục này lại (sau khi mở lại trình duyệt). Khi Chrome hỏi, chọn <b>"Cho phép mỗi lần truy cập"</b> để lần sau không phải bấm nữa.</div>`}

    <label class="row small" style="gap:8px;align-items:center;cursor:pointer;margin-top:6px">
      <input type="checkbox" style="width:18px;height:18px" checked=${cfg.on} disabled=${!dir} onChange=${(e) => save({ on: e.target.checked })} />
      <b>Bật sao lưu tự động</b></label>
    ${cfg.on && dir && html`<div class="col" style="gap:8px">
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
        <select value=${cfg.mode} onChange=${(e) => save({ mode: e.target.value })} style="max-width:180px">
          <option value="daily">Mỗi ngày lúc</option><option value="hours">Cứ mỗi</option></select>
        ${cfg.mode === 'daily'
          ? html`<input type="time" value=${cfg.time} onChange=${(e) => e.target.value && save({ time: e.target.value })} style="max-width:130px" />`
          : html`<select value=${cfg.hours} onChange=${(e) => save({ hours: Number(e.target.value) })} style="max-width:130px">${HOURS.map((h) => html`<option value=${h}>${h} giờ</option>`)}</select>`}
      </div>
      <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><span class="small">Giữ lại</span>
        <select value=${cfg.keep} onChange=${(e) => save({ keep: Number(e.target.value) })} style="max-width:150px">${KEEPS.map(([v, t]) => html`<option value=${v}>${t}</option>`)}</select>
        <span class="small muted">bản tự động mới nhất (bản cũ hơn tự xóa; bản bấm tay không bị xóa)</span></div>
      <div class="small">
        ${last ? html`Lần tự động gần nhất: <b>${fmtDateTime(last)}</b>${st.lastName ? ' (' + st.lastName + ')' : ''}. ` : 'Chưa có bản tự động nào. '}
        Lần tới: <b>${fmtNext(cfg)}</b>.</div>
      ${st.running && html`<div class="small">⏳ ${st.text}</div>`}
      ${st.error && html`<div class="small" style="color:#9f1239">Lần tự động vừa rồi bị lỗi: ${st.error}. Sẽ thử lại sau 15 phút.</div>`}
      <div class="small muted">Chỉ chạy khi web quản lý đang mở trên máy tính này (để ở tab nào cũng được). Máy tắt hoặc web đóng lúc đến giờ thì lần mở web tiếp theo sẽ sao lưu bù. File tên <b>${AUTO_PREFIX}-ngày-giờ.json.gz</b>.</div>
      <div class="row"><button class="ghost sm" disabled=${busy || st.running} onClick=${now}>Chạy thử sao lưu tự động ngay</button></div>
    </div>`}
  </div>`
}
