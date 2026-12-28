import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const yml = readFileSync(new URL('../../.github/workflows/catalog.yml', import.meta.url), 'utf8')
const job = (name: string) => new RegExp(`^  ${name}:\\n(?:(?:    .*)?\\n)+`, 'm').exec(yml)?.[0] ?? ''

// Les jobs qui partent, chacun après ceux dont il dépend (l'ordre du fichier), si aucun n'échoue. Conditions évaluées comme du JavaScript : les
// opérateurs employés ici y ont le même sens que chez GitHub, sauf une entrée absente, que `== ''` n'y reconnaît pas (artifacts_run_id est donc
// toujours donné).
function ran(inputs: Record<string, unknown>, event = 'workflow_dispatch') {
  const needs: Record<string, { result: string; outputs: object }> = {}
  for (const [, name] of yml.slice(yml.indexOf('\njobs:\n')).matchAll(/^ {2}(\w+):$/gm)) {
    const condition = /^ {4}if: (?:\$\{\{ )?(.*?)(?: \}\})?$/m.exec(job(name))?.[1].replace(/contains\(needs\.\*\.result, '\w+'\)/g, 'false')
    const starts = new Function('inputs', 'needs', 'github', 'cancelled', 'always', `return ${condition}`)
    const go = starts(inputs, needs, { event_name: event }, () => false, () => true)
    needs[name] = go ? { result: 'success', outputs: { finished: 'true' } } : { result: 'skipped', outputs: {} }
  }
  return Object.keys(needs).filter((name) => needs[name].result === 'success')
}
const manual = { mode: 'sample', target: 'free', load: true, text_source: 'cirrus', artifacts_run_id: '' }
const runner = { ...manual, target: 'runner' }
const DUMPS = ['dumps', 'pageviews', 'select', 'text']

test('cible runner : les dumps puis le job runner, ni API, ni chargement vers la démo', () => {
  for (const mode of ['sample', 'full']) expect(ran({ ...runner, mode })).toEqual([...DUMPS, 'runner'])
})

test('cible runner sans texte Cirrus de ce run : le job runner part quand même, et sa première étape échoue', () => {
  expect(ran({ ...runner, text_source: 'extracts' })).toEqual(['dumps', 'pageviews', 'select', 'runner'])
  expect(ran({ ...runner, artifacts_run_id: '39615766155' })).toEqual(['runner'])
  expect(ran({ ...runner, mode: 'fixtures' })).toEqual(['fixtures', 'runner'])
  expect(job('runner')).toMatch(/\n {4}steps:\n(?: {6}#.*\n)*? {6}- if: \$\{\{ needs\.text\.result != 'success' \}\}\n {8}run: .*exit 1/)
})

test('passage mensuel et cible free : les mêmes jobs qu’avant, sans runner', () => {
  const all = [...DUMPS, 'wikidata', 'commons', 'compute', 'load']
  expect(ran({ artifacts_run_id: '' }, 'schedule')).toEqual(all)
  expect(ran(manual)).toEqual(all)
})

test('cible runner : aucun secret, base écrite en dur, aucun artefact', () => {
  // compute aussi : le job runner reprend ses étapes par ancre.
  for (const name of [...ran(runner), 'compute']) expect(job(name).replaceAll("inputs.target != 'runner' && secrets.", '')).not.toMatch(/\bsecrets\b/)
  const urls = job('runner').match(/postgres:\/\/\S+/g)
  expect(new Set(urls)).toEqual(new Set(['postgres', 'wm_test'].map((db) => `postgres://postgres:postgres@localhost:5432/${db}`)))
  expect(job('runner')).not.toContain('upload-artifact')
})
