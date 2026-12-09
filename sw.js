// Service worker của web quản lý:
// 1) để điện thoại cho "Cài đặt ứng dụng / Thêm vào màn hình chính" (mở toàn màn hình, không thanh địa chỉ);
// 2) nhận ảnh "Chia sẻ" từ Chrome / Thư viện (Android) -> chuyển vào mục Thêm ảnh nhanh.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

// Mở nhanh: trang, mã và ảnh của web lấy từ bản lưu trên máy, đồng thời kiểm tra bản mới ở nền.
// Có bản mới: lưu đủ bộ rồi mới thay (không lẫn file cũ và mới), và báo cho trang để tự tải lại.
const KHO = 'web-luu'
const THU = self.location.hostname === 'localhost'      // đang sửa web trên máy tính: luôn lấy file mới
const laTrang = (r) => r.mode === 'navigate'
const khoa = (r) => (laTrang(r) ? new URL('./', self.registration.scope).href : r.url.split('#')[0])
const tinh = (url) => url.origin === self.location.origin && /(\/|\.(html|js|css|png|webp|svg|json|ico))$/.test(url.pathname) && !url.pathname.endsWith('/sw.js')

function layFile(e) {
  const r = e.request, url = new URL(r.url)
  if (THU || r.method !== 'GET' || !tinh(url) || (!laTrang(r) && ['reload', 'no-store', 'no-cache'].includes(r.cache))) return false
  e.respondWith((async () => {
    let kho = null, co = null
    try { kho = await caches.open(KHO); co = await kho.match(khoa(r)) } catch { /* không dùng được kho lưu */ }
    if (co) { if (laTrang(r)) e.waitUntil(capNhat(e.resultingClientId)); return co }
    const moi = await fetch(r)
    if (kho && moi.ok && moi.type === 'basic' && !moi.redirected) { const ban = moi.clone(); e.waitUntil(kho.put(khoa(r), ban).catch(() => {})) }
    return moi
  })())
  return true
}

let dangCapNhat = null
function capNhat(clientId) {
  dangCapNhat = dangCapNhat || (async () => {
    const kho = await caches.open(KHO), moi = [], bo = []
    for (const r of await kho.keys()) moi.push((async () => {
      const cu = await kho.match(r), m = await fetch(r.url, { cache: 'no-cache' })
      if (m.status === 404) { bo.push(r); return null }
      if (!m.ok) throw new Error('mạng')
      const [a, b] = await Promise.all([cu.arrayBuffer(), m.clone().arrayBuffer()])
      const x = new Uint8Array(a), y = new Uint8Array(b)
      return x.length === y.length && x.every((v, i) => v === y[i]) ? null : [r, m]
    })())
    const doi = (await Promise.all(moi)).filter(Boolean)      // lỗi mạng giữa chừng: giữ nguyên bản cũ
    for (const r of bo) await kho.delete(r)
    for (const [r, m] of doi) await kho.put(r, m)
    return doi.some(([r]) => !/\.(png|webp|svg|ico)(\?|$)/.test(r.url))
  })().catch(() => false).finally(() => { dangCapNhat = null })
  return dangCapNhat.then(async (co) => {
    if (!co) return
    const c = clientId && await self.clients.get(clientId)
    if (c) c.postMessage({ type: 'ban-moi' })
  })
}

const SHARE_CACHE = 'qp-share'
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      const base = new URL('./', self.registration.scope)
      try {
        const form = await e.request.formData()
        const file = form.getAll('image').find((f) => f && typeof f !== 'string' && f.type && f.type.startsWith('image/'))
        if (file) {
          const cache = await caches.open(SHARE_CACHE)
          await cache.put(new URL('./qp-shared-image', base).href, new Response(file, { headers: { 'Content-Type': file.type } }))
        }
      } catch { /* bỏ qua: mở trang như bình thường */ }
      return Response.redirect(new URL('./#/quick-photo/shared', base).href, 303)
    })())
  }
  else layFile(e)
})

// 3) thông báo tin nhắn khách (xem js/push.js)
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { /* nội dung lạ: hiện thông báo chung */ }
  const scope = self.registration.scope
  e.waitUntil((async () => {
    // Đang dùng web trên chính máy này: đã có tiếng "ting" và chấm đỏ. iPhone bắt buộc lần nào cũng phải hiện.
    if (!/iPhone|iPad|iPod|Macintosh/i.test(self.navigator.userAgent)) {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (list.some((c) => c.focused && c.visibilityState === 'visible')) return
    }
    await self.registration.showNotification(d.title || 'Tin nhắn khách', {
      body: d.body || '', icon: scope + 'icon-192.png', badge: scope + 'icon-192.png',
      tag: d.tag || 'chat', renotify: true, vibrate: [80, 50, 80], data: { hash: d.url || '#/chat' }
    })
  })())
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const hash = e.notification.data?.hash || '#/chat'
  e.waitUntil((async () => {
    const c = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0]
    if (!c) return self.clients.openWindow(self.registration.scope + hash)
    c.postMessage({ type: 'open-hash', hash })
    await c.focus()
  })())
})
