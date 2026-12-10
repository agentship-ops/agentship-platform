import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import ComingSoon from '../ComingSoon'
import MotifForm from './MotifForm'
import WhoToCall from './WhoToCall'
import { authHeader, GOLD, RED, GREEN, tone, s as ui } from './wtdUi'

// Command Center: the agent's daily home. Layout follows Kalie's approved mockup,
// in the platform's own look. Data comes from /api/nurture?action=setup.

const DAYS = ['M', 'T', 'W', 'Th', 'F']

export default function CommandCenter({ onNavigate }) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState(null) // null | { person?, source, onDone? }
  const [signalsKey, setSignalsKey] = useState(0)

  async function load() {
    try {
      const r = await fetch('/api/nurture?action=setup', { headers: await authHeader() })
      setData(await r.json())
    } catch (e) { setFailed(true) }
  }
  useEffect(() => { load() }, [])

  if (failed || (data && !data.canUse)) {
    return <ComingSoon title="Command Center" icon="ti-layout-dashboard" description={`Your daily scoreboard and nurtures. Ask operations@agentship.com to link your Follow Up Boss account.${data && data.problem ? ` (Reason: ${data.problem}.)` : failed ? ' (Reason: the page could not reach the server.)' : ''}`} phase="Almost ready" />
  }
  if (!data) return <div style={ui.loading}>Loading your day…</div>

  const total = data.week.total
  const dateLine = new Date(data.today + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
  const monthName = new Date(data.today + 'T12:00:00').toLocaleDateString('en-US', { month: 'long' })

  async function dismiss(id) {
    await supabase.from('nurture_prompts').update({ status: 'dismissed', resolved_at: new Date().toISOString() }).eq('id', id)
    setData(d => ({ ...d, prompts: d.prompts.filter(p => p.id !== id) }))
  }
  // From Who to call today: open MOTIF for that person; the card logs it once the nurture saves.
  async function nurtureFromSignal(row, onDone) {
    try {
      const r = await fetch(`/api/nurture?action=person&id=${row.personId}`, { headers: await authHeader() })
      const j = await r.json()
      setForm({ person: j.person, source: 'signal', onDone })
    } catch (e) { setForm({ person: { id: row.personId, name: row.name }, source: 'signal', onDone }) }
  }
  async function runFromCard(card) {
    try {
      const r = await fetch(`/api/nurture?action=person&id=${card.fub_person_id}`, { headers: await authHeader() })
      const j = await r.json()
      setForm({ person: j.person, source: 'call_prompt' })
    } catch (e) { setForm({ source: 'call_prompt' }) }
  }

  return (
    <div style={ui.page}>
      <div style={ui.head}>
        <div>
          <h1 style={ui.h1}>Command Center</h1>
          <div style={ui.sub}>{data.name ? data.name + ' · ' : ''}{dateLine}{data.practice ? ' · Practice run, counting starts Jan 1' : ''}</div>
        </div>
        <button onClick={() => setForm({ source: 'command_center' })} style={ui.goldBtn}>
          <i className="ti ti-plus" aria-hidden="true" /> {total >= 15 ? 'Additional nurture' : 'Nurture'}
        </button>
      </div>

      <div style={ui.grid}>
        {/* 1. Monthly scoreboard */}
        <section style={ui.card}>
          <div style={ui.label}>{monthName} scoreboard</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Score title="Clients taken" value={data.score.taken} target={data.score.takenTarget} />
            <Score title="Under contract" value={data.score.uc} target={data.score.ucTarget} />
          </div>
          <div style={ui.hint}>Target is your plan, with the standard as the floor.</div>
        </section>

        {/* 2. Chains */}
        <section style={ui.card}>
          <div style={ui.label}>Don't break the chain · Focus: {data.focus ? data.focus.label : 'Nurtures'}</div>
          {data.focus && data.focus.unit !== 'day'
            ? <>
                <PeriodChain title={`vs. Standard · ${data.chains.standard.perWeek} a ${data.focus.unit}`} c={data.chains.standard} unit={data.focus.unit} />
                {data.chains.goal && <PeriodChain title={`vs. My Goal · ${data.chains.goal.perWeek} a ${data.focus.unit}`} c={data.chains.goal} unit={data.focus.unit} />}
                <div style={ui.hint}>{data.focus.unit === 'week' ? 'Weekly chain: hit the number by Friday or the link breaks.' : 'Monthly chain: hit the number by the end of the month or the link breaks.'} Your focus is set by your leader and changes on the 1st of a month.</div>
              </>
            : <Chain title={`vs. Standard · ${data.chains.standard.perWeek} a week`} c={data.chains.standard} />}
          {data.focus && data.focus.pending && <div style={{ ...ui.hint, color: GOLD }}>Starting {new Date(data.focus.pending.from + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}: Focus: {data.focus.pending.label}.</div>}
          {data.focus && data.focus.unit !== 'day' ? null : data.chains.goal
            ? <Chain title={`vs. My Goal · ${data.chains.goal.perWeek} a week`} c={data.chains.goal} />
            : <div style={ui.hint}>{data.phase === 2 ? 'Your goal for this focus is the same as the standard.' : 'vs. My Goal starts when your committed plan for this year begins.'}</div>}
        </section>

        {/* 3. Phase 2: this week's appointments (or this month's clients) from Follow Up Boss */}
        {data.focusList && (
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
            <div style={ui.hint}>Fills from Follow Up Boss. Nurtures still count on your Win the Day sheet: {total} this week.</div>
          </section>
        )}

        {/* 3. Today's 3 (Phase 1) */}
        {!data.focusList && <section style={ui.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div style={ui.label}>Today's 3</div>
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
              <div style={ui.hint}>Tap a box, pick the person from Follow Up Boss, run MOTIF. Same record as your Win the Day sheet.</div>
            </>
          )}
          <WeekStrip total={total} />
        </section>}

        {/* 4. Friday banner (Phase 1: it's a nurture reward) */}
        {!data.focusList && total < 15 && (
          <section style={ui.banner}>
            <i className="ti ti-sun" aria-hidden="true" style={{ fontSize: 22, color: GOLD }} />
            <div><b>Only {15 - total} more this week.</b> <span style={ui.hint}>Hit 15 and Friday morning is yours. Extras carry forward.</span></div>
          </section>
        )}

        {/* 5. Was this a nurture? */}
        {data.prompts.length > 0 && (
          <section style={ui.card}>
            <div style={ui.label}>Was this a nurture?</div>
            {data.prompts.map(p => (
              <div key={p.id} style={ui.row}>
                <div>
                  <div style={{ fontWeight: 600 }}>{p.person_name || 'Contact in Follow Up Boss'}</div>
                  <div style={ui.hint}>{Math.round(p.duration_sec / 60)} min call · {new Date(p.call_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button style={ui.goldBtnSm} onClick={() => runFromCard(p)}>Run MOTIF</button>
                  <button style={ui.ghostBtnSm} onClick={() => dismiss(p.id)}>Just a conversation</button>
                </div>
              </div>
            ))}
            <div style={ui.hint}>From Follow Up Boss calls of 90 seconds or more with someone not nurtured in the last year.</div>
          </section>
        )}

        {/* 6. Who to call today */}
        <WhoToCall onNurture={nurtureFromSignal} refreshKey={signalsKey} />

        {/* 7. This week's commitment */}
        <WigCommitment wig={data.wig} onOpen={v => onNavigate && onNavigate(v)} />
      </div>

      {/* 8. Link to the sheet */}
      <button onClick={() => onNavigate && onNavigate('wtd')} style={{ ...ui.ghostBtn, alignSelf: 'flex-start' }}>
        <i className="ti ti-calendar-check" aria-hidden="true" /> Open my Win the Day sheet
      </button>

      {form && (
        <MotifForm
          timeframes={data.timeframes}
          initialPerson={form.person}
          source={form.source}
          onClose={() => { setForm(null); load() }}
          onSaved={() => { if (form.onDone) form.onDone(); load(); setSignalsKey(k => k + 1) }}
        />
      )}
    </div>
  )
}

function Score({ title, value, target }) {
  const t = tone(value, target)
  return (
    <div style={{ background: '#161616', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ fontSize: 12, color: '#CFCFCF' }}>{title}</div>
      <div style={{ fontSize: 30, fontWeight: 700, color: t.color }}>{t.icon} {value}</div>
      <div style={{ fontSize: 12, color: '#A8A8A8' }}>of {target}{value < target ? ` · ${target - value} behind` : value > target ? ` · ${value - target} ahead` : ' · on target'}</div>
    </div>
  )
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
      <div style={{ fontSize: 13, color: '#CFCFCF' }}>{c.left ? <>Only <b style={{ color: GOLD }}>{c.left} more</b> this week</> : <span style={{ color: GREEN }}>Week won.</span>}</div>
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

function WeekStrip({ total }) {
  const shown = Math.min(total, 15)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8 }}>
      {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, di) => (
        <div key={d} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <div style={{ display: 'flex', gap: 3 }}>
            {[0, 1, 2].map(k => {
              const f = di * 3 + k < shown
              return <span key={k} style={{ width: 14, height: 14, borderRadius: 3, background: f ? GOLD : 'transparent', border: `1px solid ${f ? GOLD : '#444'}` }} />
            })}
          </div>
          <span style={{ fontSize: 11, color: '#A8A8A8' }}>{d}</span>
        </div>
      ))}
    </div>
  )
}

