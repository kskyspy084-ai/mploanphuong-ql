// "Chi tiết sản phẩm" (hiện trên web khách, dưới mục Đánh giá): Claude viết dựa vào tên, thương hiệu, mã vạch; nhân viên xem lại / sửa.
// Claude chạy trong Worker (/ai-details, cần ANTHROPIC_API_KEY); web này lưu kết quả vào Supabase (hàm save_product_details).
import { html, useState, useEffect, useRef, sb, q, rpc, num, fmtDateTime, toast, attempt, can, Modal, Field, imageServer, allRows } from '../lib.js'

export const DETAIL_LABELS = [
  ['summary', 'Giới thiệu'], ['uses', 'Công dụng'], ['ingredients', 'Thành phần nổi bật'], ['how_to_use', 'Cách dùng'],
  ['suitable_for', 'Phù hợp với'], ['specs', 'Quy cách'], ['origin', 'Thương hiệu / Xuất xứ'], ['notes', 'Lưu ý']
]
const SRC = { ai: 'Claude viết', 'ai-web': 'Claude viết (có tra web)', staff: 'Nhân viên sửa' }
const USD_VND = 26000
const vndOf = (micro) => num(Math.round((micro || 0) / 1e6 * USD_VND)) + ' đ'
const BATCH = 5            // sản phẩm mỗi lần gọi Worker
const PARALLEL = 2         // số lần gọi chạy cùng lúc

async function callWorker(items, web) {
  const srv = imageServer()
  if (!srv) throw Object.assign(new Error('Chưa cấu hình máy chủ ảnh (Worker) trong Cài đặt'), { fatal: true })
  const { data } = await sb.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw Object.assign(new Error('Phiên đăng nhập đã hết, hãy đăng nhập lại'), { fatal: true })
  let r
  try {
    r = await fetch(srv + '/ai-details', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ items, web }) })
  } catch { throw new Error('Không kết nối được Worker (kiểm tra mạng)') }
  const j = await r.json().catch(() => ({}))
  if (r.status === 404) throw Object.assign(new Error('Worker chưa có chức năng này: dán worker.js bản 1.5.0 rồi Deploy'), { fatal: true })
  if (!r.ok) throw Object.assign(new Error(j.error || `Worker báo lỗi (mã ${r.status})`), { fatal: r.status === 401 || r.status === 403 || r.status === 503 })
  return j.results || []
}

const toItem = (p, catName) => ({ id: p.id, name: p.name, brand: p.brand || '', variant: p.variant || '', unit: p.unit || '', barcode: p.barcode || '', category: catName || '' })

/** Chi tiết dạng chữ: dùng chung cho xem trước */
function DetailsView({ d }) {
  return html`<div class="col" style="gap:6px">${DETAIL_LABELS.map(([k, label]) => {
    const v = d?.[k]
    if (!v || (Array.isArray(v) && !v.length)) return null
    return html`<div><b class="small">${label}</b>${Array.isArray(v) ? html`<ul style="margin:2px 0 0 18px;padding:0">${v.map((x) => html`<li class="small">${x}</li>`)}</ul>`
      : html`<div class="small" style="white-space:pre-line">${v}</div>`}</div>`
  })}</div>`
}

