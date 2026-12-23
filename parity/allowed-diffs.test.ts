import { describe, expect, it } from 'vitest'
import { specs } from '@/contract/spec/index'
import { ORIGINAL, normalizeBrand } from '@/lib/brand'
import { routeKey } from '@/lib/contract'
import { allowedDiffs } from './allowed-diffs'

const keys = new Set(specs.map((s) => routeKey(s.method, s.path)))
const isPage = (route: string) => route.startsWith('/') && !route.startsWith('/api/')

describe('écarts admis', () => {
  it('identifiants uniques', () => {
    const ids = allowedDiffs.map((d) => d.id)
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
  })

  it('aucun champ vide', () => {
    expect(allowedDiffs.filter((d) => Object.values(d).some((v) => !v.trim())).map((d) => d.id)).toEqual([])
    expect(allowedDiffs.length).toBeGreaterThan(0)
  })

  it('route : une clé de spec, une page ou *', () => {
    expect(allowedDiffs.filter((d) => d.route !== '*' && !isPage(d.route) && !keys.has(d.route)).map((d) => `${d.id} ${d.route}`)).toEqual([])
  })

  it('la marque d\'origine n\'y est pas', () => {
    expect(allowedDiffs.filter((d) => normalizeBrand(Object.values(d).join(' ')).includes(ORIGINAL)).map((d) => d.id)).toEqual([])
  })
})
