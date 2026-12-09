// Tìm sản phẩm theo chủ đề cho web quản lý (cách chấm điểm: search.js)
import { useState, useEffect, useMemo, useCallback, sb, q, allRows } from './lib.js'
import { buildIndex, search } from './search.js'

const fold = (s) => String(s || '').toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[̀-ͯ]/g, '')
/** Mã vạch, mã hàng, QR: chỉ tìm đúng mã, không gợi ý liên quan (tránh chọn nhầm hàng) */
const isCode = (s) => /^(bsc:|bsk:|qt-|bv-|gh-)/i.test(s) || /^\d{4,}$/.test(s) || (/\d{6,}/.test(s) && /^[\w.-]+$/.test(s))

let meta = null      // { at, p } tên danh mục + thứ hạng bán chạy 60 ngày, dùng chung các trang, giữ 10 phút
function loadMeta() {
  if (meta && Date.now() - meta.at < 600000) return meta.p
  const p = Promise.all([
    q(sb.from('categories').select('id,name')),
    allRows((a, b) => sb.from('v_best_sellers').select('id,sales_rank').order('sales_rank').range(a, b)).catch(() => [])
  ]).then(([cats, best]) => ({ cats: Object.fromEntries(cats.map((c) => [c.id, c.name])), ranks: Object.fromEntries(best.map((b) => [b.id, b.sales_rank])) }))
  meta = { at: Date.now(), p }
  p.catch(() => { meta = null })
  return p
}

/**
 * const find = useProductSearch(products)
 * find(text, alsoIds) -> { literal, direct, related }
 *  literal: chứa đúng chữ đã gõ (dùng khi nhấn Enter để tự thêm hàng)
 *  direct: đúng từ khóa / chủ đề, bán chạy trước (gồm cả literal) | related: sản phẩm liên quan
 * alsoIds: Set mã sản phẩm khớp theo cách khác (VD mã vạch của hộp, thùng)
 */
export function useProductSearch(products) {
  const [m, setM] = useState(null)
  useEffect(() => { let on = true; loadMeta().then((x) => on && setM(x)).catch(() => {}); return () => { on = false } }, [])
  const index = useMemo(() => (products && m ? buildIndex(products.map((p) => ({ id: p.id, name: p.name, brand: p.brand, variant: p.variant, sku: p.sku, barcode: p.barcode, category_name: m.cats[p.category_id] || '' })), m.ranks) : null), [products, m])
  const byId = useMemo(() => new Map((products || []).map((p) => [p.id, p])), [products])
  return useCallback((text, alsoIds = null) => {
    const s = String(text || '').trim().toLowerCase()
    if (!s || !products) return { literal: [], direct: [], related: [] }
    const literal = products.filter((p) => [p.name, p.sku, p.barcode, p.brand, p.variant].some((v) => (v || '').toLowerCase().includes(s)) || alsoIds?.has(Number(p.id)))
    if (!index || isCode(s)) return { literal, direct: literal, related: [] }
    const hits = search(index, s)
    const direct = hits.filter((h) => !h.related).map((h) => byId.get(h.id))
    const seen = new Set(direct.map((p) => p.id))
    const add = (p) => { if (!seen.has(p.id)) { seen.add(p.id); direct.push(p) } }
    literal.forEach(add)
    if (s.length > 3 && fold(s) === s) products.forEach((p) => { if (fold([p.name, p.variant, p.brand].join(' ')).includes(s)) add(p) })   // gõ không dấu
    return { literal, direct, related: hits.filter((h) => h.related && !seen.has(h.id)).map((h) => byId.get(h.id)) }
  }, [products, index, byId])
}
