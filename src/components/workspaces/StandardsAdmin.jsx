import { useEffect, useState } from 'react'
import { GOLD, s as ui } from '../winTheDay/wtdUi'
import { ooGet, ooPost, field, fmtDate } from '../winTheDay/ooUi'

// Headquarters → Standards & Groups (admins only). WIG groups, who's in them, who leads them,
// when they meet, and the Agentship standards. Nothing is deleted: groups are turned off,
// members get a "left" date, and a new standard starts on a date you pick.

const DAY = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' })
const TIME = t => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const STEPS = [['nurture', 'Nurtures to appointments set'], ['set', 'Appointments set to gone on'], ['met', 'Gone on to clients taken'], ['clients', 'Taken to under contract'], ['uc', 'Under contract to closed']]
const NUMS = [
  ['nurturesPerWeek', 'Nurtures a week'], ['apptsSetPerWeek', 'Appointments set a week'], ['apptsHeldPerWeek', 'Appointments gone on a week'],
  ['takenPerMonth', 'Clients taken a month (Phase 1)'], ['takenFloorPhase2', 'Clients taken a month (Phase 2)'], ['capacityClosings', 'Capacity check at (closings)'],
]

export default function StandardsAdmin() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const load = async () => { try { setD(await ooGet({ action: 'admin' })); setErr('') } catch (e) { setErr(e.message) } }
  useEffect(() => { load() }, [])
  if (err) return <div style={ui.loading}>{err}</div>
  if (!d) return <div style={ui.loading}>Loading Standards & Groups…</div>
  const flash = t => { setNote(t); setTimeout(() => setNote(''), 3500) }
  const act = async (body, msg) => {
    try {
      const r = await ooPost(body)
      flash(r && r.invited != null ? `${msg} Calendar invites sent to ${r.invited} ${r.invited === 1 ? 'person' : 'people'} and the leader.` : msg)
      await load()
    } catch (e) { flash(e.message) }
  }

  return (
    <div style={{ ...ui.page, maxWidth: 1100 }}>
      <div>
        <h1 style={ui.h1}>Standards & Groups</h1>
        <div style={ui.sub}>WIG groups, who’s in them, who leads them and when they meet, plus the Agentship standards every target is built on. Admins only.</div>
      </div>
      {note && <div role="status" style={{ ...ui.banner, fontSize: 13 }}>{note}</div>}
      {!d.canEdit && <div style={ui.banner}>Your account can look but not change things here.</div>}

      <h2 style={h2}>WIG groups</h2>
      {d.groups.map(g => <Group key={g.id} g={g} d={d} act={act} />)}
      {d.canEdit && <Group g={null} d={d} act={act} />}

      <h2 style={h2}>Agentship standards</h2>
      <div style={ui.hint}>Win the Day, WIG, My Plan and the 1:1 diagnosis all read these. A change starts on the date you pick, and earlier months keep the standard they had.</div>
      {['collective', 'program'].map(div => <Standard key={div} division={div} d={d} act={act} />)}
    </div>
  )
}

