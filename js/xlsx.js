// Ghi file .xlsx một trang tính (bản JavaScript của XlsxWriter.kt trong ứng dụng Android) + sổ S2a-HKD
import JSZip from './vendor/jszip.js'

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const numStr = (d) => (Number.isInteger(d) ? String(d) : String(d))
const colName = (c) => { let s = ''; while (c > 0) { const r = (c - 1) % 26; s = String.fromCharCode(65 + r) + s; c = Math.floor((c - 1) / 26) } return s }
const ref = (r, c) => colName(c) + r
const DEF = { size: 12, bold: false, italic: false, hAlign: null, vAlign: 'center', wrap: false, border: false, numFmt: 0, indent: 0 }

export class XlsxSheet {
  constructor(name) { this.name = name; this.styles = [{ ...DEF }]; this.rows = new Map(); this.heights = new Map(); this.widths = new Map(); this.merges = []; this.printTitles = null; this.freeze = 0 }
  style(o) {
    const st = { ...DEF, ...o }
    const key = JSON.stringify(st)
    const i = this.styles.findIndex((s) => JSON.stringify(s) === key)
    if (i >= 0) return i
    this.styles.push(st); return this.styles.length - 1
  }
  put(r, c, v, st) { if (!this.rows.has(r)) this.rows.set(r, new Map()); this.rows.get(r).set(c, { v, st }) }
  text(r, c, s, st = 0) { this.put(r, c, { t: 's', s }, st) }
  number(r, c, d, st = 0) { this.put(r, c, { t: 'n', d }, st) }
  date(r, c, dt, st) { const serial = Math.round((Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()) - Date.UTC(1899, 11, 30)) / 86400000); this.number(r, c, serial, st) }
  formula(r, c, f, cached, st = 0) { this.put(r, c, { t: 'f', f, d: cached }, st) }
  blank(r, c, st) { this.put(r, c, null, st) }
  merge(r1, c1, r2, c2) { this.merges.push(ref(r1, c1) + ':' + ref(r2, c2)) }
  width(c, w) { this.widths.set(c, w) }
  height(r, h) { this.heights.set(r, h) }

  async toBlob() {
    const fonts = []
    for (const s of this.styles) { const k = `${s.size}|${s.bold}|${s.italic}`; if (!fonts.includes(k)) fonts.push(k) }
    const ct = HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'
    const rr = HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    const wr = HEAD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS_REL}/styles" Target="styles.xml"/></Relationships>`
    let wb = HEAD + `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets><sheet name="${esc(this.name)}" sheetId="1" r:id="rId1"/></sheets>`
    if (this.printTitles) wb += `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${esc(this.name)}'!$${this.printTitles[0]}:$${this.printTitles[1]}</definedName></definedNames>`
    wb += '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'
    let st = HEAD + `<styleSheet xmlns="${NS_MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="${fonts.length}">`
    for (const k of fonts) { const [size, b, i] = k.split('|'); st += '<font>' + (b === 'true' ? '<b/>' : '') + (i === 'true' ? '<i/>' : '') + `<sz val="${size}"/><name val="Times New Roman"/><family val="1"/></font>` }
    st += '</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    st += `<cellXfs count="${this.styles.length}">`
    for (const s of this.styles) {
      st += `<xf numFmtId="${s.numFmt}" fontId="${fonts.indexOf(`${s.size}|${s.bold}|${s.italic}`)}" fillId="0" borderId="${s.border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment`
      if (s.hAlign) st += ` horizontal="${s.hAlign}"`
      st += ` vertical="${s.vAlign}"` + (s.wrap ? ' wrapText="1"' : '') + (s.indent > 0 ? ` indent="${s.indent}"` : '') + '/></xf>'
    }
    st += '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    let sh = HEAD + `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"`
    sh += this.freeze ? `><pane ySplit="${this.freeze}" topLeftCell="A${this.freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '/></sheetViews>'
    sh += '<sheetFormatPr defaultRowHeight="15.6"/><cols>' + [...this.widths.entries()].sort((a, b) => a[0] - b[0]).map(([c, w]) => `<col min="${c}" max="${c}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>'
    const allRows = [...new Set([...this.rows.keys(), ...this.heights.keys()])].sort((a, b) => a - b)
    for (const r of allRows) {
      sh += `<row r="${r}"` + (this.heights.has(r) ? ` ht="${this.heights.get(r)}" customHeight="1"` : '') + '>'
      const cells = [...(this.rows.get(r) || new Map()).entries()].sort((a, b) => a[0] - b[0])
      for (const [c, { v, st: si }] of cells) {
        sh += `<c r="${ref(r, c)}"` + (si ? ` s="${si}"` : '')
        if (v === null) sh += '/>'
        else if (v.t === 's') sh += ` t="inlineStr"><is><t xml:space="preserve">${esc(v.s)}</t></is></c>`
        else if (v.t === 'n') sh += `><v>${numStr(v.d)}</v></c>`
        else sh += `><f>${esc(v.f)}</f><v>${numStr(v.d)}</v></c>`
      }
      sh += '</row>'
    }
    sh += '</sheetData>'
    if (this.merges.length) sh += `<mergeCells count="${this.merges.length}">` + this.merges.map((m) => `<mergeCell ref="${m}"/>`).join('') + '</mergeCells>'
    sh += '<printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>'
    const zip = new JSZip()
    zip.file('[Content_Types].xml', ct); zip.file('_rels/.rels', rr); zip.file('xl/workbook.xml', wb)
    zip.file('xl/_rels/workbook.xml.rels', wr); zip.file('xl/styles.xml', st); zip.file('xl/worksheets/sheet1.xml', sh)
    return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', compression: 'DEFLATE' })
  }
}

