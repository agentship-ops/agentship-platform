// The card a leader sees for one agent. Agents see this same card, for
// themselves only, under "What My Leader Sees". Built only from shared data:
// the plan goals summary, plan history, and Follow Up Boss deals.
import { useState } from 'react'
import { ACT, MONTHS, STAGES, TRAJ, STD_FUNNEL, R, $f, num, laneName, activityYtd, monthActual, dealSum, goalThru, monthGoal, weekAvg, zillowLever, lbdDeals } from '../../lib/myBusiness/calc'
import { MonthSelect, Seg, PaceTag, LineChart, fmtDate, notStarted } from './ui'

// The planned P&L, grouped and without parentheses (Melissa, Dec 15, 2026), so the money that
// goes to Zillow and the Agentship partnership reads as where GCI goes, not as losses.
export function PlanPLRows({ s }) {
  const p = s.plan
  const cushion = p.net - s.income
  return (
    <>
      <tr><td>Gross commission (GCI)</td><td>{$f(p.gci)}</td></tr>
      <tr className="grp"><td colSpan={2}>Where your GCI goes</td></tr>
      <tr className="ind"><td>Zillow referral fees, on deals Zillow brought you</td><td>{$f(p.zfee)}</td></tr>
      <tr className="ind"><td>Your Agentship partnership: coaching, systems, TC support, marketing</td><td>{$f(p.split)}</td></tr>
      <tr className="key"><td>Your commission income</td><td>{$f(p.take)}</td></tr>
      <tr className="grp"><td colSpan={2}>Running your business</td></tr>
      <tr className="ind"><td>KW royalty and cap</td><td>{$f(p.kw)}</td></tr>
      <tr className="ind"><td>Business expenses</td><td>{$f(p.exp)}</td></tr>
      <tr className="key big"><td>Your net profit</td><td>{$f(p.net)}</td></tr>
      <tr className="ind"><td>Your income goal</td><td>{$f(s.income)}</td></tr>
      {cushion > 0.5 && <tr className="ind2"><td>Cushion from rounding up to whole deals</td><td>+{$f(cushion)}</td></tr>}
    </>
  )
}
export const CushionNote = ({ s }) => (s.plan.net - s.income > 0.5
  ? <p className="note">Your plan rounds up to a whole number of closings, so your net profit lands a little above your income goal.</p>
  : null)

// The Zillow lever (Melissa, Dec 15, 2026). Shown when at least 10% of the plan comes from Zillow.
export function ZillowCallout({ s }) {
  const z = zillowLever(s)
  if (!z) return null
  return (
    <div className="banner" style={{ borderLeft: '3px solid var(--gold)', marginTop: 16 }}>
      About {R(z.zp * 100)}% of your plan comes from Zillow. Every 10% you move to your own leads adds about <b>{$f(z.perClosing)}</b> to
      each closing, or about <b>{$f(Math.round(z.perYear / 100) * 100)}</b> across your {s.tx} deals.
    </div>
  )
}

