// Tìm sản phẩm theo chủ đề: "đúng từ khóa" trước, "liên quan" sau, trong mỗi phần hàng bán chạy đứng trước.
// BẢN SAO của "web khach/search.js": sửa bảng từ khóa thì chép sang cả hai nơi.
// File này chỉ tính toán (không gọi mạng). Muốn dạy thêm từ: sửa bảng TOPICS bên dưới.

const fold = (s) => s.replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '')
const marks = (s) => (s.normalize('NFD').match(/[̀-ͯđ]/g) || []).sort().join('')
const cache = new Map()
/** Một từ: chữ gốc + bản không dấu + dấu ("hoá" và "hóa" coi như một). loose: cả câu gõ không dấu -> khớp với mọi dấu */
const word = (w, loose) => {
  const k = (loose ? '~' : '') + w
  let x = cache.get(k)
  if (!x) { x = { w, n: fold(w), m: marks(w), loose }; cache.set(k, x) }
  return x
}
/** strict: cụm từ mẫu viết đủ dấu ("mi" không khớp "mí") */
export const words = (s, strict) => {
  const t = String(s || '').normalize('NFKC').toLowerCase()
  const loose = !strict && !marks(t)
  return (t.match(/[\p{L}\p{M}\p{N}]+/gu) || []).map((w) => word(w, loose))
}
const same = (a, b) => a.n === b.n && (a.m === b.m || a.loose || b.loose)
/** Từ đang gõ dở: khớp phần đầu (từ 1 ký tự phải khớp cả từ) */
const starts = (b, a) => same(a, b) || (a.n.length > 1 && b.n.length > a.n.length && b.n.startsWith(a.n) && (!a.m || b.w.startsWith(a.w)))
/** Vị trí cụm từ trong danh sách từ, không có = -1 */
const at = (list, ph) => {
  for (let i = 0; i + ph.length <= list.length; i++) { let j = 0; while (j < ph.length && same(list[i + j], ph[j])) j++; if (j === ph.length) return i }
  return -1
}

/*
 * t: từ khách gõ | c: danh mục của đúng loại hàng đó | w: tên sản phẩm phải có một trong các cụm này (bỏ trống = cả danh mục c)
 * r: cụm từ liên quan trong tên | rc: danh mục liên quan
 */
