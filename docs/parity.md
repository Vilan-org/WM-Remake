# Matrice de parité

Fichier généré par `node parity/matrix.ts` et vérifié en CI (`--check`) : ne pas le modifier à la main. Les pages, les règles et les sélecteurs
sont tenus dans `parity/proofs.ts` ; les routes viennent des specs de contrat. R : `docs/rea-recap.md`.

Routes : 31 conformes à une forme observée · 59 inférées · 0 comparée à l'original
Écarts admis : 106 (parity/allowed-diffs.ts)

- **ok** : l'élément est observé (« conf. » au recap) et un test le tient chez nous ; une route est jugée sur sa forme seule.
- **inféré** : notre valeur ou notre écran, à confirmer par l'exploitant ; la preuve dit seulement ce que nous faisons.
- **à fournir par l'exploitant** : un texte que lui seul peut donner.
- **non repris** : absent de l'original selon le recap, donc absent chez nous.
- **comparé à l'original** : comparaison faite et consignée dans `docs/verifications.md`.

Les routes de R§3.7 à §3.10, jamais captées en session, restent inférées même « conf. » (C34) ; les quatre chemins GoTrue (§3.11) ne sont pas
comptés. La preuve d'une route est le premier cas de sa spec de contrat, hors refus sans session ; le même fichier porte les autres cas.

Dans un `.sql` ou un `.sh`, le texte cité est souvent le message affiché quand l'assertion échoue : il nomme alors le cas vérifié
(« 30 s restantes »), ou dit le contraire de ce que le test prouve (« copie restée » prouve que la copie est partie).

Limite : une preuve est un texte présent dans le fichier cité. La matrice ne lance rien ; un test sauté compterait comme preuve.

## Pages (R§2)

| Élément du recap | Statut | Preuve | Note |
|---|---|---|---|
| §2.1 `/` | ok | e2e/shell.spec.ts : `accueil : tapis et pause, échelle des raretés, sections, appel final` |  |
| §2.1 `/signup` | ok | e2e/auth.spec.ts : `inscription → code par courriel → /pulls`<br>e2e/auth.spec.ts : `cases non cochées → envoi impossible` |  |
| §2.1 `/login` | ok | e2e/auth.spec.ts : `connexion → next restauré` |  |
| §2.1 `/callback` | inféré | e2e/auth.spec.ts : `/callback : jeton d'un autre type refusé, sans session` | route vue indexée ; écran jamais décrit |
| §2.1 `/forgot-password` | ok | e2e/auth.spec.ts : `mot de passe oublié → lien → nouveau mot de passe → connexion` |  |
| §2.1 `/reset-password` | ok | e2e/auth.spec.ts : `lien de réinitialisation invalide → « Lien invalide ou expiré »` |  |
| §2.1 `/verify-email` | ok | e2e/auth.spec.ts : `/verify-email sans adresse → liens vers connexion et inscription` | adresse gardée dans l'onglet, jamais dans l'URL : un nouvel onglet ne l'a plus ; où l'original la lit est inconnu |
| §2.1 `/rules` | ok | e2e/legal.spec.ts : `/rules : neuf sections` | neuf sections comme l'original ; le texte est le nôtre |
| §2.1 `/terms`, `/privacy` | à fournir par l'exploitant | e2e/legal.spec.ts : `/terms : mentions légales à compléter, marque et version`<br>e2e/legal.spec.ts : `/privacy : responsable à compléter, CNIL, conservation et droits` | mentions légales et responsable du traitement ; le reste du texte est le nôtre |
| §2.1 `/register`, `/auth`, `/legal`, `/cgu`, `/cgv`, `/mentions` | non repris |  | hypothèse d'un outil tiers, jamais observée |
| §2.2 `/pulls` | ok | e2e/pulls.spec.ts : `repos : stock, compte à rebours, barre de 10, Ouvrir, Pro du jour, aide` |  |
| §2.2 `/pull` | inféré | contract/spec/gate.ts : `/pull → 308 /pulls` | peut-être un simple préfixe de /pulls : redirigé, la vérification se fait sur /pulls |
| §2.2 `/collection` | ok | e2e/collection.spec.ts : `grille et pagination`<br>e2e/collection.spec.ts : `recherche : focus au chargement, filtrage serveur avec délai` |  |
| §2.2 `/global-collection` | ok | e2e/global-collection.spec.ts : `catalogue : en-tête, totaux par rareté, grille sans marqueur de possession, tri, recherche` |  |
| §2.2 `/trades` (+ `/trades/{id}`) | ok | e2e/trades.spec.ts : `/trades : trois onglets, « Reçues » actif` | la liste ; le détail d'un échange n'a jamais été capturé et reste inféré |
| §2.2 `/marketplace` | ok | e2e/marketplace.spec.ts : `en-tête, sous-titre, cinq onglets comptés (Parcourir actif)` |  |
| §2.2 `/marketplace/{auctionId}` | inféré | e2e/marketplace.spec.ts : `détail : h1, mise préremplie à 10, « Miser » → toast`<br>e2e/marketplace.spec.ts : `enchère inconnue → « Auction not found » et « Retour au marché »` | h1, « Miser », historique et « Auction not found » confirmés ; page jamais capturée en entier |
| §2.2 `/battle` (+ `/battle/{uuid}`) | inféré | e2e/battle.spec.ts : `défi au clavier : h1 « Contre <ami> » (E14)` | route confirmée ; écran jamais capturé : disposition et textes sont les nôtres |
| §2.2 `/guild` | inféré | e2e/guild.spec.ts : `sans guilde ni invitation : h1 et titre, les deux phrases, « Aucune invitation. »` | route confirmée ; écran jamais capturé : disposition et textes sont les nôtres, comme les réponses des écritures de guilde et le 404 « Tu n'es dans aucune guilde » |
| §2.2 `/friends` | inféré | e2e/friends.spec.ts : `h1 « Amis », #friend-list-search rendu une seule fois, onglets « Mes amis » et « Demandes »` | route confirmée ; écran jamais capturé : disposition et textes sont les nôtres |
| §2.2 `/dms` | inféré | e2e/dms.spec.ts : `fil au clavier : « Aucun message pour l'instant. », « Salut » puis Entrée → la bulle` | route confirmée ; écran jamais capturé : disposition et textes sont les nôtres |
| §2.2 `/profile`, `/profile/{username}` | inféré | e2e/profile.spec.ts : `soi : h1 = son pseudo, « Membre depuis <mois année> »`<br>e2e/profile.spec.ts : `inconnu public, une copie en vitrine : sa Card` | route confirmée ; écran jamais capturé : disposition et textes sont les nôtres |
| §2.2 `/achievements` | inféré | e2e/achievements.spec.ts : `h1, titre, cinq catégories dans l'ordre, 51 succès` | route confirmée ; écran jamais capturé : disposition et textes sont les nôtres |
| §2.2 `/leaderboard` | inféré | e2e/leaderboard.spec.ts : `h1, titre, Joueurs sélectionné, Victoires et Cette semaine pressés` | route confirmée ; écran jamais capturé : disposition et textes sont les nôtres |
| §2.2 `/settings` | inféré | e2e/settings.spec.ts : `préférences : images sensibles, sons et profil public enregistrés` | écran jamais capturé ; « Mes données », « Supprimer mon compte », « Abonnement » et leurs textes sont les nôtres |
| §2.2 *(overlay)* Notifications | inféré | e2e/selectors.spec.ts : `button[type="button"][aria-label="Notifications"]`<br>e2e/notifications.spec.ts : `trois échanges reçus : badge lu par PostgREST, panneau au clavier, marquage un par un puis en bloc` | cloche et badge confirmés ; panneau et textes jamais capturés, comme ceux des ventes et des échanges annulés par l'équipe |
| §2.2 *(overlay)* Boutique / PRO | inféré | e2e/shop.spec.ts : `boutique au dessin « jeu » : solde dans l'en-tête, deux offres` | jamais capturée : textes de la boutique, de l'abonnement et des notifications de paiement inférés |
| §2.2 `/home`, `/market`, `/settings` d'E | non repris |  | écrans propres à une extension tierce, absents de la navigation d'origine |

