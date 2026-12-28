// Partie pure du tir de charge : ce qui se lit (journal de PostgreSQL, pgbench, /metrics, résumé de run.sh) et ce qui se juge.
import { describe, expect, it, vi } from 'vitest'
import { banc, disque, dureesParPalier, latences, LIMITE, machine, melange, percentile, pool, SCENARIOS, tableau, verdict } from './run.ts'

vi.mock('server-only', () => ({})) // lib/route.ts charge le client admin
const { readLimited } = await import('@/lib/read-limit')

// Lignes d'un vrai journal (PostgreSQL 16, PostgREST 12.2.3, log_parameter_max_length = 0), requêtes raccourcies.
const JOURNAL = `2026-12-27 22:33:20.001 UTC [20600] LOG:  duration: 99.000 ms  execute 9: WITH pgrst_source AS (SELECT "wm"."open_pack"("p_uid" := x))
2026-12-27 22:33:24.517 UTC [20619] LOG:  charge:palier http
2026-12-27 22:33:24.517 UTC [20619] CONTEXT:  PL/pgSQL function inline_code_block line 1 at RAISE
2026-12-27 22:33:24.517 UTC [20619] STATEMENT:  do $$ begin raise log 'charge:palier http'; end $$
2026-12-27 22:33:24.517 UTC [20619] LOG:  duration: 0.658 ms  statement: do $$ begin raise log 'charge:palier http'; end $$
2026-12-27 22:33:24.606 UTC [20608] LOG:  duration: 0.015 ms  execute 0: BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY
2026-12-27 22:33:24.607 UTC [20608] LOG:  duration: 0.316 ms  parse 14: WITH pgrst_source AS (LATERAL (SELECT "wm"."market_list"("p_page" := pgrst_body."p_page") pgrst_scalar) pgrst_call)
2026-12-27 22:33:24.607 UTC [20608] LOG:  duration: 0.144 ms  bind 14: WITH pgrst_source AS (LATERAL (SELECT "wm"."market_list"("p_page" := pgrst_body."p_page") pgrst_scalar) pgrst_call)
2026-12-27 22:33:24.616 UTC [20608] LOG:  duration: 8.155 ms  execute 14: WITH pgrst_source AS (LATERAL (SELECT "wm"."market_list"("p_page" := pgrst_body."p_page") pgrst_scalar) pgrst_call)
2026-12-27 22:33:24.616 UTC [20608] LOG:  duration: 0.014 ms  bind 2: COMMIT
2026-12-27 22:33:24.616 UTC [20608] LOG:  duration: 0.044 ms  execute 2: COMMIT
2026-12-27 22:33:24.631 UTC [20608] ERROR:  Enchère introuvable
\tPL/pgSQL function wm.place_bid(uuid,uuid,integer,text) line 19 at PERFORM
2026-12-27 22:33:24.631 UTC [20608] STATEMENT:  WITH pgrst_source AS (SELECT "wm"."place_bid"("p_uid" := pgrst_body."p_uid"))
2026-12-27 22:33:25.000 UTC [20619] LOG:  charge:palier entre deux
2026-12-27 22:33:25.616 UTC [20608] LOG:  duration: 3.000 ms  execute 14: WITH pgrst_source AS (LATERAL (SELECT "wm"."market_list"("p_page" := pgrst_body."p_page") pgrst_scalar) pgrst_call)`

// /metrics de PostgREST 12.2.3, commentaires compris.
const METRICS = `# HELP pgrst_db_pool_max Max pool connections
# TYPE pgrst_db_pool_max gauge
pgrst_db_pool_max 10.0
# TYPE pgrst_db_pool_waiting gauge
pgrst_db_pool_waiting 3.0
# TYPE pgrst_db_pool_available gauge
pgrst_db_pool_available 1.0
# TYPE pgrst_db_pool_timeouts_total counter
pgrst_db_pool_timeouts_total 2.0
`

