import { expect, test } from 'vitest'
import { antisnipe, cartes, carteWord, daysAgo, every, formatAgo, formatAgoIn, formatDay, formatDaysAgo, formatCountdown, formatGain, formatHm, formatInt, formatLongDate, formatMonthYear, formatRemaining, formatShortDate, formatTime, formatW, formatWeek, frenchSpaces, ordinal, sourceText, wikibidous, youHave } from './format'

test('formatInt : fr-FR, espace fine insécable U+202F entre les milliers', () => {
  expect(formatInt(6974)).toBe('6\u202f974')
  expect(formatInt(1234567)).toBe('1\u202f234\u202f567')
  expect(formatInt(42)).toBe('42')
})

test('formatCountdown : m:ss, arrondi à la seconde supérieure, jamais négatif', () => {
  expect(formatCountdown(507000)).toBe('8:27')
  expect(formatCountdown(600000)).toBe('10:00')
  expect(formatCountdown(59_001)).toBe('1:00')
  expect(formatCountdown(0)).toBe('0:00')
  expect(formatCountdown(-3000)).toBe('0:00')
})

test('formatRemaining : « 3m 18s » (R§2.2), minutes et secondes sur deux chiffres sous une unité plus grande, arrondi au-dessus', () => {
  expect(formatRemaining(198_000)).toBe('3m 18s')
  expect(formatRemaining(185_000)).toBe('3m 05s')
  expect(formatRemaining(45_000)).toBe('45s')
  expect(formatRemaining(3_725_000)).toBe('1h 02m 05s')
  expect(formatRemaining(1)).toBe('1s')
  expect(formatRemaining(0)).toBe('0s')
})

test('formatHm : « 14 h 12 » (M, objectifs du jour), insécables, minutes sur deux chiffres, « 12 min » sous l\'heure, arrondi à la minute supérieure', () => {
  expect(formatHm(14 * 3_600_000 + 12 * 60_000)).toBe('14\u00a0h\u00a012')
  expect(formatHm(3_600_000 + 5 * 60_000)).toBe('1\u00a0h\u00a005')
  expect(formatHm(3_600_000)).toBe('1\u00a0h\u00a000')
  expect(formatHm(59 * 60_000 + 1)).toBe('1\u00a0h\u00a000')
  expect(formatHm(12 * 60_000)).toBe('12\u00a0min')
  expect(formatHm(1)).toBe('1\u00a0min')
  expect(formatHm(0)).toBe('0\u00a0min')
  expect(formatHm(-5000)).toBe('0\u00a0min')
})

test('formatW : milliers par formatInt, puis « W » après une espace fine insécable', () => {
  expect([0, 35, 1240].map(formatW)).toEqual(['0\u202fW', '35\u202fW', '1\u202f240\u202fW'])
})

test('wikibidous : 0 et 1 au singulier, au-delà au pluriel (« 1 wikibidou », « 1 234 wikibidous »)', () => {
  expect([0, 1, 2, 1234].map((n) => `${formatInt(n)} ${wikibidous(n)}`)).toEqual(['0 wikibidou', '1 wikibidou', '2 wikibidous', '1\u202f234 wikibidous'])
})

test('formatGain : libellé, insécable avant « : », gain par formatInt et wikibidous accordé', () => {
  expect(formatGain('Ouvre 3 paquets', 20)).toBe('Ouvre 3 paquets\u00a0: +20 wikibidous')
  expect(formatGain('Super rare', 1)).toBe('Super rare\u00a0: +1 wikibidou')
  expect(formatGain('Archiviste', 1500)).toBe('Archiviste\u00a0: +1\u202f500 wikibidous')
})

test('formatShortDate : date courte fr-FR des offres (R§6.8) : « 20 sept. »', () => {
  expect(formatShortDate('2026-09-20T12:00:00Z')).toBe('20 sept.')
})

test('formatMonthYear : mois en toutes lettres et année, fr-FR (« Membre depuis octobre 2026 »)', () => {
  expect(formatMonthYear('2026-10-15T12:00:00Z')).toBe('octobre 2026')
})

test('formatLongDate : date en toutes lettres fr-FR, séparateur de jour du fil (« 21 octobre 2026 »)', () => {
  expect(formatLongDate('2026-10-21T12:00:00Z')).toBe('21 octobre 2026')
})

