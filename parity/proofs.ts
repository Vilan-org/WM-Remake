// Tenu à la main : une entrée par page (R§2), règle (R§5) et sélecteur (R§6.8) du recap ; parity/matrix.ts vérifie chaque clé et chaque preuve.
// `ok` : « conf. » au recap, pour la valeur que nous tenons. « prob. », « inc. », sans confiance, ou jamais capturé (R§9.3 n° 15) : `inféré`.

export type Statut = 'ok' | 'inféré' | 'à fournir par l\'exploitant' | 'non repris' | 'comparé à l\'original'
/** `texte` : présent tel quel dans `fichier` (chaînes TypeScript recollées et sans échappement, voir `lire`).
 * D'un test SQL, préférer la valeur attendue au message d'échec, qui peut dire le contraire de la règle. */
export type Preuve = { fichier: string; texte: string }
export type Ligne = { cle: string; statut: Statut; preuves: Preuve[]; note?: string }

const JAMAIS_VUE = 'route confirmée ; écran jamais capturé : disposition et textes sont les nôtres'
const SELECTEURS = 'e2e/selectors.spec.ts'
const PAQUETS = 'supabase/tests/22_packs.test.sql'
const MARCHE = 'supabase/tests/27_market.test.sql'
const ECHANGES = 'supabase/tests/28_trades.test.sql'
const SOCIAL = 'supabase/tests/29_social.test.sql'
const BATAILLES = 'supabase/tests/31_battles.test.sql'
const GUILDES = 'supabase/tests/34_guilds.test.sql'

