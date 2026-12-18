import { useState, useRef, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'
import { workspacesFor, workspaceOf } from '../lib/workspaces'

function IconMenu() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="3" y1="6" x2="21" y2="6"/>
      <line x1="3" y1="12" x2="21" y2="12"/>
      <line x1="3" y1="18" x2="21" y2="18"/>
    </svg>
  )
}
function IconMessage() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
    </svg>
  )
}
function IconBell() {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
      <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
    </svg>
  )
}
function IconChevron({ open }) {
  return (
    <svg
      width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      style={{ transition: 'transform 0.18s', transform: open ? 'rotate(180deg)' : 'none' }}
    >
      <polyline points="6 9 12 15 18 9"/>
    </svg>
  )
}
function IconUser() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  )
}
function IconShield() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
    </svg>
  )
}
function IconBellSmall() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
    </svg>
  )
}
function IconLogout() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
      <polyline points="16 17 21 12 16 7"/>
      <line x1="21" y1="12" x2="9" y2="12"/>
    </svg>
  )
}

const CHANNEL_TO_VIEW = { agentship: 'ch-agentship', bullpen: 'bullpen', referrals: 'referrals' }
const CHANNEL_LABEL = { agentship: '# Agentship', bullpen: 'Bullpen', referrals: 'Referrals' }

// Must match the boolean columns on notification_prefs.
const PREF_KEYS = ['dm', 'mentions', 'replies', 'events', 'bullpen', 'referrals', 'channels', 'training', 'resources']

