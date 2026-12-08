// Leader Portal pages. Shells for now: each page is a placeholder until it is
// built, except My Agents, which moved here from the Agent Platform sidebar,
// and Resource Library (ResourceLibrary.jsx).
import ComingSoon from '../ComingSoon'
import MyAgents from '../myBusiness/MyAgents'
import ResourceLibrary from './ResourceLibrary'
import WigMode from '../winTheDay/WigMode'
import Alerts from '../winTheDay/Alerts'

const PAGES = {
  'leader:home': { title: 'Leader Home', icon: 'ti-home', description: 'Everything for leading your agents and growing your group, in one place.' },
  'leader:recruits': { title: 'My Recruits', icon: 'ti-user-plus', description: "Everyone you're talking to, where they are in the process, and what's next." },
  'leader:pl': { title: 'P&L', icon: 'ti-report-money', description: 'The P&L for the group you lead, by month.' },
  'leader:library': { title: 'Resource Library', icon: 'ti-folder', description: "Agreements, DISC and KPA, facilitator's guides and hiring playbooks, opening live from Google Drive." },
  'leader:ask': { title: 'Ask Agentship', icon: 'ti-sparkles', description: 'Coaching answers grounded in your agents\u2019 profiles and Kalie\u2019s frameworks.' },
}

export default function LeaderPortal({ view, isLeader }) {
  if (view === 'leader:myagents') {
    // My Agents reads plan data that the database only shares with leader
    // and admin accounts, so other accounts get a placeholder instead of an
    // empty roster.
    if (isLeader) return <MyAgents />
    return <ComingSoon title="My Agents" icon="ti-users-group" description="Your agents' plans and pace. Opens once your account is set up to see agent plans." phase="Coming Soon" />
  }
  if (view === 'leader:alerts') {
    if (isLeader) return <Alerts />
    return <ComingSoon title="Alerts" icon="ti-bell" description="Everything about the agents you lead that needs you, worst first." phase="Coming Soon" />
  }
  if (view === 'leader:wig') {
    if (isLeader) return <WigMode />
    return <ComingSoon title="WIG" icon="ti-target-arrow" description="Run your group's WIG: numbers first, commitments kept or missed, one commitment each." phase="Coming Soon" />
  }
  // Resource Library checks access on the server, so it is safe to render here.
  if (view === 'leader:library') return <ResourceLibrary />
  const page = PAGES[view] || PAGES['leader:home']
  return <ComingSoon title={page.title} icon={page.icon} description={page.description} phase="Coming Soon" />
}
