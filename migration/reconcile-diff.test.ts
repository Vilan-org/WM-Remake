import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compare, type Empreinte } from './reconcile-diff.ts'

const avant: Empreinte = {
  colonnes: { 'public.tags': ['id', 'name'], 'public.user_cards': ['id', 'count'] },
  tables: { 'public.tags': { n: 0, seaux: {} }, 'public.user_cards': { n: 3, seaux: { '3f': 'aa', c0: 'bb' } } },
  masse: 1200,
  agregats: { 'copies L': 2, encheres_actives: 1 },
}
const apres = (change: (e: Empreinte) => void) => {
  const e = structuredClone(avant)
  change(e)
  return e
}

describe('compare', () => {
  it('identiques : aucun écart', () => {
    expect(compare(avant, structuredClone(avant))).toEqual([])
  })

  it.each<[string, (e: Empreinte) => void, ReturnType<typeof compare>]>([
    ['un seau différent', (e) => { e.tables['public.user_cards'].seaux['3f'] = 'zz' }, [{ ou: 'public.user_cards/3f', avant: 'aa', apres: 'zz' }]],
    ['un seau vidé', (e) => { delete e.tables['public.user_cards'].seaux.c0 }, [{ ou: 'public.user_cards/c0', avant: 'bb', apres: 'absent' }]],
    ['un seau de plus', (e) => { e.tables['public.tags'].seaux['00'] = 'cc' }, [{ ou: 'public.tags/00', avant: 'absent', apres: 'cc' }]],
    ['nombre de lignes', (e) => { e.tables['public.user_cards'].n = 4 }, [{ ou: 'public.user_cards', avant: '3 ligne(s)', apres: '4 ligne(s)' }]],
    ['table vide absente', (e) => { delete e.tables['public.tags'] }, [{ ou: 'public.tags', avant: '0 ligne(s)', apres: 'absent' }]],
    ['table en plus', (e) => { e.tables['public.neuve'] = { n: 0, seaux: {} } }, [{ ou: 'public.neuve', avant: 'absent', apres: '0 ligne(s)' }]],
    ["masse d'une unité", (e) => { e.masse += 1 }, [{ ou: 'masse', avant: '1200', apres: '1201' }]],
    ['agrégat différent, puis absent', (e) => { e.agregats = { 'copies L': 3 } }, [
      { ou: 'agregat copies L', avant: '2', apres: '3' }, { ou: 'agregat encheres_actives', avant: '1', apres: 'absent' }]],
    ['colonne figée disparue', (e) => { e.colonnes['public.user_cards'] = ['id'] }, [
      { ou: 'colonne public.user_cards.count', avant: 'présente', apres: 'absent' }]],
  ])('%s', (_, change, ecarts) => {
    expect(compare(avant, apres(change))).toEqual(ecarts)
  })
})

describe('CLI reconcile-diff', () => {
  const cli = fileURLToPath(new URL('./reconcile-diff.ts', import.meta.url))
  const run = (b: Empreinte) => {
    const dir = mkdtempSync(join(tmpdir(), 'reconcile-diff-'))
    try {
      const fichiers = [avant, b].map((e, i) => {
        const f = join(dir, `${i}.json`)
        writeFileSync(f, JSON.stringify(e))
        return f
      })
      const { status, stdout } = spawnSync(process.execPath, [cli, ...fichiers], { encoding: 'utf8' })
      return { status, stdout }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  it('identiques : sortie 0, rien à lire', () => {
    expect(run(avant)).toEqual({ status: 0, stdout: '' })
  })

  it('une ligne par écart, sortie 1', () => {
    expect(run(apres((e) => { e.masse = 0; e.tables['public.tags'].n = 1 }))).toEqual({
      status: 1, stdout: 'masse : 1200 → 0\npublic.tags : 0 ligne(s) → 1 ligne(s)\n' })
  })
})
