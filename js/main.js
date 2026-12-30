import './phao-hoa.js'
import { html, render, useState, useEffect, sb, q, app, hasSavedSession, signOutHere, isAdmin, can, emailOf, loadSettings, toast, initials, Loading } from './lib.js'
import { SUPABASE_URL } from '../config.js'
import { Dashboard } from './pages/dashboard.js'
import { Chat, startChatWatch, useChatUnread } from './pages/chat.js'
import { syncStaffPush, dropStaffPush } from './push.js'
import { startAutoBackup, AutoBackupBar } from './auto-backup.js'

// [đường dẫn, tên, biểu tượng, chỉ quản trị, trang]

// Trang con chỉ tải mã khi mở lần đầu (mở web nhanh hơn); trang hay dùng được tải sẵn ở nền sau khi web đã mở xong
const loaded = {}, loading = {}
function lazy(file, name) {
  const get = () => (loading[file] ||= import(`./pages/${file}.js`).then((m) => (loaded[file] = m[name])))
  function Lazy(props) {
    const [err, setErr] = useState(null), [, done] = useState(0)
    useEffect(() => { if (!loaded[file]) get().then(() => done(1), (e) => { loading[file] = null; setErr(e) }) }, [])
    if (loaded[file]) return html`<${loaded[file]} ...${props} />`
    if (err) return html`<div class="card bad">Không tải được trang (mạng chập chờn). <button class="ghost sm" onClick=${() => location.reload()}>Tải lại</button></div>`
    return html`<${Loading} />`
  }
  Lazy.preload = get
  return Lazy
}
const preloadPages = () => ['pos', 'orders', 'products', 'customers'].forEach((f) => ROUTES.find((r) => r[0] === f)?.[4].preload?.().catch(() => {}))

// Tăng số phiên bản mỗi lần cập nhật web quản lý.
const APP_VERSION = '1.3.4'

const CustomerDisplay = lazy('customer-display', 'CustomerDisplay')   // #/man-hinh-khach: màn hình khách (máy riêng, toàn màn hình)
const ROUTES = [
  ['dashboard', 'Tổng quan', '🏠', false, Dashboard],
  ['pos', 'Bán hàng', '🛒', false, lazy('pos', 'Pos')],
  ['orders', 'Đơn hàng', '🧾', false, lazy('orders', 'Orders')],
  ['chat', 'Tin nhắn khách', '💬', false, Chat],
  ['kiotviet-transfer-orders', 'Xuất HĐ', '📤', 'import', lazy('kiotviet-transfer-orders', 'KiotVietTransferOrders')],
  ['einvoices', 'Hóa đơn điện tử', '🧾', 'import', lazy('einvoices', 'EInvoices')],
  ['products', 'Sản phẩm', '💄', false, lazy('products', 'Products')],
  ['quick-photo', 'Thêm ảnh nhanh', '📸', 'products', lazy('quick-photo', 'QuickPhoto')],
  ['labels', 'In tem mã vạch', '🏷️', 'products', lazy('labels', 'Labels')],
  ['receipts', 'Nhập kho', '📦', 'receipts', lazy('receipts', 'Receipts')],
  ['warehouses', 'Chi nhánh & Kho', '🏢', 'stock', lazy('warehouses', 'Warehouses')],
  ['stock-transfers', 'Điều chuyển kho', '🔀', 'stock', lazy('stock-transfers', 'StockTransfers')],
  ['transfer-requests', 'Yêu cầu chuyển kho', '🙋', false, lazy('transfer-requests', 'TransferRequests')],
  ['customers', 'Khách hàng', '👥', false, lazy('customers', 'Customers')],
  ['care', 'Chăm sóc khách', '💝', false, lazy('care', 'Care')],
  ['reviews', 'Đánh giá sản phẩm', '⭐', false, lazy('reviews', 'Reviews')],
  ['suppliers', 'Nhà cung cấp', '🏭', false, lazy('suppliers', 'Suppliers')],
  ['debts', 'Công nợ', '💳', 'debts', lazy('debts', 'Debts')],
  ['expiry', 'Hạn sử dụng', '⏰', false, lazy('expiry', 'Expiry')],
  ['reservations', 'Đơn giữ hàng', '🛍️', 'reservations', lazy('reservations', 'Reservations')],
  ['appcodes', 'Mã app khách', '📱', false, lazy('appcodes', 'AppCodes')],
  ['deals', 'Khuyến mại & thanh lý', '🏷️', 'deals', lazy('deals', 'Deals')],
  ['loyalty', 'Tích điểm', '🎁', 'loyalty', lazy('loyalty', 'Loyalty')],
  ['posts', 'Bài đăng & banner', '📣', 'posts', lazy('posts', 'Posts')],
  ['import', 'Nhập Excel', '📥', 'import', lazy('import', 'Import')],
  ['kiotviet', 'Đồng bộ KiotViet', '🔄', 'import', lazy('kiotviet', 'KiotViet')],
  ['game', 'Mini game', '🃏', false, lazy('game', 'Game')],
  ['reports', 'Báo cáo', '📊', 'reports', lazy('reports', 'Reports')],
  ['taxbook', 'Sổ thuế S2a', '📑', 'reports', lazy('taxbook', 'TaxBook')],
  ['staff', 'Nhân viên', '🧑‍💼', true, lazy('staff', 'Staff')],
  ['backup', 'Sao lưu & khôi phục', '💾', true, lazy('backup', 'Backup')],
  ['printer', 'Máy in hóa đơn', '🖨️', false, lazy('printer', 'Printer')],
  ['display-admin', 'Màn hình khách', '📺', true, lazy('display-admin', 'DisplayAdmin')],
  ['settings', 'Cài đặt', '⚙️', 'settings', lazy('settings', 'Settings')]
]

