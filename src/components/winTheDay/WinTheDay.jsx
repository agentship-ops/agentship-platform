import { useEffect, useState } from 'react'
import { useAuth } from '../../lib/AuthContext'
import WinTheDaySheet from './WinTheDaySheet'
import MotifForm from './MotifForm'
import { authHeader, GOLD, RED, GREEN, s as ui } from './wtdUi'

// Win the Day in My Tools: everything for doing the work, on one page (Melissa, Dec 16, 2026).
// The Nurture button, Today's 3 (Phase 2: this week's appointments), one chain, and the
// monthly sheet underneath. WIG and 1:1 live in Coaching now.
// Leaders and admins get a "Viewing" picker to open any agent's sheet, look-only.

const DAYS = ['M', 'T', 'W', 'Th', 'F']

export default function WinTheDay() {
  const { profile } = useAuth()
  const isLeader = ['leader', 'admin'].includes(profile?.account_type)
  const [data, setData] = useState(null)      // /api/nurture?action=setup (the signed-in person's own day)
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState(null)      // null | { source }
  const [sheetKey, setSheetKey] = useState(0) // bump to reload the sheet after a nurture saves
  const [people, setPeople] = useState(null)  // { self, groups: [{ id, name, people: [{ id, name }] }] }
  const [agent, setAgent] = useState(null)    // null = myself

  async function load() {
    try {
      const r = await fetch('/api/nurture?action=setup', { headers: await authHeader() })
      setData(await r.json()); setFailed(false)
    } catch (e) { setFailed(true) }
  }
  useEffect(() => { load() }, [])

  useEffect(() => {
    if (!isLeader) return
    let alive = true
    ;(async () => {
      try {
        const r = await fetch('/api/wig?action=people', { headers: await authHeader() })
        const j = await r.json()
        if (r.ok && alive) setPeople(j)
      } catch (e) { /* picker just doesn't show */ }
    })()
    return () => { alive = false }
  }, [isLeader])

  const viewingOther = !!agent
  const canLog = data && data.canUse
  const total = canLog ? data.week.total : 0
  const dateLine = data && data.today
    ? new Date(data.today + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
    : ''

  const picker = isLeader && people && people.groups.length > 0 && (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#A8A8A8', fontWeight: 600 }}>
      Viewing
      <select value={agent || ''} onChange={e => setAgent(e.target.value || null)}
        style={{ minHeight: 40, padding: '0 10px', borderRadius: 8, border: `1px solid ${GOLD}`, background: '#161616', color: '#FFFFFF', fontFamily: 'Montserrat, sans-serif', fontSize: 13, fontWeight: 600 }}>
        <option value="">Me</option>
        {people.groups.map(g => (
          <optgroup key={g.id} label={g.name}>
            {g.people.filter(p => p.id !== people.self).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  )

  return (
    <div style={ui.page}>
      <div style={ui.head}>
        <div>
          <h1 style={ui.h1}>Win the Day</h1>
          <div style={ui.sub}>{data && data.name ? data.name + ' · ' : ''}{dateLine}{data && data.practice ? ' · Practice run, counting starts Jan 1' : ''}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {picker}
          {!viewingOther && canLog && (
            <button onClick={() => setForm({ source: 'command_center' })} style={ui.goldBtn}>
              <i className="ti ti-plus" aria-hidden="true" /> {total >= 15 ? 'Additional nurture' : 'Nurture'}
            </button>
          )}
        </div>
      </div>

      {viewingOther ? (
        <div style={{ ...ui.banner, fontSize: 13 }}>
          <i className="ti ti-eye" aria-hidden="true" style={{ color: GOLD, fontSize: 18 }} />
          <div>You’re viewing this agent’s Win the Day sheet, exactly as they see it.</div>
        </div>
      ) : !data && !failed ? (
        <div style={ui.loading}>Loading your day…</div>
      ) : !canLog ? (
        <div style={ui.dashed}>
          <b>Today’s 3 isn’t set up for you yet.</b>
          <div style={ui.hint}>Ask operations@agentship.com to link your Follow Up Boss account.{data && data.problem ? ` (Reason: ${data.problem}.)` : failed ? ' (Reason: the page could not reach the server.)' : ''}</div>
        </div>
      ) : (
        <div style={ui.grid}>
          {data.focusList ? (
            // Phase 2: this week's appointments (or this month's clients) from Follow Up Boss
            <section style={ui.card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={ui.label}>{data.focusList.title}</div>
                <div style={{ fontSize: 13, color: GOLD, fontWeight: 700 }}>{data.focusList.items.length} of {data.focusList.target}</div>
              </div>
              {[...data.focusList.items, ...Array(Math.max(0, data.focusList.target - data.focusList.items.length)).fill(null)].map((it, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, borderBottom: '1px solid #2a2a2a', fontSize: 14 }}>
                  <span style={{ width: 14, height: 14, borderRadius: '50%', flexShrink: 0, boxSizing: 'border-box', ...(it ? (it.done ? { background: GOLD } : { border: `2px solid ${GOLD}` }) : { border: '2px dashed #555' }) }} />
                  <span style={{ flex: 1, color: it ? '#FFFFFF' : '#8A8A8A' }}>{it ? `${it.name}${it.side ? ' · ' + it.side : ''}` : 'Open slot'}</span>
                  <span style={ui.hint}>{it ? it.status : ''}</span>
                </div>
              ))}
              <div style={ui.hint}>Fills from Follow Up Boss. Nurtures still count on your sheet below.</div>
            </section>
          ) : (
            <section style={ui.card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={ui.label}>Today’s 3</div>
                <div style={{ fontSize: 13, color: GOLD, fontWeight: 700 }}>{Math.min(total, 15)} of 15 this week</div>
              </div>
              {total >= 15 ? (
                <div style={ui.banner}>
                  <i className="ti ti-sun" aria-hidden="true" style={{ fontSize: 22, color: GOLD }} />
                  <div><b>Friday morning earned.</b>{total > 15 ? ` ${total - 15} carry into next week.` : ''}</div>
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                    {[0, 1, 2].map(k => total + k).filter(i => i < 15).map(i => (
                      <button key={i} onClick={() => setForm({ source: 'command_center' })} style={ui.emptyBox} aria-label={`Log nurture ${i + 1}`}>
                        <i className="ti ti-plus" aria-hidden="true" style={{ fontSize: 20, color: GOLD }} />
                        <span>Box {i + 1}</span>
                      </button>
                    ))}
                  </div>
                  <div style={ui.hint}>Tap a box, pick the person from Follow Up Boss, run MOTIF.</div>
                </>
              )}
            </section>
          )}

          <section style={ui.card}>
            <div style={ui.label}>Don’t break the chain · Focus: {data.focus ? data.focus.label : 'Nurtures'}</div>
            <OneChain data={data} />
            {data.focus && data.focus.pending && <div style={{ ...ui.hint, color: GOLD }}>Starting {new Date(data.focus.pending.from + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: Focus: {data.focus.pending.label}.</div>}
          </section>
        </div>
      )}

      <WinTheDaySheet key={agent || 'me'} agentId={agent || undefined} embedded refreshKey={sheetKey} />

      {form && (
        <MotifForm
          timeframes={data.timeframes}
          source={form.source}
          onClose={() => { setForm(null); load(); setSheetKey(k => k + 1) }}
          onSaved={() => { load(); setSheetKey(k => k + 1) }}
        />
      )}
    </div>
  )
}

// One chain: your goal, with the Agentship standard as the floor. Before a plan is locked in
// (no goal chain yet), it's the standard.
function OneChain({ data }) {
  const std = data.chains.standard, goal = data.chains.goal
  const useGoal = goal && goal.perWeek >= std.perWeek
  const c = useGoal ? goal : std
  const who = useGoal ? 'vs. My Goal' : 'vs. Standard'
  if (data.focus && data.focus.unit !== 'day') {
    return (
      <>
        <PeriodChain title={`${who} · ${c.perWeek} a ${data.focus.unit}`} c={c} unit={data.focus.unit} />
        <div style={ui.hint}>{data.focus.unit === 'week' ? 'Hit the number by Friday or the link breaks.' : 'Hit the number by the end of the month or the link breaks.'} Your leader sets your focus.</div>
      </>
    )
  }
  return <Chain title={`${who} · ${c.perWeek} a week`} c={c} />
}

function Chain({ title, c }) {
  const style = st => ({
    width: 34, height: 34, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700,
    ...(st === 'held' ? { background: GOLD, color: '#0A0A0A' }
      : st === 'broke' ? { border: `1.5px solid ${RED}`, color: RED }
      : st === 'today' ? { border: '2px solid #FFFFFF', color: '#FFFFFF' }
      : { border: '1px solid #444', color: '#777' }),
  })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        <span style={{ color: GOLD, fontWeight: 700 }}>{c.streak} day chain</span>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        {c.links.map((st, i) => <span key={i} style={style(st)} aria-label={`${DAYS[i]} ${st}`}>{DAYS[i]}</span>)}
      </div>
      <div style={{ fontSize: 13, color: '#CFCFCF' }}>
        {c.left ? <>Only <b style={{ color: GOLD }}>{c.left} more</b> this week. Hit it and Friday morning is yours.</> : <span style={{ color: GREEN }}>Week won. Friday morning is yours.</span>}
      </div>
    </div>
  )
}

// Phase 2 chain: one link per week (or month), last 5 finished plus this one.
function PeriodChain({ title, c, unit }) {
  const style = st => ({
    minWidth: 44, height: 34, borderRadius: 17, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, padding: '0 6px',
    ...(st === 'held' ? { background: GOLD, color: '#0A0A0A' } : st === 'broke' ? { border: `1.5px solid ${RED}`, color: RED } : { border: '2px solid #FFFFFF', color: '#FFFFFF' }),
  })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        <span style={{ color: GOLD, fontWeight: 700 }}>{c.streak} {unit} chain</span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {c.links.map((l, i) => <span key={i} style={style(l.state)} aria-label={`${l.label}: ${l.count}`} title={`${l.count}`}>{l.label}</span>)}
      </div>
      <div style={{ fontSize: 13, color: '#CFCFCF' }}>{c.left ? <>Only <b style={{ color: GOLD }}>{c.left} more</b> this {unit}</> : <span style={{ color: GREEN }}>{unit === 'week' ? 'Week' : 'Month'} won.</span>}</div>
    </div>
  )
}
