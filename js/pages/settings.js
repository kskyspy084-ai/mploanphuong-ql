import { html, useState, useRef, useEffect, app, saveSetting, attempt, Field, MoneyInput, Chips, sb, q, toast, imageServer, importImageToServer, num } from '../lib.js'
import { KHACH_URL, qrMatrix } from '../khach-qr.js'
import { RemotePcCard } from '../pc-remote.js'

export function Settings() {
  const s = app.settings
  const [info, setInfo] = useState({ ...s.store_info })
  const [bill, setBill] = useState({ ...s.bill })
  const [taxCfg, setTaxCfg] = useState({ ...s.tax })
  const [days, setDays] = useState(s.expiry_warning_days)
  const [pw, setPw] = useState('')
  const setI = (k) => (e) => setInfo({ ...info, [k]: e.target.value })

  async function saveAll() {
    const vat = Number(String(taxCfg.vat).replace(',', '.')), pit = Number(String(taxCfg.pit).replace(',', '.'))
    if (!(vat >= 0 && vat <= 100 && pit >= 0 && pit <= 100)) return toast('Tỷ lệ thuế không hợp lệ', true)
    await attempt(async () => {
      await saveSetting('store_info', { name: info.name.trim(), address: info.address.trim(), taxCode: info.taxCode.trim(), location: info.location.trim(), representative: info.representative.trim() })
      await saveSetting('bill', { phone: bill.phone.trim(), footer: bill.footer.trim() })
      await saveSetting('tax', { vat, pit, threshold: Number(taxCfg.threshold) || 0, methods: taxCfg.methods })
      await saveSetting('expiry_warning_days', String(days))
    }, 'Đã lưu. Các điện thoại sẽ nhận cài đặt mới trong vòng 15 giây.')
  }
  async function changePassword() {
    if (pw.length < 6) return toast('Mật khẩu tối thiểu 6 ký tự', true)
    const ok = await attempt(() => q(sb.auth.updateUser({ password: pw })), 'Đã đổi mật khẩu')
    if (ok !== undefined) setPw('')
  }
  return html`<div class="col" style="max-width:820px">
    <h1>Cài đặt cửa hàng</h1>
    <div class="card col"><h2 style="margin:0">Thông tin hộ kinh doanh (in trên hóa đơn và sổ thuế)</h2>
      <div class="grid g2">
        <${Field} label="Tên hộ / cửa hàng"><input value=${info.name} onInput=${setI('name')} /><//>
        <${Field} label="Mã số thuế"><input value=${info.taxCode} onInput=${setI('taxCode')} /><//>
        <${Field} label="Địa chỉ"><input value=${info.address} onInput=${setI('address')} /><//>
        <${Field} label="Địa điểm kinh doanh"><input value=${info.location} onInput=${setI('location')} /><//>
        <${Field} label="Người đại diện (ký sổ thuế)"><input value=${info.representative} onInput=${setI('representative')} /><//>
        <${Field} label="Số điện thoại cửa hàng"><input value=${bill.phone} onInput=${(e) => setBill({ ...bill, phone: e.target.value })} /><//>
      </div>
      <${Field} label="Lời cảm ơn cuối hóa đơn"><input value=${bill.footer} placeholder="VD: Cảm ơn quý khách! Đổi trả trong 7 ngày kèm hóa đơn." onInput=${(e) => setBill({ ...bill, footer: e.target.value })} /><//>
    </div>
    <div class="card col"><h2 style="margin:0">Thuế (sổ S2a-HKD)</h2>
      <div class="grid g3">
        <${Field} label="Thuế GTGT (%)"><input value=${taxCfg.vat} onInput=${(e) => setTaxCfg({ ...taxCfg, vat: e.target.value })} /><//>
        <${Field} label="Thuế TNCN (%)"><input value=${taxCfg.pit} onInput=${(e) => setTaxCfg({ ...taxCfg, pit: e.target.value })} /><//>
        <${Field} label="Ngưỡng doanh thu năm miễn TNCN"><${MoneyInput} value=${taxCfg.threshold} onChange=${(v) => setTaxCfg({ ...taxCfg, threshold: v })} /><//>
      </div>
      <div class="small muted">Hình thức thanh toán tính vào sổ thuế:</div>
      <div class="chips">${['Tiền mặt', 'Chuyển khoản', 'Quẹt thẻ', 'Ví điện tử'].map((m) => html`<button class=${'chip' + (taxCfg.methods.includes(m) ? ' on' : '')}
        onClick=${() => setTaxCfg({ ...taxCfg, methods: taxCfg.methods.includes(m) ? taxCfg.methods.filter((x) => x !== m) : [...taxCfg.methods, m] })}>${m}</button>`)}</div>
    </div>
    <div class="card col"><h2 style="margin:0">Cảnh báo hạn sử dụng</h2>
      <${Chips} items=${[30, 60, 90, 120, 180].map((d) => [d, d + ' ngày'])} value=${Number(days)} onChange=${setDays} /></div>
    <button class="big" onClick=${saveAll}>Lưu cài đặt</button>
    <${InstallQrCard} />
    <${WebThemeCard} />
    <${AiBotCard} />
    <${BankAccountsCard} />
    <${ImageServerCard} />
    <${ShutdownCard} />
    <${RemotePcCard} />
    <div class="card col"><h2 style="margin:0">Đổi mật khẩu của bạn</h2>
      <div class="row"><input type="password" class="grow" placeholder="Mật khẩu mới (tối thiểu 6 ký tự)" value=${pw} onInput=${(e) => setPw(e.target.value)} />
        <button onClick=${changePassword}>Đổi mật khẩu</button></div></div>
  </div>`
}

