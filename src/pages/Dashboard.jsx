import { useState, useEffect, useCallback } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import { supabase } from '../lib/supabase'
import TopBar from '../components/TopBar'
import Sidebar from '../components/Sidebar'
import Leaderboard from '../components/Leaderboard'
import ComingSoon from '../components/ComingSoon'
import TrainingDetail from '../components/TrainingDetail'
import Academy from '../components/Academy'
import Channels from '../components/Channels'
import Messages from '../components/Messages'
import Settings from '../components/Settings'
import Directory from '../components/Directory'
import Events from '../components/Events'
import PostFeed from '../components/PostFeed'
import WelcomeSplash from '../components/WelcomeSplash'
import ResourceWinTheDay from '../components/ResourceWinTheDay'
import ResourceAudible from '../components/ResourceAudible'
import ResourceVendors from '../components/ResourceVendors'
import ResourceMarketCenter from '../components/ResourceMarketCenter'
import ScriptsLibrary from '../components/ScriptsLibrary'
import MyBusiness from '../components/myBusiness/MyBusiness'
import CommandCenter from '../components/winTheDay/CommandCenter'
import WinTheDay from '../components/winTheDay/WinTheDay'
import Coaching from '../components/winTheDay/Coaching'
import LeaderPortal from '../components/workspaces/LeaderPortal'
import Headquarters from '../components/workspaces/Headquarters'
import { workspaceOf, canOpen } from '../lib/workspaces'

const VIEWS = {
  leaderboard: <Leaderboard />,
  directory: <Directory />,
  ask: <ComingSoon title="Ask Agentship" icon="ti-sparkles" description="Ask a question and get answers grounded in Kalie's frameworks, coaching, and playbooks." phase="Coming Soon" />,
  wtd: <WinTheDay />,
  // WIG and 1:1 moved to Coaching (Dec 16, 2026). Old wtd:wig / wtd:oo links still land there.
  coaching: <Coaching />,
  'coaching:wig': <Coaching initialTab="wig" />,
  'coaching:oo': <Coaching initialTab="oo" />,
  'wtd:wig': <Coaching initialTab="wig" />,
  'wtd:oo': <Coaching initialTab="oo" />,
  atlas: <ComingSoon title="Atlas" icon="ti-robot" description="Your AI teammate. Update leads, log notes, and move deals forward — here or by text from the field." />,
  welcome: <ComingSoon title="Welcome" icon="ti-user-plus" description="Welcome new agents and make posts for the team to see." />,
  updates: <ComingSoon title="Updates" icon="ti-speakerphone" description="Leader announcements and team updates — post-based space." />,
  events: <Events />,
  bullpen: <PostFeed space="bullpen" />,
  celebrate: <ComingSoon title="Celebrate" icon="ti-confetti" description="Post wins, milestones, and shoutouts. Anyone on the team can post." />,
  referrals: <PostFeed space="referrals" />,
  'ch-agentship': <Channels />,
  'ch-westcobb': <ComingSoon title="# West Cobb" icon="ti-message-circle" description="Channel for the West Cobb market. Coming soon." />,
  mastery: <TrainingDetail slug="mastery" />,
  'res-mc': <ResourceMarketCenter />,
  'res-vendors': <ResourceVendors />,
  'res-audible': <ResourceAudible />,
  'res-winday': <ResourceWinTheDay />,
  'res-scripts': <ScriptsLibrary />,
}

// Each account-menu item is its own view id, so the browser-agnostic
// activeView string still says exactly where you are.
// Agentship Academy views: "academy-onboarding" or "academy-onboarding:<training slug>".
// Old training ids (tlib-1, tlib-3, tlib-6) open that training inside Collective
// Launch so any saved links still work.
function academyView(view) {
  if (view.startsWith('academy-')) return view
  if (view === 'tlib-1' || view === 'tlib-3' || view === 'tlib-6') return `academy-onboarding:${view}`
  return null
}

// The old Goal Tracker and agent P&L now live inside My Business, so any
// saved link to them opens the matching My Business tab. My Agents moved
// into the Leader Portal, so the old id opens it there.
const REDIRECTS = { goal: 'mybusiness:pace', pl: 'mybusiness:pl', myagents: 'leader:myagents' }

const SETTINGS_SECTIONS = {
  'settings-profile': 'profile',
  'settings-account': 'account',
  'settings-notifications': 'notifications',
  settings: 'profile', // safety net for any older link
}

