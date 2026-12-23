import { brand } from '../lib/brand.ts'
import { expect, hydrated, test } from './fixtures'

const PAGES = [
  ['/terms', 'Conditions d\'utilisation', '2 novembre 2026'],
  ['/rules', 'Règles de la communauté', '31 octobre 2026'],
  ['/privacy', 'Politique de confidentialité', '23 décembre 2026'],
] as const

for (const [path, h1, updated] of PAGES) {
  test(`${path} : titre, sommaire et ancres`, async ({ page }) => {
    await page.goto(path)
    await expect(page.locator('main h1')).toHaveText(h1)
    await expect(page).toHaveTitle(new RegExp(`^${h1} — `))
    await expect(page.getByText(`Dernière mise à jour : ${updated}`, { exact: true })).toBeVisible()
    const links = page.getByRole('navigation', { name: 'Sommaire' }).getByRole('link')
    const n = await links.count()
    await expect(page.locator('article h2')).toHaveCount(n)
    for (let i = 0; i < n; i++) {
      const href = (await links.nth(i).getAttribute('href'))!
      await links.nth(i).click()
      await expect(page.locator(href)).toBeFocused()
      await expect(page.locator(href).getByRole('heading', { level: 2 })).toHaveText(await links.nth(i).innerText())
    }
    for (const name of ['Conditions d\'utilisation', 'Règles de la communauté', 'Confidentialité', 'Crédits']) {
      await expect(page.locator('article footer').getByRole('link', { name, exact: true })).toBeVisible()
    }
  })
}

// Revue 0 de la Task 16a (Minor 4) : même ancre que le sommaire de /settings (components/ui/AnchorLink.tsx) ; une ancre native laissait,
// au Retour, la page quittée à l'écran sous l'adresse de /terms.
test('/terms : une ancre du sommaire, « Règles de la communauté » du pied, puis un seul Retour → /terms', async ({ page }) => {
  await page.goto('/terms')
  const h1 = page.locator('main h1').filter({ visible: true })
  const first = page.getByRole('navigation', { name: 'Sommaire' }).getByRole('link').first()
  await hydrated(first)
  const href = (await first.getAttribute('href'))!
  await first.click()
  await expect(page).toHaveURL(new RegExp(`/terms${href}$`))
  await expect(page.locator(href)).toBeFocused()
  await page.locator('article footer').getByRole('link', { name: 'Règles de la communauté', exact: true }).click()
  await expect(h1).toHaveText('Règles de la communauté')
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/terms${href}$`))
  await expect(h1).toHaveText('Conditions d\'utilisation')
})

test('/rules : neuf sections', async ({ page }) => {
  await page.goto('/rules')
  await expect(page.locator('article h2')).toHaveCount(9)
})

test('/terms : mentions légales à compléter, marque et version', async ({ page }) => {
  await page.goto('/terms')
  const mentions = page.locator('section', { has: page.getByRole('heading', { name: 'Mentions légales' }) })
  await expect(mentions.getByText('à compléter')).toHaveCount(5)
  await expect(page.getByText(brand.name).first()).toBeVisible()
  await expect(page.getByText('Version du 2026-11-02')).toBeVisible()
})

test('/privacy : responsable à compléter, CNIL, conservation et droits ; présence : relevée, montrée à qui, masquée où, effacée', async ({ page }) => {
  await page.goto('/privacy')
  await expect(page.locator('#donnees')).toContainText('la date de ton dernier passage')
  await expect(page.locator('#destinataires')).toContainText('montrée par défaut à tes amis et, si ton profil est public, aux membres de ta guilde')
  await expect(page.locator('#destinataires')).toContainText('« Masquer ma présence »')
  await expect(page.locator('#conservation')).toContainText('les dates de ton dernier passage et de tes visites de ta collection')
  const resp = page.locator('section', { has: page.getByRole('heading', { name: 'Responsable du traitement' }) })
  await expect(resp.getByText('à compléter').first()).toBeVisible()
  await expect(page.getByText('CNIL').first()).toBeVisible()
  await expect(page.getByText('dans la mesure du possible')).toBeVisible()
  await expect(page.getByText('Joueur supprimé …').first()).toBeVisible()
  // Conséquences de la suppression, comme dans /settings : batailles et guilde dont on est le seul membre.
  await expect(page.getByText('tes batailles en cours aussi (perdues si elles avaient commencé)', { exact: false })).toBeVisible()
  await expect(page.getByText('si tu en es le seul membre, elle est dissoute', { exact: false })).toBeVisible()
  await expect(page.getByText('suspendu ou banni', { exact: false })).toBeVisible()
})

test('/terms : achats et abonnement Pro (prix, Portail, rétractation, test, compte banni)', async ({ page }) => {
  await page.goto('/terms')
  await expect(page.locator('#achats')).toBeAttached()
  await expect(page.locator('#abonnement')).toBeAttached()
  const abo = page.locator('#abonnement')
  await expect(abo.getByRole('heading', { level: 2 })).toHaveText('Abonnement Pro')
  await expect(abo).toContainText('9,99 CAD')
  await expect(abo).toContainText('Gérer mon abonnement')
  await expect(page.locator('#achats')).toContainText('rétractation')
  await expect(page.locator('#achats')).toContainText('mode test')
  await expect(abo).toContainText('suspendu ou banni')
  await expect(abo).toContainText('La même case de renonciation au droit de rétractation s\'applique quand tu t\'abonnes.')
  await expect(abo).toContainText('Pro est suspendu tant que le paiement n\'est pas réglé')
  await expect(abo).not.toContainText('régularisé')
})

test('/privacy : Stripe, aucun numéro de carte, e-mail transmis, export', async ({ page }) => {
  await page.goto('/privacy')
  const a = page.locator('#paiements')
  for (const t of ['Stripe', 'aucun numéro de carte', 'e-mail', 'export']) await expect(a).toContainText(t)
})

for (const path of ['/terms', '/privacy']) {
  test(`${path} : aucune promesse de meilleures cotes (C27)`, async ({ page }) => {
    await page.goto(path)
    await expect(page.locator('article')).not.toContainText(/meilleures cotes/i)
  })
}
