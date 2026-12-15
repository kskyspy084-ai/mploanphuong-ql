import { openEInvoice } from '../einvoice-print.js'
import { html, useState, useEffect, useAsync, sb, q, vnd, num, fmtDateTime, rangeOf, RANGES, can, Loading, Modal, Field, Chips, rpc, toast, saveSetting } from '../lib.js'

// Hóa đơn điện tử: xuất thẳng từ BeautyStore (server/hoa_don_dien_tu.sql + Edge Function einvoice-issue).
// Nhà cung cấp: 'thu' (chế độ thử, số giả, không gửi thuế) hoặc 'viettel' (Viettel S-Invoice, bổ sung API sau).
const CFG_KEY = 'einvoice_config'
const PROVIDERS = [['thu', 'Chế độ THỬ (không gửi thuế)'], ['viettel', 'Viettel S-Invoice']]
const parseCfg = (v) => { try { const o = typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}); return { provider: o.provider || 'thu', auto: !!o.auto, template_code: o.template_code || '', series: o.series || '', seller: o.seller || {} } } catch { return { provider: 'thu', auto: false, template_code: '', series: '', seller: {} } } }
const ST = {
  NONE: ['Chưa xuất', 'pri'], PENDING: ['Chờ xuất', 'warn'], ISSUING: ['Đang xuất…', 'warn'], ISSUED: ['Đã xuất', 'ok'],
  ERROR: ['Lỗi', 'bad'], CANCELLED: ['Đã hủy HĐĐT', 'muted']
}
const STUCK_MS = 5 * 60000            // đang xuất quá 5 phút = kẹt

