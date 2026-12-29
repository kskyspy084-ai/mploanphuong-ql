import { html, useState, useRef, useEffect, useMemo, q, sb, vnd, toast, displayName, ProductImg, uploadProductImage, QrIcon, can, allRows, imageServer, importImageToServer } from '../lib.js'
import { CameraScanner, beep } from './pos.js'
import { ProductForm, PhotoCapture } from './products.js'
import { useProductSearch } from '../product-search.js'
import { cachedCatalog, refreshCatalog } from '../catalog.js'

/**
 * Thêm ảnh nhanh: quét mã vạch -> hiện sản phẩm -> Tải ảnh / Chụp ảnh (lưu ngay).
 * Mã chưa có sản phẩm -> mở form Thêm sản phẩm (điền sẵn mã), lưu xong quay lại thêm ảnh.
 */
const clean = (s) => String(s || '').trim()
const safe = (c) => /^[\w.\-]+$/.test(c)

// Sản phẩm đang đi tìm ảnh trên Chrome: nhớ lại để ảnh dán / chia sẻ về được lưu đúng sản phẩm
const PENDING = 'qp-pending'
const getPending = () => { try { return JSON.parse(localStorage.getItem(PENDING) || 'null') } catch { return null } }
const setPending = (p) => { try { p ? localStorage.setItem(PENDING, JSON.stringify({ id: p.id, at: Date.now() })) : localStorage.removeItem(PENDING) } catch { /* bỏ qua */ } }
const SHARE_CACHE = 'qp-share', SHARE_KEY = './qp-shared-image'   // ảnh "Chia sẻ" từ Chrome (sw.js cất vào đây)

