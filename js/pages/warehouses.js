import { html, useState, useAsync, q, sb, rpc, Loading, Modal, Field, attempt, toast, isAdmin, can, vnd, num } from '../lib.js'

// Quản lý Chi nhánh (cửa hàng) và Kho hàng. Dữ liệu cũ nằm ở "Kho chính" / "Chi nhánh chính".
export function Warehouses() {
  const [editBranch, setEditBranch] = useState(null)
  const [editWh, setEditWh] = useState(null)
  const { data, loading, reload } = useAsync(async () => {
    const [branches, warehouses, values] = await Promise.all([
      q(sb.from('branches').select('*').order('is_default', { ascending: false }).order('id')),
      q(sb.from('warehouses').select('*').order('is_default', { ascending: false }).order('id')),
      rpc('warehouse_inventory_value').catch(() => [])
    ])
    const valOf = Object.fromEntries((values || []).map((v) => [v.warehouse_id, v]))
    return { branches, warehouses, valOf }
  })

  async function setDefaultBranch(b) {
    if (b.is_default) return
    const ok = await attempt(async () => {
      await q(sb.from('branches').update({ is_default: false }).neq('id', b.id))
      await q(sb.from('branches').update({ is_default: true }).eq('id', b.id))
    }, 'Đã đặt chi nhánh mặc định')
    if (ok !== undefined) reload()
  }
  async function setDefaultWh(w) {
    if (w.is_default) return
    const ok = await attempt(async () => {
      await q(sb.from('warehouses').update({ is_default: false }).neq('id', w.id))
      await q(sb.from('warehouses').update({ is_default: true }).eq('id', w.id))
    }, 'Đã đặt kho mặc định')
    if (ok !== undefined) reload()
  }
  async function toggleWhActive(w) {
    if (w.is_default && w.active) return toast('Không thể ẩn kho mặc định', true)
    const ok = await attempt(() => q(sb.from('warehouses').update({ active: !w.active }).eq('id', w.id)), w.active ? 'Đã ẩn kho' : 'Đã bật lại kho')
    if (ok !== undefined) reload()
  }

  if (loading && !data) return html`<${Loading} />`
  const whByBranch = (bid) => data.warehouses.filter((w) => w.branch_id === bid)
  const orphanWh = data.warehouses.filter((w) => !data.branches.some((b) => b.id === w.branch_id))

  const whCard = (w) => {
    const v = data.valOf[w.id] || {}
    return html`<div class=${'wh-item card' + (w.active ? '' : ' muted')} style="padding:10px">
      <div class="row"><b>${w.name}</b>${w.is_default ? html`<span class="tag ok sm">Mặc định</span>` : ''}${!w.active ? html`<span class="tag sm">Đã ẩn</span>` : ''}<span class="grow"></span>
        <span class="muted small">${w.code || ''}</span></div>
      <div class="muted small">Tồn: <b>${num(v.qty || 0)}</b> sp${can('cost') ? html` • Giá trị <b class="pri">${vnd(v.value || 0)}</b>` : ''}</div>
      ${isAdmin() && html`<div class="row" style="margin-top:6px">
        <button class="ghost sm" onClick=${() => setEditWh(w)}>Sửa</button>
        ${!w.is_default && html`<button class="ghost sm" onClick=${() => setDefaultWh(w)}>Đặt mặc định</button>`}
        <button class="ghost sm" onClick=${() => toggleWhActive(w)}>${w.active ? 'Ẩn' : 'Bật lại'}</button>
      </div>`}
    </div>`
  }

  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Chi nhánh & Kho</h1>
      ${isAdmin() && html`<button class="ghost" onClick=${() => setEditWh({ branch_id: data.branches[0]?.id })}>+ Thêm kho</button><button onClick=${() => setEditBranch({})}>+ Thêm chi nhánh</button>`}</div>
    <div class="muted small">Hàng của mỗi kho được tính từ các lô trong kho đó. Dữ liệu cũ nằm ở “Kho chính”.</div>

    ${data.branches.map((b) => html`<div class="card">
      <div class="row"><h2 style="margin:0">🏢 ${b.name}</h2>${b.is_default ? html`<span class="tag ok sm">Mặc định</span>` : ''}${!b.active ? html`<span class="tag sm">Đã ẩn</span>` : ''}<span class="grow"></span>
        ${isAdmin() && html`<button class="ghost sm" onClick=${() => setEditBranch(b)}>Sửa</button>${!b.is_default ? html`<button class="ghost sm" onClick=${() => setDefaultBranch(b)}>Đặt mặc định</button>` : ''}`}</div>
      ${(b.address || b.phone) && html`<div class="muted small">${b.address}${b.address && b.phone ? ' • ' : ''}${b.phone}</div>`}
      <div class="grid g3" style="margin-top:8px">${whByBranch(b.id).map(whCard)}
        ${!whByBranch(b.id).length && html`<div class="muted small">Chi nhánh chưa có kho.</div>`}</div>
    </div>`)}

    ${orphanWh.length > 0 && html`<div class="card"><h2 style="margin:0 0 8px">Kho chưa gán chi nhánh</h2><div class="grid g3">${orphanWh.map(whCard)}</div></div>`}

    ${editBranch && html`<${BranchForm} initial=${editBranch} onClose=${() => setEditBranch(null)} onSaved=${() => { setEditBranch(null); reload() }} />`}
    ${editWh && html`<${WarehouseForm} initial=${editWh} branches=${data.branches} onClose=${() => setEditWh(null)} onSaved=${() => { setEditWh(null); reload() }} />`}
  </div>`
}

function BranchForm({ initial, onClose, onSaved }) {
  const [s, setS] = useState({ name: '', address: '', phone: '', active: true, ...initial })
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value })
  async function save() {
    if (!s.name.trim()) return toast('Vui lòng nhập tên chi nhánh', true)
    const row = { name: s.name.trim(), address: (s.address || '').trim(), phone: (s.phone || '').trim(), active: s.active !== false }
    const ok = await attempt(() => q(s.id ? sb.from('branches').update(row).eq('id', s.id) : sb.from('branches').insert(row)), 'Đã lưu')
    if (ok !== undefined) onSaved()
  }
  return html`<${Modal} title=${s.id ? 'Sửa chi nhánh' : 'Thêm chi nhánh'} onClose=${onClose}><div class="col">
    <${Field} label="Tên chi nhánh"><input value=${s.name} onInput=${set('name')} placeholder="VD: Cửa hàng Quận 1" /><//>
    <${Field} label="Địa chỉ"><input value=${s.address} onInput=${set('address')} /><//>
    <${Field} label="Điện thoại"><input value=${s.phone} onInput=${set('phone')} /><//>
    <label class="row"><input type="checkbox" checked=${s.active !== false} onChange=${(e) => setS({ ...s, active: e.target.checked })} /> Đang hoạt động</label>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}

