// fr-FR sépare les milliers par une espace fine insécable (U+202F) : « 6 974 » (R§5.2).
const int = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

export const formatInt = (n: number): string => int.format(n)

// Pluriel régulier d'un mot après un nombre : 0 et 1 au singulier, comme le veut le français (« 1 victoire », « 2 victoires »).
export const plural = (n: number, one: string): string => (n > 1 ? `${one}s` : one)

// Unité après un montant, « 1 wikibidou », « 2 wikibidous » (SelectionBar.tsx).
export const wikibidous = (n: number): string => plural(n, 'wikibidou')

// Gain d'une récompense réclamée, en toast : « Super rare\u00a0: +10 wikibidous » (succès), « Ouvre 3 paquets\u00a0: +20 wikibidous » (objectifs).
export const formatGain = (label: string, n: number): string => `${label}\u00a0: +${formatInt(n)} ${wikibidous(n)}`

// Montant court « 1 240 W » (M .w, symbole après une espace fine insécable) : tout montant écrit en W (marché, échanges).
export const formatW = (n: number): string => `${formatInt(n)}\u202fW`

// m:ss arrondi à la seconde supérieure : on n'affiche jamais 0:00 tant qu'il reste du temps.
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Compte à rebours d'une enchère (R§2.2, P16) : « 3m 18s », « 1h 02m 05s », « 45s » ; arrondi au-dessus comme formatCountdown.
export function formatRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
  const two = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}h ${two(m)}m ${two(sec)}s` : m ? `${m}m ${two(sec)}s` : `${sec}s`
}

// Temps restant en heures et minutes (M « 14 h 12 » : remise à zéro des objectifs du jour) : insécables, minutes sur deux chiffres,
// « 12 min » sous l'heure ; arrondi à la minute supérieure comme formatCountdown (jamais « 0 min » tant qu'il reste du temps).
export function formatHm(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60_000))
  return m >= 60 ? `${Math.floor(m / 60)}\u00a0h\u00a0${String(m % 60).padStart(2, '0')}` : `${m}\u00a0min`
}

// Date et heure fr-FR, à la seconde (historique des mises, ventes) : « 21/10/2026 14:03:12 », heure locale du joueur.
const when = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'medium' })
export const formatDateTime = (iso: string): string => when.format(new Date(iso))

// Date courte fr-FR d'une offre (R§6.8) : « 20 sept. », heure locale du joueur.
const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })
export const formatShortDate = (iso: string): string => day.format(new Date(iso))

// Semaine des guildes, en jours UTC (le serveur la borne au lundi 0 h UTC, week_end exclu) : « du 26 oct. au 1 nov. ».
const utcDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const formatWeek = (start: string, end: string): string => `du ${utcDay.format(new Date(start))} au ${utcDay.format(Date.parse(end) - 86_400_000)}`

// Date relative d'un événement (notifications, offres, parties) : « à l'instant », « il y a 5 min », « il y a 3 h », « hier »
// (jour calendaire du joueur), puis la date courte. À la main plutôt qu'Intl.RelativeTimeFormat : il dit « maintenant »
// et « avant-hier », et ses espaces varient d'un moteur à l'autre (rendu serveur contre navigateur).
export function formatAgo(iso: string, now = Date.now()): string {
  const min = Math.floor((now - Date.parse(iso)) / 60_000)
  if (min < 1) return 'à l\'instant'
  if (min < 60) return `il y a ${min}\u00a0min`
  if (min < 24 * 60) return `il y a ${Math.floor(min / 60)}\u00a0h`
  return daysAgo(iso, now) === 1 ? 'hier' : formatShortDate(iso)
}

// formatAgo dans une phrase : « le » devant la date courte (« Vu le 12 déc. », « Demande reçue hier »).
export function formatAgoIn(iso: string, now = Date.now()): string {
  const ago = formatAgo(iso, now)
  return ago === formatShortDate(iso) ? `le ${ago}` : ago
}

// Jours calendaires du joueur (heure locale) entre `iso` et `now` : 0 aujourd'hui, 1 hier. Comptés en jours UTC des dates locales : un
// changement d'heure ne décale rien.
const localDay = (t: number): number => {
  const d = new Date(t)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
}
export const daysAgo = (iso: string, now = Date.now()): number => localDay(now) - localDay(Date.parse(iso))

// Jour seul d'un événement (« AAAA-MM-JJ », jour de Paris : 2530, succès récents d'un autre) : « aujourd'hui », « hier », « il y a N jours ».
// sv-SE écrit une date au format ISO.
const parisDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' })
export function formatDaysAgo(day: string, now = Date.now()): string {
  const n = (Date.parse(parisDay.format(now)) - Date.parse(day)) / 86_400_000
  return n < 1 ? 'aujourd\'hui' : n === 1 ? 'hier' : `il y a ${formatInt(n)}\u00a0jours`
}

// Page d'un joueur (règle 6 : un pseudo peut porter ?, # ou une espace).
export const profileHref = (username: string): string => `/profile/${encodeURIComponent(username)}`

// Séparateur de jour du fil de /dms (M .jour) : « Aujourd'hui », « Hier », puis la date en toutes lettres.
export function formatDay(iso: string, now = Date.now()): string {
  const n = daysAgo(iso, now)
  return n === 0 ? 'Aujourd\'hui' : n === 1 ? 'Hier' : formatLongDate(iso)
}

// Rang : « 1er » d'un joueur, « 1re » d'une guilde (`ordinal(n, 'f')`), « 2e », « 1 234e ».
export const ordinal = (n: number, g: 'm' | 'f' = 'm'): string => `${formatInt(n)}${n === 1 ? (g === 'f' ? 're' : 'er') : 'e'}`

// Mois en toutes lettres et année fr-FR (« Membre depuis octobre 2026 »), heure locale du joueur.
const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
export const formatMonthYear = (iso: string): string => monthYear.format(new Date(iso))

// Heure courte fr-FR d'un message (« 14:03 »), heure locale du joueur.
const time = new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short' })
export const formatTime = (iso: string): string => time.format(new Date(iso))

// Date en toutes lettres fr-FR (« 21 octobre 2026 ») : séparateur de jour du fil de /dms, heure locale du joueur.
const longDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' })
export const formatLongDate = (iso: string): string => longDate.format(new Date(iso))

// « carte » ou « cartes », seul : à côté d'un nombre mis en valeur (bandeaux de la Collection et du catalogue).
export const carteWord = (n: number): string => plural(n, 'carte')
// « 1 carte », « 5 cartes » : paquets offerts, catalogue, récapitulatif d'un paquet.
export const cartes = (n: number): string => `${formatInt(n)} ${carteWord(n)}`

// Mes exemplaires d'une carte (M .don-n) : la dernière est dite (la donner la retire de ma collection), ceux de mes ventes en cours en plus
// (« Tu en as 3, dont 1 en vente »), aucun : « Tu n'en as plus ». Entraide de la guilde ; mes cartes du face-à-face d'un échange (O5).
export function youHave(n: number, onSale = 0): string {
  if (!n) return 'Tu n\'en as plus'
  if (onSale) return `Tu en as ${formatInt(n)}, dont ${formatInt(onSale)} en vente`
  return n === 1 ? 'Tu en as 1\u00a0: ta seule copie' : `Tu en as ${formatInt(n)}`
}

// Durée en secondes dans son unité (féminine) : minutes entières, sinon secondes ; lue par every et antisnipe.
const span = (s: number): [n: number, unit: string] => (s % 60 ? [s, 'seconde'] : [s / 60, 'minute'])

// Période d'une régénération (secondes de wm.config) : « toutes les 10 minutes », « toutes les minutes », « toutes les 90 secondes ».
export function every(s: number): string {
  const [n, unit] = span(s)
  return n === 1 ? `toutes les ${unit}s` : `toutes les ${formatInt(n)} ${unit}s`
}

// Anti-snipe (antisnipe de wm.config, rules de la boutique, Task 18) : « Une mise dans les 10 dernières secondes repousse la fin d'une
// minute. » ; boîte de vente et note de l'enchère. Règle absente, illisible (boutique pas lue, en échec) ou non positive : la phrase sans chiffre.
export function antisnipe(a?: { window_s: number; extend_s: number } | null): string {
  const w = a?.window_s, e = a?.extend_s
  if (![w, e].every((x) => Number.isInteger(x) && x! > 0)) return 'Une mise dans les dernières secondes repousse la fin.'
  const within = w! > 1 ? `les ${formatInt(w!)} dernières secondes` : 'la dernière seconde'
  const [n, unit] = span(e!)
  return `Une mise dans ${within} repousse la fin ${n === 1 ? `d'une ${unit}` : `de ${formatInt(n)} ${unit}s`}.`
}

// Typographie française (V11) des textes venus du serveur, à l'affichage : l'espace normale juste devant ; ! ? devient une
// espace fine insécable, celle devant : une insécable ; rien n'est ajouté (« 12:30 », adresses intactes), idempotente.
// Seul utilitaire de typographie de l'app : jamais sur un texte libre de joueur ni sur le JSON d'une route.
export const frenchSpaces = (s: string): string => s.replace(/ ([;!?])/g, '\u202f$1').replace(/ :/g, '\u00a0:')

// Phrase source d'une question de quiz, à l'affichage : typographie, et milliers des vues, que les modèles de secours écrivent bruts
// (« « Article » : 51676 vues », wm.template_quiz).
export const sourceText = (s: string): string => frenchSpaces(s).replace(/(?<=»\u00a0: )\d+(?= vues)/g, (n) => formatInt(Number(n)))