/** Ảnh trong bộ nhớ tạm (đã "Sao chép hình ảnh" trên Chrome) -> File; chỉ có đường dẫn ảnh -> trả về đường dẫn */
async function imageFromClipboard() {
  if (!navigator.clipboard?.read) throw new Error('Trình duyệt này chưa cho đọc ảnh từ bộ nhớ tạm. Hãy dùng Tải ảnh.')
  const items = await navigator.clipboard.read()
  for (const it of items) {
    const t = it.types.find((x) => x.startsWith('image/'))
    if (t) { const b = await it.getType(t); return new File([b], 'dan-' + Date.now() + '.' + (t.split('/')[1] || 'png'), { type: t }) }
  }
  for (const it of items) {
    if (it.types.includes('text/plain')) {
      const url = clean(await (await it.getType('text/plain')).text())
      if (/^https?:\/\//i.test(url)) return url
    }
  }
  throw new Error('Bộ nhớ tạm chưa có ảnh. Trên Chrome: nhấn giữ ảnh › Sao chép hình ảnh, rồi bấm Dán ảnh.')
}

/** Mở Google Hình ảnh (tab mới) với tên + dung tích/màu + mã vạch của sản phẩm */
function searchImage(p) {
  const code = clean(p.barcode) || (/^\d{8,14}$/.test(clean(p.sku)) ? clean(p.sku) : '')
  const text = [p.brand && !String(p.name || '').toLowerCase().includes(String(p.brand).toLowerCase()) ? p.brand : '', p.name, p.variant, code]
    .map(clean).filter(Boolean).join(' ')
  try { navigator.clipboard?.writeText(text) } catch { /* bỏ qua */ }
  window.open('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(text), '_blank', 'noopener')
}

async function findByCode(code) {
  const c = clean(code)
  if (!c || !safe(c)) return []
  const [ps, us] = await Promise.all([
    q(sb.from('products').select('*').or(`sku.ilike.${c},barcode.eq.${c}`).limit(5)),
    q(sb.from('product_units').select('product_id').or(`sku.ilike.${c},barcode.eq.${c}`).eq('active', true).limit(5))
  ])
  const ids = us.map((u) => u.product_id).filter((id) => !ps.some((p) => Number(p.id) === Number(id)))
  const more = ids.length ? await q(sb.from('products').select('*').in('id', ids)) : []
  return [...ps, ...more]
}

export function QuickPhoto({ params = [] }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [product, setProduct] = useState(null)       // sản phẩm đang thêm ảnh
  const [detail, setDetail] = useState(null)          // { C, id }: khung chi tiết sản phẩm đang mở
  async function openDetail() {
    if (!product) return
    try { const M = await import('./products.js'); setDetail({ C: M.ProductDetailPopup, id: product.id }) }
    catch (e) { toast('Chưa mở được chi tiết sản phẩm: ' + (e.message || e), true) }
  }
  /** Sửa sản phẩm trong khung chi tiết xong: lấy lại tên / giá / mã mới */
  async function refreshProduct() {
    if (!product) return
    const r = await q(sb.from('products').select('*').eq('id', product.id)).catch(() => null)
    if (r?.[0]) setProduct((o) => (o && o.id === r[0].id ? { ...o, ...r[0] } : o))
  }
  const [choices, setChoices] = useState(null)       // nhiều sản phẩm trùng mã
  const [creating, setCreating] = useState(null)     // mở form thêm sản phẩm với mã này
  const [cats, setCats] = useState([])
  const [uploading, setUploading] = useState(false)
  const [shooting, setShooting] = useState(false)
  const [done, setDone] = useState([])               // ảnh đã thêm trong phiên này
  const [missing, setMissing] = useState(null)       // sản phẩm đang bán chưa có ảnh (danh sách)
  const [shown, setShown] = useState(60)
  const [sharedFile, setSharedFile] = useState(null) // ảnh chia sẻ về khi chưa biết lưu cho sản phẩm nào
  const ref = useRef()
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const allowed = can('products')

  // Danh sách chưa có ảnh lấy từ danh mục lưu trên máy (hiện ngay), rồi thay bằng bản mới tải ở nền.
  // touched: sản phẩm vừa thêm / xóa ảnh trong lúc bản mới đang về -> giữ theo thao tác trên máy
  const touched = useRef(new Map())
  const pickMissing = (d) => d.products.filter((p) => touched.current.has(p.id) ? !touched.current.get(p.id) : !p.image_url)
  async function countMissing() {
    try {
      const old = await cachedCatalog()
      if (old) { setMissing((m) => m ?? pickMissing(old)); setCats((c) => (c.length ? c : old.cats || [])) }
      const d = await refreshCatalog(true)
      setMissing(pickMissing(d)); setCats(d.cats || [])
    } catch (e) { toast('Không tải được danh sách chưa có ảnh: ' + e.message, true) }
  }
  // Lọc theo trạng thái kinh doanh (nhớ lựa chọn trên máy)
  const [status, setStatusRaw] = useState(() => { try { return localStorage.getItem('qp-status') || 'active' } catch { return 'active' } })
  const setStatus = (v) => { setStatusRaw(v); try { localStorage.setItem('qp-status', v) } catch { /* bỏ qua */ } }
  // Lọc theo tồn kho (nhớ lựa chọn trên máy)
  const [stockF, setStockRaw] = useState(() => { try { return localStorage.getItem('qp-stock') || 'all' } catch { return 'all' } })
  const setStockF = (v) => { setStockRaw(v); try { localStorage.setItem('qp-stock', v) } catch { /* bỏ qua */ } }
  const isStatus = (p, k) => k === 'all' || (k === 'active' ? p.active : !p.active)
  const isStock = (p, k) => k === 'all' || (k === 'in') === (Number(p.stock) > 0)
  const byStatus = useMemo(() => (missing || []).filter((p) => isStatus(p, status) && isStock(p, stockF)), [missing, status, stockF])
  // Số trên mỗi nút tính theo lựa chọn của hàng lọc còn lại
  const statusCount = (k, st = stockF) => (missing || []).filter((p) => isStatus(p, k) && isStock(p, st)).length
  const stockCount = (k) => (missing || []).filter((p) => isStatus(p, status) && isStock(p, k)).length
  // Gõ vào ô mã -> lọc danh sách theo tên / chủ đề / mã / mã vạch
  const find = useProductSearch(missing)
  const filtered = useMemo(() => {
    if (!code.trim()) return byStatus
    const ok = new Set(byStatus.map((p) => p.id))
    return find(code).direct.filter((p) => ok.has(p.id))
  }, [byStatus, code, find])
  useEffect(() => setShown(60), [code, status, stockF])
  // Quay lại từ Chrome mà đang tìm ảnh cho sản phẩm nào -> mở lại sản phẩm đó; có ảnh "Chia sẻ" về -> lưu luôn
  useEffect(() => {
    (async () => {
      const pend = getPending()
      let target = null
      if (pend && Date.now() - pend.at < 6 * 3600000) {
        try { target = (await q(sb.from('products').select('*').eq('id', pend.id)))[0] || null } catch { /* bỏ qua */ }
        if (target) setProduct(target)
      }
      if (params[0] === 'shared' && 'caches' in window) {
        try {
          const cache = await caches.open(SHARE_CACHE)
          const res = await cache.match(SHARE_KEY)
          if (res) {
            await cache.delete(SHARE_KEY)
            const blob = await res.blob()
            const file = new File([blob], 'chia-se-' + Date.now() + '.jpg', { type: blob.type || 'image/jpeg' })
            if (target) await savePhoto(file, target)
            else { setSharedFile(file); toast('Đã nhận ảnh. Chọn hoặc quét sản phẩm để lưu ảnh này.') }
          }
        } catch (e) { toast('Không đọc được ảnh chia sẻ: ' + e.message, true) }
        history.replaceState(null, '', '#/quick-photo')
      }
    })()
  }, [])
  useEffect(() => {
    countMissing()
  }, [])

  async function lookup(raw, fromCamera = false) {
    const c = clean(raw ?? code)
    if (!c) return
    if (!safe(c)) return toast('Mã chỉ gồm chữ, số, dấu "-", "." hoặc "_"', true)
    setBusy(true); setChoices(null)
    try {
      const list = await findByCode(c)
      if (!fromCamera) beep()
      if (list.length === 1) setProduct(list[0])
      else if (list.length > 1) { setProduct(null); setChoices(list) }
      else {
        setProduct(null)
        if (!allowed) toast(`Chưa có sản phẩm mã ${c}. Tài khoản chưa có quyền thêm sản phẩm.`, true)
        else setCreating(c)
      }
    } catch (e) { toast(e.message, true) } finally { setBusy(false); setCode('') }
  }

  async function savePhoto(file, target = product) {
    if (!file || !target) return
    setUploading(true)
    try {
      const url = typeof file === 'string'
        ? await importFromUrl(file, target)
        : await uploadProductImage(file, target.sku || target.name)
      await q(sb.from('products').update({ image_url: url }).eq('id', target.id))
      const had = !!target.image_url
      const p = { ...target, image_url: url }
      setPending(null)
      setProduct(p)
      setDone((d) => [p, ...d.filter((x) => x.id !== p.id)].slice(0, 30))
      touched.current.set(p.id, true)
      if (!had) setMissing((m) => (m ? m.filter((x) => x.id !== p.id) : m))
      toast('Đã lưu ảnh cho ' + displayName(p))
    } catch (e) { toast(e.message, true) } finally { setUploading(false) }
  }
  // Đường dẫn ảnh: máy chủ ảnh riêng tải hộ; không có thì thử tải thẳng (nhiều trang chặn)
  async function importFromUrl(url, target) {
    if (imageServer()) return importImageToServer(url, target.sku || target.name)
    let blob
    try { const r = await fetch(url); if (!r.ok) throw new Error(); blob = await r.blob() } catch {
      throw new Error('Trang ảnh không cho tải trực tiếp. Trên Chrome hãy nhấn giữ ảnh › Sao chép hình ảnh (không phải địa chỉ ảnh), rồi Dán ảnh.')
    }
    return uploadProductImage(new File([blob], 'url.jpg', { type: blob.type || 'image/jpeg' }), target.sku || target.name)
  }
  async function pasteImage() {
    try { await savePhoto(await imageFromClipboard()) } catch (e) { toast(e.message, true) }
  }
  // Máy tính: Ctrl+V khi đang mở một sản phẩm
  useEffect(() => {
    const onPaste = (e) => {
      if (!product || uploading) return
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'))
      if (f) { e.preventDefault(); savePhoto(f); return }
      const t = clean(e.clipboardData?.getData('text'))
      if (/^https?:\/\/\S+$/i.test(t) && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); savePhoto(t) }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [product, uploading])
  function findImage(p) { setPending(p); setProduct(p); setChoices(null); searchImage(p) }
  const pick = (e) => { const f = e.target.files?.[0]; e.target.value = ''; savePhoto(f) }
  async function removePhoto() {
    if (!product?.image_url || !confirm('Bỏ ảnh của sản phẩm này?')) return
    try { await q(sb.from('products').update({ image_url: '' }).eq('id', product.id)); const p = { ...product, image_url: '' }; touched.current.set(p.id, false); setProduct(p); setMissing((m) => (m ? [p, ...m.filter((x) => x.id !== p.id)] : m)); toast('Đã bỏ ảnh') }
    catch (e) { toast(e.message, true) }
  }
  function next() { setProduct(null); setChoices(null); setCode(''); if (touch) setScanning(true); else ref.current?.focus() }

  const camBtn = touch
    ? html`<label class=${'qp-btn' + (uploading ? ' off' : '')}><span class="qp-ic">📸</span>Chụp ảnh<input type="file" accept="image/*" capture="environment" hidden disabled=${uploading} onChange=${pick} /></label>`
    : html`<button type="button" class="qp-btn" disabled=${uploading} onClick=${() => setShooting(true)}><span class="qp-ic">📸</span>Chụp ảnh</button>`

  return html`<div class="col qp" style="max-width:640px">
    <div class="row" style="align-items:baseline"><h1 style="margin:0" class="grow">Thêm ảnh nhanh</h1>
      ${missing && html`<span class="muted small">${statusCount('active', 'all')} sản phẩm đang bán chưa có ảnh</span>`}</div>
    <div class="muted small">Quét mã vạch trên hộp sản phẩm → chụp hoặc tải ảnh. Ảnh lưu ngay, hiện trên web khách và màn bán hàng. Mã chưa có thì thêm sản phẩm mới.</div>

    <button type="button" class="qp-scan" disabled=${busy} onClick=${() => setScanning(true)}><${QrIcon} size=${28} />${busy ? 'Đang tìm…' : 'Quét mã vạch bằng camera'}</button>
    <div class="row" style="flex-wrap:nowrap;gap:6px"><input ref=${ref} class="grow" style="min-width:0" placeholder="Hoặc dùng máy quét / gõ mã rồi Enter" value=${code} autocapitalize="characters"
      onInput=${(e) => setCode(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); lookup() } }} />
      <button disabled=${busy || !code.trim()} onClick=${() => lookup()}>Tìm</button></div>

    ${choices && html`<div class="card col"><b>Mã này có ${choices.length} sản phẩm, chọn một:</b>
      ${choices.map((p) => html`<button type="button" class="qp-choice" key=${p.id} onClick=${() => { setProduct(p); setChoices(null) }}>
        <${ProductImg} p=${p} size=${44} /><span class="grow" style="text-align:left">${displayName(p)}<div class="muted small">${p.sku}${p.barcode ? ' · ' + p.barcode : ''}</div></span></button>`)}</div>`}

    ${sharedFile && !product && html`<div class="card small">📥 Đã nhận 1 ảnh chia sẻ từ Chrome. Chọn sản phẩm trong danh sách hoặc quét mã để lưu ảnh này.</div>`}
    ${product && html`<div class="card col qp-card">
      <div class="qp-photo">${product.image_url
        ? html`<img src=${product.image_url} alt=${product.name} />`
        : html`<div class="qp-empty"><span>📷</span>Chưa có ảnh</div>`}
        ${uploading && html`<div class="qp-wait">Đang tải ảnh lên…</div>`}</div>
      <div><button type="button" class="qp-name" title="Xem chi tiết sản phẩm" onClick=${openDetail}>${displayName(product)} <span aria-hidden="true">›</span></button>
        <div class="muted small">${product.sku}${product.barcode && product.barcode !== product.sku ? ' · ' + product.barcode : ''} · ${vnd(product.sale_price)}${product.active ? '' : ' · ngừng bán'}</div></div>
      ${allowed ? html`<div class="qp-acts">
        ${camBtn}
        <label class=${'qp-btn' + (uploading ? ' off' : '')}><span class="qp-ic">🖼️</span>Tải ảnh<input type="file" accept="image/*" hidden disabled=${uploading} onChange=${pick} /></label>
        <button type="button" class="qp-btn wide" disabled=${uploading} onClick=${pasteImage}><span class="qp-ic">📋</span>Dán ảnh đã sao chép từ Chrome</button>
      </div>
      ${sharedFile && html`<button type="button" class="qp-btn wide" disabled=${uploading} onClick=${() => { const f = sharedFile; setSharedFile(null); savePhoto(f) }}><span class="qp-ic">📥</span>Lưu ảnh vừa chia sẻ cho sản phẩm này</button>`}` : html`<div class="bad small">Tài khoản chưa có quyền sửa sản phẩm.</div>`}
      <div class="row"><button class="ghost sm" onClick=${() => findImage(product)}>🔎 Tìm ảnh trên Google</button>${product.image_url && allowed && html`<button class="ghost sm" disabled=${uploading} onClick=${removePhoto}>Bỏ ảnh</button>`}
        <span class="grow"></span><button class="soft" disabled=${uploading} onClick=${next}>Quét mã tiếp →</button></div>
    </div>`}

    ${detail && html`<${detail.C} id=${detail.id} onClose=${() => setDetail(null)} onChanged=${refreshProduct} />`}
    ${done.length > 0 && html`<div class="col" style="gap:6px"><b>Đã thêm ảnh trong lần này (${done.length})</b>
      <div class="qp-done">${done.map((p) => html`<button type="button" key=${p.id} title=${displayName(p)} onClick=${() => setProduct(p)}><${ProductImg} p=${p} size=${64} /></button>`)}</div></div>`}

    <div class="col" style="gap:6px">
      <div class="row"><b class="grow">Sản phẩm chưa có ảnh${missing ? ` (${code.trim() ? filtered.length + ' / ' : ''}${byStatus.length})` : ''}</b>
        ${code.trim() && html`<span class="muted small">đang lọc theo “${code.trim()}”</span>`}</div>
      <div class="qp-status" role="radiogroup" aria-label="Trạng thái kinh doanh">
        ${[['active', 'Đang kinh doanh'], ['inactive', 'Ngừng bán'], ['all', 'Tất cả']].map(([k, l]) => html`<button type="button" key=${k} role="radio" aria-checked=${status === k}
          class=${status === k ? 'on' : ''} onClick=${() => setStatus(k)}>${l}${missing ? ` (${statusCount(k)})` : ''}</button>`)}
      </div>
      <div class="qp-status" role="radiogroup" aria-label="Tồn kho">
        ${[['all', 'Tất cả tồn kho'], ['in', 'Còn hàng'], ['out', 'Hết hàng']].map(([k, l]) => html`<button type="button" key=${k} role="radio" aria-checked=${stockF === k}
          class=${stockF === k ? 'on' : ''} onClick=${() => setStockF(k)}>${l}${missing ? ` (${stockCount(k)})` : ''}</button>`)}
      </div>
      ${!missing ? html`<div class="muted small">Đang tải danh sách…</div>`
        : filtered.length === 0 ? html`<div class="muted small">${byStatus.length ? 'Không có sản phẩm khớp. Bấm Enter để tìm theo mã.'
          : stockF !== 'all' ? `Không có sản phẩm ${stockF === 'in' ? 'còn hàng' : 'hết hàng'} nào thiếu ảnh.`
          : status === 'inactive' ? 'Không có sản phẩm ngừng kinh doanh nào thiếu ảnh.' : status === 'active' ? 'Tất cả sản phẩm đang bán đã có ảnh 🎉' : 'Tất cả sản phẩm đã có ảnh 🎉'}</div>`
        : html`<div class="qp-list">${filtered.slice(0, shown).map((p) => html`<div class=${'qp-row' + (product?.id === p.id ? ' on' : '')} key=${p.id}>
            <button type="button" class="qp-row-main" onClick=${() => { setProduct(p); setChoices(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
              <span class="qp-row-ic">📷</span>
              <span class="grow" style="min-width:0;text-align:left"><span class="qp-row-n">${displayName(p)}</span>
                <span class="muted small">${!p.active && status !== 'inactive' ? '⏸ Ngừng bán · ' : ''}${p.sku}${p.barcode && p.barcode !== p.sku ? ' · ' + p.barcode : ''} · ${Number(p.stock) > 0 ? `Tồn ${p.stock}` : 'Hết hàng'} · ${vnd(p.sale_price)}</span></span></button>
            <div class="qp-row-acts">
              <button type="button" class="qp-row-btn find" title="Tìm ảnh trên Google" onClick=${() => findImage(p)}>🔎 Tìm ảnh</button>
              <button type="button" class="qp-row-btn" onClick=${() => { setProduct(p); setChoices(null); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Thêm ảnh ›</button>
            </div></div>`)}</div>
          ${filtered.length > shown && html`<button class="ghost" onClick=${() => setShown(shown + 100)}>Xem thêm (${filtered.length - shown} sản phẩm)</button>`}`}
    </div>

    ${scanning && html`<${CameraScanner} title="Quét mã vạch sản phẩm" onClose=${() => setScanning(false)} onDetected=${(c) => { setScanning(false); lookup(c, true) }} />`}
    ${shooting && html`<${PhotoCapture} onClose=${() => setShooting(false)} onShot=${(f) => { setShooting(false); savePhoto(f) }} />`}
    ${creating && html`<${ProductForm} cats=${cats}
      initial=${{ sku: creating, barcode: /^\d{6,}$/.test(creating) ? creating : '' }}
      onClose=${() => setCreating(null)}
      onSaved=${async (r) => {
        setCreating(null)
        try { const rows = await q(sb.from('products').select('*').eq('id', r.id)); if (rows[0]) { setProduct(rows[0]); countMissing() } } catch { /* bỏ qua */ }
      }} />`}
  </div>`
}