function Group({ g, d, act }) {
  const fresh = !g
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(() => g
    ? { name: g.name, division: g.division, leaderId: g.leaderId || '', startDate: g.startDate, cadenceWeeks: g.cadenceWeeks, active: g.active, wigTime: g.wigTime || '', wigMinutes: g.wigMinutes || 30, leaderZoom: g.leaderZoom || '' }
    : { name: '', division: 'program', leaderId: '', startDate: d.today, cadenceWeeks: 1, active: true, wigTime: '', wigMinutes: 30, leaderZoom: '' })
  const [addId, setAddId] = useState('')
  const set = k => e => setF(x => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value
    // Switching leader brings up that leader's Zoom link.
    if (k === 'leaderId') { const l = d.leaders.find(y => y.id === v); return { ...x, leaderId: v, leaderZoom: l ? l.zoom || '' : '' } }
    return { ...x, [k]: v }
  })
  const edit = d.canEdit
  const inNow = g ? g.members.filter(m => !m.left) : []
  const past = g ? g.members.filter(m => m.left) : []
  const canAdd = d.agents.filter(a => !inNow.some(m => m.agentId === a.id))

  if (fresh && !open) return <button style={{ ...ui.ghostBtnSm, alignSelf: 'flex-start' }} onClick={() => setOpen(true)}><i className="ti ti-plus" aria-hidden="true" /> New WIG group</button>

  return (
    <section style={{ ...ui.card, opacity: g && !g.active ? 0.7 : 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{fresh ? 'New WIG group' : g.name}{g && !g.active ? ' · turned off' : ''}</div>
        {g && <div style={ui.hint}>{g.cadenceWeeks === 1 ? 'Every' : 'Every other'} {DAY(g.startDate)}{g.wigTime ? ` at ${TIME(g.wigTime)}` : ''} · {inNow.length} of 12 seats · {g.leader ? `Led by ${g.leader}` : 'No leader yet'}</div>}
      </div>
      <fieldset disabled={!edit} style={{ border: 'none', padding: 0, margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <L t="Name"><input value={f.name} onChange={set('name')} style={field} placeholder="Program WIG" /></L>
        <L t="Lane"><select value={f.division} onChange={set('division')} style={field}><option value="program">Program</option><option value="collective">Collective</option></select></L>
        <L t="Leader"><select value={f.leaderId} onChange={set('leaderId')} style={field}><option value="">No leader yet</option>{d.leaders.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></L>
        <L t={`First meeting (${f.startDate ? DAY(f.startDate) + 's' : 'pick a date'})`}><input type="date" value={f.startDate} onChange={set('startDate')} style={{ ...field, colorScheme: 'dark' }} /></L>
        <L t="How often"><select value={f.cadenceWeeks} onChange={set('cadenceWeeks')} style={field}><option value={1}>Every week</option><option value={2}>Every other week</option></select></L>
        <L t="Time (Eastern)"><input type="time" value={f.wigTime} onChange={set('wigTime')} style={{ ...field, colorScheme: 'dark' }} /></L>
        <L t="Length"><select value={f.wigMinutes} onChange={set('wigMinutes')} style={field}>{[15, 20, 30, 45, 60, 90].map(m => <option key={m} value={m}>{m} minutes</option>)}</select></L>
        <L t="Leader’s Zoom link"><input value={f.leaderZoom} onChange={set('leaderZoom')} disabled={!f.leaderId} style={field} placeholder={f.leaderId ? 'https://zoom.us/j/…' : 'Pick a leader first'} /></L>
        {g && <L t="On"><label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 13 }}><input type="checkbox" checked={f.active} onChange={set('active')} style={{ width: 18, height: 18, accentColor: GOLD }} /> Group is meeting</label></L>}
      </fieldset>
      {g && f.startDate !== g.startDate && <div style={{ ...ui.hint, color: GOLD }}>Changing the first meeting moves every meeting date for this group, and which meeting each past commitment belongs to.</div>}
      <div style={ui.hint}>Only accounts with leader access show up as leaders. Liz will appear here once her leader access is turned on.</div>
      <div style={ui.hint}>Saving a new time, length, leader or Zoom link sends everyone in the group an updated calendar invite. The leader’s Zoom link is also used for their 1:1s.</div>
      {edit && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={ui.goldBtn} onClick={() => act({ action: 'admin_group', id: g?.id, ...f, cadenceWeeks: Number(f.cadenceWeeks), wigMinutes: Number(f.wigMinutes) }, fresh ? 'Group added.' : 'Group saved.')}>{fresh ? 'Add group' : 'Save group'}</button>
          {fresh && <button style={ui.ghostBtnSm} onClick={() => setOpen(false)}>Cancel</button>}
        </div>
      )}

      {g && (
        <div style={{ borderTop: '1px solid #2a2a2a', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={ui.label}>In this group</div>
          {inNow.length ? inNow.map(m => (
            <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 13, background: '#0A0A0A', borderRadius: 8, padding: '6px 6px 6px 12px' }}>
              <span>{m.name} <span style={ui.hint}>· since {fmtDate(m.joined, { month: 'short', day: 'numeric', year: 'numeric' })}</span></span>
              {edit && <button style={ui.ghostBtnSm} onClick={() => window.confirm(`Take ${m.name} out of ${g.name}? Their past commitments stay on their record.`) && act({ action: 'admin_member', cohortId: g.id, agentId: m.agentId, add: false }, `${m.name} taken out.`)}>Take out</button>}
            </div>
          )) : <div style={ui.hint}>No one yet.</div>}
          {edit && canAdd.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select value={addId} onChange={e => setAddId(e.target.value)} style={{ ...field, flex: 1, minWidth: 200 }} aria-label={`Add an agent to ${g.name}`}>
                <option value="">Add an agent…</option>
                {canAdd.map(a => <option key={a.id} value={a.id}>{a.name}{a.division ? ` · ${a.division === 'program' ? 'Program' : 'Collective'}` : ''}</option>)}
              </select>
              <button style={ui.ghostBtnSm} disabled={!addId} onClick={() => { act({ action: 'admin_member', cohortId: g.id, agentId: addId, add: true }, 'Added.'); setAddId('') }}>Add</button>
            </div>
          )}
          {past.length > 0 && <div style={ui.hint}>Earlier: {past.map(m => `${m.name} (left ${fmtDate(m.left, { month: 'short', day: 'numeric' })})`).join(', ')}</div>}
        </div>
      )}
    </section>
  )
}