// ---------- Sổ chi tiết doanh thu S2a-HKD (cùng cách tính với ứng dụng Android) ----------
export const tax = (total, pct) => Math.round(total * pct / 100)
export const pitForYear = (rev, rule) => tax(Math.max(0, rev - rule.threshold), rule.pit)
export const pitForPeriod = (total, prior, rule) => pitForYear(prior + total, rule) - pitForYear(prior, rule)
const money = (v) => Number(v).toLocaleString('vi-VN')
const pctStr = (p) => String(Number(p))
const voucherNo = (i, y) => String(i).padStart(3, '0') + '/' + y

export function buildTaxBook({ info, period, days, rule, prior, signDate }) {
  const x = new XlsxSheet('S2a-HKD')
  const bold = x.style({ bold: true, wrap: true }), formCode = x.style({ bold: true, hAlign: 'center', wrap: true })
  const formNote = x.style({ italic: true, hAlign: 'center', wrap: true }), title = x.style({ bold: true, hAlign: 'center' }), center = x.style({ hAlign: 'center' })
  const th = x.style({ size: 10, bold: true, hAlign: 'center', wrap: true, border: true }), thIdx = x.style({ size: 10, italic: true, hAlign: 'center', wrap: true, border: true })
  const tdCenter = x.style({ hAlign: 'center', border: true }), tdDate = x.style({ hAlign: 'center', border: true, numFmt: 164 })
  const tdText = x.style({ hAlign: 'left', border: true, indent: 1 }), tdMoney = x.style({ hAlign: 'right', border: true, numFmt: 3 })
  const tdBlank = x.style({ border: true }), sumLabel = x.style({ hAlign: 'center', border: true, wrap: true })
  const sumLabelBold = x.style({ bold: true, hAlign: 'center', border: true, wrap: true }), sumMoneyBold = x.style({ bold: true, hAlign: 'right', border: true, numFmt: 3 })
  const signItalic = x.style({ italic: true, hAlign: 'center' }), signBold = x.style({ bold: true, hAlign: 'center' })
  const note = x.style({ size: 10, italic: true, hAlign: 'left', vAlign: 'top', wrap: true })
  const orDots = (label, v, dots) => (v && v.trim() ? `${label} ${v.trim()}` : label + dots)
  const lineHeight = (t, min) => Math.max(min, 16.5 * Math.floor((t.length + 31) / 32))

  ;[[1, 2.66], [2, 15.11], [3, 16.66], [4, 32.55], [5, 25.22]].forEach(([c, w]) => x.width(c, w))
  const h1 = orDots('HỘ, CÁ NHÂN KINH DOANH:', info.name, '......'), h2 = orDots('Địa chỉ:', info.address, '.............................................')
  const h3 = orDots('Mã số thuế:', info.taxCode, '........................................')
  x.text(1, 1, h1, bold); x.merge(1, 1, 1, 3); x.text(1, 4, 'Mẫu số S2a-HKD', formCode); x.merge(1, 4, 1, 5)
  x.text(2, 1, h2, bold); x.merge(2, 1, 2, 3)
  x.text(2, 4, '(Kèm theo Thông tư số 152/2025/TT-BTC ngày 31 tháng 12 năm 2025 của Bộ trưởng Bộ Tài chính)', formNote); x.merge(2, 4, 2, 5)
  x.text(3, 1, h3, bold); x.merge(3, 1, 3, 3); x.merge(3, 4, 3, 5)
  x.height(1, lineHeight(h1, 33)); x.height(2, lineHeight(h2, 33)); x.height(3, lineHeight(h3, 21))
  x.text(6, 2, 'SỔ CHI TIẾT DOANH THU BÁN HÀNG HÓA, DỊCH VỤ', title); x.merge(6, 2, 6, 4)
  x.text(7, 2, orDots('Địa điểm kinh doanh:', info.location, '...............................'), center); x.merge(7, 2, 7, 4)
  x.text(8, 2, 'Kỳ kê khai: ' + period.label, center); x.merge(8, 2, 8, 4)
  x.text(10, 2, 'Chứng từ', th); x.blank(10, 3, th); x.merge(10, 2, 10, 3)
  x.text(10, 4, 'Diễn giải', th); x.blank(11, 4, th); x.merge(10, 4, 11, 4)
  x.text(10, 5, 'Số tiền', th); x.blank(11, 5, th); x.merge(10, 5, 11, 5)
  x.text(11, 2, 'Số hiệu', th); x.text(11, 3, 'Ngày, tháng', th)
  x.text(12, 2, 'A', thIdx); x.text(12, 3, 'B', thIdx); x.text(12, 4, 'C', thIdx); x.number(12, 5, 1, thIdx)
  x.height(10, 18); x.height(11, 18)
  let r = 13
  days.forEach((d, i) => {
    x.text(r, 2, voucherNo(i + 1, period.year), tdCenter); x.date(r, 3, d.date, tdDate)
    x.text(r, 4, d.amount > 0 ? 'Doanh thu bán hàng' : 'Không có doanh thu', tdText); x.number(r, 5, d.amount, tdMoney); r++
  })
  const last = r - 1, total = days.reduce((s, d) => s + d.amount, 0), vat = tax(total, rule.vat), pit = pitForPeriod(total, prior, rule)
  const summ = (row, label, ls, f, cached, ms) => { x.blank(row, 2, tdBlank); x.blank(row, 3, tdBlank); x.text(row, 4, label, ls); x.formula(row, 5, f, cached, ms) }
  const lim = rule.threshold, pr = pctStr(rule.pit)
  summ(r, 'Tổng cộng', sumLabel, days.length ? `SUM(E13:E${last})` : '0', total, tdMoney)
  summ(r + 1, 'Thuế GTGT', sumLabel, `ROUND(E${r}*${pctStr(rule.vat)}/100,0)`, vat, tdMoney)
  summ(r + 2, 'Thuế TNCN', sumLabel, prior <= 0 ? `ROUND(MAX(0,E${r}-${lim})*${pr}/100,0)` : `ROUND(MAX(0,E${r}+${prior}-${lim})*${pr}/100,0)-ROUND(MAX(0,${prior}-${lim})*${pr}/100,0)`, pit, tdMoney)
  summ(r + 3, 'Tổng số thuế GTGT phải nộp', sumLabelBold, `E${r + 1}`, vat, sumMoneyBold)
  summ(r + 4, 'Tổng số thuế TNCN phải nộp', sumLabelBold, `E${r + 2}`, pit, sumMoneyBold)
  let noteText = `Ghi chú: Thuế GTGT = ${pctStr(rule.vat).replace('.', ',')}% × Tổng cộng. Thuế TNCN = (Tổng doanh thu cả năm − ${money(lim)}) × ${pr.replace('.', ',')}%, bằng 0 nếu doanh thu cả năm không vượt ${money(lim)} đồng.`
  if (period.type !== 'year') noteText += ` Doanh thu từ 01/01/${period.year} đến trước kỳ: ${money(prior)} đồng; lũy kế đến hết kỳ: ${money(prior + total)} đồng.`
  x.text(r + 5, 2, noteText, note); x.merge(r + 5, 2, r + 5, 5); x.height(r + 5, period.type === 'year' ? 27 : 40)
  const s = r + 7
  x.text(s, 4, `Ngày ${signDate.getDate()} tháng ${signDate.getMonth() + 1} năm ${signDate.getFullYear()}`, signItalic); x.merge(s, 4, s, 5)
  x.text(s + 1, 4, 'NGƯỜI ĐẠI DIỆN HỘ KINH DOANH/', signBold); x.merge(s + 1, 4, s + 1, 5)
  x.text(s + 2, 4, 'CÁ NHÂN KINH DOANH', signBold); x.merge(s + 2, 4, s + 2, 5)
  x.text(s + 3, 4, '(Ký, họ tên và đóng dấu (nếu có))', signItalic); x.merge(s + 3, 4, s + 3, 5)
  if (info.representative?.trim()) { x.text(s + 8, 4, info.representative.trim(), signBold); x.merge(s + 8, 4, s + 8, 5) }
  x.freeze = 12; x.printTitles = [10, 12]
  return { sheet: x, total, vat, pit }
}
