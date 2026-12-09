import { html, useState, useEffect, useAsync, q, sb, rpc, num, fmtDateTime, toast, attempt, Loading, Modal, Field, Tag, Chips,
  isAdmin, formatBirthday, genderLabel } from '../lib.js'

const STATUSES = [['all', 'Tất cả'], ['pending', 'Chờ xác minh'], ['linked', 'Đã liên kết'], ['locked', 'Đã khóa']]
const isTempPhone = (p) => !p || p.startsWith('0000') || p.startsWith('005')

/** Tài khoản khách đã đăng ký trên app khách (quyền 'customers_app') */
export function AppAccounts() {
  const [status, setStatus] = useState('all')
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null)
  useEffect(() => { const h = setTimeout(() => setSearch(term.trim()), 300); return () => clearTimeout(h) }, [term])
  const { data, loading, reload } = useAsync(() => rpc('staff_customer_accounts', { p_status: status, p_search: search }), [status, search])
  return html`<div class="col">
    <div class="small muted">Khách tự đăng ký trên app khách bằng số điện thoại. Tài khoản <b>chờ xác minh</b> chưa gắn với hồ sơ khách tại shop nên chưa thấy điểm và chưa đổi quà được:
      nhân viên quét mã xác minh trên app của khách (trang Mã app khách), hoặc liên kết thủ công ở đây.</div>
    <input placeholder="Tìm theo SĐT hoặc tên" value=${term} onInput=${(e) => setTerm(e.target.value)} />
    <${Chips} items=${STATUSES} value=${status} onChange=${setStatus} />
    ${loading && !data ? html`<${Loading} />` : !data.length ? html`<div class="muted">Không có tài khoản nào</div>` : html`<div class="card table-wrap"><table>
      <thead><tr><th>Tài khoản app</th><th>Hồ sơ khách tại shop</th><th>Đăng ký</th><th>Đăng nhập gần nhất</th></tr></thead>
      <tbody>${data.map((a) => html`<tr class="click" onClick=${() => setOpen(a)}>
        <td><b>${a.phone}</b>${a.locked && html` <${Tag} cls="bad">Đã khóa<//>`}<div class="small muted">${a.full_name}</div></td>
        <td>${a.customer_id ? html`${a.customer_name} <span class="small muted">• ${num(a.points)} điểm</span>` : html`<${Tag} cls="warn">Chờ xác minh<//>`}</td>
        <td class="small">${fmtDateTime(a.created_at)}</td>
        <td class="small">${a.last_sign_in ? fmtDateTime(a.last_sign_in) : '-'}</td></tr>`)}</tbody></table>
      ${data.length >= 500 && html`<div class="small muted" style="padding:8px">Hiển thị 500 tài khoản mới nhất, hãy tìm theo SĐT / tên.</div>`}</div>`}
    ${open && html`<${AccountModal} a=${open} onClose=${() => setOpen(null)} onChanged=${() => { setOpen(null); reload() }} />`}
  </div>`
}

function AccountModal({ a, onClose, onChanged }) {
  const [mode, setMode] = useState('')        // '' | link | password
  const [pw, setPw] = useState('')
  async function act(fn, ok) { if (await attempt(fn, ok) !== undefined) onChanged() }
  return html`<${Modal} title=${'Tài khoản app: ' + a.phone} onClose=${onClose}><div class="col">
    <div class="grid g2">
      <div><div class="small muted">Tên khách tự khai</div><b>${a.full_name || '-'}</b></div>
      <div><div class="small muted">Ngày sinh / giới tính</div>${[formatBirthday(a.birthday), a.gender && genderLabel(a.gender)].filter(Boolean).join(' • ') || '-'}</div>
      <div><div class="small muted">Đăng ký lúc</div>${fmtDateTime(a.created_at)}</div>
      <div><div class="small muted">Đăng nhập gần nhất</div>${a.last_sign_in ? fmtDateTime(a.last_sign_in) : '-'}</div>
    </div>
    <div class="card" style="padding:10px">${a.customer_id
      ? html`<div class="row"><div class="grow"><div class="small muted">Đã liên kết với hồ sơ khách</div><b>${a.customer_name}</b> • ${a.customer_phone} • ${num(a.points)} điểm
          ${a.verified_at && html`<div class="small muted">Xác minh lúc ${fmtDateTime(a.verified_at)}</div>`}</div>
          <a href=${'#/customers/' + a.customer_id}>Mở hồ sơ →</a></div>`
      : html`<${Tag} cls="warn">Chờ xác minh<//> <span class="small">Chưa gắn với hồ sơ khách nào</span>`}</div>
    ${a.locked && html`<div class="card bad small">Tài khoản đang bị khóa: khách không đăng nhập được app.</div>`}

    ${mode === 'link' && html`<${LinkPicker} a=${a} onDone=${onChanged} onCancel=${() => setMode('')} />`}
    ${mode === 'password' && html`<div class="col card" style="padding:10px">
      <${Field} label="Mật khẩu mới cho khách (ít nhất 6 ký tự)"><input type="text" value=${pw} onInput=${(e) => setPw(e.target.value)} /><//>
      <div class="small muted">Báo mật khẩu mới cho khách; khách đăng nhập lại rồi tự đổi trong app (Thành viên › Đổi mật khẩu).</div>
      <div class="row"><div class="grow"></div><button class="ghost" onClick=${() => setMode('')}>Thôi</button>
        <button onClick=${() => pw.length < 6 ? toast('Mật khẩu cần ít nhất 6 ký tự', true)
          : act(() => rpc('staff_reset_customer_password', { p_auth_id: a.auth_id, p_password: pw }), 'Đã đặt lại mật khẩu')}>Đặt lại</button></div></div>`}

    ${mode === '' && html`<div class="row" style="flex-wrap:wrap">
      ${a.customer_id
        ? html`<button class="ghost" onClick=${() => confirm(`Hủy liên kết tài khoản ${a.phone} với hồ sơ "${a.customer_name}"? Khách sẽ không thấy điểm cho tới khi được xác minh lại.`)
            && act(() => rpc('staff_unlink_account', { p_auth_id: a.auth_id }), 'Đã hủy liên kết')}>Hủy liên kết</button>`
        : html`<button onClick=${() => setMode('link')}>Liên kết với hồ sơ khách</button>`}
      <button class="soft" onClick=${() => setMode('password')}>Đặt lại mật khẩu</button>
      <button class="ghost" onClick=${() => act(() => rpc('staff_lock_account', { p_auth_id: a.auth_id, p_locked: !a.locked }), a.locked ? 'Đã mở khóa' : 'Đã khóa tài khoản')}>
        ${a.locked ? 'Mở khóa' : 'Khóa đăng nhập'}</button>
      ${isAdmin() && html`<button class="ghost" onClick=${() => confirm(`Xóa tài khoản app ${a.phone}? Hồ sơ khách, điểm và hóa đơn tại shop vẫn giữ nguyên; khách phải đăng ký lại nếu muốn dùng app.`)
        && act(() => rpc('admin_delete_customer_account', { p_auth_id: a.auth_id }), 'Đã xóa tài khoản app')}>Xóa tài khoản app</button>`}
    </div>`}
  </div><//>`
}

