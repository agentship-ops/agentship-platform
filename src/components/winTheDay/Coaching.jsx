import { useEffect, useState } from 'react'
import { useAuth } from '../../lib/AuthContext'
import WigAgent from './WigAgent'
import OneOnOneAgent from './OneOnOneAgent'
import { authHeader, GOLD, GREEN, RED, s as ui } from './wtdUi'

// Coaching in My Tools (Melissa, Dec 16, 2026): the agent's WIG and 1:1, with their
// commitment status once at the top. Tabs look like My Business's (gold when selected).
// Leaders and admins get a "Viewing" picker to open any agent's WIG and 1:1, look-only.

const TABS = [['wig', 'WIG'], ['oo', '1:1']]
const LEVEL = { ok: [GREEN, 'ti-circle-check'], watch: [GOLD, 'ti-alert-circle'], risk: [RED, 'ti-alert-triangle'] }

export default function Coaching({ initialTab }) {
  const { profile } = useAuth()
  const isLeader = ['leader', 'admin'].includes(profile?.account_type)
  const [tab, setTab] = useState(initialTab === 'oo' ? 'oo' : 'wig')
  const [people, setPeople] = useState(null) // { self, groups: [{ id, name, people: [{ id, name }] }] }
  const [agent, setAgent] = useState(null)   // null = myself
  const [status, setStatus] = useState(null) // commitment status for the person being viewed

  useEffect(() => {
    if (!isLeader) return
    let alive = true
    ;(async () => {
      try {
        const r = await fetch('/api/wig?action=people', { headers: await authHeader() })
        const j = await r.json()
        if (!r.ok || !alive) return
        setPeople(j)
        // Start on the first agent if I'm not an agent in a group myself.
        const all = j.groups.flatMap(g => g.people)
        if (!all.some(p => p.id === j.self) && all.length) setAgent(all[0].id)
      } catch (e) { /* picker just doesn't show */ }
    })()
    return () => { alive = false }
  }, [isLeader])

  useEffect(() => {
    let alive = true
    setStatus(null)
    ;(async () => {
      try {
        const q = new URLSearchParams({ action: 'oo' })
        if (agent) q.set('agent', agent)
        const r = await fetch('/api/wig?' + q, { headers: await authHeader() })
        const j = await r.json()
        if (r.ok && alive && j.record) setStatus(j.record.status)
      } catch (e) { /* the status card just doesn't show */ }
    })()
    return () => { alive = false }
  }, [agent])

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

  const lv = status ? (LEVEL[status.level] || LEVEL.ok) : null

  return (
    <div style={{ ...ui.page, maxWidth: 1180 }}>
      <div style={ui.head}>
        <div>
          <h1 style={ui.h1}>Coaching</h1>
          <div style={ui.sub}>Your WIG and your 1:1</div>
        </div>
        {picker}
      </div>

      {status && (
        <section style={{ ...ui.card, flexDirection: 'row', alignItems: 'center', gap: 14, border: `1px solid ${lv[0]}55` }}>
          <i className={`ti ${lv[1]}`} aria-hidden="true" style={{ fontSize: 26, color: lv[0] }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15 }}>
              <b style={{ color: GOLD }}>{status.decided ? `${status.kept} of ${status.decided} kept` : 'No commitments answered yet'}</b>
              {' · '}<span style={{ color: lv[0] }}>{status.label}</span>
            </div>
            <div style={ui.hint}>WIG commitments, 1:1 actions and 1:1 prep together, last {status.weeks} weeks. 2 misses is Watch. 3 or more is at risk of a PIP.</div>
          </div>
        </section>
      )}

      <div role="tablist" style={{ display: 'inline-flex', alignSelf: 'flex-start', gap: 4, background: '#1E1E1E', border: '1px solid #2a2a2a', borderRadius: 10, padding: 4 }}>
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            style={{
              minHeight: 38, padding: '0 22px', borderRadius: 8, cursor: 'pointer', border: 'none',
              background: tab === id ? GOLD : 'transparent', color: tab === id ? '#0A0A0A' : '#A8A8A8',
              fontFamily: 'Montserrat, sans-serif', fontSize: 14, fontWeight: tab === id ? 700 : 600,
            }}>{label}</button>
        ))}
      </div>

      {tab === 'wig'
        ? <WigAgent key={agent || 'me'} agentId={agent || undefined} hideStatus />
        : <OneOnOneAgent key={agent || 'me'} agentId={agent || undefined} hideStatus />}
    </div>
  )
}
