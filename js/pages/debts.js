// Công nợ khách hàng & nhà cung cấp: số dư, lịch sử, thu nợ / trả nợ, điều chỉnh (nợ đầu kỳ)
import { html, useState, useMemo, useAsync, rpc, q, sb, vnd, num, fmtDateTime, attempt, toast, Modal, Field, MoneyInput, Loading, isAdmin, can } from '../lib.js'

const TYPES = { SUPPLIER: { label: 'Nhà cung cấp', pos: 'Phải trả NCC', neg: 'NCC đang nợ lại', pay: 'Trả tiền NCC' },
  CUSTOMER: { label: 'Khách hàng', pos: 'Khách đang nợ', neg: 'Khách trả dư', pay: 'Thu nợ khách' } }
const KIND = (type, k) => ({ RECEIPT: 'Nhập hàng', ORDER: 'Bán ghi nợ', PAYMENT: type === 'SUPPLIER' ? 'Trả NCC' : 'Khách trả nợ', ADJUST: 'Điều chỉnh', REVERSE: 'Xóa / hủy chứng từ' }[k] || k)
const METHODS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ']

export function Debts() {
  const [type, setType] = useState('SUPPLIER')
  const [term, setTerm] = useState('')
  const [onlyOwing, setOnlyOwing] = useState(true)
  const [open, setOpen] = useState(null)
  const [adding, setAdding] = useState(false)
  const { data, loading, reload } = useAsync(() => rpc('debt_balances', { p_party_type: type }), [type])
  const rows = useMemo(() => {
    const s = term.trim().toLowerCase()
    return (data || []).filter((r) => (!onlyOwing || Number(r.balance) !== 0) && (!s || [r.name, r.phone].some((v) => (v || '').toLowerCase().includes(s))))
  }, [data, term, onlyOwing])
  const owing = (data || []).reduce((a, r) => a + Math.max(0, Number(r.balance)), 0)
  const T = TYPES[type]
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Công nợ</h1>
      ${isAdmin() && html`<button class="ghost" onClick=${() => setAdding(true)}>＋ Nợ đầu kỳ / điều chỉnh</button>`}</div>
    <div class="chips">${Object.entries(TYPES).map(([k, t]) => html`<button class=${'chip' + (type === k ? ' on' : '')} onClick=${() => { setType(k); setTerm('') }}>${t.label}</button>`)}</div>
    <div class="card row" style="flex-wrap:nowrap"><div class="grow"><b>${T.pos}</b><div class="muted small">${num((data || []).filter((r) => Number(r.balance) > 0).length)} ${type === 'SUPPLIER' ? 'nhà cung cấp' : 'khách hàng'} còn nợ</div></div>
      <b class=${type === 'SUPPLIER' ? 'bad' : 'pri'} style="font-size:22px">${vnd(owing)}</b></div>
    <div class="row" style="flex-wrap:nowrap"><input class="grow" style="min-width:0" placeholder=${'🔍 Tìm tên, số điện thoại ' + T.label.toLowerCase()} value=${term} onInput=${(e) => setTerm(e.target.value)} />
      <label class="row small" style="flex:none;gap:6px;cursor:pointer"><input type="checkbox" checked=${onlyOwing} onChange=${(e) => setOnlyOwing(e.target.checked)} />Còn nợ</label></div>
    ${loading && !data ? html`<${Loading} />` : html`<div class="debt-list">${rows.map((r) => html`<div class="debt-row" key=${r.party_id} onClick=${() => setOpen(r)}>
        <div class="grow" style="min-width:0"><b>${r.name}</b><div class="muted small">${r.phone || '—'} • ${num(r.tx_count)} giao dịch • ${fmtDateTime(r.last_at)}</div></div>
        <div class="right" style="flex:none"><b class=${Number(r.balance) > 0 ? (type === 'SUPPLIER' ? 'bad' : 'pri') : 'ok'}>${vnd(Math.abs(Number(r.balance)))}</b>
          <div class="muted small">${Number(r.balance) > 0 ? T.pos : Number(r.balance) < 0 ? T.neg : 'Đã hết nợ'}</div></div></div>`)}
      ${!rows.length && html`<div class="muted center" style="padding:24px">Chưa có công nợ ${T.label.toLowerCase()}${type === 'CUSTOMER' ? '. Bán hàng chọn "Khách nợ" ở màn Bán hàng để ghi nợ.' : '. Phiếu nhập trả chưa đủ tiền sẽ tự ghi nợ ở đây.'}</div>`}</div>`}
    ${open && html`<${DebtDetail} type=${type} party=${open} onClose=${() => setOpen(null)} onChanged=${reload} />`}
    ${adding && html`<${AdjustForm} type=${type} onClose=${() => setAdding(false)} onDone=${() => { setAdding(false); reload() }} />`}
  </div>`
}

function DebtDetail({ type, party, onClose, onChanged }) {
  const T = TYPES[type]
  const [mode, setMode] = useState(null)          // 'pay' | 'adjust'
  const { data, reload } = useAsync(() => q(sb.from('debt_transactions').select('*').eq('party_type', type).eq('party_id', party.party_id)
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(500)), [party.party_id])
  const balance = (data || []).reduce((a, t) => a + Number(t.amount), 0)
  const changed = () => { setMode(null); reload(); onChanged() }
  return html`<${Modal} title=${party.name} wide onClose=${onClose}>
    <div class="col">
      <div class="card row" style="flex-wrap:nowrap"><div class="grow"><div class="muted small">${party.phone || ''}</div><b>${balance > 0 ? T.pos : balance < 0 ? T.neg : 'Đã hết nợ'}</b></div>
        <b style="font-size:24px" class=${balance > 0 ? (type === 'SUPPLIER' ? 'bad' : 'pri') : 'ok'}>${vnd(Math.abs(balance))}</b></div>
      <div class="row">
        ${can('debts') && html`<button onClick=${() => setMode('pay')}>💵 ${T.pay}</button>`}
        ${isAdmin() && html`<button class="ghost" onClick=${() => setMode('adjust')}>Điều chỉnh</button>`}</div>
      ${mode === 'pay' && html`<${PayForm} type=${type} party=${party} balance=${balance} onCancel=${() => setMode(null)} onDone=${changed} />`}
      ${mode === 'adjust' && html`<${AdjustForm} type=${type} party=${party} inline onClose=${() => setMode(null)} onDone=${changed} />`}
      ${!data ? html`<${Loading} />` : html`<div class="debt-list">${data.map((t) => html`<div class="debt-row" style="cursor:default" key=${t.id}>
          <div class="grow" style="min-width:0"><b class="small">${KIND(type, t.kind)}${t.ref_code ? ' • ' + t.ref_code : ''}</b>
            <div class="muted small">${fmtDateTime(t.created_at)}${t.method ? ' • ' + t.method : ''}${t.user_name ? ' • ' + t.user_name : ''}</div>
            ${t.note && html`<div class="muted small">${t.note}</div>`}</div>
          <b class=${Number(t.amount) > 0 ? 'bad' : 'ok'} style="flex:none">${Number(t.amount) > 0 ? '+' : '−'}${vnd(Math.abs(Number(t.amount)))}</b></div>`)}
        ${!data.length && html`<div class="muted center" style="padding:16px">Chưa có giao dịch</div>`}</div>`}
      <div class="muted small">“+” là nợ tăng, “−” là đã trả / nợ giảm.</div>
    </div>
  <//>`
}

