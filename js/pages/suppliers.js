import { html, useState, useAsync, q, sb, Loading, Modal, Field, attempt, toast, isAdmin } from '../lib.js'

export function Suppliers() {
  const [editing, setEditing] = useState(null)
  const { data, loading, reload } = useAsync(() => q(sb.from('suppliers').select('*').order('name')))
  async function remove(s) {
    if (!confirm(`Xóa nhà cung cấp "${s.name}"? Các phiếu nhập cũ vẫn được giữ nguyên.`)) return
    const ok = await attempt(() => q(sb.from('suppliers').delete().eq('id', s.id)), 'Đã xóa')
    if (ok !== undefined) reload()
  }
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Nhà cung cấp</h1><button onClick=${() => setEditing({})}>+ Thêm</button></div>
    ${loading && !data ? html`<${Loading} />` : html`<div class="card table-wrap"><table>
      <thead><tr><th>Tên</th><th>Điện thoại</th><th>Địa chỉ</th><th>Ghi chú</th><th></th></tr></thead>
      <tbody>${data.map((s) => html`<tr><td><b>${s.name}</b></td><td>${s.phone}</td><td class="small">${s.address}</td><td class="small muted">${s.note}</td>
        <td class="right nowrap"><button class="ghost sm" onClick=${() => setEditing(s)}>Sửa</button>
          ${isAdmin() && html` <button class="ghost sm" onClick=${() => remove(s)}>Xóa</button>`}</td></tr>`)}</tbody></table></div>`}
    ${editing && html`<${SupplierForm} initial=${editing} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
  </div>`
}

function SupplierForm({ initial, onClose, onSaved }) {
  const [s, setS] = useState({ name: '', phone: '', address: '', note: '', ...initial })
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value })
  async function save() {
    if (!s.name.trim()) return toast('Vui lòng nhập tên nhà cung cấp', true)
    const row = { name: s.name.trim(), phone: s.phone.trim(), address: s.address.trim(), note: s.note.trim() }
    const ok = await attempt(() => q(s.id ? sb.from('suppliers').update(row).eq('id', s.id) : sb.from('suppliers').insert(row)), 'Đã lưu')
    if (ok !== undefined) onSaved()
  }
  return html`<${Modal} title=${s.id ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp'} onClose=${onClose}>
    <div class="col">
      <${Field} label="Tên nhà cung cấp"><input value=${s.name} onInput=${set('name')} /><//>
      <${Field} label="Điện thoại"><input value=${s.phone} onInput=${set('phone')} /><//>
      <${Field} label="Địa chỉ"><input value=${s.address} onInput=${set('address')} /><//>
      <${Field} label="Ghi chú"><textarea rows="2" value=${s.note} onInput=${set('note')}></textarea><//>
      <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
    </div>
  <//>`
}
