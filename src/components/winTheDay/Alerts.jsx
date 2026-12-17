import { useEffect, useState } from 'react'
import { GOLD, s as ui } from './wtdUi'
import { ooGet, fmtDate } from './ooUi'
import OneOnOnePanel from './OneOnOnePanel'
import AgentYear from './AgentYear'

// Leader Portal → Alerts: everything about the agents you lead that needs you, worst first.
// Nothing is stored: each alert comes from the live data and goes away once it's handled.

const LEVEL = { 3: ['Urgent', '#F08A8A'], 2: ['Needs you', GOLD], 1: ['Heads up', '#A8A8A8'] }
const ICON = { status: 'ti-alert-octagon', prep: 'ti-clipboard-x', unmarked: 'ti-help-circle', phase: 'ti-stairs-up', capacity: 'ti-alert-triangle', schedule: 'ti-calendar-plus', prepdue: 'ti-clock', fub: 'ti-plug-off', request: 'ti-hand-finger' }

export default function Alerts() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(null) // { agentId, view: 'oo' | 'year', key }
  const load = async () => { try { setD(await ooGet({ action: 'oo_alerts' })); setErr('') } catch (e) { setErr(e.message) } }
  useEffect(() => { load() }, [])
  if (err) return <div style={ui.loading}>{err}</div>
  if (!d) return <div style={ui.loading}>Checking on your agents…</div>

  return (
    <div style={{ ...ui.page, maxWidth: 1180 }}>
      <div>
        <h1 style={ui.h1}>Alerts</h1>
        <div style={ui.sub}>Everything about the agents you lead that needs you, worst first. Each one clears on its own once it’s handled.</div>
      </div>
      {!d.alerts.length && <div style={ui.dashed}><b>All clear.</b><div style={ui.hint}>Nothing needs you right now.</div></div>}
      {d.alerts.map((a, i) => {
        const key = `${a.agentId}-${a.kind}-${i}`
        const [lvl, color] = LEVEL[a.level]
        const isOpen = open && open.key === key
        return (
          <div key={key}>
            <section style={{ ...ui.card, flexDirection: 'row', alignItems: 'center', gap: 14, borderLeft: `3px solid ${color}` }}>
              <i className={`ti ${ICON[a.kind] || 'ti-bell'}`} aria-hidden="true" style={{ fontSize: 22, color }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{lvl}</div>
                <div style={{ fontSize: 14 }}><b>{a.agent}</b>: {a.text.replace(/(\d{4}-\d{2}-\d{2})/g, m => fmtDate(m, { weekday: 'short', month: 'short', day: 'numeric' }))}</div>
              </div>
              {a.open && (
                <button style={ui.ghostBtnSm} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : { agentId: a.agentId, view: a.open, key })}>
                  {isOpen ? 'Close' : a.open === 'year' ? 'Open Agent Year' : a.kind === 'request' || a.kind === 'schedule' ? 'Schedule a 1:1' : 'Open 1:1'}
                </button>
              )}
            </section>
            {isOpen && (open.view === 'year'
              ? <AgentYear agentId={a.agentId} onClose={() => { setOpen(null); load() }} onOpenOneOnOne={() => setOpen({ ...open, view: 'oo' })} />
              : <OneOnOnePanel agentId={a.agentId} onClose={() => { setOpen(null); load() }} onChanged={load} />)}
          </div>
        )
      })}
    </div>
  )
}