test('formatTime : heure courte fr-FR d\'un message, hh:mm', () => {
  expect(formatTime('2026-10-21T12:00:00Z')).toMatch(/^\d{2}:\d{2}$/)
})

test('every : période en secondes → « toutes les 10 minutes », « toutes les minutes », « toutes les 90 secondes », « toutes les secondes »', () => {
  expect([600, 180, 60, 90, 45, 1].map(every)).toEqual(['toutes les 10 minutes', 'toutes les 3 minutes', 'toutes les minutes', 'toutes les 90 secondes', 'toutes les 45 secondes', 'toutes les secondes'])
})

test('formatAgo : « à l\'instant » sous la minute, puis minutes, heures, « hier » (jour calendaire du joueur), puis la date courte', () => {
  const now = new Date(2026, 11, 6, 12).getTime() // 6 décembre, midi, heure locale
  const ago = (ms: number) => formatAgo(new Date(now - ms).toISOString(), now)
  expect(ago(59_000)).toBe('à l\'instant')
  expect(ago(-5_000)).toBe('à l\'instant') // horloge du serveur un peu en avance
  expect(ago(60_000)).toBe('il y a 1\u00a0min')
  expect(ago(59 * 60_000)).toBe('il y a 59\u00a0min')
  expect(ago(60 * 60_000)).toBe('il y a 1\u00a0h')
  expect(ago(23 * 3_600_000)).toBe('il y a 23\u00a0h')
  expect(ago(24 * 3_600_000)).toBe('hier')
  // 47 h avant midi : le 4 décembre, avant-hier, pas « hier ».
  expect(ago(47 * 3_600_000)).toBe('4 déc.')
  expect(ago(47 * 3_600_000)).toBe(formatShortDate(new Date(2026, 11, 4, 13).toISOString()))
})

test('formatAgoIn : « le » devant la seule date courte', () => {
  const now = Date.parse('2026-12-06T12:00:00Z')
  expect(formatAgoIn('2026-12-06T11:55:00Z', now)).toBe('il y a 5\u00a0min')
  expect(formatAgoIn('2026-12-03T12:00:00Z', now)).toBe(`le ${formatShortDate('2026-12-03T12:00:00Z')}`)
})

test('sourceText : milliers des vues d\'une phrase source, typographie ; années et titres intacts', () => {
  expect(sourceText('« Chat » : 51676 vues ; « Année 1789 » : 980 vues')).toBe('« Chat »\u00a0: 51\u202f676 vues\u202f; « Année 1789 »\u00a0: 980 vues')
  expect(sourceText('Ville fondée en 1789, 51676 vues.')).toBe('Ville fondée en 1789, 51676 vues.')
})

test('formatDaysAgo : jour de Paris seul → « aujourd\'hui », « hier », « il y a N jours », quel que soit le fuseau du navigateur', () => {
  // 23 h 30 UTC le 10 janvier : déjà le 11 à Paris.
  const now = Date.parse('2026-01-10T23:30:00Z')
  expect(formatDaysAgo('2026-01-11', now)).toBe('aujourd\'hui')
  expect(formatDaysAgo('2026-01-10', now)).toBe('hier')
  expect(formatDaysAgo('2026-01-09', now)).toBe('il y a 2\u00a0jours')
  expect(formatDaysAgo('2022-01-11', now)).toBe('il y a 1\u202f461\u00a0jours')
  // Horloge du client en retard d'un jour : jamais « dans un jour ».
  expect(formatDaysAgo('2026-01-12', now)).toBe('aujourd\'hui')
})

test('daysAgo et formatDay : jours calendaires du joueur, « Aujourd\'hui », « Hier », puis la date en toutes lettres', () => {
  const now = new Date(2026, 11, 6, 0, 30).getTime() // 6 décembre, 0 h 30, heure locale
  expect(daysAgo(new Date(2026, 11, 6, 0, 5).toISOString(), now)).toBe(0)
  // 23 h 50 la veille : 40 minutes avant, mais hier.
  expect(daysAgo(new Date(2026, 11, 5, 23, 50).toISOString(), now)).toBe(1)
  expect(daysAgo(new Date(2026, 11, 4, 12).toISOString(), now)).toBe(2)
  expect(formatDay(new Date(2026, 11, 6, 0, 5).toISOString(), now)).toBe('Aujourd\'hui')
  expect(formatDay(new Date(2026, 11, 5, 23, 50).toISOString(), now)).toBe('Hier')
  expect(formatDay(new Date(2026, 11, 4, 12).toISOString(), now)).toBe(formatLongDate(new Date(2026, 11, 4, 12).toISOString()))
  // Changement d'heure de fin octobre (Europe) : le dimanche compte 25 h, la veille reste « Hier ».
  expect(daysAgo(new Date(2026, 9, 24, 23).toISOString(), new Date(2026, 9, 25, 23, 30).getTime())).toBe(1)
})