function PayForm({ type, party, balance, onCancel, onDone }) {
  const [amount, setAmount] = useState(Math.max(0, balance))
  const [method, setMethod] = useState('Tiền mặt')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function go() {
    if (!(amount > 0)) return toast('Nhập số tiền', true)
    setBusy(true)
    const ok = await attempt(() => rpc('pay_debt', { p_party_type: type, p_party_id: party.party_id, p_amount: amount, p_method: method, p_note: note }).then(() => true),
      type === 'SUPPLIER' ? 'Đã ghi nhận trả tiền NCC' : 'Đã ghi nhận khách trả nợ')
    setBusy(false)
    if (ok) onDone()
  }
  return html`<div class="card col" style="gap:10px">
    <b>${TYPES[type].pay}</b>
    <${Field} label="Số tiền"><${MoneyInput} value=${amount} onChange=${setAmount} /><//>
    <div class="seg">${METHODS.map((m) => html`<button type="button" class=${method === m ? 'on' : ''} onClick=${() => setMethod(m)}>${m}</button>`)}</div>
    <${Field} label="Ghi chú"><input value=${note} onInput=${(e) => setNote(e.target.value)} /><//>
    ${amount > balance && balance >= 0 && html`<div class="small warn">Số tiền lớn hơn số nợ: phần dư sẽ thành ${TYPES[type].neg.toLowerCase()}.</div>`}
    <div class="row"><button class="ghost" onClick=${onCancel}>Hủy</button><button disabled=${busy} onClick=${go}>${busy ? 'Đang lưu...' : 'Xác nhận'}</button></div>
  </div>`
}

