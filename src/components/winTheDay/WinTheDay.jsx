import { useEffect, useState } from 'react'
import { useAuth } from '../../lib/AuthContext'
import WinTheDaySheet from './WinTheDaySheet'
import WigAgent from './WigAgent'
import OneOnOneAgent from './OneOnOneAgent'
import { authHeader, GOLD, s as ui } from './wtdUi'

// Win the Day in My Tools: the monthly sheet, the agent's WIG view, and their 1:1.
// Leaders and admins get a "Viewing" picker so they can open any agent's sheet and WIG.
const TABS = [['sheet', 'My sheet'], ['wig', 'WIG'], ['oo', '1:1']]

export default function WinTheDay({ initialTab }) {
  const { profile } = useAuth()
  const isLeader = ['leader', 'admin'].includes(profile?.account_type)
  const [tab, setTab] = useState(['wig', 'oo'].includes(initialTab) ? initialTab : 'sheet')
  const [people, setPeople] = useState(null) // { self, groups: [{ id, name, people: [{ id, name }] }] }
  const [agent, setAgent] = useState(null)   // null = myself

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

  const bar = (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', borderBottom: '1px solid #2a2a2a' }}>
      <div role="tablist" style={{ display: 'flex', gap: 4 }}>
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            style={{
              minHeight: 44, padding: '0 16px', background: 'transparent', border: 'none', cursor: 'pointer',
              borderBottom: `2px solid ${tab === id ? GOLD : 'transparent'}`, marginBottom: -1,
              color: tab === id ? '#FFFFFF' : '#A8A8A8', fontFamily: 'Montserrat, sans-serif', fontSize: 14, fontWeight: tab === id ? 700 : 600,
            }}>
            {label}
          </button>
        ))}
      </div>
      <div style={{ paddingBottom: 6 }}>{picker}</div>
    </div>
  )
  if (tab === 'sheet') return <><div style={{ padding: '20px 32px 0', maxWidth: 980 }}>{bar}</div><WinTheDaySheet key={agent || 'me'} agentId={agent || undefined} /></>
  if (tab === 'oo') return <div style={{ ...ui.page, maxWidth: 1180 }}>{bar}<OneOnOneAgent key={agent || 'me'} agentId={agent || undefined} /></div>
  return <div style={ui.page}>{bar}<WigAgent key={agent || 'me'} agentId={agent || undefined} /></div>
}