/** Thẻ trong cửa sổ sản phẩm (web quản lý): xem, tạo bằng AI, sửa, xóa chi tiết của 1 sản phẩm */
export function DetailsCard({ p, catName, onSaved }) {
  const [d, setD] = useState(p.details || null)
  const [src, setSrc] = useState(p.details_src)
  const [at, setAt] = useState(p.details_at)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(null)
  const canEdit = can('products')

  async function save(details, s) {
    await rpc('save_product_details', { p_id: p.id, p_details: details, p_src: s })
    setD(details); setSrc(details ? s : null); setAt(details ? Date.now() : null); onSaved?.()
    return true
  }
  async function gen(web) {
    setBusy(true)
    try {
      const [r] = await callWorker([toItem(p, catName)], web)
      if (!r?.details) throw new Error(r?.error || 'Không tạo được')
      await save(r.details, web ? 'ai-web' : 'ai')
      toast(`Đã viết chi tiết (độ chắc chắn: ${r.details.confidence}, chi phí ~${vndOf(r.cost)})`)
    } catch (e) { toast(e.message || String(e), true) } finally { setBusy(false) }
  }
  async function saveEdit() {
    const out = { ...(d || {}), ...edit, uses: String(edit.uses || '').split('\n').map((x) => x.trim()).filter(Boolean) }
    if (!out.confidence) out.confidence = 'cao'
    const empty = DETAIL_LABELS.every(([k]) => !out[k] || (Array.isArray(out[k]) && !out[k].length))
    const ok = await attempt(() => save(empty ? null : out, 'staff'), empty ? 'Đã xóa chi tiết' : 'Đã lưu chi tiết')
    if (ok !== undefined) setEdit(null)
  }
  const startEdit = () => setEdit(Object.fromEntries(DETAIL_LABELS.map(([k]) => [k, k === 'uses' ? (d?.uses || []).join('\n') : d?.[k] || ''])))

  return html`<div class="card col">
    <div class="row" style="flex-wrap:wrap;gap:8px"><b class="grow">📝 Chi tiết sản phẩm (hiện trên web khách)</b>
      ${canEdit && !edit && html`
        <button class="ghost sm" disabled=${busy} onClick=${() => gen(false)}>${busy ? 'Đang viết…' : d ? '✨ Viết lại bằng AI' : '✨ Viết bằng AI'}</button>
        <button class="ghost sm" disabled=${busy} onClick=${() => gen(true)} title="Claude tra web trước khi viết: chính xác hơn, ~500-1.000 đ mỗi sản phẩm">🔎 AI + tra web</button>
        <button class="ghost sm" disabled=${busy} onClick=${startEdit}>✏️ Sửa</button>`}
    </div>
    ${edit ? html`<div class="col" style="gap:8px">
        ${DETAIL_LABELS.map(([k, label]) => html`<${Field} label=${label + (k === 'uses' ? ' (mỗi dòng một ý)' : '')}>
          <textarea rows=${k === 'uses' || k === 'summary' || k === 'how_to_use' ? 3 : 2} value=${edit[k]} onInput=${(e) => setEdit({ ...edit, [k]: e.target.value })}></textarea><//>`)}
        <div class="small muted">Để trống tất cả rồi bấm Lưu = xóa chi tiết.</div>
        <div class="row"><button onClick=${saveEdit}>Lưu</button><button class="ghost" onClick=${() => setEdit(null)}>Hủy</button></div>
      </div>`
      : d ? html`<${DetailsView} d=${d} />
        <div class="small muted">${SRC[src] || ''}${at ? ' • ' + fmtDateTime(at) : ''}${d.confidence && src !== 'staff' ? ' • Độ chắc chắn: ' + d.confidence : ''}${d.confidence === 'thấp' && src !== 'staff' ? ' (nên kiểm tra lại)' : ''}</div>`
      : html`<div class="small muted">Chưa có. Bấm "Viết bằng AI" hoặc dùng nút "✨ Chi tiết bằng AI" ở trang Sản phẩm để viết cho tất cả.</div>`}
  </div>`
}

