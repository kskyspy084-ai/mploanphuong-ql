import { html, useState, useAsync, rpc, vnd, num, rangeOf, RANGES, RangePicker, rangeLabel, Chips, Stat, Loading } from '../lib.js'

export function Reports() {
  const [range, setRange] = useState('month')
  const [tab, setTab] = useState('overview')
  const { data, loading } = useAsync(async () => {
    const [p_from, p_to] = rangeOf(range)
    const [sum, daily, pay, products, suppliers, inv] = await Promise.all([
      rpc('report_summary', { p_from, p_to }), rpc('report_daily', { p_from, p_to }), rpc('report_payment', { p_from, p_to }),
      rpc('report_product_profit', { p_from, p_to, p_limit: 1000 }), rpc('report_supplier_profit', { p_from, p_to }), rpc('inventory_value')
    ])
    return { sum: sum[0], daily, pay, products, suppliers, inv }
  }, [range])
  return html`<div class="col">
    <h1>Báo cáo kinh doanh</h1>
    <${RangePicker} value=${range} onChange=${setRange} />
    <${Chips} items=${[['overview', 'Tổng quan'], ['product', 'Theo sản phẩm'], ['supplier', 'Theo nhà cung cấp']]} value=${tab} onChange=${setTab} />
    ${loading || !data ? html`<${Loading} />` : tab === 'overview' ? html`<${Overview} d=${data} />` : tab === 'product' ? html`<${ProfitTable} rows=${data.products} kind="product" />` : html`<${ProfitTable} rows=${data.suppliers} kind="supplier" />`}
  </div>`
}

function Overview({ d }) {
  const profit = d.sum.revenue - d.sum.cost
  const max = Math.max(1, ...d.daily.map((x) => x.revenue))
  return html`<div class="col">
    <div class="grid g4">
      <div class="card hero stat"><div class="muted small">Doanh thu</div><div class="v">${vnd(d.sum.revenue)}</div><div class="small muted">${d.sum.order_count} đơn</div></div>
      <${Stat} label="Lợi nhuận gộp" value=${vnd(profit)} sub=${d.sum.revenue ? `Biên lãi ${(profit * 100 / d.sum.revenue).toFixed(1)}%` : ''} />
      <${Stat} label="Giá trị đơn TB" value=${vnd(d.sum.order_count ? Math.round(d.sum.revenue / d.sum.order_count) : 0)} />
      <${Stat} label="Giá trị tồn kho" value=${vnd(d.inv)} />
    </div>
    <div class="card"><h2>Doanh thu theo ngày</h2>
      ${d.daily.length ? html`<div class="bars">${d.daily.map((x) => html`<div title=${`${x.day}: ${vnd(x.revenue)}`} style=${`height:${(x.revenue / max) * 100}%`}></div>`)}</div>
        <div class="row small muted"><span class="grow">${d.daily[0].day}</span><span>${d.daily[d.daily.length - 1].day}</span></div>` : html`<div class="muted">Chưa có dữ liệu</div>`}</div>
    <div class="card"><h2>Theo hình thức thanh toán</h2><table><tbody>${d.pay.map((p) => html`<tr><td>${p.method}</td><td class="right">${p.cnt} đơn</td><td class="right bold">${vnd(p.amount)}</td></tr>`)}</tbody></table></div>
  </div>`
}

function ProfitTable({ rows, kind }) {
  const [sort, setSort] = useState('profit')
  const list = rows.map((r) => ({ ...r, profit: r.revenue - r.discount - r.cost })).sort((a, b) => b[sort] - a[sort])
  return html`<div class="card table-wrap">
    <div class="row" style="margin-bottom:8px"><span class="muted small">Sắp xếp:</span>
      <${Chips} items=${[['profit', 'Lãi'], ['revenue', 'Doanh thu'], ['qty', 'Số lượng']]} value=${sort} onChange=${setSort} /></div>
    <table><thead><tr><th>${kind === 'product' ? 'Sản phẩm' : 'Nhà cung cấp'}</th>${kind === 'supplier' && html`<th class="right">Số SP</th>`}<th class="right">SL bán</th>
      <th class="right">Doanh thu</th><th class="right">Giảm giá</th><th class="right">Giá vốn</th><th class="right">Lãi</th><th class="right">Biên</th></tr></thead>
      <tbody>${list.map((r) => html`<tr><td><b>${kind === 'product' ? r.product_name : (r.supplier_name || 'Không xác định')}</b>${kind === 'product' && html`<div class="muted small">${r.brand}</div>`}</td>
        ${kind === 'supplier' && html`<td class="right">${r.product_count}</td>`}<td class="right">${num(r.qty)}</td><td class="right">${vnd(r.revenue)}</td>
        <td class="right small">${vnd(r.discount)}</td><td class="right small">${vnd(r.cost)}</td><td class=${'right bold ' + (r.profit >= 0 ? 'ok' : 'bad')}>${vnd(r.profit)}</td>
        <td class="right small">${r.revenue ? (r.profit * 100 / (r.revenue - r.discount || 1)).toFixed(1) + '%' : '-'}</td></tr>`)}</tbody></table></div>`
}
