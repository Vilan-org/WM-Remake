import {
  BookOpen, Castle, Gavel, Globe, Handshake, Medal, MessageCircle, Puzzle, Settings, Swords, Trophy, User, Users,
  type LucideIcon,
} from 'lucide-react'
import { formatInt } from '@/lib/format'
import type { ShopState } from '@/lib/shop'

export type NavEntry = { href: string; label: string; icon: LucideIcon; title: string }

// Entrées de la barre latérale d'origine (R§2.2), dans son ordre ; `title` = h1 de la page. La barre les range par familles (NAV_GROUPS).
export const NAV: readonly NavEntry[] = [
  { href: '/pulls', label: 'Paquets', icon: Puzzle, title: 'Paquets' },
  { href: '/collection', label: 'Collection', icon: BookOpen, title: 'Collection' },
  { href: '/trades', label: 'Échanges', icon: Handshake, title: 'Échanges' },
  { href: '/marketplace', label: 'Marché', icon: Gavel, title: 'Marché' },
  { href: '/profile', label: 'Profil', icon: User, title: 'Profil' },
  { href: '/global-collection', label: 'Toutes les cartes', icon: Globe, title: 'Collection Globale' },
  { href: '/guild', label: 'Guilde', icon: Castle, title: 'Guilde' },
  { href: '/friends', label: 'Amis', icon: Users, title: 'Amis' },
  { href: '/dms', label: 'Messages', icon: MessageCircle, title: 'Messages' },
  { href: '/battle', label: 'Bataille', icon: Swords, title: 'Bataille' },
  { href: '/achievements', label: 'Succès', icon: Trophy, title: 'Succès' },
  { href: '/leaderboard', label: 'Classement', icon: Medal, title: 'Classement' },
  { href: '/settings', label: 'Paramètres', icon: Settings, title: 'Paramètres' },
]

// Familles de la barre latérale, dans l'ordre de V1 (E1, E2) ; Profil et Paramètres sont au pied (SideFoot).
export const NAV_GROUPS: readonly { label: 'Jouer' | 'Échanger' | 'Progresser' | 'Communauté'; hrefs: readonly string[] }[] = [
  { label: 'Jouer', hrefs: ['/pulls', '/collection', '/battle'] },
  { label: 'Échanger', hrefs: ['/trades', '/marketplace', '/global-collection'] },
  { label: 'Progresser', hrefs: ['/achievements', '/leaderboard'] },
  { label: 'Communauté', hrefs: ['/friends', '/dms', '/guild'] },
]

// Barre basse : cinq onglets (E3) ; les six autres pages des familles sont dans le menu d'avatar (E4), Profil et Paramètres aussi.
export const MOBILE_NAV = ['/pulls', '/collection', '/battle', '/trades', '/marketplace'].map(navEntry)
export const MORE_NAV = ['/global-collection', '/achievements', '/leaderboard', '/friends', '/dms', '/guild'].map(navEntry)

// Compteurs de la coquille (E6, J12), lus dans la clé nav de l'état de la boutique (wm.nav_state). Les comptes sont bornés à 10 par le
// serveur : dès 10, « 9+ » à l'œil et « plus de 9 » à l'oreille (jamais un nombre faux) ; les paquets, nombre exact.
type Nav = ShopState['nav']
const s = (n: number) => (n > 1 ? 's' : '')
const many = (n: number) => (n >= 10 ? 'plus de 9' : formatInt(n))
export const NAV_COUNTS: Readonly<Partial<Record<string, { n: (nav: Nav) => number; label: (n: number) => string; gold?: true; exact?: true }>>> = {
  '/pulls': { n: (v) => v.packs.available, label: (n) => `${formatInt(n)} paquet${s(n)} disponible${s(n)}`, exact: true },
  '/collection': { n: (v) => v.counts.collection, label: (n) => `${many(n)} nouvelle${s(n)} carte${s(n)}` },
  '/battle': { n: (v) => v.counts.battle, label: (n) => `${many(n)} bataille${s(n)} où c'est à toi de jouer` },
  '/trades': { n: (v) => v.counts.trades, label: (n) => `${many(n)} offre${s(n)} reçue${s(n)} en attente` },
  '/achievements': { n: (v) => v.counts.achievements, label: (n) => `${many(n)} succès à réclamer`, gold: true },
  '/friends': { n: (v) => v.counts.friends, label: (n) => `${many(n)} demande${s(n)} d'ami reçue${s(n)}` },
  '/dms': { n: (v) => v.counts.dms, label: (n) => `${many(n)} message${s(n)} non lu${s(n)}` },
}

export function navEntry(href: string): NavEntry {
  const entry = NAV.find((e) => e.href === href)
  if (!entry) throw new Error(`Entrée de navigation inconnue : ${href}`)
  return entry
}
