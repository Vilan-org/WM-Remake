// Écarts admis avec l'original (D§8.4) : un par écart observable. Lu aussi par `node` (matrice, comparateur) : aucun import.
// Une clé JSON de plus a une entrée par route ; un comportement vu à plusieurs endroits, une seule, sur la route la plus parlante.
// S = docs/suivi.md, D = la spec et R = docs/rea-recap.md, lignes au commit 9a4d676 : `git show 9a4d676:docs/suivi.md` rend le texte d'origine, tests compris.
// « 2540:9 » = supabase/migrations/2540_*.sql, ligne 9.
export type EcartAdmis = {
  id: string // stable : 'E9', 'R20', 'D-1'…
  route: string // clé de routeKey, page ('/pulls') ou '*'
  ecart: string // ce qu'un client voit
  raison: string
  source: string // 'S:154', 'D:697'… ligne au moment de la reprise
}

const JEU = 'Interface « jeu » du M6c, validée par l\'utilisateur le 2026-12-06 avec les maquettes'

export const allowedDiffs: readonly EcartAdmis[] = [
  // En tête : le seul écart qui change le sens d'une donnée lue par un outil tiers.
  {
    id: 'S-249', route: 'GET /api/cards',
    ecart: 'En liste de souhaits (`wishlist=1`) et dans « Pas encore à moi » (`missing=1`), sans recherche, `rarityCounts` compte les cartes de cette liste et non celles du pool, et `total` est leur nombre (des seules raretés demandées, avec un filtre `rarity`) au lieu de null ; la page du catalogue ne change pas.',
    raison: 'Le décompte affiché est celui de la liste que le joueur regarde ; un outil qui le lirait comme la taille du pool serait trompé.',
    source: 'S:249',
  },

  // D:697-711, dans l'ordre de la spec.
  {
    id: 'D-1', route: 'GET /api/marketplace/{}',
    ecart: 'Une enchère échue est réglée en 15 s au plus, au lieu d\'1 à 2 min : `status` quitte `active` plus tôt.',
    raison: 'Règlement par une tâche de la base toutes les 10 s, et par la première lecture du détail.',
    source: 'D:697',
  },
  {
    id: 'D-2', route: 'GET /api/marketplace',
    ecart: '`card_id` ne rend que les enchères de cette carte ; l\'original en rend aussi d\'autres.',
    raison: 'Le filtre d\'origine est relevé comme peu fiable (R§3.5) : aucun client ne peut compter sur les lignes en trop.',
    source: 'D:698',
  },
  {
    id: 'D-3', route: '*',
    ecart: 'Les modales portent `role="dialog"` et `aria-modal`, gardent le focus et se ferment par Échap.',
    raison: 'Accessibilité (D§8.6) ; le portail `div.fixed.inset-0` reste.',
    source: 'D:699',
  },
  {
    id: 'D-4-liste', route: 'GET /api/marketplace',
    ecart: 'Champ `min_next_bid` en plus sur chaque enchère, onglets de `mine=1` compris.',
    raison: 'Le serveur dit la prochaine mise acceptée : trois formules différentes circulent chez les clients (R§5.5).',
    source: 'D:700',
  },
  {
    id: 'D-4-detail', route: 'GET /api/marketplace/{}',
    ecart: 'Champ `min_next_bid` en plus sur l\'enchère.',
    raison: 'Comme D-4-liste.',
    source: 'D:700',
  },
  {
    id: 'D-4-mise', route: 'POST /api/marketplace/{}/bid',
    ecart: 'Champ `min_next_bid` en plus dans la réponse d\'une mise.',
    raison: 'Comme D-4-liste.',
    source: 'D:700',
  },
  {
    id: 'D-4-reglement', route: 'POST /api/marketplace/{}/settle',
    ecart: 'Champ `min_next_bid` en plus sur l\'enchère réglée.',
    raison: 'Comme D-4-liste.',
    source: 'D:700',
  },
  {
    id: 'D-5', route: '*',
    ecart: 'Les fonds de rareté des cartes sont en CSS : ni `img[alt=""]` de fond, ni `/commun.png` et les cinq autres fichiers.',
    raison: 'Aucune image d\'origine copiée.',
    source: 'D:701',
  },
  {
    id: 'D-6', route: 'GET /api/marketplace',
    ecart: 'Les lectures publiques du marché sont en cache : liste vieille de 3 s au plus, détail de 2 s, résumé des ventes d\'une carte de 2 min.',
    raison: 'Une même lecture sert tous les joueurs ; mises et règlements lisent toujours la base.',
    source: 'D:702',
  },
  {
    id: 'D-7', route: '*',
    ecart: 'En-tête facultatif `Idempotency-Key` sur les écritures : la même clé rejoue pendant 24 h la réponse gardée.',
    raison: 'Un nouvel essai après un délai dépassé n\'agit pas deux fois.',
    source: 'D:703',
  },
  {
    id: 'D-8', route: 'GET /api/my-collection',
    ecart: '`pendingTradeCardIds` réunit les ids du catalogue et les ids des copies engagées dans un échange.',
    raison: 'Les clients relevés testent l\'un ou l\'autre (R§10.1 n° 4) : les deux lectures passent.',
    source: 'D:704',
  },
  {
    id: 'D-9', route: 'GET /api/marketplace',
    ecart: '`won` de `mine=1` rend tous les gains, par pages de 50 (`wonHasMore`), et non une fenêtre glissante.',
    raison: 'L\'historique tronqué est un incident connu de l\'original (R§1.4).',
    source: 'D:705',
  },
  {
    id: 'D-10', route: 'GET rest/v1/cards',
    ecart: '`pageviews` compte le mois civil précédent, sous le libellé inchangé « Vues (30j) ».',
    raison: 'Toute la rareté du catalogue se calcule sur une même fenêtre.',
    source: 'D:706',
  },
  {
    id: 'D-11', route: '*',
    ecart: 'Limites par joueur et 429 que l\'original n\'a pas ou qui n\'y sont pas relevés, au corps `{error, retry_after}` avec `Retry-After`.',
    raison: 'La base et le solde des joueurs sont protégés sans vérification humaine de plus ; les valeurs sont dans `wm.config`.',
    source: 'D:707',
  },
  {
    id: 'D-12', route: 'POST /api/packs/open',
    ecart: '`owned_copies` est toujours un tableau `[{card_id, is_shiny, count}]`, jamais un objet par id de carte.',
    raison: 'Deux formes sont relevées (R§3.1) ; le tableau est celle de la réponse réelle.',
    source: 'D:708',
  },
  {
    id: 'D-13', route: 'GET /api/my-collection',
    ecart: 'L\'ordre est stable : à égalité de tri, la copie la plus récente d\'abord, puis l\'id.',
    raison: 'Sans ordre total, une page répète ou saute des copies.',
    source: 'D:709',
  },
  {
    id: 'D-14', route: 'GET /api/my-collection',
    ecart: '`sort` accepte aussi `atk`, `def` et `starred`.',
    raison: 'L\'interface d\'origine propose ces tris, sans que leurs paramètres soient connus (R§10.1 n° 8).',
    source: 'D:710',
  },
  {
    id: 'D-15', route: 'GET /api/cards',
    ecart: 'Paramètre `missing=1` en plus : les cartes que le joueur n\'a pas.',
    raison: '« Pas encore à moi » est filtré par le serveur, sur tout le catalogue.',
    source: 'D:711',
  },

  // Contrat, avant le M6c.
  {
    id: 'S-59', route: 'POST rest/v1/rpc/sync_profile_packs',
    ecart: 'Un compte neuf a 10 paquets (`packs_remaining`), et non un seul.',
    raison: 'Décision de l\'utilisateur du 2026-10-26 (`start_packs` de `wm.config`) ; la dotation d\'origine est incertaine (R§5.1).',
    source: 'S:59',
  },
  {
    id: 'R20', route: '*',
    ecart: 'Dans la modale de carte, ATK et DEF sont en `red-400` et `blue-400`, l\'extrait en `neutral-900/90` et la méta en `/60`.',
    raison: 'Contraste (D§8.6) ; ces classes ne sont pas des sélecteurs de R§6.8.',
    source: 'S:106',
  },
  {
    id: 'S-109', route: '*',
    ecart: 'Le badge de la cloche est à côté de `button[aria-label="Notifications"]`, pas dedans.',
    raison: 'Un nombre visible absent du nom figé lève `label-content-name-mismatch` (axe) ; le sélecteur du contrat reste vrai.',
    source: 'S:109',
  },
  {
    id: 'R24', route: '/collection',
    ecart: 'Quand un filtre de rareté est posé, les autres pastilles sont en `opacity-80` et non `opacity-50` (aussi au catalogue et au marché).',
    raison: 'Contraste : le rose de SR tomberait sous le seuil.',
    source: 'S:110',
  },
  {
    id: 'R28', route: '/global-collection',
    ecart: '« Trier les cartes » est un `select` natif, pas un bouton (aussi dans `/collection`).',
    raison: 'Le recap retient l\'`aria-label` comme sélecteur, pas l\'élément.',
    source: 'S:111',
  },
  {
    id: 'M4b-5', route: 'GET /api/profile/{}',
    ecart: 'Le profil privé d\'un tiers répond 200 réduit, sans `bio`, au lieu d\'être masqué.',
    raison: 'Un refus rendrait « Ajouter en ami » inatteignable ; pseudo et avatar sont déjà dans la recherche d\'amis.',
    source: 'S:112',
  },
  {
    id: 'S-112-presence', route: 'GET /api/profile/{}',
    ecart: '`lastSeenAt` n\'est jamais rendu à la racine : la présence est dans `profile` (`last_seen_at`, `online`), pour un ami ou pour un membre de la même guilde si le profil est public.',
    raison: 'Vie privée : jamais à un inconnu, ni à soi, et le joueur peut masquer sa présence.',
    source: 'S:112',
  },
  {
    id: 'M4b-6', route: 'PATCH /api/profile/{}',
    ecart: 'Choisir pour avatar une carte en `nsfw_image` est refusé en 400, comme une carte en `hide_image`.',
    raison: 'Un avatar se montre à tous, sans le filtre des images sensibles.',
    source: 'S:113',
  },
  {
    id: 'S-114-liste', route: 'GET /api/battles',
    ecart: 'Clés en plus `rules` (dont `guild_points_win`), `expires_at` et `idle_at` ; une bataille close est rendue sans `game_state`.',
    raison: 'L\'écran lit règles et échéances au lieu de les écrire en dur ; la liste relue toutes les 15 s reste légère.',
    source: 'S:114, S:121',
  },
  {
    id: 'S-114-detail', route: 'GET /api/battles/{}',
    ecart: 'Clés en plus `rules`, `reward`, `expires_at`, `idle_at`, et dans `game_state` `players[].cards` et `guildPoints`.',
    raison: 'L\'arène montre les cartes gelées, les échéances et les gains sans autre lecture.',
    source: 'S:114, S:121',
  },
  {
    id: 'S-114-action', route: 'PATCH /api/battles/{}',
    ecart: 'Chaque action rend la bataille entière, avec les mêmes clés en plus que S-114-detail.',
    raison: 'Comme S-114-detail.',
    source: 'S:114, S:121',
  },
  {
    id: 'S-114-deck', route: 'GET /api/battles/{}',
    ecart: 'Pendant `deck_selection`, le deck de l\'adversaire n\'est pas rendu.',
    raison: 'Le second à choisir aurait l\'avantage.',
    source: 'S:114',
  },
  {
    id: 'S-114-creation', route: 'POST /api/battles',
    ecart: 'La réponse porte les deux formes à la fois : `{battle: {id}, id}`.',
    raison: 'R§3.9 relève l\'une ou l\'autre ; chaque client trouve la sienne.',
    source: 'S:114',
  },
  {
    id: 'S-115', route: 'PATCH /api/battles/{}',
    ecart: '409 « La bataille a changé : relis-la avant d\'abandonner. » quand un abandon porte `expect` et que la bataille a changé de phase ; sans `expect`, rien ne change.',
    raison: 'Un abandon confirmé comme une annulation ne devient pas une défaite.',
    source: 'S:115',
  },
  {
    id: 'S-121-invites', route: 'GET /api/guilds',
    ecart: 'Clé en plus `invites` : les invitations reçues.',
    raison: 'Aucune route relevée ne les liste, alors que R§3.10 permet d\'en refuser une.',
    source: 'S:121',
  },
  {
    id: 'S-121-season', route: 'GET /api/guilds/leaderboard',
    ecart: 'Clé en plus `season` (numéro de semaine).',
    raison: 'Le libellé de la saison est calculé une fois, par la base.',
    source: 'S:121',
  },
  {
    id: 'S-121-copies', route: 'GET /api/guilds/home',
    ecart: 'Clé en plus `my_copies` sur chaque souhait d\'un autre membre : les copies que je peux donner.',
    raison: 'Le donneur choisit sa copie.',
    source: 'S:121',
  },
  {
    id: 'S-121-unlocked', route: 'POST /api/achievements/check',
    ecart: 'Clé en plus `unlocked` : le nombre de succès débloqués par cet appel.',
    raison: 'Les compteurs de la coquille ne sont relus que si un succès vient d\'être débloqué.',
    source: 'S:121',
  },
  {
    id: 'S-121-date', route: 'GET rest/v1/user_achievements',
    ecart: 'Colonne en plus `unlocked_at`, visible avec `select=*`.',
    raison: 'Les succès récents du profil sont datés.',
    source: 'S:121',
  },
  {
    id: 'S-128', route: '/terms',
    ecart: 'Les pages légales (aussi `/privacy`), `/forgot-password` et `/verify-email` disent « tu », et non « vous ».',
    raison: 'Une seule voix dans toute l\'app (A11 du M6a).',
    source: 'S:128, S:200',
  },
  {
    id: 'S-129-pseudo', route: '*',
    ecart: 'Un compte supprimé s\'affiche « Joueur supprimé <8 hex> », et non `supprime-<8 hex>`.',
    raison: 'Lisible chez ses interlocuteurs, et impossible à prendre : un pseudo n\'a ni espace ni « é ».',
    source: 'S:129',
  },
  {
    id: 'S-129-ventes', route: 'GET /api/marketplace/{}',
    ecart: 'Les ventes d\'un compte supprimé sont dénouées aussitôt, au lieu d\'aller au bout.',
    raison: 'La suppression est immédiate : ni délai de grâce, ni tâche quotidienne.',
    source: 'S:129',
  },
  {
    id: 'S-133', route: 'POST /api/packs/open',
    ecart: 'Un joueur sous restriction reçoit un 403 avec `activity_blocked_until` ; la modération ne pose jamais `packs_blocked_until`.',
    raison: 'Une restriction refuse toutes les écritures, paquets compris (G3 du M6a).',
    source: 'S:133',
  },
  {
    id: 'S-134', route: '/terms',
    ecart: 'Une nouvelle version des conditions n\'est pas présentée aux comptes existants.',
    raison: 'Chaque compte garde la version envoyée à son inscription (G16 du M6a).',
    source: 'S:134',
  },
  {
    id: 'S-135', route: '/leaderboard',
    ecart: 'Un compte supprimé reste au classement des joueurs, sous « Joueur supprimé <8 hex> ».',
    raison: 'Les batailles des autres restent vraies ; la ligne du compte est gardée sans donnée personnelle (G1 du M6a).',
    source: 'S:135',
  },
  {
    id: 'S-141', route: 'POST rest/v1/rpc/get_my_profile',
    ecart: 'Un abonnement impayé (`past_due`) rend `is_pro` faux tout de suite, sans période de grâce.',
    raison: 'Pro = abonnement `active` ou `trialing` (D:626, G4 du M6b).',
    source: 'S:141',
  },
  {
    id: 'M7-checkout', route: 'POST /api/stripe/checkout',
    ecart: '429 à la onzième demande de paiement dans l\'heure.',
    raison: 'Chaque demande crée une session chez Stripe.',
    source: '2540:9, 2540:78',
  },
  {
    id: 'M7-portail', route: 'POST /api/stripe/portal',
    ecart: '429 à la trente et unième ouverture du Portail dans l\'heure.',
    raison: 'Même limite que le paiement, plus large : un joueur doit pouvoir résilier.',
    source: '2540:9, 2540:105',
  },

  // Contrat, clés ajoutées par le M6c (« Ajouts du M6c » de docs/suivi.md) : relevé par `git diff 0896352..bbec190 -- contract/spec`, plus les deux colonnes de 2410.
  {
    id: 'M6c-profil-courant', route: 'POST rest/v1/rpc/get_my_profile',
    ecart: 'Clés en plus `collection_seen_at` et `collection_seen_prev_at`, la fonction rendant toute la ligne du profil.',
    raison: 'Le compteur de la Collection part de la dernière visite.',
    source: 'S:317',
  },
  {
    id: 'M6c-paquet', route: 'POST /api/packs/open',
    ecart: 'Sur chaque carte tirée, clés en plus `pageviews` et `owned_copies` (ce nombre, distinct du tableau du premier niveau : D-12).',
    raison: 'La révélation dit les vues de la carte et le nombre d\'exemplaires possédés.',
    source: 'S:327, S:328',
  },
  {
    id: 'M6c-pro-du-jour', route: 'POST /api/packs/pro-daily',
    ecart: 'Sur chaque carte tirée, clés en plus `pageviews` et `owned_copies`.',
    raison: 'Comme M6c-paquet.',
    source: 'S:327, S:328',
  },
  {
    id: 'M6c-special', route: 'POST /api/packs/special',
    ecart: 'Sur chaque carte tirée, clés en plus `pageviews` et `owned_copies`.',
    raison: 'Comme M6c-paquet.',
    source: 'S:327, S:328',
  },
  {
    id: 'M6c-grace', route: 'POST /api/packs/grace',
    ecart: 'Sur chaque carte tirée, clés en plus `pageviews` et `owned_copies`.',
    raison: 'Comme M6c-paquet.',
    source: 'S:327, S:328',
  },
  {
    id: 'M6c-marche', route: 'GET /api/marketplace',
    ecart: 'Clé en plus `avatar_url` dans `seller` et `current_bidder` ; avec `mine=1`, clé en plus `reserved` (somme des mises en tête du joueur).',
    raison: 'Les tuiles montrent les avatars, et le solde dit ce qui est réservé, toutes pages comprises.',
    source: 'S:388, S:405',
  },
  {
    id: 'M6c-enchere', route: 'GET /api/marketplace/{}',
    ecart: 'Clé en plus `avatar_url` dans `seller`, dans `current_bidder` et dans le `bidder` de chaque mise.',
    raison: 'L\'historique des mises montre les avatars.',
    source: 'S:405',
  },
  {
    id: 'M6c-reglement', route: 'POST /api/marketplace/{}/settle',
    ecart: 'Clé en plus `avatar_url` dans `seller` et `current_bidder` de l\'enchère réglée.',
    raison: 'Même objet que M6c-enchere.',
    source: 'S:405',
  },
  {
    id: 'M6c-ventes', route: 'GET /api/marketplace/cards/{}/sales',
    ecart: 'Avec `scope=summary`, clé en plus `window` : le nombre de ventes de la moyenne.',
    raison: 'L\'écran dit « Moyenne des N dernières ventes » sans écrire N en dur.',
    source: 'S:406',
  },
  {
    id: 'M6c-echanges', route: 'GET /api/trades',
    ecart: 'Clé en plus `avatar_url` dans `initiator` et `recipient` ; dans la carte de chaque élément, clés en plus `category`, `atk`, `def`, `hide_image` et `nsfw_image`.',
    raison: 'La liste montre de vraies cartes, drapeaux de modération compris, et les avatars.',
    source: 'S:384, S:385',
  },
  {
    id: 'M6c-echange', route: 'GET /api/trades/{}',
    ecart: 'Mêmes clés en plus que M6c-echanges (`avatar_url`, `category`, `atk`, `def`, `hide_image`, `nsfw_image`), et sur mes éléments seulement `my_count` et `my_on_sale`.',
    raison: 'Le détail dit combien d\'exemplaires il me reste.',
    source: 'S:384, S:385, S:386',
  },
  {
    id: 'M6c-echange-creation', route: 'POST /api/trades',
    ecart: 'Mêmes clés en plus que M6c-echanges (`avatar_url`, `category`, `atk`, `def`, `hide_image`, `nsfw_image`).',
    raison: 'Même objet que M6c-echanges.',
    source: 'S:384, S:385',
  },
  {
    id: 'M6c-echange-action', route: 'PATCH /api/trades/{}',
    ecart: 'Mêmes clés en plus que M6c-echanges (`avatar_url`, `category`, `atk`, `def`, `hide_image`, `nsfw_image`) dans l\'échange rendu.',
    raison: 'Même objet que M6c-echanges.',
    source: 'S:384, S:385',
  },
  {
    id: 'M6c-amis', route: 'GET /api/friends',
    ecart: 'Dans `requester` et `addressee`, clés en plus `pro` et `guild` (ami, ou profil public), `last_seen_at` et `online` (ami qui ne masque pas sa présence).',
    raison: 'La liste montre la pastille PRO, la guilde et qui est en ligne ; R§3.7 relève l\'absence de présence dans ce corps.',
    source: 'S:419, S:434',
  },
  {
    id: 'M6c-amis-demande', route: 'POST /api/friends',
    ecart: 'Dans `requester` et `addressee`, clés en plus `pro` et `guild` (profil public).',
    raison: 'Même objet que M6c-amis.',
    source: 'S:419',
  },
  {
    id: 'M6c-amis-reponse', route: 'PATCH /api/friends/{}',
    ecart: 'Dans `requester` et `addressee`, clés en plus `pro`, `guild`, `last_seen_at` et `online`.',
    raison: 'Même objet que M6c-amis.',
    source: 'S:419, S:434',
  },
  {
    id: 'M6c-profil', route: 'GET /api/profile/{}',
    ecart: 'Clés en plus `stats`, `rank` et `recent_achievements` (nulles pour un profil privé lu par un tiers), `pro` et `guild` dans `profile`, `created_at` dans `friendship`.',
    raison: 'La page montre statistiques, rang, succès récents et date de la demande d\'ami.',
    source: 'S:419, S:421, S:426, S:427',
  },
  {
    id: 'M6c-profil-edition', route: 'PATCH /api/profile/{}',
    ecart: 'Clés en plus `stats`, `rank` et `recent_achievements`, et dans `profile` `pro` et `guild`.',
    raison: 'Même corps que M6c-profil.',
    source: 'S:419, S:426, S:427',
  },
  {
    id: 'M6c-messages', route: 'GET /api/chat',
    ecart: 'Clé en plus `last_sender_id` sur chaque conversation.',
    raison: '« Toi : » précède l\'aperçu quand le dernier message est de soi.',
    source: 'S:425',
  },
  {
    id: 'M6c-notifications', route: 'GET /api/notifications',
    ecart: 'Dans `data` d\'une notification d\'enchère ou de souhait, clés en plus `rarity`, `image_url`, `hide_image` et `nsfw_image` ; type en plus `achievement_unlocked`, dont `data` porte `achievement_id` et `title`.',
    raison: 'La cloche montre la vignette de la carte, à sa modération du moment, et annonce un succès.',
    source: 'S:325, S:428, S:433',
  },
  {
    id: 'M6c-batailles', route: 'GET /api/battles',
    ecart: 'Clé en plus `avatar_url` dans `challenger` et `opponent`, clé `end_reason` sur chaque bataille, et `summary` (PV de chacun) sur une bataille close.',
    raison: 'Le lobby montre les avatars et dit l\'issue et la cause de la fin.',
    source: 'S:360, S:361',
  },
  {
    id: 'M6c-bataille', route: 'GET /api/battles/{}',
    ecart: 'Clés en plus `my_answers`, `views` et `challenge_limit` au premier niveau, `end_reason` sur la bataille et `avatar_url` dans `challenger` et `opponent`.',
    raison: 'L\'arène garde mes réponses au rechargement et dit les vues de mes cartes et mes défis du jour.',
    source: 'S:360, S:361, S:363, S:365, S:366',
  },
  {
    id: 'M6c-bataille-action', route: 'PATCH /api/battles/{}',
    ecart: 'Mêmes clés en plus que M6c-bataille (`my_answers`, `views`, `challenge_limit`, `end_reason`, `avatar_url`) ; après une réponse, clé en plus `evidence` : la phrase source, nulle tant que le tour n\'est pas clos.',
    raison: 'Comme M6c-bataille ; la source se lit une fois la réponse sans effet sur la suite.',
    source: 'S:360, S:361, S:363, S:364, S:365, S:366',
  },
  {
    id: 'M6c-guilde', route: 'GET /api/guilds',
    ecart: 'Clés en plus `week_members` (points de la semaine) et `online_count` ; dans chaque entrée d\'`invites`, clés `inviter_avatar_url`, `member_count` et `rank`.',
    raison: 'L\'accueil de la guilde et les invitations se lisent sans autre requête.',
    source: 'S:423, S:424, S:436',
  },
  {
    id: 'M6c-guilde-creation', route: 'POST /api/guilds',
    ecart: 'La guilde créée est rendue comme par GET, avec les mêmes clés en plus (`invites`, `week_members`, `online_count`).',
    raison: 'Même corps que M6c-guilde.',
    source: 'S:423, S:424, S:436',
  },
  {
    id: 'M6c-guilde-entree', route: 'POST /api/guilds/join',
    ecart: 'La guilde rejointe est rendue comme par GET, avec les mêmes clés en plus (`invites`, `week_members`, `online_count`).',
    raison: 'Même corps que M6c-guilde.',
    source: 'S:423, S:424, S:436',
  },
  {
    id: 'M6c-guilde-membres', route: 'GET /api/guilds/members',
    ecart: 'Sur chaque membre, clés en plus `avatar_url`, `pro`, `guild`, `rank`, `wins`, `wb`, `points` et `karma`, et `last_seen_at` et `online` quand sa présence est montrée.',
    raison: 'Le tableau des membres dit la semaine de chacun.',
    source: 'S:419, S:422, S:434',
  },
  {
    id: 'M6c-guilde-classement', route: 'GET /api/guilds/leaderboard',
    ecart: 'Clé en plus `mine` : la ligne de ma guilde, même hors du haut du classement, ma part et la guilde de devant.',
    raison: '« Ta guilde » est juste au-delà des lignes affichées.',
    source: 'S:413',
  },

  // Interface « jeu » (M6c).
  {
    id: 'E1', route: '*',
    ecart: 'La barre latérale range ses liens en quatre familles (`div[role="group"]` : Jouer, Échanger, Progresser, Communauté), et non dans l\'ordre de R§2.2 ; `nav.hidden a` en compte toujours 13, aux mêmes classes.',
    raison: JEU,
    source: 'S:146',
  },
  {
    id: 'E2', route: '*',
    ecart: 'Profil et Paramètres sont au pied de la barre latérale (`.side-foot`) : avatar, pseudo, pastille PRO et roue.',
    raison: JEU,
    source: 'S:147',
  },
  {
    id: 'E3', route: '*',
    ecart: 'Au téléphone, la barre basse a cinq onglets (Paquets, Collection, Bataille, Échanges, Marché), sans bouton « Plus » ni sa feuille.',
    raison: JEU,
    source: 'S:148',
  },
  {
    id: 'E4', route: '*',
    ecart: 'Au téléphone, les autres pages s\'ouvrent par l\'avatar de l\'en-tête (`button.avatar-btn[aria-label="Menu"]`), dans un `<dialog>` « Menu ».',
    raison: JEU,
    source: 'S:149',
  },
  {
    id: 'E5', route: '*',
    ecart: 'Au bureau, le solde est au pied de la barre latérale ; en haut à droite au téléphone seulement. `button[title="Ouvrir la boutique"]` existe deux fois, un seul visible.',
    raison: JEU,
    source: 'S:150',
  },
  {
    id: 'E6', route: '*',
    ecart: 'Sept entrées de navigation portent un compteur (« 9+ » dès 10, nombre exact pour Paquets), frère du lien et jamais dedans.',
    raison: JEU,
    source: 'S:151',
  },
  {
    id: 'E7', route: '/pulls',
    ecart: 'À la révélation, la carte arrive de dos puis se retourne en 3D (`div.retourne`), dans `section.ceremony[data-rarete]` au fond, à l\'aura et au son du palier, au lieu du pivot depuis la tranche ; `div.animate-card-flip`, `reveal-glow-*` et `div.glow-l` restent.',
    raison: JEU,
    source: 'S:152',
  },
  {
    id: 'E8', route: '/pulls',
    ecart: 'Panneau « Objectifs du jour » en tête de la colonne : trois objectifs payés en wikibidous et, les trois atteints, un paquet offert hors réserve.',
    raison: `${JEU} ; change l'économie : des wikibidous et un paquet de plus par jour.`,
    source: 'S:153',
  },
  {
    id: 'E9', route: '*',
    ecart: 'Une seule cloche, au lieu de deux : en tête de la barre latérale au bureau, dans l\'en-tête au téléphone, son panneau ancré dessous. Le sous-titre « n non lues » compte les 50 lignes affichées, donc moins que la réalité au-delà.',
    raison: JEU,
    source: 'S:154, S:302',
  },
  {
    id: 'E10', route: '*',
    ecart: 'Surfaces, rayons, typographie et boutons neufs : classes `.panel` (toujours avec `card-frame`), `.panel-h`, `.eyebrow`, `.big` et `.stat`, jetons `--color-accent-edge` et `--color-coin` ; aucun jeton renommé.',
    raison: JEU,
    source: 'S:155',
  },
  {
    id: 'E11-edition', route: '/settings',
    ecart: 'Avatar, bio et visibilité s\'éditent dans `/settings`, section « Profil », et non sur `/profile` ; un sommaire « Sections des paramètres » remplace l\'onglet « Général ».',
    raison: JEU,
    source: 'S:156',
  },
  {
    id: 'E11-vue', route: '/profile',
    ecart: 'La page montre son propre profil (héros, vitrine, statistiques, succès récents) ; la vitrine s\'édite dans la modale « Ma vitrine », enregistrée en une fois.',
    raison: JEU,
    source: 'S:157',
  },
  {
    id: 'E12', route: '/achievements',
    ecart: 'Un succès non atteint porte la pastille « Pas encore atteint », et non le texte « Verrouillé ».',
    raison: JEU,
    source: 'S:158',
  },
  {
    id: 'E13', route: '/battle/{}',
    ecart: 'En fin de partie, « Revanche » envoie tout de suite un défi au même adversaire, compté dans les défis du jour, au lieu du lien « Nouveau défi » vers `/battle`.',
    raison: JEU,
    source: 'S:159',
  },
  {
    id: 'E14', route: '/battle/{}',
    ecart: 'Le `main h1` est « Contre <pseudo> », et non « Bataille ».',
    raison: JEU,
    source: 'S:160',
  },
  {
    id: 'E15', route: '/trades/new',
    ecart: 'Les copies à échanger se lisent par pages de 12 (« ← Précédent / Page n / m / Suivant → »), au lieu d\'une liste allongée par « Charger la suite ».',
    raison: JEU,
    source: 'S:161',
  },
  {
    id: 'E16', route: '/friends',
    ecart: '« Voir le profil », « Défier » et « Retirer de mes amis » passent dans un menu « Autres actions pour <pseudo> » ; amis et demandes sont en deux onglets. « Message » et « Échanger » restent sur la ligne.',
    raison: JEU,
    source: 'S:162',
  },
  {
    id: 'E17', route: '/trades',
    ecart: '« Message à <pseudo> » est un lien vers `/dms?with=<id>`, voisin du bouton de l\'offre ; au téléphone, « à <pseudo> » n\'est que lu tant que l\'offre attend.',
    raison: JEU,
    source: 'S:163',
  },
  {
    id: 'E18-stock', route: '/pulls',
    ecart: 'À stock vide, aucun achat de paquets : « Plus de paquets disponibles », puis « Attends le prochain paquet gratuit. »',
    raison: 'Recharge reportée par l\'utilisateur le 2026-12-06 (« pas maintenant »).',
    source: 'S:164',
  },
  {
    id: 'E18-boutique', route: '*',
    ecart: 'La boutique a deux offres, l\'abonnement Pro et un paquet de wikibidous : ni recharge de paquets, ni « meilleures chances de rareté ».',
    raison: 'Recharge et chances reportées par l\'utilisateur le 2026-12-06 (« pas maintenant »).',
    source: 'S:165',
  },
  {
    id: 'E19-revelation', route: '/pulls',
    ecart: 'Un grand bouton « Suivante » (nom « Carte suivante », puis « Continuer »), jamais désactivé, remplace le bouton rond et « Encore N cartes », devenu un texte ; des mini-cartes remplacent les points, noms « Aller à la carte N » gardés ; l\'en-tête de la page sort de la vue.',
    raison: JEU,
    source: 'S:166',
  },
  {
    id: 'E19-recap', route: '/pulls',
    ecart: 'Récapitulatif titré « Ton paquet » dans la région « Récapitulatif », une carte par copie (un `div[class*="glow-"]` chacune), « Ouvrir un autre paquet » en premier à la tabulation.',
    raison: JEU,
    source: 'S:167',
  },
  {
    id: 'V11', route: '*',
    ecart: 'U+202F avant `;`, `!` et `?` et entre les milliers, U+00A0 avant `:`, dans tous les textes visibles ; le JSON du serveur ne change pas. Liste blanche, à l\'espace d\'origine : « Carte k / n : … » (aria-live), « Carte N / n », « Recherche active : pas de décompte par rareté ni de total exact », « Rechercher par titre ou catégorie... », « Ajouter une étiquette… », « Mise de départ », « Vue de la carte », « Ajouter aux favoris », « Retirer des favoris », « Retirer l\'étiquette X », « Voir le détail de l\'échange », « Trier les cartes », « Fermer », « Notifications », « Page introuvable ».',
    raison: 'Typographie française, décision de l\'utilisateur du 2026-12-06 ; les chaînes lues par les extensions (R§6.8) gardent leur forme exacte.',
    source: 'S:168',
  },
  {
    id: 'S-173', route: '/marketplace',
    ecart: 'Sous 640 px, `a.card-frame.block.p-3` garde sa classe `p-3`, mais sans effet (`max-sm:p-0`) : une extension qui mesure ce padding le voit.',
    raison: 'Deux tuiles par rangée dès 360 px.',
    source: 'S:173',
  },
  {
    id: 'S-187', route: '/profile/{}',
    ecart: 'Le h1, le pseudo, est en `font-extrabold` et non `font-bold`, sans `inline-flex items-center gap-2` ni icône.',
    raison: JEU,
    source: 'S:187',
  },
  {
    id: 'R-106-guilde', route: '/',
    ecart: 'La guilde d\'exemple de l\'accueil s\'appelle « Les Bibliophiles », et non « Les Encyclopédistes ».',
    raison: JEU,
    source: 'R:106',
  },
  {
    id: 'R-106-concours', route: '/',
    ecart: 'L\'accueil n\'a pas de section sur les concours.',
    raison: 'Les concours sont hors du périmètre : rien n\'en est connu.',
    source: 'R:106, D:43',
  },
  {
    id: 'S-369', route: '/trades',
    ecart: 'Une offre récente porte une date relative (« il y a 3 h », « hier »), et non la date courte (« 20 sept. »), qui vient ensuite ; `time[datetime]` ne change pas.',
    raison: JEU,
    source: 'S:369',
  },
  {
    id: 'R-128', route: '/marketplace',
    ecart: 'Les compteurs des onglets sont en pastille : « Mes ventes n / 5 », « Mes enchères n » et « Historique n », au lieu de « Mes ventes (n/5) », « Mes enchères (n) » et « Historique (n) ».',
    raison: JEU,
    source: 'R:128',
  },
]