describe('lecture des relevés', () => {
  it('percentile au rang le plus proche, NaN sans mesure', () => {
    const v = Array.from({ length: 100 }, (_, i) => 100 - i)
    expect([percentile(v, 50), percentile(v, 95), percentile(v, 100), percentile([7], 95)]).toEqual([50, 95, 100, 7])
    expect(percentile([], 95)).toBeNaN()
  })
  it('journal PostgreSQL : durée de chaque execute par RPC et par palier, sans parse, bind ni refus', async () => {
    const durees = await dureesParPalier(JOURNAL.split('\n'), 'entre deux')
    expect(Object.fromEntries(durees.get('http')!)).toEqual({ market_list: [8.155], COMMIT: [0.044] })
    expect(durees.get('entre deux')!.get('market_list')).toEqual([3])
    expect([...durees.keys()]).toEqual(['http', 'entre deux']) // rien d'avant le premier palier
  })
  it('journal PostgreSQL coupé avant sa dernière marque, ou vide : refusé, jamais jugé sur ce qui en reste', async () => {
    await expect(dureesParPalier(JOURNAL.split('\n').slice(0, -2), 'entre deux')).rejects.toThrow('dernière marque « http », « entre deux » attendue')
    await expect(dureesParPalier([], 'entre deux')).rejects.toThrow('journal de PostgreSQL coupé')
  })
  it('journal de pgbench : latence sans le retard sur l’heure prévue, en ms', () => {
    // client transaction latence script époque µs retard (pgbench -l -R), puis sans -R.
    expect(latences('0 199 12241 0 1175850568 995598 2241\n1 200 5000 0 1175850568 998079 0\n')).toEqual([10, 5])
    expect(latences('0 199 2241 0 1175850568 995598\n')).toEqual([2.241])
  })
  it('/metrics : file et délais du pool, refus d’une page sans eux', () => {
    // waiting compte aussi les requêtes servies : 3 en cours pour 10 connexions, personne n'attend.
    expect(pool(METRICS)).toEqual({ attente: 0, delais: 2 })
    expect(pool(METRICS.replace('waiting 3.0', 'waiting 15.0')).attente).toBe(5)
    expect(pool('').attente).toBeNaN()
  })
  it('/proc/stat : la machine entière, en secondes de cœur ; le repos ne compte pas, ni la ligne d’un seul cœur', () => {
    // user nice system idle iowait irq softirq steal guest guest_nice, en centièmes ; guest est déjà dans user.
    expect(machine('cpu  1000 20 300 9000 150 4 26 75 500 0\ncpu0 1 1 1 1 1 1 1 1 0 0\n'))
      .toEqual({ 'la machine, occupés': 13.5, 'la machine, en attente du disque': 1.5, 'la machine, volés': 0.75 })
  })
  it('/proc/diskstats : les disques entiers, ni leurs partitions ni les boucles', () => {
    expect(disque(`   7       0 loop0 9 0 9 9 9 0 9 9 0 9 9
   8       0 sda 100 5 800 40 300 60 9000 260 0 200 300 0 0 0 0 7 3
   8       1 sda1 90 5 700 39 300 60 9000 260 0 200 299 0 0 0 0 0 0
 259       0 nvme0n1 10 0 80 1 20 0 160 9 0 5 10
 259       1 nvme0n1p1 10 0 80 1 20 0 160 9 0 5 10
`)).toEqual({ operations: 430, ms: 310 })
  })
  it('résumé de load/bench/run.sh', () => {
    expect(banc(`== Résumé
acceptation 100 ↔ 100 : p50 98.0 ms, p95 118.3 ms, max 140.1 ms ; 100 acceptés, tps = 88.1 ; vitrines vidées, 100 lignes d'outbox
acceptation 10 ↔ 10 : p50 9.0 ms, p95 12.0 ms, max 14.1 ms ; 100 acceptés, tps = 700.1 ; vitrines vidées, 100 lignes d'outbox
interblocages : 0 ; invariants : []
`)).toEqual({ 'échange 100 ↔ 100 p95': 118.3, 'échange 100 ↔ 100 max': 140.1, 'échanges acceptés': 100, interblocages: 0, invariants: 0 })
    expect(Object.values(banc('bench : transactions en échec'))).toEqual([NaN, NaN, NaN, NaN, NaN])
  })
})

it('S7 juge la limite que l’application applique', () => {
  const admises = (now: number) => {
    let n = 0
    while (!readLimited('robot', '/api/marketplace/x', now)) n++
    return n
  }
  expect({ avance: admises(1e6), parSeconde: admises(1e6 + 10_000) / 10 }).toEqual(LIMITE)
})

