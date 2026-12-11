// Bandeau d'en-tête d'un écran (M .tot de la Collection et du catalogue, .recherche-active) : panneau en grille, serré au téléphone.
// Écart entre colonnes et colonnes : celles de l'appelant.
export const bandeau = 'card-frame panel grid items-center gap-y-3 max-md:px-3.5 max-md:py-3'
// Pastille d'icône de 40 px (M .pic, .t-ic, .refill .ic), décorative ; teinte (fond et icône) de l'appelant, ou picAccent (émeraude douce).
export const pic = 'grid size-10 shrink-0 place-items-center rounded-xl'
export const picAccent = `${pic} bg-[var(--color-accent)]/10 text-[var(--color-accent-light)]`
// Deux colonnes dès 1 180 px (M .com-lay) : le contenu, puis une colonne de 372 px ; une seule dessous. minmax(0, …) et min-w-0 : un
// contenu large ne fait jamais déborder la page à 360 px.
export const split = 'grid items-start gap-6 max-md:gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_372px] [&>*]:min-w-0'
// Colonne d'une page en deux (M .com-col, .com-aside) : ses panneaux l'un sous l'autre.
export const stack = 'grid content-start gap-5 max-md:gap-4 [&>*]:min-w-0'
// card-frame gardé (classe du contrat DOM), cadre et fond effacés : liste, vide ou ligne posés dans un panneau qui a déjà les siens.
export const frameless = 'card-frame border-0 bg-transparent'
