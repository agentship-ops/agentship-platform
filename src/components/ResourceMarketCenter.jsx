import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'

// Leadership data lives in market_centers and market_center_leaders.
// Database rules already limit non-admins to their own state.
const STATES = ['Georgia', 'Florida']

export default function ResourceMarketCenter() {
  const { user } = useAuth()
  const [me, setMe] = useState(null)
  const [centers, setCenters] = useState([])
  const [leaders, setLeaders] = useState([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [tab, setTab] = useState(null)

  useEffect(() => {
    if (!user) return
    let alive = true
    Promise.all([
      supabase.from('profiles').select('state, account_type').eq('id', user.id).single(),
      supabase.from('market_centers').select('*').order('order_index', { ascending: true }),
      supabase.from('market_center_leaders').select('*').order('order_index', { ascending: true }),
    ]).then(([p, c, l]) => {
      if (!alive) return
      if (p.error || c.error || l.error) { setFailed(true); setLoading(false); return }
      setMe(p.data)
      setCenters(c.data || [])
      setLeaders(l.data || [])
      setTab(STATES.includes(p.data?.state) ? p.data.state : STATES[0])
      setLoading(false)
    })
    return () => { alive = false }
  }, [user])

  const isAdmin = me?.account_type === 'admin'
  const state = isAdmin ? tab : me?.state

  const shown = useMemo(
    () => centers.filter(c => c.state === state),
    [centers, state]
  )

  return (
    <div style={styles.page}>
      <div style={styles.header}>
        <div style={styles.eyebrow}>Resource Library</div>
        <h1 style={styles.title}>Market Center Leadership</h1>
        <p style={styles.subtitle}>
          The leaders in your Keller Williams market center. Know who to call, and reach out when you need them.
        </p>
      </div>

      {loading && <p style={styles.muted}>Loading…</p>}

      {failed && (
        <p style={styles.failed}>
          <i className="ti ti-alert-triangle" aria-hidden="true" style={{ fontSize: '13px' }} />
          {' '}Couldn&apos;t load market center leadership. Refresh the page, and if it keeps happening, contact Melissa Kenck.
        </p>
      )}

      {!loading && !failed && (
        <>
          {isAdmin ? (
            <div style={styles.chips}>
              {STATES.map(s => (
                <button
                  key={s}
                  onClick={() => setTab(s)}
                  style={{ ...styles.chip, ...(s === tab ? styles.chipActive : {}) }}
                >
                  {s}
                </button>
              ))}
            </div>
          ) : state ? (
            <span style={styles.stateLabel}>
              <i className="ti ti-map-pin" aria-hidden="true" style={{ fontSize: '13px' }} />
              {state}
            </span>
          ) : null}

          {!state && (
            <p style={styles.empty}>
              Your profile doesn&apos;t have a state yet. Contact Melissa Kenck and she&apos;ll get you set up.
            </p>
          )}

          {state && shown.length === 0 && (
            <div style={styles.soon}>
              <i className="ti ti-building" aria-hidden="true" style={{ fontSize: '18px', color: '#C9A84C' }} />
              <span>{state} market center leadership is coming soon.</span>
            </div>
          )}

          {shown.map(mc => {
            const team = leaders.filter(l => l.market_center_id === mc.id)
            return (
              <div key={mc.id} style={styles.block}>
                <div style={styles.mc}>
                  <div style={styles.iconBox}>
                    <i className="ti ti-building" aria-hidden="true" style={{ fontSize: '20px', color: '#C9A84C' }} />
                  </div>
                  <div>
                    <div style={styles.mcName}>{mc.name}</div>
                    <div style={styles.mcRows}>
                      {mc.address && (
                        <span style={styles.row}>
                          <i className="ti ti-map-pin" aria-hidden="true" style={styles.rowIcon} />
                          {mc.address}
                        </span>
                      )}
                      {mc.phone && (
                        <a href={`tel:${mc.phone.replace(/[^0-9+]/g, '')}`} style={{ ...styles.row, ...styles.link }}>
                          <i className="ti ti-phone" aria-hidden="true" style={styles.rowIcon} />
                          {mc.phone}
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {team.length === 0 ? (
                  <p style={styles.muted}>Leader contact details are coming soon.</p>
                ) : (
                  <div style={styles.grid}>
                    {team.map(l => (
                      <div key={l.id} style={styles.card}>
                        <div>
                          <div style={styles.name}>{l.name}</div>
                          <div style={styles.role}>{l.title}</div>
                        </div>
                        {l.about && <div style={styles.about}>{l.about}</div>}
                        {(l.phone || l.email) && (
                          <div style={styles.cardBody}>
                            {l.phone && (
                              <a href={`tel:${l.phone.replace(/[^0-9+]/g, '')}`} style={{ ...styles.row, ...styles.link }}>
                                <i className="ti ti-phone" aria-hidden="true" style={styles.rowIcon} />
                                {l.phone}
                              </a>
                            )}
                            {l.email && (
                              <a href={`mailto:${l.email}`} style={{ ...styles.row, ...styles.link }}>
                                <i className="ti ti-mail" aria-hidden="true" style={styles.rowIcon} />
                                <span style={styles.ellipsis}>{l.email}</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </>
      )}

      <p style={styles.hint}>
        <i className="ti ti-info-circle" aria-hidden="true" style={{ fontSize: '13px' }} />
        {' '}See something out of date? Let Melissa Kenck know.
      </p>
    </div>
  )
}

const styles = {
  page: { padding: '28px 32px', maxWidth: '860px', display: 'flex', flexDirection: 'column', gap: '14px' },
  header: { display: 'flex', flexDirection: 'column', gap: '7px', marginBottom: '4px' },
  eyebrow: { fontSize: '11px', fontWeight: '600', letterSpacing: '1.4px', textTransform: 'uppercase', color: '#C9A84C' },
  title: { fontSize: '24px', fontWeight: '700', color: '#FFFFFF', letterSpacing: '-0.3px' },
  subtitle: { fontSize: '13px', color: '#888', lineHeight: 1.7, maxWidth: '620px' },
  chips: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  chip: { padding: '6px 13px', borderRadius: '20px', border: '0.5px solid #333', background: 'transparent', color: '#888', fontSize: '11px', fontWeight: '500', cursor: 'pointer', fontFamily: 'Montserrat, sans-serif' },
  chipActive: { border: '0.5px solid #C9A84C', color: '#C9A84C', background: 'rgba(201,168,76,0.08)' },
  stateLabel: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#C9A84C' },
  block: { display: 'flex', flexDirection: 'column', gap: '12px' },
  mc: { background: '#141414', border: '0.5px solid #2a2a2a', borderRadius: '12px', padding: '18px', display: 'flex', gap: '14px', alignItems: 'flex-start' },
  iconBox: { width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(201,168,76,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  mcName: { fontSize: '16px', fontWeight: '600', color: '#FFFFFF' },
  mcRows: { display: 'flex', flexWrap: 'wrap', gap: '6px 18px', marginTop: '8px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '12px' },
  card: { background: '#1E1E1E', border: '0.5px solid #2a2a2a', borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' },
  name: { fontSize: '14px', fontWeight: '600', color: '#FFFFFF' },
  role: { fontSize: '10px', color: '#C9A84C', textTransform: 'uppercase', letterSpacing: '0.8px', marginTop: '3px' },
  about: { fontSize: '12px', color: '#999', lineHeight: 1.6 },
  cardBody: { display: 'flex', flexDirection: 'column', gap: '5px', borderTop: '0.5px solid #262626', paddingTop: '10px' },
  row: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#bbb', textDecoration: 'none' },
  rowIcon: { color: '#666', fontSize: '14px', flexShrink: 0 },
  link: { color: '#C9A84C' },
  ellipsis: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  soon: { background: '#141414', border: '0.5px dashed #333', borderRadius: '12px', padding: '18px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', color: '#999' },
  muted: { fontSize: '12px', color: '#777', margin: 0 },
  empty: { fontSize: '13px', color: '#777', margin: 0 },
  failed: { fontSize: '12px', color: '#e07070', lineHeight: 1.6, margin: 0, display: 'flex', alignItems: 'flex-start', gap: '5px' },
  hint: { fontSize: '11px', color: '#555', display: 'flex', alignItems: 'center', gap: '5px', margin: 0, marginTop: '2px' },
}
