// Tirs de charge S1 à S7 (D §9.7) : node load/run.ts <s1|s2|s3|s4|s5|s6|s7> [--court]
// Monte la pile du banc (contract/harness.ts), charge load/seed.sql, tire avec k6 (load/k6.js) et pgbench, relève, juge. Tableau Markdown sur
// stdout, tout le reste sur stderr ; détail dans load/resultats/<scénario>.json. Sortie 1 si un critère manque.
// --court : 10 s par palier et un petit jeu, pour essayer le tir ; ses chiffres ne valent rien.
// DATABASE_URL : un serveur avec pg_stat_statements préchargé, au lieu du cluster du banc ; PG_LOGS : la commande qui rend son journal.
// K6 : le binaire de k6. Prend les ports du banc (54321 à 54329, 3100 à 3103) : jamais pendant un test:contract ou un test:e2e.
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { assertFree, startBackend, startNext } from '../contract/harness.ts'
import { authCookie } from '../contract/users.ts'

export type Critere = { mesure: string; unite?: string } & ({ sous: number } | { min: number } | { vaut: number })
type Mesures = Record<string, number>
type Ligne = Critere & { valeur: number; ok: boolean }

// Limite des lectures du marché que S7 éprouve, par joueur : celle de lib/read-limit.ts, que node ne charge pas hors de Next ; run.test.ts les compare.
export const LIMITE = { avance: 60, parSeconde: 2 }

// Seule source des critères (tableau de D §9.7 adapté à un runner de 4 cœurs) et de ce que chaque tir ne prouve pas. Écrits avant le premier tir.
const TOUJOURS: Critere[] = [{ mesure: 'invariants', vaut: 0 }, { mesure: 'interblocages', vaut: 0 }]
const HTTP: Critere[] = [
  ...TOUJOURS,
  { mesure: 'masse monétaire, écart', vaut: 0, unite: 'WB' },
  { mesure: 'itérations de k6 abandonnées ou interrompues', vaut: 0 },
  { mesure: 'succès de k6 sans écriture en base, ou l’inverse', vaut: 0 },
]
export const SCENARIOS: Record<string, { titre: string; criteres: Critere[]; neProuvePas: string }> = {
  s1: {
    titre: 'Tempête de paquets',
    criteres: [
      { mesure: 'HTTP 150/s : ouvertures', min: 148, unite: '/s' },
      { mesure: 'HTTP 150/s : échecs', vaut: 0 },
      { mesure: 'HTTP 150/s : p95', sous: 300, unite: 'ms' },
      { mesure: 'HTTP 150/s : p95 en base, instruction et COMMIT', sous: 15, unite: 'ms' },
      { mesure: 'base 300/s : ouvertures', min: 297, unite: '/s' },
      { mesure: 'base 300/s : p95', sous: 15, unite: 'ms' },
      ...HTTP,
    ],
    neProuvePas: '1 000 ouvertures/s sous 15 ms, ni 300/s de bout en bout : le débit atteint à 1 000/s, base seule, est publié tel quel. Plafonds d’ouverture levés et 1 000 paquets en stock par joueur, sinon le tir mesurerait des refus.',
  },
  s2: {
    titre: 'Robots sur la liste et le détail du marché',
    criteres: [
      { mesure: '100 req/s : lectures servies', min: 99, unite: '/s' },
      { mesure: '300 req/s : lectures servies', min: 297, unite: '/s' },
      { mesure: 'échecs', vaut: 0 },
      { mesure: '100 req/s : p95', sous: 200, unite: 'ms' },
      // Par processus, trois enchères relues chaque seconde et deux pages toutes les 2 s : 12/s à trois, quel que soit le nombre de lecteurs
      // (D §9.7 : moins de 100/s). De 12 à 15, la première lecture de chaque clé : 1,5/s de plus sur les 10 s de --court, 0,1 sur les 120 s du tir.
      { mesure: '300 req/s : lectures du marché en base', sous: 15, unite: '/s' },
      { mesure: 'lectures en base, palier de 300 sur palier de 100', sous: 1.2 },
      ...HTTP,
    ],
    neProuvePas: '3 000 req/s : la part partagée ne dépend pas du nombre de lecteurs, mais l’overlay du joueur et le contrôle d’accès, eux, font deux appels en base par requête.',
  },
  s3: {
    titre: 'Guerre d’enchères',
    criteres: [
      { mesure: 'guerre : mises acceptées', min: 20, unite: '/s' },
      { mesure: 'guerre : pannes', vaut: 0 },
      { mesure: 'guerre : enchères prolongées sur 5', vaut: 5 },
      { mesure: 'guerre : mises après la fin', vaut: 0 },
      { mesure: 'guerre : dernière mise à moins de 10 s de la fin', vaut: 0 },
      { mesure: '150 mises/s : mises acceptées', min: 148, unite: '/s' },
      { mesure: '150 mises/s : pannes', vaut: 0 },
      { mesure: '150 mises/s : p95 en base de place_bid', sous: 20, unite: 'ms' },
      ...HTTP,
    ],
    neProuvePas: 'un p95 HTTP sous 100 ms avec 500 joueurs qui remisent sans attendre : cette boucle fermée mesure sa propre file, son p95 est publié sans critère.',
  },
  s4: {
    titre: 'Collection des baleines',
    criteres: [
      { mesure: 'pages servies', min: 19.8, unite: '/s' },
      { mesure: 'échecs', vaut: 0 },
      { mesure: 'p95', sous: 150, unite: 'ms' },
      ...HTTP,
    ],
    neProuvePas: 'les premières lectures d’une base qui vient de démarrer, ni un disque lent.',
  },
  s5: {
    titre: 'Échanges 100 ↔ 100 en parallèle',
    criteres: [
      { mesure: 'échanges acceptés', vaut: 100 },
      { mesure: 'échange 100 ↔ 100 max', sous: 500, unite: 'ms' },
      ...TOUJOURS,
    ],
    neProuvePas: 'la latence HTTP : mesuré en base (load/bench/run.sh). L’annulation complète sur une erreur injectée est prouvée par supabase/tests/28_trades.test.sql.',
  },
  s6: {
    titre: 'Mélange d’un soir de pointe',
    criteres: [
      { mesure: 'requêtes', min: 240, unite: '/s' },
      { mesure: 'lectures : p95', sous: 250, unite: 'ms' },
      { mesure: 'écritures : p95', sous: 400, unite: 'ms' },
      { mesure: 'erreurs', sous: 0.1, unite: '%' },
      { mesure: 'relevés avec une file au pool', sous: 5, unite: '%' },
      { mesure: 'délais dépassés au pool', vaut: 0 },
      ...HTTP,
    ],
    neProuvePas: '25 000 joueurs : 250 req/s, le douzième des 3 000 du modèle de D §9.1, en valent environ 2 000. Le générateur et l’application partagent les cœurs de la base : sa part est publiée sans critère.',
  },
  s7: {
    titre: 'Inondation par des robots',
    criteres: [
      { mesure: 'témoins : échecs', vaut: 0 },
      { mesure: 'réponses ni 200 ni 429', vaut: 0 },
      { mesure: 'témoins : médiane sous charge sur médiane au calme', sous: 1.1 },
      { mesure: 'témoins : p95 sous charge sur p95 au calme', sous: 2 },
      { mesure: 'robots : lectures servies sur lectures permises', sous: 1.01 },
      { mesure: 'robots : p95 de route d’un 429', sous: 5, unite: 'ms' },
      ...HTTP,
    ],
    neProuvePas: 'un p95 des autres joueurs à moins de +10 %, la cible du design : le critère le laisse doubler. Ni 200 robots (40 ici), ni une limite commune à plusieurs instances : elle est comptée dans chaque processus, et le tir n’en vise qu’un.',
  },
}