export const proofs: readonly Ligne[] = [
  // R§2.1, pages publiques
  { cle: '§2.1 `/`', statut: 'ok', preuves: [{ fichier: 'e2e/shell.spec.ts', texte: 'accueil : tapis et pause, échelle des raretés, sections, appel final' }] },
  { cle: '§2.1 `/signup`', statut: 'ok', preuves: [{ fichier: 'e2e/auth.spec.ts', texte: 'inscription → code par courriel → /pulls' }, { fichier: 'e2e/auth.spec.ts', texte: 'cases non cochées → envoi impossible' }] },
  { cle: '§2.1 `/login`', statut: 'ok', preuves: [{ fichier: 'e2e/auth.spec.ts', texte: 'connexion → next restauré' }] },
  { cle: '§2.1 `/callback`', statut: 'inféré', preuves: [{ fichier: 'e2e/auth.spec.ts', texte: '/callback : jeton d\'un autre type refusé, sans session' }], note: 'route vue indexée ; écran jamais décrit' },
  { cle: '§2.1 `/forgot-password`', statut: 'ok', preuves: [{ fichier: 'e2e/auth.spec.ts', texte: 'mot de passe oublié → lien → nouveau mot de passe → connexion' }] },
  { cle: '§2.1 `/reset-password`', statut: 'ok', preuves: [{ fichier: 'e2e/auth.spec.ts', texte: 'lien de réinitialisation invalide → « Lien invalide ou expiré »' }] },
  { cle: '§2.1 `/verify-email`', statut: 'ok', preuves: [{ fichier: 'e2e/auth.spec.ts', texte: '/verify-email sans adresse → liens vers connexion et inscription' }], note: 'adresse gardée dans l\'onglet, jamais dans l\'URL : un nouvel onglet ne l\'a plus ; où l\'original la lit est inconnu' },
  { cle: '§2.1 `/rules`', statut: 'ok', preuves: [{ fichier: 'e2e/legal.spec.ts', texte: '/rules : neuf sections' }], note: 'neuf sections comme l\'original ; le texte est le nôtre' },
  { cle: '§2.1 `/terms`, `/privacy`', statut: 'à fournir par l\'exploitant', preuves: [{ fichier: 'e2e/legal.spec.ts', texte: '/terms : mentions légales à compléter, marque et version' }, { fichier: 'e2e/legal.spec.ts', texte: '/privacy : responsable à compléter, CNIL, conservation et droits' }], note: 'mentions légales et responsable du traitement ; le reste du texte est le nôtre' },
  { cle: '§2.1 `/register`, `/auth`, `/legal`, `/cgu`, `/cgv`, `/mentions`', statut: 'non repris', preuves: [], note: 'hypothèse d\'un outil tiers, jamais observée' },

  // R§2.2, application connectée
  { cle: '§2.2 `/pulls`', statut: 'ok', preuves: [{ fichier: 'e2e/pulls.spec.ts', texte: 'repos : stock, compte à rebours, barre de 10, Ouvrir, Pro du jour, aide' }] },
  { cle: '§2.2 `/pull`', statut: 'inféré', preuves: [{ fichier: 'contract/spec/gate.ts', texte: '/pull → 308 /pulls' }], note: 'peut-être un simple préfixe de /pulls : redirigé, la vérification se fait sur /pulls' },
  { cle: '§2.2 `/collection`', statut: 'ok', preuves: [{ fichier: 'e2e/collection.spec.ts', texte: 'grille et pagination' }, { fichier: 'e2e/collection.spec.ts', texte: 'recherche : focus au chargement, filtrage serveur avec délai' }] },
  { cle: '§2.2 `/global-collection`', statut: 'ok', preuves: [{ fichier: 'e2e/global-collection.spec.ts', texte: 'catalogue : en-tête, totaux par rareté, grille sans marqueur de possession, tri, recherche' }] },
  { cle: '§2.2 `/trades` (+ `/trades/{id}`)', statut: 'ok', preuves: [{ fichier: 'e2e/trades.spec.ts', texte: '/trades : trois onglets, « Reçues » actif' }], note: 'la liste ; le détail d\'un échange n\'a jamais été capturé et reste inféré' },
  { cle: '§2.2 `/marketplace`', statut: 'ok', preuves: [{ fichier: 'e2e/marketplace.spec.ts', texte: 'en-tête, sous-titre, cinq onglets comptés (Parcourir actif)' }] },
  { cle: '§2.2 `/marketplace/{auctionId}`', statut: 'inféré', preuves: [{ fichier: 'e2e/marketplace.spec.ts', texte: 'détail : h1, mise préremplie à 10, « Miser » → toast' }, { fichier: 'e2e/marketplace.spec.ts', texte: 'enchère inconnue → « Auction not found » et « Retour au marché »' }], note: 'h1, « Miser », historique et « Auction not found » confirmés ; page jamais capturée en entier' },
  { cle: '§2.2 `/battle` (+ `/battle/{uuid}`)', statut: 'inféré', preuves: [{ fichier: 'e2e/battle.spec.ts', texte: 'défi au clavier : h1 « Contre <ami> » (E14)' }], note: JAMAIS_VUE },
  { cle: '§2.2 `/guild`', statut: 'inféré', preuves: [{ fichier: 'e2e/guild.spec.ts', texte: 'sans guilde ni invitation : h1 et titre, les deux phrases, « Aucune invitation. »' }], note: `${JAMAIS_VUE}, comme les réponses des écritures de guilde et le 404 « Tu n'es dans aucune guilde »` },
  { cle: '§2.2 `/friends`', statut: 'inféré', preuves: [{ fichier: 'e2e/friends.spec.ts', texte: 'h1 « Amis », #friend-list-search rendu une seule fois, onglets « Mes amis » et « Demandes »' }], note: JAMAIS_VUE },
  { cle: '§2.2 `/dms`', statut: 'inféré', preuves: [{ fichier: 'e2e/dms.spec.ts', texte: 'fil au clavier : « Aucun message pour l\'instant. », « Salut » puis Entrée → la bulle' }], note: JAMAIS_VUE },
  { cle: '§2.2 `/profile`, `/profile/{username}`', statut: 'inféré', preuves: [{ fichier: 'e2e/profile.spec.ts', texte: 'soi : h1 = son pseudo, « Membre depuis <mois année> »' }, { fichier: 'e2e/profile.spec.ts', texte: 'inconnu public, une copie en vitrine : sa Card' }], note: JAMAIS_VUE },
  { cle: '§2.2 `/achievements`', statut: 'inféré', preuves: [{ fichier: 'e2e/achievements.spec.ts', texte: 'h1, titre, cinq catégories dans l\'ordre, 51 succès' }], note: JAMAIS_VUE },
  { cle: '§2.2 `/leaderboard`', statut: 'inféré', preuves: [{ fichier: 'e2e/leaderboard.spec.ts', texte: 'h1, titre, Joueurs sélectionné, Victoires et Cette semaine pressés' }], note: JAMAIS_VUE },
  { cle: '§2.2 `/settings`', statut: 'inféré', preuves: [{ fichier: 'e2e/settings.spec.ts', texte: 'préférences : images sensibles, sons et profil public enregistrés' }], note: 'écran jamais capturé ; « Mes données », « Supprimer mon compte », « Abonnement » et leurs textes sont les nôtres' },
  { cle: '§2.2 *(overlay)* Notifications', statut: 'inféré', preuves: [{ fichier: SELECTEURS, texte: 'button[type="button"][aria-label="Notifications"]' }, { fichier: 'e2e/notifications.spec.ts', texte: 'trois échanges reçus : badge lu par PostgREST, panneau au clavier, marquage un par un puis en bloc' }], note: 'cloche et badge confirmés ; panneau et textes jamais capturés, comme ceux des ventes et des échanges annulés par l\'équipe' },
  { cle: '§2.2 *(overlay)* Boutique / PRO', statut: 'inféré', preuves: [{ fichier: 'e2e/shop.spec.ts', texte: 'boutique au dessin « jeu » : solde dans l\'en-tête, deux offres' }], note: 'jamais capturée : textes de la boutique, de l\'abonnement et des notifications de paiement inférés' },
  { cle: '§2.2 `/home`, `/market`, `/settings` d\'E', statut: 'non repris', preuves: [], note: 'écrans propres à une extension tierce, absents de la navigation d\'origine' },

  // R§5.1, paquets
  { cle: '§5.1 Taille d\'un paquet', statut: 'ok', preuves: [{ fichier: PAQUETS, texte: '"pack_size":5' }, { fichier: PAQUETS, texte: '(select count(*) from public.user_cards where user_id = u) = 5' }] },
  { cle: '§5.1 Régénération gratuite', statut: 'ok', preuves: [{ fichier: 'supabase/tests/21_regen.test.sql', texte: 'p.packs_last_regen_at + interval \'600 seconds\'' }] },
  { cle: '§5.1 Régénération Pro/VIP', statut: 'inféré', preuves: [{ fichier: 'supabase/tests/21_regen.test.sql', texte: 'now() + interval \'180 seconds\'' }], note: 'trois minutes selon plusieurs sources, aucune constante du serveur lue' },
  { cle: '§5.1 Réserve maximale', statut: 'ok', preuves: [{ fichier: 'supabase/tests/21_regen.test.sql', texte: 'p.packs_remaining = 10 and p.packs_last_regen_at is null and wm.next_regen_at(p) is null' }] },
  { cle: '§5.1 Calcul', statut: 'ok', preuves: [{ fichier: 'supabase/tests/21_regen.test.sql', texte: 'régénération de sync_profile_packs non écrite' }] },
  { cle: '§5.1 Premier paquet', statut: 'inféré', preuves: [{ fichier: 'supabase/tests/21_regen.test.sql', texte: 'packs_remaining = 10 and packs_last_regen_at is null' }], note: 'dix paquets au départ : vu seulement chez un clone' },
  { cle: '§5.1 Révélation', statut: 'inféré', preuves: [{ fichier: PAQUETS, texte: 'cartes non triées : ' }, { fichier: 'e2e/pulls.spec.ts', texte: 'une L déclenche la cinématique' }], note: 'meilleure carte en dernier ; paliers d\'animation recréés' },
  { cle: '§5.1 Limite courte', statut: 'inféré', preuves: [{ fichier: PAQUETS, texte: '(d ->> \'retry_after\')::timestamptz = now() + interval \'1 second\'' }], note: 'mécanisme confirmé ; une seconde entre deux ouvertures est notre valeur' },
  { cle: '§5.1 Limite quotidienne', statut: 'inféré', preuves: [{ fichier: PAQUETS, texte: 'Limite quotidienne de paquets atteinte' }], note: 'mécanisme et texte confirmés ; 600 par jour est notre valeur' },
  { cle: '§5.1 Vérification humaine', statut: 'ok', preuves: [{ fichier: 'supabase/tests/20_accounts.test.sql', texte: 'vérification humaine mal enregistrée' }, { fichier: PAQUETS, texte: 'vérification expirée acceptée' }] },
  { cle: '§5.1 Paquet Pro du jour', statut: 'inféré', preuves: [{ fichier: PAQUETS, texte: '"pro_daily":{"size":15,"exclude":["C"]' }, { fichier: 'e2e/pulls.spec.ts', texte: 'Pro du jour : Récupérer → révélation de 15 cartes' }], note: 'taille et absence de commune lues dans une seule source' },
  { cle: '§5.1 Paquets spéciaux et « grâce »', statut: 'inféré', preuves: [{ fichier: PAQUETS, texte: 'paquet réclamé encore proposé' }, { fichier: PAQUETS, texte: 'dotation réclamée deux fois' }], note: 'sens inconnu : paquets offerts par l\'équipe, une fois par joueur' },
  { cle: '§5.1 Cotes de rareté', statut: 'inféré', preuves: [{ fichier: 'supabase/tests/25_pool.test.sql', texte: 'rareté : χ² = %s' }], note: 'jamais publiées : tirage uniforme sur le catalogue, le même en Pro' },
  { cle: '§5.1 Brillante (shiny)', statut: 'inféré', preuves: [{ fichier: PAQUETS, texte: '"shiny":{"rate":0.01,"scope":["L"]}' }], note: 'drapeau confirmé ; 1 % des légendaires tirées, taux à confirmer' },

  // R§5.2, rareté et statistiques
  { cle: '§5.2 Seuils (vues humaines mensuelles de l\'article fr.wikipedia)', statut: 'ok', preuves: [{ fichier: 'lib/rarity.test.ts', texte: 'rarityForViews : le seuil appartient à la rareté supérieure (R§5.2)' }] },
  { cle: '§5.2 Fenêtre de calcul', statut: 'inféré', preuves: [{ fichier: 'catalog/src/pipeline.test.ts', texte: 'chaque ligne : rareté des vues, ATK, DEF et Q-Score bornés, résumé ≤ 600, titre sans _, dates du run' }], note: 'mois civil précédent, sous le libellé « Vues (30j) »' },
  { cle: '§5.2 Recalcul', statut: 'ok', preuves: [{ fichier: 'supabase/tests/26_catalog_merge.test.sql', texte: 'rareté de la carte ou de la copie' }] },
  { cle: '§5.2 Variante d\'une carte', statut: 'ok', preuves: [{ fichier: PAQUETS, texte: 'jsonb_build_object(\'card_id\', card_id, \'is_shiny\', is_shiny, \'count\', n)' }, { fichier: MARCHE, texte: '{"summary":{"R":{"average":11,"count":2},"UR":{"average":7,"count":1}},"window":200}' }], note: 'première preuve : carte et brillance ; seconde : la même carte dans deux raretés' },
  { cle: '§5.2 ATK / DEF', statut: 'inféré', preuves: [{ fichier: 'catalog/src/compute.test.ts', texte: 'statsV1 : q_score, ATK et DEF (D§10.1)' }], note: 'longueur pour l\'ATK, qualité pour la DEF : principe confirmé ; formule jamais publiée, la nôtre' },
  { cle: '§5.2 Q-Score', statut: 'inféré', preuves: [{ fichier: 'components/card/CardModal.test.tsx', texte: 'méta Q-Score (deux décimales, point : R19)' }], note: 'affichage confirmé ; sens inconnu, calcul à nous' },
  { cle: '§5.2 Affichage des nombres', statut: 'ok', preuves: [{ fichier: 'lib/format.test.ts', texte: 'formatInt : fr-FR, espace fine insécable U+202F entre les milliers' }] },
  { cle: '§5.2 Contenu de la carte', statut: 'ok', preuves: [{ fichier: 'components/card/CardModal.test.tsx', texte: 'lien Wikipédia et ligne de licence' }, { fichier: 'components/card/Card.test.tsx', texte: 'sans image_url → emblème' }], note: 'sans image, l\'emblème de notre marque remplace le logo d\'origine' },

  // R§5.3, économie
  { cle: '§5.3 Défausse', statut: 'ok', preuves: [{ fichier: 'supabase/tests/23_collection.test.sql', texte: 'wm.discard(u, a) = \'{"balance":11}\'::jsonb' }, { fichier: 'supabase/tests/23_collection.test.sql', texte: 'Entre 1 et 50 cartes par défausse' }], note: 'solde de 10 avant, 11 après une copie' },
  { cle: '§5.3 Succès', statut: 'inféré', preuves: [{ fichier: 'supabase/tests/35_achievements.test.sql', texte: 'solde + 10' }], note: 'réclamés à la main, une seule fois ; montants de 39 succès inventés (§5.8)' },
  { cle: '§5.3 Batailles', statut: 'inféré', preuves: [{ fichier: BATAILLES, texte: '"reward_win":50,"reward_loss":10' }], note: 'montants non confirmés' },
  { cle: '§5.3 Ventes aux enchères', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: '\'crédit du vendeur\'' }], note: 'aucune commission : aucune source n\'en documente' },
  { cle: '§5.3 Réservation des mises', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: 'jsonb_build_array(a, \'bid\', \'bid:\' || m1, -10)' }, { fichier: MARCHE, texte: 'jsonb_build_array(a, \'refund\', \'refund:\' || m1, 10)' }], note: 'débit à la mise, remboursement à la surenchère' },
  { cle: '§5.3 Achats', statut: 'inféré', preuves: [{ fichier: 'lib/shop.test.ts', texte: 'catalogue : 2 500 WB à 4,99, Pro à 9,99 par mois' }], note: 'sans recharge de paquets (écart E18-boutique)' },
  { cle: '§5.3 Valeur', statut: 'ok', preuves: [{ fichier: 'e2e/shop.spec.ts', texte: 'Les wikibidous et les cartes n\'ont aucune valeur monétaire. Un achat est définitif.' }] },
  { cle: '§5.3 Prix suggéré', statut: 'inféré', preuves: [{ fichier: 'components/card/SellBox.test.tsx', texte: 'card-frame, « Mise de départ » à 10 (nombre, min 1)' }, { fichier: MARCHE, texte: '"sales_summary_window":200' }], note: '10 par défaut, moyenne des 200 dernières ventes' },

  // R§5.4, abonnement Pro
  { cle: '§5.4 Prix', statut: 'inféré', preuves: [{ fichier: 'lib/shop.test.ts', texte: 'catalogue : 2 500 WB à 4,99, Pro à 9,99 par mois' }], note: 'Stripe en mode test' },
  { cle: '§5.4 Drapeaux', statut: 'inféré', preuves: [{ fichier: PAQUETS, texte: 'VIP non éligible' }, { fichier: MARCHE, texte: 'VIP refusé' }], note: 'différence inconnue : un VIP a chez nous les droits Pro, sans abonnement' },
  { cle: '§5.4 Avantages', statut: 'inféré', preuves: [{ fichier: 'components/shop/ShopOffers.test.tsx', texte: 'avantages lus des règles, mot pour mot, et seulement ceux-là' }, { fichier: 'lib/shop.test.ts', texte: 'aucune promesse de meilleures cotes (D:102)' }], note: 'ni meilleures cotes ni cosmétiques' },

  // R§5.5, enchères
  { cle: '§5.5 Création', statut: 'ok', preuves: [{ fichier: MARCHE, texte: 'copie restée dans user_cards' }, { fichier: MARCHE, texte: 'pas la plus ancienne' }] },
  { cle: '§5.5 Prix de départ (« Mise de départ »)', statut: 'ok', preuves: [{ fichier: MARCHE, texte: 'mise de départ invalide' }] },
  { cle: '§5.5 Durées', statut: 'ok', preuves: [{ fichier: 'components/card/SellBox.test.tsx', texte: 'six durées dans l\'ordre, seul « 1 h » pressé' }, { fichier: MARCHE, texte: 'durée invalide' }], note: '24 h accepté par l\'API pour les données migrées, jamais proposé' },
  { cle: '§5.5 Ventes simultanées', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: 'Limite de 5 enchères actives atteinte' }, { fichier: MARCHE, texte: 'Limite de 10 enchères actives atteinte' }], note: 'sources en conflit : 5 en gratuit, 10 en Pro' },
  { cle: '§5.5 Première mise', statut: 'ok', preuves: [{ fichier: MARCHE, texte: 'Mise trop basse (minimum 100 wikibidous)' }] },
  { cle: '§5.5 Mise suivante minimale', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: 'minimum après 100' }], note: 'sources en conflit : 110 après 100 (l\'une dit 111)' },
  { cle: '§5.5 Anti-snipe', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: 'seconde mise dans la fenêtre' }, { fichier: MARCHE, texte: '30 s restantes' }], note: 'moins de 10 s de la fin : une minute de plus' },
  { cle: '§5.5 Auto-enchère', statut: 'ok', preuves: [{ fichier: MARCHE, texte: 'Tu es déjà en tête' }] },
  { cle: '§5.5 Annulation', statut: 'ok', preuves: [{ fichier: MARCHE, texte: 'Une enchère en cours ne peut pas être retirée' }, { fichier: MARCHE, texte: 'étiquettes sur la copie rendue' }] },
  { cle: '§5.5 Baisse de prix', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: 'Le prix ne peut être baissé qu\'\'après la moitié de la durée' }, { fichier: MARCHE, texte: 'Le prix a déjà été baissé une fois' }], note: 'lue dans une seule source' },
  { cle: '§5.5 Règlement', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: 'vendeur crédité plusieurs fois' }], note: 'statuts confirmés ; tâche planifiée et règlement à la lecture sont notre mécanisme' },
  { cle: '§5.5 Historique public', statut: 'ok', preuves: [{ fichier: 'e2e/marketplace.spec.ts', texte: '« Analyse du marché » : résumé pour tous ; joueur gratuit → « Fonction réservée aux membres Pro » ; un Pro voit les ventes' }] },
  { cle: '§5.5 Anti-bot du marché', statut: 'inféré', preuves: [{ fichier: MARCHE, texte: 'rafale de paquets acceptée' }, { fichier: MARCHE, texte: '"market_bid_burst":{"count":10,"window_s":60}' }], note: 'verrou commun aux mises, aux ventes et aux paquets confirmé ; les seuils sont des estimations' },
  { cle: '§5.5 Onglets', statut: 'ok', preuves: [{ fichier: 'e2e/marketplace.spec.ts', texte: 'en-tête, sous-titre, cinq onglets comptés (Parcourir actif)' }] },

  // R§5.6, échanges
  { cle: '§5.6 Qui', statut: 'inféré', preuves: [{ fichier: ECHANGES, texte: 'Vous devez être amis pour échanger' }] },
  { cle: '§5.6 Contenu', statut: 'inféré', preuves: [{ fichier: ECHANGES, texte: 'Au plus 100 cartes par côté' }, { fichier: ECHANGES, texte: '10 000 WB demandés à B' }], note: 'plafonds lus dans une seule source' },
  { cle: '§5.6 Contre-offre', statut: 'inféré', preuves: [{ fichier: ECHANGES, texte: 'lien enfant' }] },
  { cle: '§5.6 Actions', statut: 'inféré', preuves: [{ fichier: ECHANGES, texte: 'refus ou annulation d\'\'un échu' }], note: 'délai d\'expiration inconnu : sept jours chez nous' },
  { cle: '§5.6 Verrous', statut: 'inféré', preuves: [{ fichier: ECHANGES, texte: 'copie verrouillée défaussée' }, { fichier: ECHANGES, texte: 'seconde copie libre de X' }] },
  { cle: '§5.6 Atomicité', statut: 'ok', preuves: [{ fichier: 'supabase/tests/17_trades_concurrency.test.sh', texte: 'acceptation bloquée : état changé' }, { fichier: ECHANGES, texte: 'jsonb_array_length(items) = 200' }], note: 'une seule transaction : rien ne change si elle échoue ; 100 cartes par côté passent, sans l\'échec de l\'original au-delà de 30' },
  { cle: '§5.6 Limites quotidiennes', statut: 'inféré', preuves: [{ fichier: ECHANGES, texte: '"trade_limits":{"cards":100,"wb":10000,"expiry_h":168}' }], note: 'inconnues : aucun quota par jour chez nous' },
  { cle: '§5.6 Message', statut: 'ok', preuves: [{ fichier: 'e2e/trades.spec.ts', texte: 'détail : le destinataire voit « Message à <initiateur> »' }] },

  // R§5.7, batailles
  { cle: '§5.7 Lancement', statut: 'inféré', preuves: [{ fichier: BATAILLES, texte: 'défi de 25 h' }, { fichier: BATAILLES, texte: 'inactivité : vainqueur' }, { fichier: BATAILLES, texte: 'Vous devez être amis pour vous défier' }], note: '24 h pour accepter, 48 h d\'inactivité' },
  { cle: '§5.7 Deck', statut: 'ok', preuves: [{ fichier: BATAILLES, texte: '\'currentHp\', 1800, \'maxHp\', 1800' }] },
  { cle: '§5.7 Tour', statut: 'inféré', preuves: [{ fichier: BATAILLES, texte: '{"damageDealt": 333, "wrong": 1, "total": 3, "allCorrect": false}' }], note: 'formule des dégâts confirmée ; trois questions par tour, à confirmer' },
  { cle: '§5.7 Victoire', statut: 'ok', preuves: [{ fichier: BATAILLES, texte: '\'PV bruts\'' }, { fichier: BATAILLES, texte: 'dernier défenseur, challenger' }] },
  { cle: '§5.7 Quiz', statut: 'inféré', preuves: [{ fichier: 'supabase/tests/32_quiz.test.sql', texte: '\'banques template\'' }], note: 'méthode inconnue : banques de trois à six questions, modèles de phrases et difficulté indépendante de la rareté sont les nôtres' },
  { cle: '§5.7 Quota', statut: 'inféré', preuves: [{ fichier: BATAILLES, texte: '"quota_free":3,"quota_pro":10' }], note: 'dix en Pro : notre valeur' },
  { cle: '§5.7 Récompenses', statut: 'inféré', preuves: [{ fichier: BATAILLES, texte: '"reward_loss":10,"guild_points_win":500' }], note: 'montants non confirmés' },

  // R§5.8, guildes, social, progression
  { cle: '§5.8 Adhésion', statut: 'ok', preuves: [{ fichier: GUILDES, texte: 'Vous devez être amis pour inviter ce joueur' }, { fichier: GUILDES, texte: 'Aucune invitation de cette guilde' }] },
  { cle: '§5.8 Gouvernance', statut: 'inféré', preuves: [{ fichier: GUILDES, texte: 'Seul le chef de la guilde peut faire cela' }, { fichier: GUILDES, texte: 'l\'\'ancien chef peut partir' }], note: 'lue dans une seule source ; la réponse de chaque écriture est la nôtre' },
  { cle: '§5.8 Limites de texte', statut: 'inféré', preuves: [{ fichier: GUILDES, texte: 'Un nom de guilde fait au plus 40 caractères' }, { fichier: GUILDES, texte: 'Une description fait au plus 280 caractères' }, { fichier: GUILDES, texte: '1 000 passe' }] },
  { cle: '§5.8 Entraide', statut: 'inféré', preuves: [{ fichier: GUILDES, texte: 'copie passée à B, sans étoile' }, { fichier: GUILDES, texte: 'don du lendemain' }], note: 'un don reçu par jour, compté en jour UTC du receveur' },
  { cle: '§5.8 Classement des guildes', statut: 'inféré', preuves: [{ fichier: GUILDES, texte: 'wb lundi' }, { fichier: 'supabase/tests/36_leaderboard.test.sql', texte: '\'saison\'' }, { fichier: 'supabase/tests/36_leaderboard.test.sql', texte: 'plafond 100' }], note: 'rang partagé à égalité puis ordre des noms, 100 guildes, 50 membres par page : nos choix' },
  { cle: '§5.8 Classement général', statut: 'inféré', preuves: [{ fichier: 'supabase/tests/36_leaderboard.test.sql', texte: 'me égalité' }, { fichier: 'supabase/tests/36_leaderboard.test.sql', texte: '\'G17\'' }], note: 'formule inconnue : victoires, cartes et légendaires ; un profil privé y figure (G17)' },
  { cle: '§5.8 Succès', statut: 'inféré', preuves: [{ fichier: 'supabase/tests/35_achievements.test.sql', texte: 'les 12 connus' }, { fichier: 'supabase/tests/35_achievements.test.sql', texte: '39 inférés' }], note: '39 succès sur 51 inventés (G8) : titres, seuils et récompenses de 10 à 100, à remplacer par ceux de l\'exploitant' },
  { cle: '§5.8 Vitrine', statut: 'ok', preuves: [{ fichier: SOCIAL, texte: 'emplacement hors de 0 à 3' }] },
  { cle: '§5.8 Profil', statut: 'inféré', preuves: [{ fichier: SOCIAL, texte: 'profil privé lu par un tiers' }, { fichier: SOCIAL, texte: '\'bio de 280 caractères\'' }] },
  { cle: '§5.8 Amis', statut: 'ok', preuves: [{ fichier: ECHANGES, texte: '\'moins de 2 caractères\'' }, { fichier: ECHANGES, texte: 'demande croisée' }], note: 'aucune limite d\'amis posée : son existence est incertaine' },
  { cle: '§5.8 Messages privés', statut: 'inféré', preuves: [{ fichier: SOCIAL, texte: 'Vous devez être amis pour vous écrire' }, { fichier: SOCIAL, texte: '\'2 000 émojis\'' }] },
  { cle: '§5.8 Signalement', statut: 'inféré', preuves: [{ fichier: SOCIAL, texte: 'une seule ligne A → B' }, { fichier: SOCIAL, texte: '\'500 caractères\'' }], note: '« Signaler l\'image » confirmé ; l\'administration et ses textes (pluriels compris) sont les nôtres' },
  { cle: '§5.8 Outils de collection', statut: 'ok', preuves: [{ fichier: 'supabase/tests/23_collection.test.sql', texte: 'étiquette ET sans étiquette' }, { fichier: 'e2e/collection.spec.ts', texte: 'tri et rareté, gardés dans l\'adresse' }] },
  { cle: '§5.8 Notifications', statut: 'ok', preuves: [{ fichier: 'contract/spec/notifications.ts', texte: 'trois non-lues, {} avec la même Idempotency-Key deux fois → updated 3 deux fois' }, { fichier: 'e2e/settings.spec.ts', texte: '« Messages » puis « Activer » → un abonnement' }] },
  { cle: '§5.8 Compte', statut: 'ok', preuves: [{ fichier: 'supabase/tests/20_accounts.test.sql', texte: 'Pseudo invalide (3 à 24 caractères)' }, { fichier: 'supabase/tests/20_accounts.test.sql', texte: 'Confirme avoir au moins 18 ans et accepte les conditions.' }] },

  // R§5.9, sans confiance au recap
  { cle: '§5.9 Horloge', statut: 'inféré', preuves: [{ fichier: 'lib/clock.test.ts', texte: 'serverNow suit l\'en-tête Date, et ignore une réponse sans Date' }] },
  { cle: '§5.9 Fuseau', statut: 'inféré', preuves: [{ fichier: 'lib/tz.test.ts', texte: 'garde un fuseau IANA valide' }, { fichier: PAQUETS, texte: 'jour de Paris non utilisé' }], note: 'Europe/Paris sans fuseau valide' },
  { cle: '§5.9 Temps réel', statut: 'inféré', preuves: [{ fichier: 'e2e/trades.spec.ts', texte: 'polling 20 s : l\'offre focalisée annulée ailleurs sort de « Reçues »' }], note: 'relecture périodique, sans WebSocket : celui de l\'original n\'est pas confirmé' },

  // R§6.8, sélecteurs lus par les extensions
  { cle: '§6.8 `#marketplace-auction-<uuid>`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'id #marketplace-auction-<id> unique dans tout le document' }] },
  { cle: '§6.8 `a.card-frame[href^="/marketplace/"]`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: ':scope > a.card-frame.block.p-3' }] },
  { cle: '§6.8 `div[class*="glow-"]` + `h3`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'div[class*="glow-"]:not(:has(h3))' }] },
  { cle: '§6.8 `.card-frame`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'main .card-frame' }] },
  { cle: '§6.8 `input[placeholder="Rechercher par titre ou catégorie..."]`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'input[placeholder="Rechercher par titre ou catégorie..."]' }] },
  { cle: '§6.8 `input[aria-label="Mise de départ"]`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'input[aria-label="Mise de départ"]' }] },
  { cle: '§6.8 `[role=tablist][aria-label="Vue de la carte"]`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: '[role=tablist][aria-label="Vue de la carte"]' }] },
  { cle: '§6.8 `button[aria-label="Ajouter aux favoris"]` / `"Retirer des favoris"`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'button[aria-label="Ajouter aux favoris"], button[aria-label="Retirer des favoris"]' }] },
  { cle: '§6.8 `aria-label="Retirer l\'étiquette X"`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: '[aria-label="Retirer l\'étiquette filet"]' }] },
  { cle: '§6.8 `placeholder="Ajouter une étiquette…"`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'input[placeholder="Ajouter une étiquette…"]' }] },
  { cle: '§6.8 `button[aria-label="Voir le détail de l\'échange"]`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'button[aria-label="Voir le détail de l\'échange"]' }] },
  { cle: '§6.8 `aria-label="Trier les cartes"`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'select[aria-label="Trier les cartes"]' }], note: 'une liste native, pas un bouton (écart R28)' },
  { cle: '§6.8 `aria-label="Fermer"`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: '[aria-label="Fermer"]' }] },
  { cle: '§6.8 `aria-label="Notifications"`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'button[type="button"][aria-label="Notifications"]' }], note: 'une seule cloche, au lieu de deux (écart E9)' },
  { cle: '§6.8 `span[title=<titre>]` (puces d\'échange « R · … »)', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'offer.locator(\'span[title]\')' }] },
  { cle: '§6.8 `time[datetime]`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'a time[datetime].text-amber-600.tabular-nums' }] },
  { cle: '§6.8 `p.truncate` (« Vendu par »)', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'tile.locator(\'a p.truncate\')' }] },
  { cle: '§6.8 `#signup-form`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'form#signup-form' }] },
  { cle: '§6.8 `#username`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: '\'#username\', \'#email\', \'#password\'' }] },
  { cle: '§6.8 `#password`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: '\'#username\', \'#email\', \'#password\'' }] },
  { cle: '§6.8 `#signup-otp-code`', statut: 'ok', preuves: [{ fichier: 'e2e/auth.spec.ts', texte: 'const otp = page.locator(\'#signup-otp-code\')' }] },
  { cle: '§6.8 `#email`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: '\'#username\', \'#email\', \'#password\'' }] },
  { cle: '§6.8 `#friend-list-search`', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'page.locator(\'#friend-list-search\')' }] },
  { cle: '§6.8 `[style*="--color-rarity"]`', statut: 'ok', preuves: [{ fichier: 'components/card/Card.test.tsx', texte: 'badge de rareté : couleur, encre et lueur d\'origine' }] },
  { cle: '§6.8 texte « Carte N / 5 »', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'Carte ${n} / 5' }] },
  { cle: '§6.8 tuile `div[class*=rounded-2xl][class*=overflow-hidden][class*=cursor-pointer]`, avec `h3`, `div.mt-auto` et `top-[N%]` (T)', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'relative rounded-2xl overflow-hidden cursor-pointer' }, { fichier: SELECTEURS, texte: 'absolute top-[45%] left-0 right-0 bottom-0' }, { fichier: 'components/card/Card.test.tsx', texte: 'p de description et div.mt-auto' }] },
  { cle: '§6.8 `.wm-belt-card` (landing)', statut: 'ok', preuves: [{ fichier: SELECTEURS, texte: 'page.locator(\'.wm-belt-card\')' }] },
]