describe('mélange de S6', () => {
  const { chauffe, mesure } = melange(1_800, 20)
  it('la mesure garde ses débits, sa durée et ses joueurs k6 : deux secondes de débit, 10 au moins', () => {
    const vu = Object.entries(mesure).map(([nom, s]) => [nom, s.executor, s.rate, s.timeUnit, s.duration, s.preAllocatedVUs])
    expect(vu).toEqual([
      ['ouvrir', 'constant-arrival-rate', 25, '1s', '1800s', 50], ['defausser', 'constant-arrival-rate', 40, '1s', '1800s', 80],
      ['miserFroide', 'constant-arrival-rate', 8, '1s', '1800s', 16], ['miserChaude', 'constant-arrival-rate', 4, '1s', '1800s', 10],
      ['vendre', 'constant-arrival-rate', 5, '2s', '1800s', 10], ['echanger', 'constant-arrival-rate', 1, '1s', '1800s', 10],
      ['ecrire', 'constant-arrival-rate', 4, '1s', '1800s', 10], ['batailler', 'constant-arrival-rate', 1, '4s', '1800s', 10],
      ['lecture', 'constant-arrival-rate', 158, '1s', '1800s', 316],
    ])
  })
  it('la chauffe monte au plein débit de chaque action, puis le tient', () => {
    expect(Object.keys(chauffe)).toEqual(Object.keys(mesure))
    for (const [nom, s] of Object.entries(chauffe)) {
      const { exec, rate, timeUnit, preAllocatedVUs } = mesure[nom]
      expect(s).toEqual({ executor: 'ramping-arrival-rate', exec, timeUnit, preAllocatedVUs, stages: [{ target: rate, duration: '20s' }, { target: rate, duration: '20s' }] })
    }
  })
  it('la mesure ne reprend aucune cible de la chauffe', () => {
    for (const { rate, timeUnit, env } of Object.values(mesure)) expect(Number(env.DEPART)).toBeGreaterThanOrEqual((rate * (20 / 2 + 20)) / parseInt(timeUnit))
  })
})

describe('verdict', () => {
  const criteres = [{ mesure: 'p95', sous: 300, unite: 'ms' }, { mesure: 'erreurs', vaut: 0 }, { mesure: 'débit', min: 100 }]
  it('vert quand tout tient', () => {
    expect(verdict(criteres, { p95: 299.9, erreurs: 0, 'débit': 100 }).map((l) => l.ok)).toEqual([true, true, true])
  })
  it('rouge au seuil manqué, et sur chaque sorte de seuil', () => {
    expect(verdict(criteres, { p95: 300, erreurs: 1, 'débit': 99 }).map((l) => l.ok)).toEqual([false, false, false])
    expect(verdict([{ mesure: 'masse', vaut: 0 }], { masse: -1 })[0].ok).toBe(false)
  })
  it('une mesure absente ou illisible n’est jamais verte', () => {
    expect(verdict(criteres, { p95: NaN }).map((l) => l.ok)).toEqual([false, false, false])
    expect(tableau('s1', verdict(criteres, {}), {})).toContain('| p95 | aucune mesure | < 300 ms | **MANQUÉ** |')
  })
  it('le tableau porte le verdict, les mesures publiées et ce que le tir ne prouve pas', () => {
    const texte = tableau('s1', verdict(criteres, { p95: 12.345, erreurs: 0, 'débit': 150 }), { 'cœurs postgres': 0.62 })
    expect(texte).toContain('| p95 | 12,35 ms | < 300 ms | tenu |')
    expect(texte).toContain('cœurs postgres : 0,62')
    expect(texte).toContain(SCENARIOS.s1.neProuvePas)
  })
  it('chaque scénario dit ce qu’il ne prouve pas et juge invariants et interblocages ; par HTTP, aussi la masse, les abandons et les écritures', () => {
    const http = ['masse monétaire, écart', 'itérations de k6 abandonnées ou interrompues', 'succès de k6 sans écriture en base, ou l’inverse']
    for (const [nom, s] of Object.entries(SCENARIOS)) {
      expect(s.neProuvePas.length).toBeGreaterThan(20)
      expect(s.criteres.map((c) => c.mesure)).toEqual(expect.arrayContaining(['invariants', 'interblocages', ...(nom === 's5' ? [] : http)]))
    }
  })
  it('S3 juge les pannes de ses deux paliers', () => {
    expect(SCENARIOS.s3.criteres).toEqual(expect.arrayContaining([{ mesure: 'guerre : pannes', vaut: 0 }, { mesure: '150 mises/s : pannes', vaut: 0 }]))
  })
})
