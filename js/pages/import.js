import { html, useState, rpc, q, sb, vnd, num, fmtDate, dayStart, toast, Chips, Field, parseBirthday, formatBirthday, genderLabel } from '../lib.js'
import { XlsxSheet } from '../xlsx.js'
import JSZip from '../vendor/jszip.js'

// =====================================================================
// Nhập dữ liệu từ Excel (.xlsx) / CSV: hàng hóa, nhà cung cấp, khách hàng
// Cùng quy tắc với app quản lý; hàng hóa hỗ trợ NHIỀU LÔ cho cùng mã SKU (mỗi dòng một lô)
// =====================================================================

/** "Số lượng nhập kho" -> "soluongnhapkho" (bỏ dấu, chữ thường, bỏ ký tự khác) */
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().replace(/[^a-z0-9]/g, '')

// Giá trị số trong XML của XLSX dùng dấu chấm thập phân, không có dấu phân cách
// hàng nghìn. Ví dụ tồn 2.375 hộp là số thập phân, không phải 2.375 hộp nguyên.
function toKiotNumber(raw) {
  const s = String(raw ?? '').trim().replace(/\s/g, '').replace(/(vnd|vnđ|đ|d)$/i, '')
  if (!s) return null
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return Number(s)
  if (/^-?\d+,\d+([eE][+-]?\d+)?$/.test(s)) return Number(s.replace(',', '.'))
  return toNumber(s)
}

const COLUMNS = {
  products: [
    ['sku', 'Mã SKU', true, ['masku', 'sku', 'mahang', 'mahanghoa', 'masp', 'masanpham'], 'Mã riêng của sản phẩm; nhiều dòng cùng SKU = nhiều lô'],
    ['name', 'Tên sản phẩm', true, ['tensanpham', 'tenhang', 'tenhanghoa', 'ten', 'tensp'], 'Chỉ cần ở dòng đầu của mỗi SKU'],
    ['brand', 'Thương hiệu', false, ['thuonghieu', 'nhanhieu', 'hang', 'brand'], ''],
    ['origin', 'Xuất xứ', false, ['xuatxu', 'nuocsanxuat', 'origin'], ''],
    ['category', 'Danh mục', false, ['danhmuc', 'nhomhang', 'loaihang', 'loai', 'category'], 'Chưa có sẽ tự tạo'],
    ['variant', 'Dung tích / màu', false, ['dungtichmau', 'dungtich', 'mau', 'quycach', 'phienban', 'variant'], 'VD: 50ml, Màu 06'],
    ['unit', 'Đơn vị tính', false, ['donvitinh', 'dvt', 'donvi', 'unit'], 'Chai, Tuýp, Hộp...'],
    ['barcode', 'Mã vạch', false, ['mavach', 'barcode', 'ean'], 'Nên định dạng ô là Văn bản'],
    ['cost', 'Giá vốn', false, ['giavon', 'gianhap', 'cost'], 'Của từng lô; bắt buộc nếu có số lượng nhập kho'],
    ['price', 'Giá bán', true, ['giaban', 'gia', 'price'], ''],
    ['minStock', 'Tồn tối thiểu', false, ['tontoithieu', 'nguongcanhbao', 'minstock'], ''],
    ['trackExpiry', 'Quản lý HSD', false, ['quanlyhsd', 'quanlyhansudung', 'cohsd'], 'Có / Không (mặc định Có)'],
    ['active', 'Đang kinh doanh', false, ['dangkinhdoanh', 'kinhdoanh', 'active'], 'Có / Không (mặc định Có)'],
    ['description', 'Mô tả', false, ['mota', 'description'], ''],
    ['qty', 'Số lượng nhập kho', false, ['soluongnhapkho', 'soluongnhap', 'tondauky', 'tonkho', 'soluong'], 'Của lô này; trống = chỉ khai báo sản phẩm'],
    ['supplier', 'Nhà cung cấp', false, ['nhacungcap', 'ncc', 'tennhacungcap'], 'Của lô; chưa có sẽ tự tạo'],
    ['lot', 'Số lô', false, ['solo', 'lot'], ''],
    ['expiry', 'Hạn sử dụng', false, ['hansudung', 'hsd', 'ngayhethan'], 'dd/mm/yyyy - bắt buộc nếu nhập kho hàng có HSD'],
    ['mfg', 'Ngày sản xuất', false, ['ngaysanxuat', 'nsx'], 'dd/mm/yyyy'],
    ['imageUrl', 'Ảnh (đường dẫn)', false, ['anhduongdan', 'anh', 'hinhanh', 'anhsanpham', 'linkanh', 'duongdananh', 'urlanh', 'image', 'imageurl', 'hinh'],
      'Link ảnh bắt đầu bằng https:// (ảnh đã đăng trên web, hoặc tải lên kho ảnh ở trang Sản phẩm)']
  ],
  suppliers: [
    ['name', 'Tên nhà cung cấp', true, ['tennhacungcap', 'nhacungcap', 'tenncc', 'ncc', 'ten'], 'Dùng để nhận biết khi nhập lại'],
    ['phone', 'Điện thoại', false, ['dienthoai', 'sodienthoai', 'sdt'], ''],
    ['address', 'Địa chỉ', false, ['diachi'], ''],
    ['note', 'Ghi chú', false, ['ghichu', 'mathangcungcap'], '']
  ],
  customers: [
    ['name', 'Họ tên', true, ['hoten', 'tenkhachhang', 'tenkhach', 'khachhang', 'ten'], ''],
    ['phone', 'Số điện thoại', true, ['sodienthoai', 'sdt', 'dienthoai'], 'Dùng để nhận biết khi nhập lại'],
    ['address', 'Địa chỉ', false, ['diachi'], ''],
    ['points', 'Điểm tích lũy', false, ['diemtichluy', 'diem', 'points'], 'Trống: giữ nguyên điểm hiện có'],
    ['birthday', 'Ngày sinh', false, ['ngaysinh', 'sinhnhat', 'birthday', 'dob'], 'dd/mm/yyyy hoặc dd/mm'],
    ['gender', 'Giới tính', false, ['gioitinh', 'gender', 'sex'], 'Nữ / Nam / Khác']
  ]
}
COLUMNS.orders = [
  ['code', 'Mã hóa đơn', true, ['mahoadon', 'sohoadon', 'mahd', 'madon', 'sohd'], 'Các dòng cùng mã gộp thành 1 hóa đơn; mã đã có trên hệ thống sẽ bỏ qua'],
  ['date', 'Ngày bán', true, ['ngayban', 'ngay', 'ngaygio', 'thoigian', 'ngayhoadon', 'thoigiantao'], 'dd/mm/yyyy hh:mm (hoặc ô Ngày của Excel)'],
  ['sku', 'Mã SKU', true, ['masku', 'sku', 'mahang', 'masp', 'mavach', 'barcode'], 'Mã SKU hoặc mã vạch của sản phẩm ĐÃ CÓ'],
  ['productName', 'Tên hàng', false, ['tenhang', 'tensanpham'], 'Chỉ để đối chiếu, không dùng để tìm sản phẩm'],
  ['qty', 'Số lượng', true, ['soluong', 'sl'], ''],
  ['price', 'Đơn giá', false, ['dongia', 'giaban', 'gia'], 'Trống: giá bán hiện tại'],
  ['cost', 'Giá vốn', false, ['giavon'], 'Trống: giá vốn hiện tại (chỉ dùng khi lưu lịch sử)'],
  ['supplier', 'Nhà cung cấp', false, ['nhacungcap', 'ncc', 'tennhacungcap'], 'Phải trùng tên nhà cung cấp đã có (để báo cáo lãi theo NCC)'],
  ['customerPhone', 'SĐT khách', false, ['sdtkhach', 'sodienthoaikhach', 'sodienthoai', 'sdt', 'dienthoai'], 'Trống: tìm theo mã khách / tên, không có thì khách lẻ'],
  ['customerCode', 'Mã khách KiotViet', false, ['makhachkiotviet', 'makhachhang', 'makh', 'makhach'], 'Khớp khách đã nhập từ KiotViet (số tạm 0000…)'],
  ['customerName', 'Tên khách', false, ['tenkhach', 'tenkhachhang', 'khachhang', 'hoten'], ''],
  ['discount', 'Giảm giá hóa đơn', false, ['giamgiahoadon', 'giamgia', 'chietkhau'], 'Giảm giá cả hóa đơn, ghi ở dòng đầu'],
  ['method', 'Thanh toán', false, ['thanhtoan', 'phuongthucthanhtoan', 'hinhthucthanhtoan', 'hinhthuc'], 'Tiền mặt / Chuyển khoản / Quẹt thẻ / Ví điện tử'],
  ['status', 'Trạng thái', false, ['trangthai'], 'Hóa đơn "Đã hủy" sẽ bỏ qua'],
  ['note', 'Ghi chú', false, ['ghichu'], '']
]
const TYPES = [['products', 'Hàng hóa'], ['kiot', 'KiotViet (hộp/miếng)'], ['suppliers', 'Nhà cung cấp'], ['customers', 'Khách hàng'], ['orders', 'Đơn hàng']]