const RAW = [
  // --- Trang điểm ---
  { t: 'son|son môi|lipstick|tô môi', c: 'Môi', rc: 'Dưỡng môi' },
  { t: 'son dưỡng|dưỡng môi|khô môi|nứt môi|môi khô|son dưỡng môi|thâm môi|lip balm', c: 'Dưỡng môi', r: 'môi cocoon|tdc môi|tẩy tế bào chết môi|son dưỡng', rc: 'Môi' },
  { t: 'kẻ môi|viền môi|chì môi', c: 'Môi', w: 'viền môi|kẻ môi|chì môi|lip pencil', rc: 'Môi' },
  { t: 'cushion|phấn nước', c: 'Mặt', w: 'cushion|cusion|phấn nước', r: 'kem nền|nền|foundation|kem lót|phấn phủ|bông phấn|mút cushion' },
  { t: 'kem nền|nền|foundation|bb|bb cream|cc cream|lớp nền', c: 'Mặt', w: 'kem nền|nền|foundation|bb|cc|bb cream', r: 'cushion|phấn nước|kem lót|che khuyết điểm|mút|cọ nền|khóa nền|xịt khóa' },
  { t: 'phấn phủ|phấn bột|phấn nén|phấn kiềm dầu', c: 'Mặt', w: 'phấn phủ|phấn bột|phấn nén|powder', r: 'giấy thấm dầu|bông phấn|cushion|phấn' },
  { t: 'phấn', c: 'Mặt', w: 'phấn|powder|cushion', r: 'phấn mắt|bông phấn' },
  { t: 'che khuyết điểm|ckđ|ckd|concealer', c: 'Mặt', w: 'che khuyết điểm|ckđ|concealer|triệt sắc', r: 'kem nền|cushion' },
  { t: 'kem lót|primer|lót', c: 'Mặt', w: 'kem lót|lót|primer|nâng tông|nâng tone', r: 'kem nền|cushion' },
  { t: 'má hồng|phấn má|má kem|blush', c: 'Mặt', w: 'má hồng|phấn má|má kem|má|blush|cheek', r: 'tạo khối|bắt sáng|highlight|cọ má' },
  { t: 'tạo khối|contour|bắt sáng|highlight|highlighter', c: 'Mặt', w: 'tạo khối|khối|bắt sáng|highlight|highlighter|contour', r: 'má hồng|phấn má' },
  { t: 'khóa nền|xịt khóa nền|xịt giữ lớp makeup|makeup fixer|fixer', c: 'Mặt', w: 'khóa nền|fixer|fix|fixx|setting', r: 'phấn phủ|xịt khoáng' },
  { t: 'mascara|chuốt mi|dày mi|dài mi', c: 'Mắt & mày', w: 'mascara|chuốt mi|dưỡng mi', r: 'bấm mi|kẹp mi|kẻ mắt|mi giả' },
  { t: 'kẻ mắt|eyeliner|dạ kẻ mắt', c: 'Mắt & mày', w: 'kẻ mắt|eyeliner|kẻ viền mắt|liner', r: 'mascara|phấn mắt|bọng mắt' },
  { t: 'kẻ mày|chì mày|lông mày|chân mày|mày|kẻ lông mày', c: 'Mắt & mày', w: 'mày|chì xé|brow|eyebrow|browcara|browit', r: 'dao cạo lông mày|dao cạo mày' },
  { t: 'phấn mắt|bảng mắt|nhũ mắt|eyeshadow|màu mắt', c: 'Mắt & mày', w: 'phấn mắt|bảng mắt|nhũ mắt|màu mắt|eyeshadow|palette|mắt odbo', r: 'cọ mắt|kẻ mắt|mascara' },
  { t: 'mi giả|lông mi|mi cụm|keo mi|kích mí|dán mí|mi', c: 'Mắt & mày', w: 'mi giả|lông mi|mi cụm|mi|keo dán mi|kích mí|dán mí|mí', r: 'bấm mi|nhíp|kẹp mi' },
  { t: 'trang điểm|makeup|make up|đồ trang điểm', c: 'Môi|Mặt|Mắt & mày', r: 'cọ trang điểm|mút trang điểm', rc: 'Dụng cụ & phụ kiện|Tẩy trang' },
  // --- Làm sạch ---
  { t: 'tẩy trang|nước tẩy trang|dầu tẩy trang|micellar', c: 'Tẩy trang', r: 'bông tẩy trang|btt', rc: 'Sữa rửa mặt' },
  { t: 'bông tẩy trang|btt|bông', c: 'Dụng cụ & phụ kiện', w: 'bông tẩy trang|btt|bông', rc: 'Tẩy trang' },
  { t: 'sữa rửa mặt|srm|rửa mặt|cleanser|gel rửa mặt', c: 'Sữa rửa mặt', r: 'máy rửa mặt|mút rửa mặt|khăn rửa mặt', rc: 'Tẩy trang|Tẩy tế bào chết' },
  { t: 'tẩy tế bào chết|tẩy da chết|tdc|tbc|peel|scrub', c: 'Tẩy tế bào chết', r: 'aha|bha|peel|peeling', rc: 'Sữa rửa mặt' },
  // --- Dưỡng da ---
  { t: 'toner|nước hoa hồng|nhh|xịt khoáng|nước cân bằng|nước thần', c: 'Toner & xịt khoáng', rc: 'Serum & tinh chất' },
  { t: 'serum|tinh chất|ampoule|essence|huyết thanh', c: 'Serum & tinh chất', rc: 'Kem dưỡng|Đặc trị mụn, nám' },
  { t: 'kem dưỡng|dưỡng da|kem dưỡng da|kem dưỡng ẩm|cream', c: 'Kem dưỡng', rc: 'Serum & tinh chất' },
  { t: 'mặt nạ|mask|đắp mặt|nạ', c: 'Mặt nạ', rc: 'Serum & tinh chất' },
  { t: 'chống nắng|kem chống nắng|kcn|sunscreen|đi biển|chống tia uv', c: 'Kem chống nắng', r: 'viên uống chống nắng|chống nắng|spf', rc: 'Tẩy trang' },
  { t: 'kem mắt|thâm mắt|quầng thâm|bọng mắt|nhăn mắt', w: 'kem mắt|eye cream|mặt nạ mắt|mắt ahc', c: 'Kem dưỡng|Serum & tinh chất|Mặt nạ', r: 'caffeine|che khuyết điểm' },
  // --- Cơ thể & tóc ---
  { t: 'sữa tắm|tắm', c: 'Chăm sóc cơ thể', w: 'sữa tắm|gel tắm|tắm|xà phòng|body wash', r: 'tẩy tế bào chết body|tdc body|dưỡng thể|bông tắm' },
  { t: 'dưỡng thể|dưỡng body|kem body|body|sữa dưỡng thể|lotion', c: 'Chăm sóc cơ thể', w: 'dưỡng thể|body|vaseline|lotion|dưỡng trắng', r: 'sữa tắm|tdc body' },
  { t: 'kem tay|dưỡng tay|da tay|khô tay|nứt nẻ', c: 'Chăm sóc cơ thể|Kem dưỡng', w: 'kem tay|da tay|dưỡng tay|hand|nẻ|nứt', r: 'vaseline|dưỡng thể' },
  { t: 'khử mùi|lăn nách|hôi nách|lăn khử mùi|thâm nách|mồ hôi', c: 'Chăm sóc cơ thể', w: 'khử mùi|nách|ngăn mùi|deodorant|lăn|hôi', r: 'tẩy lông', rc: 'Nước hoa & xịt thơm' },
  { t: 'dung dịch vệ sinh|ddvs|vệ sinh phụ nữ|phụ khoa|vùng kín', c: 'Chăm sóc cơ thể', w: 'vệ sinh|ddvs|intima|intimate|femfresh|chilly|phụ khoa|saugella|inner gel', r: 'vùng kín|inner perfume|nước hoa vk' },
  { t: 'kem đánh răng|đánh răng|trắng răng|súc miệng|hôi miệng|răng', c: 'Chăm sóc cơ thể', w: 'đánh răng|kđr|kdr|răng|súc miệng|thơm miệng|breath' },
  { t: 'tẩy lông|triệt lông|wax', c: 'Chăm sóc cơ thể', w: 'tẩy lông|veet', r: 'dao cạo' },
  { t: 'dầu gội|gội đầu|gội|shampoo', c: 'Chăm sóc tóc', w: 'gội|shampoo|cặp', r: 'dầu xả|xả|ủ tóc|dưỡng tóc' },
  { t: 'dầu xả|ủ tóc|hấp tóc|xả', c: 'Chăm sóc tóc', w: 'xả|ủ tóc|ủ|hấp|conditioner', r: 'gội|dưỡng tóc' },
  { t: 'rụng tóc|mọc tóc|kích mọc tóc|hói', c: 'Chăm sóc tóc|Thực phẩm & TPCN', w: 'rụng|mọc tóc|biotin|bưởi|hói|gừng|bồ kết', rc: 'Chăm sóc tóc' },
  { t: 'tóc|dưỡng tóc|chăm sóc tóc|tóc khô|xơ tóc', c: 'Chăm sóc tóc', r: 'tóc|biotin' },
  { t: 'nước hoa|xịt thơm|body mist|perfume|thơm', c: 'Nước hoa & xịt thơm', r: 'hương nước hoa|thơm|khử mùi' },
  // --- Khác ---
  { t: 'quà|quà tặng|tặng|bộ quà|set quà|sinh nhật', c: 'Bộ quà tặng', rc: 'Nước hoa & xịt thơm|Môi' },
  { t: 'cọ|cọ trang điểm|chổi', c: 'Dụng cụ & phụ kiện', w: 'cọ|chổi|brush', r: 'mút|bông phấn' },
  { t: 'mút|mút trang điểm|bông phấn|bông mút', c: 'Dụng cụ & phụ kiện', w: 'mút|bông phấn|puff|bông mút|bông', r: 'cọ' },
  { t: 'collagen|đẹp da uống', w: 'collagen', r: 'viên uống|glutathione', rc: 'Thực phẩm & TPCN' },
  { t: 'viên uống|vitamin|thực phẩm chức năng|tpcn|uống', c: 'Thực phẩm & TPCN' },
  { t: 'giảm cân|giảm mỡ|giảm béo|tan mỡ', w: 'giảm cân|giảm mỡ|giảm béo|mỡ', rc: 'Thực phẩm & TPCN' },
  { t: 'muỗi|đuổi muỗi|côn trùng', w: 'muỗi|côn trùng', rc: 'Gia dụng' },
  { t: 'mắt|trang điểm mắt|makeup mắt', c: 'Mắt & mày', r: 'kem mắt|dưỡng mắt|bấm mi|cọ mắt' },
  { t: 'môi', c: 'Môi|Dưỡng môi', r: 'môi' },
  // --- Nhu cầu, vấn đề da ---
  { t: 'vitamin c|vita c|vit c', need: 1, w: 'vitamin c|vita c|vitac|vit c', r: 'arbutin|niacinamide|sáng da' },
  { t: 'mụn|trị mụn|da mụn|mụn đầu đen|mụn ẩn|acne|giảm mụn', need: 1, w: 'mụn|acne|akn|anti acne|blemish|klezit|benzac|actidem|megaduo|megadou', r: 'bha|salicylic|tràm trà|tea tree|azelaic|niacinamide|rau má|cica|centella|effaclar|sebium|sebiaclear', rc: 'Đặc trị mụn, nám' },
  { t: 'nám|trị nám|tàn nhang|đốm nâu|thâm nám', need: 1, w: 'nám|tàn nhang|melasma|melaxin|dark spot', r: 'tranexamic|arbutin|thâm|vitamin c|vita c|niacinamide|miskos', rc: 'Đặc trị mụn, nám' },
  { t: 'thâm|mờ thâm|trị thâm|thâm mụn|sẹo|trị sẹo', need: 1, w: 'thâm|sẹo|dark spot|spot', r: 'vitamin c|vita c|arbutin|niacinamide|b5|cica', rc: 'Đặc trị mụn, nám' },
  { t: 'trắng da|dưỡng trắng|sáng da|làm trắng|da sáng|da xỉn|đều màu|trắng', need: 1, w: 'trắng|sáng da|dưỡng sáng|white|whitening|bright|brightening|glutathione|gluta', r: 'vitamin c|vita c|arbutin|niacinamide|nâng tông|tone up' },
  { t: 'nâng tone|nâng tông|tone up|kem nâng tone', need: 1, w: 'nâng tone|nâng tông|tone up', r: 'kem lót|trắng|bright' },
  { t: 'dưỡng ẩm|cấp ẩm|cấp nước|da khô|khô da|bong tróc|ẩm', need: 1, w: 'ẩm|cấp nước|hyaluronic|ha|hydra|hydro|hydrating|moisture|moisturizing|moisturising|da khô|aqua', r: 'b5|ceramide|cetaphil|cerave|lô hội|aloe|hadalabo|hada labo', rc: 'Kem dưỡng' },
  { t: 'da dầu|dầu nhờn|nhờn|kiểm soát dầu|bóng nhờn|lỗ chân lông|se khít', need: 1, w: 'da dầu|dầu nhờn|nhờn|kiềm dầu|lỗ chân lông|pore|oil control|matte|mattifying|sebium|effaclar', r: 'bha|salicylic|niacinamide|trà xanh|đất sét|bí đao|tràm trà' },
  { t: 'da nhạy cảm|nhạy cảm|kích ứng|phục hồi|phục hồi da|đỏ da|dịu da|làm dịu', need: 1, w: 'nhạy cảm|sensitive|phục hồi|repair|cica|centella|rau má|làm dịu|dịu da|soothing|calming|b5|cicaplast', r: 'simple|cetaphil|la roche|bioderma|avene|ceramide' },
  { t: 'lão hóa|chống lão hóa|nếp nhăn|trẻ hóa|căng da|săn chắc|chống nhăn', need: 1, w: 'lão hóa|nếp nhăn|retinol|trẻ hóa|aging|ageing|săn chắc|nâng cơ|wrinkle|firming|revitalift|peptide|peptides', r: 'collagen|estee|whoo|sulwhasoo|ohui|căng bóng' },
  { t: 'rạn da|trị rạn|rạn|bầu', need: 1, w: 'rạn|dạn|stretcheal|bio oil|bầu', r: 'dưỡng thể|vaseline|nứt|nẻ' },
  { t: 'em bé|trẻ em|cho bé|bé', need: 1, w: 'bé|baby|kids|trẻ em|goongbe', r: 'cetaphil' }
]
const phrases = (s) => (s ? s.split('|').map((x) => words(x, true)) : null)
const cats = (s) => (s ? new Set(s.split('|')) : null)
const TOPICS = RAW.map((x) => ({ t: phrases(x.t), w: phrases(x.w), r: phrases(x.r), c: cats(x.c), rc: cats(x.rc), need: !!x.need }))
const STOP = phrases('sản phẩm|mỹ phẩm|chính hãng|giá rẻ|cho|loại|nào|tốt|nhất|mua|cần|tìm|bị|của|và|muốn|da|hàng|shop|có|không|dành|dùng|để|trị|gì|bạn|gái|trai|mẹ|vợ|chồng|người|yêu|em|chị|được|với|shop|ơi')