/** Viết chi tiết cho nhiều sản phẩm một lượt (để trang mở tới khi xong; dừng giữa chừng được, lần sau chạy tiếp phần còn lại) */
export function DetailsBulk({ cats, onClose }) {
  const [mode, setMode] = useState('missing')     // missing | low | all
  const [web, setWeb] = useState(false)
  const [stockFirst, setStockFirst] = useState(true)
  const [counts, setCounts] = useState(null)
  const [run, setRun] = useState(null)            // { total, done, ok, fail, cost, errors[], running }
  const stop = useRef(false)
  const catName = (id) => (cats || []).find((c) => Number(c.id) === Number(id))?.name || ''

  async function loadCounts() {
    try {
      const head = (f) => f(sb.from('products').select('id', { count: 'exact', head: true }).eq('active', true)).then((r) => r.count ?? 0)
      const [all, missing, low] = await Promise.all([
        head((x) => x), head((x) => x.is('details', null)),
        head((x) => x.eq('details->>confidence', 'thấp').neq('details_src', 'staff'))
      ])
      setCounts({ all, missing, low })
    } catch (e) { setCounts({ error: e.message || String(e) }) }
  }
  useEffect(() => { loadCounts() }, [])
  useEffect(() => {
    if (!run?.running) return
    const s = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', s)
    return () => window.removeEventListener('beforeunload', s)
  }, [run?.running])

  async function start() {
    stop.current = false
    setRun({ total: 0, done: 0, ok: 0, fail: 0, cost: 0, errors: [], running: true, text: 'Đang lấy danh sách sản phẩm…' })
    let list
    try {
      list = await allRows((a, b) => {
        let x = sb.from('products').select('id,name,brand,variant,unit,barcode,category_id,stock').eq('active', true)
        if (mode === 'missing') x = x.is('details', null)
        if (mode === 'low') x = x.eq('details->>confidence', 'thấp').neq('details_src', 'staff')
        if (mode === 'all') x = x.or('details_src.is.null,details_src.neq.staff')       // không ghi đè phần nhân viên đã sửa
        return x.order('id').range(a, b)
      })
    } catch (e) { setRun((r) => ({ ...r, running: false, text: 'Lỗi: ' + (e.message || e) })); return }
    if (stockFirst) list.sort((a, b) => (b.stock > 0) - (a.stock > 0) || a.id - b.id)
    const st = { total: list.length, done: 0, ok: 0, fail: 0, cost: 0, errors: [], running: true, text: '' }
    setRun({ ...st })
    const batches = []
    for (let i = 0; i < list.length; i += BATCH) batches.push(list.slice(i, i + BATCH))
    let next = 0, fatal = null
    const worker = async () => {
      while (!stop.current && !fatal && next < batches.length) {
        const b = batches[next++]
        try {
          const res = await callWorker(b.map((p) => toItem(p, catName(p.category_id))), web)
          for (const r of res) {
            st.cost += r.cost || 0
            if (r.details) {
              try { await rpc('save_product_details', { p_id: r.id, p_details: r.details, p_src: web ? 'ai-web' : 'ai' }); st.ok++ }
              catch (e) { st.fail++; st.errors.push(`#${r.id}: không lưu được (${e.message || e})`); if (/save_product_details|function/i.test(e.message || '')) fatal = 'Supabase chưa có hàm save_product_details: chạy file server/chi_tiet_san_pham.sql' }
            } else {
              st.fail++; st.errors.push(`#${r.id} ${b.find((p) => p.id === r.id)?.name || ''}: ${r.error}`)
              if (r.fatal) fatal = r.error
            }
          }
          st.done += b.length
        } catch (e) {
          st.done += b.length; st.fail += b.length; st.errors.push(e.message || String(e))
          if (e.fatal) fatal = e.message
        }
        setRun({ ...st, errors: st.errors.slice(-8) })
      }
    }
    await Promise.all(Array.from({ length: PARALLEL }, worker))
    st.running = false
    st.text = fatal ? 'Đã dừng: ' + fatal : stop.current ? 'Đã dừng. Bấm Bắt đầu để làm tiếp phần còn lại.' : 'Xong!'
    setRun({ ...st, errors: st.errors.slice(-8) })
    loadCounts()
  }

  const n = counts ? (mode === 'missing' ? counts.missing : mode === 'low' ? counts.low : counts.all) : 0
  const per = web ? [500, 1000] : [15, 30]       // ước tính đồng / sản phẩm
  const running = run?.running
  return html`<${Modal} title="✨ Chi tiết sản phẩm bằng AI" onClose=${() => { if (!running || confirm('Đang chạy. Dừng và đóng?')) { stop.current = true; onClose() } }}>
    <div class="col">
      <div class="small muted">Claude (Haiku 5.5) viết phần <b>Chi tiết sản phẩm</b> (giới thiệu, công dụng, thành phần, cách dùng, phù hợp, quy cách, xuất xứ, lưu ý) dựa vào tên, thương hiệu, phân loại và mã vạch, rồi lưu vào cơ sở dữ liệu. Web khách hiện ngay dưới mục Đánh giá. Phần nhân viên đã sửa tay không bị ghi đè.</div>
      ${counts?.error ? html`<div class="bad small">${/details/.test(counts.error) ? 'Supabase chưa có cột chi tiết: chạy file server/chi_tiet_san_pham.sql trước.' : counts.error}</div>`
        : counts && html`<div class="small">Đang bán: <b>${num(counts.all)}</b> • Chưa có chi tiết: <b>${num(counts.missing)}</b> • Độ chắc chắn thấp: <b>${num(counts.low)}</b></div>`}
      <${Field} label="Viết cho"><select value=${mode} disabled=${running} onChange=${(e) => setMode(e.target.value)}>
        <option value="missing">Sản phẩm chưa có chi tiết</option>
        <option value="low">Sản phẩm có độ chắc chắn thấp (viết lại)</option>
        <option value="all">Tất cả (viết lại, trừ phần nhân viên đã sửa)</option></select><//>
      <label class="row small" style="gap:8px;align-items:center;cursor:pointer"><input type="checkbox" style="width:18px;height:18px" checked=${web} disabled=${running} onChange=${(e) => setWeb(e.target.checked)} />
        <span><b>Cho Claude tra web</b> trước khi viết: chính xác hơn với hàng ít người biết, nhưng đắt hơn nhiều và chậm hơn.</span></label>
      <label class="row small" style="gap:8px;align-items:center;cursor:pointer"><input type="checkbox" style="width:18px;height:18px" checked=${stockFirst} disabled=${running} onChange=${(e) => setStockFirst(e.target.checked)} />
        <span>Làm hàng còn tồn trước</span></label>
      ${counts && !counts.error && html`<div class="small">Ước tính: ${num(n)} sản phẩm × ${num(per[0])}-${num(per[1])} đ ≈ <b>${num(n * per[0])} - ${num(n * per[1])} đ</b>${web ? '' : ` (khoảng ${num(Math.ceil(n / (BATCH * PARALLEL) * 0.25))} phút)`}. Chi phí thật hiện bên dưới khi chạy.</div>`}
      <div class="row">${running ? html`<button class="ghost" onClick=${() => { stop.current = true }}>⏸ Dừng</button>`
        : html`<button disabled=${!counts || counts.error || !n} onClick=${start}>▶ Bắt đầu</button>`}</div>
      ${run && html`<div class="col" style="gap:6px">
        ${run.text && html`<div class="small">${run.text}</div>`}
        ${run.total > 0 && html`<div style="height:8px;border-radius:6px;background:var(--line);overflow:hidden"><div style=${`height:100%;width:${Math.round(run.done * 100 / run.total)}%;background:var(--pri);transition:width .2s`}></div></div>
          <div class="small">${num(run.done)} / ${num(run.total)} • ✅ ${num(run.ok)} • ❌ ${num(run.fail)} • Chi phí: <b>${vndOf(run.cost)}</b></div>`}
        ${running && html`<div class="small muted">Để trang mở tới khi xong (chuyển tab khác được).</div>`}
        ${run.errors.length > 0 && html`<div class="small muted" style="max-height:120px;overflow:auto">${run.errors.map((e) => html`<div>${e}</div>`)}</div>`}
      </div>`}
    </div>
  <//>`
}
