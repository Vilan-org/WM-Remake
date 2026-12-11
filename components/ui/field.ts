// Champs de saisie (M .search, .selectw) : contour blanc cassé à 40 % (≥ 3:1), surface claire, 44 px au moins.
// control : un champ ou une liste seuls (recherche et tri de la Collection et du catalogue ; pleine largeur dans les formulaires de la barre
// de sélection et de la création de guilde).
export const control = 'min-h-11 rounded-xl border border-[var(--color-foreground)]/40 bg-[var(--color-surface-light)] px-3 text-sm'
// fieldBox : le même cadre autour d'une icône (ou d'un avatar) et de son champ, fieldInput ; l'anneau de focus est celui du cadre.
export const fieldBox = 'flex h-[46px] min-w-0 items-center gap-2 rounded-xl border border-[var(--color-foreground)]/40 bg-[var(--color-surface-light)] px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-accent)]'
export const fieldInput = 'h-11 min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--color-foreground)]/60'
// Aide sous un champ (M .field-hint) et libellé d'un chiffre clé (M .ench-kpi) : 12,5 px à /70.
export const fieldHint = 'text-[12.5px] text-[var(--color-foreground)]/70'
// Unité « W » après un montant saisi (M .input-w) : AmountField et les wikibidous de /trades/new.
export const wUnit = 'font-[family-name:var(--font-heading)] text-[15px] font-bold text-[var(--color-foreground)]/70'