function WarehouseForm({ initial, branches, onClose, onSaved }) {
  const [s, setS] = useState({ name: '', code: '', branch_id: branches[0]?.id, active: true, ...initial })
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value })
  async function save() {
    if (!s.name.trim()) return toast('Vui lòng nhập tên kho', true)
    const row = { name: s.name.trim(), code: (s.code || '').trim(), branch_id: s.branch_id ? Number(s.branch_id) : null, active: s.active !== false }
    const ok = await attempt(() => q(s.id ? sb.from('warehouses').update(row).eq('id', s.id) : sb.from('warehouses').insert(row)), 'Đã lưu')
    if (ok !== undefined) onSaved()
  }
  return html`<${Modal} title=${s.id ? 'Sửa kho' : 'Thêm kho'} onClose=${onClose}><div class="col">
    <${Field} label="Tên kho"><input value=${s.name} onInput=${set('name')} placeholder="VD: Kho Quận 1" /><//>
    <${Field} label="Mã kho (tùy chọn)"><input value=${s.code} onInput=${set('code')} /><//>
    <${Field} label="Thuộc chi nhánh"><select value=${s.branch_id} onChange=${set('branch_id')}>
      ${branches.map((b) => html`<option value=${b.id}>${b.name}</option>`)}</select><//>
    <label class="row"><input type="checkbox" checked=${s.active !== false} onChange=${(e) => setS({ ...s, active: e.target.checked })} /> Đang hoạt động</label>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}
