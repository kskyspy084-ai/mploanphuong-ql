import { html, useState, useEffect, useRef, useAsync, sb, allRows, q, vnd, fmtDateTime, fmtDate, rangeOf, fromInputDate, toInputDate, DAY, RANGES, num, can, Loading, Modal, Chips, rpc, toast, app, saveSetting } from '../lib.js'
import { XlsxSheet } from '../xlsx.js'

const PAGE = 100
const STATION_KEY = 'bs-xuathd-station'          // máy tính này tự xuất các HĐ gửi từ điện thoại
const STATION_POLL_MS = 30000

/** Hỏi tiện ích Chrome (qua beautystore.js). Không có tiện ích -> null sau 1,8 giây */
function extRequest(type, payload = {}) {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID()
    const timer = setTimeout(() => { window.removeEventListener('message', receive); resolve(null) }, 1800)
    const receive = (event) => {
      if (event.source !== window || event.origin !== location.origin || event.data?.requestId !== requestId) return
      if (event.data.type !== `${type}_RESULT`) return
      clearTimeout(timer); window.removeEventListener('message', receive); resolve(event.data)
    }
    window.addEventListener('message', receive)
    window.postMessage({ type, requestId, ...payload }, location.origin)
  })
}
const AUTO_KEY = 'kiotviet_auto_transfer'
const parseAuto = (v) => { try { const o = typeof v === 'string' ? JSON.parse(v) : v; return { on: !!o?.on, since: Number(o?.since) || 0, by: o?.by || '' } } catch { return { on: false } } }
const STATUS_TEXT = { READY: 'Chưa chuyển', REQUESTED: 'Chờ máy tính xuất', QUEUED: 'Chờ tạo trên KiotViet', DONE: 'Đã chuyển' }
const STALL_MS = 8 * 60000                        // phiên không tiến lên quá 8 phút = treo
const OFFLINE_MS = 3 * 60000                      // máy trạm báo mỗi phút; quá 3 phút không báo = mất liên lạc
const ago = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'vừa xong' : m < 60 ? `${m} phút trước` : m < 1440 ? `${Math.floor(m / 60)} giờ ${m % 60} phút trước` : `${Math.floor(m / 1440)} ngày trước` }
const lsGet = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* bỏ qua */ } }

