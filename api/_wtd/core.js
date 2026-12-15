// api/_wtd/core.js
// Shared helpers for Win the Day. Files in api/_wtd are helpers, not pages.

export const FUB = 'https://api.followupboss.com/v1/'
export const ORDER = ['lead', 'attempted contact', 'spoke with customer', 'nurture', 'appointment set', 'met with customer',
  'showing homes', 'listing agreement', 'active listing', 'submitting offers', 'under contract']
export const CADENCE = { 1: ['Weekly', 'Weekly Nurtures'], 2: ['Bi-Weekly', 'Bi-Weekly Nurtures'], 3: ['Monthly', 'Monthly Nurtures'], 4: ['Quarterly', 'Quarterly Nurtures'], 5: ['Quarterly', 'Quarterly Nurtures'] }
export const OUTCOMES = { appt: 'Appointment set', keep: 'Not ready yet, keep in touch', working: 'Already working with me' }

export function env() {
  return {
    sbUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
    sbKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    teamKey: process.env.FUB_API_KEY,
  }
}

export async function fub(key, method, path, body) {
  const r = await fetch(FUB + path, {
    method,
    headers: { Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'), Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  let json; try { json = JSON.parse(text) } catch (e) { json = null }
  if (!r.ok) throw new Error('Follow Up Boss said ' + r.status + ' on ' + method + ' ' + path.split('?')[0])
  return json
}

export async function sb(path, opts = {}) {
  const { sbUrl, sbKey } = env()
  const r = await fetch(`${sbUrl}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  })
  const text = await r.text()
  let json; try { json = JSON.parse(text) } catch (e) { json = null }
  if (!r.ok) throw new Error((json && (json.message || json.hint)) || text || String(r.status))
  return json
}

export async function personFromRequest(req) {
  const { sbUrl, sbKey } = env()
  const auth = req.headers.authorization || ''
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!jwt) return null
  const u = await fetch(`${sbUrl}/auth/v1/user`, { headers: { apikey: sbKey, Authorization: `Bearer ${jwt}` } })
  if (!u.ok) return null
  const user = await u.json()
  const rows = await sb(`profiles?id=eq.${encodeURIComponent(user.id)}&select=id,first_name,last_name,account_type,view_only,fub_user_id,division`)
  return rows && rows[0] ? rows[0] : null
}

// Dates, all in Eastern time, as YYYY-MM-DD.
export function easternToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}
// A plan's goal for one month (Melissa, Dec 15, 2026, same rule as My Business monthGoal): the
// plan's running total at the end of the month, rounded, minus the one at the end of the month
// before, so the twelve months add up to the yearly plan. A summary without the yearly chain
// falls back to its saved monthly target, rounded up.
export function planMonth(plan, key, iso) {
  if (!plan) return 0
  const yr = plan.chain && Number(plan.chain[key])
  if (yr) {
    const m = Number(iso.slice(5, 7)) - 1
    return Math.round(yr * (m + 1) / 12) - (m > 0 ? Math.round(yr * m / 12) : 0)
  }
  const t = plan.targets && plan.targets[key]
  return Math.ceil(Number(t && t.monthly) || 0)
}

export function dow(iso) { return new Date(iso + 'T12:00:00Z').getUTCDay() } // Sun 0 .. Sat 6
// The Saturday that starts a date's nurture week (Saturday through Friday).
export function weekStart(iso) { return addDays(iso, -((dow(iso) + 1) % 7)) }
// The 365-day window, restarting on the reset date.
export function windowStart(today, settings) {
  let w = addDays(today, -settings.nurture_lookback_days)
  if (today >= settings.nurture_clock_resets && w < settings.nurture_clock_resets) w = settings.nurture_clock_resets
  return w
}

// The agent's own key from Vercel (FUB_KEY_FIRSTLAST), if FUB confirms it's theirs.
export async function agentKey(profile) {
  const envName = 'FUB_KEY_' + ((profile.first_name || '') + (profile.last_name || '')).toUpperCase().replace(/[^A-Z]/g, '')
  const key = process.env[envName]
  if (!key) return { key: null, reason: 'missing' }
  try {
    const me = await fub(key, 'GET', 'me')
    if (me && String(me.id) === String(profile.fub_user_id)) return { key, reason: 'ok' }
    return { key: null, reason: 'mismatch' }
  } catch (e) {
    return { key: null, reason: 'invalid' }
  }
}

// A platform login with no Follow Up Boss user number, but whose own key is in Vercel
// (FUB_KEY_FIRSTLAST): ask FUB who the key belongs to and save that number once.
export async function linkFubUser(profile) {
  if (!profile || profile.fub_user_id) return profile
  const envName = 'FUB_KEY_' + ((profile.first_name || '') + (profile.last_name || '')).toUpperCase().replace(/[^A-Z]/g, '')
  const key = process.env[envName]
  const why = reason => { console.log('FUB link for', profile.first_name, profile.last_name, '->', reason); return { ...profile, linkProblem: reason } }
  if (!key) return why(`no ${envName} in Vercel`)
  let me
  try { me = await fub(key, 'GET', 'me') } catch (e) { return why(`Follow Up Boss refused ${envName}: ${e.message}`) }
  if (!me || !me.id) return why('Follow Up Boss returned no user for the key')
  try {
    await sb(`profiles?id=eq.${profile.id}&fub_user_id=is.null`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ fub_user_id: String(me.id) }) })
  } catch (e) { return why('could not save the number: ' + e.message) }
  console.log('FUB link for', profile.first_name, profile.last_name, '-> linked user', me.id, me.name || '')
  return { ...profile, fub_user_id: String(me.id) }
}

// Where the lead's stage goes. Never backward; Closed and Database move forward again.
export function nextStage(current, outcome) {
  const cur = (current || '').trim().toLowerCase()
  if (outcome === 'working' || cur === 'trash') return null
  const target = outcome === 'appt' ? 'Appointment set' : 'Nurture'
  if (cur === 'closed' || cur === 'database') return target
  const ci = ORDER.indexOf(cur), ti = ORDER.indexOf(target.toLowerCase())
  if (ci === -1) return target
  return ci >= ti ? null : target
}

export async function settingsRow() {
  const [s] = await sb('wtd_settings?id=eq.1&select=*')
  return s
}

export function canUse(profile, settings) {
  const isEditingAdmin = profile.account_type === 'admin' && !profile.view_only
  return !!profile.fub_user_id && !profile.view_only && (settings.motif_live || isEditingAdmin)
}
