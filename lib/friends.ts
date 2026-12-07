// Ligne de /api/friends (friendships) : demandeur et destinataire en profils publics.
export type Friendship<P> = { status: string; requester_id: string; requester: P; addressee: P }

// Amis du joueur `uid` : l'autre côté de chaque amitié acceptée, dans l'ordre de la réponse (les demandes en attente sont écartées).
export function acceptedFriends<P>(rows: Friendship<P>[], uid: string): P[] {
  return rows.filter((f) => f.status === 'accepted').map((f) => (f.requester_id === uid ? f.addressee : f.requester))
}
