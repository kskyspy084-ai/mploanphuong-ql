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

async function load() {
  const user = app.user?.id, old = await saved()
  const [products, units, cats] = await Promise.all([
    pages((a, b) => sb.from('products').select('*').order('name').order('id').range(a, b), old?.products.length ?? 3500),
    pages((a, b) => sb.from('product_units').select('*').eq('active', true).order('id').range(a, b), old?.units.length ?? 3500),
    q(sb.from('categories').select('*').order('sort_order').order('name'))
  ])
  mem = { user, products, units, cats }
  db('readwrite', (s) => s.put(mem, 'all')).catch(() => { /* máy hết chỗ: chỉ nhớ trong lần mở này */ })
  return mem
}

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
