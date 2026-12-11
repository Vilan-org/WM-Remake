// Bandeau d'en-tête d'un écran (M .tot de la Collection et du catalogue, .recherche-active) : panneau en grille, serré au téléphone.
// Écart entre colonnes et colonnes : celles de l'appelant.
export const bandeau = 'card-frame panel grid items-center gap-y-3 max-md:px-3.5 max-md:py-3'
// Bloc violet de l'offre Pro (M .shop-pro) : liseré violet, halo violet en haut à droite sur un dégradé sombre vers le panneau ; en grille
// (14 px), serré au téléphone. La boutique (ShopOffers) et « Abonnement » de /settings (M .set-pro .shop-pro).
export const proPanel = 'grid gap-3.5 rounded-[18px] border border-violet-400/45 bg-[radial-gradient(90%_120%_at_100%_0%,rgb(139_92_246/0.28),transparent_60%),linear-gradient(160deg,#1c1830,var(--color-surface)_70%)] px-5 pt-[18px] pb-5 max-md:p-4'
// Pastille d'icône de 40 px (M .pic, .t-ic, .refill .ic), décorative ; teinte (fond et icône) de l'appelant, ou picAccent (émeraude douce).
export const pic = 'grid size-10 shrink-0 place-items-center rounded-xl'
// Émeraude douce d'une pastille : accent clair sur l'accent à 10 %. picAccent, et le ton soft de RuleList.
export const accentTint = 'bg-[var(--color-accent)]/10 text-[var(--color-accent-light)]'
export const picAccent = `${pic} ${accentTint}`
// Ligne dont la récompense est à réclamer (M .succ.go, .quest.done) : émeraude à 8 %, liseré intérieur à 35 % ; forme et marges de l'appelant.
// Succès (AchievementRow), objectifs du jour (DailyQuests).
export const claimRow = 'bg-[var(--color-accent)]/8 inset-ring inset-ring-[var(--color-accent)]/35'
// Deux colonnes dès 1 180 px (M .com-lay) : le contenu, puis une colonne de 372 px ; une seule dessous. minmax(0, …) et min-w-0 : un
// contenu large ne fait jamais déborder la page à 360 px.
export const split = 'grid items-start gap-6 max-md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_372px] [&>*]:min-w-0'
// Colonne d'une page en deux (M .com-col, .com-aside) : ses panneaux l'un sous l'autre.
export const stack = 'grid content-start gap-5 max-md:gap-4 [&>*]:min-w-0'
// Intertitre en petites capitales (M .eyebrow, .sous-t, .sous, .tbl th, .cote-h h4 : 600, 11,5/16 px, 0,07em) ; teinte de l'appelant (M : /60).
// La classe .eyebrow d'app/globals.css a d'autres valeurs (xs, gras, tracking-wide, /70) : alignée sur M à l'harmonisation de la Task 29.
export const subTitle = 'text-[11.5px] leading-4 font-semibold tracking-[0.07em] uppercase'
// card-frame gardé (classe du contrat DOM), cadre et fond effacés : liste, vide ou ligne posés dans un panneau qui a déjà les siens.
export const frameless = 'card-frame border-0 bg-transparent'
// Colonne des pages publiques (M .pub-in) : 1 200 px au plus, 32 px de marge de chaque côté, 16 px au téléphone.
export const pubIn = 'mx-auto w-[min(100%_-_4rem,1200px)] max-md:w-[calc(100%_-_2rem)]'
