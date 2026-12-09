// Chăm sóc khách: mỗi ngày hiện sẵn danh sách khách cần liên hệ (sinh nhật, hỏi thăm sau mua, sắp dùng hết, lâu chưa quay lại).
// Nhân viên bấm Gọi hoặc Zalo (lời nhắn soạn sẵn được chép, chỉ cần dán), rồi bấm "Đã liên hệ". Cần chạy server/cham_soc_khach.sql.
import { html, useState, useAsync, rpc, app, saveSetting, attempt, toast, vnd, num, fmtDate, Loading, Modal, Field, DAY } from '../lib.js'

const KINDS = [
  ['birthday', 'BIRTHDAY', '🎂', 'Sinh nhật', 'Hôm nay và 3 ngày tới'],
  ['after', 'AFTER', '💬', 'Hỏi thăm sau mua', 'Khách mua cách đây 3 đến 7 ngày'],
  ['refill', 'REFILL', '🔁', 'Sắp dùng hết', 'Đoán theo loại hàng: kem chống nắng, sữa rửa mặt, dầu gội...'],
  ['lapsed', 'LAPSED', '⏳', 'Lâu chưa quay lại', 'Lần mua cuối cách đây 2 tháng đến 1 năm, khách chi nhiều xếp trước']
]
const TEMPLATES = {
  birthday: 'Mỹ Phẩm Loan Phương chúc {ten} sinh nhật thật vui và xinh đẹp! 🎂 Shop có quà nhỏ dành cho {ten} trong tháng sinh nhật, {ten} ghé shop nhận nhé.',
  after: 'Mỹ Phẩm Loan Phương chào {ten}! Hôm {ngay} {ten} có mua {sanpham}. {ten} dùng thấy hợp không? Cần tư vấn thêm cứ nhắn shop nhé.',
  refill: 'Mỹ Phẩm Loan Phương chào {ten}! {sanpham} {ten} mua hôm {ngay} chắc sắp dùng hết rồi. Shop vẫn còn hàng, {ten} cần shop để sẵn một món không?',
  lapsed: 'Mỹ Phẩm Loan Phương chào {ten}! Lâu rồi chưa gặp {ten}. Shop vừa về nhiều hàng mới, {ten} ghé xem nhé. {ten} đang có {diem} điểm tích lũy.'
}
const templates = () => ({ ...TEMPLATES, ...(app.settings.care_templates || {}) })
const firstName = (n) => (n || '').trim().split(/\s+/).pop() || 'bạn'
const short = (s, n = 60) => (s || '').length > n ? s.slice(0, n - 1) + '…' : (s || '')
const telOf = (p) => (p || '').replace(/[^\d+]/g, '')

function fill(t, kind, x) {
  const product = kind === 'refill' ? x.product : kind === 'after' ? short(x.items, 50) : ''
  return t.replaceAll('{ten}', firstName(x.name)).replaceAll('{sanpham}', product || 'sản phẩm')
    .replaceAll('{ngay}', fmtDate(x.at || x.last_at)).replaceAll('{diem}', num(x.points || 0))
}
function detail(kind, x) {
  if (kind === 'birthday') return [x.days === 0 ? '🎂 Sinh nhật hôm nay' : `Sinh nhật sau ${x.days} ngày`, x.birthday.slice(8, 10) + '/' + x.birthday.slice(5, 7), x.points ? num(x.points) + ' điểm' : ''].filter(Boolean).join(' • ')
  if (kind === 'after') return `${x.code} • ${fmtDate(x.at)} • ${vnd(x.total)} • ${short(x.items, 80)}`
  if (kind === 'refill') {
    const d = Math.round((x.due - Date.now()) / DAY)
    return `${x.qty > 1 ? x.qty + ' × ' : ''}${x.product} • mua ${fmtDate(x.at)} • ${d > 0 ? `dự kiến hết sau ${d} ngày` : d === 0 ? 'dự kiến hết hôm nay' : `dự kiến đã hết ${-d} ngày`}`
  }
  return `Lần cuối ${fmtDate(x.last_at)} (${Math.round((Date.now() - x.last_at) / DAY)} ngày trước) • ${num(x.orders)} đơn • đã chi ${vnd(x.spend)}`
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true } catch { /* trình duyệt chặn */ }
  const t = document.createElement('textarea')
  t.value = text; document.body.appendChild(t); t.select()
  const ok = document.execCommand('copy'); t.remove(); return ok
}