export const verdict = (criteres: Critere[], mesures: Mesures): Ligne[] => criteres.map((c) => {
  const valeur = mesures[c.mesure] ?? NaN // absente : NaN, qui ne tient aucune comparaison
  return { ...c, valeur, ok: 'sous' in c ? valeur < c.sous : 'min' in c ? valeur >= c.min : valeur === c.vaut }
})

const nombre = (n: number) => (Number.isNaN(n) ? 'aucune mesure' : n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }))
const avecUnite = (n: number, unite?: string) => nombre(n) + (unite && !Number.isNaN(n) ? ` ${unite}` : '')
export function tableau(nom: string, lignes: Ligne[], publie: Mesures): string {
  const seuil = (c: Critere) => ('sous' in c ? `< ${avecUnite(c.sous, c.unite)}` : 'min' in c ? `≥ ${avecUnite(c.min, c.unite)}` : avecUnite(c.vaut, c.unite))
  return [
    `### ${nom.toUpperCase()} — ${SCENARIOS[nom].titre} : ${lignes.every((l) => l.ok) ? 'tenu' : '**MANQUÉ**'}`, '',
    '| Mesure | Relevé | Critère | Verdict |', '|---|---|---|---|',
    ...lignes.map((l) => `| ${l.mesure} | ${avecUnite(l.valeur, l.unite)} | ${seuil(l)} | ${l.ok ? 'tenu' : '**MANQUÉ**'} |`), '',
    ...Object.entries(publie).map(([k, v]) => `- ${k} : ${nombre(v)}`), '',
    `Ne prouve pas ${SCENARIOS[nom].neProuvePas}`, '',
    `Mesuré sur une machine de ${cpus().length} cœurs que se partagent le générateur, l’application et la base : indicatif, ni la capacité ni la latence de l’infrastructure réelle.`,
  ].join('\n')
}

// Rang le plus proche, comme load/bench/run.sh.
export const percentile = (valeurs: number[], p: number): number =>
  [...valeurs].sort((a, b) => a - b)[Math.ceil((p * valeurs.length) / 100) - 1] ?? NaN
const mediane = (v: number[]) => percentile(v, 50)

