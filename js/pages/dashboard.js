import { html, useAsync, rpc, q, sb, allRows, vnd, num, fmtDate, fmtDateTime, dayStart, rangeOf, app, isAdmin, can, Stat, Loading, DAY, Alert, currentWarehouseId, warehouseName } from '../lib.js'

export function Dashboard() {
  // Nhiều kho: hết / sắp hết hàng tính theo kho đang làm việc; nhân viên chỉ thấy doanh thu kho mình (máy chủ lọc)
  const multiWh = (app.locations?.warehouses || []).length > 1
  const { data, loading } = useAsync(async () => {
    const [t0, t1] = rangeOf('today')
    const [m0, m1] = rangeOf('month')
    const warnDays = app.settings.expiry_warning_days || 90
    const [today, month, expiring, low, recent, openRes, soldOut] = await Promise.all([
      rpc('report_summary', { p_from: t0, p_to: t1 }),
      rpc('report_summary', { p_from: m0, p_to: m1 }),
      rpc('expiring_batches', { p_until: dayStart() + warnDays * DAY }),
      // Đếm hết hàng / sắp hết hàng ngay trên máy chủ (server/toi_uu_toc_do.sql); chưa chạy SQL thì đọc hết sản phẩm như cũ
      (multiWh ? rpc('dashboard_stock', { p_limit: 6, p_warehouse_id: currentWarehouseId() }).catch(() => rpc('dashboard_stock', { p_limit: 6 })) : rpc('dashboard_stock', { p_limit: 6 }))
        .then((r) => (Array.isArray(r) ? r[0] : r)).catch(() => null)
        .then((r) => r || allRows((f, t) => sb.from('products').select('id,name,variant,stock,min_stock').eq('active', true).order('stock').order('id').range(f, t))),
      q(sb.from('orders').select('*').order('created_at', { ascending: false }).limit(6)),
      q(sb.from('reservations').select('id').in('status', ['PENDING', 'CONFIRMED'])).catch(() => []),
      q(sb.from('product_deals').select('id,product_id').eq('active', true).not('sold_out_at', 'is', null)).catch(() => [])
    ])
    let outOfStock, lowList, lowCount
    if (Array.isArray(low)) {
      outOfStock = low.filter((p) => p.stock <= 0).length
      const lowAll = low.filter((p) => p.stock > 0 && p.stock <= p.min_stock)
      lowList = lowAll.slice(0, 6); lowCount = lowAll.length
    } else { outOfStock = Number(low.out_count) || 0; lowCount = Number(low.low_count) || 0; lowList = low.low || [] }
    return { today: today[0], month: month[0], expiring, low: lowList, lowCount, outOfStock, recent, openRes, soldOut }
  })
  if (loading || !data) return html`<${Loading} />`
  const expired = data.expiring.filter((b) => b.expiry_date < dayStart()).length
  return html`<div class="col" style="gap:16px">
    <h1>Xin chào, ${app.user.full_name} 👋</h1>
    ${multiWh && html`<div class="muted small" style="margin-top:-10px">🏪 ${isAdmin() ? 'Doanh thu: mọi kho • Tồn kho: ' : ''}${warehouseName(currentWarehouseId()) || 'Kho của bạn'}</div>`}
    ${data.openRes.length > 0 && html`<${Alert} cls="pri" href="#/reservations" title=${`${data.openRes.length} đơn giữ hàng cần xử lý`}
      sub="Khách giữ hàng / đặt hàng từ app. Bấm để nhận đơn hoặc xác nhận thanh toán." />`}
    ${can('deals') && data.soldOut.length > 0 && html`<${Alert} cls="bad" href="#/deals" title=${`${data.soldOut.length} ưu đãi đã bán hết suất`}
      sub="Tiếp tục (thêm suất) hay dừng chương trình?" />`}
    <div class="grid g4">
      <div class="card hero stat"><div class="muted small">Doanh thu hôm nay</div><div class="v">${vnd(data.today.revenue)}</div>
        <div class="small muted">${data.today.order_count} đơn${can('cost') ? ` • Lãi ${vnd(data.today.revenue - data.today.cost)}` : ''}</div></div>
      <${Stat} label="Doanh thu tháng" value=${vnd(data.month.revenue)} sub=${data.month.order_count + ' đơn'} />
      <${Stat} label="Lô sắp hết hạn" value=${num(data.expiring.length - expired)} sub=${`Đã hết hạn: ${expired}`} cls=${expired ? 'bad' : ''} />
      <a href="#/products" style="text-decoration:none;color:inherit"><${Stat} label="Sắp hết hàng" value=${num(data.lowCount)}
        sub=${`còn hàng nhưng dưới mức tối thiểu • Hết hàng: ${num(data.outOfStock)}`} cls=${data.lowCount ? 'warn' : ''} /></a>
    </div>
    <div class="grid g2">
      <div class="card"><h2>Đơn gần đây</h2>
        <table><tbody>${data.recent.map((o) => html`<tr class="click" onClick=${() => (location.hash = '#/orders/' + o.id)}>
          <td><b>${o.code}</b><div class="muted small">${fmtDateTime(o.created_at)} • ${o.customer_name}</div></td>
          <td class="right"><b>${vnd(o.total)}</b>${o.status === 'CANCELLED' && html`<div class="tag bad">Đã hủy</div>`}</td></tr>`)}</tbody></table>
        <a href="#/orders">Xem tất cả →</a>
      </div>
      <div class="card"><h2>Cần chú ý</h2>
        ${data.expiring.slice(0, 5).map((b) => html`<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)">
          <div class="grow">${b.product_name}${b.variant ? ` (${b.variant})` : ''}<div class="muted small">Lô ${b.lot_number || '-'} • còn ${b.quantity}</div></div>
          <span class=${'tag ' + (b.expiry_date < dayStart() ? 'bad' : 'warn')}>HSD ${fmtDate(b.expiry_date)}</span></div>`)}
        ${data.low.map((p) => html`<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)">
          <div class="grow">${p.name}${p.variant ? ` (${p.variant})` : ''}</div><span class="tag warn">Còn ${p.stock}</span></div>`)}
        ${!data.expiring.length && !data.low.length && html`<div class="muted">Không có gì cần chú ý 🎉</div>`}
      </div>
    </div>
  </div>`
}
