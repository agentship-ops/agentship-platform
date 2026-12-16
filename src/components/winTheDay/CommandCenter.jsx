import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import ComingSoon from '../ComingSoon'
import MotifForm from './MotifForm'
import WhoToCall from './WhoToCall'
import { authHeader, GOLD, s as ui } from './wtdUi'

// Command Center, back to its original job (Melissa, Dec 16, 2026): find what the agent is
// missing in Follow Up Boss, and what needs fixing there. Two lists, nothing else.
//   Call these: people who just did something in FUB and aren't on today's smart lists.
//   Clean up:   quick fixes so FUB stays right. First fix: calls that may have been nurtures.
// The Nurture button, Today's 3, the chain and the sheet live in Win the Day.
// Data comes from /api/nurture?action=setup.

export default function CommandCenter() {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [form, setForm] = useState(null) // null | { person?, source, onDone? }
  const [signalsKey, setSignalsKey] = useState(0)

  async function load() {
    try {
      const r = await fetch('/api/nurture?action=setup', { headers: await authHeader() })
      setData(await r.json())
    } catch (e) { setFailed(true) }
  }
  useEffect(() => { load() }, [])

  if (failed || (data && !data.canUse)) {
    return <ComingSoon title="Command Center" icon="ti-layout-dashboard" description={`People to call and quick fixes, straight from Follow Up Boss. Ask operations@agentship.com to link your Follow Up Boss account.${data && data.problem ? ` (Reason: ${data.problem}.)` : failed ? ' (Reason: the page could not reach the server.)' : ''}`} phase="Almost ready" />
  }
  if (!data) return <div style={ui.loading}>Loading your Command Center…</div>

  const dateLine = new Date(data.today + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

  async function dismiss(id) {
    await supabase.from('nurture_prompts').update({ status: 'dismissed', resolved_at: new Date().toISOString() }).eq('id', id)
    setData(d => ({ ...d, prompts: d.prompts.filter(p => p.id !== id) }))
  }
  // From Call these: open MOTIF for that person; the card logs it once the nurture saves.
  async function nurtureFromSignal(row, onDone) {
    try {
      const r = await fetch(`/api/nurture?action=person&id=${row.personId}`, { headers: await authHeader() })
      const j = await r.json()
      setForm({ person: j.person, source: 'signal', onDone })
    } catch (e) { setForm({ person: { id: row.personId, name: row.name }, source: 'signal', onDone }) }
  }
  async function runFromPrompt(p) {
    try {
      const r = await fetch(`/api/nurture?action=person&id=${p.fub_person_id}`, { headers: await authHeader() })
      const j = await r.json()
      setForm({ person: j.person, source: 'call_prompt' })
    } catch (e) { setForm({ source: 'call_prompt' }) }
  }

  return (
    <div style={ui.page}>
      <div style={ui.head}>
        <div>
          <h1 style={ui.h1}>Command Center</h1>
          <div style={ui.sub}>{data.name ? data.name + ' · ' : ''}{dateLine}</div>
        </div>
      </div>

      {/* Call these */}
      <WhoToCall onNurture={nurtureFromSignal} refreshKey={signalsKey} />

      {/* Clean up */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>Clean up</div>
          {data.prompts.length > 0 && <div style={{ fontSize: 13, color: GOLD, fontWeight: 700 }}>{data.prompts.length} to fix</div>}
        </div>
        <div style={ui.hint}>Quick fixes so Follow Up Boss stays right.</div>
        {data.prompts.length === 0 && (
          <div style={{ ...ui.card, alignItems: 'center', textAlign: 'center', padding: 24 }}>
            <i className="ti ti-circle-check" aria-hidden="true" style={{ fontSize: 30, color: '#7CC98A' }} />
            <div style={{ fontSize: 15, fontWeight: 700 }}>You’re all caught up.</div>
            <div style={ui.hint}>Follow Up Boss is up to date.</div>
          </div>
        )}
        {data.prompts.map(p => (
          <div key={p.id} style={{ ...ui.card, gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{p.person_name || 'Contact in Follow Up Boss'}</div>
              <div style={{ fontSize: 11, color: GOLD, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'right' }}>Was this a nurture?</div>
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.5, color: '#E6E6E6' }}>
              {Math.max(1, Math.round(p.duration_sec / 60))} minute call on {new Date(p.call_at).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}, not logged as a nurture.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button style={{ ...ui.ghostBtnSm, flex: 1, minHeight: 44 }} onClick={() => dismiss(p.id)}>Just a conversation</button>
              <button style={{ ...ui.goldBtnSm, flex: 1, minHeight: 44 }} onClick={() => runFromPrompt(p)}>Run MOTIF</button>
            </div>
          </div>
        ))}
      </section>

      <div style={ui.hint}>No phone numbers here on purpose. Every call goes through Follow Up Boss so it’s recorded and transcribed.</div>

      {form && (
        <MotifForm
          timeframes={data.timeframes}
          initialPerson={form.person}
          source={form.source}
          onClose={() => { setForm(null); load() }}
          onSaved={() => { if (form.onDone) form.onDone(); load(); setSignalsKey(k => k + 1) }}
        />
      )}
    </div>
  )
}
