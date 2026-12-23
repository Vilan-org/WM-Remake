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

it('ne cite que des fichiers et des scripts npm du dépôt ; un nom seul est dans migration/', () => {
  const fichiers = cites(runbook, /(?<![\w$./-])(?:[\w./-]+\.(?:html|md|mjs|sh|sql|tsx?|yml)|\.env\.\w+)\b/g)
  expect(fichiers).toEqual(expect.arrayContaining(['.env.example', 'migration/smoke.ts']))
  expect(fichiers.filter((f) => !existsSync(f) && !existsSync(`migration/${f}`))).toEqual([])
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
  expect(cites(runbook, /npm run ([\w:]+)/g).filter((s) => !(s in scripts))).toEqual([])
})

it('donne une valeur à chaque variable citée, et ne lance aucun banc sur la base de DATABASE_URL', () => {
  const posees = cites(runbook, /export ([A-Z_]+)=/g)
  expect(cites(runbook, /\$([A-Z_]+)/g).filter((v) => v !== 'PATH' && !posees.includes(v))).toEqual([])
  const bancs = /npm run test:|bash migration\/rehearse\.sh/
  expect(runbook).toMatch(bancs)
  expect(runbook.replace(/env -u DATABASE_URL [^`]*/g, '')).not.toMatch(bancs)
})

it('ne nomme ni l\'original, ni un projet Supabase, ni une adresse', () => {
  expect(normalizeBrand(runbook)).not.toContain(ORIGINAL)
  expect(cites(runbook, /\b[a-z]{20}\b|[\w.-]+\.supabase\.co\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}/g)).toEqual([])
})