// KiotViet xuất một dòng cho mỗi đơn vị. Mã HH liên quan là khóa nối chính xác;
// tồn mỗi dòng được quy đổi về đơn vị có factor nhỏ nhất trong nhóm.
function planKiotRows(rows) {
  const normHead = (s) => norm(s)
  let h = -1, map = {}
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const m = {}; (rows[i] || []).forEach((v, j) => { m[normHead(v)] = j })
    if (m[ normHead('Mã hàng') ] != null && m[normHead('Mã HH Liên quan')] != null) { h = i; map = m; break }
  }
  if (h < 0) throw new Error('Không nhận ra file xuất hàng hóa KiotViet (thiếu cột Mã hàng / Mã HH Liên quan)')
  const col = (name) => map[normHead(name)]
  const val = (r, name) => r[col(name)] ?? ''
  const groups = new Map(), issues = []
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] || [], sku = String(val(r, 'Mã hàng')).trim()
    if (!sku) continue
    const parent = String(val(r, 'Mã HH Liên quan')).trim() || sku
    const factor = toKiotNumber(val(r, 'Quy đổi')) ?? 1
    const stock = toKiotNumber(val(r, 'Tồn kho')) ?? 0
    const price = Math.round(toKiotNumber(val(r, 'Giá bán')) ?? 0)
    const cost = Math.round(toKiotNumber(val(r, 'Giá vốn')) ?? 0)
    if (!(factor > 0) || stock < 0 || !Number.isFinite(factor) || !Number.isFinite(stock)) { issues.push([i + 1, `${sku}: tồn hoặc tỷ lệ quy đổi không hợp lệ`]); continue }
    const item = { sku, barcode: String(val(r, 'Mã vạch')).trim(), name: String(val(r, 'Tên hàng')).trim(), unit: String(val(r, 'ĐVT')).trim() || 'Cái', factor, stock, price, cost,
      category: String(val(r, 'Nhóm hàng(3 Cấp)')).trim(), brand: String(val(r, 'Thương hiệu')).trim(), image: String(val(r, 'Hình ảnh (url1,url2...)')).split(',')[0].trim(),
      track: toYesNo(val(r, 'Quản lý lô-hạn sử dụng'), false), active: toYesNo(val(r, 'Đang kinh doanh'), true), row: i + 1, lots: [] }
    for (let n = 1; n <= 5; n++) {
      const lot = String(val(r, `Lô ${n}`)).trim(), qty = toKiotNumber(val(r, `Tồn ${n}`)) ?? 0, expRaw = val(r, `Hạn sử dụng ${n}`)
      if (lot || qty) item.lots.push({ lot, qty, expiry: expRaw ? toDate(expRaw) : null })
    }
    if (!groups.has(parent)) groups.set(parent, [])
    groups.get(parent).push(item)
  }
  const items = []
  for (const [rootSku, list] of groups) {
    const minFactor = Math.min(...list.map((x) => x.factor))
    const rawCanonicalUnits = list.map((x) => x.factor / minFactor)
    if (rawCanonicalUnits.some((x) => Math.abs(x - Math.round(x)) > 1e-7 || x < 1)) { issues.push([list[0].row, `${rootSku}: không thể quy đổi các đơn vị thành số nguyên`]); continue }
    const canonicalUnits = rawCanonicalUnits.map(Math.round)
    const canonical = list.map((x, j) => Math.round(x.stock * canonicalUnits[j]))
    const rootIdx = list.findIndex((x) => x.sku === rootSku)
    if (rootIdx < 0) { issues.push([list[0].row, `${rootSku}: thiếu dòng sản phẩm gốc được Mã HH Liên quan tham chiếu`]); continue }
    const expected = canonical[rootIdx]
    if (canonical.some((x) => x !== expected)) { issues.push([list[rootIdx].row, `${rootSku}: tồn quy đổi không khớp giữa các đơn vị (${canonical.join(', ')}). Đã bỏ nhóm này để tránh lệch kho.`]); continue }
    if (!list[rootIdx].name) { issues.push([list[rootIdx].row, `${rootSku}: thiếu tên sản phẩm`]); continue }
    const base = list.reduce((best, x) => x.factor < best.factor ? x : best, list[0])
    const units = list.map((x) => ({ unit_name: x.unit, sku: x.sku, barcode: x.barcode, conversion_factor: Math.round(x.factor / minFactor),
      sale_price: x.price, cost_price: Math.round(x.cost / x.factor * minFactor), is_base: x === base, source_code: rootSku, active: x.active }))
    const root = list[rootIdx]
    let lots = []
    // Ưu tiên lô của đơn vị gốc (thường là hộp); nếu không có, dùng dòng đơn vị nhỏ nhất.
    const lotSource = (root.lots.length ? root : list.find((x) => x.lots.length))
    if (lotSource) {
      const ratio = Math.round(lotSource.factor / minFactor)
      lots = lotSource.lots.map((l) => ({ lot_number: l.lot, quantity: Math.round(l.qty * ratio), expiry_date: l.expiry })).filter((l) => l.quantity > 0)
    }
    if (lots.reduce((s, l) => s + l.quantity, 0) !== expected) lots = [{ lot_number: 'KIOT-SNAPSHOT', quantity: expected, expiry_date: null }].filter((l) => l.quantity > 0)
    items.push({ sku: rootSku, name: root.name, barcode: base.barcode, unit: base.unit, stock: expected, cost_price: base.cost,
      sale_price: base.price, brand: root.brand, category: root.category, image_path: root.image, active: list.some((x) => x.active),
      track_expiry: root.track, units, lots })
  }
  return { type: 'kiot', items, issues, summary: [['Nhóm sản phẩm', items.length], ['Mã đơn vị / mã vạch liên kết', items.reduce((s, p) => s + p.units.length, 0)],
    ['Sản phẩm có nhiều đơn vị', items.filter((p) => p.units.length > 1).length], ['Tồn gốc sau quy đổi', items.reduce((s, p) => s + p.stock, 0)], ['Nhóm sai tồn bị bỏ qua', issues.length]] }
}
const SAMPLES = {
  products: [
    ['KEM-50', 'Kem dưỡng ẩm phục hồi', 'Laneige', 'Hàn Quốc', 'Chăm sóc da', '50ml', 'Hộp', '8806334355432', 290000, 435000, 3, 'Có', 'Có', '', 12, 'NPP Thiên Nhiên', 'L01', '30/06/2027', '', 'https://ten-shop.vn/anh/kem-duong-50ml.jpg'],
    ['KEM-50', '', '', '', '', '', '', '', 285000, '', '', '', '', '', 5, 'NPP Thiên Nhiên', 'L02', '30/11/2026', '', ''],
    ['CO-01', 'Cọ trang điểm', 'Vacosi', 'Việt Nam', 'Dụng cụ', '', 'Cái', '', 45000, 89000, 5, 'Không', 'Có', '', 20, '', '', '', '', '']
  ],
  suppliers: [['NPP Thiên Nhiên', '0909123456', '12 Lê Lợi, Q1', 'Mỹ phẩm Hàn Quốc']],
  customers: [['Nguyễn Thị Lan', '0901234567', 'Hà Nội', 120, '14/03/1995', 'Nữ'], ['Trần Minh Anh', '0912345678', '', '', '05/11', 'Nữ']],
  orders: [
    ['HD-CU-0001', '20/09/2026 09:30', 'KEM-50', 'Kem dưỡng ẩm phục hồi', 1, 435000, 290000, 'NPP Thiên Nhiên', '0901234567', '', 'Nguyễn Thị Lan', 35000, 'Chuyển khoản', 'Hoàn thành', ''],
    ['HD-CU-0001', '20/09/2026 09:30', 'CO-01', 'Cọ trang điểm', 2, 89000, '', '', '', '', '', '', '', '', ''],
    ['HD-CU-0002', '21/09/2026 15:05', '8806334355432', '', 1, '', '', '', '', 'KH000876', '', '', 'Tiền mặt', '', 'Khách KiotViet không có SĐT']
  ]
}