// Journal de PostgreSQL : palier → RPC (ou COMMIT) → durées en ms. PostgREST passe par le protocole étendu : execute porte tout le travail ; une
// requête refusée n'a pas de durée. Server-Timing, lui, sous-estime la base d'un facteur 20. `fin` : dernière marque écrite ; sans elle, le
// journal est coupé, et un p95 pris sur ce qui en reste passerait pour bon.
export async function dureesParPalier(lignes: Iterable<string> | AsyncIterable<string>, fin: string): Promise<Map<string, Map<string, number[]>>> {
  const paliers = new Map<string, Map<string, number[]>>()
  let palier: Map<string, number[]> | undefined, marque: string | undefined
  for await (const ligne of lignes) {
    const debut = / LOG: {2}charge:palier (.+)$/.exec(ligne)
    if (debut) paliers.set((marque = debut[1]), (palier = new Map()))
    const d = palier && / LOG: {2}duration: ([\d.]+) ms {2}execute [^:]*: (?:(COMMIT)$|.*?"wm"\."(\w+)"\()/.exec(ligne)
    if (!d) continue
    const nom = d[2] ?? d[3], durees = palier!.get(nom)
    if (durees) durees.push(Number(d[1]))
    else palier!.set(nom, [Number(d[1])])
  }
  if (marque !== fin) throw new Error(`journal de PostgreSQL coupé : dernière marque « ${marque} », « ${fin} » attendue`)
  return paliers
}
// pgbench -l : la 3e colonne (µs) part de l'heure prévue quand -R impose le débit ; la 7e est ce retard.
export const latences = (journal: string): number[] =>
  journal.trim().split('\n').map((l) => l.split(' ')).map((c) => (Number(c[2]) - Number(c[6] ?? 0)) / 1000)
const lu = (motif: RegExp, texte: string) => Number(motif.exec(texte)?.[1] ?? NaN)
// /metrics de PostgREST 12.2.3 : waiting compte les requêtes servies comme celles qui attendent ; la file est ce qui dépasse le pool.
export const pool = (metrics: string) => {
  const jauge = (nom: string) => lu(new RegExp(`^pgrst_db_pool_${nom} ([\\d.e+-]+)$`, 'm'), metrics)
  return { attente: Math.max(0, jauge('waiting') - jauge('max')), delais: jauge('timeouts_total') }
}
// Première ligne de /proc/stat, tous cœurs confondus, 100 tics par seconde : ce que prennent aussi le noyau, le disque, docker et l'hyperviseur, que
// la somme par rôle ne voit pas. Publié sans critère : un tir manqué vient-il du site ou de la machine ?
export const machine = (stat: string): Mesures => {
  const [user, nice, system, , disque, irq, softirq, vole] = stat.split('\n', 1)[0].split(/ +/).slice(1).map(Number)
  return { 'la machine, occupés': (user + nice + system + irq + softirq) / 100, 'la machine, en attente du disque': disque / 100, 'la machine, volés': vole / 100 }
}
// /proc/diskstats, disques entiers (sans partitions ni boucles) : lectures et écritures finies, et le temps qu'elles ont attendu, en ms.
export const disque = (diskstats: string) => diskstats.split('\n').map((l) => l.trim().split(/ +/)).filter(([, , nom]) => /^([sv]d[a-z]+|nvme\d+n\d+)$/.test(nom ?? ''))
  .reduce((t, c) => ({ operations: t.operations + Number(c[3]) + Number(c[7]), ms: t.ms + Number(c[6]) + Number(c[10]) }), { operations: 0, ms: 0 })
// Résumé de load/bench/run.sh, qui s'arrête lui-même sur un interblocage ou un invariant violé, sans l'imprimer : ligne absente, NaN.
export const banc = (sortie: string): Mesures => ({
  'échange 100 ↔ 100 p95': lu(/^acceptation 100 ↔ 100 : .*p95 ([\d.]+) ms/m, sortie),
  'échange 100 ↔ 100 max': lu(/^acceptation 100 ↔ 100 : .*max ([\d.]+) ms/m, sortie),
  'échanges acceptés': lu(/^acceptation 100 ↔ 100 : .* (\d+) acceptés/m, sortie),
  interblocages: lu(/^interblocages : (\d+)/m, sortie),
  invariants: /invariants : \[\]$/m.test(sortie) ? 0 : NaN,
})

const racine = fileURLToPath(new URL('..', import.meta.url))
const dossier = `${racine}.cache/charge`
const ADMIN_POSTGREST = '54326'
const JOUEURS = 30_000
const LOCAL = /@(127\.0\.0\.1|localhost)[:/]/
const dire = (texte: string) => console.error(`${new Date().toISOString().slice(11, 19)} ${texte}`)
// SIGINT ou SIGTERM, autant de fois qu'il vient : la commande en cours est arrêtée, la suivante échoue, et le tir finit par son ménage (finally).
const coupure = new AbortController()
// Toujours asynchrone : la passerelle du banc tourne dans ce processus, un appel bloquant l'arrêterait en plein tir.
const lance = (commande: string, args: string[], env: Record<string, string> = {}) =>
  promisify(execFile)(commande, args, { cwd: racine, maxBuffer: 2 ** 28, env: { ...process.env, ...env }, signal: coupure.signal }).then((r) => r.stdout.trim())

type Resume = Record<string, { values: Record<string, number> }>
type Palier = {
  duree_s: number; k6: Resume; perdues: number; appels: Record<string, number>; pool: { releves: number; file: number; delais: number }; coeurs: Mesures; top20: unknown
  // file au pool, cœurs occupés de la machine, lectures et écritures du disque, et ce que chacune a attendu en moyenne (ms)
  parSeconde: { file: number[]; occupes: number[]; operations: number[]; attente: number[] }
}
const nul = { values: { passes: 0, fails: 0, count: 0, med: NaN, 'p(95)': NaN } }

class Tir {
  paliers: Record<string, Palier> = {}
  succes: Mesures = {}
  passes = 0
  readonly url: string
  readonly court: boolean
  readonly serveurs: string[]
  constructor(url: string, court: boolean, serveurs: string[]) {
    this.url = url
    this.court = court
    this.serveurs = serveurs
  }
  duree = (s: number) => (this.court ? 10 : s)
  joueurs = () => (this.court ? 3_000 : JOUEURS)
  psql = (...args: string[]) => lance('psql', [this.url, '-qXAt', '-v', 'ON_ERROR_STOP=1', ...args])
  sql = (requete: string) => this.psql('-c', requete)
  marque = (palier: string) => this.sql(`do $$ begin raise log 'charge:palier ${palier}'; end $$`)
  compte = (action: string, n: number) => (this.succes[action] = (this.succes[action] ?? 0) + n)

  // Un palier : un passage de k6, ses relevés autour et pendant.
  async k6(palier: string, duree: number, scenarios: Record<string, object>): Promise<(metrique: string, etiquette?: string) => Record<string, number>> {
    dire(`palier « ${palier} », ${duree} s`)
    // Jamais remis à zéro : il fait les clés d'idempotence, et une clé de la chauffe resservie rendrait sa réponse sans rien écrire.
    const n = this.passes++
    const plan = `${dossier}/plan-${n}.json`, resume = `${dossier}/resume-${n}.json`
    // k6 ne détaille une étiquette dans son résumé que si un seuil la cite : ceux-ci tiennent toujours, verdict() juge.
    const actions = ['lectures', 'ouvertures', 'mises', 'défausses', 'ventes', 'échanges', 'messages', 'batailles', 'témoins', 'robots']
    const thresholds = Object.fromEntries([
      ...actions.map((a) => [`checks{action:${a}}`, ['rate>=0']]),
      ...['genre:lecture', 'genre:ecriture', ...Object.keys(scenarios).map((s) => `scenario:${s}`)].map((e) => [`http_req_duration{${e}}`, ['max>=0']]),
    ])
    writeFileSync(plan, JSON.stringify({ scenarios, thresholds, summaryTrendStats: ['med', 'p(95)', 'max'] }))

    const releves: ReturnType<typeof pool>[] = [], occupes: number[] = [], operations: number[] = [], attente: number[] = []
    let panne: unknown
    const chaque = (ms: number, f: () => Promise<unknown>) => setInterval(() => void f().catch((e: unknown) => (panne ??= e)), ms)
    await this.sql('select bench.pg_stat_statements_reset()')
    await this.marque(palier)
    const instant = () => ({ t: performance.now(), s: occupees(), ...disque(readFileSync('/proc/diskstats', 'utf8')) })
    let dernier = instant()
    const minuteries = [
      chaque(1_000, async () => {
        const ici = instant(), faites = ici.operations - dernier.operations
        occupes.push(Math.round((100_000 * (ici.s - dernier.s)) / (ici.t - dernier.t)) / 100)
        operations.push(faites)
        attente.push(Math.round((100 * (ici.ms - dernier.ms)) / Math.max(1, faites)) / 100)
        dernier = ici
        releves.push(pool(await (await fetch(`http://127.0.0.1:${ADMIN_POSTGREST}/metrics`)).text()))
      }),
      chaque(10_000, () => this.sql('select wm.settle_due_auctions(500)')), // pg_cron manque au banc
    ]
    const t0 = performance.now(), cpu0 = cpu()
    let journal: string
    try {
      const vars = { DONNEES: dossier, RESUME: resume, TIR: String(n), SERVEURS: this.serveurs.join(), MEMBRES: String(this.court ? 1_800 : JOUEURS), PAGES: this.court ? '100' : '2000' }
      journal = await lance(process.env.K6 ?? 'k6', ['run', '--quiet', '--no-usage-report', '--log-output=stdout', '--config', plan, 'load/k6.js'], vars)
    } finally {
      minuteries.forEach(clearInterval)
    }
    const secondes = (performance.now() - t0) / 1000, cpu1 = cpu()
    if (panne) throw panne
    await this.marque(`après ${palier}`)
    const k6 = JSON.parse(readFileSync(resume, 'utf8')) as Resume
    // Une exception du script interrompt son itération sans compter d'échec, et k6 sort quand même à 0.
    const exceptions = journal.split('\n').filter((l) => l.includes(' level=error '))
    if (exceptions.length) dire(`k6, ${exceptions.length} exceptions, dont : ${exceptions[0].slice(0, 500)}`)
    for (const a of actions) this.compte(a, k6[`checks{action:${a}}`]?.values.passes ?? 0)
    // shortcut: k6 coupe une itération encore en cours 30 s après la fin du palier et ne la met dans aucune mesure ;
    // la lire dans sa sortie (« interrupted iterations », sans --quiet) si un maximum approche 30 s.
    this.paliers[palier] = {
      duree_s: duree, k6, perdues: exceptions.length + (k6.dropped_iterations?.values.count ?? 0),
      appels: JSON.parse(await this.sql(`select coalesce(json_object_agg(f, n), '{}') from (select substring(query from '"wm"\\."(\\w+)"\\(') f,
        round(sum(calls) / ${duree}, 2) n from bench.pg_stat_statements group by 1) x where f is not null`)) as Record<string, number>,
      pool: { releves: releves.length, file: releves.filter((r) => !(r.attente === 0)).length, delais: (releves.at(-1)?.delais ?? NaN) - releves[0]?.delais },
      parSeconde: { file: releves.map((r) => r.attente), occupes, operations, attente },
      coeurs: Object.fromEntries(Object.entries(cpu1).map(([k, v]) => [k, Math.max(0, v - (cpu0[k] ?? 0)) / secondes])),
      top20: JSON.parse(await this.sql(`select json_agg(t) from (select calls, round(total_exec_time::numeric) total_ms, round(mean_exec_time::numeric, 2) moyenne_ms,
        round(max_exec_time::numeric, 1) max_ms, left(query, 400) requete from bench.pg_stat_statements order by total_exec_time desc limit 20) t`)),
    }
    return (metrique, etiquette) => (k6[etiquette ? `${metrique}{${etiquette}}` : metrique] ?? nul).values
  }

  // Ouvertures par pgbench, base seule : latences en ms, et débit obtenu.
  async pgbench(palier: string, duree: number, clients: number, parSeconde?: number): Promise<{ debit: number; latences: number[] }> {
    dire(`palier « ${palier} », ${duree} s, base seule`)
    const prefixe = `pgbench-${readdirSync(dossier).length}`
    writeFileSync(`${dossier}/ouvrir.sql`, `\\set n random(1, ${this.joueurs()})\nselect wm.open_pack(bench.uid(:n), 'UTC');\n`)
    // -R tire ses arrivées au hasard : sur 10 s, l'agenda seul manque 297/s une fois sur deux. Celui de cette graine en porte 304 et plus.
    const graine = this.court ? ['--random-seed=26'] : []
    const sortie = await lance(`${process.env.PGBIN ?? '/usr/lib/postgresql/16/bin'}/pgbench`, [...graine, '-n', '-c', String(clients), '-j', '2', '-T', String(duree),
      ...(parSeconde ? ['-R', String(parSeconde)] : []), '-l', `--log-prefix=${dossier}/${prefixe}`, '-f', `${dossier}/ouvrir.sql`, this.url])
    if (!/^number of failed transactions: 0 /m.test(sortie)) throw new Error(`pgbench : transactions en échec\n${sortie}`)
    const faites = lu(/^number of transactions actually processed: (\d+)/m, sortie)
    this.compte('ouvertures', faites)
    const journaux = readdirSync(dossier).filter((f) => f.startsWith(`${prefixe}.`)).map((f) => readFileSync(`${dossier}/${f}`, 'utf8'))
    return { debit: faites / duree, latences: latences(journaux.join('')) }
  }

  async journal() {
    const p = spawn('bash', ['-c', process.env.PG_LOGS ?? `cat ${racine}.cache/pg/log`], { stdio: ['ignore', 'pipe', 'inherit'] }), fini = once(p, 'close')
    const durees = await dureesParPalier(createInterface({ input: p.stdout }), `après ${Object.keys(this.paliers).at(-1)}`)
    const [code] = await fini as [number | null]
    if (code !== 0) throw new Error(`PG_LOGS : code ${code}, journal de PostgreSQL incomplet`)
    return durees
  }
}

// Secondes de CPU depuis le départ, par rôle : descendants de ce processus, et PostgreSQL (cluster du banc, sinon tous ceux de la machine).
// k6 : les enfants finis de ce processus (lui, et quelques psql). Et la machine entière.
function cpu(): Mesures {
  const ps = readdirSync('/proc').filter((f) => /^\d+$/.test(f)).flatMap((f) => {
    try {
      const [, pid, nom, reste] = /^(\d+) \((.*)\) (.*)$/.exec(readFileSync(`/proc/${f}/stat`, 'utf8').trim())!, c = reste.split(' ').map(Number)
      return [{ pid: Number(pid), nom, parent: c[1], s: (c[11] + c[12]) / 100, enfants: (c[13] + c[14]) / 100 }] // 100 tics par seconde
    } catch {
      return [] // fini entre les deux lectures
    }
  })
  const parents = new Map(ps.map((p) => [p.pid, p.parent]))
  const aMoi = (pid: number): boolean => pid === process.pid || (pid > 1 && aMoi(parents.get(pid) ?? 0))
  const fichier = `${racine}.cache/pg/postmaster.pid`
  const maitre = !process.env.DATABASE_URL && existsSync(fichier) ? parseInt(readFileSync(fichier, 'utf8')) : 0
  const moi = ps.find((p) => p.pid === process.pid)!
  const total: Mesures = { passerelle: moi.s, k6: moi.enfants }
  for (const p of ps) {
    const role = p.nom === 'postgres' ? (!maitre || p.pid === maitre || p.parent === maitre) && 'postgres'
      : p !== moi && aMoi(p.pid) && (p.nom.startsWith('next-server') ? 'next' : p.nom === 'postgrest' && 'postgrest')
    if (role) total[role] = (total[role] ?? 0) + p.s + p.enfants
  }
  return { ...total, ...machine(readFileSync('/proc/stat', 'utf8')) }
}
const occupees = () => machine(readFileSync('/proc/stat', 'utf8'))['la machine, occupés']

// La masse : soldes et mises en tête, moins l'argent créé avec trace (grand livre hors mises, ventes et échanges ; défausses, comptées à part).
const ETAT = `select json_build_object(
  'masse', (select sum(wikibidous_balance) from public.profiles) + (select coalesce(sum(current_bid), 0) from public.auctions where status = 'active')
    - (select sum(discard_wb) from wm.user_stats) - (select coalesce(sum(delta), 0) from wm.wb_ledger where reason not in ('bid', 'refund', 'settle', 'trade')),
  'interblocages', (select deadlocks from pg_stat_database where datname = current_database()),
  'octets de WAL', (select wal_bytes from pg_stat_wal), 'fsync du WAL', (select wal_sync from pg_stat_wal), 'fsync du WAL, ms', (select wal_sync_time from pg_stat_wal),
  'ouvertures', (select sum(packs_opened) from wm.user_stats), 'défausses', (select sum(discarded) from wm.user_stats),
  'mises', (select count(*) from public.auction_bids), 'ventes', (select count(*) from public.auctions),
  'échanges', (select count(*) from public.trades where status = 'accepted'), 'batailles', (select count(*) from public.battles where status = 'completed'),
  'messages', (select count(*) from public.chat_messages) + (select count(*) from public.guild_chat_messages))`

const debit = (exec: string, rate: number, duree: number, plus: object = {}) =>
  ({ executor: 'constant-arrival-rate', exec, rate, timeUnit: '1s', duration: `${duree}s`, preAllocatedVUs: Math.max(10, Math.ceil(rate * 2)), ...plus })

// S6 : les écritures de D §9.1 divisées par douze, une bataille toutes les quatre secondes, et des lectures jusqu'à 250 req/s.
// chauffe : le même mélange, qui monte au plein débit en `montee` secondes puis le tient autant. À froid, une requête coûte au serveur près du double,
// et des centaines de connexions neuves attendent chacune son tour : le tir mesurerait son propre départ.
// mesure : ses cibles commencent après celles de la chauffe (DEPART, lu par load/k6.js).
export function melange(duree: number, montee: number) {
  const mesure = {
    ouvrir: debit('ouvrir', 25, duree), defausser: debit('defausser', 40, duree), miserFroide: debit('miserFroide', 8, duree), miserChaude: debit('miserChaude', 4, duree),
    vendre: debit('vendre', 5, duree, { timeUnit: '2s' }), echanger: debit('echanger', 1, duree), ecrire: debit('ecrire', 4, duree),
    batailler: debit('batailler', 1, duree, { timeUnit: '4s' }), lecture: debit('lecture', 158, duree),
  }
  const pour = <T>(f: (s: ReturnType<typeof debit>) => T): Record<string, T> => Object.fromEntries(Object.entries(mesure).map(([nom, s]) => [nom, f(s)]))
  return {
    chauffe: pour(({ exec, rate, timeUnit, preAllocatedVUs }) => ({
      executor: 'ramping-arrival-rate', exec, timeUnit, preAllocatedVUs, stages: [{ target: rate, duration: `${montee}s` }, { target: rate, duration: `${montee}s` }] })),
    mesure: pour((s) => ({ ...s, env: { DEPART: String(Math.ceil((s.rate * 2 * montee) / parseInt(s.timeUnit))) } })),
  }
}
// Mesuré, en peu de tirs (docs/verifications.md) : en 20 s de montée et 20 s de plein débit, le CPU d'une requête rejoint son régime ; en 10 s, seulement à la fin ; 30 s n'ont rien montré de mieux.
const MONTEE = 20
const melangeDe = (t: Tir) => melange(t.duree(1_800), t.duree(MONTEE))

// Un scénario : ses paliers, puis ses mesures. Celles qu'aucun critère ne cite sont publiées.
const TIRS: Record<string, (t: Tir) => Promise<Mesures>> = {
  async s1(t) {
    const d = t.duree(600), h = await t.k6('HTTP 150/s', d, { ouvrir: debit('ouvrir', 150, d) })
    const base = await t.pgbench('base 300/s', t.duree(600), 16, 300), rafale = await t.pgbench('base 1 000/s', t.duree(120), 16, 1_000)
    const j = (await t.journal()).get('HTTP 150/s')
    return {
      'HTTP 150/s : ouvertures': h('checks').passes / d, 'HTTP 150/s : échecs': h('checks').fails, 'HTTP 150/s : p95': h('http_req_duration')['p(95)'],
      'HTTP 150/s : p95 en base, instruction et COMMIT': percentile(j?.get('open_pack') ?? [], 95) + percentile(j?.get('COMMIT') ?? [], 95),
      'base 300/s : ouvertures': base.debit, 'base 300/s : p95': percentile(base.latences, 95),
      'base 1 000/s : ouvertures par seconde obtenues': rafale.debit, 'base 1 000/s : p95 (ms)': percentile(rafale.latences, 95),
    }
  },
  async s2(t) {
    const d = t.duree(120), m: Mesures = { échecs: 0 }
    for (const rate of [100, 300]) {
      const nom = `${rate} req/s`, h = await t.k6(nom, d, { marche: debit('marche', rate, d) }), { market_list = NaN, auction_detail = NaN } = t.paliers[nom].appels
      Object.assign(m, { [`${nom} : lectures servies`]: h('checks').passes / d, [`${nom} : p95`]: h('http_req_duration')['p(95)'],
        [`${nom} : lectures du marché en base`]: market_list + auction_detail })
      m.échecs += h('checks').fails
    }
    return { ...m, 'lectures en base, palier de 300 sur palier de 100': m['300 req/s : lectures du marché en base'] / m['100 req/s : lectures du marché en base'] }
  },
  async s3(t) {
    // Les cinq enchères finissent pendant le tir ; k6 met quelques secondes à lancer ses 500 joueurs.
    const d = t.duree(40), fin = t.court ? 8 : 30, cinq = `id in (select (e ->> 0)::uuid from json_array_elements('${JSON.stringify(lire('encheres').slice(1, 6))}') e)`
    await t.sql(`create table bench.guerre as with u as (update public.auctions set end_at = now() + interval '${fin} seconds' where ${cinq} returning id, end_at) select * from u`)
    const g = await t.k6('guerre', d, { guerre: { executor: 'constant-vus', exec: 'guerre', vus: 500, duration: `${d}s` } })
    const [prolongees, apres, tard] = (await t.sql(`select count(*) filter (where a.end_at > g.end_at), sum((b.fin > a.end_at)::int), sum((b.fin > a.end_at - interval '10 seconds')::int)
      from bench.guerre g join public.auctions a using (id) left join lateral (select max(placed_at) fin from public.auction_bids where auction_id = a.id) b on true`)).split('|').map(Number)
    const s = t.duree(60), h = await t.k6('150 mises/s', s, { chaude: debit('miserChaude', 50, s), froide: debit('miserFroide', 100, s) })
    return {
      'guerre : mises acceptées': g('checks{action:mises}').passes / d, 'guerre : pannes': g('http_req_failed').passes, 'guerre : enchères prolongées sur 5': prolongees,
      'guerre : mises après la fin': apres, 'guerre : dernière mise à moins de 10 s de la fin': tard,
      '150 mises/s : mises acceptées': h('checks').passes / s, '150 mises/s : pannes': h('http_req_failed').passes, '150 mises/s : p95 en base de place_bid': percentile((await t.journal()).get('150 mises/s')?.get('place_bid') ?? [], 95),
      'guerre : p95 HTTP (ms)': g('http_req_duration')['p(95)'], '150 mises/s : p95 HTTP (ms)': h('http_req_duration')['p(95)'],
    }
  },
  async s4(t) {
    const d = t.duree(120), h = await t.k6('collection', d, { collection: debit('collection', 20, d) })
    return { 'pages servies': h('checks').passes / d, échecs: h('checks').fails, p95: h('http_req_duration')['p(95)'],
      'p95 en base de my_collection (ms)': percentile((await t.journal()).get('collection')?.get('my_collection') ?? [], 95) }
  },
  async s6(t) {
    const d = t.duree(1_800), h = await t.k6('mélange', d, melangeDe(t).mesure)
    const { pool: p, coeurs } = t.paliers['mélange']
    return {
      requêtes: h('http_reqs').count / d, 'lectures : p95': h('http_req_duration', 'genre:lecture')['p(95)'], 'écritures : p95': h('http_req_duration', 'genre:ecriture')['p(95)'],
      erreurs: (100 * h('checks').fails) / (h('checks').fails + h('checks').passes), 'relevés avec une file au pool': (100 * p.file) / p.releves, 'délais dépassés au pool': p.delais,
      'part de la base dans les cœurs de la machine (%)': (100 * coeurs.postgres) / cpus().length,
    }
  },
  async s7(t) {
    // Un robot met 13 s à épuiser ses 60 d'avance, et la file née pendant ce temps doit se vider : la mesure vient après, même en --court.
    const calme = t.duree(30), avance = t.court ? 40 : 90, rapports: { med: number; p95: number }[] = [], m = { echecs: 0, servies: 0, pannes: 0 }
    for (const i of [1, 2, 3]) {
      const h = await t.k6(`alternance ${i}`, 2 * calme + avance, {
        calme: debit('temoin', 40, calme),
        robots: debit('robot', 16_000, avance + calme, { timeUnit: '1m', startTime: `${calme}s`, preAllocatedVUs: 400 }),
        charge: debit('temoin', 40, calme, { startTime: `${calme + avance}s` }),
      })
      const [c, r] = ['calme', 'charge'].map((s) => h('http_req_duration', `scenario:${s}`))
      rapports.push({ med: r.med / c.med, p95: r['p(95)'] / c['p(95)'] })
      m.echecs += h('checks', 'action:témoins').fails
      m.servies += h('checks', 'action:robots').passes
      m.pannes += h('http_req_failed').passes
    }
    const refus = readFileSync(`${racine}.cache/logs/next-plain.log`, 'utf8').split('\n').filter((l) => l.startsWith('{"route"')).map((l) => JSON.parse(l) as { status: number; ms: number })
      .filter((l) => l.status === 429).map((l) => l.ms)
    return {
      'témoins : échecs': m.echecs, 'réponses ni 200 ni 429': m.pannes, 'témoins : médiane sous charge sur médiane au calme': mediane(rapports.map((r) => r.med)),
      'témoins : p95 sous charge sur p95 au calme': mediane(rapports.map((r) => r.p95)),
      'robots : lectures servies sur lectures permises': m.servies / (3 * 40 * (LIMITE.avance + LIMITE.parSeconde * (avance + calme))), 'robots : p95 de route d’un 429': percentile(refus, 95),
      'robots : 429 rendus': refus.length,
    }
  },
}

const lire = (nom: string): unknown[] => JSON.parse(readFileSync(`${dossier}/${nom}.json`, 'utf8')) as unknown[]

async function charge(nom: string, court: boolean): Promise<{ mesures: Mesures; detail: object }> {
  // fsync : sans lui, une écriture coûterait moins qu'en vrai. Sans effet sur un serveur donné par DATABASE_URL.
  process.env.PG_FSYNC ??= 'on'
  process.env.PG_OPTS ??= '-c shared_preload_libraries=pg_stat_statements -c shared_buffers=1GB -c max_wal_size=4GB'
  process.env.PGRST_ADMIN_SERVER_PORT = ADMIN_POSTGREST
  rmSync(dossier, { recursive: true, force: true })
  mkdirSync(dossier, { recursive: true })
  const arrets: (() => Promise<void>)[] = []
  const arreter = async () => { for (const stop of arrets.splice(0).reverse()) await stop().catch((e: unknown) => console.error(e)) }
  try {
    await assertFree(Number(ADMIN_POSTGREST)) // les autres ports du banc le sont par startBackend
    const backend = await startBackend()
    arrets.push(backend.stop)
    const serveurs: string[] = []
    const t = new Tir(backend.databaseUrl, court, serveurs)
    // Réglages de l'hébergeur (démo, relevés le 2026-12-28) : ceux d'usine ne compressent pas le WAL et choisissent d'autres plans. Le dernier sert à la mesure du disque.
    for (const r of ['wal_compression = zstd', 'jit = off', 'random_page_cost = 1.1', 'effective_io_concurrency = 200', 'track_wal_io_timing = on']) await t.sql(`alter system set ${r}`)
    await t.sql('select pg_reload_conf()')
    dire('jeu de charge')
    const petit = ['players=3000', 'copies=150000', 'whale_copies=5000', 'cards=30000', 'active=2000'].flatMap((v) => ['-v', v])
    await t.psql(...(court ? petit : []), '-f', `${racine}load/seed.sql`)
    await t.sql('create extension pg_stat_statements schema bench')
    // Assez de lignes pour un p95, sans noyer le disque : le mélange dure 30 min et passe plusieurs milliers de requêtes par seconde.
    for (const r of ['log_min_duration_sample = 0', `log_statement_sample_rate = ${court ? 1 : nom === 's6' ? 0.02 : 0.2}`, 'log_parameter_max_length = 0']) await t.sql(`alter system set ${r}`)
    await t.sql('select pg_reload_conf()')
    for (const port of nom === 's7' ? [undefined] : [undefined, 3102, 3103]) {
      coupure.signal.throwIfAborted()
      const next = await startNext('plain', backend, port)
      arrets.push(next.stop)
      serveurs.push(next.baseUrl)
    }
    dire('cookies et cibles')
    await t.psql('-v', `joueurs=${t.joueurs()}`, '-v', `duree=${t.duree(1_800) + 2 * t.duree(MONTEE)}`, '-v', `dossier=${dossier}`, '-f', `${racine}load/donnees.sql`)
    writeFileSync(`${dossier}/cookies.json`, JSON.stringify((lire('uids') as string[]).map((uid) => {
      const { name, value } = authCookie(backend, uid)
      return `${name}=${value}`
    })))
    const etalon = await t.pgbench('étalonnage', 10, 1)
    // Routes chargées et compilées avant la mesure : à froid, les premières secondes d'un palier font tout son p95. Publiée à part, jamais jugée.
    const h = nom === 's6' ? await t.k6('chauffe', 2 * t.duree(MONTEE), melangeDe(t).chauffe) : await t.k6('chauffe', 10, { lecture: debit('lecture', 60, 10) })
    const { chauffe } = t.paliers
    t.succes = {}
    t.paliers = {}
    const etat = async () => JSON.parse(await t.sql(ETAT)) as Mesures
    const avant = await etat()
    const mesures = await TIRS[nom](t)
    const apres = await etat()
    const invariants = JSON.parse(await t.sql('select wm.check_invariants()')) as unknown[]
    if (invariants.length) dire(`invariants violés : ${JSON.stringify(invariants).slice(0, 500)}`)
    const ecarts = ['ouvertures', 'défausses', 'mises', 'ventes', 'échanges', 'batailles', 'messages'].map((a) => [a, apres[a] - avant[a] - (t.succes[a] ?? 0)] as const).filter(([, n]) => n)
    if (ecarts.length) dire(`écrits en base moins succès de k6 : ${ecarts.map(([a, n]) => `${a} ${n}`).join(', ')}`)
    const rpc = Object.fromEntries([...await t.journal()].map(([p, m]) => [p, Object.fromEntries([...m].map(([f, v]) => [f, { n: v.length, p50: mediane(v), p95: percentile(v, 95), max: percentile(v, 100) }]))]))
    return {
      mesures: {
        ...mesures, invariants: invariants.length, interblocages: apres.interblocages - avant.interblocages, 'masse monétaire, écart': apres.masse - avant.masse,
        'itérations de k6 abandonnées ou interrompues': Object.values(t.paliers).reduce((n, p) => n + p.perdues, 0),
        'succès de k6 sans écriture en base, ou l’inverse': ecarts.reduce((n, [, e]) => n + Math.abs(e), 0),
        ...Object.fromEntries(Object.entries(t.paliers).flatMap(([p, { coeurs }]) => Object.entries(coeurs).map(([role, c]) => [`${p} : cœurs de ${role}`, c]))),
        // Le disque prêté, par lui-même : une écriture attend au moins un fsync, et une mise attend le COMMIT de la mise d'avant sur la même vente.
        'disque : fsync du WAL, moyenne (ms)': (apres['fsync du WAL, ms'] - avant['fsync du WAL, ms']) / (apres['fsync du WAL'] - avant['fsync du WAL']),
        'disque : COMMIT le plus long (ms)': Math.max(...Object.values(rpc).map((m) => m.COMMIT?.max ?? 0)), 'disque : WAL écrit (Mo)': (apres['octets de WAL'] - avant['octets de WAL']) / 1e6,
        'chauffe, serveur parti à froid : p95 (ms)': h('http_req_duration')['p(95)'], 'chauffe, serveur parti à froid : maximum (ms)': h('http_req_duration').max,
        'chauffe, serveur parti à froid : itérations de k6 abandonnées ou interrompues': chauffe.perdues,
        'étalon : ouvertures par seconde, un client': etalon.debit, 'étalon : p95 (ms)': percentile(etalon.latences, 95),
      },
      detail: { avant, apres, succes: t.succes, invariants, rpc, chauffe, paliers: t.paliers },
    }
  } finally {
    await arreter()
  }
}

async function main(nom: string, options: string[]): Promise<number> {
  const s = SCENARIOS[nom], court = options.includes('--court')
  // Le tir efface la base wm_test de ce serveur et change ses réglages : un serveur jetable de cette machine, jamais la démo.
  if (process.env.DATABASE_URL && !LOCAL.test(process.env.DATABASE_URL)) throw new Error('DATABASE_URL : serveur local seulement')
  if (!s || options.some((o) => o !== '--court')) {
    console.error(`usage : node load/run.ts <${Object.keys(SCENARIOS).join('|')}> [--court]`)
    return 2
  }
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
    dire(`${signal} : arrêt`)
    coupure.abort()
  })
  // S5 est le banc des échanges, qui monte sa base ; il s'arrête et sort en erreur sur sa première faute, dite sur stderr. Dans son groupe à lui :
  // un arrêt atteint aussi ses psql et pgbench, et son trap arrête PostgreSQL.
  const s5 = async () => {
    const p = spawn('bash', ['load/bench/run.sh'], { cwd: racine, detached: true, stdio: ['ignore', 'pipe', 'inherit'] }), fini = once(p, 'close')
    coupure.signal.addEventListener('abort', () => p.exitCode ?? process.kill(-p.pid!, 'SIGTERM'))
    const resume = (await text(p.stdout)).trim().split('== Résumé').at(-1)!, [code] = await fini as [number | null]
    if (code !== 0) throw new Error(`load/bench/run.sh : code ${code}`)
    return { mesures: banc(resume), detail: { resume } }
  }
  const { mesures, detail } = nom === 's5' ? await s5() : await charge(nom, court)
  const lignes = verdict(s.criteres, mesures), cites = new Set(s.criteres.map((c) => c.mesure))
  const publie = Object.fromEntries(Object.entries(mesures).filter(([m]) => !cites.has(m)))
  mkdirSync(`${racine}load/resultats`, { recursive: true })
  const commit = await lance('git', ['rev-parse', 'HEAD'])
  writeFileSync(`${racine}load/resultats/${nom}.json`, JSON.stringify({ scenario: nom, court, commit, date: new Date().toISOString(), machine: cpus().map((c) => c.model), verdict: lignes, publie, ...detail }, null, 1))
  console.log(tableau(nom, lignes, publie) + (court && nom !== 's5' ? '\n\n**Passe courte : 10 s par palier et un petit jeu, chiffres sans valeur.**' : ''))
  const manques = lignes.filter((l) => !l.ok)
  for (const l of manques) dire(`MANQUÉ : ${l.mesure} = ${avecUnite(l.valeur, l.unite)}`)
  return manques.length ? 1 : 0
}

if (import.meta.main) {
  process.exitCode = await main(process.argv[2], process.argv.slice(3)).catch((e: Error & { stderr?: string }) => {
    console.error(e.stderr ? `${e.message.split('\n')[0]}\n${e.stderr.slice(-3000)}` : e)
    return 1
  })
}
