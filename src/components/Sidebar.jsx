import { useState, useEffect } from 'react'
import AcademyNav from './AcademyNav'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'
import { workspaceOf, canOpen, LEADER_NAV, HQ_NAV } from '../lib/workspaces'

const NAV = [
  {
    type: 'standalone',
    id: 'leaderboard',
    label: 'Leaderboard',
    icon: 'ti-trophy',
  },
  {
    type: 'standalone',
    id: 'ask',
    label: 'Ask Agentship',
    icon: 'ti-sparkles',
  },
  {
    type: 'standalone',
    id: 'directory',
    label: 'Directory',
    icon: 'ti-address-book',
  },
  {
    type: 'section',
    id: 'tools',
    label: 'My Tools',
    icon: 'ti-layout-grid',
    defaultOpen: true,
    items: [
      { id: 'mybusiness', label: 'My Business', icon: 'ti-briefcase' },
      { id: 'wtd', label: 'Win the Day', icon: 'ti-calendar-check' },
      { id: 'command', label: 'Command Center', icon: 'ti-layout-dashboard' },
      { id: 'coaching', label: 'Coaching', icon: 'ti-users-group' },
      { id: 'atlas', label: 'Atlas', icon: 'ti-robot' },
    ],
  },
  {
    type: 'section',
    id: 'community',
    label: 'Community',
    icon: 'ti-users',
    defaultOpen: true,
    items: [
      { id: 'events', label: 'Events', icon: 'ti-calendar' },
      { id: 'bullpen', label: 'Bullpen', icon: 'ti-speakerphone' },
      { id: 'referrals', label: 'Referrals', icon: 'ti-arrows-right-left' },
    ],
  },
  {
    type: 'section',
    id: 'channels',
    label: 'Channels',
    icon: 'ti-messages',
    defaultOpen: true,
    items: [
      { id: 'ch-agentship', label: '# Agentship', icon: 'ti-message-circle' },
    ],
  },
  {
    type: 'section',
    id: 'trainlib',
    label: 'Agentship Academy',
    icon: 'ti-video',
    defaultOpen: false,
    items: [
      // Filled in by AcademyNav (Collective Launch and its sections).
    ],
  },
  {
    type: 'section',
    id: 'reslib',
    label: 'Resource Library',
    icon: 'ti-folder',
    defaultOpen: false,
    items: [
      { id: 'res-mc', label: 'Market Center Leadership', icon: 'ti-building' },
      { id: 'res-vendors', label: 'Preferred Vendors', icon: 'ti-users' },
      { id: 'res-audible', label: 'Audible', icon: 'ti-headphones' },
      { id: 'res-winday', label: 'Win the Day Sheets', icon: 'ti-sun' },
      { id: 'res-scripts', label: 'Conversation Frameworks', icon: 'ti-file-text' },
    ],
  },
]