// ---------- Đọc dữ liệu ----------
export function toNumber(raw) {
  let s = String(raw ?? '').trim().replace(/\s/g, '').replace(/(vnd|vnđ|đ|d)$/i, '')
  if (!s) return null
  // Kiểu Việt Nam: dấu chấm / phẩy ngăn cách nghìn (435.000, 1.250.000, 1,250,000) - xét TRƯỚC số thập phân
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''))
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  s = s.replace(',', '.')
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
}
function toPhone(raw) {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.startsWith('84') && d.length === 11) d = '0' + d.slice(2)
  if (d.length === 9 && !d.startsWith('0')) d = '0' + d      // Excel bỏ mất số 0 đầu
  return d
}
const excelSerialToDate = (n) => new Date(Math.round((n - 25569) * 86400000) + new Date().getTimezoneOffset() * 60000)
/** dd/mm/yyyy | yyyy-mm-dd | số ngày kiểu Excel -> mili-giây đầu ngày; trống -> null; sai -> NaN */
function toDate(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) { const n = Number(s); return n > 59 && n < 80000 ? dayStart(excelSerialToDate(n)) : NaN }
  let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/)
  if (m) { let y = +m[3]; if (y < 100) y += 2000; const d = new Date(y, +m[2] - 1, +m[1]); return d.getMonth() === +m[2] - 1 ? d.getTime() : NaN }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3]); return d.getMonth() === +m[2] - 1 ? d.getTime() : NaN }
  return NaN
}
/** dd/mm/yyyy [hh:mm[:ss]] | yyyy-mm-dd hh:mm | số kiểu Excel (có phần giờ) -> mili-giây; trống -> null; sai -> NaN */
export function toDateTime(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) { const n = Number(s); return n > 59 && n < 80000 ? excelSerialToDate(n).getTime() : NaN }
  let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) {
    let y = +m[3]; if (y < 100) y += 2000
    const d = new Date(y, +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))
    return d.getMonth() === +m[2] - 1 && d.getDate() === +m[1] ? d.getTime() : NaN
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)); return d.getMonth() === +m[2] - 1 ? d.getTime() : NaN }
  return NaN
}
function toMethod(raw) {
  const k = norm(raw)
  if (!k) return 'Tiền mặt'
  if (k.includes('chuyen') || k.includes('ck') || k.includes('bank')) return 'Chuyển khoản'
  if (k.includes('the') || k.includes('card') || k.includes('pos')) return 'Quẹt thẻ'
  if (k.includes('vi') || k.includes('momo') || k.includes('zalo') || k.includes('vnpay')) return 'Ví điện tử'
  return 'Tiền mặt'
}

function toYesNo(raw, def) {
  const k = norm(raw)
  if (!k) return def
  if (['co', 'yes', 'y', '1', 'x', 'true', 'dung'].includes(k)) return true
  if (['khong', 'no', 'n', '0', 'false', 'sai'].includes(k)) return false
  return def
}
function toGender(raw) {
  const k = norm(raw)
  if (!k) return null
  if (['nu', 'f', 'female'].includes(k)) return 'FEMALE'
  if (['nam', 'm', 'male'].includes(k)) return 'MALE'
  if (k.startsWith('kh') || k === 'other') return 'OTHER'
  return ''
}

