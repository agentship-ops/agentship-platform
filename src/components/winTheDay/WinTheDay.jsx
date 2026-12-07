import { useState } from 'react'
import WinTheDaySheet from './WinTheDaySheet'
import WigAgent from './WigAgent'
import { GOLD, s as ui } from './wtdUi'

// Win the Day in My Tools: the monthly sheet, and the agent's WIG view as a second tab.
const TABS = [['sheet', 'My sheet'], ['wig', 'WIG']]

export default function WinTheDay({ initialTab }) {
  const [tab, setTab] = useState(initialTab === 'wig' ? 'wig' : 'sheet')
  const bar = (
    <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: '1px solid #2a2a2a' }}>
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
  )
  if (tab === 'sheet') return <><div style={{ padding: '20px 32px 0', maxWidth: 980 }}>{bar}</div><WinTheDaySheet /></>
  return <div style={ui.page}>{bar}<WigAgent /></div>
}
