// api/_wtd/notify.js
// One way to tell someone something about Win the Day or Coaching (Dec 16, 2026):
// the bell in the platform, an email, and a phone notification if they turned those on.
// Anyone with Win the Day notifications switched off gets none of the three.

import webpush from 'web-push'
import { sb } from './core.js'

const APP = 'https://agentship-platform.vercel.app'
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Same look as the platform's other emails: dark card, gold top edge, gold button.
export function emailHtml({ title, intro, ctaLabel, rows }) {
  const table = (rows || []).length ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:22px;width:100%;border-collapse:collapse;">${rows.map(([k, v], i) => `<tr><td style="font-size:11px;color:#C9A84C;letter-spacing:2px;text-transform:uppercase;font-weight:700;padding:8px 0;width:90px;border-top:1px solid #2a2a2a;${i === rows.length - 1 ? 'border-bottom:1px solid #2a2a2a;' : ''}">${esc(k)}</td><td style="font-size:14px;color:#ffffff;padding:8px 0;border-top:1px solid #2a2a2a;${i === rows.length - 1 ? 'border-bottom:1px solid #2a2a2a;' : ''}">${esc(v)}</td></tr>`).join('')}</table>` : ''
  return `<!doctype html><html><body style="margin:0;padding:0;background:#0A0A0A;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0A0A0A;padding:26px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;font-family:Montserrat,Lato,Arial,sans-serif;">
<tr><td style="background:#1E1E1E;border:1px solid #2a2a2a;border-top:3px solid #C9A84C;border-radius:14px;padding:40px;">
<div style="text-align:center;"><div style="font-size:26px;color:#FFFFFF;letter-spacing:8px;font-weight:700;">AGENTSHIP</div>
<div style="font-size:12px;color:#8a8a8a;font-style:italic;margin-top:8px;">Grow your business. Keep your brand.</div></div>
<div style="height:1px;background:#C9A84C;margin:26px 0 28px;font-size:0;line-height:0;">&nbsp;</div>
<div style="font-size:24px;color:#ffffff;font-weight:700;">${esc(title)}</div>
<div style="font-size:14px;color:#b0b0b0;line-height:1.7;margin-top:12px;">${esc(intro)}</div>${table}
<div style="text-align:center;margin:30px 0 8px;"><a href="${APP}" style="display:inline-block;background:#C9A84C;color:#0A0A0A;font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;padding:14px 34px;border-radius:8px;text-decoration:none;">${esc(ctaLabel || 'Open Agentship')}</a></div>
<div style="height:1px;background:#242424;margin:28px 0 20px;font-size:0;line-height:0;">&nbsp;</div>
<div style="font-size:12px;color:#777;line-height:1.7;">You get these because Win the Day notifications are on. You can turn them off in Settings.</div>
<div style="font-size:12px;color:#777;line-height:1.7;margin-top:12px;">Questions? Contact us at <span style="color:#C9A84C;">operations@agentship.com</span></div>
</td></tr><tr><td style="text-align:center;font-size:11px;color:#555;padding-top:18px;">Agentship&nbsp;&nbsp;|&nbsp;&nbsp;Powered by Keller Williams</td></tr>
</table></td></tr></table></body></html>`
}

// userIds: who to tell. actor: the profile doing it (shown in the bell), or null.
// bell: { type, preview }   email: { subject, title, intro, ctaLabel }   push: { title, body }
export async function notify(userIds, { actor, bell, email, push }) {
  const ids = [...new Set((userIds || []).filter(Boolean))]
  if (!ids.length) return { told: 0 }
  const [prefs, people] = await Promise.all([
    sb(`notification_prefs?user_id=in.(${ids.join(',')})&select=user_id,win_the_day`),
    sb(`profiles?id=in.(${ids.join(',')})&select=id,email`),
  ])
  const off = new Set((prefs || []).filter(p => p.win_the_day === false).map(p => p.user_id))
  const to = ids.filter(id => !off.has(id))
  if (!to.length) return { told: 0 }

  const jobs = []
  if (bell) {
    jobs.push(sb('notifications', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(to.map(user_id => ({ user_id, type: bell.type, actor_first: actor?.first_name || null, actor_last: actor?.last_name || null, preview: bell.preview || null }))),
    }))
  }
  if (email && process.env.RESEND_API_KEY && process.env.EMAIL_FROM) {
    const html = emailHtml(email)
    ;(people || []).filter(p => to.includes(p.id) && p.email).forEach(p => {
      jobs.push(fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.EMAIL_FROM, to: p.email, subject: email.subject, html, text: `${email.title}\n\n${email.intro}\n\n${APP}` }),
      }))
    })
  }
  if (push && process.env.VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VITE_VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY)
    const subs = await sb(`push_subscriptions?user_id=in.(${to.join(',')})&select=endpoint,p256dh,auth`) || []
    const body = JSON.stringify({ title: push.title, body: push.body, url: '/dashboard' })
    subs.forEach(s => jobs.push(webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body)))
  }
  // One failed channel never blocks the others, or the action that caused it.
  const results = await Promise.allSettled(jobs)
  results.filter(r => r.status === 'rejected').forEach(r => console.log('notify: a channel failed:', String(r.reason && r.reason.message || r.reason).slice(0, 200)))
  return { told: to.length }
}