const BANKS = ['VIB', 'Techcombank', 'VietinBank', 'VPBank', 'Vietcombank', 'BIDV', 'Agribank', 'MB Bank', 'ACB', 'Sacombank', 'TPBank', 'VietABank', 'HDBank', 'OCB', 'SHB', 'MSB', 'SeABank', 'Momo', 'ZaloPay']

/** Tài khoản ngân hàng nhận chuyển khoản: hiện ở màn Bán hàng khi chọn "Chuyển khoản" để ghi hóa đơn vào đúng tài khoản */
function BankAccountsCard() {
  // Chưa cấu hình: điền sẵn các tài khoản đang khai báo trên KiotViet của cửa hàng (bấm "Lưu tài khoản" mới có hiệu lực)
  const [list, setList] = useState(() => (app.settings.bank_accounts || []).length ? app.settings.bank_accounts.map((b) => ({ ...b })) : [
    { bank: 'VIB', number: '004704060111792', name: 'Nguyen Thị Phuong Loan', active: true },
    { bank: 'Techcombank', number: '6335521466', name: 'Nguyễn Thị Phương Loan', active: true },
    { bank: 'VietinBank', number: '101885765589', name: 'Ho kinh doanh my pham Loan Phuong', active: true },
    { bank: 'VPBank', number: '60335521466', name: '', active: true }
  ])
  const unsaved = !(app.settings.bank_accounts || []).length
  const [saving, setSaving] = useState(false)
  const upd = (i, k, v) => setList(list.map((b, j) => (j === i ? { ...b, [k]: v } : b)))
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; const a = [...list]; [a[i], a[j]] = [a[j], a[i]]; setList(a) }
  async function save() {
    const rows = list.map((b) => ({ id: b.id || 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      bank: String(b.bank || '').trim(), number: String(b.number || '').replace(/\s/g, ''), name: String(b.name || '').trim(), active: b.active !== false }))
      .filter((b) => b.bank || b.number || b.name)
    if (rows.some((b) => !b.bank || !b.number)) return toast('Mỗi tài khoản cần tên ngân hàng và số tài khoản', true)
    if (new Set(rows.map((b) => b.bank + b.number)).size !== rows.length) return toast('Có tài khoản bị trùng', true)
    setSaving(true)
    const ok = await attempt(() => saveSetting('bank_accounts', rows).then(() => true), 'Đã lưu tài khoản ngân hàng. Màn Bán hàng sẽ hiện các tài khoản này khi chọn Chuyển khoản.')
    setSaving(false)
    if (ok) setList(rows)
  }
  return html`<div class="card col"><h2 style="margin:0">Tài khoản ngân hàng nhận chuyển khoản</h2>
    <div class="small muted">Khi bán hàng chọn <b>Chuyển khoản</b>, các tài khoản này hiện ngay bên dưới để chọn khách chuyển vào tài khoản nào. Hóa đơn lưu lại tài khoản nhận (xem ở Đơn hàng, Xuất HĐ). Tài khoản đầu danh sách được chọn sẵn.</div>
    ${unsaved && html`<div class="alert warn small text">Đã điền sẵn 4 tài khoản đang khai báo trên KiotViet. Kiểm tra lại rồi bấm <b>Lưu tài khoản</b> để dùng.</div>`}
    <datalist id="bank-names">${BANKS.map((b) => html`<option value=${b} />`)}</datalist>
    ${list.map((b, i) => html`<div class="bank-row">
      <input list="bank-names" placeholder="Ngân hàng (VD: VIB)" value=${b.bank || ''} onInput=${(e) => upd(i, 'bank', e.target.value)} />
      <input placeholder="Số tài khoản" inputmode="numeric" value=${b.number || ''} onInput=${(e) => upd(i, 'number', e.target.value)} />
      <input placeholder="Tên chủ tài khoản" value=${b.name || ''} onInput=${(e) => upd(i, 'name', e.target.value)} />
      <label class="row small" style="gap:4px;flex:none;cursor:pointer"><input type="checkbox" style="width:auto" checked=${b.active !== false} onChange=${(e) => upd(i, 'active', e.target.checked)} />Dùng</label>
      <span class="row" style="gap:2px;flex:none"><button type="button" class="ghost sm" title="Lên" onClick=${() => move(i, -1)}>↑</button><button type="button" class="ghost sm" title="Xuống" onClick=${() => move(i, 1)}>↓</button>
        <button type="button" class="ghost sm" title="Xóa" onClick=${() => setList(list.filter((_, j) => j !== i))}>🗑</button></span>
    </div>`)}
    ${!list.length && html`<div class="muted small">Chưa có tài khoản nào.</div>`}
    <div class="row"><button type="button" class="ghost" onClick=${() => setList([...list, { bank: '', number: '', name: '', active: true }])}>＋ Thêm tài khoản</button>
      <span class="grow"></span><button disabled=${saving} onClick=${save}>${saving ? 'Đang lưu…' : 'Lưu tài khoản'}</button></div>
  </div>`
}