function Standard({ division, d, act }) {
  const rows = d.standards.filter(s => s.division === division)
  const cur = rows.find(s => s.effectiveDate <= d.today) || rows[0] || {}
  const [f, setF] = useState(() => ({
    effectiveDate: d.today,
    ...Object.fromEntries(NUMS.map(([k]) => [k, cur[k] ?? ''])),
    rates: Object.fromEntries(STEPS.map(([k]) => [k, (cur.rates || {})[k] ?? ''])),
  }))
  const edit = d.canEdit
  return (
    <section style={ui.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{division === 'program' ? 'Program' : 'Collective'} standard</div>
        {cur.effectiveDate && <div style={ui.hint}>In use since {fmtDate(cur.effectiveDate, { month: 'short', day: 'numeric', year: 'numeric' })}</div>}
      </div>
      <fieldset disabled={!edit} style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          {NUMS.map(([k, l]) => <L key={k} t={l}><input type="number" min="0" value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} style={field} /></L>)}
        </div>
        <div style={ui.label}>Standard conversion rates (%)</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          {STEPS.map(([k, l]) => <L key={k} t={l}><input type="number" min="1" max={k === 'uc' ? 90 : 100} value={f.rates[k]} onChange={e => setF(x => ({ ...x, rates: { ...x.rates, [k]: e.target.value } }))} style={field} /></L>)}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <L t="Starts on"><input type="date" value={f.effectiveDate} onChange={e => setF(x => ({ ...x, effectiveDate: e.target.value }))} style={{ ...field, colorScheme: 'dark' }} /></L>
          {edit && <button style={ui.goldBtn} onClick={() => window.confirm(`Save a new ${division === 'program' ? 'Program' : 'Collective'} standard starting ${f.effectiveDate}? Every target built on it changes from that date.`) && act({ action: 'admin_standard', division, ...f }, 'New standard saved.')}>Save new standard</button>}
        </div>
      </fieldset>
      {rows.length > 1 && (
        <div style={ui.hint}>History: {rows.map(r => `${fmtDate(r.effectiveDate, { month: 'short', day: 'numeric', year: 'numeric' })}: ${r.nurturesPerWeek} nurtures, ${r.apptsSetPerWeek} set a week`).join(' · ')}</div>
      )}
    </section>
  )
}

function L({ t, children }) {
  return <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, fontWeight: 600, color: '#A8A8A8' }}>{t}{children}</label>
}
const h2 = { margin: '10px 0 0', fontSize: 18, fontWeight: 700 }
