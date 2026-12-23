// `node migration/reconcile-diff.ts <avant.json> <apres.json>` : compare deux empreintes de reconcile.sql, sans écart permis. Une ligne par
// écart, sortie 1 s'il y en a.
import { readFileSync } from 'node:fs'

export type Empreinte = {
  colonnes: Record<string, string[]> // table → colonnes, figées par la première empreinte
  tables: Record<string, { n: number; seaux: Record<string, string> }> // 256 seaux au plus
  masse: number // Σ soldes, plus Σ mises en tête quand RESERVE=debit
  agregats: Record<string, number>
}
export type Ecart = { ou: string; avant: string; apres: string }

// Tout ce que porte une empreinte, une entrée par valeur : ce qui manque d'un côté est un écart comme un autre.
const aPlat = (e: Empreinte) => new Map([
  ...Object.entries(e.colonnes).flatMap(([table, noms]) => noms.map((nom) => [`colonne ${table}.${nom}`, 'présente'] as const)),
  ...Object.entries(e.tables).flatMap(([table, { n, seaux }]) => [
    [table, `${n} ligne(s)`] as const, ...Object.entries(seaux).map(([seau, md5]) => [`${table}/${seau}`, md5] as const)]),
  ['masse', String(e.masse)] as const,
  ...Object.entries(e.agregats).map(([nom, valeur]) => [`agregat ${nom}`, String(valeur)] as const),
])

export function compare(avant: Empreinte, apres: Empreinte): Ecart[] {
  const a = aPlat(avant)
  const b = aPlat(apres)
  return [...new Set([...a.keys(), ...b.keys()])].filter((ou) => a.get(ou) !== b.get(ou)).sort()
    .map((ou) => ({ ou, avant: a.get(ou) ?? 'absent', apres: b.get(ou) ?? 'absent' }))
}

if (import.meta.main) {
  const [avant, apres] = process.argv.slice(2).map((fichier) => JSON.parse(readFileSync(fichier, 'utf8')) as Empreinte)
  for (const { ou, avant: a, apres: b } of compare(avant, apres)) {
    console.log(`${ou} : ${a} → ${b}`)
    process.exitCode = 1
  }
}