/** Máy chủ ảnh riêng (Cloudflare Worker + kho R2): địa chỉ, kiểm tra kết nối, chuyển ảnh cũ sang */
function ImageServerCard() {
  const [url, setUrl] = useState(imageServer())
  const [status, setStatus] = useState('')
  const [mig, setMig] = useState(null)        // { total, done, failed: [], running }
  const stopRef = useRef(false)
  const saved = imageServer()

  async function test() {
    const u = url.trim().replace(/\/+$/, '')
    if (!/^https:\/\//i.test(u)) return setStatus('❌ Địa chỉ phải bắt đầu bằng https://')
    setStatus('Đang kiểm tra...')
    try {
      const r = await fetch(u + '/health', { cache: 'no-store' })
      const j = await r.json()
      setStatus(j.ok && j.service === 'beautystore-image-server' ? `✅ Kết nối được máy chủ ảnh${j.kind === 'cloudflare-r2' ? ' Cloudflare R2' : ''} (phiên bản ${j.version})`
        : j.error ? '❌ ' + j.error : '❌ Địa chỉ trả lời nhưng không phải máy chủ ảnh MỸ PHẨM LOAN PHƯƠNG')
    } catch { setStatus('❌ Không kết nối được. Kiểm tra Worker đã Deploy, địa chỉ đúng, và đã liên kết kho R2 (BUCKET) cùng biến SUPABASE_URL, SUPABASE_ANON_KEY.') }
  }
  async function save(value) {
    const v = value.trim().replace(/\/+$/, '')
    if (v && !/^https:\/\//i.test(v)) return toast('Địa chỉ phải bắt đầu bằng https://', true)
    await attempt(() => saveSetting('image_server', v), v ? 'Đã lưu: ảnh mới sẽ tải lên máy chủ ảnh riêng' : 'Đã tắt: ảnh mới tải lên kho ảnh Supabase')
    setUrl(v)
  }
  async function migrate() {
    const base = imageServer()
    if (!base) return
    setMig({ total: 0, done: 0, failed: [], running: true, phase: 'Đang tìm sản phẩm có ảnh...' })
    stopRef.current = false
    const list = []
    for (let from = 0; ; from += 1000) {
      const page = await q(sb.from('products').select('id,sku,name,image_url').neq('image_url', '').order('id').range(from, from + 999))
      list.push(...page.filter((p) => p.image_url && !p.image_url.startsWith(base + '/')))
      if (page.length < 1000) break
    }
    const failed = []; let done = 0
    setMig({ total: list.length, done: 0, failed, running: true })
    // 4 ảnh cùng lúc: đủ nhanh mà không làm nghẽn mạng của cửa hàng
    let idx = 0
    async function worker() {
      while (idx < list.length && !stopRef.current) {
        const p = list[idx++]
        try {
          const newUrl = await importImageToServer(p.image_url, p.sku || p.name)
          await q(sb.from('products').update({ image_url: newUrl }).eq('id', p.id))
        } catch (e) { failed.push([p.sku, e.message]) }
        done++
        // 5 ảnh đầu đều lỗi cùng một kiểu -> lỗi cấu hình chung: dừng sớm, không tốn lượt
        if (done >= 5 && failed.length === done && new Set(failed.map((f) => f[1])).size === 1 && !stopRef.current) {
          stopRef.current = true
          toast(`Đã dừng sớm: các ảnh đầu đều lỗi "${failed[0][1]}". Sửa lỗi này rồi chạy lại.`, true)
        }
        if (done % 5 === 0 || done === list.length) setMig({ total: list.length, done, failed: [...failed], running: true })
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    setMig({ total: list.length, done, failed: [...failed], running: false, stopped: stopRef.current })
    toast(stopRef.current ? `Đã dừng: chuyển được ${done - failed.length} ảnh` : `Xong: chuyển ${done - failed.length}/${list.length} ảnh${failed.length ? `, lỗi ${failed.length}` : ''}`, failed.length > 0)
  }

  return html`<div class="card col"><h2 style="margin:0">Máy chủ ảnh riêng (Cloudflare R2)</h2>
    <div class="small muted">Khi bật, ảnh sản phẩm tải lên từ web và app quản lý được lưu ở kho ảnh Cloudflare R2 (miễn phí 10 GB, không tính phí lượt xem) thay vì kho ảnh Supabase.
      Nhập địa chỉ <b>Worker</b> (dạng https://beautystore-anh.&lt;tên&gt;.workers.dev). Để trống để dùng kho ảnh Supabase. Hướng dẫn: thư mục <b>cloudflare-r2</b> trong bộ mã nguồn.</div>
    <${Field} label="Địa chỉ máy chủ ảnh"><input placeholder="https://beautystore-anh.ten-cua-ban.workers.dev" value=${url} onInput=${(e) => setUrl(e.target.value)} /><//>
    ${status && html`<div class="small">${status}</div>`}
    <div class="row"><button class="soft" onClick=${test}>Kiểm tra kết nối</button>
      <button onClick=${() => save(url)}>Lưu</button>
      ${saved && html`<button class="ghost" onClick=${() => save('')}>Tắt (dùng Supabase)</button>`}</div>
    ${saved && html`<div class="col card" style="padding:10px">
      <b>Chuyển ảnh cũ sang máy chủ ảnh</b>
      <div class="small muted">Chép mọi ảnh sản phẩm đang ở nơi khác (kho ảnh Supabase, link KiotViet...) sang kho ảnh Cloudflare R2 rồi đổi đường dẫn.
        Nên chạy khi ít khách, giữ trang này mở tới khi xong. Chạy lại bao nhiêu lần cũng được: ảnh đã chuyển sẽ bỏ qua.</div>
      ${mig && html`<div>${mig.phase || `Đã xử lý ${num(mig.done)} / ${num(mig.total)} ảnh${mig.failed.length ? ` • lỗi ${mig.failed.length}` : ''}${!mig.running ? (mig.stopped ? ' • đã dừng' : ' • xong') : ''}`}</div>
        ${mig.total > 0 && html`<div style="height:8px;background:var(--line);border-radius:8px;overflow:hidden"><div style=${`height:100%;width:${Math.round(mig.done * 100 / mig.total)}%;background:var(--pri)`}></div></div>`}
        ${mig.failed.length > 0 && html`<details><summary class="small">Ảnh chưa chuyển được (${mig.failed.length})</summary>
          <div style="max-height:200px;overflow:auto">${mig.failed.map(([sku, e]) => html`<div class="small"><b>${sku}</b>: ${e}</div>`)}</div></details>`}`}
      <div class="row">${mig?.running ? html`<button class="ghost" onClick=${() => { stopRef.current = true }}>Dừng</button>`
        : html`<button onClick=${migrate}>Bắt đầu chuyển ảnh</button>`}</div>
    </div>`}
  </div>`
}

// Giao diện trang khách (mploanphuong-kh.netlify.app): shop chọn, mọi khách đổi theo
const WEB_THEMES = [
  ['auto', 'Tự động', 'Dịp Tết: Tết, tháng 12: Giáng sinh, còn lại Hồng – kem', 'linear-gradient(135deg, #f6dde4 50%, #12382b 50%)'],
  ['rose', 'Hồng – kem', '', 'linear-gradient(150deg, #fbe7ea, #e9b7c4)'],
  ['classic', 'Kem – thẻ đen', '', 'linear-gradient(150deg, #2a2725, #0b0a0a)'],
  ['gold', 'Đen – vàng kim', '', 'linear-gradient(150deg, #3a3129, #0f0e0d 60%, #b8903f)'],
  ['noel', 'Giáng sinh', 'Tuyết rơi, dây đèn, mũ Noel', 'linear-gradient(150deg, #b51f35, #7a0e20 55%, #0d2a20 56%)'],
  ['noel-sang', 'Giáng sinh sáng', 'Nền trắng tuyết, cành thông, quả châu đỏ', 'linear-gradient(150deg, #ffffff 45%, #d42a32 46%, #d42a32 70%, #2d6a2d 71%)'],
  ['tet', 'Tết Đinh Mùi', 'Đèn lồng, hoa mai, dê con. Để Tự động thì tự bật 30/01 – 21/02/2027', 'radial-gradient(circle at 72% 30%, #ffd43b 0 14%, transparent 15%), linear-gradient(150deg, #d42a32, #6d0c12)'],
  ['3d', 'Phòng trưng bày 3D', 'Kính nổi, vòng xoay hàng bán chạy, thẻ nghiêng theo tay', 'radial-gradient(circle at 30% 28%, #ffd0e2 0 10%, #ff6fa5 24%, transparent 26%), radial-gradient(120% 80% at 50% 0%, #5b1b4f, #1a0b1f)'],
  ['kinh', 'Kính hồng', 'Thẻ kính mờ trên nền hồng loang, nút nổi khối, thanh dưới bong bóng', 'radial-gradient(circle at 70% 30%, rgba(255,255,255,.85) 0 18%, transparent 19%), linear-gradient(150deg, #ffc1d6, #fde3ec 55%, #e4dcff)']
]
// Mô hình cho trợ lý: [mã, tên, mô tả, chi phí ước tính mỗi câu trả lời]
const AI_MODELS = [
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 'Nhanh, rẻ nhất', 'khoảng 30-50 đ / câu'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 'Tư vấn khéo hơn, hiểu ý tốt hơn', 'khoảng 500-900 đ / câu'],
  ['claude-opus-5-5', 'Claude Opus 5.5', 'Thông minh nhất', 'khoảng 1.000-1.800 đ / câu']
]

/** Trợ lý ảo trong "Hỏi shop" (Claude chạy trên Worker Cloudflare). Cần chạy server/tro_ly_ao.sql */
function AiBotCard() {
  const cur = { enabled: false, name: 'Trợ lý ảo', model: 'claude-haiku-5-5', guide: '', pause_hours: 12, per_customer_day: 30, total_day: 1000, ...(app.settings.ai_bot || {}) }
  const [f, setF] = useState(cur)
  const [usage, setUsage] = useState(null)
  const [health, setHealth] = useState('')
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }))
  const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)))
  useEffect(() => {
    q(sb.from('ai_bot_usage').select('*').order('day', { ascending: false }).limit(31)).then(setUsage).catch(() => setUsage(false))
  }, [])
  async function check() {
    const srv = imageServer()
    if (!srv) return setHealth('Chưa cấu hình Máy chủ ảnh riêng (Worker) ở bên dưới')
    setHealth('Đang kiểm tra...')
    try {
      const j = await (await fetch(srv + '/health')).json()
      setHealth(j.ai ? '✓ Worker đã có khóa trợ lý, sẵn sàng' : j.ok ? 'Worker chưa có ANTHROPIC_API_KEY và AI_BOT_KEY (hoặc chưa dán bản worker.js mới)' : (j.error || 'Worker báo lỗi'))
    } catch { setHealth('Không kết nối được Worker') }
  }
  async function save() {
    const v = { enabled: !!f.enabled, name: String(f.name || '').trim().slice(0, 40) || 'Trợ lý ảo',
      model: AI_MODELS.some((m) => m[0] === f.model) ? f.model : 'claude-haiku-5-5', guide: String(f.guide || '').trim().slice(0, 4000),
      pause_hours: int(f.pause_hours, 1, 720), per_customer_day: int(f.per_customer_day, 1, 500), total_day: int(f.total_day, 1, 100000) }
    if (await attempt(async () => { await saveSetting('ai_bot', v); return true }, v.enabled ? 'Đã lưu. Trợ lý ảo đang bật trên web khách.' : 'Đã lưu. Trợ lý ảo đang tắt.') !== undefined) setF(v)
  }
  // Chi phí thật do Worker ghi (phần triệu USD); bản cũ chưa có thì ước theo giá Haiku 5.5. Tính 1 USD ≈ 26.000 đ
  const cost = (u) => Math.round((u.cost_micro > 0 ? u.cost_micro : u.input_tokens * 0.10 + u.output_tokens * 0.50) / 1e6 * 26000)
  const month = (usage || []).filter((u) => u.day.slice(0, 7) === new Date().toISOString().slice(0, 7))
  const sum = month.reduce((a, u) => ({ replies: a.replies + u.replies, cost: a.cost + cost(u) }), { replies: 0, cost: 0 })
  return html`<div class="card col"><h2 style="margin:0">🤖 Trợ lý ảo trong "Hỏi shop"</h2>
    <div class="small muted">Trả lời khách ngay, kể cả ngoài giờ: tra sản phẩm, giá, còn hàng, ưu đãi, tư vấn chăm sóc da cơ bản. Không sửa đơn, điểm hay giá.
      Câu khó (khiếu nại, đổi trả, kích ứng da, giữ hàng) tự chuyển cho nhân viên. Nhân viên trả lời một khách thì trợ lý tạm dừng với khách đó.</div>
    ${usage === false && html`<div class="alert warn small text">Chưa chạy file <b>server/tro_ly_ao.sql</b> trong Supabase (SQL Editor). Xem hướng dẫn trong HUONG_DAN_TRO_LY_AO.md.</div>`}
    <label class="row"><input type="checkbox" checked=${f.enabled} onChange=${(e) => set('enabled', e.target.checked)} style="width:auto" /><b>Bật trợ lý ảo</b></label>
    <${Field} label="Mô hình AI">
      <select value=${f.model} onChange=${(e) => set('model', e.target.value)}>
        ${AI_MODELS.map(([k, label, sub, price]) => html`<option value=${k}>${label} · ${sub} · ${price}</option>`)}
      </select><//>
    <div class="grid g2">
      <${Field} label="Tên trợ lý (khách thấy)"><input value=${f.name} maxlength="40" onInput=${(e) => set('name', e.target.value)} /><//>
      <${Field} label="Tạm dừng sau khi nhân viên trả lời (giờ)"><input type="number" min="1" value=${f.pause_hours} onInput=${(e) => set('pause_hours', e.target.value)} /><//>
      <${Field} label="Tối đa câu trả lời / khách / ngày"><input type="number" min="1" value=${f.per_customer_day} onInput=${(e) => set('per_customer_day', e.target.value)} /><//>
      <${Field} label="Tối đa câu trả lời / ngày (cả shop)"><input type="number" min="1" value=${f.total_day} onInput=${(e) => set('total_day', e.target.value)} /><//>
    </div>
    <${Field} label="Hướng dẫn riêng cho trợ lý (giờ mở cửa, chính sách đổi trả, phí giao hàng, điều không được hứa...)">
      <textarea rows="6" maxlength="4000" value=${f.guide} onInput=${(e) => set('guide', e.target.value)}
        placeholder=${'VD:\nShop mở cửa 8h-21h30 mỗi ngày.\nĐổi trả trong 3 ngày nếu còn nguyên tem, có hóa đơn.\nShop không giao hàng, khách ghé shop lấy.'}></textarea><//>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <button class="ghost sm" onClick=${check}>Kiểm tra Worker</button><span class="small muted">${health}</span>
      <div class="grow"></div><button onClick=${save}>Lưu trợ lý ảo</button></div>
    ${usage && html`<div class="small muted">Tháng này: <b>${num(sum.replies)}</b> câu trả lời · chi phí ước tính <b>${num(sum.cost)} đ</b>
      ${usage[0] ? html` · hôm nay ${num(usage[0].day === new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10) ? usage[0].replies : 0)} câu` : ''}</div>`}
  </div>`
}

