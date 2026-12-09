import { html, useState, useEffect, useMemo, useAsync, q, sb, vnd, num, fmtDate, dayStart, DAY, toast, attempt, Modal, Field, Loading, Chips,
  MoneyInput, DateInput, Tag, displayName, DEAL_KINDS, dealKindLabel, dealRemaining } from '../lib.js'
import { useProductSearch } from '../product-search.js'

/** Hàng khuyến mại / giảm giá / thanh lý: giá ưu đãi áp tự động khi bán, hiện trên app khách */
export function Deals() {
  const { data, loading, reload } = useAsync(async () => {
    const [deals, products] = await Promise.all([
      q(sb.from('product_deals').select('*').order('end_at', { ascending: false })),
      q(sb.from('products').select('id,name,variant,sale_price,sku,barcode,brand').eq('active', true).order('name'))
    ])
    return { deals, products, byId: Object.fromEntries(products.map((p) => [p.id, p])) }
  })
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('running')
  const [editing, setEditing] = useState(null)
  const [extending, setExtending] = useState(null)
  const now = Date.now()
  if (loading && !data) return html`<${Loading} />`
  const soldOut = data.deals.filter((d) => d.active && d.sold_out_at)
  const shown = data.deals.filter((d) => (!kind || d.kind === kind) && (
    status === 'running' ? d.active && now >= d.start_at && now <= d.end_at :
    status === 'upcoming' ? d.active && now < d.start_at :
    status === 'ended' ? !d.active || now > d.end_at : true))
  async function stop(d) {
    if (await attempt(() => q(sb.from('product_deals').update({ active: false }).eq('id', d.id)), 'Đã dừng chương trình') !== undefined) reload()
  }
  async function remove(d) {
    if (!confirm('Xóa ưu đãi này? Sản phẩm trở về giá bán thường.')) return
    if (await attempt(() => q(sb.from('product_deals').delete().eq('id', d.id)), 'Đã xóa') !== undefined) reload()
  }
  const pname = (d) => data.byId[d.product_id] ? displayName(data.byId[d.product_id]) : 'Sản phẩm #' + d.product_id
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">Hàng khuyến mại & thanh lý</h1>
      <button onClick=${() => setEditing({ product_id: 0, kind: 'SALE', deal_price: 0, title: '', note: '', start_at: dayStart(), end_at: dayStart() + 14 * DAY - 1, active: true, quantity_limit: null })}>+ Thêm ưu đãi</button></div>
    <div class="small muted">Giá ưu đãi được áp dụng tự động khi bán (web, app) và hiển thị trên app khách hàng.</div>
    ${soldOut.map((d) => html`<div class="card alert bad"><div class="grow"><b>Đã bán hết suất ưu đãi: ${pname(d)}</b>
      <div class="small">Đã bán ${d.sold_qty} / ${d.quantity_limit} suất giá ${vnd(d.deal_price)}. Đang bán giá thường. Tiếp tục hay dừng chương trình?</div></div>
      <button onClick=${() => setExtending(d)}>Thêm suất</button><button class="ghost" onClick=${() => stop(d)}>Dừng chương trình</button></div>`)}
    <${Chips} items=${[['', 'Tất cả'], ...DEAL_KINDS]} value=${kind} onChange=${setKind} />
    <${Chips} items=${[['running', 'Đang chạy'], ['upcoming', 'Sắp diễn ra'], ['ended', 'Đã kết thúc / tắt'], ['all', 'Tất cả']]} value=${status} onChange=${setStatus} />
    <div class="card table-wrap"><table><thead><tr><th>Sản phẩm</th><th>Thời gian</th><th class="right">Giá ưu đãi</th><th class="right">Suất</th><th></th></tr></thead>
      <tbody>${shown.map((d) => {
        const p = data.byId[d.product_id]
        const pct = p ? Math.round((p.sale_price - d.deal_price) * 100 / p.sale_price) : 0
        const rem = dealRemaining(d)
        return html`<tr><td>${d.flash && html`<${Tag} cls="bad">⚡ Flash<//> `}<${Tag} cls="bad">${dealKindLabel(d.kind)}<//> <b>${pname(d)}</b>${d.title && html`<div class="small deal">${d.title}</div>`}</td>
          <td class="small">${fmtDate(d.start_at)} → ${fmtDate(d.end_at)}${!d.active ? html` <${Tag}>Đã tắt<//>` : ''}</td>
          <td class="right"><span class="deal">${vnd(d.deal_price)}</span><div class="strike">${p ? vnd(p.sale_price) : ''}</div><div class="small deal">-${pct}%</div></td>
          <td class="right small">${d.quantity_limit == null ? 'Không giới hạn' : html`còn <b>${rem}</b> / ${d.quantity_limit}<div class="muted">bán ${d.sold_qty} • giữ ${d.reserved_qty}</div>`}</td>
          <td class="right"><button class="ghost sm" onClick=${() => setEditing(d)}>Sửa</button> <button class="ghost sm" onClick=${() => remove(d)}>Xóa</button></td></tr>`
      })}</tbody></table>${!shown.length && html`<div class="muted" style="padding:12px">Chưa có ưu đãi trong mục này.</div>`}</div>
    ${editing && html`<${DealForm} d=${editing} products=${data.products} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); reload() }} />`}
    ${extending && html`<${ExtendForm} d=${extending} onClose=${() => setExtending(null)} onSaved=${() => { setExtending(null); reload() }} />`}
  </div>`
}

