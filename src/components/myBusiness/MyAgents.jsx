// My Agents: leaders and admins see every agent's business at a glance,
// furthest behind at the top. Built only from shared data (mb_plan_goals,
// mb_plan_revisions, and Follow Up Boss deals); private plans are never read.
import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/AuthContext'
import { fubActuals, activityYtd, dealSum, monthActual, monthGoal, goalThru, R, $f, FIRST_PLAN_YEAR } from '../../lib/myBusiness/calc'
import { fubIdMap, DEAL_FIELDS, loadStandard } from '../../lib/myBusiness/data'
import LeaderCard from './LeaderCard'
import { MonthSelect, PaceTag, notStarted } from './ui'
import OneOnOnePanel from '../winTheDay/OneOnOnePanel'
import AgentYear from '../winTheDay/AgentYear'
import { ooGet, fmtDate, pill, STATE_COLOR } from '../winTheDay/ooUi'
import './mb.css'

// The lane set on the person's profile wins; otherwise the lane they picked in their plan.
const laneLabel = l => (l === 'program' ? 'Program' : l === 'collective' ? 'Collective' : '—')
const fullName = p => [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Unnamed'

export default function MyAgents() {
  const { profile } = useAuth()
  // View-only admins (Brett) see everything but get no staff controls.
  const isAdmin = profile?.account_type === 'admin' && !profile?.view_only
  const now = new Date(), realY = now.getFullYear(), curY = Math.max(realY, FIRST_PLAN_YEAR)
  const monthFor = y => (y < realY ? 11 : y > realY ? 0 : now.getMonth())
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState(null)
  const [profiles, setProfiles] = useState([])
  const [idMap, setIdMap] = useState({})
  const [goals, setGoals] = useState([])
  const [revs, setRevs] = useState([])
  const [deals, setDeals] = useState([])
  const [nurt, setNurt] = useState([])
  const [year, setYear] = useState(curY)
  const [thru, setThru] = useState(monthFor(curY))
  const [sel, setSel] = useState(null)
  const [unlocked, setUnlocked] = useState(null)
  const [laneFilter, setLaneFilter] = useState('all')
  const [sort, setSort] = useState({ key: 'lane', dir: 1 })
  const [ooNext, setOoNext] = useState({})   // agent id -> { date, state } for the Next 1:1 column
  const [ooOpen, setOoOpen] = useState(null) // agent whose 1:1 panel is open
  const [yearOpen, setYearOpen] = useState(null) // agent whose Agent Year is open (one panel at a time)
  const openOo = id => { setYearOpen(null); setOoOpen(o => (o === id ? null : id)) }
  const openYear = id => { setOoOpen(null); setYearOpen(o => (o === id ? null : id)) }
  const loadOo = () => ooGet({ action: 'oo_roster' }).then(j => setOoNext(j.next || {})).catch(() => {})
  // Agentship standard conversion rates for each lane, for the Standard column on the card.
  const [stdRates, setStdRates] = useState({})
  useEffect(() => {
    Promise.all(['collective', 'program'].map(d => loadStandard(d).then(r => [d, r && r.rates]).catch(() => [d, null])))
      .then(list => setStdRates(Object.fromEntries(list.filter(([, r]) => r))))
  }, [])
  useEffect(() => { loadOo() }, [])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [{ map, profiles: pr }, g, r, d, h, nu] = await Promise.all([
          fubIdMap(),
          supabase.from('mb_plan_goals').select('*'),
          supabase.from('mb_plan_revisions').select('id,user_id,plan_year,changed_at,reason,before,after'),
          supabase.from('leaderboard_deals').select(DEAL_FIELDS),
          // People kept off the roster (test accounts, founders who don't sell).
          supabase.from('mb_roster_hidden').select('user_id'),
          supabase.from('nurtures').select('agent_id,nurture_date'),
        ])
        for (const x of [g, r, d]) if (x.error) throw x.error
        if (!alive) return
        const hidden = new Set((h.data || []).map(x => x.user_id))
        setProfiles(pr.filter(p => !hidden.has(p.id))); setIdMap(map); setGoals(g.data || []); setRevs(r.data || []); setDeals(d.data || []); setNurt(nu.data || [])
        setLoading(false)
      } catch (e) { if (alive) { setErr(e.message || String(e)); setLoading(false) } }
    })()
    return () => { alive = false }
  }, [])

  const years = useMemo(() => [...new Set([curY, ...goals.map(g => g.plan_year)])].filter(y => y >= FIRST_PLAN_YEAR).sort((a, b) => a - b), [goals, curY])
  function changeYear(y) { setYear(y); setThru(monthFor(y)); setSel(null) }

  const rows = useMemo(() => {
    const goalOf = {}; goals.filter(g => g.plan_year === year).forEach(g => { goalOf[g.user_id] = g })
    const people = profiles.filter(p => p.account_type === 'agent' || goalOf[p.id])
    return people.map(p => {
      const g = goalOf[p.id]
      const ids = idMap[p.id] || []
      const act = fubActuals(deals.filter(d => ids.includes(Number(d.owner_fub_user_id))), year, nurt.filter(n => n.agent_id === p.id))
      if (!g || !g.committed_at) return { p, g, act, noPlan: true, ratio: -1 }
      const s = g.summary, frac = (thru + 1) / 12
      const ytd = activityYtd(s.nurtures || [], act, thru), inc = dealSum(act, s.division, 0, thru)
      // Closings goal to date is the same running total the monthly goals add up to.
      const cT = goalThru(s.tx, thru), gT = s.gci * frac
      const ok = (v, t) => v >= t && t > 0
      return {
        p, g, act, s, ytd, inc, cT, gT,
        setGoal: monthGoal(s.chain.set || 0, thru), setAct: monthActual('set', thru, s.nurtures || [], act),
        onAll: ytd.closed >= cT && s.tx > 0 && ok(inc.gci, gT), ratio: cT ? ytd.closed / cT : 0,
      }
    }).sort((a, b) => a.ratio - b.ratio)
  }, [profiles, idMap, goals, deals, year, thru])

  const current = sel && rows.find(r => r.p.id === sel)

  useEffect(() => {
    setUnlocked(null)
    if (!isAdmin || !current || year >= curY) return
    supabase.rpc('mb_plan_unlocked', { p_user: current.p.id, p_year: year }).then(({ data }) => setUnlocked(!!data))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, year, isAdmin])

  async function toggleUnlock() {
    const next = !unlocked
    const { data, error } = await supabase.rpc('mb_set_plan_unlocked', { p_user: current.p.id, p_year: year, p_unlocked: next })
    if (!error && data) setUnlocked(next)
  }

  if (loading) return <div className="mb"><div className="wrap single"><p className="note">Loading your agents…</p></div></div>
  if (err) return <div className="mb"><div className="wrap single"><h1>My Agents</h1><p className="lede">Something went wrong: {err}</p></div></div>

  const header = (
    <div className="ctl-row">
      <div className="field"><label>Year</label>
        <select className="input" value={year} onChange={e => changeYear(+e.target.value)}>
          {years.map(y => <option key={y} value={y}>{y}{y < curY ? ' (past)' : ''}</option>)}
        </select>
      </div>
      <MonthSelect label="Through month" value={thru} onChange={setThru} year={year} />
      <div className="field"><label>Lane</label>
        <select className="input" value={laneFilter} onChange={e => setLaneFilter(e.target.value)}>
          <option value="all">All</option>
          <option value="Collective">Collective</option>
          <option value="Program">Program</option>
        </select>
      </div>
    </div>
  )

  if (current) {
    return (
      <div className="mb"><div className="wrap single"><div className="main">
        <button type="button" className="btn ghost" style={{ marginBottom: 18 }} onClick={() => setSel(null)}>All agents</button>
        <p className="kicker">Business plan</p><h1>{fullName(current.p)}</h1>
        {current.noPlan ? (
          <p className="lede">No locked-in plan for {year} yet. This is a good one to follow up on after the clinic.</p>
        ) : (
          <LeaderCard s={{ ...current.s, name: fullName(current.p), division: current.p.division || current.s.division }} act={current.act} year={year} thru={thru} setThru={setThru} stdRates={stdRates[current.p.division || current.s.division]}
            revisions={revs.filter(r => r.user_id === current.p.id && r.plan_year === year)} committedAt={current.g.committed_at}>
            {isAdmin && year < curY && unlocked != null && (
              <div className="banner flex" style={{ marginTop: 16, marginBottom: 0 }}>
                <span>{unlocked ? `${year} is unlocked. This agent can edit it.` : new Date() > new Date(year + 1, 0, 31, 23, 59, 59) ? `${year} is read-only for this agent.` : `${year} becomes read-only after January 31, ${year + 1}.`}</span>
                <button type="button" className="btn ghost" style={{ padding: '8px 16px', fontSize: 13 }} onClick={toggleUnlock}>{unlocked ? `Lock ${year}` : `Unlock ${year}`}</button>
              </div>
            )}
          </LeaderCard>
        )}
      </div></div></div>
    )
  }

  const pending = notStarted(year)
  // Show All, or only the Collective or Program lane. The list is grouped by
  // lane (Collective, then Program), A to Z within each.
  const byName = (a, b) => fullName(a.p).localeCompare(fullName(b.p))
  const laneOf = r => laneLabel(r.p.division || r.s?.division || r.g?.lane)
  // Click a column heading to sort by it; click again to flip the order.
  // Ties fall back to the agent's name.
  const closedYtd = r => (r.noPlan ? r.act.months.slice(0, thru + 1).reduce((t, m) => t + m.closed, 0) : r.ytd.closed)
  const paceRank = r => (r.noPlan ? 0 : pending ? 2 : r.onAll ? 3 : 1)  // No plan, Behind, Starts Jan 1, On pace
  const SORT = {
    name: (a, b) => byName(a, b),
    lane: (a, b) => laneOf(a).localeCompare(laneOf(b)),
    closings: (a, b) => closedYtd(a) - closedYtd(b),
    gci: (a, b) => (a.inc?.gci || 0) - (b.inc?.gci || 0),
    appts: (a, b) => (a.noPlan ? a.act.months[thru].set : a.setAct) - (b.noPlan ? b.act.months[thru].set : b.setAct),
    pace: (a, b) => paceRank(a) - paceRank(b),
  }
  const sorted = rows.filter(r => laneFilter === 'all' || laneOf(r) === laneFilter)
    .sort((a, b) => sort.dir * SORT[sort.key](a, b) || byName(a, b))
  const sortTh = (key, label) => (
    <th aria-sort={sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="th-sort" onClick={() => setSort(s => ({ key, dir: s.key === key ? -s.dir : 1 }))}>
        {label}<span aria-hidden="true">{sort.key === key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}</span>
      </button>
    </th>
  )
  return (
    <div className="mb"><div className="wrap single"><div className="main">
      <p className="kicker">Leader view</p><h1>My Agents</h1>
      <p className="lede">Everyone's business at a glance. Click a column heading to sort by it, a name to open their business plan, or Next 1:1 to open their 1:1.</p>
      {header}
      <div className="tbl-wrap"><table>
        <thead><tr>{sortTh('name', 'Agent')}{sortTh('lane', 'Lane')}{sortTh('closings', 'Closings YTD / plan')}{sortTh('gci', 'GCI YTD / plan')}{sortTh('appts', 'Appts set this month / goal')}{sortTh('pace', 'Pace')}<th>Next 1:1</th><th>Year</th></tr></thead>
        <tbody>{sorted.map(r => pending ? (
          // Before the plan year begins there is nothing to compare yet, so the
          // numbers stay blank; the agent's card still shows their full plan.
          <tr key={r.p.id}>
            <td><button type="button" className="linkbtn" onClick={() => setSel(r.p.id)}>{fullName(r.p)}</button></td>
            <td>{laneLabel(r.p.division || r.s?.division || r.g?.lane)}</td><td>—</td><td>—</td><td>—</td>
            <td>{r.noPlan ? <span className="tag">No plan yet</span> : <PaceTag year={year} />}</td>
            <td><OoCell n={ooNext[r.p.id]} open={ooOpen === r.p.id} onClick={() => openOo(r.p.id)} /></td>
            <td><button type="button" onClick={() => openYear(r.p.id)} aria-expanded={yearOpen === r.p.id} style={{ ...pill(yearOpen === r.p.id ? '#C9A84C' : '#A8A8A8'), cursor: 'pointer', fontFamily: 'Montserrat, sans-serif' }}><i className="ti ti-calendar-stats" aria-hidden="true" /> Agent Year</button></td>
          </tr>
        ) : (
          <tr key={r.p.id}>
            <td><button type="button" className="linkbtn" onClick={() => { setSel(r.p.id); setThru(thru) }}>{fullName(r.p)}</button></td>
            {r.noPlan ? (
              <><td>{laneLabel(r.p.division || r.g?.lane)}</td><td>{r.act.months.slice(0, thru + 1).reduce((s, m) => s + m.closed, 0)} / —</td><td>—</td><td>{r.act.months[thru].set} / —</td><td><span className="tag">No plan yet</span></td></>
            ) : (
              <><td>{laneLabel(r.p.division || r.s.division)}</td>
                <td>{R(r.ytd.closed)} / {r.cT}</td><td>{$f(r.inc.gci)} / {$f(r.gT)}</td><td>{r.setAct} / {r.setGoal}</td>
                <td><PaceTag on={r.onAll} year={year} /></td></>
            )}
            <td><OoCell n={ooNext[r.p.id]} open={ooOpen === r.p.id} onClick={() => openOo(r.p.id)} /></td>
            <td><button type="button" onClick={() => openYear(r.p.id)} aria-expanded={yearOpen === r.p.id} style={{ ...pill(yearOpen === r.p.id ? '#C9A84C' : '#A8A8A8'), cursor: 'pointer', fontFamily: 'Montserrat, sans-serif' }}><i className="ti ti-calendar-stats" aria-hidden="true" /> Agent Year</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      {ooOpen && <OneOnOnePanel agentId={ooOpen} onClose={() => setOoOpen(null)} onChanged={loadOo} />}
      {yearOpen && <AgentYear agentId={yearOpen} onClose={() => setYearOpen(null)} onOpenOneOnOne={() => openOo(yearOpen)} />}
    </div></div></div>
  )
}

// Next 1:1 column: the date and whether prep is in, or "Set date". Opens the 1:1 panel.
function OoCell({ n, open, onClick }) {
  const label = n ? `${fmtDate(n.date, { month: 'short', day: 'numeric' })} · ${n.state === 'ready' ? 'Ready' : 'Not yet'}` : 'Set date'
  const color = n ? STATE_COLOR[n.state] : '#A8A8A8'
  return (
    <button type="button" onClick={onClick} aria-expanded={open}
      style={{ ...pill(color), cursor: 'pointer', fontFamily: 'Montserrat, sans-serif', background: open ? `${color}33` : `${color}1A` }}>
      <i className={`ti ${n ? (n.state === 'ready' ? 'ti-check' : 'ti-clock') : 'ti-calendar-plus'}`} aria-hidden="true" /> {label}
    </button>
  )
}