/** Đọc trang tính đầu tiên của .xlsx -> mảng dòng (mỗi dòng mảng chuỗi) */
export async function readXlsx(file) {
  const zip = await JSZip.loadAsync(file)
  const parse = (x) => new DOMParser().parseFromString(x, 'application/xml')
  // Bỏ ký tự BOM đầu file (file xuất từ KiotViet có BOM, làm trình đọc XML báo lỗi)
  const text = async (p) => (zip.file(p) ? (await zip.file(p).async('string')).replace(/^\uFEFF/, '') : null)
  // Trang tính đầu tiên theo workbook.xml + rels
  let sheetPath = 'xl/worksheets/sheet1.xml'
  const wb = await text('xl/workbook.xml'); const rels = await text('xl/_rels/workbook.xml.rels')
  if (wb && rels) {
    const first = parse(wb).getElementsByTagName('sheet')[0]
    const rid = first?.getAttribute('r:id') || first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    const rel = [...parse(rels).getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid)
    if (rel) { const t = rel.getAttribute('Target'); sheetPath = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '') }
  }
  const shared = []
  const ss = await text('xl/sharedStrings.xml')
  if (ss) for (const si of parse(ss).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''))
  const sheet = await text(sheetPath)
  if (!sheet) throw new Error('Không đọc được trang tính trong file')
  const colIdx = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1 }
  const rows = []
  for (const row of parse(sheet).getElementsByTagName('row')) {
    const r = +row.getAttribute('r') - 1
    const cells = []
    for (const c of row.getElementsByTagName('c')) {
      const t = c.getAttribute('t'); const v = c.getElementsByTagName('v')[0]?.textContent ?? ''
      let val = v
      if (t === 's') val = shared[+v] ?? ''
      else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('')
      else if (t === 'b') val = v === '1' ? 'Có' : 'Không'
      cells[colIdx(c.getAttribute('r'))] = val
    }
    rows[r] = cells
    if (rows.length > 100000) throw new Error('File quá lớn (tối đa 100.000 dòng)')
  }
  return rows.map((r) => (r || []).map((v) => (v ?? '').toString()))
}
/** CSV (dấu phẩy hoặc chấm phẩy, có ngoặc kép) */
async function readCsv(file) {
  const t = (await file.text()).replace(/^\uFEFF/, '')
  const sep = (t.split('\n')[0].match(/;/g) || []).length > (t.split('\n')[0].match(/,/g) || []).length ? ';' : ','
  const rows = []; let row = []; let cur = ''; let quote = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (quote) { if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') quote = false; else cur += ch; continue }
    if (ch === '"') quote = true
    else if (ch === sep) { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = '' }
    else cur += ch
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  return rows
}

/** Tìm dòng tiêu đề (trong 15 dòng đầu, dòng khớp nhiều cột nhất) -> { map: key -> chỉ số cột, data: [{ rowNo, get(key) }] } */
function mapColumns(rows, type) {
  const cols = COLUMNS[type]
  let best = { idx: -1, map: {}, hits: 0 }
  for (let i = 0; i < Math.min(15, rows.length); i++) {
    const map = {}; let hits = 0
    ;(rows[i] || []).forEach((h, ci) => {
      const k = norm(h)
      const col = cols.find((c) => !(c[0] in map) && (c[3].includes(k) || norm(c[1]) === k))
      if (col) { map[col[0]] = ci; hits++ }
    })
    if (hits > best.hits) best = { idx: i, map, hits }
  }
  const missing = cols.filter((c) => c[2] && !(c[0] in best.map)).map((c) => c[1])
  if (best.idx < 0 || missing.length) throw new Error('Không tìm thấy cột bắt buộc: ' + (missing.join(', ') || cols.filter((c) => c[2]).map((c) => c[1]).join(', ')) + '. Hãy dùng file mẫu.')
  const data = []
  for (let i = best.idx + 1; i < rows.length; i++) {
    const r = rows[i] || []
    if (!r.some((v) => String(v).trim())) continue
    data.push({ rowNo: i + 1, get: (k) => (k in best.map ? String(r[best.map[k]] ?? '').trim() : '') })
  }
  return data
}

// ---------- Lập kế hoạch (xem trước) ----------
/** Đọc toàn bộ bảng theo trang 1.000 dòng (máy chủ giới hạn số dòng mỗi lần đọc) */
async function fetchAll(table, cols) {
  const out = []
  for (let from = 0; ; from += 1000) {
    const page = await q(sb.from(table).select(cols).order('id').range(from, from + 999))
    out.push(...page)
    if (page.length < 1000) return out
  }
}
async function planProducts(data, opts) {
  const [prods, cats, sups] = await Promise.all([
    fetchAll('products', 'id,sku,name,track_expiry'), fetchAll('categories', 'id,name'), fetchAll('suppliers', 'id,name')])
  const bySku = Object.fromEntries(prods.map((p) => [p.sku.toLowerCase(), p]))
  const issues = []; const items = new Map()    // sku -> { info, existing, lots: [] }
  const today = dayStart()
  for (const d of data) {
    const sku = d.get('sku')
    if (!sku) { issues.push([d.rowNo, 'Thiếu mã SKU']); continue }
    const key = sku.toLowerCase()
    let it = items.get(key)
    if (!it) {
      const existing = bySku[key]
      const name = d.get('name'); const price = toNumber(d.get('price'))
      if (!existing && !name) { issues.push([d.rowNo, `SKU ${sku}: thiếu tên sản phẩm`]); continue }
      if (!existing && (price == null || isNaN(price) || price < 0)) { issues.push([d.rowNo, `SKU ${sku}: giá bán không hợp lệ`]); continue }
      if (price != null && (isNaN(price) || price < 0)) { issues.push([d.rowNo, `SKU ${sku}: giá bán không hợp lệ: ${d.get('price')}`]); continue }
      const minStock = toNumber(d.get('minStock'))
      const imageUrl = d.get('imageUrl')
      if (imageUrl && !/^https?:\/\/\S+$/i.test(imageUrl)) { issues.push([d.rowNo, `SKU ${sku}: đường dẫn ảnh phải bắt đầu bằng http:// hoặc https://`]); continue }
      it = { sku, existing, lots: [], update: !existing || opts.updateExisting, info: {
        name, price, brand: d.get('brand'), origin: d.get('origin'), category: d.get('category'), variant: d.get('variant'), unit: d.get('unit'),
        barcode: d.get('barcode'), description: d.get('description'), imageUrl, minStock: minStock != null && !isNaN(minStock) ? Math.max(0, Math.round(minStock)) : null,
        trackExpiry: toYesNo(d.get('trackExpiry'), existing ? existing.track_expiry : true), active: toYesNo(d.get('active'), true) } }
      items.set(key, it)
    }
    // Lô nhập kho của dòng này
    const qty = toNumber(d.get('qty'))
    if (qty == null || qty === 0) continue
    if (isNaN(qty) || qty < 0 || !Number.isInteger(qty)) { issues.push([d.rowNo, `SKU ${sku}: số lượng không hợp lệ: ${d.get('qty')}`]); continue }
    const cost = toNumber(d.get('cost'))
    if (cost == null || isNaN(cost) || cost < 0) { issues.push([d.rowNo, `SKU ${sku}: thiếu hoặc sai giá vốn của lô`]); continue }
    const exp = toDate(d.get('expiry')); const mfg = toDate(d.get('mfg'))
    if (Number.isNaN(exp)) { issues.push([d.rowNo, `SKU ${sku}: hạn sử dụng không hợp lệ: ${d.get('expiry')}`]); continue }
    if (Number.isNaN(mfg)) { issues.push([d.rowNo, `SKU ${sku}: ngày sản xuất không hợp lệ: ${d.get('mfg')}`]); continue }
    if (it.info.trackExpiry && exp == null) { issues.push([d.rowNo, `SKU ${sku}: hàng quản lý HSD cần có hạn sử dụng`]); continue }
    if (exp != null && exp < today) { issues.push([d.rowNo, `SKU ${sku}: lô ${d.get('lot') ? d.get('lot') + ' ' : ''}đã hết hạn (${fmtDate(exp)}), không nhập kho`]); continue }
    it.lots.push({ rowNo: d.rowNo, qty, cost: Math.round(cost), exp, mfg, lot: d.get('lot'), supplier: d.get('supplier') })
  }
  const list = [...items.values()]
  const newCats = [...new Set(list.filter((i) => i.update && i.info.category).map((i) => i.info.category.trim()))].filter((n) => !cats.some((c) => c.name.toLowerCase() === n.toLowerCase()))
  const newSups = [...new Set(list.flatMap((i) => i.lots.map((l) => l.supplier)).filter(Boolean))].filter((n) => !sups.some((s) => s.name.toLowerCase() === n.toLowerCase()))
  const lots = list.reduce((s, i) => s + i.lots.length, 0)
  return { type: 'products', items: list, issues, cats, sups, newCats, newSups,
    summary: [['Sản phẩm mới', list.filter((i) => !i.existing).length], ['Cập nhật (theo SKU)', list.filter((i) => i.existing && i.update).length],
      ['Lô nhập kho', lots], ['Tổng số lượng nhập', list.reduce((s, i) => s + i.lots.reduce((a, l) => a + l.qty, 0), 0)],
      ['Danh mục mới', newCats.length], ['Nhà cung cấp mới', newSups.length]] }
}

async function planSuppliers(data, opts) {
  const sups = await fetchAll('suppliers', '*')
  const byName = Object.fromEntries(sups.map((s) => [s.name.toLowerCase(), s]))
  const issues = []; const items = []; const seen = new Set()
  for (const d of data) {
    const name = d.get('name')
    if (!name) { issues.push([d.rowNo, 'Thiếu tên nhà cung cấp']); continue }
    if (seen.has(name.toLowerCase())) { issues.push([d.rowNo, `Nhà cung cấp "${name}" bị lặp trong file`]); continue }
    seen.add(name.toLowerCase())
    const existing = byName[name.toLowerCase()]
    if (existing && !opts.updateExisting) continue
    items.push({ rowNo: d.rowNo, existing, row: { name, phone: d.get('phone') ? toPhone(d.get('phone')) : existing?.phone || '', address: d.get('address') || existing?.address || '', note: d.get('note') || existing?.note || '' } })
  }
  return { type: 'suppliers', items, issues, summary: [['Nhà cung cấp mới', items.filter((i) => !i.existing).length], ['Cập nhật (theo tên)', items.filter((i) => i.existing).length]] }
}

async function planCustomers(data, opts) {
  const all = await fetchAll('customers', 'id,name,phone,address,points,birthday,gender')
  const byPhone = Object.fromEntries(all.map((c) => [c.phone, c]))
  const issues = []; const items = []; const seen = new Set()
  for (const d of data) {
    const phone = toPhone(d.get('phone'))
    if (phone.length < 10 || phone.length > 11) { issues.push([d.rowNo, `Số điện thoại không hợp lệ: ${d.get('phone') || '(trống)'}`]); continue }
    if (seen.has(phone)) { issues.push([d.rowNo, `Số điện thoại ${phone} bị lặp trong file`]); continue }
    seen.add(phone)
    const existing = byPhone[phone]
    if (existing && !opts.updateExisting) continue
    const name = d.get('name')
    if (!existing && !name) { issues.push([d.rowNo, 'Thiếu họ tên khách hàng']); continue }
    const pRaw = d.get('points'); const points = pRaw ? toNumber(pRaw) : null
    if (pRaw && (isNaN(points) || points < 0 || !Number.isInteger(points))) { issues.push([d.rowNo, `Điểm tích lũy không hợp lệ: ${pRaw}`]); continue }
    const bRaw = d.get('birthday')
    let birthday = null
    if (bRaw) {
      if (/^\d+(\.\d+)?$/.test(bRaw) && !bRaw.includes('/')) { const n = Number(bRaw); if (n > 59 && n < 80000) { const t = excelSerialToDate(n); birthday = parseBirthday(`${t.getDate()}/${t.getMonth() + 1}/${t.getFullYear()}`) } }
      else birthday = parseBirthday(bRaw)
      if (!birthday) { issues.push([d.rowNo, `Ngày sinh không hợp lệ: ${bRaw}`]); continue }
    }
    items.push({ rowNo: d.rowNo, existing, phone, name, address: d.get('address'), points, birthday, gender: toGender(d.get('gender')) })
  }
  return { type: 'customers', items, issues, summary: [['Khách hàng mới', items.filter((i) => !i.existing).length], ['Cập nhật (theo SĐT)', items.filter((i) => i.existing).length],
    ['Có điểm tích lũy', items.filter((i) => i.points != null).length]] }
}

/**
 * Đơn hàng: gộp dòng theo mã hóa đơn, KIỂM TRA LIÊN KẾT
 *  - sản phẩm: theo Mã SKU, không có thì theo mã vạch -> không tìm thấy: cả hóa đơn bị loại (tránh sai tổng tiền)
 *  - khách: SĐT -> mã khách KiotViet (số tạm 0000 + 6 số cuối mã) -> tên (chỉ khi tên là duy nhất) -> tạo mới / khách lẻ
 *  - nhà cung cấp: theo tên (bỏ dấu, hoa thường) -> không có: để trống hoặc tạo mới (tùy chọn)
 */
async function planOrders(data, opts) {
  const [prods, custs, sups, existing] = await Promise.all([
    fetchAll('products', 'id,sku,barcode,name,variant,sale_price,cost_price,active'), fetchAll('customers', 'id,name,phone'),
    fetchAll('suppliers', 'id,name'), fetchAll('orders', 'id,code')])
  const bySku = new Map(prods.map((p) => [p.sku.toLowerCase(), p]))
  const byBarcode = new Map(prods.filter((p) => p.barcode).map((p) => [String(p.barcode), p]))
  const byPhone = new Map(custs.map((c) => [c.phone, c]))
  const nameCount = new Map(); custs.forEach((c) => nameCount.set(norm(c.name), (nameCount.get(norm(c.name)) || 0) + 1))
  const byName = new Map(custs.filter((c) => nameCount.get(norm(c.name)) === 1).map((c) => [norm(c.name), c]))
  const supByName = new Map(sups.map((x) => [norm(x.name), x]))
  const codes = new Set(existing.map((o) => o.code.toLowerCase()))
  const groups = new Map()
  for (const d of data) {
    const code = d.get('code')
    if (!code) continue
    if (!groups.has(code)) groups.set(code, [])
    groups.get(code).push(d)
  }
  const issues = []; const orders = []; const newCustomers = new Map(); const newSuppliers = new Map()
  const link = { prodSku: 0, prodBarcode: 0, prodMissing: new Map(), custPhone: 0, custCode: 0, custName: 0, custNew: 0, walkIn: 0,
    custMissing: [], supMatch: 0, supMissing: new Map(), supNone: 0 }
  let skippedExisting = 0, skippedCancelled = 0
  const now = Date.now()
  for (const [code, rows] of groups) {
    const first = rows[0]; const rowNo = first.rowNo
    if (rows.some((r) => /huy/.test(norm(r.get('status'))))) { skippedCancelled++; continue }
    if (codes.has(code.toLowerCase())) { skippedExisting++; continue }
    const errs = []
    const at = toDateTime(rows.map((r) => r.get('date')).find(Boolean))
    if (at == null || Number.isNaN(at)) errs.push(`ngày bán không hợp lệ: ${first.get('date') || '(trống)'}`)
    else if (at > now + 60000) errs.push('ngày bán ở tương lai')
    const lines = []
    for (const r of rows) {
      const key = r.get('sku')
      let prod = key ? bySku.get(key.toLowerCase()) : null
      if (prod) link.prodSku++
      else if (key && (prod = byBarcode.get(key))) link.prodBarcode++
      if (!prod) {
        errs.push(`dòng ${r.rowNo}: không tìm thấy sản phẩm "${key || '(trống)'}"`)
        link.prodMissing.set(key || '(trống)', (link.prodMissing.get(key || '(trống)') || 0) + 1); continue
      }
      const qty = toNumber(r.get('qty'))
      if (qty == null || isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) { errs.push(`dòng ${r.rowNo}: số lượng không hợp lệ: ${r.get('qty')}`); continue }
      const pRaw = r.get('price'); const price = pRaw ? toNumber(pRaw) : prod.sale_price
      if (price == null || isNaN(price) || price < 0) { errs.push(`dòng ${r.rowNo}: đơn giá không hợp lệ: ${pRaw}`); continue }
      const cRaw = r.get('cost'); const cost = cRaw ? toNumber(cRaw) : null
      if (cRaw && (isNaN(cost) || cost < 0)) { errs.push(`dòng ${r.rowNo}: giá vốn không hợp lệ: ${cRaw}`); continue }
      let supplier = null
      const sName = r.get('supplier')
      if (sName) {
        supplier = supByName.get(norm(sName)) || null
        if (supplier) link.supMatch++
        else {
          link.supMissing.set(sName, (link.supMissing.get(sName) || 0) + 1)
          if (opts.createSuppliers) { if (!newSuppliers.has(norm(sName))) newSuppliers.set(norm(sName), sName); supplier = { newKey: norm(sName) } }
        }
      } else link.supNone++
      lines.push({ product: prod, qty, price: Math.round(price), cost: cost == null ? null : Math.round(cost), supplier })
    }
    if (errs.length) { issues.push([rowNo, `Hóa đơn ${code}: ` + errs.join('; ')]); continue }
    // ----- Khách hàng -----
    const pick = (k) => rows.map((r) => r.get(k)).find(Boolean) || ''
    const phoneRaw = pick('customerPhone'); const ccode = pick('customerCode'); const cname = pick('customerName')
    let customer = null; let how = ''
    const phone = phoneRaw ? toPhone(phoneRaw) : ''
    if (phone && byPhone.has(phone)) { customer = byPhone.get(phone); how = 'SĐT'; link.custPhone++ }
    else if (ccode) {
      const ph = '0000' + ccode.replace(/\D/g, '').slice(-6).padStart(6, '0')
      if (byPhone.has(ph)) { customer = byPhone.get(ph); how = 'mã KiotViet'; link.custCode++ }
    }
    if (!customer && cname && !phone && byName.has(norm(cname))) { customer = byName.get(norm(cname)); how = 'tên'; link.custName++ }
    if (!customer && (phone || cname || ccode)) {
      if (phone.length >= 10 && phone.length <= 11 && opts.createCustomers) {
        if (!newCustomers.has(phone)) newCustomers.set(phone, { phone, name: cname || 'Khách ' + phone })
        customer = { newPhone: phone }; how = 'tạo mới'; link.custNew++
      } else {
        how = 'khách lẻ'; link.walkIn++
        link.custMissing.push([rowNo, code, [cname, phoneRaw, ccode].filter(Boolean).join(' • ')])
      }
    } else if (!customer) { how = 'khách lẻ'; link.walkIn++ }
    const subtotal = lines.reduce((s2, l) => s2 + l.price * l.qty, 0)
    let discount = toNumber(pick('discount')) || 0
    if (isNaN(discount) || discount < 0) discount = 0
    if (discount > subtotal) { issues.push([rowNo, `Hóa đơn ${code}: giảm giá lớn hơn tiền hàng, đã bỏ giảm giá`]); discount = 0 }
    orders.push({ code, at, lines, customer, how, customerLabel: customer?.name || cname || (how === 'tạo mới' ? newCustomers.get(phone)?.name : ''),
      discount: Math.round(discount), method: toMethod(pick('method')), note: pick('note'), total: subtotal - Math.round(discount) })
  }
  const ats = orders.map((o) => o.at)
  return { type: 'orders', items: orders, issues, link, newCustomers: [...newCustomers.values()], newSuppliers: [...newSuppliers.values()],
    summary: [['Hóa đơn sẽ nhập', orders.length], ['Dòng hàng', orders.reduce((s2, o) => s2 + o.lines.length, 0)],
      ['Doanh thu', vnd(orders.reduce((s2, o) => s2 + o.total, 0))],
      ['Khoảng thời gian', ats.length ? `${fmtDate(Math.min(...ats))} → ${fmtDate(Math.max(...ats))}` : '-'],
      ['Bỏ qua: mã đã có', skippedExisting], ['Bỏ qua: hóa đơn đã hủy', skippedCancelled]] }
}

async function applyOrders(plan, opts, fileName, progress) {
  // Khách / nhà cung cấp mới (nếu chọn tự tạo)
  const custId = new Map(); const supId = new Map()
  for (const part of chunks(plan.newCustomers, 200)) {
    const saved = await q(sb.from('customers').insert(part.map((c) => ({ name: c.name, phone: c.phone }))).select('id,phone'))
    saved.forEach((c) => custId.set(c.phone, c.id))
  }
  for (const n of plan.newSuppliers) { const r = await q(sb.from('suppliers').insert({ name: n }).select('id')); supId.set(norm(n), r[0].id) }
  const history = opts.orderMode === 'history'
  const payloads = [...plan.items].sort((a, b) => a.at - b.at).map((o) => ({
    code: o.code, created_at: o.at,
    customer_id: o.customer ? (o.customer.id ?? custId.get(o.customer.newPhone) ?? null) : null,
    discount: o.discount, points_used: 0, payment_method: o.method, amount_paid: 0,
    note: [o.note, 'Nhập từ Excel: ' + fileName].filter(Boolean).join(' • '),
    deduct_stock: !history, award_points: !history && opts.awardPoints,
    lines: o.lines.map((l) => ({ product_id: l.product.id, quantity: l.qty, unit_price: l.price,
      unit_cost: history ? l.cost : null,
      supplier_id: history && l.supplier ? (l.supplier.id ?? supId.get(l.supplier.newKey) ?? null) : null }))
  }))
  const failed = []; let ok = 0
  for (const part of chunks(payloads, 100)) {
    const res = await rpc('import_orders', { p_orders: part })
    res.forEach((r) => { if (r.ok) ok++; else failed.push([r.code, r.error]) })
    progress(`Đang nhập hóa đơn ${ok + failed.length}/${payloads.length}${failed.length ? ` (lỗi ${failed.length})` : ''}`)
  }
  return { msg: `Đã nhập ${ok} hóa đơn${failed.length ? `, ${failed.length} hóa đơn lỗi (xem danh sách)` : ''}.`, failed }
}

// ---------- Ghi lên máy chủ ----------
const chunks = (arr, n) => { const r = []; for (let i = 0; i < arr.length; i += n) r.push(arr.slice(i, i + n)); return r }

async function applyProducts(plan, fileName, progress) {
  // 1. Danh mục + nhà cung cấp mới
  const catId = Object.fromEntries(plan.cats.map((c) => [c.name.toLowerCase(), c.id]))
  const supId = Object.fromEntries(plan.sups.map((s) => [s.name.toLowerCase(), s.id]))
  for (const n of plan.newCats) { const r = await q(sb.from('categories').insert({ name: n }).select('id')); catId[n.toLowerCase()] = r[0].id }
  for (const n of plan.newSups) { const r = await q(sb.from('suppliers').insert({ name: n }).select('id')); supId[n.toLowerCase()] = r[0].id }
  // 2. Sản phẩm. Tồn kho không ghi trực tiếp (chỉ qua phiếu nhập).
  //    Mới: thêm hàng loạt, mọi dòng ĐỦ cột (ghi hàng loạt yêu cầu các dòng cùng cột).
  //    Đã có: cập nhật từng sản phẩm, CHỈ cột có dữ liệu trong file (không xóa thông tin cũ).
  const idBySku = Object.fromEntries(plan.items.filter((i) => i.existing).map((i) => [i.sku.toLowerCase(), i.existing.id]))
  const catOf = (f) => (f.category ? catId[f.category.trim().toLowerCase()] ?? null : null)
  const fresh = plan.items.filter((i) => !i.existing)
  const updates = plan.items.filter((i) => i.existing && i.update)
  const total = fresh.length + updates.length
  let done = 0
  for (const part of chunks(fresh, 200)) {
    const rows = part.map((i) => {
      const f = i.info
      return { sku: i.sku, name: f.name, sale_price: Math.round(f.price || 0), brand: f.brand || '', origin: f.origin || '', variant: f.variant || '',
        unit: f.unit || 'Chai', barcode: f.barcode || '', description: f.description || '', min_stock: f.minStock ?? 3, category_id: catOf(f),
        cost_price: i.lots.length ? i.lots[0].cost : 0, track_expiry: f.trackExpiry, active: f.active, image_url: f.imageUrl || '' }
    })
    const saved = await q(sb.from('products').insert(rows).select('id,sku'))
    saved.forEach((x) => { idBySku[x.sku.toLowerCase()] = x.id })
    done += part.length; progress(`Đang ghi sản phẩm ${done}/${total}`)
  }
  for (const i of updates) {
    const f = i.info
    const row = { track_expiry: f.trackExpiry, active: f.active }
    if (f.name) row.name = f.name
    if (f.price != null) row.sale_price = Math.round(f.price)
    for (const k of ['brand', 'origin', 'variant', 'unit', 'barcode', 'description']) if (f[k]) row[k] = f[k]
    if (f.imageUrl) row.image_url = f.imageUrl
    if (f.minStock != null) row.min_stock = f.minStock
    if (f.category) row.category_id = catOf(f)
    await q(sb.from('products').update(row).eq('id', i.existing.id))
    if (++done % 20 === 0) progress(`Đang ghi sản phẩm ${done}/${total}`)
  }
  // 3. Lô nhập kho: mỗi nhà cung cấp một phiếu nhập (tối đa 200 dòng / phiếu)
  const lines = plan.items.flatMap((i) => i.lots.map((l) => ({ ...l, productId: idBySku[i.sku.toLowerCase()] }))).filter((l) => l.productId)
  const bySup = new Map()
  lines.forEach((l) => { const k = l.supplier ? l.supplier.toLowerCase() : ''; if (!bySup.has(k)) bySup.set(k, []); bySup.get(k).push(l) })
  let lotDone = 0
  for (const [k, ls] of bySup) {
    for (const part of chunks(ls, 200)) {
      await rpc('receive_goods', { p: { supplier_id: k ? supId[k] ?? null : null, note: 'Nhập từ Excel: ' + fileName,
        lines: part.map((l) => ({ product_id: l.productId, quantity: l.qty, unit_cost: l.cost, lot_number: l.lot || '', expiry_date: l.exp, manufacture_date: l.mfg })) } })
      lotDone += part.length; progress(`Đang nhập kho ${lotDone}/${lines.length} lô`)
    }
  }
  return `Đã ghi ${total} sản phẩm, nhập kho ${lines.length} lô.`
}

async function applySuppliers(plan, progress) {
  let n = 0
  for (const it of plan.items) {
    if (it.existing) await q(sb.from('suppliers').update(it.row).eq('id', it.existing.id))
    else await q(sb.from('suppliers').insert(it.row))
    if (++n % 20 === 0) progress(`Đang ghi ${n}/${plan.items.length}`)
  }
  return `Đã ghi ${plan.items.length} nhà cung cấp.`
}

async function applyCustomers(plan, fileName, progress) {
  let n = 0
  for (const it of plan.items) {
    const e = it.existing
    const row = { phone: it.phone }
    if (it.name || !e) row.name = it.name
    if (it.address || !e) row.address = it.address || ''
    if (it.birthday != null) row.birthday = it.birthday
    if (it.gender != null) row.gender = it.gender
    let id = e?.id
    if (e) await q(sb.from('customers').update(row).eq('id', e.id))
    else id = (await q(sb.from('customers').insert(row).select('id')))[0].id
    // Điểm: qua hàm điều chỉnh để có nhật ký điểm
    const delta = it.points == null ? 0 : it.points - (e?.points || 0)
    if (delta !== 0) await rpc('adjust_points', { p_customer_id: id, p_delta: delta, p_reason: 'Nhập từ Excel: ' + fileName })
    if (++n % 20 === 0) progress(`Đang ghi ${n}/${plan.items.length}`)
  }
  return `Đã ghi ${plan.items.length} khách hàng.`
}

// ---------- File mẫu ----------
async function downloadTemplate(type) {
  const sh = new XlsxSheet('Nhập dữ liệu')
  const title = sh.style({ bold: true, size: 13 })
  const note = sh.style({ italic: true, size: 11, wrap: true, vAlign: 'top' })
  const head = sh.style({ bold: true, border: true, wrap: true, hAlign: 'center' })
  const cell = sh.style({ border: true })
  const cols = COLUMNS[type]
  sh.text(1, 1, `Mẫu nhập ${TYPES.find((t) => t[0] === type)[1].toLowerCase()} - điền dữ liệu từ dòng 5 (xóa các dòng ví dụ)`, title)
  sh.text(2, 1, type === 'orders'
    ? 'Mỗi dòng là 1 mặt hàng; các dòng cùng Mã hóa đơn gộp thành 1 hóa đơn. Sản phẩm phải ĐÃ CÓ (tìm theo Mã SKU hoặc mã vạch). Khách tìm theo SĐT, rồi Mã khách KiotViet, rồi tên. Mã hóa đơn đã có trên hệ thống sẽ được bỏ qua nên nhập lại không bị trùng.'
    : type === 'products'
    ? 'Cột có dấu * là bắt buộc. Một sản phẩm có nhiều lô (nhiều hạn sử dụng): lặp lại Mã SKU ở nhiều dòng, dòng đầu ghi đủ thông tin sản phẩm, các dòng sau chỉ cần Giá vốn, Số lượng nhập kho, Hạn sử dụng, Số lô, Nhà cung cấp.'
    : 'Cột có dấu * là bắt buộc. Nhập lại file sẽ cập nhật bản ghi đã có (nhận biết theo ' + (type === 'customers' ? 'số điện thoại' : 'tên') + ').', note)
  sh.merge(2, 1, 2, Math.min(cols.length, 10)); sh.height(2, 48)
  cols.forEach((c, i) => {
    sh.text(4, i + 1, c[1] + (c[2] ? ' *' : ''), head)
    sh.text(3, i + 1, c[4] || '', note)
    sh.width(i + 1, Math.max(14, Math.min(28, c[1].length + 6)))
  })
  sh.height(3, 42)
  SAMPLES[type].forEach((r, ri) => r.forEach((v, ci) => (typeof v === 'number' ? sh.number(5 + ri, ci + 1, v, cell) : sh.text(5 + ri, ci + 1, String(v), cell))))
  sh.freeze = 4
  const blob = await sh.toBlob()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = `Mau_nhap_${type}.xlsx`; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

// ---------- Giao diện ----------
export function Import() {
  const [type, setType] = useState('products')
  const [updateExisting, setUpdateExisting] = useState(true)
  const [plan, setPlan] = useState(null)
  const [fileName, setFileName] = useState('')
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState('')
  // Đơn hàng
  const [orderMode, setOrderMode] = useState('history')       // history: chỉ lưu lịch sử | deduct: trừ kho như bán thật
  const [createCustomers, setCreateCustomers] = useState(true)
  const [createSuppliers, setCreateSuppliers] = useState(false)
  const [awardPoints, setAwardPoints] = useState(false)
  const [failed, setFailed] = useState([])
  const orderOpts = { orderMode, createCustomers, createSuppliers, awardPoints }

  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setPlan(null); setResult(''); setFailed([]); setFileName(file.name); setBusy('Đang đọc file...')
    try {
      const rows = /\.csv$/i.test(file.name) ? await readCsv(file) : await readXlsx(file)
      if (type === 'kiot') { setPlan(planKiotRows(rows)); return }
      const data = mapColumns(rows, type)
      if (!data.length) throw new Error('File không có dòng dữ liệu nào')
      setBusy('Đang kiểm tra dữ liệu...')
      const opts = { updateExisting, ...orderOpts }
      setPlan(type === 'products' ? await planProducts(data, opts) : type === 'suppliers' ? await planSuppliers(data, opts)
        : type === 'orders' ? await planOrders(data, opts) : await planCustomers(data, opts))
    } catch (err) {
      toast(err.message || 'Không đọc được file', true)
    } finally { setBusy('') }
  }

  async function apply() {
    setBusy('Đang ghi lên máy chủ...')
    try {
      if (plan.type === 'kiot') {
        const r = await rpc('import_kiot_catalog', { p_products: plan.items })
        const msg = `Đã đồng bộ ${num(r.products)} nhóm sản phẩm và ${num(r.units)} mã đơn vị từ KiotViet.`
        setResult(msg); setPlan(null); toast(msg); return
      }
      if (plan.type === 'orders') {
        const r = await applyOrders(plan, orderOpts, fileName, setBusy)
        setResult(r.msg); setFailed(r.failed); setPlan(null); toast(r.msg, r.failed.length > 0)
        return
      }
      const msg = plan.type === 'products' ? await applyProducts(plan, fileName, setBusy)
        : plan.type === 'suppliers' ? await applySuppliers(plan, setBusy) : await applyCustomers(plan, fileName, setBusy)
      setResult(msg); setPlan(null); toast(msg)
    } catch (err) {
      toast('Dừng lại do lỗi: ' + (err.message || err) + '. Phần đã ghi được giữ nguyên; sửa file rồi nhập lại (bản ghi đã có sẽ được cập nhật, không tạo trùng).', true)
    } finally { setBusy('') }
  }

  const count = plan ? (plan.type === 'products' ? plan.items.length : plan.items.length) : 0
  return html`<div class="col" style="max-width:980px">
    <h1 style="margin:0">Nhập dữ liệu từ Excel</h1>
    <div class="card col">
      <${Field} label="1. Loại dữ liệu"><${Chips} items=${TYPES} value=${type} onChange=${(t) => { setType(t); setPlan(null); setResult('') }} /><//>
      <div class="row">${type !== 'kiot' && html`<button class="soft" onClick=${() => downloadTemplate(type)}>📄 Tải file mẫu</button>`}
        <span class="small muted">${type === 'kiot' ? 'Chọn file Excel xuất từ KiotViet → Hàng hóa. Các dòng hộp/miếng được nối theo Mã HH Liên quan.' : 'File mẫu có sẵn tên cột, hướng dẫn và dòng ví dụ. Dùng được file của bạn nếu tên cột khớp (có dấu hay không dấu đều được).'}</span></div>
      ${type === 'orders' && html`<div class="col card" style="padding:10px">
        <${Field} label="Cách nhập đơn hàng"><${Chips} items=${[['history', 'Chỉ lưu lịch sử (không trừ kho, không tích điểm)'], ['deduct', 'Trừ kho như bán thật']]}
          value=${orderMode} onChange=${(v) => { setOrderMode(v); setPlan(null) }} /><//>
        <div class="small muted">${orderMode === 'history'
          ? 'Dùng cho đơn ĐÃ BÁN TRƯỚC khi tồn kho được nhập vào hệ thống (tồn kho hiện tại đã trừ các đơn này). Doanh thu, lãi, hạng thành viên và báo cáo theo nhà cung cấp tính đủ.'
          : 'Dùng cho đơn bán SAU thời điểm nhập tồn kho: trừ kho theo lô như bán tại quầy. Thiếu hàng thì hóa đơn đó báo lỗi.'}</div>
        <label class="row"><input type="checkbox" checked=${createCustomers} onChange=${(e) => { setCreateCustomers(e.target.checked); setPlan(null) }} style="width:auto" />
          Tự tạo khách mới khi SĐT chưa có trong hệ thống</label>
        <label class="row"><input type="checkbox" checked=${createSuppliers} onChange=${(e) => { setCreateSuppliers(e.target.checked); setPlan(null) }} style="width:auto" />
          Tự tạo nhà cung cấp chưa có (bỏ chọn: để trống nhà cung cấp của dòng đó)</label>
        ${orderMode === 'deduct' && html`<label class="row"><input type="checkbox" checked=${awardPoints} onChange=${(e) => setAwardPoints(e.target.checked)} style="width:auto" />
          Cộng điểm tích lũy cho khách theo các hóa đơn này</label>`}
      </div>`}
      ${type !== 'orders' && type !== 'kiot' && html`<label class="row"><input type="checkbox" checked=${updateExisting} onChange=${(e) => setUpdateExisting(e.target.checked)} style="width:auto" />
        Cập nhật bản ghi đã có (${type === 'products' ? 'theo Mã SKU' : type === 'customers' ? 'theo số điện thoại' : 'theo tên'})</label>`}
      <${Field} label="2. Chọn file (.xlsx hoặc .csv, đọc trang tính đầu tiên)"><input type="file" accept=".xlsx,.csv" onChange=${onFile} disabled=${!!busy} /><//>
      ${busy && html`<div class="bold">⏳ ${busy}</div>`}
      ${result && html`<div class="bold" style=${'color:' + (failed.length ? '#b45309' : '#15803d')}>${failed.length ? '⚠️' : '✅'} ${result}</div>`}
      ${failed.length > 0 && html`<div class="card bad"><b>Hóa đơn chưa nhập được (${failed.length})</b>
        <div class="small muted">Sửa trong file rồi nhập lại cả file: hóa đơn đã nhập sẽ tự bỏ qua (theo mã), không bị trùng.</div>
        <div style="max-height:240px;overflow:auto">${failed.map(([c, e]) => html`<div class="small"><b>${c}</b>: ${e}</div>`)}</div></div>`}
    </div>
    ${plan && html`<div class="card col">
      <h2 style="margin:0">3. Xem trước: ${fileName}</h2>
      ${plan.type === 'kiot' && html`<div class="alert pri small">Tồn được tính theo mã liên kết KiotViet, quy về đơn vị nhỏ nhất. Khi nhập, mã SKU và lịch sử hiện có được giữ lại; tồn lô được thay bằng số liệu tồn KiotViet mới nhất.</div>`}
      <div class="grid g3">${plan.summary.map(([k, v]) => html`<div class="card"><div class="small muted">${k}</div><b>${num(v)}</b></div>`)}</div>
      ${plan.type === 'kiot' && html`<div class="small muted">Mẫu đối chiếu: ${plan.items.slice(0, 8).map((p) => `${p.name}: ${p.stock} ${p.unit} (${p.units.map((u) => `${u.unit_name} ×${u.conversion_factor}`).join(', ')})`).join(' · ')}</div>`}
      ${plan.issues.length > 0 && html`<div class="card bad"><b>${plan.issues.length} dòng bị bỏ qua</b>
        <div style="max-height:220px;overflow:auto">${plan.issues.slice(0, 300).map(([r, m]) => html`<div class="small">Dòng ${r}: ${m}</div>`)}</div></div>`}
      ${plan.type === 'products' && html`<div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>SKU</th><th>Sản phẩm</th><th class="right">Giá bán</th><th>Lô nhập kho</th></tr></thead>
        <tbody>${plan.items.slice(0, 200).map((i) => html`<tr><td>${i.sku} ${i.existing ? html`<span class="tag">Cập nhật</span>` : html`<span class="tag ok">Mới</span>`}</td>
          <td><div class="row" style="flex-wrap:nowrap">${i.info.imageUrl && html`<img src=${i.info.imageUrl} loading="lazy" style="width:36px;height:36px;object-fit:cover;border-radius:8px" />`}
            <span>${i.info.name || i.existing?.name}</span></div></td><td class="right">${i.info.price != null ? vnd(i.info.price) : '-'}</td>
          <td class="small">${i.lots.map((l) => `${l.qty} × ${vnd(l.cost)}${l.exp ? ' • HSD ' + fmtDate(l.exp) : ''}${l.lot ? ' • lô ' + l.lot : ''}`).join(' | ') || '-'}</td></tr>`)}</tbody></table></div>`}
      ${plan.type === 'customers' && html`<div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>SĐT</th><th>Họ tên</th><th>Ngày sinh</th><th>Giới tính</th><th class="right">Điểm</th></tr></thead>
        <tbody>${plan.items.slice(0, 200).map((i) => html`<tr><td>${i.phone} ${i.existing ? html`<span class="tag">Cập nhật</span>` : html`<span class="tag ok">Mới</span>`}</td>
          <td>${i.name || i.existing?.name}</td><td>${i.birthday != null ? formatBirthday(i.birthday) : '-'}</td><td>${i.gender != null ? genderLabel(i.gender) : '-'}</td>
          <td class="right">${i.points != null ? num(i.points) : 'giữ nguyên'}</td></tr>`)}</tbody></table></div>`}
      ${plan.type === 'suppliers' && html`<div class="table-wrap" style="max-height:340px;overflow:auto"><table><tbody>${plan.items.slice(0, 200).map((i) => html`<tr>
        <td>${i.row.name} ${i.existing ? html`<span class="tag">Cập nhật</span>` : html`<span class="tag ok">Mới</span>`}</td><td>${i.row.phone}</td><td class="small">${i.row.address}</td></tr>`)}</tbody></table></div>`}
      ${plan.type === 'orders' && html`<${OrderLinks} plan=${plan} />
        <div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Mã hóa đơn</th><th>Ngày</th><th>Khách</th><th class="right">Dòng</th><th class="right">Tổng</th></tr></thead>
        <tbody>${plan.items.slice(0, 200).map((o) => html`<tr><td>${o.code}</td><td class="small">${new Date(o.at).toLocaleString('vi-VN', { hour12: false }).slice(0, 17)}</td>
          <td class="small">${o.customerLabel || 'Khách lẻ'} <span class=${'tag ' + ({ 'SĐT': 'ok', 'mã KiotViet': 'ok', 'tên': 'warn', 'tạo mới': 'pri', 'khách lẻ': '' }[o.how] || '')}>${o.how}</span></td>
          <td class="right">${o.lines.length}</td><td class="right">${vnd(o.total)}</td></tr>`)}</tbody></table></div>`}
      ${count > 200 && html`<div class="small muted">Hiển thị 200 / ${num(count)} dòng đầu.</div>`}
      <div class="row"><div class="grow small muted">${plan.type === 'customers' ? 'Điểm tích lũy được ghi qua nhật ký điểm (loại Điều chỉnh).' : plan.type === 'products' ? 'Mỗi nhà cung cấp một phiếu nhập kho; tồn kho, giá vốn bình quân cập nhật như nhập kho thường.' : plan.type === 'kiot' ? 'Chỉ nhập các nhóm có tồn giữa hộp/miếng khớp nhau; nếu có dòng không khớp, nhóm đó bị loại và hiển thị trong danh sách lỗi.' : ''}</div>
        <button class="ghost" onClick=${() => setPlan(null)}>Hủy</button>
        <button disabled=${!!busy || !count || (plan.type === 'kiot' && plan.issues.length > 0)} onClick=${apply}>${plan.type === 'kiot' ? 'Đồng bộ' : 'Nhập'} ${num(count)} ${plan.type === 'products' || plan.type === 'kiot' ? 'sản phẩm' : plan.type === 'customers' ? 'khách hàng' : plan.type === 'orders' ? 'hóa đơn' : 'nhà cung cấp'}</button></div>
    </div>`}
  </div>`
}

/** Bảng kiểm tra liên kết của file đơn hàng: sản phẩm, khách hàng, nhà cung cấp */
function OrderLinks({ plan }) {
  const L = plan.link
  const prodMissing = [...L.prodMissing.entries()].sort((a, b) => b[1] - a[1])
  const supMissing = [...L.supMissing.entries()].sort((a, b) => b[1] - a[1])
  const cell = (label, value, cls = '') => html`<div class="card" style="padding:10px"><div class="small muted">${label}</div><b class=${cls}>${num(value)}</b></div>`
  return html`<div class="col">
    <b>Kiểm tra liên kết</b>
    <div class="small muted">Sản phẩm</div>
    <div class="grid g3">${cell('Khớp theo Mã SKU', L.prodSku)}${cell('Khớp theo mã vạch', L.prodBarcode)}${cell('Không tìm thấy (hóa đơn bị loại)', [...L.prodMissing.values()].reduce((a, b) => a + b, 0), prodMissing.length ? 'deal' : '')}</div>
    <div class="small muted">Khách hàng (theo hóa đơn)</div>
    <div class="grid g3">${cell('Khớp SĐT', L.custPhone)}${cell('Khớp mã khách KiotViet', L.custCode)}${cell('Khớp theo tên (duy nhất)', L.custName)}
      ${cell('Tạo khách mới', L.custNew)}${cell('Khách lẻ', L.walkIn)}${cell('Có thông tin nhưng không khớp', L.custMissing.length, L.custMissing.length ? 'deal' : '')}</div>
    <div class="small muted">Nhà cung cấp (theo dòng hàng)</div>
    <div class="grid g3">${cell('Khớp tên nhà cung cấp', L.supMatch)}${cell('Không tìm thấy', [...L.supMissing.values()].reduce((a, b) => a + b, 0), supMissing.length ? 'deal' : '')}${cell('Dòng không ghi nhà cung cấp', L.supNone)}</div>
    ${(prodMissing.length > 0 || supMissing.length > 0 || L.custMissing.length > 0) && html`<details class="card"><summary><b>Chi tiết chưa khớp</b> (bấm để xem)</summary>
      ${prodMissing.length > 0 && html`<div class="small"><b>Sản phẩm không tìm thấy</b> (nhập hàng hóa trước, hoặc sửa mã trong file):
        ${prodMissing.slice(0, 100).map(([k, n]) => html`<div>• ${k} (${n} dòng)</div>`)}</div>`}
      ${supMissing.length > 0 && html`<div class="small" style="margin-top:6px"><b>Nhà cung cấp không tìm thấy</b>${plan.newSuppliers.length ? ' (sẽ tự tạo)' : ' (dòng sẽ để trống nhà cung cấp)'}:
        ${supMissing.slice(0, 100).map(([k, n]) => html`<div>• ${k} (${n} dòng)</div>`)}</div>`}
      ${L.custMissing.length > 0 && html`<div class="small" style="margin-top:6px"><b>Khách không khớp</b> (hóa đơn ghi là khách lẻ):
        ${L.custMissing.slice(0, 100).map(([r, c, info]) => html`<div>• ${c} (dòng ${r}): ${info}</div>`)}</div>`}
    </details>`}
  </div>`
}