/** Thêm / sửa ưu đãi. [lockProduct]: mở từ trang sản phẩm */
export function DealForm({ d, products, lockProduct, onClose, onSaved }) {
  const [f, setF] = useState({ ...d, start_day: dayStart(new Date(d.start_at)), end_day: dayStart(new Date(d.end_at)), limited: d.quantity_limit != null, limit: d.quantity_limit ?? 20, byPct: false, pct: 0 })
  const [term, setTerm] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const product = products.find((p) => p.id === f.product_id)
  const find = useProductSearch(products)
  const matches = useMemo(() => (term.trim().length < 2 ? [] : find(term).direct.slice(0, 12)), [term, find])
  const price = !product ? 0 : f.byPct ? Math.floor(product.sale_price * (100 - Math.min(99, f.pct)) / 100 / 100) * 100 : f.deal_price
  async function save() {
    if (!product) return toast('Vui lòng chọn sản phẩm', true)
    if (!(price > 0)) return toast('Giá ưu đãi phải lớn hơn 0', true)
    if (price >= product.sale_price) return toast(`Giá ưu đãi phải thấp hơn giá bán (${vnd(product.sale_price)})`, true)
    if (!f.start_day || !f.end_day || f.end_day < f.start_day) return toast('Ngày kết thúc phải sau ngày bắt đầu', true)
    if (f.limited && !(f.limit > 0)) return toast('Số suất phải lớn hơn 0', true)
    // Số đã bán / đang giữ do máy chủ quản lý: không gửi
    const row = { product_id: product.id, kind: f.kind, deal_price: price, title: (f.title || '').trim(), note: (f.note || '').trim(),
      start_at: f.start_day, end_at: f.end_day + DAY - 1, active: f.active, quantity_limit: f.limited ? Number(f.limit) : null,
      ...('flash' in d || f.flash ? { flash: !!f.flash } : {}) }   // cột flash cần server/danh_gia_yeu_thich_diem_danh.sql
    const r = await attempt(() => f.id ? q(sb.from('product_deals').update(row).eq('id', f.id)) : q(sb.from('product_deals').insert(row)), 'Đã lưu ưu đãi')
    if (r !== undefined) onSaved()
  }
  return html`<${Modal} title=${f.id ? 'Sửa ưu đãi' : 'Thêm ưu đãi'} onClose=${onClose}><div class="col">
    ${product ? html`<div class="row card" style="padding:10px"><div class="grow"><b>${displayName(product)}</b><div class="small muted">Giá bán: ${vnd(product.sale_price)}</div></div>
        ${!f.id && !lockProduct && html`<button class="ghost sm" onClick=${() => set('product_id', 0)}>Đổi</button>`}</div>`
      : html`<input placeholder="Tìm sản phẩm (tên, SKU, mã vạch)" value=${term} onInput=${(e) => setTerm(e.target.value)} />
        ${matches.map((p) => html`<div class="row click" style="padding:6px;border-bottom:1px solid var(--line);cursor:pointer"
          onClick=${() => setF((o) => ({ ...o, product_id: p.id, deal_price: Math.floor(p.sale_price * 0.9 / 1000) * 1000 }))}>
          <div class="grow">${displayName(p)}</div><span class="small">${vnd(p.sale_price)}</span></div>`)}`}
    <${Chips} items=${DEAL_KINDS} value=${f.kind} onChange=${(v) => set('kind', v)} />
    <${Chips} items=${[[false, 'Nhập giá'], [true, 'Nhập % giảm']]} value=${f.byPct} onChange=${(v) => set('byPct', v)} />
    ${f.byPct ? html`<${Field} label="Giảm bao nhiêu %"><input type="number" min="1" max="99" value=${f.pct} onInput=${(e) => set('pct', Number(e.target.value) || 0)} /><//>`
      : html`<${Field} label="Giá ưu đãi"><${MoneyInput} value=${f.deal_price} onChange=${(v) => set('deal_price', v)} /><//>`}
    ${product && price > 0 && html`<div class="row"><span class="grow">Giá bán cho khách</span><b class="deal">${vnd(price)} (-${Math.round((product.sale_price - price) * 100 / product.sale_price)}%)</b></div>`}
    <${Field} label="Tiêu đề hiển thị cho khách"><input placeholder="VD: Cận date 03/2027" value=${f.title} onInput=${(e) => set('title', e.target.value)} /><//>
    <label class="row"><input type="checkbox" checked=${f.limited} onChange=${(e) => set('limited', e.target.checked)} style="width:auto" />
      Giới hạn số suất <span class="small muted">(khách thấy số suất còn lại; hết suất sẽ báo để quyết định)</span></label>
    ${f.limited && html`<${Field} label=${'Số suất ưu đãi' + (f.id ? ` (đã bán ${d.sold_qty || 0}, đang giữ ${d.reserved_qty || 0})` : '')}>
      <input type="number" min="1" value=${f.limit} onInput=${(e) => set('limit', Number(e.target.value) || 0)} /><//>`}
    <div class="grid g2"><${Field} label="Từ ngày"><${DateInput} value=${f.start_day} onChange=${(v) => set('start_day', v)} /><//>
      <${Field} label="Đến hết ngày"><${DateInput} value=${f.end_day} onChange=${(v) => set('end_day', v)} /><//></div>
    <label class="row"><input type="checkbox" checked=${!!f.flash} onChange=${(e) => set('flash', e.target.checked)} style="width:auto" />
      ⚡ Flash sale <span class="small muted">(hiện ở đầu trang chủ web khách, có đồng hồ đếm ngược tới lúc kết thúc)</span></label>
    <label class="row"><input type="checkbox" checked=${f.active} onChange=${(e) => set('active', e.target.checked)} style="width:auto" />Đang bật</label>
    <${Field} label="Ghi chú"><input value=${f.note || ''} onInput=${(e) => set('note', e.target.value)} /><//>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Lưu</button></div>
  </div><//>`
}

function ExtendForm({ d, onClose, onSaved }) {
  const [more, setMore] = useState(d.quantity_limit || 10)
  async function save() {
    if (!(more > 0)) return toast('Số suất thêm phải lớn hơn 0', true)
    const base = Math.max(d.quantity_limit || 0, d.sold_qty + d.reserved_qty)
    const r = await attempt(() => q(sb.from('product_deals').update({ quantity_limit: base + more }).eq('id', d.id)), 'Đã thêm suất, ưu đãi tiếp tục')
    if (r !== undefined) onSaved()
  }
  return html`<${Modal} title="Thêm suất ưu đãi" onClose=${onClose}><div class="col">
    <${Field} label="Thêm bao nhiêu suất"><input type="number" min="1" value=${more} onInput=${(e) => setMore(Number(e.target.value) || 0)} /><//>
    <div class="small muted">Ưu đãi tiếp tục với giá ${vnd(d.deal_price)} cho số suất thêm.</div>
    <div class="row"><div class="grow"></div><button class="ghost" onClick=${onClose}>Hủy</button><button onClick=${save}>Tiếp tục ưu đãi</button></div>
  </div><//>`
}
