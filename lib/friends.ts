import { formatAgoIn } from '@/lib/format'
import type { Presence } from '@/lib/presence'

// PRO et guilde d'un joueur montrés à ses pairs (wm.player_tags, 2480, O9), absents quand son profil leur est fermé : profil entier, amitiés,
// membres de guilde, classement des joueurs.
export type PlayerTags = { pro?: boolean; guild?: { id: string; name: string } | null }
// Profil public d'un joueur dans /api/friends (demandeur, destinataire, avec PlayerTags et, amitié acceptée, Presence) et sa recherche
// (sans).
export type Player = { id: string; username: string; avatar_url: string | null } & PlayerTags & Presence

// Ligne de /api/friends (friendships) : demandeur et destinataire en profils publics.
export type Friendship<P> = { status: string; requester_id: string; requester: P; addressee: P }

// L'autre côté de l'amitié `f` pour le joueur `uid`.
export const otherSide = <P>(f: Friendship<P>, uid: string): P => (f.requester_id === uid ? f.addressee : f.requester)

// Amis du joueur `uid` : l'autre côté de chaque amitié acceptée, dans l'ordre de la réponse (les demandes en attente sont écartées).
export function acceptedFriends<P>(rows: Friendship<P>[], uid: string): P[] {
  return rows.filter((f) => f.status === 'accepted').map((f) => otherSide(f, uid))
}

// Lien de `me` avec `peer` dans ses amitiés (recherche de /friends, fil de /dms) : l'amitié qui les lie, acceptée (friend), demande reçue
// de `peer` (received) ou envoyée par `me` (sent) ; aucune (none).
export type Relation<F> = { kind: 'friend' | 'received' | 'sent'; f: F } | { kind: 'none' }
export function relationOf<F extends Friendship<{ id: string }>>(rows: F[], peer: string, me: string): Relation<F> {
  const f = rows.find((r) => otherSide(r, me).id === peer)
  if (!f) return { kind: 'none' }
  return { kind: f.status === 'accepted' ? 'friend' : f.requester_id === peer ? 'received' : 'sent', f }
}
// Demande envoyée, datée (M amis--demandes, M profil) : /friends et le profil de son destinataire.
export const sentSince = (at: string): string => `Envoyée ${formatAgoIn(at)} · en attente de sa réponse`
// Statut de relation affiché (recherche de /friends, en-tête d'un fil) ; rien pour un ami.
export const RELATION_STATUS = { friend: null, received: 'Te demande en ami', sent: 'Demande envoyée', none: 'Pas encore ami' } as const

// Écritures d'amitié (/friends, profil, fil de /dms), à passer à toastWrite : intention (clé apiOnce), route, requête, toast du succès.
type FriendWrite = [intent: string, path: string, init: RequestInit, done: string]
export const friendAdd = (p: { id: string; username: string }): FriendWrite =>
  [`add:${p.id}`, '/api/friends', { method: 'POST', body: JSON.stringify({ addressee_id: p.id }) }, `Demande envoyée à ${p.username}.`]
export const friendAnswer = (id: string, action: 'accept' | 'decline', name: string): FriendWrite =>
  [`${action}:${id}`, `/api/friends/${id}`, { method: 'PATCH', body: JSON.stringify({ action }) },
    action === 'accept' ? `${name} fait maintenant partie de tes amis.` : 'Demande refusée.']
// Retrait d'un ami, ou d'une demande en attente par l'un ou l'autre (wm.friend_remove) : `done`, le toast, « Demande retirée. » par
// défaut (sa demande envoyée, retirée de /friends ou du profil).
export const friendRemove = (id: string, done = 'Demande retirée.'): FriendWrite => [`remove:${id}`, `/api/friends/${id}`, { method: 'DELETE' }, done]