// Nút tắt máy tính đang mở web. Trình duyệt không tự tắt máy được, nên mỗi máy cài 1 lần file tai/cai-nut-tat-may.cmd:
// file đó đăng ký liên kết bstatmay:// (shutdown /s /t 30) và bshuytatmay:// (shutdown /a) cho tài khoản Windows đang dùng.
export function ShutdownCard() {
  const win = /Windows/i.test(navigator.userAgent) && !/Android|iPhone|iPad/i.test(navigator.userAgent)
  function off() {
    if (!confirm('Tắt máy tính này sau 30 giây?\n\nNhớ lưu công việc đang làm. Bấm "Hủy tắt máy" nếu đổi ý.')) return
    location.href = 'bstatmay://tat'
    toast('Đã gửi lệnh. Nếu trình duyệt hỏi "Mở shutdown.exe?" hãy bấm Mở. Không thấy gì xảy ra: máy này chưa cài nút tắt máy.')
  }
  return html`<div class="card col"><h2 style="margin:0">🖥️ Tắt máy tính</h2>
    <div class="small muted">Tắt chính máy tính đang mở web này (sau 30 giây, hủy được). Mỗi máy cần cài 1 lần:
      tải <a href="tai/cai-nut-tat-may.cmd" download="cai-nut-tat-may.cmd">cai-nut-tat-may.cmd</a>, bấm đúp để chạy (Windows có thể cảnh báo "Windows protected your PC": bấm <b>More info › Run anyway</b>).
      Lần đầu bấm nút, trình duyệt hỏi mở <b>shutdown.exe</b>: tick "Luôn cho phép" rồi bấm Mở. Muốn gỡ: <a href="tai/go-nut-tat-may.cmd" download="go-nut-tat-may.cmd">go-nut-tat-may.cmd</a>.</div>
    ${!win && html`<div class="small bad">Chỉ dùng được trên máy tính Windows.</div>`}
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="danger" disabled=${!win} onClick=${off}>⏻ Tắt máy tính này</button>
      <button class="ghost" disabled=${!win} onClick=${() => { location.href = 'bshuytatmay://huy'; toast('Đã gửi lệnh hủy tắt máy') }}>Hủy tắt máy</button>
    </div>
  </div>`
}