function useHash() {
  const [hash, setHash] = useState(location.hash.slice(2) || 'dashboard')
  useEffect(() => {
    const on = () => setHash(location.hash.slice(2) || 'dashboard')
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

// Ghi nhớ đăng nhập: bật (mặc định) -> lần sau mở web tự vào, không hỏi lại; tắt -> đóng trình duyệt là phải đăng nhập lại.
// Chỉ nhớ TÊN đăng nhập; mật khẩu không lưu trong web (trình duyệt / iCloud Keychain / Google có thể tự lưu nếu bạn đồng ý).
const store = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* bỏ qua */ } }
}
const rememberOn = () => store.get('bs-ql-remember') !== '0'
// Các tên đăng nhập đã dùng trên máy này (chỉ lưu tên, KHÔNG lưu mật khẩu)
const savedUsers = () => { try { const a = JSON.parse(store.get('bs-ql-usernames') || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : [] } catch { return [] } }
const setSavedUsers = (a) => store.set('bs-ql-usernames', JSON.stringify(a.slice(0, 8)))
const rememberUser = (u) => { const n = u.trim().toLowerCase(); if (n) setSavedUsers([n, ...savedUsers().filter((x) => x !== n)]) }
const markThisVisit = () => { try { sessionStorage.setItem('bs-ql-visit', '1') } catch { /* bỏ qua */ } }
const isSameVisit = () => { try { return sessionStorage.getItem('bs-ql-visit') === '1' } catch { return false } }

function Auth({ onDone }) {
  const [mode, setMode] = useState('login')
  const [username, setUsername] = useState(() => store.get('bs-ql-username') || '')
  const [remember, setRemember] = useState(rememberOn)
  const [users, setUsers] = useState(() => { const a = savedUsers(); const last = (store.get('bs-ql-username') || '').toLowerCase(); return last && !a.includes(last) ? [last, ...a] : a })
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    try {
      if (mode === 'login') {
        await q(sb.auth.signInWithPassword({ email: emailOf(username), password }))
        store.set('bs-ql-remember', remember ? '1' : '0')
        store.set('bs-ql-username', username.trim())
        rememberUser(username)
        markThisVisit()
      } else {
        if (username.trim().length < 3) throw new Error('Tên đăng nhập cần tối thiểu 3 ký tự')
        if (!fullName.trim()) throw new Error('Vui lòng nhập họ tên')
        if (password.length < 6) throw new Error('Mật khẩu cần tối thiểu 6 ký tự')
        const data = await q(sb.auth.signUp({
          email: emailOf(username), password,
          options: { data: { username: username.trim().toLowerCase().split('@')[0], full_name: fullName.trim() } }
        }))
        if (!data.session) throw new Error('Máy chủ đang bật xác nhận email. Hãy tắt "Confirm email" trong Supabase (Authentication › Providers › Email).')
      }
      await onDone()
    } catch (err) {
      setMsg(err.message)
    } finally {
      setBusy(false)
    }
  }

  return html`<div class="auth"><form class="card col" onSubmit=${submit}>
    <div class="center"><span class="logo-fx" role="img" aria-label="MỸ PHẨM LOAN PHƯƠNG" style="width:200px;height:200px;margin:0 auto 8px"><img src="logo.webp" alt="" /><phao-hoa></phao-hoa></span>
      <div class="muted small">Quản lý bán hàng mỹ phẩm</div></div>
    ${mode === 'register' && html`<label class="f">Họ tên<input value=${fullName} onInput=${(e) => setFullName(e.target.value)} /></label>`}
    <label class="f">Tên đăng nhập<input name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" value=${username} onInput=${(e) => setUsername(e.target.value)} /></label>
    ${mode === 'login' && users.length > 0 && html`<div class="chips" style="margin-top:-4px">
      ${users.map((u) => html`<span key=${u} class=${'chip' + (u === username.trim().toLowerCase() ? ' on' : '')} style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"
        onClick=${() => { setUsername(u); setPassword(''); setMsg(null); setTimeout(() => document.querySelector('.auth input[name=password]')?.focus(), 0) }}>👤 ${u}
        <b title="Bỏ khỏi danh sách" style="opacity:.55;padding:0 2px" onClick=${(e) => { e.stopPropagation(); const a = users.filter((x) => x !== u); setUsers(a); setSavedUsers(a); if ((store.get('bs-ql-username') || '').toLowerCase() === u) store.set('bs-ql-username', '') }}>×</b></span>`)}
    </div>`}
    <label class="f">Mật khẩu<input name="password" type="password" autocomplete=${mode === 'login' ? 'current-password' : 'new-password'} value=${password} onInput=${(e) => setPassword(e.target.value)} /></label>
    ${mode === 'login' && html`<label class="row small" style="gap:8px;align-items:center;cursor:pointer">
      <input type="checkbox" style="width:18px;height:18px" checked=${remember} onChange=${(e) => setRemember(e.target.checked)} />
      <span>Ghi nhớ đăng nhập <span class="muted">(lần sau mở web tự vào)</span></span></label>`}
    ${msg && html`<div class="bad small">${msg}</div>`}
    <button class="big" disabled=${busy}>${busy ? 'Đang xử lý...' : mode === 'login' ? 'Đăng nhập' : 'Đăng ký'}</button>
    <button type="button" class="ghost" onClick=${() => { setMode(mode === 'login' ? 'register' : 'login'); setMsg(null) }}>
      ${mode === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Đã có tài khoản? Đăng nhập'}</button>
    <div class="muted small center">Người đăng ký đầu tiên là quản trị viên. Người sau cần quản trị viên duyệt.</div>
  </form></div>`
}

