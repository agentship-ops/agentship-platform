import { supabase } from '../../lib/supabase'

// Shared look for Win the Day screens, matching the rest of the platform.
export const GOLD = '#C9A84C'
export const RED = '#F08A8A'
export const GREEN = '#7CC98A'

export async function authHeader() {
  const { data: { session } } = await supabase.auth.getSession()
  return session ? { Authorization: `Bearer ${session.access_token}` } : {}
}

// Below target red ▼, exactly on gold ●, above green ▲. Always with the icon.
export function tone(value, target) {
  if (value < target) return { color: RED, icon: '▼' }
  if (value === target) return { color: GOLD, icon: '●' }
  return { color: GREEN, icon: '▲' }
}

const font = 'Montserrat, sans-serif'

export const s = {
  page: { padding: '28px 32px', maxWidth: 980, display: 'flex', flexDirection: 'column', gap: 16, fontFamily: font, color: '#FFFFFF' },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  h1: { fontSize: 22, fontWeight: 700, margin: 0, letterSpacing: '-0.3px' },
  sub: { fontSize: 12, color: '#A8A8A8', marginTop: 4 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 16, alignItems: 'start' },
  card: { background: '#1E1E1E', border: '0.5px solid #2a2a2a', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 },
  dashed: { border: '1px dashed #333', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 6 },
  banner: { display: 'flex', gap: 12, alignItems: 'center', background: 'rgba(201,168,76,0.08)', border: '1px solid rgba(201,168,76,0.35)', borderRadius: 12, padding: '14px 16px', fontSize: 14 },
  label: { fontSize: 10.5, fontWeight: 600, color: '#A8A8A8', textTransform: 'uppercase', letterSpacing: '0.9px' },
  hint: { fontSize: 12, color: '#8A8A8A', lineHeight: 1.5 },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid #2a2a2a' },
  goldBtn: { minHeight: 44, padding: '0 18px', borderRadius: 10, border: 'none', background: GOLD, color: '#0A0A0A', fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontFamily: font },
  goldBtnSm: { minHeight: 40, padding: '0 14px', borderRadius: 8, border: 'none', background: GOLD, color: '#0A0A0A', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: font },
  ghostBtn: { minHeight: 44, padding: '0 18px', borderRadius: 10, border: '1px solid #444', background: 'transparent', color: '#FFFFFF', fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontFamily: font },
  ghostBtnSm: { minHeight: 40, padding: '0 14px', borderRadius: 8, border: '1px solid #555', background: 'transparent', color: '#FFFFFF', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: font },
  emptyBox: { minHeight: 72, borderRadius: 10, border: '1.5px dashed #555', background: 'transparent', color: '#A8A8A8', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, fontSize: 12, cursor: 'pointer', fontFamily: font },
  loading: { padding: 32, color: '#8A8A8A', fontFamily: font, fontSize: 13 },
}
