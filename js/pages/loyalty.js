import { html, useState, useEffect, useAsync, rpc, q, sb, vnd, num, fmtDate, fmtDateTime, dayStart, DAY, toast, attempt,
  Modal, Field, Loading, Chips, Stat, MoneyInput, DateInput, Tag, TierBadge, loyalty, saveSetting, multText, TX_LABELS, isAdmin, can, app } from '../lib.js'

const TABS = [['overview', 'Tổng quan'], ['config', 'Cấu hình'], ['engage', 'Điểm thưởng web'], ['tiers', 'Hạng'], ['promos', 'Khuyến mại'], ['gifts', 'Quà tặng'], ['history', 'Lịch sử điểm']]

export function Loyalty() {
  const [tab, setTab] = useState('overview')
  const cfg = loyalty()
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Tích điểm & khuyến mại</h1><${Tag} cls=${cfg.enabled ? 'ok' : 'bad'}>${cfg.enabled ? 'Đang bật' : 'Đang tắt'}<//></div>
    <${Chips} items=${TABS} value=${tab} onChange=${setTab} />
    ${tab === 'overview' && html`<${Overview} onPromo=${() => setTab('promos')} />`}
    ${tab === 'config' && html`<${Config} />`}
    ${tab === 'engage' && html`<${Engage} />`}
    ${tab === 'tiers' && html`<${Tiers} />`}
    ${tab === 'promos' && html`<${Promos} />`}
    ${tab === 'gifts' && html`<${Gifts} />`}
    ${tab === 'history' && html`<${History} />`}
  </div>`
}

/** Điểm thưởng trên web khách: điểm danh mỗi ngày, đánh giá / yêu thích sản phẩm đã mua
 *  (server/danh_gia_yeu_thich_diem_danh.sql + server/diem_thich_san_pham.sql) */
function Engage() {
  const cur = { checkin_enabled: true, checkin_points: 1, checkin_bonus7: 5, review_points: 5, like_points: 1, ...(app.settings.engage || {}) }
  const [f, setF] = useState(cur)
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const int = (v) => Math.max(0, Math.min(1000, Math.floor(Number(v) || 0)))
  async function save() {
    const v = { checkin_enabled: !!f.checkin_enabled, checkin_points: int(f.checkin_points), checkin_bonus7: int(f.checkin_bonus7),
      review_points: int(f.review_points), like_points: int(f.like_points) }
    if (await attempt(async () => { await saveSetting('engage', v); return true }, 'Đã lưu điểm thưởng') !== undefined) setF(v)
  }
  return html`<div class="card col"><h2 style="margin:0">Điểm thưởng trên web khách</h2>
    <div class="small muted">Chỉ khách đã xác minh tài khoản mới nhận điểm. Đánh giá và yêu thích chỉ tính với sản phẩm khách đã mua (đơn hoàn tất),
      mỗi sản phẩm chỉ thưởng một lần (bỏ thích rồi thích lại không được cộng thêm). Đặt 0 để tắt.</div>
    <label class="row"><input type="checkbox" checked=${f.checkin_enabled} onChange=${(e) => set('checkin_enabled', e.target.checked)} style="width:auto" />Bật điểm danh mỗi ngày</label>
    <div class="grid g2">
      <${Field} label="Điểm mỗi lần điểm danh"><input type="number" min="0" value=${f.checkin_points} onInput=${(e) => set('checkin_points', e.target.value)} /><//>
      <${Field} label="Thưởng thêm ngày thứ 7 liên tiếp"><input type="number" min="0" value=${f.checkin_bonus7} onInput=${(e) => set('checkin_bonus7', e.target.value)} /><//>
      <${Field} label="Điểm khi viết đánh giá sản phẩm đã mua"><input type="number" min="0" value=${f.review_points} onInput=${(e) => set('review_points', e.target.value)} /><//>
      <${Field} label="Điểm khi bấm yêu thích sản phẩm đã mua"><input type="number" min="0" value=${f.like_points} onInput=${(e) => set('like_points', e.target.value)} /><//>
    </div>
    <div class="row"><div class="grow"></div><button onClick=${save}>Lưu điểm thưởng</button></div>
  </div>`
}

function Overview({ onPromo }) {
  const { data, loading, error } = useAsync(() => rpc('loyalty_overview'))
  const pv = loyalty().pointValue
  if (loading && !data) return html`<${Loading} />`
  if (error) return html`<div class="card bad">${error}</div>`
  return html`<div class="col">
    <div class="grid g4">
      <${Stat} label="Điểm đang lưu hành" value=${num(data.circulating)} sub=${'≈ ' + vnd(data.circulating * pv)} />
      <${Stat} label="Đã tích (30 ngày)" value=${'+' + num(data.earned30)} />
      <${Stat} label="Đã dùng (30 ngày)" value=${num(data.used30)} sub=${'≈ ' + vnd(data.used30 * pv)} />
      <${Stat} label="Khuyến mại đang chạy" value=${num(data.running_promotions)} />
    </div>
    <div class="card"><h2>Phân bố hạng thành viên</h2>
      <div class="table-wrap"><table><thead><tr><th>Hạng</th><th class="right">Số khách</th><th class="right">Tổng chi tiêu</th><th class="right">TB / khách</th></tr></thead>
      <tbody>${data.tiers.map((t) => html`<tr><td><${TierBadge} tier=${t} /> <span class="small muted">từ ${vnd(t.min_spend)} • x${multText(t.multiplier)}</span></td>
        <td class="right">${num(t.count)}</td><td class="right">${num(t.spend)}</td><td class="right">${t.count ? num(Math.round(t.spend / t.count)) : '-'}</td></tr>`)}</tbody></table></div>
    </div>
    <div class="card col"><h2 style="margin:0">Gợi ý khuyến mại từ dữ liệu của bạn</h2>
      <div><b>${num(data.near_next)} khách chỉ còn cách hạng tiếp theo không quá 30% mức chi tiêu</b>
        <div class="small muted">Nên có khuyến mại "nhân điểm" hoặc quà khi lên hạng để kích thích mua thêm.</div></div>
      <div><b>${num(data.with_points)} khách đang có điểm chưa dùng (tổng ${num(data.points_unused)} điểm)</b>
        <div class="small muted">Nhắc khách đổi điểm hoặc tạo đợt "nhân điểm" để khách quay lại tiêu điểm.</div></div>
      <div class="row"><div class="grow"></div><button class="soft" onClick=${onPromo}>Tạo khuyến mại →</button></div>
    </div>
  </div>`
}

function Config() {
  const [c, setC] = useState({ ...loyalty() })
  const set = (k, v) => setC((o) => ({ ...o, [k]: v }))
  async function save() {
    if (c.earnStep <= 0 || c.pointValue <= 0) return toast('Mức chi tiêu và giá trị điểm phải lớn hơn 0', true)
    if (c.maxRedeemPercent < 1 || c.maxRedeemPercent > 100) return toast('Tỷ lệ tối đa phải từ 1 đến 100%', true)
    await attempt(() => saveSetting('loyalty', c), 'Đã lưu cấu hình tích điểm')
  }
  return html`<div class="card col" style="max-width:640px">
    <label class="row"><input type="checkbox" checked=${c.enabled} onChange=${(e) => set('enabled', e.target.checked)} style="width:auto" />
      <b>Bật tích điểm</b><span class="small muted">Tắt: không cộng điểm, không dùng điểm khi thanh toán, không đổi quà</span></label>
    <${Field} label="Chi tiêu bao nhiêu được 1 điểm"><${MoneyInput} value=${c.earnStep} onChange=${(v) => set('earnStep', v)} /><//>
    <${Field} label="Giá trị 1 điểm khi dùng"><${MoneyInput} value=${c.pointValue} onChange=${(v) => set('pointValue', v)} /><//>
    <div class="grid g2">
      <${Field} label="Số điểm tối thiểu mỗi lần dùng (0 = không giới hạn)"><input type="number" min="0" value=${c.minRedeemPoints} onInput=${(e) => set('minRedeemPoints', Number(e.target.value) || 0)} /><//>
      <${Field} label="Tối đa % giá trị đơn trả bằng điểm"><input type="number" min="1" max="100" value=${c.maxRedeemPercent} onInput=${(e) => set('maxRedeemPercent', Number(e.target.value) || 0)} /><//>
    </div>
    <${Field} label="Hạn dùng voucher đổi điểm (ngày, 0 = không hết hạn)"><input type="number" min="0" value=${c.voucherDays ?? 30} onInput=${(e) => set('voucherDays', Math.max(0, Number(e.target.value) || 0))} /><//>
    <${Field} label="Hạng tính theo chi tiêu"><${Chips} items=${[[0, 'Toàn thời gian'], [6, '6 tháng'], [12, '12 tháng'], [24, '24 tháng']]} value=${c.tierMonths} onChange=${(v) => set('tierMonths', v)} /><//>
    <div class="small muted">Ví dụ: đơn ${vnd(500000)} → hạng thường được ${c.earnStep > 0 ? Math.floor(500000 / c.earnStep) : 0} điểm; 100 điểm dùng được ${vnd(100 * c.pointValue)}
      (hoàn lại ≈ ${c.earnStep > 0 ? (c.pointValue * 100 / c.earnStep).toFixed(2) : 0}% giá trị đơn).</div>
    <div class="row"><div class="grow"></div><button onClick=${save}>Lưu cấu hình</button></div>
  </div>`
}

const COLORS = ['#6B7280', '#94A3B8', '#D4A017', '#2B7BE4', '#9333EA', '#E11D48', '#16A34A', '#0F766E']

function Tiers() {
  const { data, loading, reload } = useAsync(() => q(sb.from('loyalty_tiers').select('*').order('min_spend')))
  const [editing, setEditing] = useState(null)
  async function remove(t) {
    if (data.length <= 1) return toast('Cần giữ ít nhất một hạng', true)
    if (!confirm(`Xóa hạng "${t.name}"?`)) return
    if (await attempt(() => q(sb.from('loyalty_tiers').delete().eq('id', t.id)), 'Đã xóa hạng') !== undefined) reload()
  }
  if (loading && !data) return html`<${Loading} />`
  return html`<div class="col">
    <div class="small muted">Khách đạt mức chi tiêu của hạng nào thì được nhân điểm theo hệ số của hạng đó. Hạng thấp nhất nên có mức 0đ.</div>
    <div class="card table-wrap"><table><thead><tr><th>Hạng</th><th class="right">Chi tiêu từ</th><th class="right">Nhân điểm</th><th></th></tr></thead>
      <tbody>${data.map((t) => html`<tr><td><${TierBadge} tier=${t} /></td><td class="right">${vnd(t.min_spend)}</td><td class="right">x${multText(t.multiplier)}</td>
        <td class="right"><button class="ghost sm" onClick=${() => setEditing(t)}>Sửa</button> <button class="ghost sm" onClick=${() => remove(t)}>Xóa</button></td></tr>`)}</tbody></table></div>
    <div><button class="soft" onClick=${() => setEditing({ name: '', min_spend: 0, multiplier: 1, color: COLORS[0] })}>+ Thêm hạng</button></div>
    ${editing && html`<${TierForm} t=${editing} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
  </div>`
}

function TierForm({ t, onClose, onSaved }) {
  const [f, setF] = useState({ ...t })
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  async function save() {
    const m = Number(String(f.multiplier).replace(',', '.'))
    if (!f.name.trim()) return toast('Vui lòng nhập tên hạng', true)
    if (!(m >= 0.1 && m <= 10)) return toast('Hệ số nhân điểm phải từ 0,1 đến 10', true)
    const row = { name: f.name.trim(), min_spend: f.min_spend, multiplier: m, color: f.color }
    const r = await attempt(() => f.id ? q(sb.from('loyalty_tiers').update(row).eq('id', f.id)) : q(sb.from('loyalty_tiers').insert(row)), 'Đã lưu hạng')
    if (r !== undefined) onSaved()
  }
  return html`<${Modal} title=${f.id ? 'Sửa hạng' : 'Thêm hạng'} onClose=${onClose}><div class="col">
    <${Field} label="Tên hạng"><input value=${f.name} onInput=${(e) => set('name', e.target.value)} /><//>
    <${Field} label="Chi tiêu tối thiểu"><${MoneyInput} value=${f.min_spend} onChange=${(v) => set('min_spend', v)} /><//>
    <${Field} label="Hệ số nhân điểm"><input value=${f.multiplier} onInput=${(e) => set('multiplier', e.target.value)} /><//>
    <${Field} label="Màu nhãn"><div class="row">${COLORS.map((c) => html`<span onClick=${() => set('color', c)}
      style=${`width:28px;height:28px;border-radius:50%;cursor:pointer;background:${c};outline:${f.color === c ? '3px solid #222' : 'none'}`}></span>`)}</div><//>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}

function Promos() {
  const { data, loading, reload } = useAsync(() => q(sb.from('promotions').select('*').order('end_at', { ascending: false })))
  const [editing, setEditing] = useState(null)
  const now = Date.now()
  async function remove(p) {
    if (!confirm(`Xóa "${p.name}"? Điểm khách đã được cộng không thay đổi.`)) return
    if (await attempt(() => q(sb.from('promotions').delete().eq('id', p.id)), 'Đã xóa') !== undefined) reload()
  }
  if (loading && !data) return html`<${Loading} />`
  return html`<div class="col">
    <div><button onClick=${() => setEditing({ name: '', multiplier: 2, bonus_points: 0, min_order: 0, start_at: dayStart(), end_at: dayStart() + 7 * DAY - 1, active: true, note: '' })}>+ Tạo khuyến mại</button></div>
    ${!data.length && html`<div class="muted">Chưa có khuyến mại. Tạo đợt "nhân điểm" để kích thích khách mua thêm.</div>`}
    ${data.map((p) => {
      const st = !p.active ? ['Đã tắt', ''] : now < p.start_at ? ['Sắp diễn ra', 'warn'] : now > p.end_at ? ['Đã kết thúc', ''] : ['Đang chạy', 'ok']
      return html`<div class="card row"><div class="grow"><b>${p.name}</b> <${Tag} cls=${st[1]}>${st[0]}<//>
        <div class="small">${[p.multiplier > 1 && `Nhân điểm x${multText(p.multiplier)}`, p.bonus_points > 0 && `Thưởng +${p.bonus_points} điểm`, p.min_order > 0 && `Đơn từ ${vnd(p.min_order)}`].filter(Boolean).join(' • ')}</div>
        <div class="small muted">${fmtDate(p.start_at)} → ${fmtDate(p.end_at)}</div></div>
        <button class="ghost sm" onClick=${() => setEditing(p)}>Sửa</button><button class="ghost sm" onClick=${() => remove(p)}>Xóa</button></div>`
    })}
    ${editing && html`<${PromoForm} p=${editing} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
  </div>`
}

function PromoForm({ p, onClose, onSaved }) {
  const [f, setF] = useState({ ...p, start_day: dayStart(new Date(p.start_at)), end_day: dayStart(new Date(p.end_at)) })
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  async function save() {
    const m = Number(String(f.multiplier).replace(',', '.'))
    if (!f.name.trim()) return toast('Vui lòng nhập tên khuyến mại', true)
    if (!(m >= 1 && m <= 10)) return toast('Hệ số nhân điểm phải từ 1 đến 10', true)
    if (m <= 1 && !(f.bonus_points > 0)) return toast('Khuyến mại cần nhân điểm hoặc thưởng điểm', true)
    if (!f.start_day || !f.end_day || f.end_day < f.start_day) return toast('Ngày kết thúc phải sau ngày bắt đầu', true)
    const row = { name: f.name.trim(), multiplier: m, bonus_points: Number(f.bonus_points) || 0, min_order: f.min_order || 0,
      start_at: f.start_day, end_at: f.end_day + DAY - 1, active: f.active, note: (f.note || '').trim() }
    const r = await attempt(() => f.id ? q(sb.from('promotions').update(row).eq('id', f.id)) : q(sb.from('promotions').insert(row)), 'Đã lưu khuyến mại')
    if (r !== undefined) onSaved()
  }
  return html`<${Modal} title=${f.id ? 'Sửa khuyến mại' : 'Tạo khuyến mại'} onClose=${onClose}><div class="col">
    <${Field} label="Tên khuyến mại"><input placeholder="VD: Tuần lễ nhân đôi điểm" value=${f.name} onInput=${(e) => set('name', e.target.value)} /><//>
    <div class="grid g2">
      <${Field} label="Nhân điểm (1 = không nhân)"><input value=${f.multiplier} onInput=${(e) => set('multiplier', e.target.value)} /><//>
      <${Field} label="Thưởng thêm điểm mỗi đơn"><input type="number" min="0" value=${f.bonus_points} onInput=${(e) => set('bonus_points', e.target.value)} /><//>
    </div>
    <${Field} label="Áp dụng cho đơn từ (0 = mọi đơn)"><${MoneyInput} value=${f.min_order} onChange=${(v) => set('min_order', v)} /><//>
    <div class="grid g2"><${Field} label="Từ ngày"><${DateInput} value=${f.start_day} onChange=${(v) => set('start_day', v)} /><//>
      <${Field} label="Đến hết ngày"><${DateInput} value=${f.end_day} onChange=${(v) => set('end_day', v)} /><//></div>
    <label class="row"><input type="checkbox" checked=${f.active} onChange=${(e) => set('active', e.target.checked)} style="width:auto" />Đang bật</label>
    <${Field} label="Ghi chú"><input value=${f.note || ''} onInput=${(e) => set('note', e.target.value)} /><//>
    <div class="small muted">Nhiều khuyến mại cùng chạy: lấy hệ số nhân cao nhất, cộng dồn điểm thưởng; nhân thêm với hệ số hạng.</div>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}

function Gifts() {
  const { data, loading, reload } = useAsync(async () => {
    const [gifts, reds] = await Promise.all([q(sb.from('gifts').select('*').order('active', { ascending: false }).order('points_cost')),
      q(sb.from('gift_redemptions').select('*').order('created_at', { ascending: false }).limit(100))])
    return { gifts, reds }
  })
  const [editing, setEditing] = useState(null)
  const [redeeming, setRedeeming] = useState(false)
  async function cancel(r) {
    if (!confirm(`Hoàn ${r.points} điểm cho ${r.customer_name} và trả ${r.quantity} quà về kho?`)) return
    if (await attempt(() => rpc('cancel_redemption', { p_id: r.id }), 'Đã hủy phiếu đổi quà') !== undefined) reload()
  }
  if (loading && !data) return html`<${Loading} />`
  const RS = { PENDING: ['Chờ nhận', 'warn'], DONE: ['Đã nhận', 'ok'], CANCELLED: ['Đã hủy', 'bad'], EXPIRED: ['Quá hạn', ''] }
  return html`<div class="col">
    <div class="row"><button disabled=${!data.gifts.some((g) => g.active)} onClick=${() => setRedeeming(true)}>🎁 Đổi quà tại quầy</button>
      <button class="soft" onClick=${() => setEditing({ name: '', description: '', points_cost: 100, stock: 10, unlimited: false, active: true })}>+ Thêm quà</button></div>
    <div class="card table-wrap"><table><thead><tr><th>Quà</th><th class="right">Điểm</th><th class="right">Còn</th><th></th></tr></thead>
      <tbody>${data.gifts.map((g) => html`<tr class="click" onClick=${() => setEditing(g)}><td><b>${g.name}</b> ${!g.active && html`<${Tag}>Ngừng đổi<//>`}<div class="small muted">${g.description}</div></td>
        <td class="right">${num(g.points_cost)}</td><td class="right">${g.unlimited ? 'Không giới hạn' : num(g.stock)}</td><td class="right small">Sửa</td></tr>`)}</tbody></table></div>
    <h2>Phiếu đổi quà gần đây</h2>
    <div class="card table-wrap"><table><tbody>${data.reds.map((r) => html`<tr>
      <td><b>${r.quantity} × ${r.gift_name}</b><div class="small muted">${r.customer_name} • ${r.customer_phone} • ${fmtDateTime(r.created_at)}${r.code ? ' • ' + r.code : ''}</div></td>
      <td class="right">-${num(r.points)} <${Tag} cls=${(RS[r.status] || ['', ''])[1]}>${(RS[r.status] || [r.status])[0]}<//>
        ${can('loyalty') && (r.status === 'PENDING' || r.status === 'DONE') && html` <button class="ghost sm" onClick=${() => cancel(r)}>Hủy</button>`}</td></tr>`)}</tbody></table></div>
    ${editing && html`<${GiftForm} g=${editing} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
    ${redeeming && html`<${RedeemModal} gifts=${data.gifts.filter((g) => g.active)} onClose=${() => setRedeeming(false)} onDone=${() => { setRedeeming(false); reload() }} />`}
  </div>`
}

function GiftForm({ g, onClose, onSaved }) {
  const [f, setF] = useState({ ...g })
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  async function save() {
    if (!f.name.trim()) return toast('Vui lòng nhập tên quà', true)
    if (!(Number(f.points_cost) > 0)) return toast('Số điểm đổi phải lớn hơn 0', true)
    const row = { name: f.name.trim(), description: (f.description || '').trim(), points_cost: Number(f.points_cost), stock: Number(f.stock) || 0, unlimited: f.unlimited, active: f.active }
    const r = await attempt(() => f.id ? q(sb.from('gifts').update(row).eq('id', f.id)) : q(sb.from('gifts').insert(row)), 'Đã lưu quà')
    if (r !== undefined) onSaved()
  }
  return html`<${Modal} title=${f.id ? 'Sửa quà' : 'Thêm quà'} onClose=${onClose}><div class="col">
    <${Field} label="Tên quà"><input placeholder="VD: Mặt nạ dưỡng ẩm" value=${f.name} onInput=${(e) => set('name', e.target.value)} /><//>
    <${Field} label="Mô tả"><input value=${f.description} onInput=${(e) => set('description', e.target.value)} /><//>
    <${Field} label="Số điểm cần để đổi"><input type="number" min="1" value=${f.points_cost} onInput=${(e) => set('points_cost', e.target.value)} /><//>
    <label class="row"><input type="checkbox" checked=${f.unlimited} onChange=${(e) => set('unlimited', e.target.checked)} style="width:auto" />Không giới hạn số lượng</label>
    ${!f.unlimited && html`<${Field} label="Số lượng quà còn"><input type="number" min="0" value=${f.stock} onInput=${(e) => set('stock', e.target.value)} /><//>`}
    <label class="row"><input type="checkbox" checked=${f.active} onChange=${(e) => set('active', e.target.checked)} style="width:auto" />Cho phép đổi</label>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}

/** Đổi quà tại quầy (giao ngay). Dùng cả ở hồ sơ khách */
export function RedeemModal({ gifts, customer: initial, onClose, onDone }) {
  const [term, setTerm] = useState('')
  const [found, setFound] = useState([])
  const [cust, setCust] = useState(initial || null)
  const [giftId, setGiftId] = useState(null)
  const [qty, setQty] = useState(1)
  const [note, setNote] = useState('')
  // Hook luôn được gọi (không đặt trong điều kiện); có sẵn danh sách quà thì dùng luôn
  const loaded = useAsync(() => gifts ? Promise.resolve(gifts) : q(sb.from('gifts').select('*').eq('active', true).order('points_cost')), [])
  const list = gifts || loaded.data || []
  useEffect(() => {
    const t = term.trim()
    if (t.length < 3) { setFound([]); return }
    const h = setTimeout(() => q(sb.from('customers').select('*').or(`phone.ilike.%${t}%,name.ilike.%${t}%`).limit(6)).then(setFound).catch(() => {}), 300)
    return () => clearTimeout(h)
  }, [term])
  const gift = list.find((g) => g.id === giftId)
  const cost = (gift?.points_cost || 0) * qty
  async function go() {
    const r = await attempt(() => rpc('redeem_gift_staff', { p_customer_id: cust.id, p_gift_id: gift.id, p_qty: qty, p_note: note }), 'Đã đổi quà')
    if (r !== undefined) onDone()
  }
  return html`<${Modal} title="Đổi quà" onClose=${onClose}><div class="col">
    ${cust ? html`<div class="row card" style="padding:10px"><div class="grow"><b>${cust.name}</b><div class="small muted">${cust.phone} • ${num(cust.points)} điểm</div></div>
        ${!initial && html`<button class="ghost sm" onClick=${() => setCust(null)}>Đổi</button>`}</div>`
      : html`<input placeholder="Tìm khách theo SĐT hoặc tên" value=${term} onInput=${(e) => setTerm(e.target.value)} />
        ${found.map((c) => html`<div class="row click" style="padding:6px;border:1px solid var(--line);border-radius:10px;cursor:pointer" onClick=${() => setCust(c)}>
          <div class="grow"><b>${c.name}</b> <span class="small muted">${c.phone}</span></div><span class="small">${num(c.points)} điểm</span></div>`)}`}
    ${list.map((g) => {
      const ok = cust && cust.points >= g.points_cost && (g.unlimited || g.stock > 0)
      return html`<label class=${'lotopt' + (giftId === g.id ? ' on' : '') + (ok ? '' : ' off')} onClick=${() => ok && (setGiftId(g.id), setQty(1))}>
        <input type="radio" checked=${giftId === g.id} disabled=${!ok} /><div class="grow"><b>${g.name}</b>
        <div class="small muted">${num(g.points_cost)} điểm${g.unlimited ? '' : ' • còn ' + g.stock}</div></div></label>`
    })}
    ${gift && html`<div class="grid g2"><${Field} label="Số lượng"><input type="number" min="1" value=${qty} onInput=${(e) => setQty(Math.max(1, Number(e.target.value) || 1))} /><//>
      <${Field} label="Ghi chú"><input value=${note} onInput=${(e) => setNote(e.target.value)} /><//></div>
      <div class="row"><span class="grow">Điểm cần trừ</span><b>${num(cost)}</b></div>`}
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button>
      <button disabled=${!cust || !gift || cust.points < cost} onClick=${go}>Xác nhận đổi</button></div>
  </div><//>`
}

function History() {
  const [type, setType] = useState('')
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => { const h = setTimeout(() => setSearch(term.trim()), 300); return () => clearTimeout(h) }, [term])
  const { data, loading } = useAsync(async () => {
    let query = sb.from('point_transactions').select('*').order('created_at', { ascending: false }).limit(300)
    if (type) query = query.eq('type', type)
    if (search) query = query.or(`customer_name.ilike.%${search}%,note.ilike.%${search}%`)
    return q(query)
  }, [type, search])
  return html`<div class="col">
    <input placeholder="Tìm theo tên khách, ghi chú, mã hóa đơn" value=${term} onInput=${(e) => setTerm(e.target.value)} />
    <${Chips} items=${[['', 'Tất cả'], ...Object.entries(TX_LABELS)]} value=${type} onChange=${setType} />
    ${loading && !data ? html`<${Loading} />` : html`<${PointTxTable} rows=${data} showCustomer=${true} />`}
  </div>`
}

/** Bảng nhật ký điểm (dùng cả ở hồ sơ khách) */
export function PointTxTable({ rows, showCustomer }) {
  if (!rows?.length) return html`<div class="muted">Chưa có giao dịch điểm</div>`
  return html`<div class="card table-wrap"><table><tbody>${rows.map((t) => html`<tr class=${t.order_id ? 'click' : ''} onClick=${() => t.order_id && (location.hash = '#/orders/' + t.order_id)}>
    <td>${showCustomer && html`<b>${t.customer_name}</b> • `}${TX_LABELS[t.type] || t.type}<div class="small muted">${t.note}</div>
      <div class="small muted">${fmtDateTime(t.created_at)}${t.user_name ? ' • ' + t.user_name : ''}</div></td>
    <td class="right"><b style=${'color:' + (t.points >= 0 ? '#15803d' : '#b42318')}>${t.points >= 0 ? '+' : ''}${t.points}</b><div class="small muted">Còn ${t.balance_after}</div></td></tr>`)}</tbody></table></div>`
}