function Pending({ user }) {
  return html`<div class="auth"><div class="card col center">
    <div style="font-size:42px">⏳</div>
    <h2>Tài khoản đang chờ duyệt</h2>
    <div class="muted">Tài khoản <b>${user?.username}</b> cần quản trị viên kích hoạt (mục Nhân viên).</div>
    <button onClick=${() => location.reload()}>Kiểm tra lại</button>
    <button class="ghost" onClick=${async () => { await signOutHere(); location.reload() }}>Đăng xuất</button>
  </div></div>`
}

// ---------- Cài như ứng dụng (PWA): mở từ màn hình chính thì tràn toàn màn hình, không thanh địa chỉ ----------
const isStandalone = () => (typeof matchMedia === 'function' && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches)) || navigator.standalone === true
let installEvt = null
const installListeners = new Set()
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; installListeners.forEach((fn) => fn()) })
window.addEventListener('appinstalled', () => { installEvt = null; installListeners.forEach((fn) => fn()) })
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* trình duyệt không hỗ trợ: vẫn dùng bình thường */ })
// Web vừa có bản mới (xem sw.js): vừa mở mà chưa bấm gì thì tự tải lại, đang dùng dở thì chỉ báo
let touched = false
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { touched = true }, { once: true, capture: true, passive: true })
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type !== 'ban-moi') return
  let last = 0
  try { last = Number(sessionStorage.getItem('lp_tai_lai')) || 0 } catch { /* bỏ qua */ }
  if (!touched && performance.now() < 20000 && Date.now() - last > 60000) {      // không tự tải lại liên tục
    try { sessionStorage.setItem('lp_tai_lai', String(Date.now())) } catch { return }
    location.reload()
  }
  else toast('Web có bản mới. Đóng rồi mở lại khi rảnh để cập nhật.')
})