export function EInvoices() {
  const [range, setRange] = useState('today')
  const [term, setTerm] = useState('')
  const [only, setOnly] = useState('all')
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedIds, setSelectedIds] = useState([])
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(null)                // { order, inv }
  const [editCfg, setEditCfg] = useState(false)
  const [cfg, setCfg] = useState(null)

  useEffect(() => {
    let alive = true
    sb.from('store_settings').select('value').eq('key', CFG_KEY).maybeSingle()
      .then(({ data }) => { if (alive) setCfg(parseCfg(data?.value)) }, () => { if (alive) setCfg(parseCfg(null)) })
    return () => { alive = false }
  }, [refreshKey])
  // Trạng thái hóa đơn đổi (máy chủ xuất xong / lỗi) -> tải lại
  useEffect(() => {
    let t = null
    const ch = sb.channel('einv-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'einvoices' }, () => { clearTimeout(t); t = setTimeout(() => setRefreshKey((v) => v + 1), 600) })
      .subscribe()
    return () => { clearTimeout(t); sb.removeChannel(ch) }
  }, [])

  const { data, loading, error } = useAsync(async () => {
    const [from, to] = rangeOf(range)
    let query = sb.from('orders').select('id,code,customer_name,customer_phone,total,payment_method,status,created_at')
      .gte('created_at', from).lte('created_at', to).order('created_at', { ascending: false }).limit(500)
    const s = term.trim()
    if (s) query = query.or(`code.ilike.%${s}%,customer_name.ilike.%${s}%,customer_phone.ilike.%${s}%`)
    const orders = await q(query)
    const ids = orders.map((o) => o.id)
    const invs = []
    for (let i = 0; i < ids.length; i += 200) {
      const { data: part, error: e } = await sb.from('einvoices').select('*').in('order_id', ids.slice(i, i + 200)).order('id', { ascending: false })
      if (e) throw new Error(/einvoices/.test(e.message) ? 'Máy chủ chưa có bảng hóa đơn điện tử: chạy server/hoa_don_dien_tu.sql trên Supabase.' : e.message)
      invs.push(...(part || []))
    }
    const byOrder = new Map()
    for (const v of invs) { const cur = byOrder.get(v.order_id); if (!cur || (cur.status === 'CANCELLED' && v.status !== 'CANCELLED')) byOrder.set(v.order_id, v) }
    return orders.map((o) => ({ order: o, inv: byOrder.get(o.id) || null }))
  }, [range, term, refreshKey])

  const now = Date.now()
  const stOf = (r) => !r.inv ? 'NONE' : r.inv.status
  const stuck = (r) => r.inv?.status === 'ISSUING' && now - (r.inv.issuing_at || 0) > STUCK_MS
  const canIssue = (r) => r.order.status === 'COMPLETED' && (!r.inv || r.inv.status === 'CANCELLED' || r.inv.status === 'ERROR')
  const rows = (data || []).filter((r) => only === 'all' || (only === 'none' ? stOf(r) === 'NONE' || stOf(r) === 'CANCELLED' : only === 'error' ? stOf(r) === 'ERROR' || stuck(r) : stOf(r) === only))
  const count = (k) => (data || []).filter((r) => k === 'error' ? stOf(r) === 'ERROR' || stuck(r) : stOf(r) === k).length
  const picked = rows.filter((r) => selectedIds.includes(r.order.id) && canIssue(r))
  // Có hóa đơn đang chờ / đang xuất: 15 giây tải lại 1 lần (phòng Realtime chậm)
  useEffect(() => {
    if (!(data || []).some((r) => r.inv && (r.inv.status === 'PENDING' || r.inv.status === 'ISSUING'))) return
    const id = setInterval(() => setRefreshKey((v) => v + 1), 15000)
    return () => clearInterval(id)
  }, [data])

  async function issue(orderIds) {
    const list = (data || []).filter((r) => orderIds.includes(r.order.id) && canIssue(r))
    if (!list.length) { toast('Chọn đơn chưa xuất hoặc bị lỗi', true); return }
    const real = cfg?.provider !== 'thu'
    if (!confirm(`${real ? 'XUẤT HÓA ĐƠN ĐIỆN TỬ THẬT (gửi lên cơ quan thuế, không xóa được)' : 'Xuất hóa đơn ở CHẾ ĐỘ THỬ (số giả, không gửi thuế)'} cho ${list.length} đơn: ${list.slice(0, 5).map((r) => r.order.code).join(', ')}${list.length > 5 ? '…' : ''}?`)) return
    setBusy(true)
    try {
      const n = await rpc('request_einvoices', { p_order_ids: list.map((r) => r.order.id) })
      sb.functions.invoke('einvoice-issue', { body: {} }).catch(() => {})   // máy chủ cũng tự gọi; gọi thêm cho nhanh
      toast(`Đã gửi ${num(n)} hóa đơn đi xuất`)
      setSelectedIds([]); setRefreshKey((v) => v + 1)
    } catch (e) { toast(e.message || 'Không gửi được', true) }
    finally { setBusy(false) }
  }

  const ranges = RANGES
  const filters = [['all', 'Tất cả'], ['none', `Chưa xuất (${count('NONE') + count('CANCELLED')})`], ['ISSUED', `Đã xuất (${count('ISSUED')})`], ['error', `Lỗi / kẹt (${count('error')})`]]
  const selectable = rows.filter(canIssue)
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Hóa đơn điện tử</h1>
      ${can('settings') && html`<button class="ghost" onClick=${() => setEditCfg(true)}>⚙️ Cài đặt</button>`}</div>
    ${cfg && (cfg.provider === 'thu'
      ? html`<div class="alert warn small text"><b>Đang ở CHẾ ĐỘ THỬ</b>: hóa đơn chỉ có số giả (THU…), <b>không gửi lên cơ quan thuế</b>. Dùng để chạy thử quy trình. Khi có tài khoản API Viettel S-Invoice sẽ chuyển sang Viettel ở phần Cài đặt.${cfg.auto ? ' Tự động xuất khi bán xong: BẬT.' : ''}</div>`
      : html`<div class="alert pri small text">Nhà cung cấp: <b>Viettel S-Invoice</b>${cfg.template_code ? ` • mẫu ${cfg.template_code}` : ''}${cfg.series ? ` • ký hiệu ${cfg.series}` : ''} • tự động xuất khi bán xong: <b>${cfg.auto ? 'BẬT' : 'tắt'}</b>.</div>`)}
    <div class="row"><${Chips} items=${ranges} value=${range} onChange=${(r) => { setRange(r); setSelectedIds([]) }} />
      <input class="grow" style="max-width:320px" placeholder="Tìm mã đơn, tên, SĐT khách" value=${term} onInput=${(e) => setTerm(e.target.value)} /></div>
    <${Chips} items=${filters} value=${only} onChange=${(v) => { setOnly(v); setSelectedIds([]) }} />
    ${loading && !data ? html`<${Loading} />` : error ? html`<div class="card bad">${error}</div>` : html`
      <div class="row small"><span class="muted grow">${num(rows.length)} đơn</span>
        <button disabled=${!picked.length || busy || !can('import')} onClick=${() => issue(picked.map((r) => r.order.id))}>${busy ? 'Đang gửi…' : `🧾 Xuất HĐĐT (${picked.length})`}</button></div>
      <div class="card table-wrap"><table>
        <thead><tr><th><input type="checkbox" aria-label="Chọn tất cả đơn có thể xuất" checked=${selectable.length > 0 && selectable.every((r) => selectedIds.includes(r.order.id))}
          onChange=${(e) => setSelectedIds(e.target.checked ? selectable.map((r) => r.order.id) : [])} /></th><th>Đơn</th><th>Khách</th><th>Hóa đơn điện tử</th><th class="right">Tổng</th></tr></thead>
        <tbody>${rows.map((r) => { const k = stOf(r); const [label, cls] = ST[k] || [k, ''];
          return html`<tr class="click" onClick=${() => setOpen(r)}>
            <td onClick=${(e) => e.stopPropagation()}><input type="checkbox" aria-label=${'Chọn ' + r.order.code} disabled=${!canIssue(r)} checked=${selectedIds.includes(r.order.id)}
              onChange=${(e) => setSelectedIds((ids) => e.target.checked ? [...ids, r.order.id] : ids.filter((x) => x !== r.order.id))} /></td>
            <td><b>${r.order.code}</b><div class="muted small">${fmtDateTime(r.order.created_at)}${r.order.status !== 'COMPLETED' ? ' • đơn đã hủy' : ''}</div></td>
            <td>${r.order.customer_name}<div class="muted small">${r.order.customer_phone}</div></td>
            <td><span class=${'tag ' + (stuck(r) ? 'bad' : cls)}>${stuck(r) ? 'Kẹt khi xuất' : label}</span>
              ${r.inv?.status === 'ISSUED' && html`<div class="small">Số <b>${r.inv.invoice_no}</b>${r.inv.provider === 'thu' ? html` <span class="muted">(thử)</span>` : ''}
                <button type="button" class="ghost sm" title="Xem / in hóa đơn" onClick=${(e) => { e.stopPropagation(); openEInvoice(r.inv, cfg) }}>🖨️</button></div>`}
              ${r.inv?.status === 'ERROR' && html`<div class="bad small" style="max-width:320px">${r.inv.error}</div>`}
              ${r.inv?.status === 'ERROR' && can('import') && html`<button type="button" class="ghost sm" style="margin-top:4px" onClick=${(e) => { e.stopPropagation(); issue([r.order.id]) }}>↻ Thử lại</button>`}</td>
            <td class="right bold">${vnd(r.order.total)}</td></tr>` })}</tbody></table>
        ${!rows.length && html`<div class="muted">Không có đơn nào.</div>`}</div>`}
    ${open && html`<${EInvoiceDetail} row=${open} cfg=${cfg} onClose=${() => setOpen(null)} onIssue=${() => { const id = open.order.id; setOpen(null); issue([id]) }} onChanged=${() => { setOpen(null); setRefreshKey((v) => v + 1) }} />`}
    ${editCfg && cfg && html`<${ConfigForm} cfg=${cfg} onClose=${() => setEditCfg(false)} onSaved=${(c) => { setCfg(c); setEditCfg(false) }} />`}
  </div>`
}

function EInvoiceDetail({ row, cfg, onClose, onIssue, onChanged }) {
  const { order, inv } = row
  const [buyer, setBuyer] = useState(() => ({ name: '', phone: '', tax_code: '', address: '', email: '', ...(inv?.buyer || {}) }))
  const [saving, setSaving] = useState(false)
  const editable = inv && (inv.status === 'PENDING' || inv.status === 'ERROR')
  const set = (k) => (e) => setBuyer({ ...buyer, [k]: e.target.value })
  async function saveBuyer() {
    setSaving(true)
    try { await rpc('update_einvoice_buyer', { p_id: inv.id, p_buyer: buyer }); toast('Đã lưu thông tin người mua'); onChanged() }
    catch (e) { toast(e.message || 'Không lưu được', true) } finally { setSaving(false) }
  }
  async function cancel() {
    if (!confirm(inv.provider === 'thu' ? `Hủy hóa đơn thử ${inv.invoice_no || ''}? Sau đó xuất lại được.` : 'Hủy hóa đơn điện tử này?')) return
    try { await rpc('cancel_einvoice', { p_id: inv.id }); toast('Đã hủy hóa đơn'); onChanged() } catch (e) { toast(e.message || 'Không hủy được', true) }
  }
  const canIssue = order.status === 'COMPLETED' && (!inv || inv.status === 'CANCELLED' || inv.status === 'ERROR')
  return html`<${Modal} title=${'Hóa đơn điện tử • ' + order.code} onClose=${onClose}>
    <div class="col">
      ${!inv || inv.status === 'CANCELLED'
        ? html`<div class="muted">${inv ? `Hóa đơn trước đã hủy lúc ${fmtDateTime(inv.cancelled_at)}${inv.cancelled_by ? ' (' + inv.cancelled_by + ')' : ''}.` : 'Đơn này chưa xuất hóa đơn điện tử.'}</div>`
        : html`<div class="col small" style="gap:4px">
          <div>Trạng thái: <b>${(ST[inv.status] || [inv.status])[0]}</b> • ${inv.provider === 'thu' ? 'chế độ THỬ' : 'Viettel S-Invoice'}</div>
          ${inv.status === 'ISSUED' && html`<div>Số hóa đơn <b>${inv.invoice_no}</b> • mẫu ${inv.template_code || '—'} • ký hiệu ${inv.series || '—'} • mã tra cứu <b>${inv.lookup_code || '—'}</b> • xuất lúc ${fmtDateTime(inv.issued_at)}</div>`}
          ${inv.error && html`<div class="bad">Lỗi: ${inv.error}</div>`}
          <div class="muted">Gửi xuất lúc ${fmtDateTime(inv.requested_at)}${inv.requested_by ? ' bởi ' + inv.requested_by : ''} • đã thử ${inv.attempts} lần</div></div>`}
      ${inv && inv.status !== 'CANCELLED' && html`<div class="card table-wrap"><table>
        <thead><tr><th>Hàng</th><th class="right">SL</th><th class="right">Đơn giá</th><th class="right">Thành tiền</th></tr></thead>
        <tbody>${(inv.items || []).map((it) => html`<tr><td>${it.name}${it.unit ? html` <span class="muted small">(${it.unit})</span>` : ''}</td><td class="right">${num(it.quantity)}</td><td class="right">${vnd(it.price)}</td><td class="right">${vnd(it.amount)}</td></tr>`)}
          ${inv.discount > 0 && html`<tr><td colspan="3">Chiết khấu</td><td class="right">-${vnd(inv.discount)}</td></tr>`}
          <tr><td colspan="3"><b>Tổng thanh toán</b></td><td class="right"><b>${vnd(inv.total)}</b></td></tr></tbody></table></div>`}
      ${editable && html`<div class="col" style="gap:6px"><b>Người mua</b> <span class="muted small">Khách cần hóa đơn công ty thì nhập MST và địa chỉ trước khi xuất lại.</span>
        <${Field} label="Tên người mua / đơn vị"><input value=${buyer.name} onInput=${set('name')} /><//>
        <div class="row"><${Field} label="Mã số thuế"><input value=${buyer.tax_code} onInput=${set('tax_code')} /><//><${Field} label="Số điện thoại"><input value=${buyer.phone} onInput=${set('phone')} /><//></div>
        <${Field} label="Địa chỉ"><input value=${buyer.address} onInput=${set('address')} /><//>
        <${Field} label="Email nhận hóa đơn"><input type="email" value=${buyer.email} onInput=${set('email')} /><//>
        <div class="row"><button class="soft" disabled=${saving || !can('import')} onClick=${saveBuyer}>${saving ? 'Đang lưu…' : 'Lưu người mua'}</button></div></div>`}
      <div class="row">
        ${canIssue && html`<button disabled=${!can('import')} onClick=${onIssue}>${inv?.status === 'ERROR' ? '↻ Thử lại' : `🧾 Xuất HĐĐT${cfg?.provider === 'thu' ? ' (thử)' : ''}`}</button>`}
        ${inv && inv.status === 'ISSUED' && html`<button class="soft" onClick=${() => openEInvoice(inv, cfg)}>🖨️ Xem / in hóa đơn</button>`}
        ${inv && inv.status !== 'CANCELLED' && inv.status !== 'ISSUING' && can('import') && html`<button class="ghost" onClick=${cancel}>Hủy hóa đơn</button>`}
        <span class="grow"></span><button class="ghost" onClick=${onClose}>Đóng</button></div>
      ${inv?.log?.length > 0 && html`<details class="small muted"><summary>Nhật ký</summary>${inv.log.map((l) => html`<div>${fmtDateTime(l.at)} • ${l.result}${l.invoice_no ? ' ' + l.invoice_no : ''}${l.error ? ' — ' + l.error : ''}${l.by ? ' (' + l.by + ')' : ''}</div>`)}</details>`}
    </div><//>`
}

