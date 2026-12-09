import { html, useState, useEffect, useAsync, q, sb, rpc, vnd, num, fmtDateTime, Loading, Modal, Field, TierBadge, multText, isAdmin, can, attempt, toast,
  formatBirthday, birthdayMonth, isBirthdayToday, birthdayAge, genderLabel, Chips, allRows } from '../lib.js'
import { CustomerForm } from './pos.js'
import { RedeemModal, PointTxTable } from './loyalty.js'
import { AppAccounts } from './appaccounts.js'

export function Customers({ params = [] }) {
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null)
  const [openId, setOpenId] = useState(params[0] ? Number(params[0]) : null)
  const [bdayOnly, setBdayOnly] = useState(false)
  const [limit, setLimit] = useState(300)
  const [total, setTotal] = useState(null)
  const month = new Date().getMonth() + 1
  useEffect(() => { const h = setTimeout(() => setSearch(term.trim()), 300); return () => clearTimeout(h) }, [term])
  useEffect(() => { setLimit(300) }, [search, bdayOnly])
  const { data, loading, reload } = useAsync(async () => {
    // Đọc theo trang 1.000 dòng (máy chủ giới hạn mỗi lần đọc), dừng ở `limit`; đếm tổng để báo đang hiện bao nhiêu
    const build = (sel, opts) => {
      let query = sb.from('customers').select(sel, opts)
      if (search) query = query.or(`name.ilike.%${search}%,phone.ilike.%${search}%`)
      if (bdayOnly) query = query.like('birthday', `%-${String(month).padStart(2, '0')}-%`)
      return query
    }
    const max = bdayOnly ? 2000 : limit
    const [rows, head] = await Promise.all([
      allRows((f, t) => build('*').order('name').order('id').range(f, Math.min(t, max - 1))).then((r) => r.slice(0, max)),
      build('id', { count: 'exact', head: true })
    ])
    setTotal(head.count ?? null)
    return rows
  }, [search, bdayOnly, limit])
  const [tab, setTab] = useState('customers')
  if (tab === 'app') return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Khách hàng</h1></div>
    <${Chips} items=${[['customers', 'Hồ sơ khách hàng'], ['app', 'Tài khoản app khách']]} value=${tab} onChange=${setTab} />
    <${AppAccounts} />
  </div>`
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Khách hàng</h1><button onClick=${() => setEditing({})}>+ Thêm khách</button></div>
    ${can('customers_app') && html`<${Chips} items=${[['customers', 'Hồ sơ khách hàng'], ['app', 'Tài khoản app khách']]} value=${tab} onChange=${setTab} />`}
    <input placeholder="Tìm tên hoặc số điện thoại" value=${term} onInput=${(e) => setTerm(e.target.value)} />
    <div class="chips"><button class=${'chip' + (bdayOnly ? ' on' : '')} onClick=${() => setBdayOnly(!bdayOnly)}>🎂 Sinh nhật tháng ${month}</button></div>
    ${loading && !data ? html`<${Loading} />` : html`<div class="card table-wrap"><table>
      <thead><tr><th>Họ tên</th><th>Số điện thoại</th><th>Ngày sinh</th><th>Địa chỉ</th><th class="right">Điểm</th></tr></thead>
      <tbody>${data.map((c) => html`<tr class="click" onClick=${() => setOpenId(c.id)}><td><b>${c.name}</b>${isBirthdayToday(c.birthday) && html` <span class="tag bad">🎂 Hôm nay</span>`}</td><td>${c.phone}</td>
        <td class="small">${formatBirthday(c.birthday)}</td>
        <td class="small">${c.address}</td><td class="right">${c.points}</td></tr>`)}</tbody></table>
      <div class="row small muted" style="margin-top:8px"><span class="grow">Hiển thị ${num(data.length)}${total != null ? ` / ${num(total)}` : ''} khách${total != null && data.length < total ? '. Gõ tên hoặc SĐT để tìm nhanh.' : ''}</span>
        ${total != null && data.length < total && !bdayOnly && html`<button class="ghost sm" disabled=${loading} onClick=${() => setLimit(limit + 300)}>Tải thêm</button>`}</div></div>`}
    ${editing && html`<${CustomerForm} initial=${editing.id ? editing : null} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
    ${openId && html`<${CustomerDetail} id=${openId} onClose=${() => setOpenId(null)} onEdit=${(c) => { setOpenId(null); setEditing(c) }} />`}
  </div>`
}

function CustomerDetail({ id, onClose, onEdit }) {
  const { data, reload } = useAsync(async () => {
    const [c, orders, txs, standing] = await Promise.all([q(sb.from('customers').select('*').eq('id', id)),
      q(sb.from('orders').select('*').eq('customer_id', id).order('created_at', { ascending: false }).limit(100)),
      q(sb.from('point_transactions').select('*').eq('customer_id', id).order('created_at', { ascending: false }).limit(30)),
      rpc('customer_standing', { p_customer_id: id }).catch(() => null)])
    return { c: c[0], orders, txs, standing }
  }, [id])
  const [redeeming, setRedeeming] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  if (!data?.c) return html`<${Modal} title="Khách hàng" onClose=${onClose}><${Loading} /><//>`
  const spent = data.orders.filter((o) => o.status === 'COMPLETED').reduce((s, o) => s + o.total, 0)
  return html`<${Modal} title=${data.c.name} onClose=${onClose}>
    <div class="col">
      <div class="grid g3"><div class="card"><div class="muted small">SĐT</div><b>${data.c.phone}</b></div>
        <div class="card"><div class="muted small">Điểm tích lũy</div><b>${data.c.points}</b></div>
        <div class="card"><div class="muted small">Đã mua</div><b>${vnd(spent)}</b></div></div>
      <div class="muted small">${[data.c.address, formatBirthday(data.c.birthday) && `Sinh nhật ${formatBirthday(data.c.birthday)}${birthdayAge(data.c.birthday) != null ? ` (${birthdayAge(data.c.birthday)} tuổi)` : ''}`,
        data.c.gender && genderLabel(data.c.gender)].filter(Boolean).join(' • ')}</div>
      ${isBirthdayToday(data.c.birthday) && html`<div class="deal">🎂 Hôm nay là sinh nhật khách!</div>`}
      ${data.standing && html`<div class="card row">
        <div class="grow"><${TierBadge} tier=${data.standing.tier} /> ${data.standing.tier && html`<span class="small">Nhân điểm x${multText(data.standing.tier.multiplier)}</span>`}
          <div class="small muted">Chi tiêu xét hạng: ${vnd(data.standing.spend)}${data.standing.next ? ` • còn ${vnd(data.standing.to_next)} để lên ${data.standing.next.name}` : ''}</div></div></div>`}
      <div class="row"><button class="soft" onClick=${() => onEdit(data.c)}>Sửa thông tin</button>
        <button class="soft" onClick=${() => setRedeeming(true)}>🎁 Đổi quà</button>
        ${can('loyalty') && html`<button class="ghost" onClick=${() => setAdjusting(true)}>Điều chỉnh điểm</button>`}</div>
      <h3>Lịch sử điểm gần đây</h3>
      <${PointTxTable} rows=${data.txs} />
      ${redeeming && html`<${RedeemModal} customer=${data.c} onClose=${() => setRedeeming(false)} onDone=${() => { setRedeeming(false); reload() }} />`}
      ${adjusting && html`<${AdjustModal} c=${data.c} onClose=${() => setAdjusting(false)} onDone=${() => { setAdjusting(false); reload() }} />`}
      <h3>Lịch sử mua hàng</h3>
      <table><tbody>${data.orders.map((o) => html`<tr class="click" onClick=${() => (location.hash = '#/orders/' + o.id)}>
        <td><b>${o.code}</b><div class="muted small">${fmtDateTime(o.created_at)}</div></td>
        <td class="right">${vnd(o.total)} ${o.status === 'CANCELLED' && html`<span class="tag bad">Đã hủy</span>`}</td></tr>`)}</tbody></table>
    </div>
  <//>`
}