/** Read-only snapshots of BeautyStore's completed bank-transfer sales. */
export function KiotVietTransferOrders() {
  const [range, setRange] = useState('all')
  const [help, setHelp] = useState(false)                  // điện thoại: phần hướng dẫn mặc định thu gọn
  const [fromDate, setFromDate] = useState(toInputDate(Date.now()))
  const [toDate, setToDate] = useState(toInputDate(Date.now()))
  const [term, setTerm] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [selected, setSelected] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [archiving, setArchiving] = useState(false)
  const [archiveMessage, setArchiveMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const [selectedIds, setSelectedIds] = useState([])
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [queueingSelected, setQueueingSelected] = useState(false)
  const [selectionMessage, setSelectionMessage] = useState('')
  useEffect(() => { setSelectedIds([]); setSelectionMessage('') }, [range, fromDate, toDate, term])
  useEffect(() => {
    const receiveResult = async (event) => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'BSTORE_KV_RESULT') return
      const result = event.data.result
      try {
        await rpc('record_kiotviet_transfer_result', { p_source_order_id: result.id, p_invoice_code: result.kvInvoiceCode || '' })
        window.postMessage({ type: 'BSTORE_KV_ACK', orderId: result.id }, location.origin)   // tiện ích xóa khỏi danh sách chờ ghi
        setSelectionMessage(`Đã ghi nhận hóa đơn ${result.code} hoàn thành trên KiotViet${result.kvInvoiceCode ? ' (' + result.kvInvoiceCode + ')' : ''}.`)
        setRefreshKey((v) => v + 1)
      } catch (e) { setSelectionMessage(`Không ghi được nhật ký cho ${result.code}: ${e.message || 'lỗi kết nối'}. Tiện ích sẽ gửi lại lần sau khi mở trang này.`) }
    }
    // Tiện ích báo lỗi khi tạo hóa đơn trên KiotViet -> ghi lý do lên máy chủ (điện thoại xem được)
    const receiveError = async (event) => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'BSTORE_KV_ERROR') return
      const r = event.data.result || {}
      try {
        await rpc('note_kiotviet_transfer_error', { p_source_order_id: r.id, p_error: String(r.error || '') })
        window.postMessage({ type: 'BSTORE_KV_ERROR_ACK', orderId: r.id }, location.origin)
        setSelectionMessage(`Hóa đơn ${r.code || ''} chưa chuyển được: ${r.error || ''}`)
        setRefreshKey((v) => v + 1)
      } catch { /* máy chủ chưa cập nhật hàm: bỏ qua */ }
    }
    // Tiện ích báo KiotViet có thể đã đổi giao diện (hoặc đã ổn lại) -> ghi lên máy chủ để mọi máy thấy
    const receiveHealth = async (event) => {
      if (event.source !== window || event.origin !== location.origin || event.data?.type !== 'BSTORE_KV_HEALTH') return
      const h = event.data.health || {}
      setUiHealth({ level: h.level, problems: h.problems || [], minor: h.minor || [], notice: h.notice || '', ext_version: h.version || '', checked_at: h.at })
      try { await rpc('note_kiotviet_ui_health', { p: h }) } catch { /* máy chủ chưa chạy kiotviet_canh_bao_giao_dien.sql: chỉ hiện trên máy này */ }
    }
    window.addEventListener('message', receiveResult)
    window.addEventListener('message', receiveError)
    window.addEventListener('message', receiveHealth)
    // Kết quả đã thanh toán trên KiotViet lúc trang này đang đóng: xin tiện ích gửi lại
    const t = setTimeout(() => window.postMessage({ type: 'BSTORE_KV_REQUEST_RESULTS' }, location.origin), 800)
    // Máy này có tiện ích Chrome không (điện thoại: không có -> nút chuyển thành "gửi máy tính xuất")
    extRequest('BSTORE_KV_PREFLIGHT', { quiet: true }).then((r) => setHasExt(!!r))
    return () => { clearTimeout(t); window.removeEventListener('message', receiveResult); window.removeEventListener('message', receiveError); window.removeEventListener('message', receiveHealth) }
  }, [])
  // Cảnh báo KiotViet đổi giao diện (tiện ích trên máy tính ở shop ghi lên máy chủ)
  const [uiHealth, setUiHealth] = useState(null)
  useEffect(() => {
    let alive = true
    sb.from('kiotviet_ui_health').select('*').eq('id', 1).maybeSingle()
      .then(({ data }) => { if (alive && data) setUiHealth((cur) => (cur && (cur.checked_at || 0) > (data.checked_at || 0) ? cur : data)) }, () => {})
    return () => { alive = false }
  }, [refreshKey])
  // Tự động chuyển sang KiotViet (store_settings.kiotviet_auto_transfer = { on, since, by }): bật thì máy trạm tự nhận cả
  // hóa đơn "Chưa chuyển" vào Xuất HĐ từ lúc bật (không cần bấm nút); tắt thì chờ người tích chọn và bấm Chuyển.
  const [auto, setAuto] = useState(null)                     // null: đang tải
  const [autoSaving, setAutoSaving] = useState(false)
  const autoRef = useRef(null); autoRef.current = auto
  useEffect(() => {
    let alive = true
    sb.from('store_settings').select('value').eq('key', AUTO_KEY).maybeSingle()
      .then(({ data }) => { if (alive) setAuto(parseAuto(data?.value)) }, () => { if (alive) setAuto({ on: false }) })
    return () => { alive = false }
  }, [refreshKey])
  async function toggleAuto(on) {
    if (on && !confirm('Bật tự động chuyển hóa đơn sang KiotViet?\n\nTừ bây giờ, hóa đơn vào mục Xuất HĐ sẽ được máy trạm tự chuyển sang KiotViet, không cần bấm nút.\nHóa đơn đã có trong Xuất HĐ từ trước vẫn chờ tích chọn và bấm Chuyển.')) return
    setAutoSaving(true)
    const value = on ? { on: true, since: Date.now(), by: app.user?.full_name || app.user?.username || '' } : { on: false, by: app.user?.full_name || app.user?.username || '' }
    try {
      await saveSetting(AUTO_KEY, value)
      setAuto(value)
      toast(on ? 'Đã bật tự động chuyển sang KiotViet' : 'Đã tắt tự động chuyển: hóa đơn chờ bấm nút Chuyển')
      if (on) window.postMessage({ type: 'BSTORE_KV_STATION_NUDGE' }, location.origin)
    } catch (e) { toast(e.message || 'Không lưu được cài đặt', true) }
    finally { setAutoSaving(false) }
  }
  // Tình hình các máy trạm (tiện ích 1.18.0+ báo mỗi phút vào kiotviet_stations): đang xuất, lỗi, treo; ra lệnh hủy phiên
  const [stations, setStations] = useState(null)             // null: chưa tải / máy chủ chưa chạy SQL theo dõi
  const [nowTick, setNowTick] = useState(Date.now())
  useEffect(() => {
    let alive = true
    const load = () => sb.from('kiotviet_stations').select('*').order('reported_at', { ascending: false })
      .then(({ data, error }) => { if (alive) setStations(error ? null : (data || []).filter((s) => s.reported_at && Date.now() - s.reported_at < 7 * DAY)) }, () => {})
    load()
    const id = setInterval(() => { setNowTick(Date.now()); load() }, 30000)
    const ch = sb.channel('xuathd-tram-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kiotviet_stations' }, () => load())
      .subscribe()
    return () => { alive = false; clearInterval(id); sb.removeChannel(ch) }
  }, [refreshKey])
  async function cancelStationSession(st) {
    if (!confirm(`Hủy phiên xuất HĐ đang chạy trên máy trạm "${st.name || 'máy trạm'}"?\n\n- Máy trạm nhận lệnh trong khoảng 1 phút, đóng cửa sổ KiotViet ngầm (bỏ giỏ hàng đang điền dở).\n- Hóa đơn đang xuất dở (${st.current_code || '?'}) sẽ ghi lỗi để bạn kiểm tra trên KiotViet đã thanh toán chưa: CHƯA thì bấm "Thử lại", RỒI thì đừng thử lại (sẽ trùng).\n- Các hóa đơn chưa tới lượt về "Chưa chuyển".`)) return
    try { await rpc('request_kiotviet_station_cancel', { p_auth_id: st.auth_id }); toast('Đã gửi lệnh hủy phiên. Máy trạm sẽ hủy trong khoảng 1 phút.'); setStations((list) => (list || []).map((x) => x.auth_id === st.auth_id ? { ...x, cancel_requested_at: Date.now(), cancel_done_at: null } : x)) }
    catch (e) { toast(e.message || 'Không gửi được lệnh hủy', true) }
  }
  const busyIds = new Set((stations || []).filter((s) => s.busy && nowTick - (s.reported_at || 0) < OFFLINE_MS).flatMap((s) => s.order_ids || []).map(Number))
  async function retryRows(ids) {
    const picked = rows.filter((o) => ids.includes(o.source_order_id) && o.status === 'COMPLETED' && o.kiotviet_status !== 'DONE' && (o.kiotviet_error || o.kiotviet_status === 'QUEUED'))
    if (!picked.length) { setSelectionMessage('Chỉ thử lại được hóa đơn đang lỗi hoặc đang kẹt ở "Chờ tạo trên KiotViet".'); return }
    const running = picked.filter((o) => busyIds.has(Number(o.source_order_id)))
    if (running.length) { setSelectionMessage(`Hóa đơn ${running.map((o) => o.code).join(', ')} đang nằm trong phiên máy trạm đang chạy. Bấm "Hủy phiên" ở khung Máy trạm trước rồi mới thử lại.`); return }
    if (!confirm(`Thử lại ${picked.length} hóa đơn (${picked.map((o) => o.code).slice(0, 5).join(', ')}${picked.length > 5 ? '…' : ''})?\n\nMáy trạm sẽ xuất lại sang KiotViet trong khoảng 1 phút.\nCHỈ thử lại khi đã kiểm tra trên KiotViet hóa đơn đó CHƯA được thanh toán, nếu không sẽ bị trùng.`)) return
    try {
      const count = await rpc('retry_kiotviet_transfer_copies', { p_source_order_ids: picked.map((o) => o.source_order_id) })
      setSelectionMessage(`Đã đưa ${num(count)} hóa đơn về "Chờ máy tính xuất". Máy trạm sẽ xuất lại trong khoảng 1 phút.`)
      window.postMessage({ type: 'BSTORE_KV_STATION_NUDGE' }, location.origin)
      setSelectedIds([]); setRefreshKey((v) => v + 1)
    } catch (e) { setSelectionMessage(e.message || 'Không thử lại được.') }
  }
  const [hasExt, setHasExt] = useState(null)               // null: đang kiểm tra
  const [station, setStation] = useState(() => lsGet(STATION_KEY) === '1')
  const [stationInfo, setStationInfo] = useState('')
  const [stationBusy, setStationBusy] = useState(false)       // tiện ích còn phiên cũ chưa xong
  const [stationLive, setStationLive] = useState(false)       // đang nhận lệnh tức thì (Realtime)
  const queueRowsRef = useRef(null)
  const [extStation, setExtStation] = useState(null)          // trạng thái "tự xuất nền" của tiện ích máy trạm (null: chưa biết)
  const extManaged = !!(extStation?.loggedIn && extStation?.enabled)   // tiện ích đang tự lo -> trang nhường, chỉ nhắc khi có HĐ mới
  const extManagedRef = useRef(false); extManagedRef.current = extManaged
  // Hỏi tiện ích: máy trạm đã đăng nhập & bật "tự xuất nền" chưa (để khỏi chạy trùng với vòng lặp trong trang)
  useEffect(() => {
    let alive = true
    const check = () => extRequest('BSTORE_KV_STATION_STATUS').then((r) => { if (alive) setExtStation(r && typeof r.loggedIn !== 'undefined' ? r : null) })
    check()
    const id = setInterval(check, 15000)
    return () => { alive = false; clearInterval(id) }
  }, [])
  // Máy trạm: mỗi 30 giây lấy HĐ điện thoại gửi (REQUESTED, chưa có lỗi) rồi chuyển sang tiện ích, tiện ích tự chạy
  useEffect(() => {
    if (!station || !hasExt || extManaged) { setStationInfo(''); return }   // tiện ích đang tự xuất nền -> trang không chạy vòng lặp (khỏi trùng)
    let alive = true, busy = false, again = false
    const tick = async () => {
      if (!alive || !queueRowsRef.current) return
      if (busy) { again = true; return }               // đang xử lý: làm thêm một lượt ngay sau khi xong
      busy = true
      const at = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
      try {
        const reqs = await q(sb.from('kiotviet_transfer_copies').select('*').eq('kiotviet_status', 'REQUESTED').eq('status', 'COMPLETED')
          .eq('kiotviet_error', '').order('kiotviet_requested_at', { ascending: true }).limit(20))
        // Đang bật tự động chuyển: nhận thêm hóa đơn "Chưa chuyển" vào Xuất HĐ từ lúc bật
        const a = autoRef.current
        if (a?.on && a.since && reqs.length < 20) {
          reqs.push(...await q(sb.from('kiotviet_transfer_copies').select('*').eq('kiotviet_status', 'READY').eq('status', 'COMPLETED')
            .eq('kiotviet_error', '').gte('copied_at', a.since).order('copied_at', { ascending: true }).limit(20 - reqs.length)))
        }
        if (!alive) return
        if (!reqs.length) { setStationBusy(false); setStationInfo(`Đang chờ hóa đơn${a?.on ? ' (tự động chuyển đang bật)' : ' từ điện thoại'}… (kiểm tra lúc ${at})`); return }
        const r = await queueRowsRef.current(reqs, true)
        if (r && r.busy !== undefined) { setStationBusy(true); setStationInfo(`${at}: có ${reqs.length} hóa đơn chờ, nhưng tiện ích còn phiên cũ chưa xong${r.busy ? ' – ' + r.busy.replace(/ Mở trang Bán hàng.*$/, '') : ''}. Bấm “Mở phiên đang dở” để xử lý (làm tiếp hoặc Hủy phiên). Sẽ tự thử lại.`) }
        else if (setStationBusy(false), r === 'noext') setStationInfo(`${at}: không thấy tiện ích Chrome trên máy này.`)
        else { setStationInfo(`${at}: đã nhận ${r} hóa đơn, đang xuất trên KiotViet…`); setRefreshKey((v) => v + 1) }
      } catch (e) { if (alive) setStationInfo(`${at}: lỗi khi nhận hóa đơn: ${e.message || 'không rõ'}`) }
      finally { busy = false; if (again && alive) { again = false; setTimeout(tick, 500) } }
    }
    tick()
    // Nhận lệnh tức thì (Supabase Realtime): điện thoại gửi -> máy chủ báo ngay; HĐ xong (DONE) -> nhận lượt kế tiếp ngay.
    // Vẫn giữ kiểm tra 30 giây phòng khi mất kết nối Realtime.
    const ch = sb.channel('xuathd-station-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kiotviet_transfer_copies' }, (p) => {
        const st = p.new?.kiotviet_status
        if (st === 'REQUESTED' || st === 'DONE' || st === 'READY') setTimeout(tick, 300)
      })
      .subscribe((status) => { if (alive) setStationLive(status === 'SUBSCRIBED') })
    const id = setInterval(tick, STATION_POLL_MS)
    return () => { alive = false; clearInterval(id); setStationLive(false); sb.removeChannel(ch) }
  }, [station, hasExt, extManaged])
  // Trạng thái hóa đơn đổi (điện thoại gửi, máy tính xuất xong, báo lỗi…) -> tải lại danh sách ngay (Realtime)
  useEffect(() => {
    let t = null
    const ch = sb.channel('xuathd-list-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'kiotviet_transfer_copies' }, (p) => {
        // Tiện ích đang tự xuất nền: thấy HĐ điện thoại vừa gửi -> nhắc tiện ích chạy ngay (gần như tức thì khi web mở)
        if (extManagedRef.current && (p.new?.kiotviet_status === 'REQUESTED' || (autoRef.current?.on && p.eventType === 'INSERT' && p.new?.kiotviet_status === 'READY')))
          window.postMessage({ type: 'BSTORE_KV_STATION_NUDGE' }, location.origin)
        clearTimeout(t); t = setTimeout(() => setRefreshKey((v) => v + 1), 800)
      })
      .subscribe()
    return () => { clearTimeout(t); sb.removeChannel(ch) }
  }, [])
  const { data, loading, error } = useAsync(async () => {
    const [from, to] = range === 'custom'
      ? [fromInputDate(fromDate), fromInputDate(toDate) + DAY - 1]
      : rangeOf(range)
    if (from == null || !toDate || from > to) throw new Error('Khoảng ngày không hợp lệ')
    const search = term.trim()
    // Chỉ tải MỘT TRANG (mới nhất trước). Hóa đơn đang chờ xử lý luôn là mới nhất
    // nên luôn nằm trong trang đầu -> luồng chọn/chuyển/đếm lỗi vẫn đủ. "Tải thêm" nâng limit.
    let query = sb.from('kiotviet_transfer_copies').select('*')
      .gte('created_at', from).lte('created_at', to).order('created_at', { ascending: false }).range(0, limit - 1)
    if (search) query = query.or(`code.ilike.%${search}%,customer_name.ilike.%${search}%,customer_phone.ilike.%${search}%`)
    return await q(query)
  }, [range, fromDate, toDate, term, refreshKey, limit])
  // Còn hóa đơn đang chờ máy tính / chờ tạo: tự tải lại mỗi 30 giây để thấy trạng thái mới (điện thoại theo dõi máy tính ở shop)
  useEffect(() => {
    if (!(data || []).some((o) => o.kiotviet_status === 'REQUESTED' || o.kiotviet_status === 'QUEUED')) return
    const id = setInterval(() => setRefreshKey((v) => v + 1), 30000)
    return () => clearInterval(id)
  }, [data])

  async function archiveRange() {
    const [from, to] = range === 'custom'
      ? [fromInputDate(fromDate), fromInputDate(toDate) + DAY - 1]
      : rangeOf(range)
    if (from == null || !toDate || from > to) { setArchiveMessage('Vui lòng chọn khoảng ngày hợp lệ.'); return }
    setArchiving(true); setArchiveMessage('')
    try {
      const count = await rpc('archive_kiotviet_transfer_copies', { p_from: from, p_to: to })
      setArchiveMessage(count ? `Đã tạo ${num(count)} bản sao lưu mới.` : 'Không có hóa đơn chuyển khoản mới cần sao lưu trong khoảng ngày này.')
      setRefreshKey((v) => v + 1)
    } catch (e) { setArchiveMessage(e.message || 'Không thể tạo bản sao lưu.') }
    finally { setArchiving(false) }
  }

  async function deleteSelectedCopies() {
    if (!selectedIds.length || !confirm(`Xóa ${selectedIds.length} bản sao đã chọn? Hóa đơn gốc không bị ảnh hưởng.`)) return
    setDeletingSelected(true); setSelectionMessage('')
    try {
      if (rows.some((o) => selectedIds.includes(o.source_order_id) && o.kiotviet_status === 'QUEUED')) throw new Error('Có bản sao đang chờ chuyển. Hãy dừng phiên trong tiện ích KiotViet trước khi xóa.')
      const count = await rpc('delete_kiotviet_transfer_copies', { p_source_order_ids: selectedIds })
      setSelectionMessage(`Đã xóa ${num(count)} bản sao đã chọn.`)
      setSelectedIds([]); setRefreshKey((v) => v + 1)
    } catch (e) { setSelectionMessage(e.message || 'Không thể xóa bản sao.') }
    finally { setDeletingSelected(false) }
  }

  async function unqueueSelected() {
    const picked = rows.filter((o) => selectedIds.includes(o.source_order_id) && (o.kiotviet_status === 'QUEUED' || o.kiotviet_status === 'REQUESTED'))
    const ids = picked.map((o) => o.source_order_id)
    if (!ids.length) return
    const onlyRequested = picked.every((o) => o.kiotviet_status === 'REQUESTED')
    if (!confirm(onlyRequested
      ? `Hủy yêu cầu xuất ${ids.length} hóa đơn (đưa về "chưa chuyển")?`
      : `Đưa ${ids.length} hóa đơn đang chờ về "chưa chuyển"? Chỉ làm khi phiên trong tiện ích đã hủy hoặc bị kẹt và hóa đơn CHƯA được thanh toán trên KiotViet.`)) return
    try {
      const count = await rpc('unqueue_kiotviet_transfer_copies', { p_source_order_ids: ids })
      setSelectionMessage(`Đã đưa ${num(count)} hóa đơn về "chưa chuyển". Có thể chọn và chuyển lại.`)
      setSelectedIds([]); setRefreshKey((v) => v + 1)
    } catch (e) { setSelectionMessage(e.message || 'Không thể đưa về chưa chuyển.') }
  }

  async function queueSelectedForKiotViet() {
    await queueOrders(selectedIds)
  }

  /** Phiên chuyển trong tiện ích bị kẹt (điền lỗi / chưa thanh toán) -> hủy để máy trạm nhận hóa đơn mới */
  async function cancelStuckSession() {
    if (!confirm('Hủy phiên chuyển đang kẹt trong tiện ích?\n\nNếu một phần hàng đã vào giỏ KiotViet, hãy XÓA GIỎ (hoặc mở hóa đơn mới bằng dấu + trên thanh hóa đơn KiotViet) trước khi chuyển lại, để tránh trùng hàng.\n\nHóa đơn đang kẹt vẫn ở "Chờ tạo trên KiotViet": chọn nó rồi bấm "Đưa về chưa chuyển" nếu muốn chuyển lại (đừng làm nếu nó ĐÃ được thanh toán trên KiotViet).')) return
    const r = await extRequest('BSTORE_KV_CLEAR_QUEUE')
    if (r?.ok) { setStationBusy(false); setSelectionMessage('Đã hủy phiên đang kẹt trong tiện ích. Máy trạm sẽ nhận hóa đơn chờ ở lượt kiểm tra kế tiếp.'); setRefreshKey((v) => v + 1) }
    else setSelectionMessage(r?.error || 'Không hủy được phiên trong tiện ích. Hãy mở trang Bán hàng KiotViet rồi bấm "Hủy phiên" trong khung tiện ích.')
  }

  /** Điện thoại / máy không có tiện ích: gửi yêu cầu, máy tính ở shop (bật "tự xuất") sẽ chuyển sang KiotViet */
  async function requestFromPhone(orderIds) {
    const ids = rows.filter((o) => orderIds.includes(o.source_order_id) && o.kiotviet_status === 'READY').map((o) => o.source_order_id)
    if (!ids.length) { setSelectionMessage('Chỉ gửi được hóa đơn "Chưa chuyển".'); return }
    if (!confirm(`Máy này không có tiện ích Chrome để chuyển sang KiotViet.\n\nGửi ${ids.length} hóa đơn cho máy tính ở shop tự xuất? (Máy tính cần đang bật, mở trang Xuất HĐ với "Máy này tự xuất HĐ" và đăng nhập KiotViet.)`)) return
    setQueueingSelected(true); setSelectionMessage('')
    try {
      const count = await rpc('request_kiotviet_transfer_copies', { p_source_order_ids: ids })
      setSelectionMessage(`Đã gửi ${num(count)} hóa đơn cho máy tính ở shop. Trạng thái "Chờ máy tính xuất" sẽ chuyển thành "Đã chuyển" khi máy tính làm xong (trang tự cập nhật).`)
      setSelectedIds([]); setRefreshKey((v) => v + 1)
    } catch (e) {
      setSelectionMessage(/request_kiotviet_transfer_copies|schema cache/i.test(e.message || '')
        ? 'Máy chủ chưa được cập nhật: chạy file server/xuat_hd_tu_dien_thoai.sql trên Supabase rồi thử lại.'
        : (e.message || 'Không gửi được yêu cầu.'))
    } finally { setQueueingSelected(false) }
  }

  async function queueOrders(orderIds) {
    if (!orderIds.length) return
    if (hasExt === false) return requestFromPhone(orderIds)
    const picked = rows.filter((o) => orderIds.includes(o.source_order_id))
    if (picked.length !== orderIds.length || picked.some((o) => o.kiotviet_status !== 'READY' && o.kiotviet_status !== 'REQUESTED')) {
      setSelectionMessage('Chỉ chuyển được bản sao "Chưa chuyển" hoặc "Chờ máy tính xuất". Bỏ chọn các hóa đơn đang chờ tạo hoặc đã chuyển.'); return
    }
    setQueueingSelected(true); setSelectionMessage('')
    try {
      const r = await queueRows(picked, false)
      if (r === 'noext') return requestFromPhone(orderIds)
      setSelectionMessage(`Đã gửi ${num(r)} hóa đơn sang tiện ích Chrome. Tiện ích sẽ điền từng hóa đơn trên KiotViet (tự thanh toán nếu bạn bật chế độ chạy tự động trong khung tiện ích).`)
      setSelectedIds([])
      setRefreshKey((v) => v + 1)
    } catch (e) { setSelectionMessage(e.message || 'Không thể chuẩn bị hóa đơn chuyển KiotViet.') }
    finally { setQueueingSelected(false) }
  }
  queueRowsRef.current = queueRows

  /**
   * Gửi các bản sao (dòng của bảng kiotviet_transfer_copies) sang tiện ích Chrome.
   * autoStart = true: máy trạm tự xuất -> tiện ích tự chạy (tự thanh toán nếu đã bật trong khung tiện ích).
   * Trả về số hóa đơn đã gửi, 'noext' nếu máy này không có tiện ích, 'busy' nếu tiện ích đang bận phiên khác.
   */
  async function queueRows(selectedRows, autoStart) {
    const ready = await extRequest('BSTORE_KV_PREFLIGHT', { quiet: !!autoStart })
    if (!ready) return 'noext'
    if (!ready.ready) {
      if (autoStart) return { busy: ready.error || '' }
      throw new Error((ready.error || 'Tiện ích Chrome chưa sẵn sàng.') + ' Chưa có hóa đơn nào được đưa vào hàng chờ.')
    }
    const productIds = [...new Set(selectedRows.flatMap((o) => (o.items || []).map((it) => Number(it.product_id)).filter(Boolean)))]
    const unitIds = [...new Set(selectedRows.flatMap((o) => (o.items || []).map((it) => Number(it.unit_id)).filter(Boolean)))]
    const fetchIds = async (table, columns, ids) => {
      const list = []
      for (let i = 0; i < ids.length; i += 400) list.push(...await q(sb.from(table).select(columns).in('id', ids.slice(i, i + 400))))
      return list
    }
    const [products, units] = await Promise.all([
      fetchIds('products', 'id,sku,barcode,name', productIds),
      fetchIds('product_units', 'id,product_id,sku,barcode,unit_name', unitIds)
    ])
    const productById = new Map(products.map((p) => [Number(p.id), p]))
    const unitById = new Map(units.map((u) => [Number(u.id), u]))
    const payload = selectedRows.map((o) => ({
      id: o.source_order_id, code: o.code, customerName: o.customer_name || 'Khách lẻ', customerPhone: o.customer_phone || '',
      paymentMethod: o.payment_method, total: Number(o.total || 0), discount: Number(o.discount || 0), pointsUsed: Number(o.points_used || 0),
      // Tài khoản nhận chuyển khoản (BeautyStore) -> tiện ích chọn đúng tài khoản trên KiotViet theo số tài khoản
      bankNumber: o.bank_account?.number || '', bankName: o.bank_account ? `${o.bank_account.bank || ''} ${o.bank_account.number || ''}`.trim() : '',
      items: (o.items || []).map((it) => {
        const p = productById.get(Number(it.product_id)), u = unitById.get(Number(it.unit_id))
        return { productName: it.product_name || p?.name || '', unitName: it.unit_name || u?.unit_name || '',
          sku: it.sku || u?.sku || p?.sku || '', barcode: it.barcode || u?.barcode || p?.barcode || '',
          quantity: Number(it.quantity || 0), unitPrice: Number(it.unit_price || 0), unitCost: Number(it.unit_cost || 0) }
      })
    }))
    const missing = payload.flatMap((o) => o.items.filter((it) => !it.barcode && !it.sku).map((it) => `${o.code}: ${it.productName}`))
    if (missing.length) {
      const msg = 'Thiếu mã vạch/SKU cho: ' + missing.slice(0, 5).join('; ') + (missing.length > 5 ? '…' : '') + '. Chưa đưa hóa đơn vào hàng chờ.'
      if (autoStart) for (const o of payload) if (o.items.some((it) => !it.barcode && !it.sku)) await rpc('note_kiotviet_transfer_error', { p_source_order_id: o.id, p_error: msg }).catch(() => {})
      throw new Error(msg)
    }
    const ids = payload.map((o) => o.id)
    const count = await rpc('queue_kiotviet_transfer_copies', { p_source_order_ids: ids })
    const sent = await extRequest('BSTORE_KV_QUEUE_ORDERS', { orders: payload, autoStart: !!autoStart })
    if (!sent?.ok) throw new Error(sent?.error || 'Không gửi được hóa đơn sang tiện ích Chrome. Hóa đơn vẫn ở trạng thái chờ; hãy thử lại.')
    return count
  }

  async function exportExcel() {
    setExporting(true)
    try {
      const copies = rows
      const productIds = [...new Set(copies.flatMap((o) => (Array.isArray(o.items) ? o.items : []).map((it) => Number(it.product_id)).filter(Boolean)))]
      const unitIds = [...new Set(copies.flatMap((o) => (Array.isArray(o.items) ? o.items : []).map((it) => Number(it.unit_id)).filter(Boolean)))]
      const fetchIds = async (table, columns, ids) => {
        const result = []
        for (let i = 0; i < ids.length; i += 400) {
          const part = ids.slice(i, i + 400)
          result.push(...await q(sb.from(table).select(columns).in('id', part)))
        }
        return result
      }
      const [products, units] = await Promise.all([
        fetchIds('products', 'id,sku,barcode,unit', productIds),
        fetchIds('product_units', 'id,sku,barcode,unit_name', unitIds)
      ])
      const productById = new Map(products.map((p) => [Number(p.id), p]))
      const unitById = new Map(units.map((u) => [Number(u.id), u]))
      const sheet = new XlsxSheet('Hóa đơn chuyển KV')
      const head = sheet.style({ bold: true, hAlign: 'center', wrap: true, border: true })
      const cell = sheet.style({ border: true, wrap: true })
      const money = sheet.style({ hAlign: 'right', border: true })
      const headers = ['Mã hóa đơn', 'Ngày giờ', 'Khách hàng', 'Số điện thoại', 'Nhân viên', 'Thanh toán', 'Trạng thái gốc', 'Mã SKU', 'Mã vạch', 'Tên hàng hóa', 'Đơn vị tính', 'Số lượng', 'Đơn giá', 'Tiền hàng', 'Giảm giá dòng', 'Thành tiền dòng', 'Tạm tính hóa đơn', 'Giảm giá hóa đơn', 'Điểm sử dụng', 'Tổng thanh toán', 'Khách đã trả', 'Ghi chú', 'Mã đơn gốc', 'Thời điểm sao lưu', 'Trạng thái KiotViet', 'Mã HĐ KiotViet', 'Thời điểm chuyển']
      const costAllowed = can('cost')
      if (costAllowed) headers.push('Giá vốn đơn vị', 'Tiền vốn dòng', 'Tổng giá vốn hóa đơn')
      headers.forEach((h, i) => { sheet.text(1, i + 1, h, head); sheet.width(i + 1, [20, 22, 26, 17, 22, 17, 18, 18, 20, 38, 16, 13, 17, 17, 17, 18, 18, 18, 15, 18, 18, 32, 16, 22, 17, 18, 20][i] || 18) })
      let line = 2
      for (const o of copies) {
        const items = Array.isArray(o.items) ? o.items : []
        const lines = items.length ? items : [null]
        for (const it of lines) {
          const p = it ? productById.get(Number(it.product_id)) : null
          const u = it ? unitById.get(Number(it.unit_id)) : null
          const qty = Number(it?.quantity || 0)
          const price = Number(it?.unit_price || 0)
          const discountShare = Number(it?.discount_share || 0)
          const gross = qty * price
          const values = [o.code, fmtDateTime(o.created_at), o.customer_name, o.customer_phone, o.user_name, o.payment_method,
            o.status === 'CANCELLED' ? 'Đã hủy đơn gốc' : 'Hoàn thành', it?.sku || u?.sku || p?.sku || '', it?.barcode || u?.barcode || p?.barcode || '',
            it?.product_name || '', it?.unit_name || u?.unit_name || p?.unit || '', qty, price, gross, discountShare, Math.max(0, gross - discountShare),
            Number(o.subtotal || 0), Number(o.discount || 0), Number(o.points_used || 0), Number(o.total || 0), Number(o.amount_paid || 0),
            o.note || '', o.source_order_id, fmtDateTime(o.copied_at), (STATUS_TEXT[o.kiotviet_status] || 'Chưa chuyển') + (o.kiotviet_error && o.kiotviet_status !== 'DONE' ? ' (lỗi: ' + o.kiotviet_error + ')' : ''), o.kiotviet_invoice_code || '', o.kiotviet_transferred_at ? fmtDateTime(o.kiotviet_transferred_at) : '']
          values.slice(0, 11).forEach((v, c) => sheet.text(line, c + 1, String(v ?? ''), cell))
          sheet.number(line, 12, qty, money)
          values.slice(12, 21).forEach((v, c) => sheet.number(line, c + 13, Number(v || 0), money))
          values.slice(21, 27).forEach((v, c) => sheet.text(line, c + 22, String(v ?? ''), cell))
          if (costAllowed) {
            sheet.number(line, 28, Number(it?.unit_cost || 0), money)
            sheet.number(line, 29, qty * Number(it?.unit_cost || 0), money)
            sheet.number(line, 30, Number(o.total_cost || 0), money)
          }
          line++
        }
      }
      sheet.freeze = 1
      const blob = await sheet.toBlob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `Hoa_don_chuyen_KiotViet_${new Date().toISOString().slice(0, 10)}.xlsx`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      toast(`Đã xuất ${copies.length} hóa đơn, ${line - 2} dòng hàng ra Excel`)
    } catch (e) { toast(e.message || 'Không thể xuất Excel', true) }
    finally { setExporting(false) }
  }

  const rows = data || []
  const shown = rows
  const hasMore = rows.length >= limit
  const selectable = (o) => o.status === 'COMPLETED' && ['READY', 'QUEUED', 'REQUESTED'].includes(o.kiotviet_status)
  const selectableShown = shown.filter(selectable)
  const isSel = (o) => selectedIds.includes(o.source_order_id)
  const selectedQueued = rows.filter((o) => isSel(o) && o.kiotviet_status === 'QUEUED').length
  const selectedRequested = rows.filter((o) => isSel(o) && o.kiotviet_status === 'REQUESTED').length
  const canRetry = (o) => o.status === 'COMPLETED' && o.kiotviet_status !== 'DONE' && (!!o.kiotviet_error || o.kiotviet_status === 'QUEUED')
  const selectedRetry = rows.filter((o) => isSel(o) && canRetry(o)).length
  const errorRows = rows.filter((o) => o.status === 'COMPLETED' && o.kiotviet_status !== 'DONE' && o.kiotviet_error)
  // Máy có tiện ích: chuyển được cả HĐ "Chưa chuyển" và "Chờ máy tính xuất". Điện thoại: chỉ gửi yêu cầu cho HĐ "Chưa chuyển".
  const selectedReady = rows.filter((o) => isSel(o) && (o.kiotviet_status === 'READY' || (hasExt && o.kiotviet_status === 'REQUESTED'))).length
  const statusTag = (o) => o.status === 'CANCELLED'
    ? (o.kiotviet_status === 'DONE' ? `Cần hủy trên KiotViet${o.kiotviet_invoice_code ? ' • ' + o.kiotviet_invoice_code : ''}` : 'Đã hủy đơn gốc')
    : o.kiotviet_status === 'DONE' ? `Đã chuyển${o.kiotviet_invoice_code ? ' • ' + o.kiotviet_invoice_code : ''}`
      : o.kiotviet_status === 'READY' ? 'Đã lưu bản sao' : (STATUS_TEXT[o.kiotviet_status] || o.kiotviet_status)
  const statusCls = (o) => o.status === 'CANCELLED' || o.kiotviet_error ? 'bad' : o.kiotviet_status === 'DONE' ? 'ok' : o.kiotviet_status === 'READY' ? 'pri' : 'warn'
  const ranges = [...RANGES, ['custom', 'Tùy chỉnh']]
  const pickRange = (r) => { setRange(r); setLimit(PAGE) }
  return html`<div class="col xhd">
    <div class="xhd-head"><h1>Xuất HĐ <span class="muted small xhd-d" style="font-weight:400">(chuyển hóa đơn sang KiotViet)</span></h1>
      <button type="button" class="ghost sm xhd-m" aria-expanded=${help} onClick=${() => setHelp(!help)}>${help ? 'Ẩn hướng dẫn' : 'ⓘ Hướng dẫn'}</button></div>
    ${uiHealth?.level === 'broken' && html`<div class="alert bad small text"><b>⚠️ KiotViet có thể đã đổi giao diện</b> – tiện ích chạy tự động có thể không hoàn tất. Nếu lỗi nằm ở phần tự kiểm tra, tiện ích tạm không tự chạy phiên mới (vẫn bấm chạy tay được trên KiotViet).
      <ul style="margin:6px 0 6px 18px;padding:0">${(uiHealth.problems || []).map((p) => html`<li>${p}</li>`)}</ul>
      <span class="muted">Tiện ích bản ${uiHealth.ext_version || '?'} • phát hiện lúc ${uiHealth.checked_at ? fmtDateTime(uiHealth.checked_at) : '?'}. Gửi danh sách này cho người phụ trách tiện ích để chỉnh lại. Cảnh báo tự tắt khi tiện ích kiểm tra lại thấy ổn và chuyển xong một hóa đơn.</span></div>`}
    ${uiHealth?.level !== 'broken' && uiHealth?.notice && html`<div class="alert warn small text">ℹ️ ${uiHealth.notice}</div>`}
    <div class="card row" style="padding:10px 14px;gap:12px;flex-wrap:nowrap;align-items:center">
      <div class="grow">
        <b>Tự động chuyển sang KiotViet</b> ${auto === null ? '' : auto.on ? html`<span class="ok small">● Đang bật</span>` : html`<span class="muted small">○ Đang tắt</span>`}
        <div class="small muted" style="margin-top:2px">${auto === null ? 'Đang tải…'
          : auto.on ? html`Hóa đơn vào Xuất HĐ từ <b>${fmtDateTime(auto.since)}</b> được máy trạm tự chuyển sang KiotViet, không cần bấm nút${auto.by ? ` (bật bởi ${auto.by})` : ''}. Hóa đơn có từ trước: tích chọn rồi bấm Chuyển.`
          : 'Hóa đơn chờ admin tích chọn rồi bấm Chuyển KiotViet / Gửi máy tính xuất.'}
          ${!can('settings') && html` <span>Chỉ admin bật / tắt được.</span>`}</div>
      </div>
      <label class="switch" title=${auto?.on ? 'Đang bật – bấm để tắt' : 'Đang tắt – bấm để bật'}>
        <input type="checkbox" checked=${!!auto?.on} disabled=${auto === null || autoSaving || !can('settings')} onChange=${(e) => { const on = e.target.checked; e.target.checked = !!auto?.on; toggleAuto(on) }} />
        <span class="slider"></span></label>
    </div>
    ${stations && stations.length > 0 && html`<div class="card col" style="padding:10px 14px;gap:8px">
      <b>Máy trạm xuất HĐ</b>
      ${stations.map((st) => {
        const off = nowTick - (st.reported_at || 0) > OFFLINE_MS
        const stall = st.busy && nowTick - (st.progress_at || st.started_at || 0) > STALL_MS
        const cancelWait = st.cancel_requested_at && !(st.cancel_done_at >= st.cancel_requested_at)
        const bad = off || stall || st.stuck_error || (st.busy && !st.worker_open)
        return html`<div class="col" style="gap:4px;border-top:1px solid var(--line,#eee);padding-top:6px">
          <div class="row" style="gap:8px;align-items:center">
            <span class=${off ? 'bad' : bad ? 'warn' : 'ok'}>●</span>
            <b>${st.name || 'Máy trạm'}</b>
            <span class="small muted">${off ? `Mất liên lạc — báo lần cuối ${ago(nowTick - st.reported_at)}` : `Báo ${ago(nowTick - st.reported_at)}`} • tiện ích ${st.ext_version || '?'}${st.enabled ? '' : ' • đang TẮT tự xuất'}</span>
            <span class="grow"></span>
            ${st.busy && !cancelWait && html`<button type="button" class="ghost sm" disabled=${!can('import')} onClick=${() => cancelStationSession(st)}>Hủy phiên</button>`}
          </div>
          ${st.busy
            ? html`<div class="small">Đang xuất <b>${Math.min(st.done + 1, st.total)}/${st.total}</b> hóa đơn${st.current_code ? html` — đang làm <b>${st.current_code}</b>` : ''} • bắt đầu ${st.started_at ? fmtDateTime(st.started_at) : '?'}</div>`
            : html`<div class="small muted">${st.info || 'Đang chờ hóa đơn'}</div>`}
          ${st.busy && st.info && html`<div class="small muted">${st.info}</div>`}
          ${st.stuck_error && html`<div class="small bad">⚠️ ${st.stuck_error}</div>`}
          ${stall && !st.stuck_error && html`<div class="small bad">⚠️ Phiên đứng ${ago(nowTick - (st.progress_at || st.started_at)).replace(' trước', '')} ở hóa đơn ${st.current_code || '?'} (treo). Hủy phiên rồi thử lại.</div>`}
          ${st.busy && !st.worker_open && html`<div class="small bad">⚠️ Cửa sổ KiotViet ngầm đã bị đóng khi đang xuất.</div>`}
          ${off && html`<div class="small bad">Chrome máy trạm hoặc máy tính ở shop có thể đang tắt / mất mạng. Lệnh hủy phiên chỉ được thực hiện khi máy trạm chạy lại.</div>`}
          ${cancelWait && html`<div class="small warn">Đã gửi lệnh hủy phiên lúc ${fmtDateTime(st.cancel_requested_at)}${st.cancel_requested_by ? ` (${st.cancel_requested_by})` : ''} — chờ máy trạm thực hiện…</div>`}
          ${!cancelWait && st.cancel_done_at && nowTick - st.cancel_done_at < 30 * 60000 && html`<div class="small ok">Đã hủy phiên lúc ${fmtDateTime(st.cancel_done_at)}. ${st.cancel_note}</div>`}
        </div>`
      })}
    </div>`}
    ${hasExt === false
      ? html`<div class=${'alert pri small text xhd-help' + (help ? ' open' : '')}>Máy này không có tiện ích Chrome chuyển KiotViet (điện thoại). Chọn hóa đơn rồi bấm <b>Gửi máy tính xuất</b>: máy tính ở shop (đang mở trang Xuất HĐ, bật “Máy này tự xuất HĐ”) sẽ tự chuyển sang KiotViet. Trang tự cập nhật trạng thái; lỗi (nếu có) hiện ngay dưới từng hóa đơn.</div>`
      : html`<div class=${'alert pri small xhd-help' + (help ? ' open' : '')}>Bản sao không làm thay đổi doanh thu, điểm hay tồn kho MỸ PHẨM LOAN PHƯƠNG. Chuyển qua tiện ích Chrome “Hỗ trợ chuyển KiotViet”: tiện ích điền đúng hàng và số lượng, chọn khách và phương thức thanh toán, đưa phần chênh lệch vào Giảm giá để Khách cần trả trên KiotViet bằng tổng tiền MỸ PHẨM LOAN PHƯƠNG. Bật “Tự bấm THANH TOÁN khi khớp” trong khung tiện ích để chạy liên tục (khớp hết mới tự thanh toán, lệch thì dừng); hàng / khách chưa có trên KiotViet được tự tạo, hàng thiếu tồn được tự kiểm kho nâng tồn nếu bật trong khung tiện ích.</div>`}
    ${hasExt && (extManaged
      ? html`<div class="alert ok small text">⚡ Tiện ích đang <b>tự xuất nền</b>${extStation?.name || extStation?.username ? ` (máy trạm: ${extStation.name || extStation.username})` : ''}: hóa đơn điện thoại gửi sẽ tự chuyển sang KiotViet <b>kể cả khi đóng web này</b>. Bật/tắt và xem tình trạng ở khung tiện ích Chrome (bấm biểu tượng tiện ích trên thanh trình duyệt).${extStation?.lastInfo ? html`<div class="muted" style="margin-top:4px">${extStation.lastInfo}</div>` : ''}</div>`
      : html`<div class="card row" style="padding:10px 14px;gap:10px">
      <label class="row grow" style="gap:8px;cursor:pointer;flex-wrap:nowrap"><input type="checkbox" style="width:20px;height:20px;flex:none" checked=${station}
        onChange=${(e) => { setStation(e.target.checked); lsSet(STATION_KEY, e.target.checked ? '1' : null) }} />
        <span><b>Máy này tự xuất HĐ gửi từ điện thoại</b><span class="muted small" style="display:block">Giữ trang này và trang Bán hàng KiotViet mở; trong khung tiện ích bật “Tự bấm THANH TOÁN khi khớp”. ${station && stationLive ? html`<b class="ok">⚡ Đang nhận lệnh tức thì.</b>` : station ? "Kiểm tra mỗi 30 giây (chưa bật được nhận tức thì)." : ""} <span class="muted">Muốn chạy cả khi đóng web? Mở khung tiện ích Chrome › đăng nhập máy trạm › bật “Máy này tự xuất HĐ”.</span></span></span></label>
      ${station && stationInfo && html`<div class="small muted" style="flex-basis:100%">${stationInfo}</div>`}
      ${station && stationBusy && html`<button type="button" class="soft sm" onClick=${() => extRequest('BSTORE_KV_PREFLIGHT')}>Mở phiên đang dở bên KiotViet</button>`}
      ${station && stationBusy && html`<button type="button" class="ghost sm" onClick=${cancelStuckSession}>Hủy phiên đang dở</button>`}
    </div>`)}
    <div class="row xhd-filter"><div class="xhd-d"><${Chips} items=${ranges} value=${range} onChange=${pickRange} /></div>
      <select class="xhd-m" aria-label="Khoảng thời gian" value=${range} onChange=${(e) => pickRange(e.target.value)}>${ranges.map(([k, t]) => html`<option value=${k} selected=${k === range}>${t}</option>`)}</select>
      <input class="grow" style="max-width:340px" placeholder="Tìm mã đơn, tên, SĐT khách" value=${term} onInput=${(e) => { setTerm(e.target.value); setLimit(PAGE) }} /></div>
    ${range === 'custom' && html`<div class="row small xhd-dates"><label class="row">Từ ngày <input type="date" value=${fromDate} onInput=${(e) => setFromDate(e.target.value)} /></label>
      <label class="row">Đến ngày <input type="date" value=${toDate} min=${fromDate} onInput=${(e) => setToDate(e.target.value)} /></label></div>`}
    <div class="row xhd-acts"><button disabled=${archiving || !can('import')} onClick=${archiveRange}>${archiving ? 'Đang tạo bản sao…' : 'Tạo bản sao lưu'}</button>
      <button class="ghost" disabled=${exporting || loading || !rows.length} onClick=${exportExcel}>${exporting ? 'Đang xuất…' : '⬇️ Xuất Excel'}</button>
      <span class="muted small xhd-d">Lấy hóa đơn chuyển khoản chưa lưu trong khoảng ngày đang chọn.</span></div>
    ${archiveMessage && html`<div class="alert pri small">${archiveMessage}</div>`}
    ${selectionMessage && html`<div class="alert pri small">${selectionMessage}</div>`}
    ${errorRows.length > 0 && html`<div class="alert bad small row" style="gap:8px;align-items:center"><span class="grow">⚠️ Có <b>${errorRows.length}</b> hóa đơn chuyển KiotViet bị lỗi: ${errorRows.slice(0, 5).map((o) => o.code).join(', ')}${errorRows.length > 5 ? '…' : ''}. Xem lỗi dưới từng hóa đơn, sửa xong thì chọn và bấm "Thử lại".</span>
      <button type="button" class="ghost sm" onClick=${() => setSelectedIds(errorRows.map((o) => o.source_order_id))}>Chọn các HĐ lỗi</button></div>`}
    ${loading && !data ? html`<${Loading} />` : error ? html`<div class="card bad">Không tải được hóa đơn: ${error}</div>` : html`
      <div class="row muted small xhd-acts"><span class="xhd-sum">${num(rows.length)}${hasMore ? '+' : ''} bản sao hóa đơn • Tổng ${vnd(rows.reduce((sum, o) => sum + Number(o.total || 0), 0))}${hasMore ? ' (của phần đã tải)' : ''}</span>
        <span class="grow xhd-d"></span><button class="ghost" disabled=${!selectedIds.length || deletingSelected || queueingSelected || !can('import')} onClick=${deleteSelectedCopies}>${deletingSelected ? 'Đang xóa…' : `Xóa bản sao (${selectedIds.length})`}</button>
        ${selectedRetry > 0 && html`<button class="ghost" disabled=${!can('import')} onClick=${() => retryRows(selectedIds)}>↻ Thử lại (${selectedRetry})</button>`}
        ${selectedQueued + selectedRequested > 0 && html`<button class="ghost" disabled=${!can('import')} onClick=${unqueueSelected}>${selectedQueued ? 'Đưa về chưa chuyển' : 'Hủy yêu cầu xuất'} (${selectedQueued + selectedRequested})</button>`}
        <button disabled=${!selectedReady || selectedQueued > 0 || deletingSelected || queueingSelected || !can('import') || hasExt === null} onClick=${queueSelectedForKiotViet}>${queueingSelected ? 'Đang chuẩn bị…' : hasExt === false ? `Gửi máy tính xuất (${selectedReady})` : `Chuyển KiotViet (${selectedReady})`}</button></div>
      <div class="card table-wrap xhd-list"><table>
        <thead><tr><th><input type="checkbox" aria-label="Chọn bản sao đang hiển thị" checked=${selectableShown.length > 0 && selectableShown.every((o) => selectedIds.includes(o.source_order_id))} onClick=${(e) => e.stopPropagation()} onChange=${(e) => setSelectedIds((ids) => e.target.checked ? [...new Set([...ids, ...selectableShown.map((o) => o.source_order_id)])] : ids.filter((id) => !selectableShown.some((o) => o.source_order_id === id)))} /></th><th><span class="xhd-d">Mã đơn</span><span class="xhd-m">Chọn tất cả</span></th><th>Thời gian</th><th>Khách hàng</th><th>Thanh toán</th><th>NV</th><th>Tình trạng</th><th class="right">Tổng</th></tr></thead>
        <tbody>${shown.map((o) => html`<tr class=${'click' + (o.status !== 'CANCELLED' && o.kiotviet_status === 'DONE' ? ' kv-done' : '')} onClick=${() => setSelected(o)}>
          <td class="x-ck"><input type="checkbox" aria-label=${'Chọn bản sao ' + o.code} disabled=${!selectable(o)} checked=${selectedIds.includes(o.source_order_id)} onClick=${(e) => e.stopPropagation()} onChange=${(e) => setSelectedIds((ids) => e.target.checked ? [...new Set([...ids, o.source_order_id])] : ids.filter((id) => id !== o.source_order_id))} /></td><td class="x-code"><b>${o.code}</b></td><td class="nowrap x-time">${fmtDateTime(o.created_at)}</td>
          <td class="x-cus">${o.customer_name}<div class="muted small">${o.customer_phone}</div></td><td class="x-pay">${o.payment_method}${o.bank_account ? html`<div class="muted small">${o.bank_account.bank} • ${o.bank_account.number}</div>` : ''}</td>
          <td class="small x-user">${o.user_name}</td><td class="x-st"><span class=${'tag ' + statusCls(o)}>${statusTag(o)}</span>${o.kiotviet_transferred_at ? html`<div class="muted small x-done">${fmtDateTime(o.kiotviet_transferred_at)}</div>` : ''}
            ${o.kiotviet_error && o.kiotviet_status !== 'DONE' ? html`<div class="bad small x-err" style="max-width:320px">Lỗi: ${o.kiotviet_error}</div>` : ''}
            ${canRetry(o) && can('import') && html`<button type="button" class="ghost sm" style="margin-top:4px" onClick=${(e) => { e.stopPropagation(); retryRows([o.source_order_id]) }}>↻ Thử lại</button>`}</td>
          <td class="right bold x-total">${vnd(o.total)}</td></tr>`)}</tbody>
      </table>
      ${hasMore && html`<div class="center" style="margin-top:10px"><button class="ghost" disabled=${loading} onClick=${() => setLimit(limit + PAGE)}>${loading ? 'Đang tải…' : 'Tải thêm'}</button></div>`}
      ${!rows.length && html`<div class="muted">Chưa có bản sao hóa đơn chuyển khoản trong khoảng thời gian này.</div>`}
      </div>`}
    ${selected && html`<${TransferCopyDetail} order=${selected} onClose=${() => setSelected(null)} onTransfer=${() => { const id = selected.source_order_id; setSelected(null); queueOrders([id]) }} />`}
  </div>`
}

