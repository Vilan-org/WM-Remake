import { expect, test } from 'vitest'
import { QUEST_TITLES } from './DailyQuests'

test('titres des objectifs du jour : ceux de la maquette à la cible 1 ou 3, accordés à la cible de la config', () => {
  expect([QUEST_TITLES.open(3), QUEST_TITLES.sr(1), QUEST_TITLES.win(1)]).toEqual(['Ouvre 3 paquets', 'Trouve une SR', 'Gagne une bataille'])
  expect([QUEST_TITLES.open(1), QUEST_TITLES.sr(2), QUEST_TITLES.win(5)]).toEqual(['Ouvre un paquet', 'Trouve 2 SR', 'Gagne 5 batailles'])
  expect(QUEST_TITLES.open(1200)).toBe('Ouvre 1 200 paquets')
})