/** Điều chỉnh điểm thủ công (quản trị), bắt buộc lý do */
function AdjustModal({ c, onClose, onDone }) {
  const [add, setAdd] = useState(true)
  const [amount, setAmount] = useState(0)
  const [reason, setReason] = useState('')
  async function save() {
    if (!(amount > 0)) return toast('Nhập số điểm', true)
    if (!reason.trim()) return toast('Vui lòng nhập lý do điều chỉnh', true)
    const r = await attempt(() => rpc('adjust_points', { p_customer_id: c.id, p_delta: add ? amount : -amount, p_reason: reason.trim() }), 'Đã điều chỉnh điểm')
    if (r !== undefined) onDone()
  }
  return html`<${Modal} title="Điều chỉnh điểm" onClose=${onClose}><div class="col">
    <div>${c.name} hiện có <b>${num(c.points)}</b> điểm</div>
    <div class="chips"><button class=${'chip' + (add ? ' on' : '')} onClick=${() => setAdd(true)}>Cộng điểm</button>
      <button class=${'chip' + (!add ? ' on' : '')} onClick=${() => setAdd(false)}>Trừ điểm</button></div>
    <${Field} label="Số điểm"><input type="number" min="1" value=${amount || ''} onInput=${(e) => setAmount(Math.max(0, Number(e.target.value) || 0))} /><//>
    <${Field} label="Lý do (bắt buộc)"><input value=${reason} onInput=${(e) => setReason(e.target.value)} /><//>
    ${amount > 0 && html`<div>Sau điều chỉnh: <b>${num(c.points + (add ? amount : -amount))}</b></div>`}
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}
