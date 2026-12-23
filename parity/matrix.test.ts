import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ORIGINAL, normalizeBrand } from '@/lib/brand'
import { recapCells } from '@/lib/contract'
import { allowedDiffs } from './allowed-diffs'
import { erreurs, lire, recapRows, render, routeRows } from './matrix'
import { type Ligne, proofs } from './proofs'

const recap = readFileSync('docs/rea-recap.md', 'utf8')
const cles = recapRows(recap)
const routes = routeRows(recap)
const de = (section: string) => cles.filter((c) => c.startsWith(section))

describe('clés du recap', () => {
  it('28 pages (R§2), 80 règles (R§5), 27 sélecteurs (R§6.8), toutes différentes', () => {
    expect([de('§2'), de('§5'), de('§6.8')].map((k) => k.length)).toEqual([28, 80, 27])
    expect(new Set(cles).size).toBe(135)
  })

  it('R§6.8 : « · » entre guillemets ne coupe pas, une clé par #id de la liste, les variantes « / » ensemble, sans les sources', () => {
    expect(de('§6.8')).toContain('§6.8 `span[title=<titre>]` (puces d\'échange « R · … »)')
    expect(de('§6.8')).toContain('§6.8 `#signup-otp-code`')
    expect(de('§6.8')).toContain('§6.8 `button[aria-label="Ajouter aux favoris"]` / `"Retirer des favoris"`')
    expect(de('§6.8').at(-1)).toBe('§6.8 `.wm-belt-card` (landing)')
  })
})

// Relevés de R§2 absents tels quels de notre code sans que l'écran diffère : textes écrits par morceaux, ou mots du recap lui-même.
const PAREILS = [
  'J\'accepte les Conditions d\'utilisation et les Règles de la communauté.', 'Prochain dans 8:27', 'Carte 1 / 5', 'Encore 4 cartes',
  'Nouvelle/New', '221', '← Précédent / Page 1 / 47 / Suivant →', '2 773 461 cartes au total', 'ami possède', 'De <pseudo>', '· Refusé',
  '· Accepté', '<pseudo> offre', 'SR · <titre tronqué ~20 car.>…', '3m 18s', 'Vendu par X',
]