// Mã QR cài app trang khách: in ra dán ở quầy. Khách quét -> màn chào có nút "Cài đặt" (cài ra màn hình chính + bật thông báo)
function qrPoster(storeName) {
  const qr = qrMatrix(KHACH_URL), n = qr.getModuleCount(), cell = 16, q0 = 4 * cell
  const side = n * cell, W = Math.max(side + 2 * q0, 800), H = side + 330, x0 = (W - side) / 2
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H)
  g.fillStyle = '#000'
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect(x0 + k * cell, 160 + r * cell, cell, cell)
  g.textAlign = 'center'; g.fillStyle = '#c2185b'
  g.font = 'bold 54px system-ui, sans-serif'; g.fillText('Quét mã để cài app', W / 2, 80)
  g.fillStyle = '#333'; g.font = '34px system-ui, sans-serif'; g.fillText(storeName, W / 2, 128)
  g.font = '30px system-ui, sans-serif'
  g.fillText('Mở camera điện thoại, quét mã, bấm "Cài đặt"', W / 2, H - 80)
  g.fillText('Nhận ưu đãi, quà tặng và tin nhắn của shop', W / 2, H - 34)
  return c.toDataURL('image/png')
}
function InstallQrCard() {
  const name = app.settings.store_info?.name || 'Mỹ Phẩm Loan Phương'
  const svg = qrMatrix(KHACH_URL).createSvgTag({ cellSize: 6, margin: 12, scalable: true })
  function download() {
    const a = document.createElement('a'); a.href = qrPoster(name); a.download = 'ma-qr-cai-app.png'; a.click()
  }
  function print() {
    const w = window.open('', '_blank')
    if (!w) return toast('Trình duyệt chặn cửa sổ in. Hãy bấm "Tải ảnh" rồi in ảnh.', true)
    w.document.write(`<title>Mã QR cài app</title><style>body{margin:0;display:flex;justify-content:center}img{width:120mm;margin-top:15mm}</style><img src="${qrPoster(name)}">`)
    w.document.close()
    const img = w.document.querySelector('img'), go = () => setTimeout(() => w.print(), 200)
    img.complete ? go() : img.addEventListener('load', go)
  }
  return html`<div class="card col"><h2 style="margin:0">📲 Mã QR cài app trang khách</h2>
    <div class="small muted">In mã này dán ở quầy. Khách quét bằng camera điện thoại sẽ thấy màn đăng nhập có nút <b>Cài đặt</b>: Android cài app ra màn hình chính rồi tự hỏi bật thông báo; iPhone được hướng dẫn "Thêm vào MH chính", mở app lần đầu sẽ hỏi bật thông báo.</div>
    <div class="row" style="gap:16px;align-items:center;flex-wrap:wrap">
      <div style="width:170px;height:170px;background:#fff;border-radius:12px;flex:none" dangerouslySetInnerHTML=${{ __html: svg }}></div>
      <div class="col" style="gap:8px">
        <div class="small" style="word-break:break-all">${KHACH_URL}</div>
        <div class="row" style="gap:8px"><button onClick=${download}>Tải ảnh</button><button class="ghost" onClick=${print}>In</button>
          <button class="ghost" onClick=${() => navigator.clipboard?.writeText(KHACH_URL).then(() => toast('Đã chép đường dẫn'))}>Chép link</button></div>
      </div>
    </div>
  </div>`
}

