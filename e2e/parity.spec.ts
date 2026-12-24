import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser, BrowserContext, TestInfo } from '@playwright/test'
import { routeKey } from '../lib/contract.ts'
import { allowedDiffs } from '../parity/allowed-diffs.ts'
import { capture, CONNECTEES, PUBLIQUES } from '../parity/compare.ts'
import { diffFormes } from '../parity/har-shape-diff.ts'
import { expect, giveCopies, makeCard, makeGuild, makePlayer, proposeTrade, rewriteJson, say, sellCopy, sql, test } from './fixtures'

// Répétition de parity/compare.ts : notre app contre elle-même. Elle prouve l'outil, pas la parité avec l'original.
test.setTimeout(180_000)

// Dossier temporaire propre au test : vide après une capture, le HAR et son dossier sont effacés. `browser` : lancé d'abord, Chromium
// range ses propres fichiers dans l'ancien.
let tmp = ''
const TMPDIR = process.env.TMPDIR
test.beforeEach(({ browser }, info) => {
  expect(browser.isConnected()).toBe(true)
  tmp = info.outputPath('tmp')
  mkdirSync(tmp, { recursive: true })
  process.env.TMPDIR = tmp
})
test.afterEach(() => {
  if (TMPDIR === undefined) delete process.env.TMPDIR
  else process.env.TMPDIR = TMPDIR
  expect(readdirSync(tmp, { recursive: true })).toEqual([])
})

// Fichier de session sans cookie.
const sessionVide = (info: TestInfo): string => {
  const session = info.outputPath('session.json')
  writeFileSync(session, JSON.stringify({ cookies: [], origins: [] }))
  return session
}

test('pages publiques, sans session : statut, adresse, titre et sélecteurs de R§6.8 ; 0 écart', async ({ browser, baseURL }) => {
  const visite = () => capture({ browser, base: baseURL!, chemins: PUBLIQUES, accord: false })
  const a = await visite()
  for (const chemin of PUBLIQUES) expect(a[routeKey('GET', chemin)].statuts, chemin).toEqual([200])
  expect(a['GET /'].corps).toContain('.wm-belt-card: présent')
  expect(a['GET /login'].corps).toEqual(['adresse: /login', 'titre: Connexion', '#email: présent', '#password: présent'])
  expect(a['GET /signup'].corps).toEqual(['adresse: /signup', 'titre: Inscription', ...['#signup-form', '#username', '#email', '#password'].map((s) => `${s}: présent`)])
  expect(a['GET /rules'].corps).toEqual(['adresse: /rules', 'titre: Règles de la communauté'])
  expect(diffFormes(a, await visite(), allowedDiffs)).toMatchObject({ ecarts: [], admis: [] })
})

