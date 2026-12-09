// Sao lưu tự động vào một thư mục trên máy tính (VD E:\beautystore-gpt\sao luu).
// - Chọn thư mục một lần (Chrome / Edge trên máy tính). Trình duyệt nhớ thư mục; quyền ghi có thể phải bấm "Cho phép" lại sau khi mở lại trình duyệt
//   (Chrome có lựa chọn "Cho phép mỗi lần truy cập" để khỏi hỏi lại).
// - Lịch: mỗi ngày vào giờ đã chọn, hoặc mỗi N giờ. Chỉ chạy khi web quản lý đang mở (tab nào cũng được) và người đăng nhập là quản trị viên.
//   Lỡ giờ (máy tắt, web đóng) thì lần mở web tiếp theo sẽ sao lưu bù ngay.
// - Cài đặt lịch lưu trên máy tính này (mỗi máy một lịch riêng).
import { html, useState, useEffect, toast, fmtDateTime, isAdmin, DAY } from './lib.js'

const CFG_KEY = 'bs-ql-autobackup'
const LAST_KEY = 'bs-ql-autobackup-last'        // lần sao lưu tự động thành công gần nhất (ms)
const TRY_KEY = 'bs-ql-autobackup-try'          // lần thử gần nhất (để lỗi thì 15 phút sau mới thử lại)
export const AUTO_PREFIX = 'beautystore-tudong'
const RETRY = 15 * 60000

export const folderSupported = () => typeof window.showDirectoryPicker === 'function'

const ls = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* bỏ qua */ } },
}
export const DEFAULT_CFG = { on: false, mode: 'daily', time: '21:00', hours: 6, keep: 30 }
export function getCfg() { try { return { ...DEFAULT_CFG, ...JSON.parse(ls.get(CFG_KEY) || '{}') } } catch { return { ...DEFAULT_CFG } } }
export function setCfg(c) { ls.set(CFG_KEY, JSON.stringify(c)); tick() }
export const lastAuto = () => Number(ls.get(LAST_KEY)) || 0

// ---------- Lưu thư mục đã chọn (IndexedDB giữ được "tay cầm" thư mục) ----------
function idb() {
  return new Promise((ok, bad) => {
    const r = indexedDB.open('bs-ql-backup', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error)
  })
}
async function idbDo(mode, fn) {
  const db = await idb()
  return new Promise((ok, bad) => {
    const tx = db.transaction('kv', mode), req = fn(tx.objectStore('kv'))
    tx.oncomplete = () => { db.close(); ok(req?.result) }; tx.onerror = () => { db.close(); bad(tx.error) }
  })
}
let dirCache
export async function getDir() {
  if (dirCache !== undefined) return dirCache
  try { dirCache = (await idbDo('readonly', (s) => s.get('dir'))) || null } catch { dirCache = null }
  return dirCache
}
export async function pickDir() {
  const h = await window.showDirectoryPicker({ id: 'bs-sao-luu', mode: 'readwrite', startIn: 'documents' })
  await idbDo('readwrite', (s) => s.put(h, 'dir'))
  dirCache = h; emit()
  return h
}
export async function forgetDir() { await idbDo('readwrite', (s) => s.delete('dir')); dirCache = null; emit() }
export async function dirPermission(ask = false) {
  const h = await getDir()
  if (!h) return 'none'
  const o = { mode: 'readwrite' }
  let p = await h.queryPermission(o)
  if (p === 'prompt' && ask) p = await h.requestPermission(o)      // cần đang trong lần bấm của người dùng
  return p
}

/** Ghi file vào thư mục đã chọn. Trả về false nếu chưa chọn thư mục hoặc chưa có quyền */
export async function saveToDir(blob, name, ask = false) {
  if (!folderSupported() || (await dirPermission(ask)) !== 'granted') return false
  const h = await getDir()
  const f = await h.getFileHandle(name, { create: true })
  const w = await f.createWritable()
  await w.write(blob); await w.close()
  return true
}