function InstallButton() {
  const [, force] = useState(0)
  useEffect(() => { const fn = () => force((n) => n + 1); installListeners.add(fn); return () => installListeners.delete(fn) }, [])
  if (isStandalone()) return null
  async function install() {
    if (installEvt) { const e = installEvt; installEvt = null; e.prompt(); try { await e.userChoice } catch { /* bỏ qua */ } force((n) => n + 1); return }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
    const samsung = /SamsungBrowser/i.test(navigator.userAgent)
    toast(ios ? 'iPhone: mở bằng Safari › bấm Chia sẻ (ô vuông mũi tên lên) › "Thêm vào MH chính", rồi mở từ biểu tượng LP Quản lý.'
      : samsung ? 'Samsung Internet: bấm ☰ (góc dưới) › "Thêm trang vào" › "Màn hình chính", rồi mở từ biểu tượng LP Quản lý.'
        : 'Chrome: bấm ⋮ (góc trên) › "Cài đặt ứng dụng" hoặc "Thêm vào màn hình chính", rồi mở từ biểu tượng LP Quản lý.')
  }
  return html`<button class="ghost sm install-btn" title="Cài như ứng dụng: mở toàn màn hình, không thanh địa chỉ" onClick=${install}>📲 Cài app</button>`
}

// Giao diện web quản lý (mỗi máy tự chọn): 'co-dien' (mặc định) hoặc 'kinh' (Kính hồng, xem kinh.css)
const UI_KEY = 'ql-giao-dien'
const readUi = () => { try { return localStorage.getItem(UI_KEY) === 'kinh' ? 'kinh' : 'co-dien' } catch { return 'co-dien' } }
function applyUi(v) {
  if (v === 'kinh') document.documentElement.dataset.ui = 'kinh'; else delete document.documentElement.dataset.ui
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', v === 'kinh' ? '#fdeef4' : '#faf6f8')
}
applyUi(readUi())
function UiPick() {
  const [ui, setUi] = useState(readUi)
  const next = ui === 'kinh' ? 'co-dien' : 'kinh'
  const go = () => { try { localStorage.setItem(UI_KEY, next) } catch { /* bỏ qua */ } applyUi(next); setUi(next); toast(next === 'kinh' ? 'Đã đổi sang giao diện Kính hồng' : 'Đã đổi về giao diện Cổ điển') }
  return html`<button class="ghost sm ui-pick" title="Đổi giao diện trên máy này" onClick=${go}>🎨 Giao diện: ${ui === 'kinh' ? 'Kính hồng' : 'Cổ điển'}</button>`
}
// Gò viền phát sáng của thanh dưới (giao diện Kính hồng): vẽ một lần quanh tâm 1000, CSS trượt nó tới mục đang chọn
const BUMP = 'L 954 61.5 C 964 61.5 969 44 972 32.5 C 974.4 23 980 6 1000 6 C 1020 6 1025.6 23 1028 32.5 C 1031 44 1036 61.5 1046 61.5'
const MnBump = ({ i, n }) => html`<span class="mn-bump" aria-hidden="true" style=${'--i:' + i + ';--n:' + n}><svg viewBox="0 0 2000 64">
  <defs><linearGradient id="mn-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16" /><stop offset=".55" stop-color="#bff5ec" stop-opacity=".07" /><stop offset="1" stop-color="#5eead4" stop-opacity="0" /></linearGradient></defs>
  <path d=${'M 954 61.5 ' + BUMP + ' Z'} fill="url(#mn-fill)" />
  <path d=${'M 0 61.5 ' + BUMP + ' L 2000 61.5'} fill="none" stroke="#6eebd6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
</svg></span>`

