import { html, useState, useEffect, useAsync, q, rpc, sb, fmtDate, fmtDateTime, dayStart, DAY, toast, attempt, Modal, Field, Loading, Chips, Tag, DateInput, MoneyInput, num } from '../lib.js'

const thisMonth = () => new Date().getMonth() + 1
/** Kết quả gửi thông báo đẩy của bài */
const pushInfo = (p) => !p.pushed_at ? (p.push === false ? ' • không gửi thông báo' : '') : p.push_result ? ` • 🔔 đã gửi ${p.push_result.sent}/${p.push_result.total} điện thoại` : ' • 🔔 đang gửi'

/** Tin / banner hiển thị trên app khách hàng */
export function Posts() {
  const { data, loading, reload } = useAsync(() => q(sb.from('posts').select('*').order('created_at', { ascending: false }).limit(200)))
  const [editing, setEditing] = useState(null)
  const stats = useAsync(() => rpc('push_stats').catch(() => null))
  const now = Date.now()
  async function remove(p) {
    if (!confirm(`Xóa "${p.title}"? Bài sẽ không còn hiện trên app khách.`)) return
    if (await attempt(() => q(sb.from('posts').delete().eq('id', p.id)), 'Đã xóa') !== undefined) reload()
  }
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Bài đăng & banner</h1><button onClick=${() => setEditing({ kind: 'NEWS', title: '', body: '', published: true, push: true, start_at: null, end_at: null, customer_ids: [], voucher_enabled: false, voucher_mode: 'PRIVATE', voucher_discount_type: 'AMOUNT', voucher_discount_value: 0, voucher_min_order: 0, voucher_max_discount: 0, voucher_days: 7 })}>+ Bài mới</button></div>
    <div class="small muted">Banner hiện ở trang chủ app khách; tin hiện ở mục "Tin từ shop" trong tab Ưu đãi.
      ${stats.data && html` 🔔 ${stats.data.devices} điện thoại (${stats.data.customers} khách đã xác minh) đang nhận thông báo.`}</div>
    ${loading && !data ? html`<${Loading} />` : !data.length ? html`<div class="muted">Chưa có bài đăng.</div>` : data.map((p) => {
      const showing = p.published && (!p.start_at || p.start_at <= now) && (!p.end_at || p.end_at >= now)
      return html`<div class="card row"><div class="grow">
        <${Tag} cls="pri">${p.kind === 'BANNER' ? 'Banner' : 'Tin'}<//> <${Tag} cls=${showing ? 'ok' : ''}>${showing ? 'Đang hiển thị' : 'Không hiển thị'}<//>
        <${Tag} cls=${(p.customer_ids || []).length ? 'warn' : ''}>${(p.customer_ids || []).length ? `Gửi riêng ${p.customer_ids.length} khách` : 'Tất cả khách'}<//>
        ${p.voucher_enabled && html`<${Tag} cls="ok">🎟 ${p.voucher_mode === 'SHARED' ? 'QR dùng chung' : 'QR riêng'} · ${p.voucher_discount_type === 'PERCENT' ? p.voucher_discount_value + '%' : num(p.voucher_discount_value) + 'đ'}<//>`}
        <div><b>${p.title}</b></div><div class="small muted" style="white-space:pre-line">${(p.body || '').slice(0, 200)}</div>
        <div class="small muted">${fmtDate(p.created_at)}${p.end_at ? ' • đến ' + fmtDate(p.end_at) : ''}${pushInfo(p)}</div></div>
        <button class="ghost sm" onClick=${() => setEditing(p)}>Sửa</button><button class="ghost sm" onClick=${() => remove(p)}>Xóa</button></div>`
    })}
    ${editing && html`<${PostForm} p=${editing} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
  </div>`
}

function PostForm({ p, onClose, onSaved }) {
  const [f, setF] = useState({ ...p, limited: !!(p.start_at || p.end_at), start_day: dayStart(p.start_at ? new Date(p.start_at) : new Date()),
    end_day: dayStart(p.end_at ? new Date(p.end_at) : new Date(Date.now() + 7 * DAY)) })
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  // ----- Đối tượng: tất cả khách / khách được chọn -----
  const [selectedOnly, setSelectedOnly] = useState((p.customer_ids || []).length > 0)
  const [picked, setPicked] = useState([])          // [{ id, name, phone }]
  const [term, setTerm] = useState('')
  const [found, setFound] = useState([])
  useEffect(() => {
    const ids = p.customer_ids || []
    if (!ids.length) return
    q(sb.from('customers').select('id,name,phone').in('id', ids))
      .then((rows) => setPicked(ids.map((id) => rows.find((r) => r.id === id) || { id, name: 'Khách #' + id, phone: '' }))).catch(() => {})
  }, [])
  useEffect(() => {
    const t = term.trim()
    if (t.length < 2) { setFound([]); return }
    const h = setTimeout(() => q(sb.from('customers').select('id,name,phone').or(`name.ilike.%${t}%,phone.ilike.%${t}%`).limit(8))
      .then(setFound).catch(() => {}), 300)
    return () => clearTimeout(h)
  }, [term])
  async function save() {
    if (!f.title.trim()) return toast('Vui lòng nhập tiêu đề', true)
    if (selectedOnly && !picked.length) return toast('Hãy chọn ít nhất một khách hoặc chọn Tất cả khách', true)
    if (f.limited && f.end_day < f.start_day) return toast('Ngày kết thúc phải sau ngày bắt đầu', true)
    if (f.voucher_enabled && (!Number(f.voucher_discount_value) || Number(f.voucher_discount_value) < 1 || (f.voucher_discount_type === 'PERCENT' && Number(f.voucher_discount_value) > 100)))
      return toast('Nhập mức giảm voucher hợp lệ (phần trăm tối đa 100%)', true)
    const row = { kind: f.kind, title: f.title.trim(), body: (f.body || '').trim(), published: f.published, push: f.push !== false,
      start_at: f.limited ? f.start_day : null, end_at: f.limited ? f.end_day + DAY - 1 : null,
      customer_ids: selectedOnly ? picked.map((c) => c.id) : [],
      voucher_enabled: !!f.voucher_enabled, voucher_mode: f.voucher_mode || 'PRIVATE', voucher_discount_type: f.voucher_discount_type || 'AMOUNT',
      voucher_discount_value: Number(f.voucher_discount_value) || 0, voucher_min_order: Number(f.voucher_min_order) || 0,
      voucher_max_discount: Number(f.voucher_max_discount) || 0, voucher_days: Math.max(1, Math.min(365, Number(f.voucher_days) || 7)) }
    const r = await attempt(() => f.id
      ? q(sb.from('posts').update(row).eq('id', f.id).select().single())
      : q(sb.from('posts').insert(row).select().single()), 'Đã lưu bài đăng')
    if (r !== undefined) {
      onSaved()
      // Gửi push ngay sau khi đăng bài; khóa VAPID bí mật chỉ nằm trên Edge Function.
    }
  }
  return html`<${Modal} title=${f.id ? 'Sửa bài đăng' : 'Bài mới'} onClose=${onClose}><div class="col">
    <${Chips} items=${[['BANNER', 'Banner trang chủ'], ['NEWS', 'Tin từ shop']]} value=${f.kind} onChange=${(v) => set('kind', v)} />
    <${Field} label="Tiêu đề"><input value=${f.title} onInput=${(e) => set('title', e.target.value)} /><//>
    <${Field} label="Nội dung"><textarea rows="5" value=${f.body} onInput=${(e) => set('body', e.target.value)}></textarea><//>
    <div class="card col" style="padding:12px">
      <label class="row"><input type="checkbox" checked=${!!f.voucher_enabled} onChange=${(e) => set('voucher_enabled', e.target.checked)} style="width:auto" />🎟 Tặng voucher giảm giá dạng QR cho khách</label>
      ${f.voucher_enabled && html`<div class="grid g2">
        <${Field} label="Cách sử dụng mã QR"><${Chips} items=${[['PRIVATE', 'QR riêng'], ['SHARED', 'QR dùng chung']]} value=${f.voucher_mode || 'PRIVATE'} onChange=${(v) => set('voucher_mode', v)} /><//>
        <div class="small muted" style="grid-column:1/-1">${f.voucher_mode === 'SHARED'
          ? 'Mọi khách lưu voucher sẽ thấy cùng một mã QR. Mỗi khách chỉ sử dụng mã đó một lần; khách cần lưu voucher vào tài khoản trước khi thanh toán.'
          : 'Mỗi khách được cấp mã QR riêng, chỉ tài khoản đã lưu mã đó mới sử dụng được và chỉ dùng một lần.'}</div>
        <${Field} label="Kiểu giảm"><${Chips} items=${[['AMOUNT', 'Số tiền'], ['PERCENT', 'Phần trăm']]} value=${f.voucher_discount_type || 'AMOUNT'} onChange=${(v) => set('voucher_discount_type', v)} /><//>
        <${Field} label=${f.voucher_discount_type === 'PERCENT' ? 'Giảm (%)' : 'Giảm (đ)'}>
          <input type="number" step="1" min="1" max=${f.voucher_discount_type === 'PERCENT' ? 100 : undefined} value=${f.voucher_discount_value || ''} onInput=${(e) => set('voucher_discount_value', Number(e.target.value) || 0)} />
        <//>
        <${Field} label="Đơn tối thiểu (đ)"><${MoneyInput} value=${f.voucher_min_order || 0} onChange=${(v) => set('voucher_min_order', v)} /><//>
        ${f.voucher_discount_type === 'PERCENT' && html`<${Field} label="Giảm tối đa (đ), 0 = không giới hạn"><${MoneyInput} value=${f.voucher_max_discount || 0} onChange=${(v) => set('voucher_max_discount', v)} /><//>`}
        <${Field} label="Hiệu lực kể từ lúc lưu (ngày)"><input type="number" min="1" max="365" value=${f.voucher_days || 7} onInput=${(e) => set('voucher_days', Number(e.target.value) || 1)} /><//>
      </div>
      <div class="small muted">Mỗi tài khoản khách đã xác minh chỉ lưu voucher một lần cho bài này. Voucher dùng một lần cho từng khách.</div>`}
    </div>
    <label class="row"><input type="checkbox" checked=${f.published} onChange=${(e) => set('published', e.target.checked)} style="width:auto" />Hiển thị trên app khách</label>
    ${f.pushed_at ? html`<div class="small muted">🔔 Đã gửi thông báo lên điện thoại lúc ${fmtDateTime(f.pushed_at)}${pushInfo(f)}</div>`
      : html`<label class="row"><input type="checkbox" checked=${f.push !== false} onChange=${(e) => set('push', e.target.checked)} style="width:auto" />🔔 Gửi thông báo lên điện thoại khách ngay khi đăng${f.limited && f.start_day > Date.now() ? ' (bài hẹn giờ: gửi thủ công khi bắt đầu hiển thị)' : ''}</label>`}
    <${Field} label="Ai thấy bài này"><${Chips} items=${[[false, 'Tất cả khách'], [true, 'Khách được chọn']]} value=${selectedOnly} onChange=${setSelectedOnly} /><//>
    ${selectedOnly && html`<div class="col card" style="padding:10px">
      <div class="small muted">Chỉ khách đã xác minh tài khoản app mới thấy bài riêng.</div>
      <div><button class="soft sm" onClick=${async () => {
        const mm = String(thisMonth()).padStart(2, '0')
        const rows = await q(sb.from('customers').select('id,name,phone').like('birthday', `%-${mm}-%`).limit(2000)).catch(() => [])
        if (!rows.length) return toast('Chưa có khách nào sinh nhật tháng ' + thisMonth())
        setPicked((l) => [...l, ...rows.filter((r) => !l.some((x) => x.id === r.id))])
        toast(`Đã thêm ${rows.length} khách sinh nhật tháng ${thisMonth()}`)
      }}>🎂 Thêm khách sinh nhật tháng ${thisMonth()}</button></div>
      <input placeholder="Tìm khách (tên hoặc số điện thoại)" value=${term} onInput=${(e) => setTerm(e.target.value)} />
      ${found.filter((c) => !picked.some((x) => x.id === c.id)).map((c) => html`<div class="row click" style="padding:6px;border-bottom:1px solid var(--line);cursor:pointer"
        onClick=${() => { setPicked((l) => [...l, c]); setTerm('') }}><span class="grow">${c.name} • ${c.phone}</span><span class="small">+ Chọn</span></div>`)}
      ${picked.length ? html`<b class="small">Đã chọn ${picked.length} khách</b>
        <div class="chips">${picked.map((c) => html`<span class="chip on">${c.name}${c.phone ? ' • ' + c.phone : ''}
          <a style="margin-left:6px;cursor:pointer" onClick=${() => setPicked((l) => l.filter((x) => x.id !== c.id))}>×</a></span>`)}</div>`
        : html`<div class="small" style="color:#b42318">Chưa chọn khách nào</div>`}
    </div>`}
    <label class="row"><input type="checkbox" checked=${f.limited} onChange=${(e) => set('limited', e.target.checked)} style="width:auto" />Chỉ hiện trong khoảng thời gian</label>
    ${f.limited && html`<div class="grid g2"><${Field} label="Từ ngày"><${DateInput} value=${f.start_day} onChange=${(v) => set('start_day', v)} /><//>
      <${Field} label="Đến hết ngày"><${DateInput} value=${f.end_day} onChange=${(v) => set('end_day', v)} /><//></div>`}
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}
