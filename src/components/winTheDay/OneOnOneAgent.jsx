import { useEffect, useState } from 'react'
import { GOLD, RED, s as ui } from './wtdUi'
import {
  fmtDate, money, dueLabel, submittedLabel, QUESTIONS, WINS, STATE_COLOR, RESULT_LABEL, RESULT_COLOR, LEVEL_COLOR,
  ooGet, ooPost, pill, field, listRow, histRow, printWins, tidyDates,
} from './ooUi'

// The 1:1 tab in Coaching: prep for the next 1:1, past 1:1s, the commitment record and My Wins.
// Leaders and admins can open any agent's tab (look-only) with the Viewing picker.

const PARTS = [['prep', 'Prep'], ['past', 'Past 1:1s'], ['record', 'Commitment record'], ['wins', 'My Wins']]

const clock = t => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }

export default function OneOnOneAgent({ agentId, hideStatus }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [part, setPart] = useState('prep')
  const [prep, setPrep] = useState({})
  const [picks, setPicks] = useState([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)

  async function load() {
    try {
      const j = await ooGet(agentId ? { action: 'oo', agent: agentId } : { action: 'oo' })
      setData(j); setErr('')
      const n = j.next || j.draft
      if (n) { setPrep(n.prep || {}); setPicks(n.picks || []) }
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => { load() }, [agentId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <div style={ui.loading}>{err}</div>
  if (!data) return <div style={ui.loading}>Loading the 1:1…</div>

  const write = data.canWrite
  const leaderFirst = ((data.next && data.next.leader) || (data.draft && data.draft.leader) || '').split(' ')[0]
  async function askForOne() {
    setAsking(true)
    try { await ooPost({ action: 'oo_request' }); await load(); flash(`Asked. ${leaderFirst || 'Your leader'} will pick a date, and you’ll be told when it’s set.`) } catch (e) { flash(e.message) }
    setAsking(false)
  }
  const you = data.self ? 'your' : `${data.name}’s`
  const flash = t => { setNote(t); setTimeout(() => setNote(''), 3000) }
  async function save(submit) {
    setBusy(true)
    try {
      await ooPost({ action: 'oo_prep', id: (data.next || data.draft).id, prep, picks, submit: !!submit && !!data.next })
      if (submit) { await load(); flash('Submitted. Your leader can see it now.') } else flash('Saved')
    } catch (e) { flash(e.message) }
    setBusy(false)
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
      <div style={{ flex: '999 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!data.self && (
          <div style={{ ...ui.banner, fontSize: 13 }}>
            <i className="ti ti-eye" aria-hidden="true" style={{ color: GOLD, fontSize: 18 }} />
            <div>You’re viewing <b>{data.name}</b>’s 1:1 tab, exactly as they see it. To run the 1:1, open them in My Agents in the Leader Portal.</div>
          </div>
        )}
        <div role="tablist" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {PARTS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={part === id} onClick={() => setPart(id)}
              style={{ minHeight: 38, padding: '0 14px', borderRadius: 8, cursor: 'pointer', fontFamily: 'Montserrat, sans-serif', fontSize: 12.5, fontWeight: 600,
                border: `1px solid ${part === id ? GOLD : '#444'}`, background: part === id ? 'rgba(201,168,76,0.08)' : 'transparent', color: part === id ? '#FFFFFF' : '#A8A8A8' }}>
              {id === 'prep' && data.next ? `Prep for ${fmtDate(data.next.date, { month: 'short', day: 'numeric' })}` : id === 'prep' && data.draft ? 'Prep for my next 1:1' : label}
            </button>
          ))}
        </div>

        {part === 'prep' && <Prep data={data} write={write} prep={prep} setPrep={setPrep} picks={picks} setPicks={setPicks} save={save} busy={busy} note={note} you={you} />}
        {part === 'past' && <Past rows={data.past} />}
        {part === 'record' && <Record rec={data.record} />}
        {part === 'wins' && (
          <section style={ui.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={ui.label}>{data.self ? 'My Wins' : `${data.name}’s wins`} · {data.today.slice(0, 4)}</div>
              <button style={ui.ghostBtnSm} disabled={!data.wins.length} onClick={() => printWins(data.name, data.today.slice(0, 4), data.wins)}>
                <i className="ti ti-printer" aria-hidden="true" /> Print
              </button>
            </div>
            {data.wins.length ? data.wins.map((w, i) => (
              <div key={i} style={{ ...histRow, flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 11, color: GOLD, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{fmtDate(w.date, { month: 'short', day: 'numeric' })} · {w.kind}</span>
                <span>{w.text}</span>
              </div>
            )) : <div style={ui.hint}>Every win from 1:1 prep and WIG this year collects here.</div>}
          </section>
        )}
      </div>

      {/* Right column */}
      <div style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
        <section style={{ ...ui.card, border: `1px solid ${GOLD}` }}>
          <div style={ui.label}>Next 1:1{data.next?.leader ? ` · set by ${data.next.leader.split(' ')[0]}` : ''}</div>
          {data.next ? (
            <>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{fmtDate(data.next.date, { weekday: 'short', month: 'short', day: 'numeric' })}{data.next.time ? ` · ${clock(data.next.time)}` : ''} · 20 min</div>
              {data.next.leader && <div style={ui.hint}>With {data.next.leader}</div>}
              <span style={{ ...pill(STATE_COLOR[data.next.state]), alignSelf: 'flex-start' }}>
                <i className={`ti ${data.next.state === 'ready' ? 'ti-check' : 'ti-clock'}`} aria-hidden="true" />
                {data.next.state === 'ready' ? `Ready · submitted ${submittedLabel(data.next.submittedAt)}` : `Prep due ${dueLabel(data.next.prepDue)}`}
              </span>
            </>
          ) : <>
            <div style={ui.hint}>{data.self ? 'Your leader hasn’t scheduled your next 1:1 yet.' : `${data.name}’s leader hasn’t scheduled the next 1:1 yet.`}</div>
            {data.request
              ? <div style={{ ...ui.hint, color: GOLD }}><i className="ti ti-check" aria-hidden="true" /> {data.self ? 'You asked' : `${data.name} asked`} for a 1:1 on {fmtDate(data.request.requestedAt.slice(0, 10), { month: 'short', day: 'numeric' })}. {leaderFirst || 'Their leader'} gets a notification and picks the date{data.self ? '. You’ll be told when it’s set.' : '.'}</div>
              : data.self && <button style={{ ...ui.goldBtnSm, alignSelf: 'flex-start' }} disabled={asking} onClick={askForOne}><i className="ti ti-hand-finger" aria-hidden="true" /> Ask for a 1:1</button>}
          </>}
        </section>
        <section style={ui.card}>
          <div style={ui.label}>{data.self ? 'Your' : `${data.name}’s`} 1:1 action</div>
          {data.currentAction ? (
            <>
              <div style={{ fontSize: 14, lineHeight: 1.45 }}>{data.currentAction.text}</div>
              <div style={ui.hint}>From the {fmtDate(data.currentAction.madeAt, { month: 'short', day: 'numeric' })} 1:1.</div>
            </>
          ) : <div style={ui.hint}>Your leader writes one action at each 1:1. It shows here until the next one.</div>}
        </section>
        {!hideStatus && <section style={ui.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div style={ui.label}>Commitments</div><span style={ui.hint}>Last {data.record.status.weeks} weeks</span>
          </div>
          <div style={{ fontSize: 15 }}>
            <b style={{ color: GOLD }}>{data.record.status.decided ? `${data.record.status.kept} of ${data.record.status.decided} kept` : 'None answered yet'}</b>
            {' · '}<span style={{ color: LEVEL_COLOR[data.record.status.level] }}>{data.record.status.label}</span>
          </div>
          <div style={ui.hint}>WIG commitments, 1:1 actions and 1:1 prep, together.</div>
          <button style={{ ...ui.ghostBtnSm, alignSelf: 'flex-start' }} onClick={() => setPart('record')}>See the record</button>
        </section>}
      </div>
    </div>
  )
}

function Prep({ data, write, prep, setPrep, picks, setPicks, save, busy, note, you }) {
  const n = data.next || data.draft
  if (!n) return <div style={ui.dashed}><b>No 1:1 scheduled.</b><div style={ui.hint}>When the leader sets a date, the prep opens here. It’s due at 8:00 PM the night before.</div></div>

  // Submitted: show what went to the leader, frozen as it was.
  if (n.state === 'ready') {
    const f = n.snapshot?.financial
    return (
      <>
        <div style={{ ...ui.banner, fontSize: 13 }}>
          <i className="ti ti-check" aria-hidden="true" style={{ color: '#7CC98A', fontSize: 18 }} />
          <div>Prep submitted {submittedLabel(n.submittedAt)}. This is what the leader sees. It’s locked now.</div>
        </div>
        <section style={ui.card}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>1. Wins and gratitude</div>
          {WINS.map(([k, l]) => <Answer key={k} q={l} a={n.prep[k]} />)}
        </section>
        {f && <Financial f={f} />}
        <section style={ui.card}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>3. What’s in the works</div>
          <PickList title="Next 4 clients taken" items={n.picks.filter(p => p.kind === 'next')} rating />
          <PickList title="Expected under contract in 30 days" items={n.picks.filter(p => p.kind === 'uc30')} />
        </section>
        <section style={ui.card}>{QUESTIONS.map(([k, l]) => <Answer key={k} q={l} a={n.prep[k]} />)}</section>
      </>
    )
  }

  const f = data.facts
  const set = k => e => setPrep(p => ({ ...p, [k]: e.target.value }))
  const nextPicks = picks.filter(p => p.kind === 'next')
  const ucPicks = picks.filter(p => p.kind === 'uc30')
  const addPick = (kind, dealId) => {
    const pool = kind === 'next' ? f.nextOptions : f.ucOptions
    const d = pool.find(x => String(x.dealId) === String(dealId))
    if (d) setPicks(ps => [...ps, { kind, dealId: d.dealId, name: d.name, side: d.side, source: d.source, rating: kind === 'next' ? 'A' : null }])
  }
  const drop = (kind, dealId) => setPicks(ps => ps.filter(p => !(p.kind === kind && String(p.dealId) === String(dealId))))
  const rate = (dealId, rating) => setPicks(ps => ps.map(p => (p.kind === 'next' && String(p.dealId) === String(dealId) ? { ...p, rating } : p)))
  const unused = (pool, kind) => pool.filter(d => !picks.some(p => p.kind === kind && String(p.dealId) === String(d.dealId)))

  return (
    <>
      {!n.date && (
        <div style={{ ...ui.banner, fontSize: 13 }}>
          <i className="ti ti-calendar-plus" aria-hidden="true" style={{ color: GOLD, fontSize: 20 }} />
          <div><b>No 1:1 on the calendar yet.</b> Start your prep whenever something worth sharing happens. It saves as you go and goes with your next 1:1 once {n.leader ? n.leader.split(' ')[0] : 'your leader'} schedules it. Nothing is due until then.</div>
        </div>
      )}
      {n.date ? <div>
        <h2 style={{ ...ui.h1, fontSize: 20 }}>Prep for {you} 1:1</h2>
        <div style={ui.sub}>
          {fmtDate(n.date, { weekday: 'long', month: 'short', day: 'numeric' })}{n.time ? ` at ${clock(n.time)}` : ''}{n.leader ? ` with ${n.leader}` : ''} · 20 minutes. Submit by {dueLabel(n.prepDue)}.
          {' '}Not submitted means no meeting, and it counts as a missed commitment.
        </div>
      </div> : <div>
        <h2 style={{ ...ui.h1, fontSize: 20 }}>Prep for {you} next 1:1</h2>
        <div style={ui.sub}>When the date is set, you’ll have until 8:00 PM the night before to look it over and submit.</div>
      </div>}

      <section style={ui.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>1. Wins and gratitude</div><div style={{ ...ui.label, color: GOLD }}>You’ll read these to open</div>
        </div>
        {WINS.map(([k, l]) => (
          <label key={k} style={lbl}>{l}<input disabled={!write} value={prep[k] || ''} onChange={set(k)} onBlur={() => write && save(false)} placeholder="One sentence" style={field} /></label>
        ))}
      </section>

      {f && <Financial f={f.financial} auto />}

      <section style={ui.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>3. What’s in the works?</div><div style={{ ...ui.label, color: GOLD }}>A and B filled in · you pick C and D</div>
        </div>
        {f && f.fub !== 'ok' && (
          <div style={{ ...ui.banner, fontSize: 13 }}>
            <i className="ti ti-info-circle" aria-hidden="true" style={{ color: GOLD, fontSize: 18 }} />
            <div>{f.fub === 'none'
              ? <>This section fills in from Follow Up Boss, and {data.self ? 'your account isn’t' : `${data.name}’s account isn’t`} linked to it yet. Ask operations to connect it.</>
              : <>This section fills in from {data.self ? 'your' : `${data.name}’s`} deals in Follow Up Boss, and there aren’t any yet. Once {data.self ? 'you go on appointments and sign clients' : 'they go on appointments and sign clients'}, they show up here.</>}
            </div>
          </div>
        )}
        <div style={{ ...ui.hint, marginTop: -2 }}>A and B come straight from Follow Up Boss, so there’s nothing to type. For C and D, pick from the lists.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
          <PickList title="A. Clients taken this month" items={f?.taken || []} empty="None yet this month" foot={f?.sourceMix ? `Source mix: ${f.sourceMix}` : ''} />
          <PickList title="B. Under contract this month" items={f?.uc || []} empty="None yet this month" />
        </div>

        <div style={sub}>C. Your next 4 clients taken <span style={{ fontWeight: 400, color: '#A8A8A8' }}>· from appointments you’ve gone on that haven’t signed</span></div>
        {nextPicks.map(p => (
          <div key={p.dealId} style={listRow}>
            <span>{p.name} <span style={{ color: '#A8A8A8' }}>· {p.source || p.side}</span></span>
            <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {['A', 'B'].map(r => (
                <button key={r} disabled={!write} onClick={() => rate(p.dealId, r)} aria-pressed={p.rating === r}
                  style={{ width: 36, height: 36, borderRadius: 8, fontWeight: 700, cursor: write ? 'pointer' : 'default', fontFamily: 'Montserrat, sans-serif',
                    border: `1px solid ${p.rating === r ? GOLD : '#555'}`, background: p.rating === r ? GOLD : 'transparent', color: p.rating === r ? '#0A0A0A' : '#FFFFFF' }}>{r}</button>
              ))}
              {write && <button aria-label={`Remove ${p.name}`} onClick={() => drop('next', p.dealId)} style={xBtn}>×</button>}
            </span>
          </div>
        ))}
        {write && nextPicks.length < 4 && (
          f && f.nextOptions.length > nextPicks.length
            ? <PickSelect options={unused(f.nextOptions, 'next')} onPick={id => addPick('next', id)} label={`Pick client ${nextPicks.length + 1} of 4`} />
            : <div style={ui.hint}>{nextPicks.length ? 'No more appointments to pick from.' : 'Nothing to pick yet. This list shows appointments you’ve gone on in the last 12 months that haven’t signed.'}</div>
        )}
        <div style={ui.hint}>A = very likely to sign. B = could go either way.</div>

        <div style={sub}>D. Signed clients you expect under contract in 30 days</div>
        {ucPicks.map(p => (
          <div key={p.dealId} style={listRow}>
            <span>{p.name}{p.side ? ` · ${p.side}` : ''}</span>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span style={{ color: '#A8A8A8' }}>{p.source}</span>
              {write && <button aria-label={`Remove ${p.name}`} onClick={() => drop('uc30', p.dealId)} style={xBtn}>×</button>}</span>
          </div>
        ))}
        {write && f && unused(f.ucOptions, 'uc30').length > 0 && <PickSelect options={unused(f.ucOptions, 'uc30')} onPick={id => addPick('uc30', id)} label="Add a client" />}
        {f && !f.ucOptions.length && <div style={ui.hint}>Nothing to pick yet. This list shows signed clients who aren’t under contract.</div>}
      </section>

      {QUESTIONS.map(([k, l]) => (
        <section key={k} style={ui.card}>
          <label style={{ ...lbl, color: '#FFFFFF', fontSize: 15, fontWeight: 700 }}>{l}
            <textarea disabled={!write} value={prep[k] || ''} onChange={set(k)} onBlur={() => write && save(false)} placeholder="Your answer" rows={3} style={{ ...field, resize: 'vertical', fontWeight: 400 }} />
          </label>
        </section>
      ))}

      {write && !n.date && <div style={ui.hint}>Your answers save as you go. Submit opens once your 1:1 is scheduled.</div>}
      {write && n.date && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button style={{ ...ui.goldBtn, justifyContent: 'center', minHeight: 50 }} disabled={busy} onClick={() => save(true)}>Submit prep</button>
          <div style={ui.hint}>Your answers save as you go. Once you submit, they lock and your leader sees them.</div>
        </div>
      )}
      {note && <div role="status" style={{ ...ui.hint, color: GOLD }}>{note}</div>}
    </>
  )
}

export function Financial({ f, auto }) {
  if (!f.hasPlan) {
    return (
      <section style={ui.card}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>2. Financial goals: are you on track?</div>
        <div style={ui.hint}>No locked-in business plan for this year yet. Finish it in My Business and this fills in on its own.</div>
      </section>
    )
  }
  return (
    <section style={ui.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>2. Financial goals: {auto ? 'are you on track?' : 'as of the prep'}</div>
        {auto && <div style={{ ...ui.label, color: GOLD }}>Filled in for you · from your {f.planYear || ''} plan</div>}
      </div>
      {f.startsSoon && <div style={ui.hint}>Your {f.planYear} plan starts January 1. Actuals and pace begin counting then.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        <Box k="Goal" v={money(f.goalGci)} s={`${f.goalTx} closings`} />
        <Box k="Actual" v={money(f.actualGci)} s={`${f.actualTx} closing${f.actualTx === 1 ? '' : 's'}`} />
        <Box k="Still need" v={money(f.needGci)} s={`${f.needTx} closings`} hi />
      </div>
      <div style={{ fontSize: 13 }}>
        {f.startsSoon ? <b style={{ color: GOLD }}>Starts January 1.</b>
          : f.onPace ? <b style={{ color: '#7CC98A' }}>▲ On pace.</b>
          : <><b style={{ color: RED }}>▼ Behind pace.</b> {f.behindBy} closing{f.behindBy === 1 ? '' : 's'} behind where the plan says to be today.</>}
      </div>
    </section>
  )
}
function Box({ k, v, s, hi }) {
  return (
    <div style={{ background: '#0A0A0A', borderRadius: 10, padding: 12, border: hi ? `1px solid ${GOLD}` : 'none', minWidth: 0 }}>
      <div style={{ fontSize: 11, color: '#A8A8A8' }}>{k}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: hi ? GOLD : '#FFFFFF' }}>{v}</div>
      <div style={{ fontSize: 12, color: '#8A8A8A' }}>{s}</div>
    </div>
  )
}
export function PickList({ title, items, empty = 'None', rating, foot }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 700 }}>{title}</div>
      {items.length ? items.map((p, i) => (
        <div key={i} style={listRow}>
          <span>{p.name}{p.side ? ` · ${p.side}` : ''}{rating && p.rating ? ` · ${p.rating}` : ''}</span>
          <span style={{ color: p.moved ? '#7CC98A' : '#A8A8A8', fontWeight: p.moved ? 600 : 400 }}>{p.moved ? tidyDates(p.moved) : p.source}</span>
        </div>
      )) : <div style={{ ...listRow, background: 'transparent', border: '1px dashed #555', color: '#8A8A8A' }}>{empty}</div>}
      {foot && <div style={{ fontSize: 12, fontWeight: 700, color: GOLD }}>{foot}</div>}
    </div>
  )
}
function PickSelect({ options, onPick, label }) {
  return (
    <select value="" onChange={e => e.target.value && onPick(e.target.value)} aria-label={label}
      style={{ ...field, color: '#A8A8A8', border: '1px dashed #555', background: 'transparent', cursor: 'pointer' }}>
      <option value="">+ {label}</option>
      {options.map(o => <option key={o.dealId} value={o.dealId}>{o.name}{o.side ? ` · ${o.side}` : ''}{o.source ? ` · ${o.source}` : ''}</option>)}
    </select>
  )
}
function Answer({ q, a }) {
  return <div><div style={{ fontSize: 12, fontWeight: 600, color: '#A8A8A8' }}>{q}</div><div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{a || '—'}</div></div>
}

function Past({ rows }) {
  if (!rows.length) return <div style={ui.dashed}><b>No past 1:1s yet.</b></div>
  return rows.map(o => (
    <section key={o.id} style={ui.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <b>{fmtDate(o.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}{o.leader ? ` · ${o.leader}` : ''}</b>
        <span style={{ color: STATE_COLOR[o.state], fontWeight: 600, fontSize: 13 }}>{o.stateLabel}</span>
      </div>
      {o.action && (
        <div style={{ fontSize: 13 }}>
          <span style={{ color: '#A8A8A8' }}>Action: </span>{o.action}
          {o.actionResult && <span style={{ color: RESULT_COLOR[o.actionResult], fontWeight: 600 }}> · {RESULT_LABEL[o.actionResult]}</span>}
        </div>
      )}
      {o.sharedNotes && <div style={{ fontSize: 13, background: '#0A0A0A', borderRadius: 8, padding: 10 }}><span style={{ color: GOLD, fontWeight: 600 }}>Notes from your leader: </span>{o.sharedNotes}</div>}
    </section>
  ))
}

function Record({ rec }) {
  return (
    <section style={ui.card}>
      <div style={{ fontSize: 15 }}>
        <b style={{ color: GOLD }}>{rec.status.decided ? `${rec.status.kept} of ${rec.status.decided} kept` : 'None answered yet'}</b>
        {' · '}<span style={{ color: LEVEL_COLOR[rec.status.level] }}>{rec.status.label}</span>
        <span style={ui.hint}> · last {rec.status.weeks} weeks</span>
      </div>
      <div style={ui.hint}>2 misses in 6 weeks is Watch. 3 or more is at risk of a PIP. “For cause” doesn’t count.</div>
      {rec.items.length ? rec.items.map((i, k) => (
        <div key={k} style={histRow}>
          <span style={{ minWidth: 0 }}><span style={{ color: '#A8A8A8' }}>{fmtDate(i.meeting_date, { month: 'short', day: 'numeric' })} · {i.kind}</span>{i.kind !== '1:1 prep' && i.text ? <><br />{i.text}</> : null}</span>
          <span style={{ color: RESULT_COLOR[i.state], fontWeight: 600, whiteSpace: 'nowrap' }}>{i.kind === '1:1 prep' ? (i.state === 'done' ? 'Ready' : 'Not prepared') : RESULT_LABEL[i.state]}</span>
        </div>
      )) : <div style={ui.hint}>Nothing to show yet.</div>}
    </section>
  )
}

const lbl = { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, fontWeight: 600, color: '#A8A8A8' }
const sub = { fontSize: 13, fontWeight: 700, marginTop: 6 }
const xBtn = { width: 32, height: 32, borderRadius: 8, border: '1px solid #444', background: 'transparent', color: '#A8A8A8', cursor: 'pointer', fontSize: 16 }