/** Ghi nợ đầu kỳ / điều chỉnh (quản trị viên). Không truyền party thì chọn đối tượng trước */
function AdjustForm({ type, party: fixed, inline, onClose, onDone }) {
  const [party, setParty] = useState(fixed || null)
  const [term, setTerm] = useState('')
  const [dir, setDir] = useState(1)
  const [amount, setAmount] = useState(0)
  const [note, setNote] = useState('')
  const { data: options } = useAsync(async () => {
    if (fixed) return []
    const t = term.trim()
    let qb = type === 'SUPPLIER' ? sb.from('suppliers').select('id,name,phone') : sb.from('customers').select('id,name,phone')
    if (t) qb = qb.or(`name.ilike.*${t.replace(/[,()*]/g, ' ')}*,phone.ilike.*${t.replace(/[,()*]/g, ' ')}*`)
    return q(qb.order('name').limit(30))
  }, [term, type])
  async function go() {
    if (!party) return toast('Chọn ' + TYPES[type].label.toLowerCase(), true)
    if (!(amount > 0)) return toast('Nhập số tiền', true)
    const ok = await attempt(() => rpc('adjust_debt', { p_party_type: type, p_party_id: party.party_id ?? party.id, p_amount: dir * amount, p_note: note }).then(() => true), 'Đã điều chỉnh công nợ')
    if (ok) onDone()
  }
  const body = html`<div class=${inline ? 'card col' : 'col'} style="gap:10px">
    ${inline && html`<b>Điều chỉnh công nợ</b>`}
    ${!fixed && html`<${Field} label=${TYPES[type].label}>
      ${party ? html`<div class="row" style="flex-wrap:nowrap"><b class="grow">${party.name} <span class="muted small">${party.phone}</span></b><button class="ghost sm" onClick=${() => setParty(null)}>Đổi</button></div>`
        : html`<input placeholder="Tìm tên hoặc số điện thoại" value=${term} onInput=${(e) => setTerm(e.target.value)} />
          <div class="debt-list" style="max-height:220px;overflow:auto">${(options || []).map((o) => html`<div class="debt-row" onClick=${() => setParty(o)}><span class="grow">${o.name}</span><span class="muted small">${o.phone}</span></div>`)}</div>`}<//>`}
    <div class="seg"><button type="button" class=${dir > 0 ? 'on' : ''} onClick=${() => setDir(1)}>Tăng nợ (+)</button><button type="button" class=${dir < 0 ? 'on' : ''} onClick=${() => setDir(-1)}>Giảm nợ (−)</button></div>
    <${Field} label="Số tiền"><${MoneyInput} value=${amount} onChange=${setAmount} /><//>
    <${Field} label="Lý do"><input placeholder="Ví dụ: nợ đầu kỳ chuyển từ sổ cũ" value=${note} onInput=${(e) => setNote(e.target.value)} /><//>
    <div class="row"><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${go}>Lưu điều chỉnh</button></div>
  </div>`
  return inline ? body : html`<${Modal} title=${'Công nợ ' + TYPES[type].label.toLowerCase() + ': đầu kỳ / điều chỉnh'} onClose=${onClose}>${body}<//>`
}