function TransferCopyDetail({ order, onClose, onTransfer }) {
  const items = Array.isArray(order.items) ? order.items : []
  return html`<${Modal} title=${'Bản sao hóa đơn ' + order.code} wide onClose=${onClose}>
    <div class="col">
      <div class="alert pri small">Bản sao chỉ để xem và chuyển dữ liệu sau này. Không làm thay đổi hóa đơn gốc, doanh thu hoặc tồn kho.</div>
      <div class="grid g3">
        <div><div class="muted small">Thời gian</div>${fmtDateTime(order.created_at)}</div>
        <div><div class="muted small">Khách hàng</div>${order.customer_name} ${order.customer_phone}</div>
        <div><div class="muted small">Nhân viên • Thanh toán</div>${order.user_name} • ${order.payment_method}${order.bank_account ? html`<div class="muted small">${order.bank_account.bank} • ${order.bank_account.number}</div>` : ''}</div>
      </div>
      ${order.status === 'CANCELLED' && html`<div class="tag bad">Hóa đơn gốc đã hủy</div>`}
      <div class="table-wrap"><table>
        <thead><tr><th>Sản phẩm</th><th>Đơn vị</th><th class="right">SL</th><th class="right">Đơn giá</th><th class="right">Thành tiền</th>${can('cost') && html`<th class="right">Giá vốn</th>`}</tr></thead>
        <tbody>${items.map((it) => html`<tr><td>${it.product_name}</td><td>${it.unit_name || '-'}</td><td class="right">${num(it.quantity)}</td>
          <td class="right">${vnd(it.unit_price)}</td><td class="right">${vnd(Number(it.unit_price || 0) * Number(it.quantity || 0))}</td>
          ${can('cost') && html`<td class="right small">${vnd(it.unit_cost)}</td>`}</tr>`)}</tbody>
      </table></div>
      <div class="col" style="align-items:flex-end;gap:4px">
        <div>Tạm tính: <b>${vnd(order.subtotal)}</b></div>
        ${order.discount > 0 && html`<div>Giảm giá: -${vnd(order.discount)}</div>`}
        ${order.points_used > 0 && html`<div>Dùng ${num(order.points_used)} điểm</div>`}
        <div class="total">${vnd(order.total)}</div>
        ${can('cost') && html`<div class="small muted">Giá vốn ${vnd(order.total_cost)}</div>`}
      </div>
      <div class="row"><div class="muted small">Bản sao lưu lúc ${fmtDate(order.copied_at)}</div><div class="grow"></div>
        <button disabled=${!can('import')} onClick=${onTransfer}>Chuyển hóa đơn này</button><button class="ghost" onClick=${onClose}>Đóng</button></div>
    </div>
  <//>`
}
