import { defineConfig } from '@playwright/test'

// Parcours du site en ligne (M8) : chaque page, puis chaque route, avec les comptes du jeu de démo. Lancé par .github/workflows/demo.yml.
// Au banc, avant toute mise en ligne : `npm run build:test`, `node contract/serve.ts`, demo/jeu.sql puis `call wm_demo.seed()` sur sa base
// (databaseUrl de .cache/backend.json), enfin
//   DEMO_URL=http://127.0.0.1:3101 SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SECRET_KEY=sb_secret_test DEMO_GATE_PASSWORD=test-gate \
//   npx playwright test --config playwright.demo.config.ts
const lue = (nom: string): string => {
  const valeur = process.env[nom]
  if (!valeur) throw new Error(`${nom} manque : le parcours de la démo ne peut pas partir (voir playwright.demo.config.ts).`)
  return valeur
}
export const env = {
  site: new URL(lue('DEMO_URL')).origin,
  supabase: new URL(lue('SUPABASE_URL')).origin,
  secretKey: lue('SUPABASE_SECRET_KEY'),
  porte: lue('DEMO_GATE_PASSWORD'),
}

// Dépôt public, donc artefact public : ni trace, ni capture, ni cliché ARIA de la page (error-context.md), qui garderaient jetons et pseudos.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1'

export default defineConfig({
  testDir: 'e2e/demo',
  // Une requête de page à la fois, ou presque : des rafales reçoivent le défi de Vercel.
  workers: 1,
  timeout: 90_000,
  reporter: [['list', { printSteps: true }], ['html', { open: 'never' }]],
  use: {
    baseURL: env.site,
    // Plus courts que le test : un défi de Vercel ou une page muette s'annonce avant qu'il soit coupé.
    actionTimeout: 20_000,
    navigationTimeout: 30_000,
    launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH },
    trace: 'off',
    screenshot: 'off',
  },
})