/** Chuẩn bị danh sách để tìm nhanh. ranks: { mã sản phẩm: thứ hạng bán chạy } */
export function buildIndex(rows, ranks = {}) {
  const vocab = new Set()
  const items = rows.map((p) => {
    const w = words([p.name, p.brand, p.variant].join(' '))
    w.forEach((x) => { if (x.n.length > 3 && !/\d/.test(x.n)) vocab.add(x.n) })
    return { ...p, w, joined: w.map((x) => x.n).join(''), code: `${p.sku || ''} ${p.barcode || ''}`.toLowerCase(), rank: ranks[p.id] || 1e9 }
  })
  return { items, vocab: [...vocab] }
}

/** Sai chính tả 1 chữ (từ dài: 2 chữ) */
function near(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return 99
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
const has = (p, list) => !!list && list.some((ph) => at(p.w, ph) >= 0)

/** Tách câu khách gõ: chủ đề (cụm dài nhất trước) + các từ còn lại (thương hiệu, màu, dung tích...) */
function parse(text) {
  let left = words(text)
  const topics = []
  for (;;) {
    let best = null
    for (const tp of TOPICS) for (const ph of tp.t) {
      const i = at(left, ph)
      // Cùng độ dài: ưu tiên cụm gõ đúng dấu
      if (i >= 0) { const s = ph.length * 10 + (ph.every((x, j) => x.w === left[i + j].w) ? 1 : 0); if (!best || s > best.s) best = { s, i, n: ph.length, tp } }
    }
    if (!best) break
    if (!topics.includes(best.tp)) topics.push(best.tp)
    left = [...left.slice(0, best.i), ...left.slice(best.i + best.n)]
  }
  const kept = left.filter((x) => !STOP.some((s) => s.length === 1 && same(s[0], x)))
  return { topics, tokens: kept.length || topics.length ? kept : left }
}

const BROAD = new Set(['Dụng cụ & phụ kiện', 'Chăm sóc cơ thể', 'Thực phẩm & TPCN'])   // danh mục gồm nhiều loại khác nhau
/** Mức khớp của sản phẩm với một chủ đề: 9 = đúng; 1-3 = liên quan; 0 = không */
function fit(p, tp) {
  const inCat = !tp.c || tp.c.has(p.category_name)
  if (tp.w ? has(p, tp.w) && inCat : inCat) return 9
  if (has(p, tp.r)) return 3
  if (tp.rc && tp.rc.has(p.category_name)) return 2
  if (tp.c && inCat) return BROAD.has(p.category_name) ? 0 : 1
  return tp.w && tp.c && !tp.rc && has(p, tp.w) ? 1 : 0
}

const MAX_RELATED = 80
/** Kết quả: [{ id, related, ... }] — đúng từ khóa trước, liên quan sau; mỗi phần: còn hàng, bán chạy trước */
export function search(index, text, { filter = () => true, compare = null } = {}) {
  const raw = words(text)
  if (!raw.length) return []
  const items = index.items
  let { topics, tokens } = parse(text)
  // Từ không có trong sản phẩm nào -> thử sửa lỗi gõ
  tokens = tokens.map((t) => {
    if (t.n.length < 4 || /\d/.test(t.n) || items.some((p) => p.w.some((x) => starts(x, t)) || p.joined.includes(t.n))) return t
    const max = t.n.length >= 7 ? 2 : 1
    let best = null
    for (const v of index.vocab) { const d = near(t.n, v, max); if (d <= max && (!best || d < best.d)) best = { d, v } }
    return best ? word(best.v, true) : t
  })
  const joined = raw.map((x) => x.n).join('')
  const code = String(text).trim().toLowerCase()
  const hit = (p, t) => p.w.some((x) => starts(x, t)) || (t.n.length >= 4 && p.joined.includes(t.n))
  const exact = [], rest = []
  for (const p of items) {
    const got = tokens.reduce((n, t) => n + (hit(p, t) ? 1 : 0), 0)
    const fits = topics.map((tp) => fit(p, tp))
    const isCode = code.length >= 4 && /\d/.test(code) && p.code.includes(code)
    const whole = !topics.length && joined.length >= 5 && p.joined.includes(joined)
    if (isCode || whole || ((topics.length || tokens.length) && got === tokens.length && fits.every((f) => f === 9))) exact.push(p)
    else rest.push({ p, got, fits })
  }
  // Không nhận ra chủ đề (VD gõ tên thương hiệu): lấy danh mục chính của các sản phẩm đúng từ khóa
  const main = {}
  if (!topics.length) {
    exact.forEach((p) => { if (p.category_name && p.category_name !== 'Sản phẩm khác') main[p.category_name] = (main[p.category_name] || 0) + 1 })
    for (const k in main) if (main[k] < exact.length * 0.25) delete main[k]
  }
  const types = topics.filter((tp) => !tp.need).length
  const related = []
  for (const { p, got, fits } of rest) {
    let s = 0
    topics.forEach((tp, i) => {
      // Gõ "kem dưỡng da dầu": kem dưỡng khác liên quan hơn là món da dầu khác
      s += fits[i] * (tp.need || !types ? 1 : 1.5)
    })
    // Trùng một phần (VD đúng thương hiệu, khác loại): chỉ tính từ đủ dài, khớp cả từ
    if (got) s += (tokens.filter((t) => t.n.length > 3 && p.w.some((x) => same(x, t))).length / tokens.length) * 8
    if (!topics.length && main[p.category_name]) s += 1
    if (s > 0) related.push({ p, s })
  }
  const order = compare || ((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : 1))
  const stock = (a, b) => (b.in_stock ? 1 : 0) - (a.in_stock ? 1 : 0)
  const A = exact.filter(filter).sort((a, b) => stock(a, b) || order(a, b))
  const B = related.filter((x) => filter(x.p)).sort((a, b) => stock(a.p, b.p) || b.s - a.s || a.p.rank - b.p.rank).slice(0, MAX_RELATED).map((x) => x.p)
  if (compare) B.sort((a, b) => stock(a, b) || order(a, b))
  return [...A.map((p) => ({ id: p.id, name: p.name, related: false })), ...B.map((p) => ({ id: p.id, name: p.name, related: true }))]
}
