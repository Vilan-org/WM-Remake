import { expect, test } from 'vitest'
import { acceptedFriends, relationOf } from './friends'

test('acceptedFriends : l\'autre côté de chaque amitié acceptée, dans l\'ordre de la réponse ; demandes en attente écartées', () => {
  const p = (id: string) => ({ id, username: id })
  const rows = [
    { status: 'accepted', requester_id: 'me', requester: p('me'), addressee: p('a') },
    { status: 'pending', requester_id: 'b', requester: p('b'), addressee: p('me') },
    { status: 'accepted', requester_id: 'c', requester: p('c'), addressee: p('me') },
  ]
  expect(acceptedFriends(rows, 'me').map((f) => f.id)).toEqual(['a', 'c'])
})

test('relationOf : ami, demande reçue (de lui) ou envoyée (par moi), aucune ; l\'amitié trouvée de son côté seulement', () => {
  const p = (id: string) => ({ id })
  const rows = [
    { id: 'f1', status: 'accepted', requester_id: 'a', requester: p('a'), addressee: p('me') },
    { id: 'f2', status: 'pending', requester_id: 'b', requester: p('b'), addressee: p('me') },
    { id: 'f3', status: 'pending', requester_id: 'me', requester: p('me'), addressee: p('c') },
  ]
  expect(relationOf(rows, 'a', 'me')).toEqual({ kind: 'friend', f: rows[0] })
  expect(relationOf(rows, 'b', 'me')).toEqual({ kind: 'received', f: rows[1] })
  expect(relationOf(rows, 'c', 'me')).toEqual({ kind: 'sent', f: rows[2] })
  expect(relationOf(rows, 'd', 'me')).toEqual({ kind: 'none' })
})
