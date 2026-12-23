// `node parity/matrix.ts` écrit docs/parity.md ; `--check` sort en 1 s'il diffère, sans l'écrire (D§11.6). Imports relatifs en .ts, aucun alias @/.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { specs } from '../contract/spec/index.ts'
import { parseRecapRoutes, recapCells, routeKey } from '../lib/contract.ts'
import { allowedDiffs } from './allowed-diffs.ts'
import { type Ligne, proofs } from './proofs.ts'

const racine = new URL('../', import.meta.url)
const MESURES = 'docs/verifications.md'
const MATRICE = 'docs/parity.md'
const COMPARE = 'comparé à l\'original'

// Texte d'un fichier du dépôt, chaînes TypeScript recollées et sans échappement : un nom de test s'y lit tel que son rapport l'affiche.
export function lire(fichier: string): string {
  const url = new URL(fichier, racine)
  return existsSync(url) ? readFileSync(url, 'utf8').replace(/'\s*\+\s*'/g, '').replaceAll('\\\'', '\'') : ''
}

// Lignes de données des tableaux dont la section (« §2.1 ») passe le motif.
function rows(md: string, motif: RegExp): Array<{ section: string; cells: string[] }> {
  const found: Array<{ section: string; cells: string[] }> = []
  let section = ''
  let data = false
  for (const line of md.split(/\r?\n/)) {
    if (/^##+ /.test(line)) section = `§${line.split(' ')[1]}`
    if (!line.startsWith('|')) data = false
    else if (line.startsWith('|---')) data = true
    else if (data && motif.test(section)) found.push({ section, cells: recapCells(line) })
  }
  return found
}

// Clés tenues dans parity/proofs.ts : pages (R§2), règles (R§5), sélecteurs (R§6.8), au texte du recap.
export function recapRows(md: string): string[] {
  const selecteurs = md.match(/^### 6\.8 .*\n+(.*?)\. Sources : /m)?.[1] ?? ''
  return [
    ...rows(md, /^§[25]\.\d$/).map(({ section, cells }) => `${section} ${cells[1]}`),
    // « · » entre guillemets ne sépare pas ; une liste de #id donne une clé par id.
    ...selecteurs.split(/ · (?![^«]*»)/).flatMap((s) => (s.startsWith('`#') ? s.split(', ') : [s])).map((s) => `§6.8 ${s}`),
  ]
}

// R§3, sans entrée à la main. Preuve : le premier cas de contrat qui n'est pas le refus sans session, qui ne montre rien de la forme observée.
// Rien de R§3.7 à R§3.10 n'a été capturé en session (C34) : inféré, même « conf. ».
// Aucune route n'est encore « comparé à l'original » : la première mesure consignée devra donner ce statut ici.
export function routeRows(md: string): Ligne[] {
  const parCle = new Map(specs.map((s) => [routeKey(s.method, s.path), s]))
  const sources = readdirSync(new URL('contract/spec/', racine)).map((f) => `contract/spec/${f}`).map((f) => [f, lire(f)])
  const ligne = (cle: string, route: string, note?: string): Ligne => {
    const spec = parCle.get(route)
    const texte = spec?.cases.find((c) => !c.name.startsWith('sans session'))?.name
    const fichier = texte && sources.find(([, source]) => source.includes(texte))?.[0]
    const statut = spec?.confidence === 'conf.' && !/^§3\.([789]|10) /.test(cle) ? 'ok' : 'inféré'
    return { cle, statut, preuves: texte && fichier ? [{ fichier, texte }] : [], note }
  }
  return [
    ...parseRecapRoutes(md).map((r) => ligne(`${r.section} \`${r.method} ${r.path}\``, routeKey(r.method, r.path))),
    ...rows(md, /^§3\.11$/).map(({ section, cells }) => ligne(`${section} ${cells[1]} ${cells[2]}`, 'POST /auth/v1/*',
      'GoTrue non modifié : sa version vaut pour ses quatre chemins')),
  ]
}

export function erreurs(cles: string[], lignes: readonly Ligne[], source: (fichier: string) => string): string[] {
  const reste = new Set(cles)
  const fautes = lignes.flatMap(({ cle, statut, preuves, note }) => [
    ...(reste.delete(cle) ? [] : [`${cle} : entrée en double ou absente du recap`]),
    ...preuves.filter((p) => !source(p.fichier).includes(p.texte)).map((p) => `${cle} : « ${p.texte} » absent de ${p.fichier}`),
    ...(preuves.length ? [] : statut === 'ok' ? [`${cle} : « ok » sans preuve`] : note ? [] : [`${cle} : « ${statut} » sans preuve ni note`]),
    ...(statut !== COMPARE || source(MESURES).split('\n').some((l) => l.includes(cle) && l.includes(COMPARE)) ? []
      : [`${cle} : aucune mesure « ${COMPARE} » dans ${MESURES}`]),
  ])
  return [...fautes, ...[...reste].map((cle) => `${cle} : aucune entrée dans parity/proofs.ts`)]
}

const GROUPES: Array<[string, RegExp]> = [['Pages (R§2)', /^§2/], ['Routes (R§3)', /^§3/], ['Règles (R§5)', /^§5/], ['Sélecteurs (R§6.8)', /^§6/]]

export function render(lignes: Ligne[]): string {
  const routes = lignes.filter((l) => l.cle.startsWith('§3.') && !l.cle.startsWith('§3.11 ')) // GoTrue, hors des 90
  const n = (statut: Ligne['statut']) => routes.filter((l) => l.statut === statut).length
  const cellule = (texte: string) => texte.replaceAll('|', '\\|')
  const tableaux = GROUPES.map(([titre, motif]) => [`## ${titre}`, '', '| Élément du recap | Statut | Preuve | Note |', '|---|---|---|---|',
    ...lignes.filter((l) => motif.test(l.cle)).map((l) => `| ${[l.cle, l.statut, l.preuves.map((p) => `${p.fichier} : \`${p.texte}\``).join('<br>'),
      l.note ?? ''].map(cellule).join(' | ')} |`), ''].join('\n'))
  return `# Matrice de parité

Fichier généré par \`node parity/matrix.ts\` et vérifié en CI (\`--check\`) : ne pas le modifier à la main. Les pages, les règles et les sélecteurs
sont tenus dans \`parity/proofs.ts\` ; les routes viennent des specs de contrat. R : \`docs/rea-recap.md\`.

Routes : ${n('ok')} conformes à une forme observée · ${n('inféré')} inférées · ${n(COMPARE)} ${COMPARE.replace('comparé', 'comparée')}
Écarts admis : ${allowedDiffs.length} (parity/allowed-diffs.ts)

- **ok** : l'élément est observé (« conf. » au recap) et un test le tient chez nous ; une route est jugée sur sa forme seule.
- **inféré** : notre valeur ou notre écran, à confirmer par l'exploitant ; la preuve dit seulement ce que nous faisons.
- **à fournir par l'exploitant** : un texte que lui seul peut donner.
- **non repris** : absent de l'original selon le recap, donc absent chez nous.
- **${COMPARE}** : comparaison faite et consignée dans \`${MESURES}\`.

Les routes de R§3.7 à §3.10, jamais captées en session, restent inférées même « conf. » (C34) ; les quatre chemins GoTrue (§3.11) ne sont pas
comptés. La preuve d'une route est le premier cas de sa spec de contrat, hors refus sans session ; le même fichier porte les autres cas.

Dans un \`.sql\` ou un \`.sh\`, le texte cité est souvent le message affiché quand l'assertion échoue : il nomme alors le cas vérifié
(« 30 s restantes »), ou dit le contraire de ce que le test prouve (« copie restée » prouve que la copie est partie).

Limite : une preuve est un texte présent dans le fichier cité. La matrice ne lance rien ; un test sauté compterait comme preuve.

${tableaux.join('\n')}`
}

if (import.meta.main) {
  const recap = readFileSync(new URL('docs/rea-recap.md', racine), 'utf8')
  const routes = routeRows(recap)
  const fautes = [...erreurs(recapRows(recap), proofs, lire), ...erreurs(routes.map((l) => l.cle), routes, lire)]
  const md = render([...proofs, ...routes])
  const url = new URL(MATRICE, racine)
  if (!fautes.length && process.argv.includes('--check') && (!existsSync(url) || readFileSync(url, 'utf8') !== md)) {
    fautes.push(`${MATRICE} n'est pas à jour : node parity/matrix.ts`)
  } else if (!fautes.length && !process.argv.includes('--check')) writeFileSync(url, md)
  for (const f of fautes) console.error(f)
  process.exitCode = fautes.length ? 1 : 0
}
