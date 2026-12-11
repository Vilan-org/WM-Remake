-- ADDITIVE : objectifs du jour du M6c (Task 20, O2, écart E8) — trois objectifs par jour aux valeurs de la maquette validée (« Ouvre 3
-- paquets » +20, « Trouve une SR » +50, « Gagne une bataille » +30, clé daily_quests de wm.config, lue par l'interface), progression par
-- les crochets de draw_cards (chaque paquet ouvert, chaque carte SR ou mieux tirée, dans les quatre ouvertures) et de battle_finish (le
-- gagnant), réclamation par le joueur (quest_claim, wallet_apply motif quest, réf. quest:<jour>:<id>), paquet bonus quand les trois sont
-- atteints : une dotation de grâce quest:<jour> par joueur et par jour, récupérée dans « Paquets offerts », hors réserve (packs_remaining
-- et pack_cap jamais touchés). Jour (défaut Q8) : minuit dans le fuseau du joueur, la borne du « Paquet PRO du jour » (wm.safe_tz, repli
-- Europe/Paris) ; les crochets n'ont pas la requête du joueur : ils comptent dans le fuseau de sa dernière lecture ou réclamation
-- (user_state.quest_tz, effacé à la suppression du compte). Saut de fuseau borné (quest_hop) : deux réclamations d'un même objectif et deux
-- paquets bonus au plus sur 23 h glissantes. grace_status (reason), check_invariants (quest_money, quest_tz d'une pierre tombale) et
-- account_export (quests) redéfinies.
-- Effet sur les règles du jeu : OUI, des wikibidous et un paquet gagnés en plus chaque jour. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- id : clé de l'objectif, comprise par les crochets (open, sr, win) et par l'interface (titre, icône) ; target : cible du jour ;
-- reward : wikibidous de la réclamation. Ordre : celui du panneau. Le bonus est un paquet de pack_size cartes.
insert into wm.config (key, value, note) values
  ('daily_quests', '{"quests": [{"id": "open", "target": 3, "reward": 20}, {"id": "sr", "target": 1, "reward": 50},
    {"id": "win", "target": 1, "reward": 30}]}',
   'Objectifs du jour (M6c O2) : id (open : paquets ouverts, sr : cartes SR ou mieux tirées, win : victoires), cible du jour, récompense en W ; tous atteints : un paquet bonus de pack_size cartes (grâce quest:<jour>)')
on conflict do nothing;

-- Fuseau de la dernière lecture des objectifs ou de la dernière réclamation : jour des crochets, qui n'ont pas la requête du joueur.
alter table wm.user_state add column if not exists quest_tz text;