/** Chỉ giữ N bản tự động mới nhất (chỉ đụng tới file "beautystore-tudong-..."; bản sao lưu bấm tay giữ nguyên) */
async function prune(keep) {
  if (!(keep > 0)) return
  const h = await getDir(), names = []
  for await (const [n, e] of h.entries()) if (e.kind === 'file' && n.startsWith(AUTO_PREFIX + '-')) names.push(n)
  names.sort().reverse()                          // tên có ngày giờ yyyymmdd-hhmm nên sắp theo tên là theo thời gian
  for (const n of names.slice(keep)) await h.removeEntry(n).catch(() => {})
}

// ---------- Trạng thái + lịch ----------
export const state = { running: false, text: '', needPermission: false, error: '', lastName: '' }
const subs = new Set()
function emit() { subs.forEach((f) => f()) }
export function useAuto() {
  const [, set] = useState(0)
  useEffect(() => { const f = () => set((x) => x + 1); subs.add(f); return () => subs.delete(f) }, [])
  return state
}

/** Lần đến hạn gần nhất (ms) theo lịch; sao lưu nếu lần thành công trước đó cũ hơn mốc này */
export function dueAt(cfg = getCfg(), now = Date.now()) {
  if (cfg.mode === 'hours') return lastAuto() + Math.max(1, Number(cfg.hours) || 6) * 3600000
  const [hh, mm] = String(cfg.time || '21:00').split(':').map(Number)
  const d = new Date(now); d.setHours(hh || 0, mm || 0, 0, 0)
  let slot = d.getTime()
  if (slot > now) slot -= DAY
  return lastAuto() < slot ? slot : slot + DAY
}
export function nextRun(cfg = getCfg()) { const t = dueAt(cfg); return Math.max(t, Date.now()) }

let exporter = null      // gán từ backup.js (tránh import vòng)
export function setExporter(fn) { exporter = fn }

export async function runAuto(ask = false) {
  if (state.running || !exporter) return
  const cfg = getCfg()
  state.running = true; state.error = ''; state.text = 'Đang sao lưu tự động...'; emit()
  ls.set(TRY_KEY, String(Date.now()))
  try {
    if ((await dirPermission(ask)) !== 'granted') { state.needPermission = true; return }
    state.needPermission = false
    const r = await exporter(AUTO_PREFIX, (t) => { state.text = t; emit() }, { folderOnly: true })
    ls.set(LAST_KEY, String(Date.now()))
    state.lastName = r.name
    await prune(Number(cfg.keep) || 0)
  } catch (e) {
    state.error = e?.message || String(e)
    console.warn('Sao lưu tự động lỗi', e)
  } finally { state.running = false; state.text = ''; emit() }
}

function isDue() {
  const cfg = getCfg()
  if (!cfg.on || !isAdmin() || !folderSupported()) return false
  if (Date.now() - (Number(ls.get(TRY_KEY)) || 0) < RETRY && state.error) return false
  return Date.now() >= dueAt(cfg)
}

async function tick() {
  if (!isDue() || state.running) return
  if (!(await getDir())) return
  if ((await dirPermission()) !== 'granted') { if (!state.needPermission) { state.needPermission = true; emit() } return }
  // Nhiều tab cùng mở: chỉ một tab sao lưu
  const go = async () => { if (isDue()) await runAuto() }
  if (navigator.locks) await navigator.locks.request('bs-ql-autobackup', { ifAvailable: true }, (lock) => lock && go())
  else await go()
}

let started = false
export function startAutoBackup() {
  if (started) return
  started = true
  setTimeout(tick, 8000)                 // để web tải xong dữ liệu trước
  setInterval(tick, 60000)
}

/** Thanh nhắc khi đến giờ sao lưu mà trình duyệt cần bấm "Cho phép" lại */
export function AutoBackupBar() {
  const st = useAuto()
  if (!st.needPermission || !getCfg().on) return null
  return html`<div class="autobackup-bar">
    <span>💾 Đến giờ sao lưu tự động. Trình duyệt cần bạn cho phép ghi vào thư mục sao lưu.</span>
    <button class="sm" disabled=${st.running} onClick=${() => runAuto(true).then(() => { if (!state.needPermission && !state.error) toast('Đã sao lưu tự động') })}>Cho phép & sao lưu</button>
  </div>`
}

export const fmtNext = (cfg) => fmtDateTime(nextRun(cfg))