export default function Dashboard() {
  const { user, profile, loading } = useAuth()
  const [activeView, setActiveViewRaw] = useState('leaderboard')
  const setActiveView = useCallback(v => setActiveViewRaw(REDIRECTS[v] || v), [])
  const isLeader = profile?.account_type === 'leader' || profile?.account_type === 'admin'
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [dmUnread, setDmUnread] = useState(0)

  // DM unread count, kept live so the message icon badge is accurate
  // even when the Messages view isn't open.
  const loadDmUnread = useCallback(async () => {
    if (!user) return
    const me = user.id
    const { data: convs } = await supabase
      .from('dm_conversations')
      .select('id, last_message_at')
    if (!convs || !convs.length) { setDmUnread(0); return }

    const ids = convs.map(c => c.id)
    const { data: reads } = await supabase
      .from('dm_reads')
      .select('conversation_id, last_read_at')
      .eq('user_id', me)
    const readMap = {}
    ;(reads || []).forEach(r => { readMap[r.conversation_id] = r.last_read_at })

    const { data: recent } = await supabase
      .from('dm_messages')
      .select('conversation_id, user_id, created_at')
      .in('conversation_id', ids)
      .order('created_at', { ascending: false })
      .limit(400)
    const latest = {}
    ;(recent || []).forEach(m => { if (!latest[m.conversation_id]) latest[m.conversation_id] = m })

    let count = 0
    convs.forEach(c => {
      const last = latest[c.id]
      const lastRead = readMap[c.id]
      if (last && last.user_id !== me && (!lastRead || new Date(last.created_at) > new Date(lastRead))) count++
    })
    setDmUnread(count)
  }, [user])

  useEffect(() => {
    loadDmUnread()
    if (!user) return
    const ch = supabase
      .channel('rt-dm-unread')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_messages' }, loadDmUnread)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_conversations' }, loadDmUnread)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [loadDmUnread, user])

  if (loading) return (
    <div style={styles.loading}>
      <div style={styles.loadingDot} />
    </div>
  )

  if (!user) return <Navigate to="/login" replace />

  // Leader Portal and Headquarters views only open for people whose profile
  // switch is on. Anyone else lands on the Leaderboard, same as any unknown view.
  const workspace = workspaceOf(activeView)
  const allowed = workspace === 'platform' || canOpen(profile, workspace)

  return (
    <div style={styles.app}>
      <WelcomeSplash />
      <div style={styles.column}>
        <TopBar
          onToggleSidebar={() => setSidebarOpen(o => !o)}
          onNavigate={setActiveView}
          dmUnread={dmUnread}
          activeView={activeView}
        />
        <div style={styles.body}>
          <Sidebar
            open={sidebarOpen}
            activeView={activeView}
            setActiveView={setActiveView}
          />
          <main style={styles.main}>
            {!allowed ? (
              <Leaderboard />
            ) : workspace === 'leader' ? (
              <LeaderPortal view={activeView} isLeader={isLeader} />
            ) : workspace === 'hq' ? (
              <Headquarters view={activeView} />
            ) : activeView === 'command' ? (
              <CommandCenter />
            ) : activeView === 'messages' ? (
              <Messages onUnreadChange={setDmUnread} />
            ) : SETTINGS_SECTIONS[activeView] ? (
              // The account menu points straight at a section, so Settings
              // opens on the right tab instead of always landing on Profile.
              <Settings
                section={SETTINGS_SECTIONS[activeView]}
                onSectionChange={setActiveView}
              />
            ) : activeView === 'mybusiness' || activeView.startsWith('mybusiness:') ? (
              <MyBusiness key={activeView} initialTab={activeView.split(':')[1]} />
            ) : academyView(activeView) ? (
              <Academy view={academyView(activeView)} onNavigate={setActiveView} />
            ) : (
              VIEWS[activeView] ?? <Leaderboard />
            )}
          </main>
        </div>
      </div>
    </div>
  )
}

const styles = {
  app: {
    height: '100vh',
    background: '#0A0A0A',
    display: 'flex',
  },
  column: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  body: {
    flex: 1,
    display: 'flex',
    overflow: 'hidden',
  },
  main: {
    flex: 1,
    overflowY: 'auto',
    background: '#0A0A0A',
  },
  loading: {
    height: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#0A0A0A',
  },
  loadingDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    background: '#C9A84C',
  },
}