/** Chọn hồ sơ khách để liên kết: gợi ý theo SĐT trùng, rồi khách dùng số tạm có tên giống */
function LinkPicker({ a, onDone, onCancel }) {
  const [term, setTerm] = useState(a.full_name || '')
  const [found, setFound] = useState([])
  const suggest = useAsync(async () => {
    const same = await q(sb.from('customers').select('id,name,phone,points').eq('phone', a.phone).limit(1))
    const nm = (a.full_name || '').trim()
    const byName = nm.length >= 2 ? await q(sb.from('customers').select('id,name,phone,points').ilike('name', `%${nm}%`).limit(10)) : []
    return [...same, ...byName.filter((c) => isTempPhone(c.phone) && !same.some((x) => x.id === c.id))]
  }, [])
  useEffect(() => {
    const t = term.trim()
    if (t.length < 2) { setFound([]); return }
    const h = setTimeout(() => q(sb.from('customers').select('id,name,phone,points').or(`name.ilike.%${t}%,phone.ilike.%${t}%`).limit(10)).then(setFound).catch(() => {}), 300)
    return () => clearTimeout(h)
  }, [term])
  async function link(c) {
    const note = c.phone === a.phone ? '' : `\n\nHồ sơ này đang dùng ${c.phone ? 'số tạm ' + c.phone : 'không có số'}: sẽ được đổi thành số thật ${a.phone}.`
    if (!confirm(`Liên kết tài khoản app ${a.phone} với hồ sơ "${c.name}" (${num(c.points)} điểm)?${note}`)) return
    const r = await attempt(() => rpc('staff_link_account', { p_auth_id: a.auth_id, p_customer_id: c.id }))
    if (r) { toast(`Đã liên kết với ${r.name}${r.phone_updated ? `, đã cập nhật SĐT thành ${r.phone}` : ''}`); onDone() }
  }
  const row = (c, tag) => html`<div class="row click" style="padding:8px;border:1px solid var(--line);border-radius:10px;cursor:pointer" onClick=${() => link(c)}>
    <div class="grow"><b>${c.name}</b> <span class="small muted">${c.phone || '(không có số)'} • ${num(c.points)} điểm</span></div>
    ${tag && html`<${Tag} cls="ok">${tag}<//>`}<span class="small">Chọn</span></div>`
  return html`<div class="col card" style="padding:10px">
    <b>Liên kết với hồ sơ khách</b>
    <div class="small muted">Được liên kết khi SĐT hồ sơ trùng SĐT tài khoản, hoặc hồ sơ đang dùng số tạm (0000… / 005…, khách chuyển từ KiotViet) - số tạm sẽ được thay bằng số thật.</div>
    ${(suggest.data || []).length > 0 && html`<div class="small"><b>Gợi ý</b></div>
      ${suggest.data.map((c) => row(c, c.phone === a.phone ? 'Trùng SĐT' : 'Số tạm, tên giống'))}`}
    <${Field} label="Tìm hồ sơ khách"><input placeholder="Tên hoặc SĐT" value=${term} onInput=${(e) => setTerm(e.target.value)} /><//>
    ${found.map((c) => row(c))}
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onCancel}>Thôi</button></div>
  </div>`
}
