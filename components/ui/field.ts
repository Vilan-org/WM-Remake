// Champs de saisie (M .search, .selectw) : contour blanc cassé à 40 % (≥ 3:1), surface claire, 44 px au moins.
// control : un champ ou une liste seuls (recherche et tri de la Collection et du catalogue ; pleine largeur dans les formulaires de la barre
// de sélection et de la création de guilde).
// controlFrame : son cadre seul, pour un champ aux tailles à part (code de vérification en gros chiffres, OtpForm).
export const controlFrame = 'rounded-xl border border-[var(--color-foreground)]/40 bg-[var(--color-surface-light)]'
export const control = `min-h-11 ${controlFrame} px-3 text-sm not-forced-colors:[&:is(select)]:pr-7 not-forced-colors:[&:is(select)]:pl-4`
// fieldBox : le même cadre autour d'une icône (ou d'un avatar) et de son champ, fieldInput ; l'anneau de focus est celui du cadre.
export const fieldBox = `flex h-[46px] min-w-0 items-center gap-2 ${controlFrame} px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-accent)]`
export const fieldInput = 'h-11 min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--color-foreground)]/60'
// Libellé d'un champ, au-dessus de lui.
export const fieldLabel = 'text-sm font-medium'
// Aide sous un champ (M .field-hint) et libellé d'un chiffre clé (M .ench-kpi) : 12,5 px à /70.
export const fieldHint = 'text-[12.5px] text-[var(--color-foreground)]/70'
// Unité « W » après un montant saisi (M .input-w) : AmountField et les wikibidous de /trades/new.
export const wUnit = 'font-[family-name:var(--font-heading)] text-[15px] font-bold text-[var(--color-foreground)]/70'
// Interrupteur (M .sw) : une case à cocher (J8 : rôle checkbox et name gardés) sans apparence native, piste de 48 × 28 au milieu d'une cible
// de 48 × 44, pouce qui glisse (translate, sans mouvement en mode réduit) ; inactif en aria-disabled pendant sa requête. Couleurs forcées :
// la case native revient (forced-colors:appearance-auto).
export const switchBox = 'relative h-11 w-12 shrink-0 cursor-pointer appearance-none rounded-xl after:absolute after:inset-x-0 after:inset-y-2 after:rounded-full after:bg-[var(--color-foreground)]/20 after:ring-1 after:ring-[var(--color-foreground)]/40 after:ring-inset checked:after:bg-[var(--color-accent)] checked:after:ring-0 before:absolute before:top-[11px] before:left-[3px] before:z-10 before:size-[22px] before:rounded-full before:bg-[var(--color-foreground)] before:shadow-[0_1px_3px_rgb(0_0_0/0.5)] checked:before:translate-x-5 checked:before:bg-white motion-safe:before:transition-transform aria-disabled:cursor-progress aria-disabled:opacity-80 forced-colors:appearance-auto forced-colors:before:hidden forced-colors:after:hidden'
