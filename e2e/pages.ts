// Pages du site et leur marqueur « prête », pour l'axe du banc (a11y.spec.ts) et le parcours en ligne (demo/pages.spec.ts).
import type { Page } from '@playwright/test'

// Contenu rendu après l'hydratation (sessionStorage, session lue par le client) : attendu avant l'analyse.
export const READY: Record<string, string> = {
  // Accueil : cartes du catalogue lues (ou l'échec), tapis rendu (Task 17).
  '/': 'main [data-ready]',
  '/reset-password': 'main [role=alert]', '/verify-email': '#signup-otp-code', '/pulls': '[data-stock-bar]',
  // Collection vide, ou sa grille lue.
  '/collection': 'main a[href="/pulls"], main [aria-busy="false"]', '/global-collection': 'main nav[aria-label="Pagination"]',
  // Les lectures de /settings finies : pseudo, préférences, abonnement et notifications push (avec le renvoi de l'abonnement de l'appareil).
  '/settings': 'main:has(#settings-username):has(input[name="sounds"]):has(section[aria-labelledby="settings-subscription"][data-ready]) section[aria-labelledby="settings-notifications"][data-ready]',
  // Première lecture de /api/friends finie (sections ou erreur).
  '/friends': 'main [data-ready]',
  // Ami, collections et parent lus (composer, blocage ou erreur).
  '/trades/new': 'main [data-ready]',
  // Profil lu, avec sa vitrine et ses raretés quand la vue est permise (ou l'échec).
  '/profile/[username]': 'main [data-ready]',
  // Ligne du profil et vitrine lues (ou l'échec).
  '/profile': 'main [data-ready]',
  // Liste des conversations lue, avec le fil quand `with` est là (ou l'échec).
  '/dms': 'main [data-ready]',
  // Batailles et amis lus (ou en échec), session connue.
  '/battle': 'main [data-ready]',
  // Bataille lue (ou introuvable, ou en échec), session connue.
  '/battle/[id]': 'main [data-ready]',
  // État de la guilde lu (ou l'échec) ; l'identité du joueur vient de son adhésion, pas d'une lecture de session.
  '/guild': 'main [data-ready]',
  // Les deux lectures REST des succès faites (ou l'échec).
  '/achievements': 'main [data-ready]',
  // Classement des joueurs lu (ou l'échec).
  '/leaderboard': 'main [data-ready]',
  // Listes et onglets des échanges lus (ou l'échec).
  '/trades': 'main [data-ready]',
  // Échange lu, avec mes cartes parties au marché (ou introuvable, ou l'échec).
  '/trades/[id]': 'main [data-ready]',
  // Onglet lu (ou l'échec).
  '/marketplace': 'main [data-ready]',
  // Enchère lue ; ni introuvable, ni en échec.
  '/marketplace/[auctionId]': 'main section[aria-label="Historique des mises"]',
  // Tableau de bord, journal et santé lus (ou l'échec).
  '/admin': 'main [data-ready]',
  '/admin/audit': 'main [data-ready]',
  '/admin/health': 'main [data-ready]',
}

export const PUBLIC = ['/', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/terms', '/rules', '/privacy', '/credits']

// Page servie à son adresse, ou à `at` quand sa route redirige. Menée ailleurs, l'échec nomme l'arrivée : la porte et /login ont aussi un titre,
// et passeraient pour la page demandée.
export async function land(page: Page, path: string, at = path) {
  await page.goto(path)
  if (page.url() !== new URL(at, page.url()).href) throw new Error(`${path} a mené à ${page.url()}`)
}

// Page ouverte et prête : marqueur de sa route, ou son titre. /verify-email lit l'adresse posée par /login (compte non confirmé) dans
// sessionStorage, jamais dans l'URL.
export async function openPage(page: Page, path: string, route = path) {
  if (path === '/verify-email') await page.addInitScript(() => sessionStorage.setItem('wm.verifyEmail', 'a11y@test.local'))
  await land(page, path)
  await page.locator(READY[route] ?? 'main h1').waitFor()
}
