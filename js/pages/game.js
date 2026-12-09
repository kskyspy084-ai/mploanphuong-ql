// Mục "Mini game" cho nhân viên: bảng xếp hạng (kèm SĐT để trao quà), số ván / người chơi theo ngày, mở game để chơi cùng khách.
import { html, useState, useEffect, sb, rpc, num, fmtDate, fmtDateTime, Chips, Stat, toast, Modal, Field, DateInput, can, dayStart } from '../lib.js'

const PERIODS = [['week', 'Tuần này'], ['month', 'Tháng này'], ['all', 'Tất cả']]

/** Mở trang game ở thẻ mới, tự đăng nhập bằng tài khoản nhân viên đang dùng */
export async function openGame() {
  const w = window.open('about:blank', '_blank')
  try {
    const { data } = await sb.auth.getSession()
    const tok = data.session?.access_token
    const url = new URL('game/', location.href).href + (tok ? '#app_token=' + tok : '')
    if (w) w.location.href = url; else location.href = url
  } catch (e) { if (w) w.close(); toast(e.message || String(e), true) }
}

export function Game() {
  const [period, setPeriod] = useState('week')
  const [rows, setRows] = useState(null)
  const [stats, setStats] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { rpc('game_admin_stats', { p_days: 14 }).then(setStats).catch((e) => setError(e.message)) }, [])
  useEffect(() => { setRows(null); rpc('game_admin_leaderboard', { p_period: period }).then(setRows).catch((e) => { setError(e.message); setRows([]) }) }, [period])
  const today = stats?.days?.find((d) => d.day === new Date().toLocaleDateString('sv-SE'))
  return html`<div class="col" style="max-width:1000px">
    <div class="row"><h1 class="grow" style="margin:0">🃏 Mini game Tiến lên</h1>
      <button onClick=${openGame}>Mở game</button></div>
    <div class="muted small">Khách chơi trong app khách (ô "Mini game Tiến lên" ở trang chủ) hoặc tại <b>${new URL('game/', location.href).href}</b>.
      Chỉ chơi vui, không cược. Nhân viên bấm <b>Mở game</b> để chơi cùng khách bằng tài khoản nhân viên.</div>
    ${error && html`<div class="card" style="border-color:#e11d48;color:#9f1239">${/game_admin/.test(error) ? 'Máy chủ chưa có chức năng này: chạy file server/tienlen_quanly.sql trên Supabase.' : error}</div>`}
    <div class="grid g4">
      <${Stat} label="Ván hôm nay" value=${num(today?.hands || 0)} sub=${`${num(today?.players || 0)} người chơi`} />
      <${Stat} label="Đang chơi" value=${num(stats?.playing_now || 0)} sub=${`${num(stats?.open_rooms || 0)} bàn đang chờ người`} />
      <${Stat} label="Tổng số ván" value=${num(stats?.total_hands || 0)} />
      <${Stat} label="Tổng người chơi" value=${num(stats?.total_players || 0)} />
    </div>
    <div class="card col">
      <div class="row"><b class="grow">🏆 Bảng xếp hạng</b><${Chips} items=${PERIODS} value=${period} onChange=${setPeriod} /></div>
      <div class="small muted">Điểm mỗi ván: về Nhất được (số người − 1) điểm, mỗi hạng sau ít hơn 1 điểm, Bét 0 điểm. Chỉ tính ván chơi với người.</div>
      ${rows == null ? html`<div class="muted">Đang tải...</div>` : !rows.length ? html`<div class="muted">Chưa có ván nào trong kỳ này.</div>`
        : html`<div class="table-wrap"><table><thead><tr><th>#</th><th>Người chơi</th><th>Số điện thoại</th><th class="right">Điểm</th><th class="right">Nhất</th><th class="right">Ván</th><th>Chơi gần nhất</th></tr></thead>
          <tbody>${rows.map((r, i) => html`<tr><td>${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</td><td><b>${r.name}</b>${r.staff ? html` <span class="tag pri">nhân viên</span>` : ''}</td>
            <td>${r.phone ? html`<a href=${'tel:' + r.phone}>${r.phone}</a>` : '-'}</td><td class="right"><b>${num(r.points)}</b></td><td class="right">${num(r.wins)}</td>
            <td class="right">${num(r.games)}</td><td class="small">${fmtDateTime(r.last)}</td></tr>`)}</tbody></table></div>`}
    </div>
    <${Seasons} />
    ${stats?.days?.length > 0 && html`<div class="card col"><b>14 ngày gần nhất</b>
      <div class="table-wrap"><table><thead><tr><th>Ngày</th><th class="right">Số ván</th><th class="right">Người chơi</th></tr></thead>
        <tbody>${stats.days.map((d) => html`<tr><td>${d.day.split('-').reverse().join('/')}</td><td class="right">${num(d.hands)}</td><td class="right">${num(d.players)}</td></tr>`)}</tbody></table></div></div>`}
  </div>`
}