function ConfigForm({ cfg, onClose, onSaved }) {
  const [c, setC] = useState({ ...cfg, seller: { name: '', tax_code: '', address: '', phone: '', ...(cfg.seller || {}) } })
  const [saving, setSaving] = useState(false)
  const setS = (k) => (e) => setC({ ...c, seller: { ...c.seller, [k]: e.target.value } })
  async function save() {
    if (c.provider !== 'thu' && !confirm('Chuyển sang Viettel S-Invoice: từ giờ hóa đơn xuất ra là hóa đơn THẬT, gửi lên cơ quan thuế. Tiếp tục?')) return
    if (c.auto && !cfg.auto && !confirm(`Bật tự động: mỗi đơn bán xong sẽ tự xuất hóa đơn${c.provider === 'thu' ? ' (chế độ thử)' : ' THẬT'}. Tiếp tục?`)) return
    setSaving(true)
    try { await saveSetting(CFG_KEY, c); toast('Đã lưu cài đặt hóa đơn điện tử'); onSaved(c) }
    catch (e) { toast(e.message || 'Không lưu được', true) } finally { setSaving(false) }
  }
  return html`<${Modal} title="Cài đặt hóa đơn điện tử" onClose=${onClose}>
    <div class="col">
      <${Field} label="Nhà cung cấp"><select value=${c.provider} onChange=${(e) => setC({ ...c, provider: e.target.value })}>${PROVIDERS.map(([k, t]) => html`<option value=${k} selected=${k === c.provider}>${t}</option>`)}</select><//>
      ${c.provider === 'viettel' && html`<div class="alert warn small text">Chưa tích hợp API Viettel: hóa đơn sẽ báo lỗi "chưa tích hợp" cho tới bản cập nhật. Tài khoản API Viettel <b>không nhập ở đây</b> — để trong Supabase › Edge Functions › Secrets.</div>`}
      <label class="row" style="gap:8px"><input type="checkbox" style="width:20px;height:20px" checked=${c.auto} onChange=${(e) => setC({ ...c, auto: e.target.checked })} /> Tự động xuất hóa đơn khi bán xong</label>
      <div class="row"><${Field} label="Mẫu số"><input value=${c.template_code} placeholder="VD: 2/001" onInput=${(e) => setC({ ...c, template_code: e.target.value })} /><//>
        <${Field} label="Ký hiệu"><input value=${c.series} placeholder="VD: 2C26MLP" onInput=${(e) => setC({ ...c, series: e.target.value })} /><//></div>
      <b>Người bán</b>
      <${Field} label="Tên hộ kinh doanh"><input value=${c.seller.name} onInput=${setS('name')} /><//>
      <div class="row"><${Field} label="Mã số thuế"><input value=${c.seller.tax_code} onInput=${setS('tax_code')} /><//><${Field} label="Điện thoại"><input value=${c.seller.phone} onInput=${setS('phone')} /><//></div>
      <${Field} label="Địa chỉ"><input value=${c.seller.address} onInput=${setS('address')} /><//>
      <div class="row"><button disabled=${saving} onClick=${save}>${saving ? 'Đang lưu…' : 'Lưu'}</button><span class="grow"></span><button class="ghost" onClick=${onClose}>Đóng</button></div>
    </div><//>`
}
