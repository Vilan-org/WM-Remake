// `node contract/recap-coverage.ts` : routes de R§3 sans spec de contrat qui ait au moins un cas.
import { readFileSync } from 'node:fs'
import { parseRecapRoutes, routeKey, uncovered } from '../lib/contract.ts'
import { specs } from './spec/index.ts'

const recap = parseRecapRoutes(readFileSync(new URL('../docs/rea-recap.md', import.meta.url), 'utf8'))
const missing = uncovered(recap, specs)

console.log(`Recap : ${recap.length} routes · couvertes : ${recap.length - missing.length} · manquantes :`)
for (const r of missing) console.log(`  ${r.section.padEnd(6)} ${routeKey(r.method, r.path)}`)
process.exitCode = missing.length ? 1 : 0 // bloquant dès 90/90 (G12)
