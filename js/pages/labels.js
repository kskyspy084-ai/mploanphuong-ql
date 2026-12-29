// In tem mã vạch cho hàng dùng mã nội bộ do web tạo (EAN-13 đầu "20", xem nút tạo mã trong form sản phẩm).
// Hai cách in:
//  - máy in nhiệt trong mạng LAN / Wi-Fi (vd. KPOS ZY307) qua app phụ "LP Máy in" trên Android: web vẽ tem thành ảnh rồi gửi;
//  - in bằng trình duyệt (máy tính, iPhone): mỗi tem một trang (máy in tem có driver) hoặc xếp lưới trên giấy A4.
import { html, useState, useEffect, useMemo, useRef, sb, q, vnd, toast, app, displayName, Loading } from '../lib.js'
import { savedPrinter, canDirect, printCanvas, modelWidth } from '../printer.js'
import { ean13Check } from './products.js'

const DOT = 8                       // máy in nhiệt 203 dpi: 8 chấm / mm
const BATCH = 60                    // số tem tối đa mỗi lần gửi sang app in (lệnh in quá dài thì Android không chuyển được)
const OPT_KEY = 'lp_tem_opt'
const DEF = { w: 40, h: 30, cols: 1, price: true, shop: false, cut: true, paper: 'tem' }
const SIZES = [[40, 30], [50, 30], [35, 22], [60, 40]]
const readOpt = () => { try { return { ...DEF, ...JSON.parse(localStorage.getItem(OPT_KEY) || '{}') } } catch { return { ...DEF } } }
const isStoreCode = (c) => /^20\d{11}$/.test(String(c || '')) && ean13Check(String(c).slice(0, 12)) === String(c)[12]

// ---------- Mã vạch EAN-13 -> dãy 95 vạch (1 = đen) ----------
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const R = L.map((p) => p.replace(/./g, (b) => (b === '0' ? '1' : '0')))
const G = R.map((p) => p.split('').reverse().join(''))
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
export function ean13Bits(code) {
  const d = String(code).split('').map(Number), par = PARITY[d[0]]
  let s = '101'
  for (let i = 1; i <= 6; i++) s += (par[i - 1] === 'L' ? L : G)[d[i]]
  s += '01010'
  for (let i = 7; i <= 12; i++) s += R[d[i]]
  return s + '101'
}

// ---------- Vẽ một tem lên canvas (đơn vị: chấm máy in) ----------
function wrap2(g, text, max) {
  const words = String(text).split(/\s+/), lines = []
  let line = ''
  for (const w of words) {
    const t = line ? line + ' ' + w : w
    if (g.measureText(t).width <= max || !line) line = t
    else { lines.push(line); line = w }
    if (lines.length === 2) break
  }
  if (lines.length < 2 && line) lines.push(line)
  if (lines.length === 2 && words.join(' ').length > lines.join(' ').length) {
    let l = lines[1]
    while (l.length > 1 && g.measureText(l + '…').width > max) l = l.slice(0, -1)
    lines[1] = l + '…'
  }
  return lines
}
function drawLabel(g, x0, y0, w, h, it, opt, shop) {
  const pad = 6, inner = w - pad * 2
  let y = y0 + pad
  g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'top'
  const fs = Math.max(14, Math.min(22, Math.round(h / 10)))
  if (opt.shop && shop) { g.font = `${fs - 4}px Arial, Roboto, sans-serif`; g.fillText(shop, x0 + w / 2, y, inner); y += fs - 1 }
  g.font = `bold ${fs}px Arial, Roboto, sans-serif`
  for (const line of wrap2(g, it.name, inner)) { g.fillText(line, x0 + w / 2, y, inner); y += fs + 2 }
  const priceH = opt.price ? fs + 6 : 0, digitsH = fs
  const bits = ean13Bits(it.code)
  const m = Math.max(1, Math.min(3, Math.floor(inner / 113)))          // độ rộng 1 vạch (chấm), chừa lề yên lặng 9 vạch mỗi bên
  const bw = m * 95, bx = x0 + Math.round((w - bw) / 2)
  const bh = Math.max(24, y0 + h - pad - priceH - digitsH - y - 2)
  for (let i = 0; i < 95; i++) if (bits[i] === '1') g.fillRect(bx + i * m, y + 2, m, bh)
  y += bh + 4
  g.font = `${digitsH - 2}px Arial, Roboto, sans-serif`
  g.fillText(it.code, x0 + w / 2, y, inner); y += digitsH
  if (opt.price) { g.font = `bold ${fs + 2}px Arial, Roboto, sans-serif`; g.fillText(vnd(it.price), x0 + w / 2, y, inner) }
}
/** Xếp các tem thành ảnh rộng đúng khổ giấy máy in */
function sheet(labels, opt, paperDots, shop) {
  const w = opt.w * DOT, h = opt.h * DOT, gap = 2 * DOT, rowGap = 3 * DOT
  const cols = Math.max(1, Math.min(opt.cols, Math.floor((paperDots + gap) / (w + gap))))
  const rows = Math.ceil(labels.length / cols)
  const cv = document.createElement('canvas')
  cv.width = paperDots; cv.height = Math.max(1, rows * h + (rows - 1) * rowGap + 8)
  const g = cv.getContext('2d', { willReadFrequently: true })
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height)
  const left = Math.round((paperDots - (cols * w + (cols - 1) * gap)) / 2)
  labels.forEach((it, i) => {
    const r = Math.floor(i / cols), c = i % cols
    drawLabel(g, left + c * (w + gap), r * (h + rowGap), w, h, it, opt, shop)
  })
  if (opt.cut) {                                                     // đường cắt nét đứt giữa các hàng tem
    g.fillStyle = '#000'
    for (let r = 1; r < rows; r++) { const yy = r * (h + rowGap) - rowGap / 2; for (let x = 0; x < paperDots; x += 14) g.fillRect(x, yy, 7, 1) }
  }
  return { cv, cols }
}