## Routes (R§3)

| Élément du recap | Statut | Preuve | Note |
|---|---|---|---|
| §3.1 `POST /api/packs/open` | ok | contract/spec/packs.ts : `nouveau joueur → 403 human_verification_required ; human-check dev-bypass → 200 { ok: true } ; puis 200 et 5 cartes` |  |
| §3.1 `POST /api/human-check` | ok | contract/spec/packs.ts : `{ token: "mauvais" } → 400 { ok: false, code: human_check_failed }, vérification non posée` |  |
| §3.1 `GET /api/packs/pro-daily` | inféré | contract/spec/packs.ts : `non-Pro → { eligible: false, claimed_today: false, size: 15 } ; Pro → eligible: true` |  |
| §3.1 `POST /api/packs/pro-daily` | inféré | contract/spec/packs.ts : `non-Pro vérifié → 403 pro_required` |  |
| §3.1 `GET /api/packs/special` | inféré | contract/spec/packs.ts : `aucun paquet actif → { packs: [], available: false }` |  |
| §3.1 `POST /api/packs/special` | inféré | contract/spec/packs.ts : `packId inconnu → 404 « Paquet introuvable »` |  |
| §3.1 `POST /api/packs/grace` | inféré | contract/spec/packs.ts : `sans dotation → 404 no_grace` |  |
| §3.1 `POST rest/v1/rpc/sync_profile_packs` | ok | contract/spec/rest.ts : `{ user_id: moi } → 200 [ligne] ; { user_id: autre } → 403 42501 ; anon → 401` |  |
| §3.1 `POST rest/v1/rpc/get_my_profile` | ok | contract/spec/rest.ts : `→ 200 [{ id: moi, … }]` |  |
| §3.2 `GET /api/wikibidous` | ok | contract/spec/wallet.ts : `200 { balance } égal à wikibidous_balance en base` |  |
| §3.3 `GET /api/my-collection` | ok | contract/spec/collection.ts : `60 copies → { collection, total: 60, pendingTradeCardIds: [] } ; pages de 50 en base 0 ; limit=500 → 50` |  |
| §3.3 `GET /api/my-collection/stats` | inféré | contract/spec/collection.ts : `→ { total, rarities } (6 raretés, comptes exacts) ; rarity=L → total 2` |  |
| §3.3 `GET /api/profile/{username}/collection` | inféré | contract/spec/collection.ts : `pseudo inconnu → 404 « Joueur introuvable »` |  |
| §3.3 `POST /api/user-cards/{userCardId}/discard` | ok | contract/spec/collection.ts : `sa copie → 200 { balance } +1, copie retirée ; même Idempotency-Key → même corps, une seule défausse` |  |
| §3.3 `POST /api/user-cards/bulk-discard` | ok | contract/spec/collection.ts : `51 ids, 0 id ou un id non uuid → 400 invalid_request ; [id, id] → 400 « Cartes en double dans la défausse »` |  |
| §3.3 `GET rest/v1/user_cards` | ok | contract/spec/rest.ts : `select du R§3.3 & user_id=eq.<moi> → mes lignes seulement, liaisons et carte embarquées ; user_id d'un autre → []` |  |
| §3.3 `PATCH rest/v1/user_cards` | ok | contract/spec/rest.ts : `id=in.(la mienne, celle d'un autre) { starred: true } → 204, seule la mienne change ; { count: 9 } → 403 42501` |  |
| §3.3 `GET rest/v1/tags` | ok | contract/spec/rest.ts : `select=id,name,color&user_id=eq.<moi>&order=name.asc → mes étiquettes triées ; recherche par nom ; celles d'un autre → []` |  |
| §3.3 `POST rest/v1/tags` | ok | contract/spec/rest.ts : `{ user_id, name, color: "#fb7185" } → 201 [ligne] ; même nom → 409 23505 ; « [LOCKED] » gardé tel quel ; user_id d'un autre → 403` |  |
| §3.3 `PATCH rest/v1/tags` | inféré | contract/spec/rest.ts : `id=eq.<la mienne> { name, color } → renommée et recolorée ; celle d'un autre inchangée` |  |
| §3.3 `DELETE rest/v1/tags` | ok | contract/spec/rest.ts : `id=eq.<tagId> → 200 [ligne supprimée], ses liaisons disparaissent en cascade` |  |
| §3.3 `POST rest/v1/user_card_tags` | ok | contract/spec/rest.ts : `tableau de 100 avec ignore-duplicates → 201 ×2, 100 liaisons ; doublon sans ignore-duplicates → 409 23505 ; étiquette d'un autre → 403` |  |
| §3.3 `DELETE rest/v1/user_card_tags` | ok | contract/spec/rest.ts : `tag_id=eq.&user_card_id=in.(…) → 204, seules ces liaisons partent` |  |
| §3.3 `GET rest/v1/wishlist_items` | ok | contract/spec/rest.ts : `select=card_id&user_id=eq.<moi>&order=created_at.desc → le plus récent d'abord ; ceux d'un autre → []` |  |
| §3.3 `POST rest/v1/wishlist_items` | ok | contract/spec/rest.ts : `{ user_id, card_id } → 201 ; tableau avec un doublon et ignore-duplicates → 201 ; user_id d'un autre → 403 42501` |  |
| §3.3 `DELETE rest/v1/wishlist_items` | ok | contract/spec/rest.ts : `user_id=eq.&card_id=eq. → 204, seul ce souhait part` |  |
| §3.4 `GET /api/cards` | ok | contract/spec/catalog.ts : `page 0 → clés du R§3.4, 50 cartes L d'abord, total et rarityCounts du pool ; sort=rarity accepté, sort=xyz → 400` |  |
| §3.4 `GET rest/v1/cards` | ok | contract/spec/rest.ts : `anon, select du R§3.4 et id=in.(…) → 200 Card[] ; select=summary&id=eq. (modale)` |  |
| §3.5 `GET /api/marketplace` | ok | contract/spec/market.ts : `→ { auctions: Auction[], hasMore, total } ; owned true pour l'observateur qui a une copie, false pour un autre (même page partagée)` |  |
| §3.5 `GET /api/marketplace/mine` | ok | contract/spec/market.ts : `→ { sellingCount: 1, maxConcurrentAuctions: 5, auctions: [{ id, card_id, user_card_id }] } ; Pro → maxConcurrentAuctions 10` |  |
| §3.5 `POST /api/marketplace` | ok | contract/spec/market.ts : `non vérifié → 403 human_verification_required ; human-check, puis la même Idempotency-Key → 201 (le 403 n'a rien gardé, P27)` |  |
| §3.5 `GET /api/marketplace/{auctionId}` | ok | contract/spec/market.ts : `→ { auction, bids } : plus récente d'abord, bidder.username et avatar_url du miseur, created_at = placed_at ; avatars du vendeur et du meneur` |  |
| §3.5 `POST /api/marketplace/{auctionId}/bid` | ok | contract/spec/market.ts : `auctionId=abc → 400 invalid_request ; id inconnu → 404 « Enchère introuvable »` |  |
| §3.5 `DELETE /api/marketplace/{auctionId}` | ok | contract/spec/market.ts : `abc → 400 invalid_request ; inconnue → 404 ; un autre → 403 « Seul le vendeur… » ; avec une mise → 409 « … ne peut pas être retirée »` |  |
| §3.5 `POST /api/marketplace/{auctionId}/settle` | inféré | contract/spec/market.ts : `abc → 400 invalid_request ; non échue → 409 « L'enchère n'est pas encore terminée » ; inconnue → 404 « Enchère introuvable »` |  |
| §3.5 `POST /api/marketplace/{auctionId}/reprice` | inféré | contract/spec/market.ts : `abc → 400 ; inconnue → 404 ; un autre → 403 ; à la création → 409 « Le prix ne peut être baissé qu'après la moitié de la durée »` |  |
| §3.5 `GET /api/marketplace/cards/{cardId}/sales` | ok | contract/spec/market.ts : `scope=summary après deux ventes R à 11 et 12 → { summary: { R: { average: 12, count: 2 } }, window: 200 } (round(11,5) = 12 ; window : sales_summary_window, 2460)` |  |
| §3.5 `GET rest/v1/auctions` | ok | contract/spec/rest.ts : `sélection du R§3.5, seller_id=eq.&status=eq.active&order=end_at.asc → l'enchère active d'un autre, card embarquée ; POST → 403 42501 ; anon → 401` |  |
| §3.5 `GET rest/v1/auction_bids` | ok | contract/spec/rest.ts : `select=auction_id,amount,placed_at&bidder_id=eq.<moi>&order=placed_at.desc → mes mises, la plus récente d'abord ; PATCH → 403 42501` |  |
| §3.6 `GET /api/trades` | ok | contract/spec/trades.ts : `un échange en attente et un refusé → { trades } au schéma Trade ; ?active=1&count=1 → le même corps ; celui de deux autres absent` |  |
| §3.6 `GET /api/trades/{tradeId}` | inféré | contract/spec/trades.ts : `tradeId=abc → 400 invalid_request` |  |
| §3.6 `POST /api/trades` | inféré | contract/spec/trades.ts : `→ 200 Trade pending et une trade_received (M4-9, M4-12) ; un seul côté (une copie de A, 50 WB demandés) → 200` |  |
| §3.6 `PATCH /api/trades/{tradeId}` | ok | contract/spec/trades.ts : `tradeId=abc → 400 invalid_request` |  |
| §3.6 `POST rest/v1/trades` | inféré | contract/spec/rest.ts : `en participant → 403 42501 ; anon → 401 ; aucune ligne créée ; authenticated sans insert, update ni delete` |  |
| §3.6 `PATCH rest/v1/trades` | inféré | contract/spec/rest.ts : `id=eq.<id> { status: accepted } en participant, puis en non-participant → 403 42501 ; anon → 401 ; l'échange reste pending` |  |
| §3.6 `DELETE rest/v1/trades` | inféré | contract/spec/rest.ts : `id=eq.<id> en participant → 403 42501 ; anon → 401 ; l'échange reste pending` |  |
| §3.7 `GET /api/friends` | inféré | contract/spec/friends.ts : `une demande reçue, une envoyée et un ami → { friendships } de trois lignes, plus récente d'abord, pseudos exacts ; celles des autres absentes` |  |
| §3.7 `GET /api/friends/search` | inféré | contract/spec/friends.ts : `q = les 6 premiers caractères d'un pseudo unique → { users } avec ce joueur, sans le chercheur au même préfixe` |  |
| §3.7 `POST /api/friends` | inféré | contract/spec/friends.ts : `→ { friendship } pending ; une notification friend_request pour le destinataire (M4-12)` |  |
| §3.7 `POST /api/friends/accept-all` | inféré | contract/spec/friends.ts : `deux demandes reçues → { accepted: 2 }, puis { accepted: 0 }` |  |
| §3.7 `PATCH /api/friends/{friendshipId}` | inféré | contract/spec/friends.ts : `friendshipId=abc → 400 invalid_request` |  |
| §3.7 `DELETE /api/friends/{friendshipId}` | inféré | contract/spec/friends.ts : `friendshipId=abc → 400 invalid_request` |  |
| §3.7 `GET /api/profile/{username}` | inféré | contract/spec/profile.ts : `soi → { profile } entier (B2), isOwn vrai, isFriend faux, friendship null` |  |
| §3.7 `PATCH /api/profile/{username}` | inféré | contract/spec/profile.ts : `{bio: Bonjour, is_public: false} → la forme du GET, avec ces valeurs (M4b-8)` |  |
| §3.7 `GET /api/profile/{username}/showcase` | inféré | contract/spec/profile.ts : `profil privé lu par un étranger → 403 FORBIDDEN « Ce profil est privé »` |  |
| §3.7 `GET /api/showcase` | inféré | contract/spec/profile.ts : `aucun emplacement → { showcase: [], galleries: [] }` |  |
| §3.7 `PUT /api/showcase` | inféré | contract/spec/profile.ts : `{position: 0, user_card_id} → { showcase: [cet emplacement], galleries: [] }, le corps du GET (M4b-8)` |  |
| §3.7 `DELETE /api/showcase` | inféré | contract/spec/profile.ts : `corps JSON {position: 0} → { showcase: [], galleries: [] }` |  |
| §3.7 `GET /api/chat` | inféré | contract/spec/chat.ts : `A a écrit à B et reçu de C (psql) → deux conversations, la plus récente d'abord, unread_count exact, last_sender_id l'auteur du dernier message (2480, O9) ; celles de deux autres absentes` |  |
| §3.7 `GET /api/chat/{peerId}` | inféré | contract/spec/chat.ts : `peerId abc → 400 « UUID invalide » (zod) ; uuid inconnu → 404 « Joueur introuvable »` |  |
| §3.7 `POST /api/chat/{peerId}` | inféré | contract/spec/chat.ts : `un ami → 201 { message } (M4b-8), la ligne écrite ; une chat_message pour le pair (psql), une seule après deux envois` |  |
| §3.7 `PATCH rest/v1/chat_messages` | inféré | contract/spec/rest.ts : `sender_id=eq.A&recipient_id=eq.B&read=eq.false {read: true} : par A, par Carol → 204 sans effet ; {content} par B → 403 42501 ; anon → 401 42501 ; par B → 204, lus avec la chat_message (trigger), relus par A, invisibles à Carol` |  |
| §3.7 `GET /api/notifications` | inféré | contract/spec/notifications.ts : `surenchère réelle (place_bid), carte masquée et sensible ensuite → data : rarity de la copie, image_url et drapeaux actuels de la carte (2490, O10 : vignette)` |  |
| §3.7 `PATCH /api/notifications` | inféré | contract/spec/notifications.ts : `{ids: [x, y]} → updated 2 ; l'id d'un autre → updated 0, la sienne reste non lue ; {} → le reste ; abc ou 101 ids → 400 (P10)` |  |
| §3.7 `GET /api/reports` | inféré | contract/spec/reports.ts : `reportedUserId=abc → 400 « UUID invalide » (zod)` |  |
| §3.7 `POST /api/reports` | inféré | contract/spec/reports.ts : `→ { report: { reason: spam, details: x } } (M4b-8) ; modifié ensuite → une seule ligne, la nouvelle` |  |
| §3.8 `POST /api/achievements/check` | inféré | contract/spec/achievements.ts : `{} → 400 « Événement inconnu » ; { event: achievements_sync } → { ok, unlocked } ; aussitôt de nouveau (autre clé) → 429 exact, Retry-After de 1 à 300` |  |
| §3.8 `POST /api/achievements/claim` | inféré | contract/spec/achievements.ts : `Review Focus, réclamation rejouée par HTTP : { ok } ; même clé → corps identique ; autre clé → 409 exact ; une seule ligne ach:<id>, solde + récompense ; verrouillé → 409 exact ; uuid inconnu → 404 exact ; check_invariants() = []` |  |
| §3.8 `GET rest/v1/achievements` | inféré | contract/spec/rest.ts : `select=* (JWT du joueur) → 51 succès, chacun Achievement ; POST → 403 42501` |  |
| §3.8 `GET rest/v1/user_achievements` | inféré | contract/spec/rest.ts : `select=achievement_id,claimed_at&user_id=eq.<moi> → mes lignes seules ; user_id d'un autre → [] ; PATCH de claimed_at → 403 42501` |  |
| §3.9 `GET /api/battles` | inféré | contract/spec/battles.ts : `un défi en attente → { battles, challenge_quota, rules } (game_state nul, limit 3, rules = la config battle) ; x-wiki-calendar-tz Pacific/Kiritimati → resets_at au prochain minuit de Kiritimati` |  |
| §3.9 `POST /api/battles` | inféré | contract/spec/battles.ts : `un ami → 201 { battle: { id }, id } aux ids égaux ; soi → 400 ; non-ami → 403 ; joueur inconnu → 404 ; opponent_id: x → 400 ; bataille ouverte avec ce joueur → 409 { error, message, battle_id }` |  |
| §3.9 `GET /api/battles/{id}` | inféré | contract/spec/battles.ts : `battleId=abc → 400 invalid_request` |  |
| §3.9 `PATCH /api/battles/{id}` | inféré | contract/spec/battles.ts : `{ action: dance } → 400 « Action inconnue » (P11) ; submit_deck d'une copie de l'autre → 403 42501, aucun deck` |  |
| §3.10 `GET /api/guilds` | inféré | contract/spec/guilds.ts : `sans guilde → State à guild nul, member_count 0, invites [], online_count 0` |  |
| §3.10 `POST /api/guilds` | inféré | contract/spec/guilds.ts : `201 State (chef, 1 membre) ; nom de 41 caractères → 400 exact ; caractère nul → 400 « Caractère invalide »` |  |
| §3.10 `POST /api/guilds/join` | inféré | contract/spec/guilds.ts : `invité → 200 State ; sans invitation → 403 exact ; plein (max_members posé) → 409 exact` |  |
| §3.10 `DELETE /api/guilds/invites/{guildId}` | inféré | contract/spec/guilds.ts : `refus → Ok ; abc → 400 invalid_request ; de nouveau → 404 exact` |  |
| §3.10 `GET /api/guilds/home` | inféré | contract/spec/guilds.ts : `Home : mon souhait à part, celui d'un autre avec mes copies (G6) ; sans guilde → 404 exact` |  |
| §3.10 `PUT /api/guilds/wishlist` | inféré | contract/spec/guilds.ts : `{ wishlist } strict à quatre clés ; carte inconnue → 404 exact ; sans guilde → 404 exact` |  |
| §3.10 `DELETE /api/guilds/wishlist` | inféré | contract/spec/guilds.ts : `retrait → Ok, puis 404 exact ; sans guilde → 404 « aucune guilde » (C6)` |  |
| §3.10 `POST /api/guilds/wishlist/donate` | inféré | contract/spec/guilds.ts : `don → Donated, copie au receveur ; second don du jour → 409 exact ; copie d'un autre → 403 42501 ; invariants intacts` |  |
| §3.10 `GET /api/guilds/members` | inféré | contract/spec/guilds.ts : `Members, chef d'abord ; ?limit=1 → 1 élément et hasMore ; ?limit=-1 → 400 invalid_request ; sans guilde → 404 exact` |  |
| §3.10 `POST /api/guilds/invite` | inféré | contract/spec/guilds.ts : `ami → Ok et une invitation (psql) ; non-ami → 403 exact` |  |
| §3.10 `POST /api/guilds/kick` | inféré | contract/spec/guilds.ts : `chef → Ok, membre parti ; un membre → 403 exact` |  |
| §3.10 `POST /api/guilds/transfer-leadership` | inféré | contract/spec/guilds.ts : `chef → Ok, leader_id changé ; vers soi → 400 exact` |  |
| §3.10 `POST /api/guilds/leave` | inféré | contract/spec/guilds.ts : `chef avec membres → 409 exact ; dernier membre → Ok, guilde absente` |  |
| §3.10 `GET /api/guilds/chat` | inféré | contract/spec/guilds.ts : `{ messages } du plus ancien au plus récent ; sans guilde → 404 exact` |  |
| §3.10 `POST /api/guilds/chat` | inféré | contract/spec/guilds.ts : `201 { message } ; 1 001 caractères → 400 exact` |  |
| §3.10 `GET /api/guilds/leaderboard` | inféré | contract/spec/leaderboard.ts : `GuildBoard : entries, season et week_end = ceux de psql ; user_guild_id = G pour un membre, nul sans guilde ; reset_in_ms à 5 s près ; mine = wm.guild_board_me en psql, ta part du membre (une victoire, aucune vente : 500), nulle sans guilde` |  |
| §3.11 POST `https://<ref>.supabase.co/auth/v1/token?grant_type=password` | ok | contract/spec/auth.ts : `GET /auth/v1/health via la passerelle → 200 et version v2.197.0` | GoTrue non modifié : sa version vaut pour ses quatre chemins |
| §3.11 POST `…/auth/v1/token?grant_type=refresh_token` | ok | contract/spec/auth.ts : `GET /auth/v1/health via la passerelle → 200 et version v2.197.0` | GoTrue non modifié : sa version vaut pour ses quatre chemins |
| §3.11 POST `…/auth/v1/logout` | ok | contract/spec/auth.ts : `GET /auth/v1/health via la passerelle → 200 et version v2.197.0` | GoTrue non modifié : sa version vaut pour ses quatre chemins |
| §3.11 (signup) GoTrue signup + OTP e-mail (6 à 12 chiffres), lien de vérification, reset | ok | contract/spec/auth.ts : `GET /auth/v1/health via la passerelle → 200 et version v2.197.0` | GoTrue non modifié : sa version vaut pour ses quatre chemins |

