import { html, useState, useAsync, q, sb, rpc, app, attempt, toast, Loading, Modal, Field, Tag, emailOf, fmtDateTime,
  PERMISSIONS, PERMISSION_PRESETS, tempAuthClient, warehouseName } from '../lib.js'

const presetOf = (perms) => {
  const set = [...(perms || [])].sort().join(',')
  return PERMISSION_PRESETS.find(([, p]) => [...p].sort().join(',') === set)?.[0]
}
const permLabel = (k) => (PERMISSIONS.find((p) => p[0] === k) || [k, k])[1]

/** Nhân viên & phân quyền (chỉ quản trị viên) */
export function Staff() {
  const { data, loading, reload } = useAsync(() => q(sb.from('users').select('*').not('auth_id', 'is', null).order('id')))
  const [editing, setEditing] = useState(null)      // {} = tạo mới, user = sửa
  const [resetting, setResetting] = useState(null)
  async function remove(u) {
    if (!confirm(`Xóa tài khoản "${u.full_name}" (@${u.username})? Người này không đăng nhập được nữa. Hóa đơn cũ vẫn giữ tên người bán.`)) return
    if (await attempt(() => rpc('admin_remove_staff', { p_user_id: u.id }), 'Đã xóa nhân viên') !== undefined) reload()
  }
  async function toggle(u) {
    const r = await attempt(() => rpc('admin_save_staff', { p: { id: u.id, role: u.role, permissions: u.permissions || [], active: !u.active } }),
      u.active ? 'Đã khóa tài khoản' : 'Đã kích hoạt')
    if (r !== undefined) reload()
  }
  return html`<div class="col" style="max-width:980px">
    <div class="row"><h1 class="grow" style="margin:0">Nhân viên & phân quyền</h1><button onClick=${() => setEditing({})}>+ Thêm nhân viên</button></div>
    <div class="card small muted">Quản trị viên có mọi quyền. Nhân viên mặc định được bán hàng, xem đơn hàng, sản phẩm, khách hàng; các quyền khác bật theo từng người.
      Máy chủ kiểm tra lại quyền ở mọi thao tác, kể cả trên app quản lý. Nhân viên tự đăng ký (nếu có) sẽ nằm ở trạng thái <b>Chờ duyệt</b>.</div>
    ${loading && !data ? html`<${Loading} />` : html`<div class="card table-wrap"><table>
      <thead><tr><th>Nhân viên</th><th>Vai trò & quyền</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${data.map((u) => {
        const me = u.auth_id === app.user.auth_id
        const preset = presetOf(u.permissions)
        return html`<tr>
          <td><b>${u.full_name}</b>${me ? ' (bạn)' : ''}<div class="small muted">@${u.username}</div></td>
          <td>${u.role === 'ADMIN' ? html`<${Tag} cls="pri">Quản trị viên (mọi quyền)<//>`
            : html`<${Tag}>${preset || 'Nhân viên'}<//>
              <div class="small muted">${(u.permissions || []).length ? (u.permissions || []).map(permLabel).join(', ') : 'Chỉ bán hàng cơ bản'}</div>`}${u.warehouse_id ? html`<div class="small muted">🏪 ${warehouseName(u.warehouse_id) || 'Kho #' + u.warehouse_id}</div>` : ''}</td>
          <td>${u.active ? html`<${Tag} cls="ok">Đang hoạt động<//>` : html`<${Tag} cls="warn">Chờ duyệt / Đã khóa<//>`}</td>
          <td class="right" style="white-space:nowrap">
            <button class="soft sm" onClick=${() => setEditing(u)}>Sửa quyền</button>
            <button class="ghost sm" onClick=${() => setResetting(u)}>Đặt lại mật khẩu</button>
            ${!me && html`<button class="ghost sm" onClick=${() => toggle(u)}>${u.active ? 'Khóa' : 'Kích hoạt'}</button>
              <button class="ghost sm" onClick=${() => remove(u)}>Xóa</button>`}</td></tr>`
      })}</tbody></table></div>`}
    ${editing && html`<${StaffForm} u=${editing} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
    ${resetting && html`<${ResetPassword} u=${resetting} onClose=${() => setResetting(null)} />`}
  </div>`
}

function StaffForm({ u, onClose, onSaved }) {
  const isNew = !u.id
  const me = !isNew && u.auth_id === app.user.auth_id
  const [f, setF] = useState({ full_name: u.full_name || '', username: u.username || '', password: '', role: u.role || 'STAFF',
    active: isNew ? true : u.active, permissions: [...(u.permissions || [])], warehouse_id: u.warehouse_id || '' })
  const warehouses = (app.locations?.warehouses || [])
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const togglePerm = (k) => set('permissions', f.permissions.includes(k) ? f.permissions.filter((x) => x !== k) : [...f.permissions, k])
  async function save() {
    if (!f.full_name.trim()) return toast('Vui lòng nhập họ tên', true)
    setBusy(true)
    try {
      let id = u.id
      if (isNew) {
        const username = f.username.trim().toLowerCase()
        if (!/^[a-z0-9._]{3,30}$/.test(username)) throw new Error('Tên đăng nhập 3-30 ký tự: chữ không dấu, số, dấu chấm, gạch dưới')
        if (f.password.length < 6) throw new Error('Mật khẩu cần ít nhất 6 ký tự')
        // Tạo tài khoản bằng phiên tạm -> quản trị viên không bị đăng xuất
        const { data, error } = await tempAuthClient().auth.signUp({ email: emailOf(username), password: f.password,
          options: { data: { username, full_name: f.full_name.trim() } } })
        if (error) throw new Error(/already|registered|exists/i.test(error.message) ? `Tên đăng nhập "${username}" đã có người dùng` : error.message)
        const rows = await q(sb.from('users').select('id').eq('auth_id', data.user.id))
        if (!rows[0]) throw new Error('Đã tạo tài khoản nhưng chưa thấy hồ sơ nhân viên. Tải lại trang rồi sửa quyền cho người này.')
        id = rows[0].id
      }
      await rpc('admin_save_staff', { p: { id, full_name: f.full_name.trim(), role: f.role, active: f.active,
        permissions: f.role === 'ADMIN' ? [] : f.permissions, warehouse_id: f.warehouse_id || null } })
      toast(isNew ? `Đã tạo tài khoản @${f.username.trim().toLowerCase()}` : 'Đã lưu')
      onSaved()
    } catch (e) { toast(e.message, true) } finally { setBusy(false) }
  }
  return html`<${Modal} title=${isNew ? 'Thêm nhân viên' : 'Sửa nhân viên: ' + u.full_name} onClose=${onClose} wide><div class="col">
    <div class="grid g2">
      <${Field} label="Họ tên"><input value=${f.full_name} onInput=${(e) => set('full_name', e.target.value)} /><//>
      ${isNew ? html`<${Field} label="Tên đăng nhập"><input placeholder="vd: lan.thungan" value=${f.username} onInput=${(e) => set('username', e.target.value)} /><//>`
        : html`<${Field} label="Tên đăng nhập"><input value=${'@' + u.username} disabled /><//>`}
    </div>
    ${isNew && html`<${Field} label="Mật khẩu ban đầu (ít nhất 6 ký tự; nhân viên tự đổi sau)"><input type="text" value=${f.password} onInput=${(e) => set('password', e.target.value)} /><//>`}
    <${Field} label="Vai trò"><div class="chips">
      <button class=${'chip' + (f.role === 'STAFF' ? ' on' : '')} disabled=${me} onClick=${() => set('role', 'STAFF')}>Nhân viên (theo quyền bên dưới)</button>
      <button class=${'chip' + (f.role === 'ADMIN' ? ' on' : '')} disabled=${me} onClick=${() => set('role', 'ADMIN')}>Quản trị viên (mọi quyền)</button></div><//>
    ${f.role === 'STAFF' && html`<div class="col card" style="padding:10px">
      <div class="row"><b class="grow">Quyền</b><span class="small muted">Mẫu nhanh:</span>
        ${PERMISSION_PRESETS.map(([name, perms]) => html`<button class="soft sm" onClick=${() => set('permissions', [...perms])}>${name}</button>`)}
        <button class="ghost sm" onClick=${() => set('permissions', [])}>Bỏ hết</button></div>
      <div class="small muted">Mọi nhân viên luôn được: bán hàng, xem đơn hàng, sản phẩm, khách hàng, hạn sử dụng, xác minh tài khoản app khách, giao quà.</div>
      <div class="grid g2">${PERMISSIONS.map(([k, label, desc]) => html`<label class="row" style="align-items:flex-start;cursor:pointer">
        <input type="checkbox" style="width:auto;margin-top:3px" checked=${f.permissions.includes(k)} onChange=${() => togglePerm(k)} />
        <div><b>${label}</b>${desc && html`<div class="small muted">${desc}</div>`}</div></label>`)}</div>
    </div>`}
    ${warehouses.length > 0 && html`<${Field} label=${f.role === 'ADMIN' ? 'Kho khi đăng nhập (admin tự chuyển kho khác được)' : 'Kho làm việc (nhân viên chỉ bán & nhập ở kho này)'}>
      <select value=${f.warehouse_id} onChange=${(e) => set('warehouse_id', e.target.value)}>
        <option value="">— Kho mặc định của cửa hàng —</option>
        ${warehouses.map((w) => html`<option value=${w.id}>🏪 ${w.name}</option>`)}
      </select><//>`}
    <label class="row"><input type="checkbox" style="width:auto" checked=${f.active} disabled=${me} onChange=${(e) => set('active', e.target.checked)} />Đang hoạt động (bỏ chọn để khóa)</label>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button>
      <button disabled=${busy} onClick=${save}>${busy ? 'Đang lưu...' : isNew ? 'Tạo tài khoản' : 'Lưu'}</button></div>
  </div><//>`
}

function ResetPassword({ u, onClose }) {
  const [pw, setPw] = useState('')
  async function go() {
    if (pw.length < 6) return toast('Mật khẩu cần ít nhất 6 ký tự', true)
    const r = await attempt(() => rpc('admin_reset_password', { p_user_id: u.id, p_password: pw }), `Đã đặt lại mật khẩu cho @${u.username}`)
    if (r !== undefined) onClose()
  }
  return html`<${Modal} title=${'Đặt lại mật khẩu: ' + u.full_name} onClose=${onClose}><div class="col">
    <${Field} label="Mật khẩu mới (ít nhất 6 ký tự)"><input type="text" value=${pw} onInput=${(e) => setPw(e.target.value)} /><//>
    <div class="small muted">Các thiết bị đang đăng nhập bằng tài khoản này sẽ phải đăng nhập lại.</div>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${go}>Đặt lại</button></div>
  </div><//>`
}
