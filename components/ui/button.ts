// Contour blanc cassé à 40 % (≥ 3:1) de 44 px ; inactif en aria-disabled : texte /60, contour décoratif. Partagé par ghost, ghostSm, line
// et proLine (tone : contour, texte et survol d'une autre teinte).
const outlined = (inner: string, tone = 'border-[var(--color-foreground)]/40 hover:bg-[var(--color-surface-light)]') => `inline-flex min-h-11 items-center rounded-xl border ${tone} ${inner} transition-colors aria-disabled:cursor-not-allowed aria-disabled:border-[var(--color-border)] aria-disabled:text-[var(--color-foreground)]/60 aria-disabled:hover:bg-transparent`

// Bouton secondaire bordé. Sans gap ni alignement : chaque appelant garde le sien.
export const ghost = outlined('px-4 text-sm font-medium')
// Remplissage accent, accent clair au survol : primary, sendBtn, bouton principal de /settings.
export const accentFill = 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)] transition-colors hover:bg-[var(--color-accent-light)]'
// Inactif en aria-disabled quand rien n'est à faire (champ vide, quota atteint) : surface claire, texte /60. offAria, sendBtn, /settings.
export const offFill = 'aria-disabled:cursor-not-allowed aria-disabled:bg-[var(--color-surface-light)] aria-disabled:text-[var(--color-foreground)]/60'
// Bouton principal (accent) ; inactif en aria-disabled pendant sa requête : curseur d'attente, opacité 80 %.
export const primary = `inline-flex min-h-11 items-center rounded-xl ${accentFill} px-4 text-sm font-semibold aria-disabled:cursor-progress aria-disabled:opacity-80`
// « Envoyer » d'un fil (M .compose .send) : icône seule sur l'accent, 46 px ; inactif (champ vide ou envoi en cours) en surface claire.
export const sendBtn = `inline-flex size-[46px] shrink-0 items-center justify-center rounded-[14px] ${accentFill} ${offFill}`
// Lien d'action en accent clair, souligné au survol ; cible de 44 px.
export const link = 'inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-accent-light)] underline-offset-2 hover:underline'
// Bouton destructif (rouge) ; inactif en aria-disabled pendant sa requête : curseur d'attente, opacité 80 %.
export const danger = 'inline-flex min-h-11 items-center rounded-xl bg-red-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-800 aria-disabled:cursor-progress aria-disabled:opacity-80'