function actorName(n) {
  return `${n.actor_first || 'Someone'}${n.actor_last ? ' ' + n.actor_last : ''}`
}
function isDmNotif(n) {
  return n.type === 'dm' || n.type === 'dm_reaction' || (n.channel && n.channel.startsWith('dm:'))
}
function timeAgo(iso) {
  const secs = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (secs < 60) return 'just now'
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

const OO_TYPES = new Set(['oo_scheduled', 'oo_moved', 'oo_request', 'oo_prep_due'])

export default function TopBar({ onToggleSidebar, onNavigate, dmUnread = 0, activeView }) {
  const { profile, signOut } = useAuth()

  const [notifOpen, setNotifOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState(null)
  const [notifications, setNotifications] = useState([])
  const [prefsOnCount, setPrefsOnCount] = useState(null)
  const [avatarHover, setAvatarHover] = useState(false)

  const notifRef = useRef(null)
  const accountRef = useRef(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setCurrentUser(data?.session?.user ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setCurrentUser(session?.user ?? null)
    })
    return () => { sub?.subscription?.unsubscribe() }
  }, [])

  const loadNotifs = useCallback(async () => {
    if (!currentUser) return
    const { data } = await supabase
      .from('notifications')
      .select('id, type, actor_first, actor_last, channel, message_id, preview, read, created_at')
      .eq('user_id', currentUser.id)
      .order('created_at', { ascending: false })
      .limit(30)
    setNotifications(data || [])
  }, [currentUser])

  useEffect(() => {
    loadNotifs()
    if (!currentUser) return
    const ch = supabase
      .channel('rt-notifications')
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${currentUser.id}` },
        loadNotifs)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [loadNotifs, currentUser])

  // Both dropdowns close on an outside click or Escape.
  useEffect(() => {
    function handleClick(e) {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false)
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false)
    }
    function handleKey(e) {
      if (e.key === 'Escape') { setNotifOpen(false); setAccountOpen(false) }
    }
    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [])

  const unreadCount = notifications.filter(n => !n.read).length

  async function markAllRead() {
    if (!currentUser || unreadCount === 0) return
    setNotifications(prev => prev.map(n => ({ ...n, read: true })))
    await supabase.from('notifications').update({ read: true })
      .eq('user_id', currentUser.id).eq('read', false)
  }

  function toggleBell() {
    const willOpen = !notifOpen
    setNotifOpen(willOpen)
    setAccountOpen(false)
    if (willOpen) markAllRead()
  }

  // Read the notification preferences each time the menu opens, so the
  // "6 ON" summary is accurate right after someone changes a toggle.
  async function toggleAccount() {
    const willOpen = !accountOpen
    setAccountOpen(willOpen)
    setNotifOpen(false)
    if (willOpen && currentUser) {
      const { data } = await supabase
        .from('notification_prefs')
        .select('*')
        .eq('user_id', currentUser.id)
        .maybeSingle()
      if (data) {
        setPrefsOnCount(PREF_KEYS.filter(k => data[k]).length)
      }
    }
  }

  function go(view) {
    setAccountOpen(false)
    if (onNavigate) onNavigate(view)
  }

  function openNotification(n) {
    setNotifOpen(false)
    if (isDmNotif(n)) {
      if (onNavigate) onNavigate('messages')
      return
    }
    if (n.type === 'event_new' || n.type === 'event_change' || n.type === 'event_soon') {
      if (onNavigate) onNavigate('events')
      return
    }
    // 1:1 alerts (Dec 16, 2026): requests go to the leader's Alerts, the rest to the agent's 1:1.
    if (n.type === 'oo_request') { if (onNavigate) onNavigate('leader:alerts'); return }
    if (OO_TYPES.has(n.type)) { if (onNavigate) onNavigate('coaching:oo'); return }
    if (n.type === 'wig_prep_due') { if (onNavigate) onNavigate('coaching:wig'); return }
    const view = CHANNEL_TO_VIEW[n.channel] || 'ch-agentship'
    if (onNavigate) onNavigate(view)
  }

  const initials = profile
    ? `${(profile.first_name?.[0] ?? '').toUpperCase()}${(profile.last_name?.[0] ?? '').toUpperCase()}`
    : '?'
  const fullName = profile ? `${profile.first_name ?? ''} ${profile.last_name ?? ''}`.trim() : 'Agent'
  const displayTitle =
    profile?.title?.trim()
    || ({ admin: 'Admin', leader: 'Leader', agent: 'Agent' })[profile?.account_type]
    || 'Agent'

  const onSettings = typeof activeView === 'string' && activeView.startsWith('settings')
  // Only people with access to more than one workspace see the switch.
  const myWorkspaces = workspacesFor(profile)
  const currentWorkspace = workspaceOf(activeView)
  const ringActive = accountOpen || onSettings || avatarHover

  return (
    <div style={styles.topbar}>
      <button onClick={onToggleSidebar} aria-label="Toggle sidebar" style={styles.hbtn}>
        <IconMenu />
      </button>
      <span style={styles.agentship}>AGENTSHIP</span>
      {currentWorkspace === 'leader' && <span style={styles.wsChipLeader}>Leader Portal</span>}
      {currentWorkspace === 'hq' && <span style={styles.wsChipHq}>Headquarters</span>}
      <div style={{ flex: 1 }} />
      <div style={styles.right}>

        <div style={{ position: 'relative' }}>
          <button
            aria-label="Messages"
            style={styles.iconBtn}
            onClick={() => { if (onNavigate) onNavigate('messages'); setNotifOpen(false); setAccountOpen(false) }}
          >
            <IconMessage />
          </button>
          {dmUnread > 0 && (
            <span style={styles.msgBadge}>{dmUnread > 9 ? '9+' : dmUnread}</span>
          )}
        </div>

        <div style={{ position: 'relative' }} ref={notifRef}>
          <button aria-label="Notifications" style={styles.iconBtn} onClick={toggleBell}>
            <IconBell />
          </button>
          {unreadCount > 0 && <span style={styles.notifDot} />}
          {notifOpen && (
            <div style={styles.dropdown}>
              <p style={styles.dropdownTitle}>Notifications</p>
              {notifications.length === 0 ? (
                <p style={styles.dropdownEmpty}>You're all caught up.</p>
              ) : (
                <div style={styles.notifList}>
                  {notifications.map(n => (
                    <button key={n.id} style={styles.notifItem} onClick={() => openNotification(n)}>
                      <span style={styles.notifLine}>
                        {n.type !== 'event_soon' && n.type !== 'oo_prep_due' && n.type !== 'wig_prep_due' && <strong style={{ color: '#fff', fontWeight: 600 }}>{actorName(n)}</strong>}
                        {n.type === 'oo_prep_due'
                          ? <><strong style={{ color: '#fff', fontWeight: 600 }}>1:1 prep due tonight</strong> <span>{n.preview}</span></>
                          : n.type === 'wig_prep_due'
                          ? <><strong style={{ color: '#fff', fontWeight: 600 }}>WIG prep</strong> <span>{n.preview}</span></>
                          : n.type === 'oo_scheduled'
                          ? <> scheduled your 1:1 <span>{n.preview}</span></>
                          : n.type === 'oo_moved'
                          ? <> moved your 1:1 <span>{n.preview}</span></>
                          : n.type === 'oo_request'
                          ? <> asked for a 1:1 <span>{n.preview}</span></>
                          : n.type === 'event_soon'
                          ? <><strong style={{ color: '#fff', fontWeight: 600 }}>Starting soon</strong> <span>{n.preview}</span></>
                          : n.type === 'reaction'
                          ? <> reacted <span>{n.preview}</span></>
                          : n.type === 'mention'
                          ? <> mentioned you</>
                          : n.type === 'dm'
                          ? <> messaged you</>
                          : n.type === 'dm_reaction'
                          ? <> reacted <span>{n.preview}</span></>
                          : n.type === 'event_new'
                          ? <> posted an event <span>{n.preview}</span></>
                          : n.type === 'event_change'
                          ? <> updated an event <span>{n.preview}</span></>
                          : n.type === 'comment'
                          ? <> commented on your post <span>{n.preview}</span></>
                          : n.type === 'claim'
                          ? <> claimed your referral</>
                          : <> replied to you</>}
                      </span>
                      <span style={styles.notifSub}>
                        {OO_TYPES.has(n.type)
                          ? 'Coaching'
                          : (n.type === 'event_new' || n.type === 'event_change' || n.type === 'event_soon')
                          ? 'Events'
                          : isDmNotif(n) ? 'Direct message' : (CHANNEL_LABEL[n.channel] || '# Agentship')} · {timeAgo(n.created_at)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Account menu — this replaced the gear icon ── */}
        <div style={{ position: 'relative' }} ref={accountRef}>
          <button
            onClick={toggleAccount}
            onMouseEnter={() => setAvatarHover(true)}
            onMouseLeave={() => setAvatarHover(false)}
            aria-label="Your account"
            aria-expanded={accountOpen}
            style={styles.avatarBtn}
          >
            {profile?.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={fullName}
                style={{
                  ...styles.avatarImg,
                  borderColor: ringActive ? '#C9A84C' : 'transparent',
                }}
              />
            ) : (
              <span
                style={{
                  ...styles.avatarInitials,
                  boxShadow: ringActive ? '0 0 0 2px #C9A84C' : 'none',
                }}
              >
                {initials}
              </span>
            )}
            <span style={{ ...styles.chevWrap, color: ringActive ? '#C9A84C' : '#8a8a8a' }}>
              <IconChevron open={accountOpen} />
            </span>
          </button>

          {accountOpen && (
            <div style={styles.accountMenu}>
              <div style={styles.menuHead}>
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt="" style={styles.menuAvatarImg} />
                ) : (
                  <span style={styles.menuAvatarInitials}>{initials}</span>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={styles.menuName}>{fullName}</div>
                  <div style={styles.menuTitle}>{displayTitle}</div>
                  <div style={styles.menuEmail}>{currentUser?.email}</div>
                </div>
              </div>

              {myWorkspaces.length > 1 && (
                <div style={styles.wsSection}>
                  <div style={styles.wsHeading}>Workspace</div>
                  {myWorkspaces.map(ws => (
                    <WorkspaceItem
                      key={ws.id}
                      ws={ws}
                      current={currentWorkspace === ws.id}
                      onClick={() => go(ws.home)}
                    />
                  ))}
                </div>
              )}

              <div style={styles.menuList}>
                <MenuItem
                  icon={<IconUser />}
                  label="Profile"
                  active={activeView === 'settings-profile'}
                  onClick={() => go('settings-profile')}
                />
                <MenuItem
                  icon={<IconShield />}
                  label="Account"
                  active={activeView === 'settings-account'}
                  onClick={() => go('settings-account')}
                />
                <MenuItem
                  icon={<IconBellSmall />}
                  label="Notifications"
                  active={activeView === 'settings-notifications'}
                  trailing={prefsOnCount === null ? null : `${prefsOnCount} ON`}
                  onClick={() => go('settings-notifications')}
                />

                <div style={styles.menuSep} />

                <MenuItem
                  icon={<IconLogout />}
                  label="Sign out"
                  danger
                  onClick={() => { setAccountOpen(false); signOut() }}
                />
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  )
}

function WorkspaceItem({ ws, current, onClick }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-current={current ? 'true' : undefined}
      style={{
        ...styles.wsItem,
        background: current ? 'rgba(201,168,76,0.12)' : hover ? '#1f1f1f' : 'transparent',
        borderColor: current ? 'rgba(201,168,76,0.35)' : 'transparent',
      }}
    >
      <span style={{ ...styles.wsIcon, background: current ? '#C9A84C' : '#262626' }}>
        <i className={`ti ${ws.icon}`} aria-hidden="true" style={{ fontSize: '16px', color: current ? '#0A0A0A' : '#C9A84C' }} />
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: '13px', fontWeight: current ? 700 : 600, color: current ? '#C9A84C' : '#e9e9e9' }}>{ws.label}</span>
        <span style={{ fontSize: '10.5px', color: '#8a8a8a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ws.sub}</span>
      </span>
      {current && <i className="ti ti-check" aria-hidden="true" style={{ fontSize: '15px', color: '#C9A84C' }} />}
    </button>
  )
}

function MenuItem({ icon, label, onClick, active, danger, trailing }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        ...styles.menuItem,
        background: hover || active ? '#1f1f1f' : 'transparent',
        color: danger ? '#e07070' : '#e9e9e9',
      }}
    >
      <span style={{ display: 'flex', color: danger ? '#e07070' : (active ? '#C9A84C' : '#8a8a8a') }}>
        {icon}
      </span>
      {label}
      {trailing && <span style={styles.menuCount}>{trailing}</span>}
    </button>
  )
}

const styles = {
  topbar: {
    height: '54px',
    background: '#0f0f0f',
    borderBottom: '1px solid #2a2a2a',
    display: 'flex',
    alignItems: 'center',
    padding: '0 20px',
    gap: '14px',
    flexShrink: 0,
  },
  hbtn: {
    width: '36px', height: '36px', borderRadius: '8px',
    background: 'transparent', border: 'none', color: '#C9A84C',
    cursor: 'pointer', display: 'flex', alignItems: 'center',
    justifyContent: 'center', flexShrink: 0,
  },
  agentship: {
    fontSize: '17px', fontWeight: '700', color: '#FFFFFF',
    letterSpacing: '4px', textTransform: 'uppercase',
    fontFamily: 'Montserrat, sans-serif', flexShrink: 0,
  },
  right: { display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 },
  iconBtn: {
    width: '36px', height: '36px', borderRadius: '8px',
    background: 'transparent', border: 'none', color: '#ffffff',
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
  },

  avatarBtn: {
    display: 'flex', alignItems: 'center', gap: '5px',
    background: 'transparent', border: 'none', cursor: 'pointer',
    padding: '3px 4px 3px 3px', borderRadius: '20px', marginLeft: '5px',
  },
  avatarImg: {
    width: '33px', height: '33px', borderRadius: '50%',
    objectFit: 'cover', display: 'block',
    border: '2px solid transparent', transition: 'border-color 0.16s',
  },
  avatarInitials: {
    width: '33px', height: '33px', borderRadius: '50%',
    background: '#C9A84C', color: '#0A0A0A',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: '11px', fontWeight: '700',
    fontFamily: 'Montserrat, sans-serif',
    transition: 'box-shadow 0.16s',
  },
  chevWrap: { display: 'flex', alignItems: 'center', transition: 'color 0.16s' },

  accountMenu: {
    position: 'absolute', top: '48px', right: 0, width: '258px',
    background: '#161616', border: '1px solid #2f2f2f', borderRadius: '12px',
    boxShadow: '0 16px 44px rgba(0,0,0,0.75)', zIndex: 300, overflow: 'hidden',
  },
  menuHead: {
    display: 'flex', alignItems: 'center', gap: '12px',
    padding: '15px 16px', borderBottom: '1px solid #232323',
  },
  menuAvatarImg: {
    width: '42px', height: '42px', borderRadius: '50%',
    objectFit: 'cover', flexShrink: 0, display: 'block',
  },
  menuAvatarInitials: {
    width: '42px', height: '42px', borderRadius: '50%',
    background: '#C9A84C', color: '#0A0A0A',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: '13.5px', fontWeight: '700', flexShrink: 0,
    fontFamily: 'Montserrat, sans-serif',
  },
  menuName: {
    fontSize: '13.5px', fontWeight: '700', color: '#fff', lineHeight: 1.25,
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  },
  menuTitle: { fontSize: '11px', color: '#8a8a8a', marginTop: '2px' },
  menuEmail: {
    fontSize: '10.5px', color: '#5a5a5a', marginTop: '3px',
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
  },
  menuList: { padding: '6px' },
  wsSection: {
    padding: '10px 6px 8px', borderBottom: '1px solid #232323',
    display: 'flex', flexDirection: 'column', gap: '3px',
  },
  wsHeading: {
    fontSize: '9.5px', fontWeight: '600', letterSpacing: '1.2px',
    textTransform: 'uppercase', color: '#8a8a8a', padding: '0 8px 6px',
    fontFamily: 'Montserrat, sans-serif',
  },
  wsItem: {
    width: '100%', display: 'flex', alignItems: 'center', gap: '11px',
    padding: '8px', borderRadius: '8px', border: '1px solid transparent',
    cursor: 'pointer', textAlign: 'left', fontFamily: 'Montserrat, sans-serif',
    transition: 'background 0.12s',
  },
  wsIcon: {
    width: '30px', height: '30px', borderRadius: '8px', flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  wsChipLeader: {
    padding: '4px 10px', border: '1px solid #ffffff', borderRadius: '20px',
    fontSize: '10px', fontWeight: '600', letterSpacing: '1.2px', color: '#ffffff',
    textTransform: 'uppercase', fontFamily: 'Montserrat, sans-serif', flexShrink: 0,
    whiteSpace: 'nowrap',
  },
  wsChipHq: {
    padding: '4px 10px', border: '1px solid #C9A84C', borderRadius: '20px',
    fontSize: '10px', fontWeight: '600', letterSpacing: '1.2px', color: '#C9A84C',
    textTransform: 'uppercase', fontFamily: 'Montserrat, sans-serif', flexShrink: 0,
    whiteSpace: 'nowrap',
  },
  menuItem: {
    width: '100%', display: 'flex', alignItems: 'center', gap: '12px',
    padding: '10.5px 12px', borderRadius: '8px', border: 'none',
    fontSize: '13.5px', fontWeight: '500', cursor: 'pointer',
    textAlign: 'left', fontFamily: 'Montserrat, sans-serif',
    transition: 'background 0.12s',
  },
  menuCount: {
    marginLeft: 'auto', fontSize: '9.5px', fontWeight: '700',
    color: '#555', letterSpacing: '0.06em',
  },
  menuSep: { height: '1px', background: '#232323', margin: '6px 4px' },

  msgBadge: {
    position: 'absolute', top: '2px', right: '2px',
    minWidth: '15px', height: '15px', padding: '0 4px', borderRadius: '8px',
    background: '#C9A84C', color: '#0A0A0A', fontSize: '9px', fontWeight: '700',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    border: '1.5px solid #0f0f0f', pointerEvents: 'none',
    fontFamily: 'Montserrat, sans-serif',
  },
  notifDot: {
    display: 'block', width: '7px', height: '7px', borderRadius: '50%',
    background: '#C9A84C', position: 'absolute', top: '5px', right: '5px',
    pointerEvents: 'none',
  },
  dropdown: {
    position: 'absolute', top: '44px', right: '-8px', width: '260px',
    background: '#1E1E1E', border: '0.5px solid #2a2a2a', borderRadius: '10px',
    padding: '14px 16px', zIndex: 200, boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
  },
  dropdownTitle: {
    fontSize: '10px', fontWeight: '600', color: '#888', letterSpacing: '1px',
    textTransform: 'uppercase', marginBottom: '10px',
    fontFamily: 'Montserrat, sans-serif',
  },
  dropdownEmpty: {
    fontSize: '13px', color: '#555',
    fontFamily: 'Montserrat, sans-serif', lineHeight: 1.5,
  },
  notifList: {
    display: 'flex', flexDirection: 'column', gap: '2px',
    maxHeight: '320px', overflowY: 'auto', margin: '0 -8px',
  },
  notifItem: {
    display: 'flex', flexDirection: 'column', gap: '2px', width: '100%',
    textAlign: 'left', background: 'transparent', border: 'none',
    cursor: 'pointer', padding: '9px 8px', borderRadius: '7px',
    fontFamily: 'Montserrat, sans-serif',
  },
  notifLine: { fontSize: '13px', color: '#ccc', lineHeight: 1.4 },
  notifSub: { fontSize: '11px', color: '#777' },
}
