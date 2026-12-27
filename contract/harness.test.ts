import { once } from 'node:events'
import { createServer as createHttpServer } from 'node:http'
import { createServer, type AddressInfo, type Server } from 'node:net'
import { afterEach, expect, it, vi } from 'vitest'
import { assertFree, gateway, PUBLISHABLE_KEY, SECRET_KEY } from './harness.ts'
import { generateKeys } from './jwt.ts'

const listen = async (server: Server): Promise<number> => {
  await once(server.listen(0, '127.0.0.1'), 'listening')
  return (server.address() as AddressInfo).port
}

afterEach(() => void vi.useRealTimers())

// Socket d'un run précédent (TIME_WAIT d'un client psql, jusqu'à 60 s) : assertFree attend que le port se libère au lieu d'échouer.
it('assertFree attend un port occupé qui se libère', async () => {
  const held = createServer()
  const port = await listen(held)
  setTimeout(() => held.close(), 300)
  await expect(assertFree(port)).resolves.toBeUndefined()
})

// PostgREST met 16 ms à vérifier un jeton qu'il n'a jamais vu : signé à chaque requête, le banc ne mesurerait que cela (M8, Task 5).
it('la passerelle garde le jeton de chaque clé, le refait avant son échéance, et laisse passer celui du joueur', async () => {
  const upstream = createHttpServer((req, res) => void res.end(req.headers.authorization))
  const server = gateway(generateKeys().privateJwk, [['/rest/v1', await listen(upstream)]])
  const url = `http://127.0.0.1:${await listen(server)}/rest/v1/cards`
  const sent = async (apikey: string, bearer = apikey) =>
    (await fetch(url, { headers: { apikey, authorization: `Bearer ${bearer}` } })).text()
  const claims = (authorization: string) =>
    JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()) as { role: string; exp: number }
  try {
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.now()
    const first = await sent(SECRET_KEY)
    expect(claims(first)).toMatchObject({ role: 'service_role', exp: Math.floor(start / 1000) + 3600 })
    expect(await sent(SECRET_KEY)).toBe(first)
    expect(claims(await sent(PUBLISHABLE_KEY)).role).toBe('anon')
    expect(await sent(PUBLISHABLE_KEY, 'jeton-du-joueur')).toBe('Bearer jeton-du-joueur')

    vi.setSystemTime(start + 54 * 60_000)
    expect(await sent(SECRET_KEY)).toBe(first)
    vi.setSystemTime(start + 56 * 60_000)
    const renewed = await sent(SECRET_KEY)
    expect(claims(renewed).exp).toBe(claims(first).exp + 56 * 60)
    expect(await sent(SECRET_KEY)).toBe(renewed)
  } finally {
    server.close()
    upstream.close()
  }
})