test('formatWeek : jours UTC, fin exclusive (le lundi suivant exclu), quel que soit le fuseau du joueur', () => {
  expect(formatWeek('2026-10-26T00:00:00.000Z', '2026-11-02T00:00:00.000Z')).toBe('du 26 oct. au 1 nov.')
  expect(formatWeek('2026-11-30T00:00:00Z', '2026-12-07T00:00:00Z')).toBe('du 30 nov. au 6 déc.')
})

test('ordinal : « 1er » (un joueur), « 1re » (une guilde), « 2e », « 11e », milliers par formatInt', () => {
  expect(ordinal(1)).toBe('1er')
  expect(ordinal(1, 'f')).toBe('1re')
  expect(ordinal(2)).toBe('2e')
  expect(ordinal(2, 'f')).toBe('2e')
  expect(ordinal(11)).toBe('11e')
  expect(ordinal(1234)).toBe('1\u202f234e')
})

test('frenchSpaces (V11) : espace normale devant ; ! ? → U+202F, devant : → U+00A0, rien d\'autre', () => {
  expect(frenchSpaces('a : b ; c ! d ?')).toBe('a\u00a0: b\u202f; c\u202f! d\u202f?')
  expect(frenchSpaces('a\u00a0: b\u202f; c\u202f! d\u202f?')).toBe('a\u00a0: b\u202f; c\u202f! d\u202f?')
  expect(frenchSpaces('https://x.test')).toBe('https://x.test')
  expect(frenchSpaces('12:30')).toBe('12:30')
  expect(frenchSpaces('Bravo!')).toBe('Bravo!') // aucune espace ajoutée
})

test('youHave : la seule copie dite, mes ventes en cours en plus, aucune ; milliers en espace fine', () => {
  expect([[1], [3], [1500], [3, 1], [1, 1], [0]].map(([n, s]) => youHave(n, s))).toEqual(['Tu en as 1\u00a0: ta seule copie', 'Tu en as 3',
    'Tu en as 1\u202f500', 'Tu en as 3, dont 1 en vente', 'Tu en as 1, dont 1 en vente', 'Tu n\'en as plus'])
})

test('cartes : singulier pour 0 et 1, milliers en espace fine', () => {
  expect([0, 1, 5, 1500].map(cartes)).toEqual(['0 carte', '1 carte', '5 cartes', `1\u202f500 cartes`])
  expect([0, 1, 2].map(carteWord)).toEqual(['carte', 'carte', 'cartes'])
})

test('antisnipe (Task 18) : fenêtre et prolongation lues des règles, au singulier ou en minutes ; sans règle lisible, la phrase sans chiffre', () => {
  expect(antisnipe({ window_s: 10, extend_s: 60 })).toBe('Une mise dans les 10 dernières secondes repousse la fin d\'une minute.')
  expect(antisnipe({ window_s: 30, extend_s: 120 })).toBe('Une mise dans les 30 dernières secondes repousse la fin de 2 minutes.')
  expect(antisnipe({ window_s: 1, extend_s: 1 })).toBe('Une mise dans la dernière seconde repousse la fin d\'une seconde.')
  expect(antisnipe({ window_s: 15, extend_s: 90 })).toBe('Une mise dans les 15 dernières secondes repousse la fin de 90 secondes.')
  // Une fenêtre ou une prolongation nulle (ou négative) n'a pas de phrase chiffrée : ni « la dernière seconde » pour 0, ni « de 0 minutes ».
  for (const a of [undefined, null, { window_s: '10', extend_s: 60 }, {}, { window_s: 0, extend_s: 60 }, { window_s: 10, extend_s: 0 }, { window_s: -5, extend_s: 60 }] as const) {
    expect(antisnipe(a as never)).toBe('Une mise dans les dernières secondes repousse la fin.')
  }
})
