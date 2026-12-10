import { useEffect, useState } from 'react'
import { authHeader, GOLD, s as ui } from './wtdUi'

// Who to call today (Kalie's Main mockup). Up to 5 high-intent people from Follow Up Boss who
// aren't already on today's Follow Up or Chaos Control lists. No phone numbers on purpose:
// every call goes through FUB so it's recorded and transcribed.

const fubLink = id => `https://app.followupboss.com/2/people/view/${id}`

export default function WhoToCall({ onNurture, refreshKey }) {
  const [rows, setRows] = useState(null)
  const [needsKey, setNeedsKey] = useState(false)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(null) // personId with outcome buttons showing
  const [deal, setDeal] = useState(null) // personId asking "did you create the deal?"

  async function load() {
    try {
      const r = await fetch('/api/nurture?action=signals', { headers: await authHeader() })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      setRows(j.signals || []); setNeedsKey(!!j.needsKey); setFailed(false)
    } catch (e) { setFailed(true); setRows([]) }
  }
  useEffect(() => { load() }, [refreshKey])

  async function log(row, outcome, extra = {}) {
    setRows(rs => rs.filter(r => r.personId !== row.personId)); setOpen(null); setDeal(null)
    try {
      await fetch('/api/nurture', { method: 'POST', headers: { ...(await authHeader()), 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'signal_outcome', personId: row.personId, tag: row.tag, outcome, ...extra }) })
    } catch (e) { /* the card already moved on */ }
  }

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 18, fontWeight: 700 }}>Who to call today</div>
        {rows && rows.length > 0 && <div style={{ fontSize: 13, color: GOLD, fontWeight: 700 }}>{rows.length} to call</div>}
      </div>
      <div style={ui.hint}>People who just did something in Follow Up Boss and aren’t on your Follow Up or Chaos Control lists today.</div>

      {rows === null && <div style={ui.hint}>Checking Follow Up Boss…</div>}
      {rows && rows.length === 0 && (
        <div style={{ ...ui.card, alignItems: 'flex-start' }}>
          <div style={{ fontSize: 14 }}>{needsKey ? 'Your Follow Up Boss key isn’t connected yet. Ask operations@agentship.com to set it up.' : failed ? 'Couldn’t reach Follow Up Boss just now. Try again in a minute.' : 'Nobody new to call right now. Work your smart lists in Follow Up Boss.'}</div>
          {failed && <button style={ui.ghostBtnSm} onClick={load}>Try again</button>}
        </div>
      )}

      {rows && rows.map(r => (
        <div key={r.personId} style={{ ...ui.card, gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{r.name}</div>
            <div style={{ fontSize: 11, color: GOLD, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'right' }}>{r.tag}</div>
          </div>
          <div style={{ fontSize: 13.5, lineHeight: 1.5, color: '#E6E6E6' }}>{r.why}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <a href={fubLink(r.personId)} target="_blank" rel="noreferrer" style={{ ...ui.ghostBtnSm, flex: 1, borderColor: GOLD, color: GOLD, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 44 }}>Open in FUB</a>
            <button style={{ ...ui.ghostBtnSm, flex: 1, minHeight: 44 }} onClick={() => { setOpen(open === r.personId ? null : r.personId); setDeal(null) }}>Log outcome</button>
          </div>
          {open === r.personId && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <button style={{ ...ui.goldBtnSm, minHeight: 44 }} onClick={() => { setOpen(null); onNurture(r, () => log(r, 'nurture')) }}>Nurture → MOTIF</button>
              <button style={{ ...ui.ghostBtnSm, minHeight: 44, borderColor: GOLD, color: GOLD }} onClick={() => { setOpen(null); setDeal(r.personId) }}>Appointment set</button>
              <button style={{ ...ui.ghostBtnSm, minHeight: 44 }} onClick={() => log(r, 'talked')}>Talked, not a nurture</button>
              <button style={{ ...ui.ghostBtnSm, minHeight: 44 }} onClick={() => log(r, 'no_answer')}>No answer</button>
            </div>
          )}
          {deal === r.personId && (
            <div style={{ background: '#0A0A0A', border: `1px solid ${GOLD}`, borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700 }}>Did you create the deal in FUB at Appointment Set?</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={{ ...ui.goldBtnSm, flex: 1, minHeight: 44 }} onClick={() => log(r, 'appointment', { dealCreated: true })}>Yes, it’s in</button>
                <a href={fubLink(r.personId)} target="_blank" rel="noreferrer" onClick={() => log(r, 'appointment', { dealCreated: false })} style={{ ...ui.ghostBtnSm, flex: 1, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 44 }}>Not yet · open FUB</a>
              </div>
            </div>
          )}
        </div>
      ))}
      <div style={ui.hint}>No phone numbers here on purpose. Every call goes through Follow Up Boss so it’s recorded and transcribed.</div>
    </section>
  )
}
