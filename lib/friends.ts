// Profil public d'un joueur dans /api/friends (demandeur, destinataire) et sa recherche.
export type Player = { id: string; username: string; avatar_url: string | null }

// Ligne de /api/friends (friendships) : demandeur et destinataire en profils publics.
export type Friendship<P> = { status: string; requester_id: string; requester: P; addressee: P }

// L'autre côté de l'amitié `f` pour le joueur `uid`.
export const otherSide = <P>(f: Friendship<P>, uid: string): P => (f.requester_id === uid ? f.addressee : f.requester)

// Amis du joueur `uid` : l'autre côté de chaque amitié acceptée, dans l'ordre de la réponse (les demandes en attente sont écartées).
export function acceptedFriends<P>(rows: Friendship<P>[], uid: string): P[] {
  return rows.filter((f) => f.status === 'accepted').map((f) => otherSide(f, uid))
}
