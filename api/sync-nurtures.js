// api/sync-nurtures.js
// READ-ONLY against Follow Up Boss. Writes only to nurture_prompts.
//
// Calls no longer count as nurtures. Only MOTIF counts (see api/nurture.js).
// Every FUB-logged call of 90 seconds or longer, with a person who has no counted
// nurture in the last 365 days, becomes a "Was this a nurture?" card in that
// agent's Command Center. Cards expire after 7 days if nobody acts on them.
//
// Runs on a schedule (x-push-secret header). By hand while testing:
//   /api/sync-nurtures?token=YOUR_TOKEN

const DAY = 24 * 60 * 60 * 1000

export default async function handler(req, res) {
  try {
    const token = process.env.INTROSPECT_TOKEN
    const hookOk = req.headers['x-push-secret'] && req.headers['x-push-secret'] === process.env.PUSH_HOOK_SECRET
    if (!hookOk && (!token || req.query.token !== token)) {
      return res.status(401).json({ error: 'Unauthorized. Call with ?token=YOUR_TOKEN.' })
    }
    const fubKey = process.env.FUB_API_KEY
    const sbUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!fubKey || !sbUrl || !sbKey) return res.status(500).json({ error: 'Missing environment variable' })

    const sb = async (path, opts = {}) => {
      const r = await fetch(sbUrl + '/rest/v1/' + path, {
        ...opts,
        headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey, 'Content-Type': 'application/json', ...(opts.headers || {}) },
      })
      const t = await r.text()
      if (!r.ok) throw new Error('Supabase ' + r.status + ': ' + t)
      return t ? JSON.parse(t) : null
    }

    // 1. Expire cards older than 7 days.
    await sb('nurture_prompts?status=eq.pending&expires_at=lt.' + encodeURIComponent(new Date().toISOString()), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'expired', resolved_at: new Date().toISOString() }),
    })

    // 2. Agents: FUB user id -> platform profile id.
    const profiles = await sb('profiles?fub_user_id=not.is.null&select=id,fub_user_id')
    const agentOf = {}
    profiles.forEach(p => { agentOf[String(p.fub_user_id)] = p.id })

    // 3. Calls from the last 2 days.
    const since = new Date(Date.now() - 2 * DAY).toISOString()
    const auth = 'Basic ' + Buffer.from(fubKey + ':').toString('base64')
    const base = 'https://api.followupboss.com/v1/'
    let path = 'calls?limit=100&createdAfter=' + encodeURIComponent(since)
    const calls = []
    let pages = 0
    while (path && pages < 20) {
      const r = await fetch(base + path, { headers: { Authorization: auth, Accept: 'application/json' } })
      if (!r.ok) throw new Error('Follow Up Boss ' + r.status + ' on calls')
      const data = await r.json()
      ;(data.calls || []).forEach(c => {
        const dur = Number(c.duration)
        if (c.userId && c.personId && !isNaN(dur) && dur >= 90 && agentOf[String(c.userId)]) calls.push(c)
      })
      pages++
      const next = data._metadata && data._metadata.nextLink
      path = next ? next.replace(base, '') : null
    }
    if (!calls.length) return res.status(200).json({ ok: true, cards_created: 0 })

    // 4. Skip people already counted in the 365-day window.
    const [settings] = await sb('wtd_settings?id=eq.1&select=*')
    const today = new Date().toISOString().slice(0, 10)
    let windowStart = new Date(Date.now() - settings.nurture_lookback_days * DAY).toISOString().slice(0, 10)
    if (today >= settings.nurture_clock_resets && windowStart < settings.nurture_clock_resets) windowStart = settings.nurture_clock_resets
    const ids = [...new Set(calls.map(c => c.personId))]
    const done = new Set()
    for (let i = 0; i < ids.length; i += 100) {
      const rows = await sb('nurtures?fub_person_id=in.(' + ids.slice(i, i + 100).join(',') + ')&nurture_date=gte.' + windowStart + '&select=fub_person_id')
      rows.forEach(r => done.add(String(r.fub_person_id)))
    }

    // 5. One card per call (fub_call_id is unique, so re-runs never duplicate).
    const cards = calls.filter(c => !done.has(String(c.personId))).map(c => {
      const at = c.startedAt || c.created
      return {
        agent_id: agentOf[String(c.userId)],
        fub_person_id: c.personId,
        person_name: c.name || [c.firstName, c.lastName].filter(Boolean).join(' ') || null,
        fub_call_id: c.id,
        call_at: at,
        duration_sec: Number(c.duration),
        expires_at: new Date(new Date(at).getTime() + 7 * DAY).toISOString(),
      }
    })
    for (let i = 0; i < cards.length; i += 200) {
      await sb('nurture_prompts?on_conflict=fub_call_id', {
        method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(cards.slice(i, i + 200)),
      })
    }
    return res.status(200).json({ ok: true, calls_checked: calls.length, cards_created_or_kept: cards.length })
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message ? e.message : e) })
  }
}
