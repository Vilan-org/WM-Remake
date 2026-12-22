import { formatAgo, formatShortDate } from '@/lib/format'

// Présence d'un joueur (wm.presence, 2500, O8, V9) : servie à ses amis et aux membres de sa guilde, absente ailleurs ou s'il la masque.
// online : vu depuis moins de 10 min, décidé par le serveur.
export type Presence = { online?: boolean; last_seen_at?: string | null }

// « En ligne », « Vu il y a 2 h », « Vu hier », « Vu le 12 déc. » ; null sans présence servie (ou jamais vu).
export function seenText(p: Presence, now = Date.now()): string | null {
  if (p.online) return 'En ligne'
  if (!p.last_seen_at) return null
  const ago = formatAgo(p.last_seen_at, now)
  return ago === formatShortDate(p.last_seen_at) ? `Vu le ${ago}` : `Vu ${ago}`
}

// En ligne d'abord, puis les autres (M amis, messages : « en ligne d'abord »), chacun dans l'ordre reçu.
export function byPresence<T>(rows: T[], of: (row: T) => Presence): [online: T[], offline: T[]] {
  return [rows.filter((r) => of(r).online), rows.filter((r) => !of(r).online)]
}
