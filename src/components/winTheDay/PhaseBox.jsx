import { useState } from 'react'
import { GOLD, s as ui } from './wtdUi'
import { ooPost } from './ooUi'

// The agent's phase, for leaders (in the 1:1 panel and Agent Year).
// Phase 1: the focus is nurtures. A leader unlocks Phase 2 and picks the focus.
// At 250 nurtures from outside the initial list, then every 50, the leader is prompted.

const FOCI = [['set', 'Appointments set'], ['met', 'Appointments gone on'], ['clients', 'Clients taken']]

export default function PhaseBox({ agentId, first, phase, canEdit, onChanged }) {
  const [focus, setFocus] = useState(phase.phase === 2 ? phase.focus : 'set')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  async function go(body, msg) {
    setBusy(true)
    try { const j = await ooPost({ agentId, ...body }); setNote(j.message || msg); onChanged && onChanged() } catch (e) { setNote(e.message) }
    setBusy(false)
  }
  const label = FOCI.find(f => f[0] === phase.focus)?.[1] || 'Nurtures'
  return (
    <section style={{ ...ui.card, ...(phase.promptDue ? { border: `1px solid ${GOLD}` } : {}) }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <div style={ui.label}>Phase {phase.phase} · Focus: {label}</div>
        <span style={ui.hint}>{phase.outside} nurtures from outside the initial list</span>
      </div>
      {phase.promptDue && (
        <div style={{ fontSize: 13.5 }}>
          <b>{first} has {phase.outside} nurtures from outside their initial list.</b> Time to decide on Phase 2: their chains move to the focus you pick, and the clients-taken floor goes up.
        </div>
      )}
      {phase.pending && (
        <div style={{ fontSize: 13, color: GOLD }}>
          Switches to {phase.pending.phase === 2 ? (FOCI.find(f => f[0] === phase.pending.focus)?.[1] || '') : 'Phase 1 (nurtures)'} on {new Date(phase.pending.from + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.
          {canEdit && <> <button style={{ ...ui.ghostBtnSm, marginLeft: 6 }} disabled={busy} onClick={() => go({ action: 'oo_phase', phase: phase.phase, focus: phase.phase === 2 ? phase.focus : undefined }, 'The waiting change is cancelled.')}>Cancel change</button></>}
        </div>
      )}
      {phase.phase === 2 && <div style={ui.hint}>Focus changes take effect on the 1st of next month, so each month is measured against one target.</div>}
      {phase.phase === 1 && !phase.promptDue && (
        <div style={ui.hint}>You’ll be prompted to unlock Phase 2 at {phase.promptAt}. You can unlock it sooner.</div>
      )}
      {canEdit && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select aria-label="Phase 2 focus" value={focus} onChange={e => setFocus(e.target.value)}
            style={{ minHeight: 40, borderRadius: 8, border: '1px solid #444', background: '#0A0A0A', color: '#FFFFFF', padding: '0 10px', fontFamily: 'Montserrat, sans-serif', fontSize: 13 }}>
            {FOCI.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button style={ui.goldBtn} disabled={busy || (phase.phase === 2 && focus === phase.focus)}
            onClick={() => go({ action: 'oo_phase', phase: 2, focus }, phase.phase === 2 ? 'Focus changed.' : `Phase 2 unlocked for ${first}.`)}>
            {phase.phase === 2 ? 'Change focus' : 'Unlock Phase 2'}
          </button>
          {phase.promptDue && <button style={ui.ghostBtnSm} disabled={busy} onClick={() => go({ action: 'oo_phase_later' }, 'You’ll be asked again at the next 50.')}>Not yet</button>}
          {phase.phase === 2 && <button style={ui.ghostBtnSm} disabled={busy} onClick={() => window.confirm(`Move ${first} back to Phase 1 (nurtures)?`) && go({ action: 'oo_phase', phase: 1 }, 'Back to Phase 1.')}>Back to Phase 1</button>}
        </div>
      )}
      {note && <div role="status" style={{ ...ui.hint, color: GOLD }}>{note}</div>}
    </section>
  )
}