-- G1 (M6a) : la pierre tombale garde user_state ; le fuseau est un indice de lieu sans usage après la suppression (account_delete écrit la
-- pierre tombale en dernier ; ensuite wm.actor refuse le joueur et quest_state rend 401 avant d'écrire). Trigger, comme pack_log (2420).
create or replace function wm.quest_tz_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update wm.user_state set quest_tz = null where user_id = new.user_id and quest_tz is not null;
  return null;
end $$;

create or replace trigger deleted_accounts_quest_tz after insert on wm.deleted_accounts
  for each row execute function wm.quest_tz_forget();

-- Une ligne par joueur, jour (de son fuseau) et objectif ; progress borné à la cible au moment du crochet ; claimed_at : récompense reçue.
-- Partie avec le profil ; gardée à la suppression du compte, comme les succès : elle justifie les lignes quest du grand livre.
-- shortcut: jamais purgée (au plus une ligne par objectif, par joueur et par jour), purger les jours non réclamés si la table grossit.
create table if not exists wm.quest_progress (
  user_id uuid references public.profiles (id) on delete cascade,
  day date,
  quest_id text,
  progress int not null default 0 check (progress >= 0),
  claimed_at timestamptz,
  primary key (user_id, day, quest_id)
);

-- Une dotation bonus par joueur et par jour (crochet rejoué, réclamations concurrentes) ; les autres dotations ne sont pas visées.
create unique index if not exists grace_grants_quest_idx on wm.grace_grants (user_id, reason) where reason like 'quest:%';

-- « quest:<jour> » : motif de la dotation bonus, préfixe de la référence d'une récompense (quest:<jour>:<id>). to_char : indépendant de DateStyle.
create or replace function wm.quest_key(p_day date)
returns text language sql stable security definer set search_path = '' as $$
  select 'quest:' || to_char(p_day, 'YYYY-MM-DD')
$$;

-- Saut de fuseau (D§7.2, borné comme le Pro du jour et le quota de défis) : entre UTC−12 et UTC+14, trois jours coexistent. Au plus deux
-- réclamations d'un même objectif (p_quest), ou deux paquets bonus (p_quest null), sur 23 h glissantes : rend la sortie de la deuxième plus
-- récente de la fenêtre si la borne est atteinte, sinon null. Un joueur à fuseau fixe ne l'atteint jamais : trois jours de suite couvrent
-- plus de 23 h, même le jour de 23 h du changement d'heure. Lu profil tenu (quest_claim, quest_bump).
create or replace function wm.quest_hop(p_uid uuid, p_quest text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select (array_agg(t order by t desc))[2] + interval '23 hours' from (
    select claimed_at t from wm.quest_progress where p_quest is not null and user_id = p_uid and quest_id = p_quest
    union all
    select created_at from wm.grace_grants where p_quest is null and user_id = p_uid and reason like 'quest:%') x
  where t > now() - interval '23 hours'
$$;

-- Crochet de progression (draw_cards, battle_finish), appelé profil tenu : p_n de plus à l'objectif p_quest du jour du joueur, borné à la
-- cible ; un objectif absent de la config ou p_n < 1 : rien. Le dernier objectif atteint du jour pose la dotation bonus (une seule), sauf
-- saut de fuseau (quest_hop) : elle est alors posée par le premier crochet du même jour qui suit la sortie de la fenêtre.
create or replace function wm.quest_bump(p_uid uuid, p_quest text, p_n int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_all jsonb := (select value -> 'quests' from wm.config where key = 'daily_quests');
  v_target int := (select (q ->> 'target')::int from jsonb_array_elements(v_all) q where q ->> 'id' = p_quest);
  v_day date;
  v_p int;
begin
  if v_target is null or coalesce(p_n, 0) < 1 then
    return;
  end if;
  v_day := (now() at time zone wm.safe_tz((select quest_tz from wm.user_state where user_id = p_uid)))::date;
  insert into wm.quest_progress as r (user_id, day, quest_id, progress) values (p_uid, v_day, p_quest, least(p_n, v_target))
  on conflict (user_id, day, quest_id) do update set progress = least(r.progress + p_n, v_target)
  returning progress into v_p;
  if v_p >= v_target and not exists (select from jsonb_array_elements(v_all) q
      left join wm.quest_progress r on r.user_id = p_uid and r.day = v_day and r.quest_id = q ->> 'id'
      where coalesce(r.progress, 0) < (q ->> 'target')::int) and wm.quest_hop(p_uid, null) is null then
    insert into wm.grace_grants (user_id, size, reason)
    values (p_uid, (select value::int from wm.config where key = 'pack_size'), wm.quest_key(v_day))
    on conflict (user_id, reason) where reason like 'quest:%' do nothing;
  end if;
end $$;

-- Même signature, même corps et même réponse qu'en 2420 (non encore déployée, livrée avec elle), plus les crochets des objectifs du jour :
-- un paquet ouvert (open), et chaque carte SR ou mieux tirée (sr) ; dans les quatre ouvertures (open_pack, pro_daily_claim, claim_special,
-- claim_grace), toutes sous wm.lock_user.
-- Même signature, même corps et même réponse qu'en 1500 (déployée, non retouchée), plus pageviews (vues de la carte au tirage) et owned_copies
-- (exemplaires de la carte, brillante à part, après le paquet : « xN » du récapitulatif) dans chaque carte, et le paquet écrit dans
-- wm.pack_log. Toujours appelée sous wm.lock_user (open_pack, pro_daily_claim, claim_special, claim_grace) : deux paquets d'un même joueur
-- ne se croisent pas sur sa ligne.
create or replace function wm.draw_cards(p_uid uuid, p_n int, p_exclude public.rarity[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_w jsonb := (select value -> case when p.is_pro or p.is_vip then 'pro' else 'free' end
                from wm.config, public.profiles p where key = 'draw_weights' and p.id = p_uid);
  v_shiny jsonb := (select value from wm.config where key = 'shiny');
  v_out jsonb := '[]';
  v_id uuid;
  v_s boolean;
  v_new boolean;
  c public.cards;
  u public.user_cards;
begin
  for k in 1 .. p_n loop
    v_id := wm.pick_card(v_w, p_exclude);
    select * into c from public.cards where id = v_id;
    if not found then  -- aucune rareté tirable, ou pool manqué
      perform wm.raise_err(503, 'catalog_empty', 'Catalogue indisponible, réessaie dans un instant.');
    end if;
    v_s := (v_shiny -> 'scope') ? c.rarity::text and random() < (v_shiny ->> 'rate')::float8;
    v_new := not exists (select from public.user_cards where user_id = p_uid and card_id = c.id and is_shiny = v_s);
    u := wm.grant_copy(p_uid, c.id, v_s);
    v_out := v_out || jsonb_build_object('id', c.id, 'card_id', c.id, 'user_card_id', u.id,
      'card', jsonb_build_object('id', c.id, 'wikipedia_title', u.snapshot_title, 'rarity', u.snapshot_rarity, 'is_shiny', u.is_shiny),
      'wikipedia_title', u.snapshot_title, 'rarity', u.snapshot_rarity, 'snapshot_rarity', u.snapshot_rarity, 'is_shiny', u.is_shiny,
      'image_url', c.image_url, 'wikipedia_url', c.wikipedia_url, 'category', u.snapshot_category, 'summary', c.summary,
      'description', u.snapshot_category, 'atk', u.snapshot_atk, 'def', u.snapshot_def, 'hide_image', c.hide_image,
      'nsfw_image', c.nsfw_image, 'is_new', v_new, 'pageviews', c.pageviews);
  end loop;
  update wm.user_stats set packs_opened = packs_opened + 1, cards_obtained = cards_obtained + p_n where user_id = p_uid;
  v_out := (select coalesce(jsonb_agg(x || jsonb_build_object('owned_copies', (select sum(uc.count) from public.user_cards uc
        where uc.user_id = p_uid and uc.card_id = (x ->> 'card_id')::uuid and uc.is_shiny = (x ->> 'is_shiny')::boolean))
      order by (x ->> 'snapshot_rarity')::public.rarity, (x ->> 'is_shiny')::boolean, ord), '[]')
    from jsonb_array_elements(v_out) with ordinality e (x, ord));
  insert into wm.pack_log (user_id, opened_at, cards)
  values (p_uid, now(), (select coalesce(jsonb_agg(jsonb_build_object('card_id', x -> 'card_id', 'wikipedia_title', x -> 'wikipedia_title',
      'rarity', x -> 'rarity', 'is_shiny', x -> 'is_shiny', 'is_new', x -> 'is_new') order by ord), '[]')
    from jsonb_array_elements(v_out) with ordinality e (x, ord)))
  on conflict (user_id) do update set opened_at = excluded.opened_at, cards = excluded.cards;
  perform wm.quest_bump(p_uid, 'open', 1);
  perform wm.quest_bump(p_uid, 'sr', (select count(*)::int from jsonb_array_elements(v_out) x where (x ->> 'snapshot_rarity')::public.rarity >= 'SR'));
  return v_out;
end $$;

-- Redéfinie de 2430 : même signature, même corps et même réponse qu'en 2430 (non encore déployée, livrée avec elle), plus le crochet de
-- l'objectif « Gagne une bataille » du gagnant (les deux profils sont tenus par l'appelant).
-- Redéfinie de 2040 : même signature, même corps et même réponse qu'en 2040 (déployée, non retouchée), plus end_reason, lu de l'état
-- (jsonpath : jamais d'erreur de cast sur un game_state hérité) : ko si un joueur est à 0 PV, ratio si le 6ᵉ tour est joué, sinon forfeit
-- (battle_forfeit, account_delete) ; expire_battles le remplace par idle.
-- Fin de partie (M5a-2), appelée bataille et deux profils tenus : completed seulement depuis active (sinon XX000, jamais atteint par un
-- appelant correct), reward_win et reward_loss par wallet_apply par id croissant (M4-4), battles_won par upsert (user_stats absente d'un
-- profil migré, C19), battle_won et battle_lost (C10), puis guild_points_win à la guilde du gagnant, même contre un membre de sa guilde
-- (M5b-3), écrit dans game_state.guildPoints (G5, 0 sans guilde) sur la ligne déjà tenue.
create or replace function wm.battle_finish(p_battle_id uuid, p_winner uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := (select value from wm.config where key = 'battle');
  b public.battles;
  v_loser uuid;
  v_u uuid;
  v_gp int;
begin
  update public.battles set status = 'completed', winner_id = p_winner, updated_at = clock_timestamp(),
    end_reason = case when jsonb_path_exists(game_state, '$.players.* ? (@.currentHp <= 0)') then 'ko'
      when jsonb_path_exists(game_state, '$.turnHistory[last] ? (@.turnNumber >= 6)') then 'ratio' else 'forfeit' end,
    game_state = game_state || jsonb_build_object('phase', 'over', 'winnerId', p_winner, 'pendingAttack', null)
  where id = p_battle_id and status = 'active'
  returning * into b;
  if not found then
    raise exception 'battle_finish : bataille % non active', p_battle_id using errcode = 'XX000';
  end if;
  v_loser := case when p_winner = b.challenger_id then b.opponent_id else b.challenger_id end;
  for v_u in select u from unnest(array[b.challenger_id, b.opponent_id]) u order by u loop
    perform wm.wallet_apply(v_u, (c ->> case when v_u = p_winner then 'reward_win' else 'reward_loss' end)::int, 'battle', 'battle:' || b.id);
  end loop;
  insert into wm.user_stats as s (user_id, battles_won) values (p_winner, 1)
  on conflict (user_id) do update set battles_won = s.battles_won + 1;
  perform wm.quest_bump(p_winner, 'win', 1);
  -- Deux insertions hors de l'ordre des id (P28) sans risque : l'appelant tient déjà les deux profils en exclusif (lock_users).
  perform wm.notify_battle(array[p_winner], 'battle_won', b.id, v_loser);
  perform wm.notify_battle(array[v_loser], 'battle_lost', b.id, p_winner);
  -- Score de guilde en dernier (M5b-2) : la guilde prise en partage après les profils (C4) ; now(), début de la transaction (C18).
  v_gp := wm.guild_score_add(p_winner, 'battles', (c ->> 'guild_points_win')::int, now());
  update public.battles set game_state = game_state || jsonb_build_object('guildPoints', v_gp) where id = b.id;
end $$;

-- GET /api/quests : objectifs du jour du joueur dans le fuseau de la requête (jour, remise à zéro à son prochain minuit), chacun avec sa
-- cible, sa récompense, sa progression et sa réclamation ; bonus : objectifs atteints (réclamés ou non) sur le total, dotation du jour posée
-- (granted) et récupérée (claimed). La route fait access_check ; ici 401 pour un profil absent ou supprimé. Lecture qui garde le fuseau
-- (quest_tz, écrit seulement s'il change) : les crochets suivants comptent dans ce jour-là.
create or replace function wm.quest_state(p_uid uuid, p_tz text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tz text := wm.safe_tz(p_tz);
  v_day date := (now() at time zone v_tz)::date;
  v_list jsonb;
  g wm.grace_grants;
begin
  if not exists (select from public.profiles where id = p_uid) or exists (select from wm.deleted_accounts where user_id = p_uid) then
    perform wm.raise_err(401, 'unauthorized', 'Session expirée, reconnecte-toi.');
  end if;
  perform set_config('lock_timeout', '2s', true);
  update wm.user_state set quest_tz = v_tz where user_id = p_uid and quest_tz is distinct from v_tz;
  select coalesce(jsonb_agg(jsonb_build_object('id', q ->> 'id', 'target', (q ->> 'target')::int, 'reward', (q ->> 'reward')::int,
      'progress', least(coalesce(r.progress, 0), (q ->> 'target')::int), 'claimed_at', r.claimed_at) order by i), '[]')
  into v_list
  from wm.config c, jsonb_array_elements(c.value -> 'quests') with ordinality e (q, i)
  left join wm.quest_progress r on r.user_id = p_uid and r.day = v_day and r.quest_id = q ->> 'id'
  where c.key = 'daily_quests';
  select * into g from wm.grace_grants where user_id = p_uid and reason = wm.quest_key(v_day);
  return jsonb_build_object('day', v_day, 'resets_at', (v_day + 1)::timestamp at time zone v_tz, 'quests', v_list,
    'bonus', jsonb_build_object('reached', (select count(*) from jsonb_array_elements(v_list) x where (x ->> 'progress')::int >= (x ->> 'target')::int),
      'total', jsonb_array_length(v_list), 'granted', g.id is not null, 'claimed', g.claimed_at is not null));
end $$;

-- POST /api/quests/claim : récompense d'un objectif atteint du jour (fuseau de la requête, gardé pour les crochets), créditée une fois
-- (quest:<jour>:<id>) ; rend l'état relu. Chemin d'une écriture joueur : objectif inconnu refusé sans verrou, ligne relue sous le verrou du
-- profil (de deux réclamations concurrentes, la seconde voit claimed_at posé) ; saut de fuseau borné sous le verrou (quest_hop, 429). Un
-- objectif d'hier ne se réclame plus après minuit.
create or replace function wm.quest_claim(p_uid uuid, p_quest text, p_tz text, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_tz text := wm.safe_tz(p_tz);
  v_day date := (now() at time zone v_tz)::date;
  v_q jsonb := (select q from wm.config, jsonb_array_elements(value -> 'quests') q where key = 'daily_quests' and q ->> 'id' = p_quest);
  v_resp jsonb;
  v_retry timestamptz;
  r wm.quest_progress;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  if v_q is null then
    perform wm.raise_err(404, null, 'Objectif introuvable');
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  select * into r from wm.quest_progress where user_id = p_uid and day = v_day and quest_id = p_quest;
  if coalesce(r.progress, 0) < (v_q ->> 'target')::int then
    perform wm.raise_err(409, 'quest_not_reached', 'Cet objectif n''est pas encore atteint');
  end if;
  if r.claimed_at is not null then
    perform wm.raise_err(409, 'already_claimed', 'Cet objectif a déjà été réclamé');
  end if;
  v_retry := wm.quest_hop(p_uid, p_quest);
  if v_retry is not null then
    perform wm.raise_err(429, 'quest_hop', 'Cet objectif a déjà été réclamé deux fois en peu de temps, réessaie plus tard',
      jsonb_build_object('retry_after', v_retry));
  end if;
  update wm.quest_progress set claimed_at = now() where user_id = p_uid and day = v_day and quest_id = p_quest and claimed_at is null;
  perform wm.wallet_apply(p_uid, (v_q ->> 'reward')::int, 'quest', wm.quest_key(v_day) || ':' || p_quest);
  return wm.idem_store(p_uid, p_idem, wm.quest_state(p_uid, v_tz));
end $$;

-- Redéfinie de 2300 : même signature, même corps et même réponse qu'en 2300 (déployée, non retouchée), plus reason, le motif de la même
-- dotation (« quest:<jour> » : paquet bonus des objectifs du jour, nommé ainsi dans « Paquets offerts »).
-- Dotations de grâce en attente (C6) ; size = celle que wm.claim_grace prendra (la plus ancienne). La route fait access_check.
create or replace function wm.grace_status(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('available', count(*), 'size', (array_agg(size order by id))[1], 'reason', (array_agg(reason order by id))[1])
  from wm.grace_grants where user_id = p_uid and claimed_at is null
$$;

-- Redéfinie de 2420 : même signature, même corps et même réponse qu'en 2420 (non encore déployée, livrée avec elle), plus quest_money : ligne
-- quest sans objectif réclamé de son auteur, objectif réclamé sans sa ligne ; et quest_tz, fuseau gardé par une pierre tombale
-- (deleted_account). En-tête des contrôles : 2320.
create or replace function wm.check_invariants()
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(v), '[]') from (
    select jsonb_build_object('check', 'ledger_balance', 'user_id', p.id, 'balance', p.wikibidous_balance, 'ledger_sum', l.s,
      'discard_wb', coalesce(s.discard_wb, 0)) v
    from public.profiles p
    join (select user_id, sum(delta) s from wm.wb_ledger group by user_id) l on l.user_id = p.id
    left join wm.user_stats s on s.user_id = p.id
    where l.s + coalesce(s.discard_wb, 0) <> p.wikibidous_balance
    union all
    select jsonb_build_object('check', 'negative_balance', 'user_id', p.id)
    from public.profiles p where p.wikibidous_balance < 0
    union all
    select jsonb_build_object('check', 'rarity_counts', 'user_id', user_id, 'snapshot_rarity', snapshot_rarity, 'is_shiny', is_shiny,
      'rows', k.rows, 'copies', k.copies, 'actual_rows', a.n, 'actual_copies', a.c)
    from (select user_id, snapshot_rarity, is_shiny, count(*) n, sum(count) c from public.user_cards group by 1, 2, 3) a
    full join wm.user_rarity_counts k using (user_id, snapshot_rarity, is_shiny)
    where coalesce(a.n, 0) <> coalesce(k.rows, 0) or coalesce(a.c, 0) <> coalesce(k.copies, 0)
    union all
    -- shortcut: somme globale ; le grand livre cascade par joueur (1000_wm_core.sql:39), donc supprimer un seul côté d'une vente réglée
    -- la rend non nulle. La suppression de compte du M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel
    -- de auth.users.
    select jsonb_build_object('check', 'market_money', 'ledger', l.s, 'held', h.s)
    from (select coalesce(sum(delta), 0) s from wm.wb_ledger where reason in ('bid', 'refund', 'settle')) l,
      (select coalesce(sum(current_bid), 0) s from public.auctions where status = 'active' and current_bidder_id is not null) h
    where l.s + h.s <> 0
    union all
    -- Réservations d'après le grand livre : débit bid:<id> du miseur sans refund:<id>, montant = −delta. Une seule, du meneur, = current_bid.
    select jsonb_build_object('check', 'reservation', 'auction_id', a.id, 'current_bid', a.current_bid, 'unrefunded', r.amounts)
    from public.auctions a
    cross join lateral (select coalesce(jsonb_agg(-l.delta order by -l.delta), '[]') amounts, count(*) n, min(-l.delta) amount,
        bool_and(b.bidder_id = a.current_bidder_id) leader
      from public.auction_bids b
      join wm.wb_ledger l on l.reason = 'bid' and l.ref = 'bid:' || b.id and l.user_id = b.bidder_id
      where b.auction_id = a.id
        and not exists (select from wm.wb_ledger f where f.reason = 'refund' and f.ref = 'refund:' || b.id and f.user_id = b.bidder_id)) r
    where a.status = 'active' and a.current_bidder_id is not null
      and not coalesce(r.n = 1 and r.amount = a.current_bid and r.leader, false)
    union all
    select jsonb_build_object('check', 'escrow', 'auction_id', a.id, 'problem', 'missing')
    from public.auctions a where a.status = 'active' and not exists (select from wm.auction_escrow e where e.auction_id = a.id)
    union all
    select jsonb_build_object('check', 'escrow', 'auction_id', a.id, 'problem', 'orphan')
    from wm.auction_escrow e join public.auctions a on a.id = e.auction_id where a.status <> 'active'
    union all
    select jsonb_build_object('check', 'escrow', 'auction_id', e.auction_id, 'problem', 'owned')
    from wm.auction_escrow e where exists (select from public.user_cards uc where uc.id = (e.user_card ->> 'id')::uuid)
    union all
    -- shortcut: même limite que market_money : le grand livre cascade par joueur, supprimer un seul des deux joueurs déséquilibre la
    -- référence. La suppression de compte du M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel de
    -- auth.users.
    select jsonb_build_object('check', 'trade_money', 'ref', ref, 'sum', sum(delta))
    from wm.wb_ledger where reason = 'trade' group by ref having sum(delta) <> 0
    union all
    -- shortcut: même limite que market_money : la suppression d'un seul joueur déséquilibre la référence. La suppression de compte du
    -- M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel de auth.users.
    -- Ligne battle hors d'une bataille completed de son auteur ; jointure sur le texte : une ref mal formée est une violation, pas un 22P02.
    select jsonb_build_object('check', 'battle_money', 'ref', l.ref, 'user_id', l.user_id)
    from wm.wb_ledger l
    where l.reason = 'battle'
      and not exists (select from public.battles b where l.ref = 'battle:' || b.id::text and b.status = 'completed'
        and l.user_id in (b.challenger_id, b.opponent_id))
    union all
    -- Joueur d'une bataille completed sans sa ligne battle:<id> (unique (reason, ref, user_id) : au plus une).
    select jsonb_build_object('check', 'battle_money', 'battle_id', b.id, 'user_id', u.id)
    from public.battles b
    cross join lateral (values (b.challenger_id), (b.opponent_id)) u (id)
    where b.status = 'completed'
      and not exists (select from wm.wb_ledger l where l.reason = 'battle' and l.ref = 'battle:' || b.id::text and l.user_id = u.id)
    union all
    -- shortcut: même limite que market_money : la suppression d'un seul joueur déséquilibre la référence. La suppression de compte du
    -- M6a garde la ligne profiles (G1) : la limite ne vaut plus que pour un delete manuel de auth.users.
    -- Ligne achievement hors d'un succès réclamé de son auteur ; jointure sur le texte : une ref mal formée est une violation, pas un 22P02.
    select jsonb_build_object('check', 'ach_money', 'ref', l.ref, 'user_id', l.user_id)
    from wm.wb_ledger l
    where l.reason = 'achievement'
      and not exists (select from public.user_achievements ua where l.ref = 'ach:' || ua.achievement_id::text and ua.user_id = l.user_id
        and ua.claimed_at is not null)
    union all
    -- Succès réclamé sans sa ligne ach:<id> (unique (reason, ref, user_id) : au plus une).
    -- shortcut: réclamations migrées sans ligne ach:<id> (D:612, R:515) : le rapprochement du M7 les exclut (ligne d'ouverture ach ou filtre sur claimed_at avant la migration).
    select jsonb_build_object('check', 'ach_money', 'achievement_id', ua.achievement_id, 'user_id', ua.user_id)
    from public.user_achievements ua
    where ua.claimed_at is not null
      and not exists (select from wm.wb_ledger l where l.reason = 'achievement' and l.ref = 'ach:' || ua.achievement_id::text
        and l.user_id = ua.user_id)
    union all
    -- Ligne quest hors d'un objectif du jour réclamé de son auteur (quest:<jour>:<id>, 2440) ; jointure sur le texte : une ref mal formée est
    -- une violation, pas une erreur de cast. Les objectifs restent à la suppression du compte (comme les succès), avec leurs lignes.
    select jsonb_build_object('check', 'quest_money', 'ref', l.ref, 'user_id', l.user_id)
    from wm.wb_ledger l
    where l.reason = 'quest'
      and not exists (select from wm.quest_progress q where q.user_id = l.user_id and l.ref = wm.quest_key(q.day) || ':' || q.quest_id
        and q.claimed_at is not null)
    union all
    -- Objectif réclamé sans sa ligne quest:<jour>:<id> (unique (reason, ref, user_id) : au plus une).
    select jsonb_build_object('check', 'quest_money', 'day', q.day, 'quest_id', q.quest_id, 'user_id', q.user_id)
    from wm.quest_progress q
    where q.claimed_at is not null
      and not exists (select from wm.wb_ledger l where l.reason = 'quest' and l.ref = wm.quest_key(q.day) || ':' || q.quest_id
        and l.user_id = q.user_id)
    union all
    -- Carte retirée par le staff (wm.card_removals) encore tirable.
    select jsonb_build_object('check', 'pool_removed', 'card_id', p.card_id)
    from wm.draw_pool p join wm.card_removals r using (card_id)
    union all
    -- Pierre tombale (G1) qui garde une donnée propre ou un engagement ouvert.
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', k.problem)
    from wm.deleted_accounts d
    cross join lateral (
      select 'cards' problem where exists (select from public.user_cards uc where uc.user_id = d.user_id)
      union all
      select 'auction' where exists (select from public.auctions a where a.status = 'active'
        and d.user_id in (a.seller_id, a.current_bidder_id))
      union all
      select 'trade' where exists (select from public.trades t where t.status = 'pending' and d.user_id in (t.initiator_id, t.recipient_id))
      union all
      select 'battle' where exists (select from public.battles b
        where b.status in ('pending', 'deck_selection', 'generating_quizzes', 'active') and d.user_id in (b.challenger_id, b.opponent_id))
      union all
      select 'guild' where exists (select from public.guild_members gm where gm.user_id = d.user_id)
      union all
      select 'push' where exists (select from public.push_subscriptions ps where ps.user_id = d.user_id)
      union all
      select 'friend' where exists (select from public.friendships f where d.user_id in (f.requester_id, f.addressee_id))
      union all
      select 'pack_log' where exists (select from wm.pack_log l where l.user_id = d.user_id)
    ) k
    union all
    -- Fuseau des objectifs gardé par une pierre tombale. Jointure à part, pas une branche de plus du lateral : son coût estimé ferait passer
    -- la requête au-dessus de jit_above_cost (compilation JIT à chaque appel, 130 ms mesurés sur le banc).
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', 'quest_tz')
    from wm.deleted_accounts d join wm.user_state s using (user_id) where s.quest_tz is not null
    union all
    -- Ligne stripe sans achat wb_2500 de même session et même joueur, ou d'un autre montant ; jointure sur le texte (pas de cast).
    select jsonb_build_object('check', 'stripe_purchase', 'ref', l.ref, 'user_id', l.user_id,
      'problem', case when u.session_id is null then 'no_purchase' else 'amount' end)
    from wm.wb_ledger l
    left join wm.purchases u on l.ref = 'stripe:' || u.session_id and u.user_id = l.user_id and u.item = 'wb_2500'
    where l.reason = 'stripe' and (u.session_id is null or l.delta <> u.wb)
    union all
    -- Achat wb_2500 sans sa ligne stripe:<session_id> (unique (reason, ref, user_id) : au plus une).
    select jsonb_build_object('check', 'stripe_purchase', 'session_id', u.session_id, 'user_id', u.user_id, 'problem', 'no_ledger')
    from wm.purchases u
    where u.item = 'wb_2500'
      and not exists (select from wm.wb_ledger l where l.reason = 'stripe' and l.ref = 'stripe:' || u.session_id and l.user_id = u.user_id)
    union all
    -- Abonnement active ou trialing dont le profil n'est pas Pro (G4) ; l'inverse (Pro sans abonnement) est permis : is_pro posé à la
    -- main (fixtures, G23) ou d'avant le M6b.
    select jsonb_build_object('check', 'stripe_pro', 'subscription_id', s.id, 'user_id', s.user_id)
    from wm.subscriptions s join public.profiles p on p.id = s.user_id
    where s.status in ('active', 'trialing') and not p.is_pro
  ) x
$$;

-- Redéfinie de 2420 : même signature, même corps et même réponse qu'en 2420 (non encore déployée, livrée avec elle), plus quests : la
-- progression du joueur, jour par jour (wm.quest_progress, droit d'accès) ; le fuseau gardé (quest_tz) vient avec state.
create or replace function wm.account_export(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_int int := (select (value ->> 'interval_s')::int from wm.config where key = 'account_export');
  v_at timestamptz;
  v_email text;
begin
  perform wm.access_check(p_uid);  -- avant le verrou : une suppression concurrente ne fait que rendre au propriétaire ses propres données (sans risque)
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  select export_at into v_at from wm.user_state where user_id = p_uid;
  if v_at > now() - make_interval(secs => v_int) then
    perform wm.raise_err(429, null, 'Le site demande de ralentir',
      jsonb_build_object('retry_after', least(v_int, greatest(1, ceil(extract(epoch from v_at + make_interval(secs => v_int) - now()))::int))));
  end if;
  update wm.user_state set export_at = now() where user_id = p_uid;
  select email into v_email from auth.users where id = p_uid;
  return jsonb_build_object(
    'format', 'export-compte', 'version', 1, 'generated_at', now(),
    'account', (select jsonb_build_object('id', p.id, 'email', v_email, 'username', p.username, 'bio', p.bio, 'avatar_url', p.avatar_url,
        'is_public', p.is_public, 'created_at', p.created_at, 'last_seen_at', p.last_seen_at, 'is_pro', p.is_pro, 'is_vip', p.is_vip,
        'pack_cap', p.pack_cap, 'packs_remaining', p.packs_remaining, 'packs_last_regen_at', p.packs_last_regen_at,
        'wikibidous_balance', p.wikibidous_balance) from public.profiles p where p.id = p_uid),
    'state', (select to_jsonb(s) from wm.user_state s where s.user_id = p_uid),
    'stats', (select to_jsonb(s) from wm.user_stats s where s.user_id = p_uid),
    'preferences', (select to_jsonb(s) from wm.user_prefs s where s.user_id = p_uid),
    'notification_prefs', (select to_jsonb(s) from wm.notification_prefs s where s.user_id = p_uid),
    'push_subscriptions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'created_at', s.created_at)
      order by s.created_at, s.id) from public.push_subscriptions s where s.user_id = p_uid), '[]'),
    'notifications', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at, n.id)
      from public.notifications n where n.user_id = p_uid), '[]'),
    'cards', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('tags', coalesce((select jsonb_agg(t.name order by t.name, t.id)
        from public.user_card_tags x join public.tags t on t.id = x.tag_id where x.user_card_id = c.id), '[]')) order by c.obtained_at, c.id)
      from public.user_cards c where c.user_id = p_uid), '[]'),
    'tags', coalesce((select jsonb_agg(to_jsonb(t) order by t.created_at, t.id) from public.tags t where t.user_id = p_uid), '[]'),
    'wishlist', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at, w.card_id)
      from public.wishlist_items w where w.user_id = p_uid), '[]'),
    'showcase', coalesce((select jsonb_agg(to_jsonb(s) order by s.position, s.user_card_id) from public.showcase s where s.user_id = p_uid), '[]'),
    'ledger', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at, l.id) from wm.wb_ledger l where l.user_id = p_uid), '[]'),
    'auctions_sold', coalesce((select jsonb_agg(to_jsonb(a) - 'snapshot_search_document' order by a.created_at, a.id)
      from public.auctions a where a.seller_id = p_uid), '[]'),
    'bids', coalesce((select jsonb_agg(to_jsonb(b) order by b.placed_at, b.id) from public.auction_bids b where b.bidder_id = p_uid), '[]'),
    'trades', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(i) order by i.id)
        from public.trade_items i where i.trade_id = t.id), '[]')) order by t.created_at, t.id)
      from public.trades t where p_uid in (t.initiator_id, t.recipient_id)), '[]'),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('friendship_id', f.id, 'status', f.status, 'other_username', o.username,
        'created_at', f.created_at) order by f.created_at, f.id)
      from public.friendships f join public.profiles o on o.id = case when f.requester_id = p_uid then f.addressee_id else f.requester_id end
      where p_uid in (f.requester_id, f.addressee_id)), '[]'),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'direction', case when m.sender_id = p_uid then 'sent' else 'received' end,
        'other_username', o.username, 'content', m.content, 'read', m.read, 'created_at', m.created_at) order by m.created_at, m.id)
      from public.chat_messages m join public.profiles o on o.id = case when m.sender_id = p_uid then m.recipient_id else m.sender_id end
      where p_uid in (m.sender_id, m.recipient_id)), '[]'),
    'reports_filed', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reported_username', o.username, 'reason', r.reason,
        'details', r.details, 'created_at', r.created_at) order by r.created_at, r.id)
      from public.reports r join public.profiles o on o.id = r.reported_user_id where r.reporter_id = p_uid), '[]'),
    'battles', coalesce((select jsonb_agg(wm.battle_json(b, p_uid) || jsonb_build_object('my_deck',
        (select d.card_ids from public.battle_decks d where d.battle_id = b.id and d.user_id = p_uid)) order by b.created_at, b.id)
      from public.battles b where p_uid in (b.challenger_id, b.opponent_id)), '[]'),
    'guild', jsonb_build_object(
      'membership', (select to_jsonb(m) || jsonb_build_object('guild_name', g.name) from public.guild_members m
        join public.guilds g on g.id = m.guild_id where m.user_id = p_uid),
      'wishes', coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at, w.id) from public.guild_wishlists w where w.user_id = p_uid), '[]'),
      'donations_given', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at, d.id)
        from public.guild_donations d where d.donor_id = p_uid), '[]'),
      'donations_received', coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at, d.id)
        from public.guild_donations d where d.recipient_id = p_uid), '[]'),
      'messages', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at, m.id)
        from public.guild_chat_messages m where m.user_id = p_uid), '[]'),
      'invites_received', coalesce((select jsonb_agg(jsonb_build_object('guild_id', i.guild_id, 'guild_name', g.name, 'inviter_username', o.username,
          'created_at', i.created_at) order by i.created_at, i.guild_id)
        from wm.guild_invites i join public.guilds g on g.id = i.guild_id left join public.profiles o on o.id = i.inviter_id
        where i.user_id = p_uid), '[]')),
    'achievements', coalesce((select jsonb_agg(to_jsonb(a) order by a.unlocked_at, a.achievement_id)
      from public.user_achievements a where a.user_id = p_uid), '[]'),
    'pro_daily_claims', coalesce((select jsonb_agg(to_jsonb(c) order by c.claimed_at, c.day)
      from wm.pro_daily_claims c where c.user_id = p_uid), '[]'),
    'special_pack_claims', coalesce((select jsonb_agg(to_jsonb(c) order by c.claimed_at, c.pack_id)
      from wm.special_pack_claims c where c.user_id = p_uid), '[]'),
    'grace_grants', coalesce((select jsonb_agg(to_jsonb(g) - 'created_by' order by g.created_at, g.id)
      from wm.grace_grants g where g.user_id = p_uid), '[]'),
    'sanctions', coalesce((select jsonb_agg(jsonb_build_object('kind', s.kind, 'reason', s.reason, 'starts_at', s.starts_at,
        'ends_at', s.ends_at, 'revoked_at', s.revoked_at) order by s.created_at, s.id) from wm.sanctions s where s.user_id = p_uid), '[]'),
    'image_reports', coalesce((select jsonb_agg(jsonb_build_object('card_id', r.card_id, 'created_at', r.created_at)
      order by r.created_at, r.card_id) from wm.card_image_reports r where r.user_id = p_uid), '[]'),
    'staff_role', (select s.role from wm.staff s where s.user_id = p_uid),
    'stripe_customer_id', (select c.customer_id from wm.stripe_customers c where c.user_id = p_uid),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'status', s.status, 'current_period_end', s.current_period_end,
        'cancel_at_period_end', s.cancel_at_period_end, 'cancel_at', s.cancel_at, 'canceled_at', s.canceled_at,
        'latest_invoice_status', s.latest_invoice_status, 'updated_at', s.updated_at) order by s.updated_at, s.id)
      from wm.subscriptions s where s.user_id = p_uid), '[]'),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('session_id', u.session_id, 'item', u.item, 'amount', u.amount,
        'currency', u.currency, 'consent', u.consent, 'wb', u.wb, 'created_at', u.created_at) order by u.created_at, u.session_id)
      from wm.purchases u where u.user_id = p_uid), '[]'),
    'last_pack', (select to_jsonb(l) from wm.pack_log l where l.user_id = p_uid),
    'quests', coalesce((select jsonb_agg(to_jsonb(q) order by q.day, q.quest_id) from wm.quest_progress q where q.user_id = p_uid), '[]'));
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