export function Care() {
  const { data, loading, error, reload } = useAsync(() => rpc('care_lists'))
  const [tab, setTab] = useState('birthday')
  const [marks, setMarks] = useState({})        // đánh dấu vừa bấm (chưa tải lại)
  const [editing, setEditing] = useState(false)
  const [, redraw] = useState(0)

  if (error) return html`<div class="col"><h1>Chăm sóc khách</h1><div class="card col">
    <b>Chưa dùng được mục này</b>
    <div class="muted">${/care_lists|function/i.test(error) ? 'Cần chạy file server/cham_soc_khach.sql trong Supabase (SQL Editor) một lần.' : error}</div>
    <div><button class="ghost" onClick=${reload}>Thử lại</button></div></div></div>`
  if (!data) return html`<div class="col"><h1>Chăm sóc khách</h1><${Loading} /></div>`

  const keyOf = (kind, x) => kind + ':' + x.customer_id + ':' + x.ref
  const done = (kind, x) => marks[keyOf(kind, x)] ?? x.done
  const left = (kind) => (data[kind] || []).filter((x) => !done(kind, x)).length
  const kind = KINDS.find((k) => k[0] === tab)
  const list = [...(data[tab] || [])].sort((a, b) => done(tab, a) - done(tab, b))
  const tpl = templates()[tab]

  async function mark(x, on) {
    const k = keyOf(tab, x)
    setMarks((m) => ({ ...m, [k]: on }))
    try { await rpc(on ? 'care_mark' : 'care_unmark', on ? { p_customer_id: x.customer_id, p_kind: kind[1], p_ref: x.ref, p_note: '' } : { p_customer_id: x.customer_id, p_kind: kind[1], p_ref: x.ref }) }
    catch (e) { setMarks((m) => ({ ...m, [k]: !on })); toast(e.message || 'Không lưu được', true) }
  }
  async function zalo(x) {
    const ok = await copy(fill(tpl, tab, x))
    toast(ok ? 'Đã chép lời nhắn. Mở Zalo, dán vào ô chat rồi gửi.' : 'Không chép được lời nhắn, hãy chép tay', !ok)
    window.open('https://zalo.me/' + telOf(x.phone), '_blank', 'noopener')
  }

  return html`<div class="col">
    <div class="row"><div class="grow"><h1 style="margin:0">Chăm sóc khách</h1>
      <div class="small muted">Khách cần liên hệ hôm nay. Gọi hoặc nhắn Zalo xong thì bấm "Đã liên hệ".</div></div>
      <button class="ghost sm" onClick=${() => setEditing(true)}>Sửa lời nhắn mẫu</button>
      <button class="ghost sm" disabled=${loading} onClick=${() => { setMarks({}); reload() }}>Tải lại</button></div>
    <div class="care-tabs">${KINDS.map(([k, , ic, label]) => html`<button key=${k} type="button" class=${'care-tab' + (tab === k ? ' on' : '')} onClick=${() => setTab(k)}>
      <span class="care-ic">${ic}</span><span class="grow">${label}</span><b class=${left(k) ? 'care-n' : 'care-n zero'}>${left(k)}</b></button>`)}</div>
    <div class="small muted">${kind[4]}</div>
    ${list.length === 0 ? html`<div class="card muted center" style="padding:28px">Hôm nay không có khách nào trong mục này</div>`
      : html`<div class="care-list">${list.map((x) => {
        const d = done(tab, x)
        return html`<div key=${keyOf(tab, x)} class=${'card care-item' + (d ? ' done' : '')}>
          <div class="care-main">
            <div class="row" style="gap:8px"><a class="care-name" href=${'#/customers/' + x.customer_id}>${x.name}</a><span class="muted small">${x.phone}</span>
              ${d && html`<span class="tag ok">✓ Đã liên hệ</span>`}</div>
            <div class="small">${detail(tab, x)}</div>
            ${!d && html`<div class="care-msg small muted">${fill(tpl, tab, x)}</div>`}
          </div>
          <div class="care-act">
            ${d ? html`<button class="ghost sm" onClick=${() => mark(x, false)}>Bỏ đánh dấu</button>` : html`
              <a class="btn soft sm" href=${'tel:' + telOf(x.phone)}>📞 Gọi</a>
              <button class="soft sm" onClick=${() => zalo(x)}>💬 Zalo</button>
              <button class="sm" onClick=${() => mark(x, true)}>✓ Đã liên hệ</button>`}
          </div>
        </div>`
      })}</div>`}
    ${editing && html`<${TemplateEditor} onClose=${() => setEditing(false)} onSaved=${() => { setEditing(false); redraw((n) => n + 1) }} />`}
  </div>`
}

function TemplateEditor({ onClose, onSaved }) {
  const [t, setT] = useState(templates())
  async function save() {
    const ok = await attempt(async () => { await saveSetting('care_templates', t); return true }, 'Đã lưu lời nhắn mẫu')
    if (ok !== undefined) onSaved()
  }
  return html`<${Modal} title="Lời nhắn mẫu" onClose=${onClose}><div class="col">
    <div class="small muted">Chữ trong ngoặc tự thay: {ten} tên khách, {sanpham} món đã mua, {ngay} ngày mua, {diem} điểm tích lũy.</div>
    ${KINDS.map(([k, , ic, label]) => html`<${Field} key=${k} label=${ic + ' ' + label}>
      <textarea rows="3" value=${t[k]} onInput=${(e) => setT({ ...t, [k]: e.target.value })}></textarea><//>`)}
    <div class="row"><button class="ghost" onClick=${() => setT({ ...TEMPLATES })}>Về mặc định</button><div class="grow"></div>
      <button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}