// Interface « jeu » (M6c, E10). Bouton de jeu (M .btn-play), une fois par écran, en Rubik comme les titres : sa face (taille, teinte), un
// relief de 5 px qui s'enfonce de 3 px à l'appui ; inactif en aria-disabled pendant sa requête. Les classes restent écrites en entier : Tailwind
// ne génère que ce qu'il lit.
const face = (size: string, look: string) => `inline-flex ${size} items-center justify-center gap-2 rounded-2xl ${look} px-6 font-[family-name:var(--font-heading)] font-extrabold`
const raised = (size: string, look: string, off = 'aria-disabled:cursor-progress aria-disabled:opacity-80') => `${face(size, look)} transition-transform active:translate-y-[3px] ${off} motion-reduce:transition-none`
const sm = 'min-h-12 min-w-0 text-base'
const accentRelief = 'bg-[var(--color-accent)] text-[var(--color-accent-foreground)] shadow-[0_5px_0_var(--color-accent-edge)] active:shadow-[0_2px_0_var(--color-accent-edge)]'
export const play = raised('min-h-[60px] min-w-[260px] text-[22px]', accentRelief)
// play hors service, à stock vide (M .btn-play:disabled) : surface grise cerclée, texte /60, sans relief. À ajouter à play quand le bouton passe
// en disabled (« Ouvrir » : aria-disabled y reste « en cours ») ; playAgain le porte en aria-disabled (« Ouvrir un autre paquet »,
// jamais en cours : la vue de repos reprend l'envoi). Le même look s'écrit trois fois, sans préfixe (idle), en disabled: (playOff) et en
// aria-disabled: (offAria) : Tailwind ne lit que des classes entières.
const idle = 'bg-[var(--color-surface-light)] text-[var(--color-foreground)]/60 shadow-[inset_0_0_0_1px_var(--color-border)]'
export const playOff = 'disabled:cursor-not-allowed disabled:bg-[var(--color-surface-light)] disabled:text-[var(--color-foreground)]/60 disabled:shadow-[inset_0_0_0_1px_var(--color-border)]'
const offAria = `${offFill} aria-disabled:shadow-[inset_0_0_0_1px_var(--color-border)] aria-disabled:active:translate-y-0`
export const playAgain = raised('min-h-[60px] min-w-[260px] text-[22px]', accentRelief, offAria)
export const playSm = raised(sm, accentRelief)
// play sur toute la largeur d'une carte d'accès (M .auth-card .btn-play : 56 px, 20 px, sans largeur minimale) : envoi des formulaires de
// connexion, d'inscription et de mot de passe (Submit), « Demander un nouveau lien ». Avant l'hydratation, disabled natif à 45 %.
// playBlockOff : hors service en aria-disabled quand rien n'est en cours (vérification humaine attendue, pseudo refusé), comme playAgain.
const block = 'min-h-14 w-full text-xl max-md:text-[19px]'
export const playBlock = `${raised(block, accentRelief)} disabled:opacity-45`
export const playBlockOff = `${raised(block, accentRelief, offAria)} disabled:opacity-45`
// playSm hors service en aria-disabled, comme playAgain (« Envoyer le défi » quand le quota du jour est atteint : rien n'est en cours).
export const playSmOff = raised(sm, accentRelief, offAria)
// Un état, pas un bouton, à la face de playSm hors service, sans appui : « Demande envoyée » du profil d'un autre (texte focalisable).
export const playSmIdle = face(sm, idle)
// « Passer Pro » : playSm en violet (#1a1033 sur #a78bfa, lib/contrast.test.ts).
export const proCta = raised(sm, 'bg-[#a78bfa] text-[#1a1033] shadow-[0_5px_0_#6d4fd6] active:shadow-[0_2px_0_#6d4fd6]')
// Bouton secondaire à icône et libellé (M .btn-line) : le contour de ghost, centré, semi-gras.
export const line = outlined('justify-center gap-2 px-4 text-sm font-semibold')
// Bouton à icône et libellé qui devient une icône seule de 44 px au téléphone (libellé en max-md:sr-only chez l'appelant) : lineSm,
// « Nommer chef » et « Exclure » d'un membre de guilde (M .tbl .gerer), le tri de /global-collection (M .tool-btn).
export const iconOnlyMd = 'max-md:w-11 max-md:justify-center max-md:px-0'
// line en iconOnlyMd : Message et Échanger d'une ligne d'ami (M .ami .acts), Échanger et Défier de l'en-tête d'un fil (M .fil-h .acts),
// « Rechercher » de /global-collection.
export const lineSm = `${line} ${iconOnlyMd}`
// line en accent (M .btn-line.ok : « Accepter » d'une offre d'échange) : accent clair sur l'accent à 10 %, 18 % au survol (lib/contrast.test.ts).
export const okLine = outlined('justify-center gap-2 px-4 text-sm font-semibold', 'border-[var(--color-accent)]/60 bg-[var(--color-accent)]/10 text-[var(--color-accent-light)] hover:bg-[var(--color-accent)]/18')
// line en rouge (M .btn-danger : « Refuser » un défi) : red-300 sur red-400 à 8 % (lib/contrast.test.ts) ; le rouge plein reste à danger.
export const dangerLine = outlined('justify-center gap-2 px-4 text-sm font-semibold', 'border-red-400/50 bg-red-400/8 text-red-300 hover:bg-red-400/16')
// line en violet (M .pro-line : « Voir l'abonnement » du Paquet PRO du jour), violet-300 sur le panneau (lib/contrast.test.ts).
export const proLine = outlined('justify-center gap-2 px-4 text-sm font-semibold', 'border-violet-400/55 text-violet-300 hover:bg-violet-500/15')
// ghost en petit texte, toujours 44 px de haut.
export const ghostSm = outlined('px-3 text-xs font-medium')
// Teinte de l'accent doux : contour à 40 %, fond à 10 %. soft, et le total « n différentes » du profil d'un autre (une pastille, sans survol).
export const softTone = 'border-[var(--color-accent)]/40 bg-[var(--color-accent)]/10'
// Accent doux de 44 px, en 13 px : softTone, 20 % au survol. Partagé par claim et pill.
const soft = (inner: string) => `inline-flex min-h-11 items-center gap-1.5 border ${softTone} ${inner} text-[13px] whitespace-nowrap transition-colors hover:bg-[var(--color-accent)]/20`
// « Réclamer » : accent doux ; inactif en aria-disabled pendant sa requête.
export const claim = soft('rounded-xl px-3 font-[family-name:var(--font-heading)] font-bold text-[var(--color-accent-light)] aria-disabled:cursor-progress aria-disabled:opacity-80')
// Bouton d'icône seule, 44 × 44 : aria-label obligatoire.
export const iconBtn = 'inline-flex size-11 items-center justify-center rounded-xl hover:bg-[var(--color-surface-light)]'
// iconBtn au contour de line (M .icon-btn.line) : boutons d'en-tête du détail d'une enchère.
export const iconLine = outlined('size-11 justify-center')
// État aria-pressed="true" d'une bascule : accent à 15 % (pressedTone), contour à 50 % ; line ou iconBtn remplissent en plus leur icône.
const pressedTone = 'aria-pressed:bg-[var(--color-accent)]/15 aria-pressed:text-[var(--color-accent-light)]'
export const pressed = `aria-pressed:border-[var(--color-accent)]/50 ${pressedTone} aria-pressed:[&_svg]:fill-current`
// Pastille bascule (M .pill.news, « Nouvelles ») : accent doux en rond, texte de la page au repos ; pressée, pressedTone et contour plein
// (M .pill[aria-pressed]) ; sans icône remplie (une horloge perdrait ses aiguilles).
export const pill = `${soft('rounded-full px-4 font-semibold tabular-nums')} ${pressedTone} aria-pressed:border-[var(--color-accent)]`
// Lien accent dans une phrase, en ligne (exempt des 44 px) ; toujours souligné : sa couleur seule ne le distingue pas du texte (WCAG 1.4.1).
export const linkAccent = 'font-semibold text-[var(--color-accent-light)] underline underline-offset-2'
// Lien étiré sur son parent `relative` (pied de la barre latérale, menu d'avatar) : la zone de clic et l'anneau de focus couvrent le bloc.
export const stretched = 'after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-[var(--color-accent)]'
// Bouton plat sans contour, de 44 px : surface au survol ; inactif en aria-disabled pendant sa requête : curseur d'attente, opacité 80 %.
// shape : affichage, écart, arrondi ; tone : texte à /80, plein au survol. Partagé par quiet et les éléments du menu « … » de /friends.
export const flat = (shape: string, tone = 'text-[var(--color-foreground)]/80 hover:text-[var(--color-foreground)]') => `${shape} min-h-11 items-center px-3 text-sm font-medium ${tone} transition-colors hover:bg-[var(--color-surface-light)] aria-disabled:cursor-progress aria-disabled:opacity-80`
// Bouton discret sans contour (M .btn-ghost) : icône et libellé. « Annuler » et « Message à X » d'une offre d'échange.
export const quiet = flat('inline-flex gap-2 rounded-xl')
// Action d'en-tête de page (M .help, .quitter) : quiet, sur une ligne ; au téléphone, icône seule de 44 px (libellé en max-sm:sr-only
// chez l'appelant). « Comment ça marche ? » (HelpDialog), « Abandonner » de l'arène.
export const headerAction = `${quiet} shrink-0 whitespace-nowrap max-sm:w-11 max-sm:justify-center max-sm:px-0`
