// api/_wtd/notedue.js
// "Your note says it's time" (Dec 16, 2026): reads an agent's own call notes in Follow Up Boss
// for when to reach back out ("call back in 2 weeks", "after the holidays", "lease is up in May,
// call mid March") and works out the day it comes due. Plain rules, no AI: a note with no clear
// timing is left alone, so the card never guesses.

import { addDays } from './core.js'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_RE = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?'
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, couple: 2, 'a couple': 2, 'a couple of': 2, few: 3, 'a few': 3 }
// A note only counts if it's about getting back in touch or a move that's coming.
const INTENT = /\b(call|calling|follow[ -]?up|reach(ing)? (back )?out|check(ing)? (back )?in|touch base|circle back|reconnect|get back|ready|move|moving|relocat|lease|sell|selling|list|listing|buy|buying|looking|start|search|house hunt|pre-?approv)/i

const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

// The first date the note points to after it was written, or null.
export function dueFromNote(text, noteDate) {
  const t = String(text || '').toLowerCase().replace(/\s+/g, ' ')
  if (!t || !INTENT.test(t)) return null
  const y = Number(noteDate.slice(0, 4)), m = Number(noteDate.slice(5, 7)) - 1
  const found = []
  const add = d => { if (d && d > noteDate) found.push(d) }
  const plus = (n, unit) => {
    if (unit.startsWith('day')) return addDays(noteDate, n)
    if (unit.startsWith('week')) return addDays(noteDate, 7 * n)
    const mm = m + n, yy = y + Math.floor(mm / 12), mo = ((mm % 12) + 12) % 12
    return iso(yy, mo, Math.min(Number(noteDate.slice(8, 10)), lastDay(yy, mo)))
  }

  // "in 2 weeks", "in a couple of months", "another week or two", "after 3 days"
  for (const x of t.matchAll(/\b(?:in|about|another|after|give (?:it|them|him|her)|wait)\s+(\d{1,2}|a couple of|a couple|couple|a few|few|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(day|week|month)s?\b/g)) {
    const n = /^\d+$/.test(x[1]) ? Number(x[1]) : NUM[x[1]]
    if (n) add(plus(n, x[2]))
  }
  if (/\btomorrow\b/.test(t)) add(addDays(noteDate, 1))
  if (/\bnext week\b/.test(t)) add(addDays(noteDate, 7))
  if (/\bnext month\b/.test(t)) add(plus(1, 'month'))
  if (/\b(?:next year|first of the year|beginning of the year|after the new year|after new year'?s?|after the holidays|after christmas)\b/.test(t)) add(iso(y + 1, 0, 5))
  if (/\bafter thanksgiving\b/.test(t)) add(iso(m >= 11 ? y + 1 : y, 11, 1))
  // Seasons
  const SEASON = { spring: 2, summer: 5, fall: 8, autumn: 8, winter: 11 }
  for (const x of t.matchAll(/\b(?:this|next|in the|in|by|early|by the)\s+(spring|summer|fall|autumn|winter)\b/g)) {
    const mo = SEASON[x[1]]
    add(iso(mo > m ? y : y + 1, mo, 1))
  }
  // Month names, with "early / mid / late / end of"
  for (const x of t.matchAll(new RegExp(`\\b(early|mid|middle of|late|end of|beginning of|start of)?\\s*-?\\s*${MONTH_RE}(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?)?\\b`, 'g'))) {
    const word = x[2]
    if (word === 'may' && !/(early|mid|middle of|late|end of|beginning of|start of|in|by|until|around|after)\s+may\b/.test(t)) continue // "may" is usually the verb
    const mo = MONTHS.indexOf(word.slice(0, 3))
    if (mo < 0) continue
    let day = x[3] ? Number(x[3]) : /mid|middle/.test(x[1] || '') ? 15 : /late|end/.test(x[1] || '') ? 22 : 1
    let yy = y
    if (mo < m || (mo === m && day <= Number(noteDate.slice(8, 10)))) yy = y + 1
    day = Math.min(day, lastDay(yy, mo))
    add(iso(yy, mo, day))
  }
  // 3/15, 3/15/27
  for (const x of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)) {
    const mo = Number(x[1]) - 1, day = Number(x[2])
    if (mo < 0 || mo > 11 || day < 1 || day > 31) continue
    let yy = x[3] ? (x[3].length === 2 ? 2000 + Number(x[3]) : Number(x[3])) : y
    if (!x[3] && iso(yy, mo, day) <= noteDate) yy = y + 1
    add(iso(yy, mo, Math.min(day, lastDay(yy, mo))))
  }
  if (!found.length) return null
  // A note can mention two dates ("lease is up in May, call mid March"): the earliest is when to call.
  return found.sort()[0]
}

// A short quote of the note for the card.
export function quote(text, n = 150) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s
}
