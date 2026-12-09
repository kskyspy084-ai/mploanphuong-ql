// Đánh giá sản phẩm khách viết trên web khách: xem, trả lời, ẩn đánh giá không phù hợp.
// Cần chạy server/danh_gia_yeu_thich_diem_danh.sql.
import { html, useState, useAsync, q, sb, rpc, attempt, toast, fmtDate, Loading, Modal, Field, Chips, displayName } from '../lib.js'

const star = (n) => '★'.repeat(n) + '☆'.repeat(5 - n)

export function Reviews() {
  const { data, loading, error, reload } = useAsync(async () => {
    const reviews = await q(sb.from('product_reviews').select('*').order('created_at', { ascending: false }).limit(500))
    const ids = [...new Set(reviews.map((r) => r.product_id))]
    const products = ids.length ? await q(sb.from('products').select('id,name,variant').in('id', ids)) : []
    return { reviews, byId: Object.fromEntries(products.map((p) => [p.id, p])) }
  })
  const [filter, setFilter] = useState('all')
  const [replying, setReplying] = useState(null)
  const [zoom, setZoom] = useState(null)

  if (error) return html`<div class="col"><h1>Đánh giá sản phẩm</h1><div class="card col"><b>Chưa dùng được mục này</b>
    <div class="muted">${/product_reviews|relation|does not exist/i.test(error) ? 'Cần chạy file server/danh_gia_yeu_thich_diem_danh.sql trong Supabase (SQL Editor) một lần.' : error}</div>
    <div><button class="ghost" onClick=${reload}>Thử lại</button></div></div></div>`
  if (loading && !data) return html`<div class="col"><h1>Đánh giá sản phẩm</h1><${Loading} /></div>`

  const all = data.reviews
  const shown = all.filter((r) => filter === 'all' ? true : filter === 'noreply' ? !r.reply && !r.hidden : filter === 'low' ? r.rating <= 3 : r.hidden)
  const avg = all.length ? (all.filter((r) => !r.hidden).reduce((s, r) => s + r.rating, 0) / Math.max(1, all.filter((r) => !r.hidden).length)).toFixed(1).replace('.', ',') : '–'
  const pname = (id) => data.byId[id] ? displayName(data.byId[id]) : 'Sản phẩm #' + id

  async function toggleHidden(r) {
    if (await attempt(async () => { await rpc('review_moderate', { p_id: r.id, p_hidden: !r.hidden, p_reply: null }); return true },
      r.hidden ? 'Đã hiện lại đánh giá' : 'Đã ẩn đánh giá khỏi trang khách') !== undefined) reload()
  }

  return html`<div class="col">
    <div class="row"><div class="grow"><h1 style="margin:0">Đánh giá sản phẩm</h1>
      <div class="small muted">Khách đã mua hàng mới viết được đánh giá. Trả lời để khách khác thấy shop chăm sóc chu đáo.</div></div>
      <button class="ghost sm" onClick=${reload}>Tải lại</button></div>
    <div class="row" style="gap:10px;flex-wrap:wrap">
      <div class="card" style="padding:10px 14px"><div class="small muted">Tổng đánh giá</div><b style="font-size:20px">${all.length}</b></div>
      <div class="card" style="padding:10px 14px"><div class="small muted">Điểm trung bình</div><b style="font-size:20px;color:#d97706">${avg} ★</b></div>
      <div class="card" style="padding:10px 14px"><div class="small muted">Chưa trả lời</div><b style="font-size:20px">${all.filter((r) => !r.reply && !r.hidden).length}</b></div>
    </div>
    <${Chips} items=${[['all', 'Tất cả'], ['noreply', 'Chưa trả lời'], ['low', 'Từ 3 sao trở xuống'], ['hidden', 'Đã ẩn']]} value=${filter} onChange=${setFilter} />
    ${shown.length === 0 && html`<div class="card muted center" style="padding:28px">Không có đánh giá nào trong mục này</div>`}
    ${shown.map((r) => html`<div key=${r.id} class="card col" style=${'gap:6px' + (r.hidden ? ';opacity:.6' : '')}>
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <b class="grow">${pname(r.product_id)}</b>
        ${r.hidden && html`<span class="tag">Đã ẩn</span>`}
        <span class="small muted">${fmtDate(r.created_at)}</span>
      </div>
      <div class="row" style="gap:8px"><span style="color:#f5a524;letter-spacing:1px">${star(r.rating)}</span>
        <a class="small" href=${'#/customers/' + r.customer_id}>${r.display_name}</a>${r.rewarded > 0 && html`<span class="small muted">· đã thưởng ${r.rewarded} điểm</span>`}</div>
      ${r.body && html`<div style="white-space:pre-line">${r.body}</div>`}
      ${r.images?.length > 0 && html`<div class="row" style="gap:6px;flex-wrap:wrap">${r.images.map((u) => html`<img key=${u} src=${u} alt="" style="width:72px;height:72px;object-fit:cover;border-radius:8px;cursor:zoom-in" onClick=${() => setZoom(u)} />`)}</div>`}
      ${r.reply && html`<div class="small" style="background:var(--bg,#f6f6f6);padding:8px 10px;border-radius:8px"><b>Shop đã trả lời:</b> ${r.reply}</div>`}
      <div class="row" style="gap:6px">
        <button class="soft sm" onClick=${() => setReplying(r)}>${r.reply ? 'Sửa trả lời' : 'Trả lời'}</button>
        <button class="ghost sm" onClick=${() => toggleHidden(r)}>${r.hidden ? 'Hiện lại' : 'Ẩn đánh giá'}</button>
      </div>
    </div>`)}
    ${replying && html`<${ReplyForm} r=${replying} name=${pname(replying.product_id)} onClose=${() => setReplying(null)} onSaved=${() => { setReplying(null); reload() }} />`}
    ${zoom && html`<${Modal} title="Ảnh khách gửi" onClose=${() => setZoom(null)}><img src=${zoom} alt="" style="width:100%;border-radius:10px" /><//>`}
  </div>`
}

function ReplyForm({ r, name, onClose, onSaved }) {
  const [text, setText] = useState(r.reply || '')
  async function save() {
    if (!text.trim() && !r.reply) return toast('Hãy nhập nội dung trả lời', true)
    const ok = await attempt(async () => { await rpc('review_moderate', { p_id: r.id, p_hidden: null, p_reply: text.trim() }); return true },
      text.trim() ? 'Đã gửi trả lời' : 'Đã xóa trả lời')
    if (ok !== undefined) onSaved()
  }
  return html`<${Modal} title="Trả lời đánh giá" onClose=${onClose}><div class="col">
    <div class="small muted">${name} · ${star(r.rating)} · ${r.display_name}</div>
    ${r.body && html`<div class="card" style="padding:10px;white-space:pre-line">${r.body}</div>`}
    <${Field} label="Trả lời của shop (khách nào xem sản phẩm cũng thấy)">
      <textarea rows="4" maxlength="1000" value=${text} onInput=${(e) => setText(e.target.value)} placeholder="Cảm ơn bạn đã tin dùng sản phẩm của shop..."></textarea><//>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}
