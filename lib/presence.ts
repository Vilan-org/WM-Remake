import { formatAgoIn } from '@/lib/format'

// Présence d'un joueur (wm.presence, 2500, O8, V9) : servie à ses amis et, quand son profil est public, aux membres de sa
// guilde (wm.presence_seen_by) ; absente ailleurs ou s'il la masque.
// online : vu depuis moins de 10 min, décidé par le serveur.
export type Presence = { online?: boolean; last_seen_at?: string | null }

// « En ligne », « Vu il y a 2 h », « Vu hier », « Vu le 12 déc. » ; null sans présence servie (ou jamais vu).
export function seenText(p: Presence, now = Date.now()): string | null {
  if (p.online) return 'En ligne'
  if (!p.last_seen_at) return null
  // shortcut: une horloge du client en retard de plus de 10 min lit « Vu à l'instant » un joueur hors ligne.
  return `Vu ${formatAgoIn(p.last_seen_at, now)}`
}

// En ligne d'abord, puis les autres (M amis, messages : « en ligne d'abord »), chacun dans l'ordre reçu.
export function byPresence<T>(rows: T[], of: (row: T) => Presence): [online: T[], offline: T[]] {
  return [rows.filter((r) => of(r).online), rows.filter((r) => !of(r).online)]
}
