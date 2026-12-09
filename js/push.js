// Thông báo tin nhắn khách lên máy này (điện thoại / máy tính), kể cả khi không mở web.
// Android, máy tính: bật được ngay. iPhone (iOS 16.4+): phải "Thêm vào MH chính" và mở từ biểu tượng đó (Apple quy định).
import { html, useState, useEffect, rpc, toast } from './lib.js'

const FLAG = 'bs-ql-push'          // máy này đã chọn nhận thông báo: đăng nhập lại thì tự gắn lại
const ls = (v) => { try { if (v === undefined) return localStorage.getItem(FLAG) === '1'; v ? localStorage.setItem(FLAG, '1') : localStorage.removeItem(FLAG) } catch { return false } }
const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const b64ToBytes = (s) => {
  const p = (s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0))
}
const getSub = async () => (await (await navigator.serviceWorker.getRegistration('./'))?.pushManager.getSubscription()) || null

async function subscribe() {
  const key = await rpc('push_public_key')
  if (!key) throw new Error('Máy chủ chưa có khóa thông báo')
  const r = (await navigator.serviceWorker.getRegistration('./')) || await navigator.serviceWorker.register('sw.js')
  await navigator.serviceWorker.ready
  const want = b64ToBytes(key)
  let sub = await r.pushManager.getSubscription()
  if (sub?.options?.applicationServerKey) {          // khóa máy chủ đổi -> đăng ký lại
    const cur = new Uint8Array(sub.options.applicationServerKey)
    if (cur.length !== want.length || cur.some((b, i) => b !== want[i])) { await sub.unsubscribe().catch(() => {}); sub = null }
  }
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want })
  const j = sub.toJSON()
  await rpc('staff_push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent })
  ls(true)
}

/** Đã đăng nhập: máy từng bật thì gắn lại với tài khoản đang dùng */
export async function syncStaffPush() {
  try { if (supported() && ls() && Notification.permission === 'granted') await subscribe() } catch { /* bỏ qua */ }
}
/** Đăng xuất: máy này ngừng nhận tin của khách (đăng nhập lại thì tự nhận tiếp) */
export async function dropStaffPush() {
  try { if (supported()) await (await getSub())?.unsubscribe() } catch { /* không chặn đăng xuất */ }
}
/** Đã đọc cuộc trò chuyện: dọn thông báo cũ của khách đó trên máy này */
export async function clearChatNotice(threadId) {
  try {
    const r = await navigator.serviceWorker?.getRegistration('./')
    for (const n of (await r?.getNotifications({ tag: 'chat-' + threadId })) || []) n.close()
  } catch { /* bỏ qua */ }
}
// Chạm thông báo khi web đang mở: chuyển tới đúng khách, không tải lại trang
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'open-hash' && /^#\/chat/.test(e.data.hash || '')) location.hash = e.data.hash
})

async function status() {
  if (!supported()) return ios ? 'install' : 'none'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.permission === 'granted' && ls() && await getSub() ? 'on' : 'off'
}

export function StaffPushBar() {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { status().then(setSt, () => setSt('none')) }, [])
  if (!st || st === 'none') return null
  const on = async () => {
    setBusy(true)
    try {
      const perm = await Notification.requestPermission()
      if (perm === 'granted') { await subscribe(); toast('Đã bật thông báo tin nhắn trên máy này') }
      else toast('Chưa được phép gửi thông báo. Bấm Bật lại rồi chọn Cho phép.', true)
    } catch (e) {
      toast(/staff_push_subscribe/.test(e.message) ? 'Chưa bật trên máy chủ: hãy chạy file server/thong_bao_tin_nhan.sql trong Supabase.' : e.message, true)
    }
    setSt(await status().catch(() => 'off')); setBusy(false)
  }
  const off = async () => { setBusy(true); ls(false); await dropStaffPush(); setSt('off'); setBusy(false) }
  const box = (text, btn) => html`<div class="row small" style="gap:8px;flex-wrap:nowrap"><span class="grow muted">${text}</span>${btn}</div>`
  if (st === 'install') return box('🔔 Để nhận thông báo trên iPhone: mở bằng Safari, bấm Chia sẻ › Thêm vào MH chính, rồi mở từ biểu tượng đó.')
  if (st === 'denied') return box('🔕 Thông báo đang bị chặn. Hãy cho phép thông báo của trang này trong cài đặt máy, rồi mở lại.')
  if (st === 'on') return box('🔔 Máy này đang nhận thông báo', html`<button class="ghost sm" disabled=${busy} onClick=${off}>Tắt</button>`)
  return box('Báo tin nhắn mới trên máy này', html`<button class="sm" disabled=${busy} onClick=${on}>${busy ? 'Đang bật...' : '🔔 Bật'}</button>`)
}
