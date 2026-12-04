// Printable Win the Day sheet: white page, same layout, gold accents.
// Opens in a new tab and brings up the print dialog, where "Save as PDF" downloads it.

const esc = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const fmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o)
const range = (a, b) => `${fmt(a, { month: 'short', day: 'numeric' })} – ${fmt(b, a.slice(5, 7) === b.slice(5, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

export function printSheet(data) {
  const sh = data.sheet
  const month = fmt(sh.month + '-01', { month: 'long', year: 'numeric' })
  const weeks = sh.weeks.map(w => `
    <div class="wk">
      <div class="wkh"><b>${range(w.start, w.end)}</b><span>${w.total >= sh.perWeek ? 'Friday earned' : w.total + ' / ' + sh.perWeek}</span></div>
      ${DAYS.map((d, di) => `<div class="day"><span>${d}</span><div class="bx">${[0, 1, 2].map(k => {
        const b = w.boxes[di * 3 + k]
        return `<i class="${b ? 'f' : ''}">${b ? esc(b.carried ? 'carried' : (b.name || '').split(' ')[0]) : ''}</i>`
      }).join('')}</div></div>`).join('')}
    </div>`).join('')
  const appts = sh.weeks.map(w => {
    const rows = [...w.appts]; while (rows.length < 4) rows.push(null)
    return `<div class="wk"><div class="wkh"><b>${range(w.start, w.end)}</b><span>${w.appts.length} set · ${w.appts.filter(a => a.met).length} met</span></div>
      ${rows.map(a => `<div class="ap"><em class="${a ? (a.met ? 'met' : 'set') : ''}"></em><span>${a ? esc(a.name) + (a.side ? ' · ' + a.side : '') : ''}</span></div>`).join('')}</div>`
  }).join('')
  const slots = (list, min) => {
    const rows = [...list]; while (rows.length < min) rows.push(null)
    return `<div class="slots">${rows.map(c => `<div class="slot ${c ? 'on' : ''}"><b>${c ? esc(c.name) : ''}</b><small>${c ? esc([c.side, c.source].filter(Boolean).join(' · ')) : ''}</small></div>`).join('')}</div>`
  }

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Win the Day · ${esc(data.agent)} · ${month}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&display=swap" rel="stylesheet">
<style>
@page{size:letter;margin:0.4in}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Montserrat,sans-serif;color:#0A0A0A;background:#fff;font-size:11px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #C9A84C;padding-bottom:10px;margin-bottom:14px}
.top h1{font-size:28px;letter-spacing:3px}
.top div{color:#4A4A4A;font-size:11px;text-align:right}
h2{font-size:11px;letter-spacing:.1em;text-align:center;margin:16px 0 8px}
.pill{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.pill b{background:#C9A84C;padding:5px 12px;border-radius:14px;font-size:10px;letter-spacing:.06em}
.grid{display:grid;grid-template-columns:repeat(${sh.weeks.length},1fr);gap:10px}
.wk{border-left:1px solid #ddd;padding-left:8px;display:flex;flex-direction:column;gap:4px}
.wkh{display:flex;justify-content:space-between;font-size:10px}.wkh span{color:#9a7a2e;font-weight:600}
.day span{font-size:9px;color:#666}
.bx{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}
.bx i{height:18px;border:1px solid #bbb;border-radius:4px;font-style:normal;font-size:7px;display:flex;align-items:center;justify-content:center;overflow:hidden;white-space:nowrap}
.bx i.f{background:#F3E8C8;border-color:#C9A84C}
.ap{display:flex;align-items:center;gap:6px}
.ap em{width:10px;height:10px;border-radius:50%;border:1px dashed #aaa;flex-shrink:0}
.ap em.set{border:2px solid #C9A84C}.ap em.met{background:#C9A84C;border:none}
.ap span{flex:1;border-bottom:1px solid #ccc;min-height:16px;font-size:10px;padding:2px 0}
.slots{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px}
.slot{border:1px dashed #aaa;border-radius:8px;min-height:40px;padding:6px 8px;display:flex;flex-direction:column;justify-content:center}
.slot.on{border:1.5px solid #C9A84C;background:#FBF6E8}
.slot small{color:#666;font-size:9px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:20px}
.foot{margin-top:14px;font-size:9px;color:#666}
</style></head><body>
<div class="top"><h1>WIN THE DAY</h1><div><b>${esc(data.agent)}</b><br>${month}${data.frozen ? ' · Saved' : ''}</div></div>
<div class="pill"><b>WIN THE DAY WITH NURTURES</b><span><strong style="color:#9a7a2e">${sh.counted}</strong> of ${sh.required} this month</span></div>
<div class="grid">${weeks}</div>
<h2>WIN THE WEEK WITH APPOINTMENTS SET</h2><div class="grid">${appts}</div>
<h2>WIN THE MONTH WITH CLIENTS TAKEN</h2>${slots(sh.taken, 4)}
<div class="two"><div><h2>UNDER CONTRACT CLIENTS</h2>${slots(sh.uc, 3)}</div><div><h2>CLOSED CLIENTS</h2>${slots(sh.closed, 2)}</div></div>
<div class="foot">Agentship · Printed ${new Date().toLocaleDateString('en-US')}</div>
<script>window.onload=function(){setTimeout(function(){window.print()},400)}</script>
</body></html>`

  const w = window.open('', '_blank')
  if (!w) { alert('Allow pop-ups for this site to download your sheet.'); return }
  w.document.open(); w.document.write(html); w.document.close()
}