// 7. Commitments: the one from the last WIG and the action from the last 1:1, plus the next 1:1.
function WigCommitment({ wig, onOpen }) {
  const day = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  if (!wig) {
    return (
      <section style={ui.dashed}>
        <div style={{ fontWeight: 600 }}>My commitments</div>
        <div style={ui.hint}>Your WIG commitment and your 1:1 action pin here.</div>
      </section>
    )
  }
  const c = wig.commitment
  const oo = wig.oneOnOne || {}
  return (
    <section style={ui.card}>
      <div style={{ ...ui.label, color: GOLD }}>My commitments</div>
      {wig.group && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>WIG</span><span style={ui.hint}>Next {wig.group}: {day(wig.nextMeeting)}</span>
          </div>
          {c ? (
            <>
              <div style={{ fontSize: 15, lineHeight: 1.45 }}>{c.text}</div>
              <div style={ui.hint}>{!c.result ? `Made ${day(c.madeAt)}. Due ${day(c.due)}.` : `Marked ${c.result === 'done' ? 'kept' : 'missed'} at the WIG.`}</div>
            </>
          ) : <div style={ui.hint}>No commitment yet. You’ll make one at your next WIG.</div>}
        </div>
      )}
      <div style={{ borderTop: wig.group ? '1px solid #2a2a2a' : 'none', paddingTop: wig.group ? 10 : 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 700 }}>1:1</span>
          <span style={ui.hint}>{oo.next ? `Next 1:1: ${day(oo.next.date)} · prep ${oo.next.ready ? 'in' : 'due 8:00 PM the night before'}` : 'No 1:1 scheduled'}</span>
        </div>
        {oo.action ? <div style={{ fontSize: 15, lineHeight: 1.45 }}>{oo.action.text}</div> : <div style={ui.hint}>Your leader writes one action at each 1:1.</div>}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {wig.group && <button onClick={() => onOpen('wtd:wig')} style={ui.ghostBtnSm}>Open my WIG</button>}
        <button onClick={() => onOpen('wtd:oo')} style={ui.ghostBtnSm}>{oo.next && !oo.next.ready ? 'Do my 1:1 prep' : 'Open my 1:1'}</button>
      </div>
    </section>
  )
}
