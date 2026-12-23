import { expect, test } from 'vitest'
import { rarityCountsOf } from './reads'

test('rarityCountsOf : un objet de nombres passe ; une valeur qui n\'est pas un nombre, un tableau, null ou une absence → null', () => {
  expect(rarityCountsOf({ C: 3, UR: 0 })).toEqual({ C: 3, UR: 0 })
  expect(rarityCountsOf({})).toEqual({})
  expect(rarityCountsOf({ C: 'x' })).toBeNull()
  expect(rarityCountsOf([1, 2])).toBeNull()
  expect(rarityCountsOf(null)).toBeNull()
  expect(rarityCountsOf(undefined)).toBeNull()
  expect(rarityCountsOf(3)).toBeNull()
})
