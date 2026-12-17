// api/_wtd/calendar.js
// Calendar invites for 1:1s and WIG (Dec 17, 2026). The platform never touches anyone's calendar:
// it emails a standard invite file (.ics), and the person's own Gmail, Outlook or Apple Mail turns
// it into Yes / No / Maybe and puts it on their calendar. Moving a meeting sends an update with the
// same id; calling it off sends a cancellation, which takes it off their calendar.

import { emailHtml } from './notify.js'

const APP = 'https://agentship-platform.vercel.app'
const fromAddress = () => {
  const m = String(process.env.EMAIL_FROM || '').match(/<([^>]+)>/)
  return m ? m[1] : (process.env.EMAIL_FROM || 'operations@agentship.com')
}

// Eastern time with daylight saving, so a repeating WIG stays at 8:45 AM all year.
const VTIMEZONE = [
  'BEGIN:VTIMEZONE', 'TZID:America/New_York',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'TZNAME:EDT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'TZNAME:EST', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD',
  'END:VTIMEZONE',
]
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
const local = (date, hhmm) => `${date.replace(/-/g, '')}T${hhmm.replace(':', '').slice(0, 4)}00`
const fold = line => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74) } out.push(s); return out.join('\r\n') }
const addMinutes = (hhmm, mins) => { const [h, m] = hhmm.split(':').map(Number); const t = h * 60 + m + mins; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }

// One invite. method: 'REQUEST' (new or update) or 'CANCEL'. repeatWeeks: 1 or 2 for WIG, null for a 1:1.
export function buildIcs({ method = 'REQUEST', uid, seq = 0, date, time, minutes, repeatWeeks = null, summary, description, location, attendees = [] }) {
  const lines = [
    'BEGIN:VCALENDAR', 'PRODID:-//Agentship//Platform//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', `METHOD:${method}`,
    ...VTIMEZONE,
    'BEGIN:VEVENT', `UID:${uid}`, `SEQUENCE:${seq}`, `DTSTAMP:${stamp()}`,
    `DTSTART;TZID=America/New_York:${local(date, time)}`,
    `DTEND;TZID=America/New_York:${local(date, addMinutes(time, minutes))}`,
    ...(repeatWeeks ? [`RRULE:FREQ=WEEKLY;INTERVAL=${repeatWeeks};BYDAY=${DAYS[new Date(date + 'T12:00:00Z').getUTCDay()]}`] : []),
    `SUMMARY:${esc(summary)}`,
    `DESCRIPTION:${esc(description)}`,
    ...(location ? [`LOCATION:${esc(location)}`] : []),
    `ORGANIZER;CN=Agentship:mailto:${fromAddress()}`,
    ...attendees.filter(a => a.email).map(a => `ATTENDEE;CN=${esc(a.name || a.email)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${a.email}`),
    `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    ...(method === 'CANCEL' ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-PT15M', 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}

// Email one person an invite (or cancellation), in the platform's look.
// Invites go out even if Win the Day notifications are off: it's the meeting itself, not a nudge.
export async function sendInvite(person, { subject, title, intro, rows, ctaLabel, ics, method = 'REQUEST' }) {
  if (!person || !person.email || !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return false
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM, to: person.email, subject,
      html: emailHtml({ title, intro, rows, ctaLabel }),
      text: `${title}\n\n${intro}\n\n${(rows || []).map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${APP}`,
      attachments: [{ filename: method === 'CANCEL' ? 'cancel.ics' : 'invite.ics', content: Buffer.from(ics).toString('base64'), content_type: `text/calendar; charset=utf-8; method=${method}` }],
    }),
  }).catch(e => ({ ok: false, statusText: e.message }))
  if (!r.ok) console.log('calendar: invite email failed for', person.email, r.status || '', r.statusText || '')
  return !!r.ok
}

export const timeLabel = hhmm => {
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
export const dateLabel = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
export const longDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
export const whereLabel = link => link ? `Zoom · ${link.replace(/^https?:\/\//, '')}` : 'Zoom (your leader will send the link)'
