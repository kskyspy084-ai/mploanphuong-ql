import { html, useState, useAsync, rpc, vnd, app, Chips, Loading, toast, PAYMENT_METHODS } from '../lib.js'
import { buildTaxBook, tax, pitForPeriod } from '../xlsx.js'

const pad = (n) => String(n).padStart(2, '0')
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function periodOf(type, year, idx) {
  let start, end, label, suffix
  if (type === 'year') { start = new Date(year, 0, 1); end = new Date(year, 11, 31); label = `Năm ${year}`; suffix = `${year}` }
  else if (type === 'quarter') { start = new Date(year, (idx - 1) * 3, 1); end = new Date(year, idx * 3, 0); label = `Quý ${['I', 'II', 'III', 'IV'][idx - 1]} năm ${year}`; suffix = `Q${idx}_${year}` }
  else { start = new Date(year, idx - 1, 1); end = new Date(year, idx, 0); label = `Tháng ${idx} năm ${year}`; suffix = `T${pad(idx)}_${year}` }
  return { type, year, start, end, label, suffix }
}

export function TaxBook() {
  const now = new Date()
  const t = app.settings.tax
  const [year, setYear] = useState(now.getFullYear())
  const [type, setType] = useState('year')
  const [idx, setIdx] = useState(Math.floor(now.getMonth() / 3) + 1)
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [untilToday, setUntilToday] = useState(false)
  const [methods, setMethods] = useState(t.methods)
  const rule = { vat: Number(t.vat), pit: Number(t.pit), threshold: Number(t.threshold) }
  const period = periodOf(type, year, type === 'quarter' ? idx : month)

  const { data, loading } = useAsync(async () => {
    let end = period.end
    if (untilToday && now < end && now >= period.start) end = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const from = period.start.getTime(), to = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1).getTime() - 1
    const rows = methods.length ? await rpc('tax_book_daily', { p_from: from, p_to: to, p_methods: methods }) : []
    const byDay = Object.fromEntries(rows.map((r) => [r.day, Number(r.revenue)]))
    const days = []
    for (let d = new Date(period.start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push({ date: d, amount: byDay[key(d)] || 0 })
    let prior = 0
    const yearStart = new Date(year, 0, 1).getTime()
    if (from > yearStart && methods.length) {
      const pr = await rpc('tax_book_daily', { p_from: yearStart, p_to: from - 1, p_methods: methods })
      prior = pr.reduce((s, r) => s + Number(r.revenue), 0)
    }
    return { days, prior }
  }, [type, year, idx, month, untilToday, methods.join('|')])

  async function exportXlsx() {
    const { sheet } = buildTaxBook({ info: app.settings.store_info, period, days: data.days, rule, prior: data.prior, signDate: new Date() })
    const blob = await sheet.toBlob()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `So_doanh_thu_S2a-HKD_${period.suffix}.xlsx`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    toast('Đã xuất sổ ' + period.label)
  }

  const total = data ? data.days.reduce((s, d) => s + d.amount, 0) : 0
  const vat = tax(total, rule.vat), pit = data ? pitForPeriod(total, data.prior, rule) : 0
  const ytd = (data?.prior || 0) + total
  return html`<div class="col" style="max-width:820px">
    <h1>Sổ doanh thu thuế (Mẫu S2a-HKD)</h1>
    ${!app.settings.store_info.name && html`<div class="card warn">Chưa có thông tin hộ kinh doanh. Nhập ở mục <a href="#/settings">Cài đặt</a>.</div>`}
    <div class="card col">
      <div class="row"><button class="ghost sm" onClick=${() => setYear(year - 1)}>‹</button><b>Năm ${year}</b>
        <button class="ghost sm" disabled=${year >= now.getFullYear()} onClick=${() => setYear(year + 1)}>›</button></div>
      <${Chips} items=${[['year', 'Cả năm'], ['quarter', 'Theo quý'], ['month', 'Theo tháng']]} value=${type} onChange=${setType} />
      ${type === 'quarter' && html`<${Chips} items=${[1, 2, 3, 4].map((q) => [q, 'Quý ' + ['I', 'II', 'III', 'IV'][q - 1]])} value=${idx} onChange=${setIdx} />`}
      ${type === 'month' && html`<${Chips} items=${[...Array(12)].map((_, i) => [i + 1, 'T' + (i + 1)])} value=${month} onChange=${setMonth} />`}
      <label class="row small"><input type="checkbox" style="width:auto" checked=${untilToday} onChange=${(e) => setUntilToday(e.target.checked)} />Chỉ liệt kê đến hôm nay (kỳ chưa kết thúc)</label>
      <div class="small muted">Số tiền mỗi ngày gồm hóa đơn thanh toán bằng:</div>
      <div class="chips">${PAYMENT_METHODS.map((m) => html`<button class=${'chip' + (methods.includes(m) ? ' on' : '')}
        onClick=${() => setMethods(methods.includes(m) ? methods.filter((x) => x !== m) : [...methods, m])}>${m}</button>`)}</div>
      <div class="small muted">Thuế GTGT ${rule.vat}% • Thuế TNCN ${rule.pit}% phần doanh thu cả năm vượt ${vnd(rule.threshold)} (đổi ở Cài đặt)</div>
    </div>
    <div class="card col">
      <h2 style="margin:0">Xem trước: ${period.label}</h2>
      ${loading || !data ? html`<${Loading} />` : html`
        <div class="row"><span class="grow muted">Số ngày trong sổ / có doanh thu</span><span>${data.days.length} / ${data.days.filter((d) => d.amount > 0).length}</span></div>
        <div class="row"><span class="grow bold">Tổng cộng</span><span class="bold pri">${vnd(total)}</span></div>
        <div class="row"><span class="grow">Thuế GTGT (${rule.vat}%)</span><span>${vnd(vat)}</span></div>
        ${type !== 'year' && html`<div class="row small muted"><span class="grow">Doanh thu từ đầu năm đến trước kỳ / lũy kế đến hết kỳ</span><span>${vnd(data.prior)} / ${vnd(ytd)}</span></div>`}
        <div class="row"><span class="grow">Thuế TNCN</span><span>${vnd(pit)}</span></div>
        <div class=${'small ' + (ytd > rule.threshold ? 'warn' : 'ok')}>${ytd > rule.threshold ? `Doanh thu lũy kế đã vượt ngưỡng ${vnd(ytd - rule.threshold)}.` : `Chưa vượt ngưỡng, còn ${vnd(rule.threshold - ytd)} nữa.`}</div>
        <div class="row"><span class="grow bold">Tổng thuế phải nộp</span><span class="bold bad">${vnd(vat + pit)}</span></div>
        <button class="big" disabled=${!methods.length} onClick=${exportXlsx}>⬇️ Xuất file Excel</button>`}
    </div>
  </div>`
}