// ---------- Giải đấu: thiết lập luật, xem bảng điểm, tổng kết & trao quà ----------
const STATUS = { active: ['Đang diễn ra', 'ok'], awarded: ['Đã trao giải', 'pri'], cancelled: ['Đã hủy', 'bad'] }
const signed = (n) => (n > 0 ? '+' : '') + n

function Seasons() {
  const [list, setList] = useState(null)
  const [sel, setSel] = useState(null)
  const [editing, setEditing] = useState(null)
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const manage = can('loyalty')
  useEffect(() => { rpc('game_season_list').then((l) => { setList(l); if (!sel && l.length) setSel(l[0].id) }).catch((e) => { setList([]); toast(/game_season/.test(e.message) ? 'Máy chủ chưa có chức năng Giải đấu: chạy server/tienlen_giai.sql trên Supabase' : e.message, true) }) }, [tick])
  useEffect(() => { if (!sel) return; setRows(null); rpc('game_season_standings', { p_season: sel }).then(setRows).catch((e) => { toast(e.message, true); setRows([]) }) }, [sel, tick])
  const s = (list || []).find((x) => x.id === sel)
  const now = Date.now()
  async function award() {
    if (!s) return
    const early = s.end_at > now
    if (!confirm((early ? 'Giải CHƯA hết hạn (' + fmtDate(s.end_at) + '). ' : '') + `Tổng kết giải "${s.name}" và trao quà cho người đạt giải?\nKhách nhận phiếu quà trong app (mục Quà của tôi) và thông báo riêng. Sau khi trao không sửa giải được nữa.`)) return
    setBusy(true)
    try { const r = await rpc('game_season_award', { p_season: s.id }); toast(`Đã trao ${r.filter((x) => x.ok).length} phần quà`); setTick((t) => t + 1) }
    catch (e) { toast(e.message, true) } finally { setBusy(false) }
  }
  return html`<div class="card col">
    <div class="row"><b class="grow">🏆 Giải đấu (tính điểm để trao quà)</b>
      ${manage && html`<button class="sm" onClick=${() => setEditing({})}>+ Tạo giải mới</button>`}</div>
    <div class="small muted">Mỗi người được điểm khởi đầu, chơi với người thì được cộng / trừ theo hạng mỗi ván, tối đa số ván do shop đặt. Hết giải, bấm <b>Tổng kết & trao quà</b>:
      người đạt giải nhận phiếu quà trong app khách (mục <b>Quà của tôi</b>) kèm thông báo riêng. Khi khách đến mua, quét mã phiếu (Quét mã app khách) rồi giảm giá / tặng quà như nội dung giải.</div>
    ${list == null ? html`<div class="muted">Đang tải...</div>` : !list.length ? html`<div class="muted">Chưa có giải nào.${manage ? ' Bấm "Tạo giải mới".' : ''}</div>` : html`
      <div class="chips">${list.map((x) => html`<button class=${'chip' + (sel === x.id ? ' on' : '')} onClick=${() => setSel(x.id)}>${x.name}</button>`)}</div>`}
    ${s && html`<div class="col" style="gap:8px">
      <div class="row">
        <span class=${'tag ' + (STATUS[s.status] || ['', ''])[1]}>${s.status === 'active' && s.end_at < now ? 'Đã hết hạn, chờ tổng kết' : (STATUS[s.status] || [s.status])[0]}</span>
        <span class="small grow">${fmtDate(s.start_at)} – ${fmtDate(s.end_at)} • ${num(s.players)} người • khởi đầu ${num(s.start_points)} điểm • tối đa ${s.max_hands} ván${s.min_hands ? ` • xét giải từ ${s.min_hands} ván` : ''}
          • Nhất ${signed(s.pts_first)}, Nhì ${signed(s.pts_second)}, Ba ${signed(s.pts_third)}, Bét ${signed(s.pts_last)}
          ${s.pts_chop_heo != null ? `• bị chặt: heo đen −${s.pts_chop_heo}, heo đỏ −${s.pts_chop_heo_do}, tứ quý/đôi thông −${s.pts_chop_bomb}` : ''}</span>
        ${manage && s.status !== 'awarded' && html`<button class="ghost sm" onClick=${() => setEditing(s)}>Sửa</button>`}
        ${manage && s.status === 'active' && html`<button class="sm" disabled=${busy} onClick=${award}>Tổng kết & trao quà</button>`}
      </div>
      ${s.prizes?.length > 0 && html`<div class="small">${s.prizes.map((p) => html`<div>🎁 ${p.from === p.to ? `Hạng ${p.from}` : `Hạng ${p.from}–${p.to}`}: <b>${p.title}</b>${p.detail ? ` – ${p.detail}` : ''} (dùng trong ${p.days || 30} ngày)</div>`)}</div>`}
      ${s.status === 'awarded' && s.awards && html`<div class="card" style="background:var(--pri-soft)"><b>Kết quả trao quà ${fmtDateTime(s.awarded_at)}</b>
        ${s.awards.map((a) => html`<div class="small">${a.ok ? '✅' : '⚠️'} Hạng ${a.rank} • ${a.name} ${a.phone ? `(${a.phone})` : ''} • ${a.prize}${a.ok ? ` • mã ${a.code}` : ` • ${a.reason}`}</div>`)}</div>`}
      ${rows == null ? html`<div class="muted">Đang tải bảng điểm...</div>` : !rows.length ? html`<div class="muted">Chưa có ai tham gia giải.</div>` : html`<div class="table-wrap"><table>
        <thead><tr><th>#</th><th>Người chơi</th><th>SĐT</th><th class="right">Điểm</th><th class="right">Nhất</th><th class="right">Ván</th><th>Giải dự kiến</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr><td>${r.rank}</td><td><b>${r.name}</b>${r.staff ? html` <span class="tag pri">nhân viên</span>` : ''}${!r.eligible ? html` <span class="small muted">(chưa đủ ván)</span>` : ''}</td>
          <td>${r.phone || '-'}${r.phone && !r.customer_id && !r.staff ? html` <span class="tag warn" title="Khách chưa xác minh tài khoản tại shop nên không nhận phiếu quà tự động">chưa xác minh</span>` : ''}</td>
          <td class="right"><b>${num(r.points)}</b></td><td class="right">${r.wins}</td><td class="right">${r.hands}</td><td>${r.prize || ''}</td></tr>`)}</tbody></table></div>`}
    </div>`}
    ${editing && html`<${SeasonForm} season=${editing} onClose=${() => setEditing(null)} onSaved=${(id) => { setEditing(null); setSel(id); setTick((t) => t + 1) }} />`}
  </div>`
}

function SeasonForm({ season, onClose, onSaved }) {
  const isNew = !season.id
  const today = dayStart()
  const [f, setF] = useState(() => ({
    name: season.name || 'Giải Tiến lên tháng ' + (new Date().getMonth() + 1),
    start_at: season.start_at || today, end_at: season.end_at || today + 30 * 86400000 - 1,
    start_points: season.start_points ?? 1000, max_hands: season.max_hands ?? 100, min_hands: season.min_hands ?? 10,
    pts_first: season.pts_first ?? 30, pts_second: season.pts_second ?? 10, pts_third: season.pts_third ?? -10, pts_last: season.pts_last ?? -30,
    pts_chop_heo: season.pts_chop_heo ?? 10, pts_chop_heo_do: season.pts_chop_heo_do ?? 20, pts_chop_bomb: season.pts_chop_bomb ?? 30,
    prizes: season.prizes?.length ? season.prizes : [{ from: 1, to: 1, title: 'Phiếu giảm 30%', detail: 'Giảm 30% cho 1 đơn hàng', days: 30 },
      { from: 2, to: 2, title: 'Phiếu giảm 20%', detail: 'Giảm 20% cho 1 đơn hàng', days: 30 }, { from: 3, to: 3, title: 'Phiếu giảm 10%', detail: 'Giảm 10% cho 1 đơn hàng', days: 30 }],
    note: season.note || '', status: season.status || 'active'
  }))
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e })
  const setN = (k) => (e) => setF({ ...f, [k]: Number(e.target.value) || 0 })
  const setP = (i, k, v) => setF({ ...f, prizes: f.prizes.map((p, j) => (j === i ? { ...p, [k]: v } : p)) })
  async function save() {
    setBusy(true)
    try {
      const prizes = f.prizes.filter((p) => p.title?.trim()).map((p) => ({ from: Number(p.from) || 1, to: Math.max(Number(p.to) || 1, Number(p.from) || 1), title: p.title.trim(), detail: (p.detail || '').trim(), days: Number(p.days) || 30 }))
      const id = await rpc('game_season_save', { p: { ...f, id: season.id || null, prizes } })
      toast('Đã lưu giải'); onSaved(id)
    } catch (e) { toast(e.message, true) } finally { setBusy(false) }
  }
  return html`<${Modal} title=${isNew ? 'Tạo giải mới' : 'Sửa giải'} onClose=${onClose} wide>
    <div class="col">
      <${Field} label="Tên giải"><input value=${f.name} onInput=${set('name')} /><//>
      <div class="grid g2">
        <${Field} label="Bắt đầu"><${DateInput} value=${f.start_at} onChange=${(v) => setF({ ...f, start_at: v })} /><//>
        <${Field} label="Kết thúc (hết ngày)"><${DateInput} value=${f.end_at} onChange=${(v) => setF({ ...f, end_at: v + 86400000 - 1 })} /><//>
      </div>
      <div class="grid g3">
        <${Field} label="Điểm khởi đầu mỗi người"><input type="number" min="1" value=${f.start_points} onInput=${setN('start_points')} /><//>
        <${Field} label="Số ván tối đa được tính"><input type="number" min="1" value=${f.max_hands} onInput=${setN('max_hands')} /><//>
        <${Field} label="Số ván tối thiểu để xét giải"><input type="number" min="0" value=${f.min_hands} onInput=${setN('min_hands')} /><//>
      </div>
      <div class="small muted">Điểm cộng / trừ mỗi ván theo thứ hạng (bàn 2 người: chỉ có Nhất và Bét; bàn 3 người: Nhất, Nhì, Bét):</div>
      <div class="grid g4">
        <${Field} label="Về Nhất"><input type="number" value=${f.pts_first} onInput=${setN('pts_first')} /><//>
        <${Field} label="Về Nhì"><input type="number" value=${f.pts_second} onInput=${setN('pts_second')} /><//>
        <${Field} label="Về Ba"><input type="number" value=${f.pts_third} onInput=${setN('pts_third')} /><//>
        <${Field} label="Về Bét"><input type="number" value=${f.pts_last} onInput=${setN('pts_last')} /><//>
      </div>
      <div class="small muted">Trừ điểm ngay trong ván khi bị chặt (người chặt được cộng đúng số đó; chặt đôi heo tính cả 2 lá; chặt chồng tính như lần chặt mới):</div>
      <div class="grid g3">
        <${Field} label="Bị chặt heo đen (♠ ♣)"><input type="number" min="0" value=${f.pts_chop_heo} onInput=${setN('pts_chop_heo')} /><//>
        <${Field} label="Bị chặt heo đỏ (♦ ♥)"><input type="number" min="0" value=${f.pts_chop_heo_do} onInput=${setN('pts_chop_heo_do')} /><//>
        <${Field} label="Bị chặt tứ quý / đôi thông"><input type="number" min="0" value=${f.pts_chop_bomb} onInput=${setN('pts_chop_bomb')} /><//>
      </div>
      <b>Giải thưởng</b>
      <div class="small muted">Người đạt giải nhận phiếu quà (mã QT-...) trong app khách. Nhân viên quét mã khi khách mua hàng rồi giảm giá / tặng quà đúng nội dung.</div>
      ${f.prizes.map((p, i) => html`<div class="row" style="align-items:flex-end">
        <label class="f" style="width:70px">Từ hạng<input type="number" min="1" value=${p.from} onInput=${(e) => setP(i, 'from', e.target.value)} /></label>
        <label class="f" style="width:70px">Đến hạng<input type="number" min="1" value=${p.to} onInput=${(e) => setP(i, 'to', e.target.value)} /></label>
        <label class="f grow">Tên quà<input value=${p.title} onInput=${(e) => setP(i, 'title', e.target.value)} placeholder="VD: Phiếu giảm 30%" /></label>
        <label class="f grow">Nội dung<input value=${p.detail || ''} onInput=${(e) => setP(i, 'detail', e.target.value)} placeholder="VD: Giảm 30% tối đa 100.000đ" /></label>
        <label class="f" style="width:80px">Hạn (ngày)<input type="number" min="1" value=${p.days || 30} onInput=${(e) => setP(i, 'days', e.target.value)} /></label>
        <button class="ghost sm" onClick=${() => setF({ ...f, prizes: f.prizes.filter((_, j) => j !== i) })}>✕</button>
      </div>`)}
      <button class="ghost sm" style="align-self:flex-start" onClick=${() => { const last = f.prizes[f.prizes.length - 1]; const n = last ? Number(last.to) + 1 : 1; setF({ ...f, prizes: [...f.prizes, { from: n, to: n, title: '', detail: '', days: 30 }] }) }}>+ Thêm giải</button>
      <${Field} label="Ghi chú hiện cho khách (không bắt buộc)"><input value=${f.note} onInput=${set('note')} placeholder="VD: Nhận quà tại shop trước 31/12" /><//>
      ${!isNew && html`<${Field} label="Trạng thái"><select value=${f.status} onChange=${set('status')}><option value="active">Đang diễn ra</option><option value="cancelled">Hủy giải</option></select><//>`}
      <div class="small muted">Điểm giải là điểm ảo trong game, chỉ tính ván chơi với người, không cược, không dùng điểm tích lũy.</div>
      <div class="row" style="justify-content:flex-end"><button class="ghost" onClick=${onClose}>Hủy</button><button disabled=${busy} onClick=${save}>${busy ? 'Đang lưu...' : 'Lưu giải'}</button></div>
    </div>
  <//>`
}