function Layout() {
  const hash = useHash()
  const [page, ...params] = hash.split('/')
  // #/pos/scan (nút quét mã) và #/pos dùng CHUNG một trang Bán hàng: đổi qua lại không tạo lại trang, nên hàng vừa quét vào đúng giỏ
  const [moreOpen, setMoreOpen] = useState(false)
  // Đang mở "Tất cả chức năng" mà bấm sang mục khác ở thanh dưới (Bán hàng, Sản phẩm…): tự đóng menu, khỏi phải bấm Đóng
  useEffect(() => { setMoreOpen(false) }, [hash])
  // r[3]: false = mọi nhân viên, true = chỉ quản trị viên, chuỗi = cần quyền đó
  const routes = ROUTES.filter((r) => !r[3] || (r[3] === true ? isAdmin() : can(r[3])))
  const route = routes.find((r) => r[0] === page) || routes[0]
  const Page = route[4]
  // Thanh dưới trên điện thoại: Bán hàng, Đơn hàng, Xuất HĐ, Sản phẩm (+ Thêm). Khách hàng và các mục khác nằm trong "Thêm".
  const mobileRoutes = ['pos', 'orders', 'kiotviet-transfer-orders', 'products'].map((key) => routes.find((r) => r[0] === key)).filter(Boolean)
  const chatUnread = useChatUnread()
  useEffect(() => { startChatWatch(); syncStaffPush(); if (isAdmin()) startAutoBackup(); setTimeout(() => { try { window.requestIdleCallback ? window.requestIdleCallback(preloadPages) : preloadPages() } catch { /* bỏ qua */ } }, 1500) }, [])
  if (page === 'man-hinh-khach') return html`<${CustomerDisplay} params=${params} />`
  const dot = (r) => r[0] === 'chat' && chatUnread > 0 ? html`<b class="nav-badge">${chatUnread}</b>` : null
  const signOut = async () => { await dropStaffPush(); await signOutHere(); location.hash = ''; location.reload() }
  return html`<div class="layout">
    <aside class="side">
      <div class="brand"><span class="logo logo-fx"><img src="logo-nho.png" alt="" /><phao-hoa nho></phao-hoa></span><div class="brand-copy">
        <div class="brand-name">${app.settings.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG'}</div>
        <div class="brand-version">Phiên bản v${APP_VERSION}</div>
      </div></div>
      <nav class="nav">${routes.map((r) => html`<a href=${'#/' + r[0]} class=${r === route ? 'active' : ''}><span>${r[2]}</span>${r[1]}${dot(r)}</a>`)}</nav>
      <div class="me">
        <div class="row"><div class="thumb" style="width:34px;height:34px;aspect-ratio:auto;font-size:13px;border-radius:50%">${initials(app.user.full_name)}</div>
          <div><div class="bold">${app.user.full_name}</div><div class="muted small">${app.user.role === 'ADMIN' ? 'Quản trị' : 'Nhân viên'}</div></div></div>
        <button class="ghost sm" style="margin-top:10px;width:100%" onClick=${signOut}>Đăng xuất</button>
        <${UiPick} />
      </div>
    </aside>
    <header class="mobile-top"><div class="mobile-brand"><span class="logo logo-fx"><img src="logo-nho.png" alt="" /><phao-hoa nho></phao-hoa></span><div><div class="bold">${app.settings.store_info?.name || 'MỸ PHẨM LOAN PHƯƠNG'}</div><div class="small muted">${app.user.full_name}</div></div></div><div class="row" style="gap:6px;flex-wrap:nowrap"><a class="mobile-chat" href="#/chat" aria-label="Tin nhắn khách">💬${chatUnread > 0 && html`<b class="nav-badge">${chatUnread}</b>`}</a><${InstallButton} /><button class="ghost sm" onClick=${signOut}>Thoát</button></div></header>
    <${AutoBackupBar} />
    <main class="main"><${Page} key=${hash === 'pos/scan' ? 'pos' : page === 'chat' ? 'chat' : hash} params=${params} /></main>
    <button class="mobile-scan-fab" aria-label="Quét mã để bán hàng nhanh" title="Quét mã để bán hàng nhanh" onClick=${() => { if (location.hash !== '#/pos/scan') location.hash = '#/pos/scan' }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M7 9v6m3-6v6m3-6v6m3-6v6" /></svg>
    </button>
    <nav class="mobile-nav" aria-label="Điều hướng chính">
      <${MnBump} n=${mobileRoutes.length + 1} i=${moreOpen || !mobileRoutes.some((r) => r[0] === page) ? mobileRoutes.length : mobileRoutes.findIndex((r) => r[0] === page)} />
      ${mobileRoutes.map((r) => html`<a href=${'#/' + r[0]} class=${page === r[0] ? 'active' : ''} aria-current=${page === r[0] ? 'page' : null} onClick=${() => setMoreOpen(false)}>
        <span class="mobile-icon">${r[2]}</span><span>${r[0] === 'customers' ? 'Khách' : r[1]}</span></a>`)}
      <button class=${'mobile-more-button' + (moreOpen || !mobileRoutes.some((r) => r[0] === page) ? ' active' : '')} aria-expanded=${moreOpen} onClick=${() => setMoreOpen((x) => !x)}><span class="mobile-icon">☰</span><span>Thêm</span></button>
    </nav>
    ${moreOpen && html`<div class="mobile-menu-shade" onClick=${() => setMoreOpen(false)}>
      <div class="mobile-menu" onClick=${(e) => e.stopPropagation()}>
        <div class="row"><b class="grow">Tất cả chức năng</b><button class="ghost sm" onClick=${() => setMoreOpen(false)}>Đóng</button></div>
        <${UiPick} />
        <div class="mobile-menu-grid">${routes.map((r) => html`<a href=${'#/' + r[0]} class=${page === r[0] ? 'active' : ''} onClick=${() => setMoreOpen(false)}><span>${r[2]}</span><small>${r[1]}</small>${dot(r)}</a>`)}</div>
      </div>
    </div>`}
  </div>`
}

