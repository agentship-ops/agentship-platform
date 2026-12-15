// My Plan upgrade (Kalie's My Plan mockup): conversion-rate sliders, "What it takes"
// with the standard floor, the lever, the capacity check at 36 closings, and a
// What-if sandbox that never saves.
import { useState } from 'react'
import { FUNNEL, STD_FUNNEL, MAX_RATE, chainFor, whatItTakes, STD_FLOOR, R, weekAvg } from '../../lib/myBusiness/calc'

const GOLD = '#C9A84C'
const UP = '#7CC98A'
const DOWN = '#F08A8A'

// One slider per conversion rate. base = the rate to compare against (shown as "plan 50%").
export function RateSliders({ rates, base, onChange, disabled, baseLabel = 'plan' }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {FUNNEL.map(([key, , desc]) => {
        const max = MAX_RATE[key] ?? 100
        const v = Math.min(max, Math.max(0, Number(rates[key]) || 0))
        const b = base ? Number(base[key]) : null
        const color = b == null || v === b ? GOLD : v > b ? UP : DOWN
        return (
          <div key={key}>
            <label htmlFor={`rate-${key}-${baseLabel}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 14 }}>
              <span>{desc}</span>
              <span><b style={{ color }}>{v}%</b>{b != null && <span className="note"> · {baseLabel} {b}%</span>}</span>
            </label>
            <input id={`rate-${key}-${baseLabel}`} type="range" min="5" max={max} step="1" value={v} disabled={disabled}
              onChange={e => onChange(key, Number(e.target.value))}
              style={{ width: '100%', accentColor: GOLD, height: 28 }} />
          </div>
        )
      })}
    </div>
  )
}

// Step 8: each rate with the standard, the agent's real rate from Follow Up Boss, and what the plan uses.
export function RatesTable({ live, planRates, locked }) {
  return (
    <>
      <div className="tbl-wrap"><table>
        <thead><tr><th>Conversion rate</th><th>Standard</th><th>Yours</th><th>{locked ? 'Your plan' : 'Plan uses'}</th></tr></thead>
        <tbody>{FUNNEL.map(([key, , desc]) => {
          const r = live[key]
          const color = r.yours == null ? undefined : r.yours > r.std ? UP : r.yours < r.std ? DOWN : GOLD
          const plan = locked ? Number(planRates[key]) : r.uses
          return (
            <tr key={key}>
              <td>{desc}</td>
              <td>{r.std}%</td>
              <td>{r.yours == null ? <span className="note">No deals yet</span>
                : <><b style={{ color }}>{r.yours}%</b><span className="note"> · {r.made} of {r.of}</span></>}</td>
              <td><b>{plan}%</b></td>
            </tr>
          )
        })}</tbody>
      </table></div>
      <p className="note">
        <b>Yours</b> is the last 12 months in Follow Up Boss (nurtures come from MOTIF). Green is above the standard, red is below.
        {locked
          ? ' Your plan keeps the rates it was locked with.'
          : ' Plan uses blends yours with the standard: with only a few deals it leans on the standard, and every deal moves it closer to your real number.'}
      </p>
    </>
  )
}

// What it takes, with the agent's target (plan or standard, whichever is higher).
export function TakesTable({ chain, std }) {
  const rows = whatItTakes(chain, std)
  return (
    <>
      <div className="tbl-wrap"><table>
        <thead><tr><th></th><th>This year</th><th>Each month</th><th>Each week</th><th>Your target</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.key} className={r.key === 'closed' ? 'key' : undefined}>
            <td>{r.label}</td><td>{r.year}</td><td>{r.month}</td><td>{r.week}</td>
            <td><b style={{ color: r.carried ? GOLD : undefined }}>{r.target} / {r.unit === 'week' ? 'wk' : 'mo'}</b></td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="note">
        Monthly and weekly numbers are averages, so they add up to your year. Under 10 they show one decimal. Your target is the higher of your plan or the Agentship standard
        ({std.nurtures_per_week} nurtures, {std.appts_set_per_week} appointments set and {std.appts_held_per_week} gone on a week, {std.taken_per_month_phase1} client taken a month).
        <b style={{ color: GOLD }}> Gold</b> means the standard is carrying you.
      </p>
    </>
  )
}

const perWeek = (tx, funnel) => (chainFor(tx, funnel).nurture || 0) / 52
const one = n => (Math.round(n * 10) / 10).toString()

// The lever: what these rates do to weekly nurtures compared with another set of rates.
export function Lever({ tx, rates, against, againstLabel }) {
  if (!tx) return null
  const diff = perWeek(tx, against) - perWeek(tx, rates)
  const same = Math.abs(diff) < 0.05
  return (
    <div className="banner" style={{ display: 'block' }}>
      <b>The lever. </b>
      {same
        ? 'Move one rate. A 15-point jump at a single stage can be worth several nurtures a week. The stage that breaks first is the coaching conversation.'
        : diff > 0
          ? `At these rates you need about ${one(diff)} fewer nurtures a week than at ${againstLabel} for the same ${tx} closings. Better conversion, same results, less grind.`
          : `At these rates you need about ${one(-diff)} more nurtures a week than at ${againstLabel} to hit the same ${tx} closings.`}
    </div>
  )
}

export function Capacity({ tx, std, leader }) {
  const at = std.capacity_flag_closings || STD_FLOOR.capacity_flag_closings
  if (!tx || tx < at) return null
  return (
    <div className="banner" style={{ display: 'flex', gap: 12, alignItems: 'flex-start', borderColor: GOLD }}>
      <i className="ti ti-alert-triangle" aria-hidden="true" style={{ color: GOLD, fontSize: 20, marginTop: 2 }} />
      <div>
        <b>Capacity check{leader ? '' : ' · goes to your next 1:1'}</b>
        <div style={{ marginTop: 4 }}>
          At {tx} closings, the question isn’t only more hours. It’s leverage: a showing specialist, TC support, or a buyer’s agent.
          {leader ? ' Bring it up at the next 1:1.' : ' Your leader will bring this to your 1:1.'}
        </div>
      </div>
    </div>
  )
}

// What if? A sandbox on Your Plan. Move closings and rates to see what changes. Never saves.
export function WhatIfCard({ tx, funnel, std }) {
  const start = { tx: tx || 12, rates: { ...funnel } }
  const [w, setW] = useState(start)
  const changed = w.tx !== start.tx || Object.keys(start.rates).some(k => Number(w.rates[k]) !== Number(start.rates[k]))
  const chain = chainFor(w.tx, w.rates)
  return (
    <div className="sum-sec">
      <h2>What if?</h2>
      <p className="note">Try a different goal or different rates and see what your week would look like. This is a preview only. It doesn’t change your plan.</p>
      <label htmlFor="wi-tx" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: 14, marginTop: 8 }}>
        <span>Closings goal</span><b style={{ fontSize: 26, color: GOLD }}>{w.tx}</b>
      </label>
      <input id="wi-tx" type="range" min="1" max="60" step="1" value={w.tx} onChange={e => setW(x => ({ ...x, tx: Number(e.target.value) }))}
        style={{ width: '100%', accentColor: GOLD, height: 28 }} />
      <div className="note" style={{ display: 'flex', justifyContent: 'space-between' }}><span>1</span><span>Your plan: {start.tx}</span><span>60</span></div>
      <div style={{ marginTop: 16 }}>
        <RateSliders rates={w.rates} base={start.rates} baseLabel="plan" onChange={(k, v) => setW(x => ({ ...x, rates: { ...x.rates, [k]: v } }))} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '10px 0' }}>
        <button type="button" className="btn ghost" disabled={!changed} onClick={() => setW(start)}>Reset to my plan</button>
      </div>
      <Capacity tx={w.tx} std={std} />
      <TakesTable chain={chain} std={std} />
      <Lever tx={w.tx} rates={w.rates} against={start.rates} againstLabel="your plan’s rates" />
      {w.tx !== start.tx && (
        <p className="note">At {w.tx} closings you’d need about {weekAvg(chain.nurture)} nurtures a week, compared with {weekAvg(chainFor(start.tx, start.rates).nurture)} in your plan.</p>
      )}
    </div>
  )
}

export { STD_FUNNEL, R }
