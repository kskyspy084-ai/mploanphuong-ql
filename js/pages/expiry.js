import { html, useState, useAsync, rpc, vnd, fmtDate, dayStart, app, isAdmin, can, attempt, Loading, Chips, DAY } from '../lib.js'

export function Expiry() {
  const warn = app.settings.expiry_warning_days || 90
  const [filter, setFilter] = useState('soon')
  const { data, loading, reload } = useAsync(() => rpc('expiring_batches', { p_until: dayStart() + 3650 * DAY }))
  async function writeOff(b) {
    if (!confirm(`Xuất hủy ${b.quantity} sản phẩm lô ${b.lot_number || ''} của ${b.product_name}?`)) return
    const ok = await attempt(() => rpc('adjust_batch', { p_batch_id: b.batch_id, p_actual: 0 }), 'Đã xuất hủy')
    if (ok !== undefined) reload()
  }
  const today = dayStart()
  const rows = (data || []).filter((b) => filter === 'expired' ? b.expiry_date < today : filter === 'soon' ? b.expiry_date <= today + warn * DAY : true)
  return html`<div class="col">
    <h1>Hạn sử dụng</h1>
    <${Chips} items=${[['expired', 'Đã hết hạn'], ['soon', `Trong ${warn} ngày`], ['all', 'Tất cả lô có HSD']]} value=${filter} onChange=${setFilter} />
    ${loading && !data ? html`<${Loading} />` : html`<div class="card table-wrap"><table>
      <thead><tr><th>Sản phẩm</th><th>Lô</th><th>HSD</th><th class="right">Còn</th>${can('cost') && html`<th class="right">Giá trị vốn</th>`}${can('stock') && html`<th></th>`}</tr></thead>
      <tbody>${rows.map((b) => {
        const days = Math.round((b.expiry_date - today) / DAY)
        return html`<tr><td><b>${b.product_name}</b>${b.variant ? ` (${b.variant})` : ''}<div class="muted small">${b.brand}</div></td><td>${b.lot_number || '-'}</td>
          <td><span class=${'tag ' + (days < 0 ? 'bad' : days <= 30 ? 'warn' : 'pri')}>${fmtDate(b.expiry_date)}</span>
            <div class="small muted">${days < 0 ? `Quá hạn ${-days} ngày` : `Còn ${days} ngày`}</div></td>
          <td class="right">${b.quantity}</td>${can('cost') && html`<td class="right">${vnd(b.quantity * b.cost_price)}</td>`}
          ${can('stock') && html`<td><button class="ghost sm" onClick=${() => writeOff(b)}>Xuất hủy</button></td>`}</tr>`
      })}</tbody></table>
      ${!rows.length && html`<div class="muted">Không có lô nào 🎉</div>`}</div>`}
  </div>`
}