export function PlanHistory({ revisions, committedAt }) {
  if (!revisions || !revisions.length) return null
  const ch = (a, b, f) => (a === b ? f(b) : <>{f(a)} → <b>{f(b)}</b></>)
  return (
    <>
      <h2>Plan History</h2>
      <p className="note">{committedAt ? `Locked in ${fmtDate(committedAt)}. ` : ''}Every change since then:</p>
      <div className="tbl-wrap"><table>
        <thead><tr><th>Changed</th><th>Income goal</th><th>Transactions</th><th>GCI goal</th></tr></thead>
        <tbody>
          {revisions.slice().sort((a, b) => String(b.changed_at).localeCompare(String(a.changed_at))).map(r => (
            <tr key={r.id || r.changed_at}>
              <td style={{ whiteSpace: 'normal' }}><b>{fmtDate(r.changed_at)}</b><br /><span className="note">{r.reason || 'No reason given'}</span></td>
              <td>{ch(R(r.before?.income || 0), R(r.after?.income || 0), $f)}</td>
              <td>{ch(r.before?.tx || 0, r.after?.tx || 0, String)}</td>
              <td>{ch(R(r.before?.gci || 0), R(r.after?.gci || 0), $f)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  )
}


// Activity goal vs actual, weekly / monthly / year. Shared by the full card and the coaching page.
export function ActivityTable({ s, act, year, thru, title = 'Activity: Goal vs. Actual' }) {
  const [period, setPeriod] = useState('month')
  const nurtures = s.nurtures || []
  const ytd = activityYtd(nurtures, act, thru)
  const pending = notStarted(year)
  const weeks = (thru + 1) * 52 / 12
  const actRows = ACT.map(([key, l]) => {
    const goalYr = s.chain[key] || 0
    let goal, actual
    // Goals add up to the plan: each month's own goal, and averages with one decimal under 10.
    if (period === 'year') { goal = R(goalYr); actual = ytd[key] }
    else if (period === 'month') { goal = monthGoal(goalYr, thru); actual = monthActual(key, thru, nurtures, act) }
    else { goal = weekAvg(goalYr); actual = Math.round(ytd[key] / weeks * 10) / 10 }
    const pct = goal ? Math.round(actual / goal * 100) : 0
    return (
      <tr key={key} className={key === 'closed' ? 'key' : undefined}>
        <td>{l}</td><td>{goal}</td><td>{pending ? '—' : actual}</td>
        <td><div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end' }}>
          {pending ? <span className="tag">Starts Jan 1</span> : <><div className="bar"><i style={{ width: Math.min(100, pct) + '%' }} /></div><span style={{ minWidth: 42 }}>{goal ? pct + '%' : '—'}</span></>}
        </div></td>
      </tr>
    )
  })
  const periodLabel = period === 'year' ? 'Year to date vs. the full-year goal' : period === 'month' ? `${MONTHS[thru]} ${year}` : `Average week, January through ${MONTHS[thru]}`

  return (
    <>
      <div className="headrow"><h2>{title}</h2><Seg value={period} onChange={setPeriod} options={[['week', 'Weekly'], ['month', 'Monthly'], ['year', 'Annually']]} /></div>
      <p className="note">{periodLabel}</p>
      <div className="tbl-wrap"><table><thead><tr><th></th><th>Goal</th><th>Actual</th><th>Progress</th></tr></thead><tbody>{actRows}</tbody></table></div>
    </>
  )
}

// Conversion rates: the Agentship standard, the plan's rates, and actual year to date.
export function RatesTable({ s, act, year, thru, stdRates }) {
  const ytd = activityYtd(s.nurtures || [], act, thru)
  const pending = notStarted(year)
  // Standard, goal, actual (Melissa, Dec 15, 2026). Below plan reads "N pts to go", not a negative.
  const rateRows = STAGES.map(([from, to, l]) => {
    const goal = num(s.funnel[from])
    const std = Number((stdRates || {})[from]) || STD_FUNNEL[from]
    const a = !pending && ytd[from] > 0 ? Math.round(ytd[to] / ytd[from] * 100) : null
    const diff = a == null ? '—' : a >= goal ? (a > goal ? '+' + (a - goal) + ' pts' : 'On plan') : <span className="togo">{goal - a} pts to go</span>
    return <tr key={from}><td>{l}</td><td style={{ color: 'var(--muted)' }}>{std}%</td><td>{goal}%</td><td>{a == null ? '—' : a + '%'}</td><td>{diff}</td></tr>
  })

  return (
    <>
      <h2>Conversion Rates</h2>
      <p className="note">The Agentship standard, the plan's rates, and actual rates year to date</p>
      <div className="tbl-wrap"><table><thead><tr><th></th><th>Standard</th><th>Goal</th><th>Actual</th><th>Compared to plan</th></tr></thead><tbody>{rateRows}</tbody></table></div>
    </>
  )
}

// stdRates: the Agentship standard conversion rates for the agent's lane (standards.rates).
export default function LeaderCard({ s, act, revisions, committedAt, year, thru, setThru, they = true, stdRates, children }) {
  const [metric, setMetric] = useState('nurture')
  const nurtures = s.nurtures || []
  const ytd = activityYtd(nurtures, act, thru)
  const frac = (thru + 1) / 12
  const pending = notStarted(year)
  // Closings goal to date, the same running total the monthly goals add up to.
  const tgt = goalThru(s.tx, thru), on = ytd.closed >= tgt && s.tx > 0
  const inc = dealSum(act, s.division, 0, thru)
  const pg = s.plan.gci * frac, pt = s.plan.take * frac
  const ok = (v, t) => v >= t && t > 0

  const metricName = TRAJ.find(t => t[0] === metric)[1]
  // No dots before the year starts. The goal line is the plan's monthly average.
  const trajActual = []; if (!pending) for (let i = 0; i <= thru; i++) trajActual.push(monthActual(metric, i, nurtures, act))
  const trajGoal = MONTHS.map(() => (s.chain[metric] || 0) / 12)

  return (
    <article className="agent-card">
      <header><h3>{s.name || 'Your name'}</h3><span className="note">{laneName(s.division)}</span></header>
      <div className="kv">
        <div><span>Income goal</span><b>{$f(s.income)}</b></div>
        <div><span>Transaction goal</span><b>{s.tx || '—'}</b></div>
        <div><span>GCI goal</span><b>{$f(s.gci)}</b></div>
        <div><span>Closings YTD</span><b>{R(ytd.closed)} <PaceTag on={on} year={year} /></b></div>
      </div>
      {s.tx > 0 && (
        <div className="kv" style={{ marginTop: 14 }}>
          <div><span>Deals that cover your living costs and business</span><b>{s.breakEven || '—'}</b></div>
          <div><span>Deals that fund your life by design</span><b style={{ color: 'var(--gold-text)' }}>{lbdDeals(s.tx, s.breakEven)}</b></div>
          <div><span>What each closing pays you</span><b>{$f(s.blended || 0)}</b></div>
        </div>
      )}
      <ZillowCallout s={s} />
      {children}
      <div style={{ marginTop: 20 }}><MonthSelect label="Through month" value={thru} onChange={setThru} year={year} /></div>

      <h2>Income vs. Plan</h2>
      <p className="note">Year to date through {MONTHS[thru]}, from closed deals in Follow Up Boss</p>
      <div className="tbl-wrap"><table>
        <thead><tr><th></th><th>Actual YTD</th><th>Plan to date</th><th>Full-year plan</th><th></th></tr></thead>
        <tbody>
          <tr><td>Gross commission (GCI)</td><td>{$f(inc.gci)}</td><td>{$f(pg)}</td><td>{$f(s.plan.gci)}</td><td><PaceTag on={ok(inc.gci, pg)} year={year} /></td></tr>
          <tr className="key"><td>Your commission income</td><td>{$f(inc.take)}</td><td>{$f(pt)}</td><td>{$f(s.plan.take)}</td><td><PaceTag on={ok(inc.take, pt)} year={year} /></td></tr>
        </tbody>
      </table></div>

      <h2>Planned P&amp;L</h2>
      <div className="tbl-wrap"><table className="narrow"><thead><tr><th>{year}</th><th>Planned</th></tr></thead><tbody><PlanPLRows s={s} /></tbody></table></div>
      <CushionNote s={s} />

      <ActivityTable s={s} act={act} year={year} thru={thru} />
      <RatesTable s={s} act={act} year={year} thru={thru} stdRates={stdRates} />

      <div className="headrow"><h2>Business Trajectory</h2></div>
      <Seg value={metric} onChange={setMetric} options={TRAJ} />
      <LineChart labels={MONTHS} count note={pending ? 'First month starts Jan 1' : null}
        series={[{ vals: trajGoal, stroke: 'var(--muted)', w: 1.5, dash: true }, { vals: trajActual, stroke: 'var(--gold)', w: 3, dots: true }]}
        legend={[[`${metricName} completed each month`, { background: 'var(--gold)', height: 3 }], ['Monthly goal', 'dash']]} />

      <PlanHistory revisions={revisions} committedAt={committedAt} />

      <h2>Accountability</h2>
      <p className="note">How {they ? "they'll hold themselves" : "I'll hold myself"} accountable</p>
      <p className="quote">{s.acc?.self || 'Not answered yet.'}</p>
      <p className="note">How {they ? 'they want their' : 'I want my'} leader to hold {they ? 'them' : 'me'} accountable</p>
      <p className="quote">{s.acc?.leader || 'Not answered yet.'}</p>
    </article>
  )
}