// ---------- In bằng trình duyệt: mã vạch dạng SVG, đo bằng mm ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
function svgBars(code) {
  const bits = ean13Bits(code)
  let r = ''
  for (let i = 0; i < 95; i++) if (bits[i] === '1') r += `<rect x="${i}" y="0" width="1" height="40"/>`
  return `<svg viewBox="0 0 95 40" preserveAspectRatio="none">${r}</svg>`
}
function browserPrint(labels, opt, shop) {
  const one = (it) => `<div class="t">${opt.shop && shop ? `<div class="s">${esc(shop)}</div>` : ''}<div class="n">${esc(it.name)}</div>
    <div class="b">${svgBars(it.code)}</div><div class="c">${it.code}</div>${opt.price ? `<div class="p">${esc(vnd(it.price))}</div>` : ''}</div>`
  const a4 = opt.paper === 'a4'
  const css = `@page{size:${a4 ? 'A4' : `${opt.w}mm ${opt.h}mm`};margin:${a4 ? '8mm' : '0'}}
    *{box-sizing:border-box}body{margin:0;font-family:Arial,Roboto,sans-serif;color:#000}
    .wrap{${a4 ? 'display:flex;flex-wrap:wrap;gap:2mm' : ''}}
    .t{width:${opt.w}mm;height:${opt.h}mm;padding:1mm 1.5mm;display:flex;flex-direction:column;align-items:center;overflow:hidden;
      ${a4 ? 'outline:0.2mm dashed #999;break-inside:avoid' : 'break-after:page'}}
    .s{font-size:2mm}.n{font-weight:700;font-size:2.6mm;line-height:1.15;text-align:center;max-height:6mm;overflow:hidden}
    .b{flex:1;width:${Math.min(opt.w - 4, 38)}mm;min-height:5mm;margin-top:.6mm}.b svg{width:100%;height:100%;display:block}
    .c{font-size:2.3mm;letter-spacing:.3mm}.p{font-weight:700;font-size:3mm}`
  const fr = document.createElement('iframe')
  fr.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'
  document.body.appendChild(fr)
  const d = fr.contentDocument
  d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><div class="wrap">${labels.map(one).join('')}</div></body></html>`); d.close()
  setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print() } finally { setTimeout(() => fr.remove(), 60000) } }, 300)
}

// ---------- Trang ----------
export function Labels({ params }) {
  const [items, setItems] = useState(null)
  const [qty, setQty] = useState({})            // khóa -> số tem
  const [find, setFind] = useState('')
  const [opt, setOptRaw] = useState(readOpt)
  const [batch, setBatch] = useState(0)
  const preview = useRef(null)
  const printer = savedPrinter()
  const shop = app.settings.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG'
  const setOpt = (k, v) => setOptRaw((o) => { const n = { ...o, [k]: v }; try { localStorage.setItem(OPT_KEY, JSON.stringify(n)) } catch { /* bỏ qua */ } return n })

  useEffect(() => {
    (async () => {
      const pat = '20___________'
      const [ps, us] = await Promise.all([
        q(sb.from('products').select('id,name,variant,unit,barcode,sku,sale_price,active').or(`barcode.like.${pat},sku.like.${pat}`).limit(2000)),
        q(sb.from('product_units').select('id,product_id,unit_name,barcode,sku,sale_price,active').or(`barcode.like.${pat},sku.like.${pat}`).limit(2000))
      ])
      const need = [...new Set(us.map((u) => u.product_id))].filter((id) => !ps.some((p) => p.id === id))
      const more = need.length ? await q(sb.from('products').select('id,name,variant,unit,active').in('id', need)) : []
      const byId = new Map([...ps, ...more].map((p) => [p.id, p]))
      const out = []
      for (const p of ps) {
        const code = isStoreCode(p.barcode) ? p.barcode : isStoreCode(p.sku) ? p.sku : ''
        if (code && p.active !== false) out.push({ key: 'p' + p.id, name: displayName(p), unit: p.unit, code, price: Number(p.sale_price) || 0 })
      }
      for (const u of us) {
        const p = byId.get(u.product_id), code = isStoreCode(u.barcode) ? u.barcode : isStoreCode(u.sku) ? u.sku : ''
        if (code && p && u.active !== false && p.active !== false && !out.some((x) => x.code === code)) {
          out.push({ key: 'u' + u.id, name: `${displayName(p)} · ${u.unit_name}`, unit: u.unit_name, code, price: Number(u.sale_price) || 0 })
        }
      }
      out.sort((a, b) => b.code.localeCompare(a.code))              // mã mới tạo lên đầu
      setItems(out)
      if (params?.[0]) { const hit = out.find((x) => x.code === params[0]); if (hit) setQty({ [hit.key]: 1 }) }
    })().catch((e) => { toast(e.message || 'Không tải được danh sách', true); setItems([]) })
  }, [])

  const shown = useMemo(() => {
    const k = find.trim().toLowerCase()
    return (items || []).filter((x) => !k || x.name.toLowerCase().includes(k) || x.code.includes(k))
  }, [items, find])
  const labels = useMemo(() => (items || []).flatMap((x) => Array(Math.max(0, qty[x.key] || 0)).fill(x)), [items, qty])
  const total = labels.length, batches = Math.ceil(total / BATCH)
  useEffect(() => { setBatch(0) }, [total])
  const paperDots = modelWidth(printer || { model: 'zy307' })
  const maxCols = Math.max(1, Math.floor((paperDots + 2 * DOT) / ((opt.w + 2) * DOT)))

  // Xem trước 2 hàng tem đầu
  useEffect(() => {
    const box = preview.current
    if (!box) return
    box.innerHTML = ''
    const sample = labels.length ? labels.slice(0, opt.cols * 2) : items?.length ? [items[0]] : []
    if (!sample.length) return
    const { cv } = sheet(sample, opt, paperDots, shop)
    cv.style.cssText = 'width:100%;max-width:' + Math.round(paperDots / DOT * 4) + 'px;border:1px dashed var(--line);border-radius:8px;background:#fff'
    box.appendChild(cv)
  }, [labels, opt, items])

  const setOne = (k, v) => setQty((o) => ({ ...o, [k]: Math.max(0, Math.min(999, Math.round(Number(v) || 0))) }))
  const addShown = (n) => setQty((o) => { const x = { ...o }; shown.forEach((it) => { x[it.key] = n ? (x[it.key] || 0) + n : 0 }); return x })
  async function printLan() {
    if (!printer) { location.hash = '#/printer'; return }
    const part = labels.slice(batch * BATCH, (batch + 1) * BATCH)
    const { cv } = sheet(part, opt, paperDots, shop)
    try { await printCanvas(cv, printer) } catch (e) { toast(e.message || 'Không in được', true); return }
    if (batch + 1 < batches) setBatch(batch + 1)
  }

  if (!items) return html`<${Loading} />`
  return html`<div class="col">
    <div class="row"><h1 class="grow" style="margin:0">In tem mã vạch</h1></div>
    <div class="small muted">Các sản phẩm dùng mã vạch nội bộ do web tạo (mã EAN-13 bắt đầu bằng 20). Nhập số tem cần in cho từng sản phẩm rồi bấm In.</div>
    <div class="card col">
      <b>Cỡ tem</b>
      <div class="chips">${SIZES.map(([w, h]) => html`<button type="button" class=${'chip' + (opt.w === w && opt.h === h ? ' on' : '')} onClick=${() => { setOpt('w', w); setOpt('h', h) }}>${w}×${h} mm</button>`)}</div>
      <div class="row">
        <label class="row" style="gap:6px">Rộng <input type="number" min="25" max="80" style="width:70px" value=${opt.w} onChange=${(e) => setOpt('w', Math.max(25, Math.min(80, Number(e.target.value) || 40)))} /> mm</label>
        <label class="row" style="gap:6px">Cao <input type="number" min="15" max="60" style="width:70px" value=${opt.h} onChange=${(e) => setOpt('h', Math.max(15, Math.min(60, Number(e.target.value) || 30)))} /> mm</label>
        <label class="row" style="gap:6px">Số tem mỗi hàng
          <select style="width:70px" value=${Math.min(opt.cols, maxCols)} onChange=${(e) => setOpt('cols', Number(e.target.value))}>${[1, 2, 3].filter((n) => n <= maxCols).map((n) => html`<option value=${n}>${n}</option>`)}</select></label>
      </div>
      <div class="row">
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${opt.price} onChange=${(e) => setOpt('price', e.target.checked)} /> In giá bán</label>
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${opt.shop} onChange=${(e) => setOpt('shop', e.target.checked)} /> In tên shop</label>
        <label class="row" style="gap:6px"><input type="checkbox" style="width:auto" checked=${opt.cut} onChange=${(e) => setOpt('cut', e.target.checked)} /> Đường cắt giữa các hàng</label>
      </div>
      <div ref=${preview}></div>
      <div class="small muted">Xem trước khổ giấy ${Math.round(paperDots / DOT)} mm của máy in${printer ? ` "${printer.name || printer.ip}"` : ''}. Máy in hóa đơn (vd. KPOS ZY307) dùng giấy decal nhiệt cuộn liền, cắt theo đường nét đứt.</div>
    </div>

    <div class="card col">
      <div class="row"><input class="grow" placeholder="Tìm tên hoặc mã vạch" value=${find} onInput=${(e) => setFind(e.target.value)} />
        <button class="soft sm" onClick=${() => addShown(1)}>+1 tem tất cả</button>
        <button class="ghost sm" onClick=${() => addShown(0)}>Bỏ chọn</button></div>
      ${!items.length ? html`<div class="muted">Chưa có sản phẩm nào dùng mã vạch nội bộ. Tạo mã bằng nút mã vạch trong form sản phẩm.</div>`
        : !shown.length ? html`<div class="muted">Không tìm thấy.</div>`
          : html`<div style="overflow-x:auto"><table><thead><tr><th>Sản phẩm</th><th>Mã vạch</th><th class="right">Giá</th><th class="right">Số tem</th></tr></thead>
        <tbody>${shown.slice(0, 300).map((it) => html`<tr key=${it.key}>
          <td>${it.name}</td><td class="nowrap">${it.code}</td><td class="right nowrap">${vnd(it.price)}</td>
          <td class="right"><div class="row" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">
            <button class="ghost sm" onClick=${() => setOne(it.key, (qty[it.key] || 0) - 1)}>−</button>
            <input type="number" min="0" style="width:58px;text-align:center" value=${qty[it.key] || 0} onInput=${(e) => setOne(it.key, e.target.value)} />
            <button class="ghost sm" onClick=${() => setOne(it.key, (qty[it.key] || 0) + 1)}>+</button></div></td></tr>`)}</tbody></table></div>`}
      ${shown.length > 300 && html`<div class="small muted">Đang hiện 300 / ${shown.length}. Gõ tên hoặc mã để tìm.</div>`}
    </div>

    <div class="card col" style="position:sticky;bottom:8px;z-index:5">
      <div class="row"><b class="grow">Tổng: ${total} tem</b>
        ${canDirect() && html`<button disabled=${!total} onClick=${printLan}>🖨️ ${!printer ? 'Cài máy in LAN' : batches > 1 ? `In đợt ${batch + 1}/${batches}` : 'In qua máy in LAN'}</button>`}
        <button class=${canDirect() ? 'ghost' : ''} disabled=${!total} onClick=${() => browserPrint(labels, { ...opt, cols: Math.min(opt.cols, maxCols) }, shop)}>In bằng trình duyệt</button>
      </div>
      <div class="row small">
        <span class="muted">Trình duyệt in:</span>
        <label class="row" style="gap:4px"><input type="radio" style="width:auto" name="paper" checked=${opt.paper === 'tem'} onChange=${() => setOpt('paper', 'tem')} /> mỗi tem một trang (máy in tem)</label>
        <label class="row" style="gap:4px"><input type="radio" style="width:auto" name="paper" checked=${opt.paper === 'a4'} onChange=${() => setOpt('paper', 'a4')} /> xếp kín giấy A4</label>
      </div>
      ${canDirect() && batches > 1 && html`<div class="small muted">Mỗi lần gửi tối đa ${BATCH} tem; in xong đợt này bấm lại để in đợt tiếp.</div>`}
      ${!canDirect() && html`<div class="small muted">iPhone chưa in thẳng ra máy in LAN được: dùng "In bằng trình duyệt" với máy in AirPrint, hoặc in từ máy tính / điện thoại Android.</div>`}
    </div>
  </div>`
}