describe('textes relevés', () => {
  // Notre code sans commentaires, ses espaces insécables lues comme des espaces.
  const code = ['app', 'components', 'lib'].flatMap((d) => readdirSync(d, { recursive: true }).map((f) => `${d}/${f}`))
    .filter((f) => /(?<!\.test)\.tsx?$/.test(f)).map(lire).join('\n')
    .replace(/\/\*[^]*?\*\/|(?<!:)\/\/.*/g, '').replaceAll('&apos;', '\'').replace(/\\u(00a0|202f)/g, ' ')
  const lignes = recap.split('\n').filter((l) => l.startsWith('| ')).map(recapCells)
  const pages = de('§2').map((cle) => lignes.find((c) => c[1] === cle.slice(5))!).filter((c) => c.at(-2) === 'conf.')
    .map((cells) => ({ page: cells[1].split('`')[1], releve: cells.join(' ').replace(/[*`]/g, '') }))
  const ecarts = (page: string) => allowedDiffs.filter((d) => d.route === page || d.ecart.includes(`\`${page}\``)).map((d) => d.ecart)

  // Cherché dans tout le code et non dans sa page : un texte changé sur sa page mais écrit ailleurs passe sans bruit.
  it('page « conf. » (R§2) : un texte relevé que nous avons changé est cité par un écart de cette page ; pour un « vous », ce mot suffit (D:696)', () => {
    expect(pages.length).toBe(15)
    const muets = pages.flatMap(({ page, releve }) => {
      const cite = (texte: string) => ecarts(page).some((e) => e.includes(/\bv(ous|otre)\b/i.test(texte) ? '« vous »' : `« ${texte} »`))
      // « Titre — marque » : le titre seul.
      return [...releve.matchAll(/« (.+?)(?: — \S+)? »/g)].map((m) => m[1])
        .filter((texte) => !code.includes(texte) && !PAREILS.includes(texte) && !cite(texte)).map((texte) => `${page} : « ${texte} »`)
    })
    expect(muets).toEqual([])
  })

  it.each([['/', 'concours'], ['/global-collection', 'gc_v11_']])('page %s : « %s », relevé et absent chez nous, est nommé par un écart', (page, mot) => {
    expect(pages.find((p) => p.page === page)?.releve).toContain(mot)
    expect(code).not.toContain(mot)
    expect(ecarts(page).join('\n')).toContain(mot)
  })
})

describe('contrôle', () => {
  const ok: Ligne = { cle: '§5.1 A', statut: 'ok', preuves: [{ fichier: 'a.test.sql', texte: 'cinq cartes' }] }
  const controle = (lignes: Ligne[], verifications = '') =>
    erreurs(['§5.1 A'], lignes, (f) => f === 'docs/verifications.md' ? verifications : f === 'a.test.sql' ? 'assert n = 5, \'cinq cartes\';' : '')

  it('la vraie matrice n\'a aucune erreur', () => {
    expect(erreurs(cles, proofs, lire)).toEqual([])
    expect(erreurs(routes.map((l) => l.cle), routes, lire)).toEqual([])
  })

  it('une ligne du recap sans entrée, une entrée sans ligne ou en double', () => {
    expect(controle([ok])).toEqual([])
    expect(controle([])).toEqual(['§5.1 A : aucune entrée dans parity/proofs.ts'])
    expect(controle([ok, { ...ok, cle: '§5.1 B' }])).toEqual(['§5.1 B : entrée en double ou absente du recap'])
    expect(controle([ok, ok])).toEqual(['§5.1 A : entrée en double ou absente du recap'])
  })

  it('une preuve dont le texte ou le fichier n\'existe plus', () => {
    expect(controle([{ ...ok, preuves: [{ fichier: 'a.test.sql', texte: 'six cartes' }] }])).toEqual(['§5.1 A : « six cartes » absent de a.test.sql'])
    expect(controle([{ ...ok, preuves: [{ fichier: 'b.test.sql', texte: 'cinq cartes' }] }])).toEqual(['§5.1 A : « cinq cartes » absent de b.test.sql'])
    expect(lire('parity/fichier-absent.ts')).toBe('')
  })

  it('« ok » sans preuve, ou un autre statut sans preuve ni note', () => {
    expect(controle([{ ...ok, preuves: [], note: 'x' }])).toEqual(['§5.1 A : « ok » sans preuve'])
    expect(controle([{ ...ok, statut: 'inféré', preuves: [] }])).toEqual(['§5.1 A : « inféré » sans preuve ni note'])
    expect(controle([{ ...ok, statut: 'inféré', preuves: [], note: 'inconnue' }])).toEqual([])
  })

  it('« comparé à l\'original » sans mesure de cette ligne dans docs/verifications.md', () => {
    const compare: Ligne = { ...ok, statut: 'comparé à l\'original' }
    const faute = ['§5.1 A : aucune mesure « comparé à l\'original » dans docs/verifications.md']
    expect(controle([compare])).toEqual(faute)
    expect(controle([compare], '| §5.1 B | comparé à l\'original |')).toEqual(faute)
    expect(controle([compare], '| §5.1 A | comparé à l\'original | 2027-01-04 |')).toEqual([])
  })
})

describe('routes', () => {
  it('90 routes et 4 chemins GoTrue, chacun prouvé par un cas de contrat qui n\'est pas le refus sans session', () => {
    expect(routes.length).toBe(94)
    expect(routes.filter((l) => l.preuves.length !== 1 || l.preuves[0].texte.startsWith('sans session')).map((l) => l.cle)).toEqual([])
  })

  it('« conf. » → ok, « prob. » et tout R§3.7 à R§3.10 → inféré', () => {
    const statut = (route: string) => routes.find((l) => l.cle.endsWith(` \`${route}\``))?.statut
    expect(['GET /api/wikibidous', 'GET /api/packs/pro-daily', 'GET /api/friends', 'GET /api/battles'].map(statut)).toEqual(['ok', 'inféré', 'inféré', 'inféré'])
    expect(routes.filter((l) => /^§3\.([789]|10) /.test(l.cle) && l.statut !== 'inféré')).toEqual([])
    expect(routes.filter((l) => l.cle.startsWith('§3.11 ')).map((l) => l.statut)).toEqual(['ok', 'ok', 'ok', 'ok'])
  })
})

describe('rendu', () => {
  const ligne = (cle: string, statut: Ligne['statut']): Ligne => ({ cle, statut, preuves: [{ fichier: 'a.ts', texte: 'a | b' }] })

  it('en-tête calculé, sans GoTrue ni les autres sections ; une barre verticale ne coupe pas la cellule', () => {
    const md = render([ligne('§2.1 `/`', 'ok'), ligne('§3.1 `GET /a`', 'ok'), ligne('§3.1 `GET /b`', 'ok'), ligne('§3.7 `GET /c`', 'inféré'),
      ligne('§3.2 `GET /d`', 'comparé à l\'original'), ligne('§3.11 `POST /e`', 'ok')])
    expect(md).toContain('\nRoutes : 2 conformes à une forme observée · 1 inférées · 1 comparée à l\'original\n')
    expect(md).toContain(`\nÉcarts admis : ${allowedDiffs.length} (parity/allowed-diffs.ts)\n`)
    expect(md).toContain('un test sauté compterait comme preuve')
    expect(md).toContain('le message affiché quand l\'assertion échoue : il nomme alors le cas vérifié\n(« 30 s restantes »), ou dit le contraire')
    expect(md).toContain('| §2.1 `/` | ok | a.ts : `a \\| b` |  |')
  })

  it('une ligne de tableau par élément, sans la marque d\'origine', () => {
    const md = render([...proofs, ...routes])
    expect(md.split('\n').filter((l) => l.startsWith('| §')).length).toBe(229)
    expect(normalizeBrand(md)).not.toContain(ORIGINAL)
  })
})