function WebThemeCard() {
  const wt = app.settings.web_theme || {}
  // bản cũ lưu 'shop3d' như một giao diện: nay là Hồng – kem + bật cửa hàng 3D
  const [cur, setCur] = useState(wt.theme === 'shop3d' ? 'rose' : (wt.theme || 'auto'))
  const [music, setMusic] = useState(wt.music !== false)
  const [shop3d, setShop3d] = useState(wt.theme === 'shop3d' || !!wt.shop3d)
  const [hidden, setHidden] = useState(Array.isArray(wt.hidden) ? wt.hidden : [])
  // Lưu cả bộ cài đặt; moi = true thì đổi mốc "at" để mọi khách đều đổi theo shop
  const luu = (doi, moi, msg) => attempt(async () => {
    await saveSetting('web_theme', { theme: cur, music, shop3d, hidden, ...doi, at: moi ? Date.now() : Number(app.settings.web_theme?.at) || 0 }); return true }, msg)
  async function pick(theme) {
    if (theme === cur) return
    const ok = await luu({ theme }, true, 'Đã đổi giao diện trang khách. Khách mở lại trang là thấy.')
    if (ok !== undefined) setCur(theme)
  }
  async function toggle3d(v) {
    const ok = await luu({ shop3d: v }, true, v ? 'Đã bật cửa hàng 3D. Khách đang mở trang sẽ tự chuyển sang.' : 'Đã tắt cửa hàng 3D. Khách đang mở trang sẽ tự về giao diện thường.')
    if (ok !== undefined) setShop3d(v)
  }
  // Bật/tắt nhạc, ẩn/hiện giao diện không đổi mốc "at", để khách đã tự chọn giao diện trên máy mình không bị đổi lại
  async function toggleMusic(v) {
    const ok = await luu({ music: v }, false, v ? 'Đã bật nhạc nền trên trang khách' : 'Đã tắt nhạc nền trên trang khách. Khách mở lại trang là hết nhạc.')
    if (ok !== undefined) setMusic(v)
  }
  async function toggleHidden(k, hien) {
    const next = hien ? hidden.filter((x) => x !== k) : [...hidden, k]
    const ten = (WEB_THEMES.find((t) => t[0] === k) || [])[1]
    const ok = await luu({ hidden: next }, false, hien ? `Khách đã thấy lại giao diện ${ten}` : `Đã ẩn giao diện ${ten} với khách`)
    if (ok !== undefined) setHidden(next)
  }
  return html`<div class="card col"><h2 style="margin:0">Giao diện trang khách</h2>
    <div class="small muted">Áp dụng cho mọi khách. Khách vẫn tự đổi được trên máy mình; lần sau shop đổi thì lại theo shop.</div>
    <div class="web-themes">${WEB_THEMES.map(([k, label, sub, bg]) => html`<button key=${k} type="button" class=${'web-theme' + (cur === k ? ' on' : '')} onClick=${() => pick(k)}>
      <span class="web-theme-sw" style=${{ background: bg }}></span>
      <span><b>${label}</b>${sub && html`<span class="small muted">${sub}</span>`}</span></button>`)}</div>
    <div class="col" style="gap:6px">
      <b>Giao diện khách được tự chọn</b>
      <span class="small muted">Bỏ chọn để ẩn giao diện đó khỏi mục Giao diện ở trang Thành viên của khách. Khách đang dùng giao diện bị ẩn sẽ về giao diện của shop. Giao diện shop đang dùng thì khách luôn thấy.</span>
      <div class="an-hien">${WEB_THEMES.filter(([k]) => k !== 'auto').map(([k, label, , bg]) => {
        const dang = k === cur
        return html`<label key=${k} class=${'an-hien-o' + (hidden.includes(k) && !dang ? ' an' : '')} title=${dang ? 'Giao diện shop đang dùng, khách luôn thấy' : ''}>
          <input type="checkbox" checked=${dang || !hidden.includes(k)} disabled=${dang} onChange=${(e) => toggleHidden(k, e.target.checked)} />
          <span class="web-theme-sw" style=${{ background: bg, width: '22px', height: '22px', borderRadius: '6px' }}></span>
          <span>${label}${dang && html` <span class="small muted">(đang dùng)</span>`}</span></label>`
      })}</div>
    </div>
    <label class="row" style="gap:10px;cursor:pointer;align-items:flex-start;flex-wrap:nowrap">
      <input type="checkbox" style="width:auto;margin-top:3px" checked=${shop3d} onChange=${(e) => toggle3d(e.target.checked)} />
      <span><b>Dạng cửa hàng 3D</b><span class="small muted" style="display:block">Khách dạo trong một cửa hàng 3D: kệ hàng, bàn bán chạy, quầy giỏ hàng, bảng tin. Cửa hàng được sơn theo giao diện đang chọn ở trên (Giáng sinh có cây thông, quả châu, tuyết rơi; Tết có đèn lồng). Bỏ chọn để dùng giao diện thường.</span></span>
    </label>
    <label class="row" style="gap:10px;cursor:pointer;align-items:flex-start;flex-wrap:nowrap">
      <input type="checkbox" style="width:auto;margin-top:3px" checked=${music} onChange=${(e) => toggleMusic(e.target.checked)} />
      <span><b>🎵 Nhạc nền trên trang khách</b><span class="small muted" style="display:block">Phát khi trang khách đang ở giao diện Giáng sinh hoặc Tết, có nút 🔔 để khách tự tắt. Bỏ chọn để tắt hẳn nhạc và ẩn nút này với mọi khách.</span></span>
    </label>
  </div>`
}