test('session d\'un joueur qui a copies, enchère, échange, bataille, conversation et guilde : toutes les pages de R§2.2, 0 écart ; une clé retirée → un écart, sur sa route', async ({ browser, baseURL, context, login }, info) => {
  const me = await login({ balance: 1000, humanVerified: true })
  const ami = makePlayer()
  const carte = makeCard(`Zz parite e2e ${randomUUID().slice(-12)}`)
  let guilde = ''
  try {
    guilde = makeGuild(me, [ami])
    giveCopies(me, 'C', 3)
    sellCopy(me, carte)
    proposeTrade(ami, me, giveCopies(ami, 'PC'))
    sql(`select from wm.battle_create(:'a', :'b')`, { a: ami.uid, b: me.uid })
    say(ami, me, 'bonjour')
    const session = info.outputPath('session.json')
    await context.storageState({ path: session })

    const visite = (b: Browser, chemins = CONNECTEES) => capture({ browser: b, base: baseURL!, chemins, session, accord: false })
    const a = await visite(browser)
    // /pull mène à /pulls : contract/spec/gate.ts.
    for (const chemin of CONNECTEES) {
      const page = routeKey('GET', chemin)
      expect(a[page], chemin).toEqual({ statuts: [200], corps: [`adresse: ${chemin === '/pull' ? '/pulls' : page.slice(4)}`], erreurs: [] })
    }
    for (const route of ['GET /api/my-collection', 'GET /api/trades/{}', 'GET /api/marketplace/{}', 'GET /api/battles/{}', 'GET /api/profile/{}', 'GET /api/guilds', 'POST rest/v1/rpc/sync_profile_packs'])
      expect(a[route]?.statuts, route).toEqual([200])
    expect(a['GET /api/profile/{}'].corps, 'profil d\'un autre joueur que soi').toContain('$.friendship: object')
    // Lecture seule : la vérification des succès, envoyée par la coquille, n'atteint pas le serveur.
    expect(Object.keys(a).filter((route) => a[route].statuts.length && !/^GET |^POST rest\/v1\/rpc\//.test(route))).toEqual([])
    expect(a['POST /api/achievements/check']).toEqual({ statuts: [], corps: [], erreurs: [] })
    expect(sql(`select count(achievements_checked_at) from wm.user_state where user_id = :'u'`, { u: me.uid })).toBe('0')
    expect(JSON.stringify(a)).not.toMatch(new RegExp([me.uid, me.username, ami.username, 'Zz parite'].join('|')))

    // La même app, sans une clé de /api/my-collection.
    const altere = { newContext: async (o: Parameters<Browser['newContext']>[0]): Promise<BrowserContext> => {
      const c = await browser.newContext(o)
      await rewriteJson<{ pendingTradeCardIds?: unknown }>(c, '**/api/my-collection?*', (corps) => { delete corps.pendingTradeCardIds })
      return c
    } } as Browser
    expect(diffFormes(a, await visite(browser), allowedDiffs)).toMatchObject({ ecarts: [], admis: [] })
    expect(diffFormes(a, await visite(altere, ['/collection']), allowedDiffs)).toMatchObject({
      ecarts: ['GET /api/my-collection $.pendingTradeCardIds : absent de B (à relire : D-8)'], admis: [],
    })
  } finally {
    if (guilde) sql(`delete from public.guilds where id = :'id'`, { id: guilde })
    sql(`delete from auth.users where id in (:'a', :'b')`, { a: me.uid, b: ami.uid })
    sql(`delete from public.cards where id = :'id'`, { id: carte })
  }
})

test('session expirée : la capture s\'arrête au lieu de comparer deux fois /login', async ({ browser, baseURL }, info) => {
  await expect(capture({ browser, base: baseURL!, chemins: ['/collection'], session: sessionVide(info), accord: false })).rejects.toThrow('/collection renvoie à /login : session expirée')
})

// Page inventée : notre app n'écrit d'elle-même ni par rest/v1, ni sur l'adresse d'une page, ni par un service worker, ni en partant.
test('lecture seule : ce qu\'une page écrit en s\'ouvrant ou en partant n\'atteint pas le serveur ; ses lectures et ses deux rpc, si', async ({ browser }, info) => {
  const recues: string[] = []
  const site = createServer((req, res) => {
    recues.push(`${req.method} ${req.url}`)
    if (req.url === '/sw.js') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end(`fetch('/api/sw', { method: 'POST' })`)
    if (req.method !== 'GET' || !['/dms', '/friends'].includes(req.url!)) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{}')
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<script>
      navigator.serviceWorker.register('/sw.js')
      navigator.sendBeacon('/api/beacon')
      addEventListener('pagehide', () => navigator.sendBeacon('/api/pagehide'))
      document.addEventListener('visibilitychange', () => navigator.sendBeacon('/api/visibilitychange'))
      for (const [method, url] of [['PATCH', '/rest/v1/chat_messages?read=eq.false'], ['DELETE', '/rest/v1/tags'], ['POST', '/api/x'], ['POST', '/dms'], ['POST', '/rest/v1/rpc/autre'],
        ['HEAD', '/rest/v1/cards'], ['GET', '/api/chat'], ['POST', '/rest/v1/rpc/get_my_profile'], ['POST', '/rest/v1/rpc/sync_profile_packs']]) fetch(url, { method })
    </script>`)
  }).listen(0, '127.0.0.1')
  try {
    await once(site, 'listening')
    const base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
    const forme = await capture({ browser, base, chemins: ['/dms', '/friends'], session: sessionVide(info), accord: false })
    expect([...new Set(recues)].filter((r) => r !== 'GET /favicon.ico').sort()).toEqual([
      'GET /api/chat', 'GET /dms', 'GET /friends', 'GET /sw.js', 'HEAD /rest/v1/cards', 'POST /rest/v1/rpc/get_my_profile', 'POST /rest/v1/rpc/sync_profile_packs',
    ])
    // Tentées puis coupées, elles restent au rapport.
    for (const route of ['PATCH rest/v1/chat_messages', 'DELETE rest/v1/tags', 'POST /api/x', 'POST /api/sw', 'POST /api/beacon', 'POST rest/v1/rpc/autre'])
      expect(forme[route], route).toEqual({ statuts: [], corps: [], erreurs: [] })
  } finally {
    site.closeAllConnections()
    site.close()
  }
})
