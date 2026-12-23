import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { ORIGINAL, normalizeBrand } from '@/lib/brand'

const runbook = readFileSync('migration/RUNBOOK.md', 'utf8')
const cites = (texte: string, motif: RegExp) => [...new Set([...texte.matchAll(motif)].map((m) => m[1] ?? m[0]))].sort()

it('cite chaque étape de cutover.sh, et aucune autre', () => {
  const etapes = cites(readFileSync('migration/cutover.sh', 'utf8'), /^ {2}([a-z]+)\)$/gm)
  expect(etapes).toContain('gel')
  expect(cites(runbook, /cutover\.sh ([a-z]+)/g)).toEqual(etapes)
})

it('ne cite que des fichiers du dépôt ; un nom seul est dans migration/', () => {
  const fichiers = cites(runbook, /(?<![\w$./-])[\w./-]+\.(?:html|md|mjs|sh|sql|tsx?|yml)\b/g)
  expect(fichiers).toContain('migration/smoke.ts')
  expect(fichiers.filter((f) => !existsSync(f) && !existsSync(`migration/${f}`))).toEqual([])
})

it('ne nomme ni l\'original, ni un projet Supabase, ni une adresse', () => {
  expect(normalizeBrand(runbook)).not.toContain(ORIGINAL)
  expect(cites(runbook, /\b[a-z]{20}\b|[\w.-]+\.supabase\.co\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}/g)).toEqual([])
})