export default function Sidebar({ open, activeView, setActiveView }) {
  const { profile } = useAuth()
  const accountType = profile?.account_type
  const [openSections, setOpenSections] = useState(() => {
    const defaults = {}
    NAV.forEach(n => { if (n.type === 'section') defaults[n.id] = n.defaultOpen })
    return defaults
  })

  const [agentshipUnread, setAgentshipUnread] = useState(0)

  // Live unread count for # Agentship (everyone's messages but yours, since you last opened it).
  useEffect(() => {
    let alive = true
    async function refresh() {
      const { data, error } = await supabase.rpc('channel_unread_count', { p_channel: 'agentship' })
      if (alive && !error) setAgentshipUnread(data || 0)
    }
    refresh()
    const ch = supabase
      .channel('rt-sidebar-unread')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'channel=eq.agentship' }, refresh)
      .subscribe()
    return () => { alive = false; supabase.removeChannel(ch) }
  }, [])

  // Opening the channel marks it read here, so the read reliably persists
  // regardless of the channel view's own timing. Recompute shortly after leaving.
  useEffect(() => {
    if (activeView === 'ch-agentship') {
      setAgentshipUnread(0)
      supabase.rpc('mark_channel_read', { p_channel: 'agentship' })
      return
    }
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('channel_unread_count', { p_channel: 'agentship' })
      setAgentshipUnread(data || 0)
    }, 500)
    return () => clearTimeout(t)
  }, [activeView])

  function toggleSection(id) {
    setOpenSections(prev => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <aside style={{
      ...styles.sidebar,
      width: open ? '260px' : '0px',
      minWidth: open ? '260px' : '0px',
      overflow: 'hidden',
      transition: 'width 0.2s ease, min-width 0.2s ease',
    }}>
      <nav style={styles.nav}>
        {workspaceOf(activeView) !== 'platform' && canOpen(profile, workspaceOf(activeView)) ? (
          <WorkspaceNav
            label={workspaceOf(activeView) === 'hq' ? 'Headquarters' : 'Leader Portal'}
            items={workspaceOf(activeView) === 'hq' ? HQ_NAV : LEADER_NAV}
            activeView={activeView}
            setActiveView={setActiveView}
          />
        ) : NAV.map(node => {
          if (node.type === 'divider') {
            return <div key={node.id} style={styles.divider} />
          }

          if (node.type === 'standalone') {
            const active = activeView === node.id
            return (
              <button
                key={node.id}
                onClick={() => setActiveView(node.id)}
                style={{
                  ...styles.standalone,
                  ...(active ? styles.standaloneActive : {}),
                }}
              >
                <i className={`ti ${node.icon}`} aria-hidden="true" style={{ fontSize: '18px', color: '#C9A84C', flexShrink: 0 }} />
                <span style={{ color: '#C9A84C' }}>{node.label}</span>
              </button>
            )
          }

          if (node.type === 'section') {
            const isOpen = openSections[node.id]
            return (
              <div key={node.id} style={{ marginBottom: '2px' }}>
                <button
                  onClick={() => toggleSection(node.id)}
                  style={styles.sectionHeader}
                >
                  <i className={`ti ${node.icon}`} aria-hidden="true" style={{ fontSize: '18px', color: '#C9A84C', flexShrink: 0 }} />
                  <span style={{ flex: 1, textAlign: 'left', color: '#ffffff' }}>{node.label}</span>
                  <i
                    className="ti ti-chevron-down"
                    aria-hidden="true"
                    style={{
                      fontSize: '14px',
                      color: '#aaaaaa',
                      flexShrink: 0,
                      transition: 'transform 0.2s',
                      transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                    }}
                  />
                </button>
                {isOpen && (
                  <div style={styles.subItems}>
                    {node.id === 'trainlib' && (
                      <AcademyNav activeView={activeView} setActiveView={setActiveView} />
                    )}
                    {node.items.filter(item => !item.roles || item.roles.includes(accountType)).map(item => {
                      // My Business tabs use ids like "mybusiness:pace", so the nav item stays highlighted.
                      const active = activeView === item.id || (item.id === 'mybusiness' && activeView.startsWith('mybusiness:')) || (item.id === 'coaching' && (activeView.startsWith('coaching:') || activeView.startsWith('wtd:')))
                      const showAgentshipCount =
                        item.id === 'ch-agentship' && agentshipUnread > 0 && activeView !== 'ch-agentship'
                      return (
                        <button
                          key={item.id}
                          onClick={() => setActiveView(item.id)}
                          style={{
                            ...styles.navItem,
                            ...(active ? styles.navItemActive : {}),
                          }}
                        >
                          <i className={`ti ${item.icon}`} aria-hidden="true" style={{ fontSize: '17px', color: '#aaaaaa', flexShrink: 0 }} />
                          <span style={{ color: '#ffffff' }}>{item.label}</span>
                          {showAgentshipCount && (
                            <span style={styles.badge}>{agentshipUnread}</span>
                          )}
                          {item.badge && (
                            <span style={styles.badge}>{item.badge}</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          }
          return null
        })}
      </nav>

      {/* No footer here on purpose. Your photo, name, title, and sign out all
          live behind the avatar in the top right, so nothing is duplicated and
          all seven nav sections fit without scrolling. */}
    </aside>
  )
}

// The Leader Portal and Headquarters sidebars: one flat list per workspace.
function WorkspaceNav({ label, items, activeView, setActiveView }) {
  return (
    <>
      {!items[0]?.section && <div style={styles.wsLabel}>{label}</div>}
      {items.map((item, i) => {
        const active = activeView === item.id
        return (
          <div key={item.id}>
          {item.section && (
            <>
              {i > 0 && <div style={styles.wsDivider} />}
              <div style={styles.wsLabel}>{item.section}</div>
            </>
          )}
          <button
            onClick={() => setActiveView(item.id)}
            style={{
              ...styles.wsItem,
              ...(active ? styles.standaloneActive : {}),
            }}
          >
            <i className={`ti ${item.icon}`} aria-hidden="true" style={{ fontSize: '18px', color: '#C9A84C', flexShrink: 0 }} />
            <span style={{ color: active ? '#C9A84C' : '#ffffff' }}>{item.label}</span>
          </button>
          </div>
        )
      })}
    </>
  )
}

const styles = {
  wsDivider: {
    height: '1px',
    background: '#2a2a2a',
    margin: '14px 8px 8px',
  },
  wsLabel: {
    fontSize: '10px',
    fontWeight: '600',
    letterSpacing: '1.2px',
    textTransform: 'uppercase',
    color: '#8a8a8a',
    padding: '6px 14px 10px',
    fontFamily: 'Montserrat, sans-serif',
  },
  wsItem: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '11px 14px',
    borderRadius: '8px',
    background: 'transparent',
    border: '0.5px solid transparent',
    fontSize: '14px',
    fontWeight: '600',
    cursor: 'pointer',
    textAlign: 'left',
    fontFamily: 'Montserrat, sans-serif',
    whiteSpace: 'nowrap',
    marginBottom: '2px',
  },
  sidebar: {
    background: '#0f0f0f',
    borderRight: '1px solid #2a2a2a',
    display: 'flex',
    flexDirection: 'column',
  },
  nav: {
    flex: 1,
    overflowY: 'auto',
    padding: '14px 12px 20px',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  standalone: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '12px 14px',
    borderRadius: '8px',
    background: 'transparent',
    border: '0.5px solid transparent',
    fontSize: '15px',
    fontWeight: '700',
    cursor: 'pointer',
    textAlign: 'left',
    marginBottom: '6px',
    fontFamily: 'Montserrat, sans-serif',
    whiteSpace: 'nowrap',
    color: '#ffffff',
  },
  standaloneActive: {
    background: 'rgba(201,168,76,0.15)',
    border: '0.5px solid rgba(201,168,76,0.35)',
  },
  sectionHeader: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '12px 14px',
    borderRadius: '8px',
    background: 'transparent',
    border: 'none',
    fontSize: '15px',
    fontWeight: '700',
    cursor: 'pointer',
    textAlign: 'left',
    fontFamily: 'Montserrat, sans-serif',
    whiteSpace: 'nowrap',
    color: '#ffffff',
  },
  subItems: {
    paddingLeft: '14px',
    borderLeft: '1px solid #2a2a2a',
    marginLeft: '23px',
    marginTop: '2px',
    marginBottom: '4px',
    display: 'flex',
    flexDirection: 'column',
    gap: '1px',
  },
  navItem: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '11px',
    padding: '11px 12px',
    borderRadius: '7px',
    background: 'transparent',
    border: 'none',
    fontSize: '14px',
    fontWeight: '500',
    cursor: 'pointer',
    textAlign: 'left',
    fontFamily: 'Montserrat, sans-serif',
    whiteSpace: 'normal',
    lineHeight: 1.3,
    marginBottom: '1px',
    color: '#ffffff',
  },
  navItemActive: {
    background: '#1E1E1E',
  },
  divider: {
    height: '1px',
    background: '#2a2a2a',
    margin: '10px 10px 8px',
  },
  badge: {
    background: '#C9A84C',
    color: '#0A0A0A',
    fontSize: '9px',
    fontWeight: '700',
    padding: '2px 7px',
    borderRadius: '8px',
    marginLeft: 'auto',
  },
}
