import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const yml = readFileSync(new URL('../../.github/workflows/catalog.yml', import.meta.url), 'utf8')
const job = (name: string) => new RegExp(`^  ${name}:\\n(?:(?:    .*)?\\n)+`, 'm').exec(yml)?.[0] ?? ''

// Condition d'un job, évaluée comme du JavaScript : les opérateurs employés ici y ont le même sens que chez GitHub, sauf une entrée absente,
// que `== ''` n'y reconnaît pas (artifacts_run_id est donc toujours donné).
function runs(name: string, inputs: Record<string, unknown>, event = 'workflow_dispatch'): unknown {
  const condition = /^ {4}if: \$\{\{ (.*) \}\}$/m.exec(job(name))?.[1]
  const needs = Object.fromEntries(['dumps', 'select', 'text', 'compute'].map((n) => [n, { result: 'success' }]))
  return new Function('inputs', 'needs', 'github', 'cancelled', `return ${condition}`)(inputs, needs, { event_name: event }, () => false)
}
const API_AND_DEMO = ['wikidata', 'commons', 'load']
const manual = { mode: 'sample', target: 'free', load: true, artifacts_run_id: '' }

test('cible runner : ni API, ni chargement vers la démo, même avec les artefacts d’un autre run', () => {
  for (const mode of ['sample', 'full'])
    for (const artifacts_run_id of ['', '39615766155']) {
      const inputs = { ...manual, mode, target: 'runner', artifacts_run_id }
      expect(API_AND_DEMO.filter((name) => runs(name, inputs))).toEqual([])
      expect(runs('runner', inputs)).toBe(true)
    }
})

test('passage mensuel et cible free : les mêmes jobs qu’avant, sans runner', () => {
  for (const [inputs, event] of [[{ artifacts_run_id: '' }, 'schedule'], [manual, 'workflow_dispatch']] as const) {
    expect(API_AND_DEMO.filter((name) => runs(name, inputs, event))).toEqual(API_AND_DEMO)
    expect(runs('runner', inputs, event)).toBe(false)
  }
})

test('job runner : aucun secret ; la base du runner, écrite en dur', () => {
  expect(job('runner')).not.toMatch(/\bsecrets\b/i)
  const urls = job('runner').match(/postgres:\/\/\S+/g)
  expect(new Set(urls)).toEqual(new Set(['postgres', 'wm_test'].map((db) => `postgres://postgres:postgres@localhost:5432/${db}`)))
})