## Règles (R§5)

| Élément du recap | Statut | Preuve | Note |
|---|---|---|---|
| §5.1 Taille d'un paquet | ok | supabase/tests/22_packs.test.sql : `"pack_size":5`<br>supabase/tests/22_packs.test.sql : `(select count(*) from public.user_cards where user_id = u) = 5` |  |
| §5.1 Régénération gratuite | ok | supabase/tests/21_regen.test.sql : `p.packs_last_regen_at + interval '600 seconds'` |  |
| §5.1 Régénération Pro/VIP | inféré | supabase/tests/21_regen.test.sql : `now() + interval '180 seconds'` | trois minutes selon plusieurs sources, aucune constante du serveur lue |
| §5.1 Réserve maximale | ok | supabase/tests/21_regen.test.sql : `p.packs_remaining = 10 and p.packs_last_regen_at is null and wm.next_regen_at(p) is null` |  |
| §5.1 Calcul | ok | supabase/tests/21_regen.test.sql : `régénération de sync_profile_packs non écrite` |  |
| §5.1 Premier paquet | inféré | supabase/tests/21_regen.test.sql : `packs_remaining = 10 and packs_last_regen_at is null` | dix paquets au départ : vu seulement chez un clone |
| §5.1 Révélation | inféré | supabase/tests/22_packs.test.sql : `cartes non triées : `<br>e2e/pulls.spec.ts : `une L déclenche la cinématique` | meilleure carte en dernier ; paliers d'animation recréés |
| §5.1 Limite courte | inféré | supabase/tests/22_packs.test.sql : `(d ->> 'retry_after')::timestamptz = now() + interval '1 second'` | mécanisme confirmé ; une seconde entre deux ouvertures est notre valeur |
| §5.1 Limite quotidienne | inféré | supabase/tests/22_packs.test.sql : `Limite quotidienne de paquets atteinte` | mécanisme et texte confirmés ; 600 par jour est notre valeur |
| §5.1 Vérification humaine | ok | supabase/tests/20_accounts.test.sql : `vérification humaine mal enregistrée`<br>supabase/tests/22_packs.test.sql : `vérification expirée acceptée` |  |
| §5.1 Paquet Pro du jour | inféré | supabase/tests/22_packs.test.sql : `"pro_daily":{"size":15,"exclude":["C"]`<br>e2e/pulls.spec.ts : `Pro du jour : Récupérer → révélation de 15 cartes` | taille et absence de commune lues dans une seule source |
| §5.1 Paquets spéciaux et « grâce » | inféré | supabase/tests/22_packs.test.sql : `paquet réclamé encore proposé`<br>supabase/tests/22_packs.test.sql : `dotation réclamée deux fois` | sens inconnu : paquets offerts par l'équipe, une fois par joueur |
| §5.1 Cotes de rareté | inféré | supabase/tests/25_pool.test.sql : `rareté : χ² = %s` | jamais publiées : tirage uniforme sur le catalogue, le même en Pro |
| §5.1 Brillante (shiny) | inféré | supabase/tests/22_packs.test.sql : `"shiny":{"rate":0.01,"scope":["L"]}` | drapeau confirmé ; 1 % des légendaires tirées, taux à confirmer |
| §5.2 Seuils (vues humaines mensuelles de l'article fr.wikipedia) | ok | lib/rarity.test.ts : `rarityForViews : le seuil appartient à la rareté supérieure (R§5.2)` |  |
| §5.2 Fenêtre de calcul | inféré | catalog/src/pipeline.test.ts : `chaque ligne : rareté des vues, ATK, DEF et Q-Score bornés, résumé ≤ 600, titre sans _, dates du run` | mois civil précédent, sous le libellé « Vues (30j) » |
| §5.2 Recalcul | ok | supabase/tests/26_catalog_merge.test.sql : `rareté de la carte ou de la copie` |  |
| §5.2 Variante d'une carte | ok | supabase/tests/22_packs.test.sql : `jsonb_build_object('card_id', card_id, 'is_shiny', is_shiny, 'count', n)`<br>supabase/tests/27_market.test.sql : `{"summary":{"R":{"average":11,"count":2},"UR":{"average":7,"count":1}},"window":200}` | première preuve : carte et brillance ; seconde : la même carte dans deux raretés |
| §5.2 ATK / DEF | inféré | catalog/src/compute.test.ts : `statsV1 : q_score, ATK et DEF (D§10.1)` | longueur pour l'ATK, qualité pour la DEF : principe confirmé ; formule jamais publiée, la nôtre |
| §5.2 Q-Score | inféré | components/card/CardModal.test.tsx : `méta Q-Score (deux décimales, point : R19)` | affichage confirmé ; sens inconnu, calcul à nous |
| §5.2 Affichage des nombres | ok | lib/format.test.ts : `formatInt : fr-FR, espace fine insécable U+202F entre les milliers` |  |
| §5.2 Contenu de la carte | ok | components/card/CardModal.test.tsx : `lien Wikipédia et ligne de licence`<br>components/card/Card.test.tsx : `sans image_url → emblème` | sans image, l'emblème de notre marque remplace le logo d'origine |
| §5.3 Défausse | ok | supabase/tests/23_collection.test.sql : `wm.discard(u, a) = '{"balance":11}'::jsonb`<br>supabase/tests/23_collection.test.sql : `Entre 1 et 50 cartes par défausse` | solde de 10 avant, 11 après une copie |
| §5.3 Succès | inféré | supabase/tests/35_achievements.test.sql : `solde + 10` | réclamés à la main, une seule fois ; montants de 39 succès inventés (§5.8) |
| §5.3 Batailles | inféré | supabase/tests/31_battles.test.sql : `"reward_win":50,"reward_loss":10` | montants non confirmés |
| §5.3 Ventes aux enchères | inféré | supabase/tests/27_market.test.sql : `'crédit du vendeur'` | aucune commission : aucune source n'en documente |
| §5.3 Réservation des mises | inféré | supabase/tests/27_market.test.sql : `jsonb_build_array(a, 'bid', 'bid:' \|\| m1, -10)`<br>supabase/tests/27_market.test.sql : `jsonb_build_array(a, 'refund', 'refund:' \|\| m1, 10)` | débit à la mise, remboursement à la surenchère |
| §5.3 Achats | inféré | lib/shop.test.ts : `catalogue : 2 500 WB à 4,99, Pro à 9,99 par mois` | sans recharge de paquets (écart E18-boutique) |
| §5.3 Valeur | ok | e2e/shop.spec.ts : `Les wikibidous et les cartes n'ont aucune valeur monétaire. Un achat est définitif.` |  |
| §5.3 Prix suggéré | inféré | components/card/SellBox.test.tsx : `card-frame, « Mise de départ » à 10 (nombre, min 1)`<br>supabase/tests/27_market.test.sql : `"sales_summary_window":200` | 10 par défaut, moyenne des 200 dernières ventes |
| §5.4 Prix | inféré | lib/shop.test.ts : `catalogue : 2 500 WB à 4,99, Pro à 9,99 par mois` | Stripe en mode test |
| §5.4 Drapeaux | inféré | supabase/tests/22_packs.test.sql : `VIP non éligible`<br>supabase/tests/27_market.test.sql : `VIP refusé` | différence inconnue : un VIP a chez nous les droits Pro, sans abonnement |
| §5.4 Avantages | inféré | components/shop/ShopOffers.test.tsx : `avantages lus des règles, mot pour mot, et seulement ceux-là`<br>lib/shop.test.ts : `aucune promesse de meilleures cotes (D:102)` | ni meilleures cotes ni cosmétiques |
| §5.5 Création | ok | supabase/tests/27_market.test.sql : `copie restée dans user_cards`<br>supabase/tests/27_market.test.sql : `pas la plus ancienne` |  |
| §5.5 Prix de départ (« Mise de départ ») | ok | supabase/tests/27_market.test.sql : `mise de départ invalide` |  |
| §5.5 Durées | ok | components/card/SellBox.test.tsx : `six durées dans l'ordre, seul « 1 h » pressé`<br>supabase/tests/27_market.test.sql : `durée invalide` | 24 h accepté par l'API pour les données migrées, jamais proposé |
| §5.5 Ventes simultanées | inféré | supabase/tests/27_market.test.sql : `Limite de 5 enchères actives atteinte`<br>supabase/tests/27_market.test.sql : `Limite de 10 enchères actives atteinte` | sources en conflit : 5 en gratuit, 10 en Pro |
| §5.5 Première mise | ok | supabase/tests/27_market.test.sql : `Mise trop basse (minimum 100 wikibidous)` |  |
| §5.5 Mise suivante minimale | inféré | supabase/tests/27_market.test.sql : `minimum après 100` | sources en conflit : 110 après 100 (l'une dit 111) |
| §5.5 Anti-snipe | inféré | supabase/tests/27_market.test.sql : `seconde mise dans la fenêtre`<br>supabase/tests/27_market.test.sql : `30 s restantes` | moins de 10 s de la fin : une minute de plus |
| §5.5 Auto-enchère | ok | supabase/tests/27_market.test.sql : `Tu es déjà en tête` |  |
| §5.5 Annulation | ok | supabase/tests/27_market.test.sql : `Une enchère en cours ne peut pas être retirée`<br>supabase/tests/27_market.test.sql : `étiquettes sur la copie rendue` |  |
| §5.5 Baisse de prix | inféré | supabase/tests/27_market.test.sql : `Le prix ne peut être baissé qu''après la moitié de la durée`<br>supabase/tests/27_market.test.sql : `Le prix a déjà été baissé une fois` | lue dans une seule source |
| §5.5 Règlement | inféré | supabase/tests/27_market.test.sql : `vendeur crédité plusieurs fois` | statuts confirmés ; tâche planifiée et règlement à la lecture sont notre mécanisme |
| §5.5 Historique public | ok | e2e/marketplace.spec.ts : `« Analyse du marché » : résumé pour tous ; joueur gratuit → « Fonction réservée aux membres Pro » ; un Pro voit les ventes` |  |
| §5.5 Anti-bot du marché | inféré | supabase/tests/27_market.test.sql : `rafale de paquets acceptée`<br>supabase/tests/27_market.test.sql : `"market_bid_burst":{"count":10,"window_s":60}` | verrou commun aux mises, aux ventes et aux paquets confirmé ; les seuils sont des estimations |
| §5.5 Onglets | ok | e2e/marketplace.spec.ts : `en-tête, sous-titre, cinq onglets comptés (Parcourir actif)` |  |
| §5.6 Qui | inféré | supabase/tests/28_trades.test.sql : `Vous devez être amis pour échanger` |  |
| §5.6 Contenu | inféré | supabase/tests/28_trades.test.sql : `Au plus 100 cartes par côté`<br>supabase/tests/28_trades.test.sql : `10 000 WB demandés à B` | plafonds lus dans une seule source |
| §5.6 Contre-offre | inféré | supabase/tests/28_trades.test.sql : `lien enfant` |  |
| §5.6 Actions | inféré | supabase/tests/28_trades.test.sql : `refus ou annulation d''un échu` | délai d'expiration inconnu : sept jours chez nous |
| §5.6 Verrous | inféré | supabase/tests/28_trades.test.sql : `copie verrouillée défaussée`<br>supabase/tests/28_trades.test.sql : `seconde copie libre de X` |  |
| §5.6 Atomicité | ok | supabase/tests/17_trades_concurrency.test.sh : `acceptation bloquée : état changé`<br>supabase/tests/28_trades.test.sql : `jsonb_array_length(items) = 200` | une seule transaction : rien ne change si elle échoue ; 100 cartes par côté passent, sans l'échec de l'original au-delà de 30 |
| §5.6 Limites quotidiennes | inféré | supabase/tests/28_trades.test.sql : `"trade_limits":{"cards":100,"wb":10000,"expiry_h":168}` | inconnues : aucun quota par jour chez nous |
| §5.6 Message | ok | e2e/trades.spec.ts : `détail : le destinataire voit « Message à <initiateur> »` |  |
| §5.7 Lancement | inféré | supabase/tests/31_battles.test.sql : `défi de 25 h`<br>supabase/tests/31_battles.test.sql : `inactivité : vainqueur`<br>supabase/tests/31_battles.test.sql : `Vous devez être amis pour vous défier` | 24 h pour accepter, 48 h d'inactivité |
| §5.7 Deck | ok | supabase/tests/31_battles.test.sql : `'currentHp', 1800, 'maxHp', 1800` |  |
| §5.7 Tour | inféré | supabase/tests/31_battles.test.sql : `{"damageDealt": 333, "wrong": 1, "total": 3, "allCorrect": false}` | formule des dégâts confirmée ; trois questions par tour, à confirmer |
| §5.7 Victoire | ok | supabase/tests/31_battles.test.sql : `'PV bruts'`<br>supabase/tests/31_battles.test.sql : `dernier défenseur, challenger` |  |
| §5.7 Quiz | inféré | supabase/tests/32_quiz.test.sql : `'banques template'` | méthode inconnue : banques de trois à six questions, modèles de phrases et difficulté indépendante de la rareté sont les nôtres |
| §5.7 Quota | inféré | supabase/tests/31_battles.test.sql : `"quota_free":3,"quota_pro":10` | dix en Pro : notre valeur |
| §5.7 Récompenses | inféré | supabase/tests/31_battles.test.sql : `"reward_loss":10,"guild_points_win":500` | montants non confirmés |
| §5.8 Adhésion | ok | supabase/tests/34_guilds.test.sql : `Vous devez être amis pour inviter ce joueur`<br>supabase/tests/34_guilds.test.sql : `Aucune invitation de cette guilde` |  |
| §5.8 Gouvernance | inféré | supabase/tests/34_guilds.test.sql : `Seul le chef de la guilde peut faire cela`<br>supabase/tests/34_guilds.test.sql : `l''ancien chef peut partir` | lue dans une seule source ; la réponse de chaque écriture est la nôtre |
| §5.8 Limites de texte | inféré | supabase/tests/34_guilds.test.sql : `Un nom de guilde fait au plus 40 caractères`<br>supabase/tests/34_guilds.test.sql : `Une description fait au plus 280 caractères`<br>supabase/tests/34_guilds.test.sql : `1 000 passe` |  |
| §5.8 Entraide | inféré | supabase/tests/34_guilds.test.sql : `copie passée à B, sans étoile`<br>supabase/tests/34_guilds.test.sql : `don du lendemain` | un don reçu par jour, compté en jour UTC du receveur |
| §5.8 Classement des guildes | inféré | supabase/tests/34_guilds.test.sql : `wb lundi`<br>supabase/tests/36_leaderboard.test.sql : `'saison'`<br>supabase/tests/36_leaderboard.test.sql : `plafond 100` | rang partagé à égalité puis ordre des noms, 100 guildes, 50 membres par page : nos choix |
| §5.8 Classement général | inféré | supabase/tests/36_leaderboard.test.sql : `me égalité`<br>supabase/tests/36_leaderboard.test.sql : `'G17'` | formule inconnue : victoires, cartes et légendaires ; un profil privé y figure (G17) |
| §5.8 Succès | inféré | supabase/tests/35_achievements.test.sql : `les 12 connus`<br>supabase/tests/35_achievements.test.sql : `39 inférés` | 39 succès sur 51 inventés (G8) : titres, seuils et récompenses de 10 à 100, à remplacer par ceux de l'exploitant |
| §5.8 Vitrine | ok | supabase/tests/29_social.test.sql : `emplacement hors de 0 à 3` |  |
| §5.8 Profil | inféré | supabase/tests/29_social.test.sql : `profil privé lu par un tiers`<br>supabase/tests/29_social.test.sql : `'bio de 280 caractères'` |  |
| §5.8 Amis | ok | supabase/tests/28_trades.test.sql : `'moins de 2 caractères'`<br>supabase/tests/28_trades.test.sql : `demande croisée` | aucune limite d'amis posée : son existence est incertaine |
| §5.8 Messages privés | inféré | supabase/tests/29_social.test.sql : `Vous devez être amis pour vous écrire`<br>supabase/tests/29_social.test.sql : `'2 000 émojis'` |  |
| §5.8 Signalement | inféré | supabase/tests/29_social.test.sql : `une seule ligne A → B`<br>supabase/tests/29_social.test.sql : `'500 caractères'` | « Signaler l'image » confirmé ; l'administration et ses textes (pluriels compris) sont les nôtres |
| §5.8 Outils de collection | ok | supabase/tests/23_collection.test.sql : `étiquette ET sans étiquette`<br>e2e/collection.spec.ts : `tri et rareté, gardés dans l'adresse` |  |
| §5.8 Notifications | ok | contract/spec/notifications.ts : `trois non-lues, {} avec la même Idempotency-Key deux fois → updated 3 deux fois`<br>e2e/settings.spec.ts : `« Messages » puis « Activer » → un abonnement` |  |
| §5.8 Compte | ok | supabase/tests/20_accounts.test.sql : `Pseudo invalide (3 à 24 caractères)`<br>supabase/tests/20_accounts.test.sql : `Confirme avoir au moins 18 ans et accepte les conditions.` |  |
| §5.9 Horloge | inféré | lib/clock.test.ts : `serverNow suit l'en-tête Date, et ignore une réponse sans Date` |  |
| §5.9 Fuseau | inféré | lib/tz.test.ts : `garde un fuseau IANA valide`<br>supabase/tests/22_packs.test.sql : `jour de Paris non utilisé` | Europe/Paris sans fuseau valide |
| §5.9 Temps réel | inféré | e2e/trades.spec.ts : `polling 20 s : l'offre focalisée annulée ailleurs sort de « Reçues »` | relecture périodique, sans WebSocket : celui de l'original n'est pas confirmé |

## Sélecteurs (R§6.8)

| Élément du recap | Statut | Preuve | Note |
|---|---|---|---|
| §6.8 `#marketplace-auction-<uuid>` | ok | e2e/selectors.spec.ts : `id #marketplace-auction-<id> unique dans tout le document` |  |
| §6.8 `a.card-frame[href^="/marketplace/"]` | ok | e2e/selectors.spec.ts : `:scope > a.card-frame.block.p-3` |  |
| §6.8 `div[class*="glow-"]` + `h3` | ok | e2e/selectors.spec.ts : `div[class*="glow-"]:not(:has(h3))` |  |
| §6.8 `.card-frame` | ok | e2e/selectors.spec.ts : `main .card-frame` |  |
| §6.8 `input[placeholder="Rechercher par titre ou catégorie..."]` | ok | e2e/selectors.spec.ts : `input[placeholder="Rechercher par titre ou catégorie..."]` |  |
| §6.8 `input[aria-label="Mise de départ"]` | ok | e2e/selectors.spec.ts : `input[aria-label="Mise de départ"]` |  |
| §6.8 `[role=tablist][aria-label="Vue de la carte"]` | ok | e2e/selectors.spec.ts : `[role=tablist][aria-label="Vue de la carte"]` |  |
| §6.8 `button[aria-label="Ajouter aux favoris"]` / `"Retirer des favoris"` | ok | e2e/selectors.spec.ts : `button[aria-label="Ajouter aux favoris"], button[aria-label="Retirer des favoris"]` |  |
| §6.8 `aria-label="Retirer l'étiquette X"` | ok | e2e/selectors.spec.ts : `[aria-label="Retirer l'étiquette filet"]` |  |
| §6.8 `placeholder="Ajouter une étiquette…"` | ok | e2e/selectors.spec.ts : `input[placeholder="Ajouter une étiquette…"]` |  |
| §6.8 `button[aria-label="Voir le détail de l'échange"]` | ok | e2e/selectors.spec.ts : `button[aria-label="Voir le détail de l'échange"]` |  |
| §6.8 `aria-label="Trier les cartes"` | ok | e2e/selectors.spec.ts : `select[aria-label="Trier les cartes"]` | une liste native, pas un bouton (écart R28) |
| §6.8 `aria-label="Fermer"` | ok | e2e/selectors.spec.ts : `[aria-label="Fermer"]` |  |
| §6.8 `aria-label="Notifications"` | ok | e2e/selectors.spec.ts : `button[type="button"][aria-label="Notifications"]` | une seule cloche, au lieu de deux (écart E9) |
| §6.8 `span[title=<titre>]` (puces d'échange « R · … ») | ok | e2e/selectors.spec.ts : `offer.locator('span[title]')` |  |
| §6.8 `time[datetime]` | ok | e2e/selectors.spec.ts : `a time[datetime].text-amber-600.tabular-nums` |  |
| §6.8 `p.truncate` (« Vendu par ») | ok | e2e/selectors.spec.ts : `tile.locator('a p.truncate')` |  |
| §6.8 `#signup-form` | ok | e2e/selectors.spec.ts : `form#signup-form` |  |
| §6.8 `#username` | ok | e2e/selectors.spec.ts : `'#username', '#email', '#password'` |  |
| §6.8 `#password` | ok | e2e/selectors.spec.ts : `'#username', '#email', '#password'` |  |
| §6.8 `#signup-otp-code` | ok | e2e/auth.spec.ts : `const otp = page.locator('#signup-otp-code')` |  |
| §6.8 `#email` | ok | e2e/selectors.spec.ts : `'#username', '#email', '#password'` |  |
| §6.8 `#friend-list-search` | ok | e2e/selectors.spec.ts : `page.locator('#friend-list-search')` |  |
| §6.8 `[style*="--color-rarity"]` | ok | components/card/Card.test.tsx : `badge de rareté : couleur, encre et lueur d'origine` |  |
| §6.8 texte « Carte N / 5 » | ok | e2e/selectors.spec.ts : `Carte ${n} / 5` |  |
| §6.8 tuile `div[class*=rounded-2xl][class*=overflow-hidden][class*=cursor-pointer]`, avec `h3`, `div.mt-auto` et `top-[N%]` (T) | ok | e2e/selectors.spec.ts : `relative rounded-2xl overflow-hidden cursor-pointer`<br>e2e/selectors.spec.ts : `absolute top-[45%] left-0 right-0 bottom-0`<br>components/card/Card.test.tsx : `p de description et div.mt-auto` |  |
| §6.8 `.wm-belt-card` (landing) | ok | e2e/selectors.spec.ts : `page.locator('.wm-belt-card')` |  |
