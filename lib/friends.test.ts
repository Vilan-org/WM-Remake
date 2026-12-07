import { expect, test } from 'vitest'
import { acceptedFriends } from './friends'

test('acceptedFriends : l\'autre côté de chaque amitié acceptée, dans l\'ordre de la réponse ; demandes en attente écartées', () => {
  const p = (id: string) => ({ id, username: id })
  const rows = [
    { status: 'accepted', requester_id: 'me', requester: p('me'), addressee: p('a') },
    { status: 'pending', requester_id: 'b', requester: p('b'), addressee: p('me') },
    { status: 'accepted', requester_id: 'c', requester: p('c'), addressee: p('me') },
  ]
  expect(acceptedFriends(rows, 'me').map((f) => f.id)).toEqual(['a', 'c'])
})