function App() {
  const [state, setState] = useState('loading')

  async function boot() {
    const { data } = await sb.auth.getSession()
    if (!data.session) { setState(hasSavedSession() ? 'offline' : 'auth'); return }     // còn phiên nhưng chưa gia hạn được (mất mạng): chờ, không bắt đăng nhập lại
    // Không chọn "Ghi nhớ đăng nhập" và đây là lần mở trình duyệt mới -> đăng xuất máy này, hỏi lại
    if (!rememberOn() && !isSameVisit()) { await dropStaffPush(); await signOutHere(); setState('auth'); return }
    markThisVisit()
    const loadMe = () => q(sb.from('users').select('*').eq('auth_id', data.session.user.id))
    const settings = loadSettings().then(() => true, () => false)      // tải cùng lúc cho nhanh
    const rows = await loadMe().catch(async (e) => {
      if (!/jwt/i.test(e.message || '')) throw e
      await sb.auth.refreshSession()                         // đồng hồ máy chạy chậm: tưởng phiên còn hạn -> gia hạn rồi thử lại
      return loadMe()
    })
    app.user = rows[0] || null
    if (!app.user) { setState('noprofile'); return }
    if (!app.user.active) { setState('pending'); return }
    if (!await settings) await loadSettings()
    setState('ready')
    watchSession()
  }

  // Phiên đăng nhập bị mất (hết hạn, đổi mật khẩu, bị đăng xuất ở nơi khác...): không để trang tiếp tục
  // hiện như đang đăng nhập trong khi máy chủ đã coi là khách vô danh -> báo và đưa về màn hình đăng nhập
  function sessionLost() {
    if (app.sessionLost) return
    app.sessionLost = true
    toast('Phiên đăng nhập đã hết hoặc bị đăng xuất ở nơi khác. Vui lòng đăng nhập lại.', true)
    setTimeout(async () => { await dropStaffPush(); await signOutHere(); location.reload() }, 2500)
  }
  async function checkSession() {
    if (!app.user || app.sessionLost) return
    try {
      const { error } = await sb.auth.getUser()            // hỏi máy chủ, không chỉ xem bộ nhớ trình duyệt
      if (!error) return
      if (!hasSavedSession()) { sessionLost(); return }
      // Máy chủ chê phiên: thử gia hạn trước. Gia hạn không được vì phiên hỏng thật thì thư viện xóa phiên; lỗi mạng thì giữ, lần sau kiểm tra lại
      if (error.status === 401 || error.status === 403) { await sb.auth.refreshSession(); if (!hasSavedSession()) sessionLost() }
    } catch { /* mất mạng: bỏ qua, kiểm tra lần sau */ }
  }
  function watchSession() {
    if (app.watching) return
    app.watching = true
    sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT' && app.user) sessionLost() })
    window.addEventListener('focus', checkSession)
    setInterval(checkSession, 5 * 60 * 1000)
  }

  useEffect(() => {
    if (SUPABASE_URL.includes('YOUR-PROJECT')) { setState('config'); return }
    start()
    const t = setTimeout(() => setState((s) => (s === 'loading' && hasSavedSession() ? 'offline' : s)), 6000)   // thư viện tự thử lại tới 30 giây: báo sớm cho khỏi tưởng treo
    return () => clearTimeout(t)
  }, [])
  async function start() {
    if (app.booting) return
    app.booting = true
    try { app.bootError = ''; await boot() }
    catch (e) { app.bootError = e.message; if (hasSavedSession()) setState('offline'); else { toast(e.message, true); setState('auth') } }
    finally { app.booting = false }
  }
  // Chưa nối được máy chủ lúc mở trang: tự thử lại, có mạng là vào thẳng
  useEffect(() => {
    if (state !== 'offline') return
    const t = setInterval(start, 5000)
    window.addEventListener('online', start)
    return () => { clearInterval(t); window.removeEventListener('online', start) }
  }, [state])

  if (state === 'loading') return html`<div class="boot">Đang tải...</div>`
  if (state === 'config') return html`<div class="auth"><div class="card col"><h2>Chưa cấu hình máy chủ</h2>
    <div>Mở file <b>config.js</b>, điền <b>SUPABASE_URL</b> và <b>SUPABASE_ANON_KEY</b> (Supabase › Project Settings › API) rồi tải lại trang.</div></div></div>`
  if (state === 'offline') return html`<div class="auth"><div class="card col"><h2>Đang kết nối lại…</h2>
    <div class="muted">Chưa nối được máy chủ. Bạn vẫn đang đăng nhập, có mạng là trang tự vào.</div>
    ${app.bootError && html`<div class="muted small">${app.bootError}</div>`}
    <button onClick=${start}>Thử lại ngay</button>
    <button class="ghost" onClick=${async () => { await signOutHere(); location.reload() }}>Đăng nhập tài khoản khác</button></div></div>`
  if (state === 'auth') return html`<${Auth} onDone=${boot} />`
  if (state === 'pending') return html`<${Pending} user=${app.user} />`
  if (state === 'noprofile') return html`<div class="auth"><div class="card col"><h2>Không tìm thấy hồ sơ tài khoản</h2>
    <div class="muted">Hãy kiểm tra đã chạy file <b>server/schema.sql</b> trên Supabase trước khi đăng ký.</div>
    <button class="ghost" onClick=${async () => { await signOutHere(); location.reload() }}>Đăng xuất</button></div></div>`
  return html`<${Layout} />`
}

render(html`<${App} />`, document.getElementById('app'))
