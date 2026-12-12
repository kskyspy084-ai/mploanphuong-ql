// Danh mục hàng dùng chung (Bán hàng, Sản phẩm): hơn 3.000 sản phẩm nên lần sau hiện ngay bản đã lưu trên máy,
// đồng thời tải bản mới ở nền rồi thay vào.
import { useState, useEffect, sb, q, app } from './lib.js'

const DB = 'lp-danh-muc'
let mem = null          // { user, products, units, cats }
let running = null

function db(mode, fn) {
  return new Promise((ok, no) => {
    const o = indexedDB.open(DB, 1)
    o.onupgradeneeded = () => o.result.createObjectStore('d')
    o.onerror = () => no(o.error)
    o.onsuccess = () => {
      const t = o.result.transaction('d', mode), r = fn(t.objectStore('d'))
      t.oncomplete = () => { o.result.close(); ok(r.result) }
      t.onerror = t.onabort = () => { o.result.close(); no(t.error) }
    }
  })
}

/** Bản đã lưu của đúng tài khoản đang đăng nhập (không có -> null) */
async function saved() {
  if (mem?.user === app.user?.id) return mem
  try {
    const d = await db('readonly', (s) => s.get('all'))
    return d && d.user === app.user?.id ? (mem?.user === d.user ? mem : d) : null
  } catch { return null }
}

/** Đọc hết theo trang 1.000 dòng, tải nhiều trang cùng lúc (guess: số dòng lần trước) */
async function pages(page, guess) {
  const out = []
  let n = Math.max(1, Math.floor((guess || 0) / 1000) + 1)
  for (let at = 0; ; at += n, n = 1) {
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => q(page((at + i) * 1000, (at + i) * 1000 + 999))))
    for (const p of parts) { out.push(...p); if (p.length < 1000) return out }
  }
}

const FULL_EVERY = 12 * 3600e3      // bản lưu quá 12 giờ: tải lại toàn bộ cho chắc
const MARGIN = 5 * 60e3              // đọc lùi 5 phút: giao dịch ghi chậm vẫn không bị sót
const maxAt = (rows) => rows.reduce((m, r) => Math.max(m, Number(r.updated_at) || 0), 0)

async function loadFull(user, old) {
  const [products, units, cats] = await Promise.all([
    pages((a, b) => sb.from('products').select('*').order('name').order('id').range(a, b), old?.products.length ?? 3500),
    pages((a, b) => sb.from('product_units').select('*').eq('active', true).order('id').range(a, b), old?.units.length ?? 3500),
    q(sb.from('categories').select('*').order('sort_order').order('name'))
  ])
  return { user, products, units, cats, fullAt: Date.now(), pAt: maxAt(products), uAt: maxAt(units) }
}

/** Đặt sản phẩm mới vào đúng chỗ theo tên (danh sách đã sắp theo tên) */
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'vi') || Number(a.id) - Number(b.id)
function putSorted(list, row) {
  let lo = 0, hi = list.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (byName(list[m], row) < 0) lo = m + 1; else hi = m }
  list.splice(lo, 0, row)
}

/** Chỉ đọc những dòng đổi từ lần trước (cột updated_at), rồi kiểm tra số dòng khớp với máy chủ */
async function loadChanges(user, old) {
  const head = (b) => b.then((r) => { if (r.error) throw r.error; return r.count })
  const [pNew, uNew, cats, pCount, uCount] = await Promise.all([
    allPages((a, b) => sb.from('products').select('*').gte('updated_at', old.pAt - MARGIN).order('updated_at').order('id').range(a, b)),
    allPages((a, b) => sb.from('product_units').select('*').gte('updated_at', old.uAt - MARGIN).order('updated_at').order('id').range(a, b)),
    q(sb.from('categories').select('*').order('sort_order').order('name')),
    head(sb.from('products').select('id', { count: 'exact', head: true })),
    head(sb.from('product_units').select('id', { count: 'exact', head: true }).eq('active', true))
  ])
  const products = old.products.slice(), at = new Map(products.map((p, i) => [Number(p.id), i]))
  for (const p of pNew) {
    const i = at.get(Number(p.id))
    if (i === undefined) { putSorted(products, p); products.forEach((x, j) => at.set(Number(x.id), j)) }
    else if (products[i].name !== p.name) { products.splice(i, 1); putSorted(products, p); products.forEach((x, j) => at.set(Number(x.id), j)) }
    else products[i] = p
  }
  const units = new Map(old.units.map((u) => [Number(u.id), u]))
  for (const u of uNew) { if (u.active) units.set(Number(u.id), u); else units.delete(Number(u.id)) }
  const unitList = [...units.values()].sort((a, b) => Number(a.id) - Number(b.id))
  if (products.length !== pCount || unitList.length !== uCount) return null      // có dòng bị xóa / khôi phục sao lưu: tải lại toàn bộ
  return { user, products, units: unitList, cats, fullAt: old.fullAt, pAt: Math.max(old.pAt, maxAt(pNew)), uAt: Math.max(old.uAt, maxAt(uNew)) }
}

async function allPages(page) {
  const out = []
  for (let a = 0; ; a += 1000) { const r = await q(page(a, a + 999)); out.push(...r); if (r.length < 1000) return out }
}

async function load() {
  const user = app.user?.id, old = await saved()
  let next = null
  if (old?.fullAt && old.pAt && Date.now() - old.fullAt < FULL_EVERY) next = await loadChanges(user, old).catch(() => null)
  if (!next) next = await loadFull(user, old)
  mem = next
  db('readwrite', (s) => s.put(mem, 'all')).catch(() => { /* máy hết chỗ: chỉ nhớ trong lần mở này */ })
  return mem
}

/** Bản đã lưu trên máy (đọc ngay, không chờ mạng); chưa có -> null */
export const cachedCatalog = () => saved()

/** after = true: phải đọc lại SAU thời điểm gọi (vừa sửa sản phẩm), không dùng lượt tải đang chạy */
export function refreshCatalog(after = false) {
  if (running && !after) return running
  const p = (running || Promise.resolve()).catch(() => {}).then(load).finally(() => { if (running === p) running = null })
  running = p
  return p
}

/** { data, fresh, error, reload } — fresh = false: đang hiện bản đã lưu, bản mới chưa về */
export function useCatalog() {
  const [s, setS] = useState(() => ({ data: mem?.user === app.user?.id ? mem : null, fresh: false, error: null }))
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let on = true, got = false
    if (!tick) saved().then((d) => { if (on && !got && d) setS((o) => (o.data ? o : { ...o, data: d })) })
    refreshCatalog(tick > 0).then((data) => { got = true; if (on) setS({ data, fresh: true, error: null }) })
      .catch((e) => { if (on) setS((o) => ({ ...o, error: e.message || String(e) })) })
    return () => { on = false }
  }, [tick])
  return { ...s, reload: () => setTick((t) => t + 1) }
}
