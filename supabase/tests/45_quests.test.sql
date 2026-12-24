-- Objectifs du jour (2440_wm_daily_quests.sql, M6c Task 20, O2, écart E8) : config daily_quests, progression par paquet ouvert et par SR
-- tirée (draw_cards, donc les quatre ouvertures), par victoire (battle_finish), jour du fuseau du joueur (celui de sa dernière lecture),
-- réclamation unique créditée par wallet_apply (quest:<jour>:<id>), paquet bonus en dotation de grâce quest:<jour> unique, hors réserve ;
-- grace_status (reason), check_invariants (quest_money) et account_export (quests). Une seule transaction pour tout le fichier (now()
-- figé) ; mini-catalogue créé ici (le catalogue d'essai n'est pas chargé), tirage forcé par draw_weights ; check_invariants est global :
-- chaque bloc ne crée que ses joueurs, une violation voulue est faite dans une sous-transaction annulée (WMT00). La concurrence de deux
-- réclamations est dans 45_quests_concurrency.test.sh (une transaction unique ne peut pas l'exercer).

-- Exécute p_sql et renvoie le detail JSON de l'erreur P0001 levée (null si aucune).
create function pg_temp.err(p_sql text) returns jsonb language plpgsql as $$
declare d text; begin
  execute p_sql;
  return null;
exception when sqlstate 'P0001' then
  get stacked diagnostics d = pg_exception_detail;
  return d::jsonb;
end $$;

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

-- Joueur vérifié avec p_stock paquets.
create function pg_temp.player(p_name text, p_stock int default 10) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name); begin
  perform wm.set_human_verified(u);
  update public.profiles set packs_remaining = p_stock where id = u;
  return u;
end $$;

-- Objectif p_id d'un état.
create function pg_temp.q(p_state jsonb, p_id text) returns jsonb language sql as $$
  select x from jsonb_array_elements(p_state -> 'quests') x where x ->> 'id' = p_id
$$;

-- Progression de chaque objectif, dans l'ordre de la config : « open:1 sr:0 win:0 ».
create function pg_temp.prog(p_state jsonb) returns text language sql as $$
  select string_agg(format('%s:%s', x ->> 'id', x ->> 'progress'), ' ' order by i) from jsonb_array_elements(p_state -> 'quests') with ordinality e (x, i)
$$;

-- Jour de Paris (fuseau par défaut des crochets et de la lecture de ce fichier).
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;

select pg_temp.inv('début de 45');

-- Rejeu de 2420 (draw_cards, check_invariants, account_export) et de 2430 (battle_finish), qui définissent les fonctions que 2440 redéfinit
-- (grace_status : 2300, non rejouée ici, 40_stripe la rejoue), puis de 2440 deux fois (R-num, M5b-18) : la suite exerce les corps de
-- l'ordre lexical. Config gardée par le rejeu ; table, colonne et index ; réglages des fonctions ; aucun droit hors service_role.
update wm.config set value = '{"quests": [{"id": "open", "target": 4, "reward": 1}]}' where key = 'daily_quests';
\ir ../migrations/2420_wm_pack_extras.sql
\ir ../migrations/2430_wm_battle_extras.sql
\ir ../migrations/2440_wm_daily_quests.sql
\ir ../migrations/2440_wm_daily_quests.sql
-- Puis 2480 (Task 24, O9), qui redéfinit account_export (statistiques par membre) et guild_score_add (M5b-18).
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ begin
  assert (select value from wm.config where key = 'daily_quests') = '{"quests": [{"id": "open", "target": 4, "reward": 1}]}'::jsonb,
    'valeur posée écrasée par le rejeu';
  update wm.config set value = '{"quests": [{"id": "open", "target": 3, "reward": 20}, {"id": "sr", "target": 1, "reward": 50},
    {"id": "win", "target": 1, "reward": 30}]}' where key = 'daily_quests';
  assert (select coalesce(note, '') <> '' from wm.config where key = 'daily_quests'), 'note de daily_quests';
  assert (select string_agg(format('%s %s %s', column_name, udt_name, is_nullable), ', ' order by column_name)
    from information_schema.columns where table_schema = 'wm' and table_name = 'quest_progress')
    = 'claimed_at timestamptz YES, day date NO, progress int4 NO, quest_id text NO, user_id uuid NO', 'colonnes de quest_progress';
  assert (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'wm.quest_progress'::regclass and contype = 'p')
    = 'PRIMARY KEY (user_id, day, quest_id)', 'une ligne par joueur, jour et objectif';
  assert (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'wm.quest_progress'::regclass and contype = 'f')
    = 'FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE', 'partie avec le profil';
  assert (select format('%s %s', udt_name, is_nullable) from information_schema.columns
    where table_schema = 'wm' and table_name = 'user_state' and column_name = 'quest_tz') = 'text YES', 'user_state.quest_tz';
  assert (select indexdef from pg_indexes where schemaname = 'wm' and indexname = 'grace_grants_quest_idx')
    = 'CREATE UNIQUE INDEX grace_grants_quest_idx ON wm.grace_grants USING btree (user_id, reason) WHERE (reason ~~ ''quest:%''::text)',
    'une dotation bonus par joueur et par jour';
  assert (select array_agg(format('%s:%s:%s:%s', proname, prosecdef, provolatile, proconfig) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname in ('account_export', 'battle_finish', 'check_invariants', 'draw_cards',
      'grace_status', 'quest_bump', 'quest_claim', 'quest_hop', 'quest_key', 'quest_state', 'quest_tz_forget'))
    = array['account_export:t:v:{"search_path=\"\""}', 'battle_finish:t:v:{"search_path=\"\""}', 'check_invariants:t:v:{"search_path=\"\""}',
      'draw_cards:t:v:{"search_path=\"\""}', 'grace_status:t:s:{"search_path=\"\""}', 'quest_bump:t:v:{"search_path=\"\""}',
      'quest_claim:t:v:{"search_path=\"\""}', 'quest_hop:t:s:{"search_path=\"\""}', 'quest_key:t:s:{"search_path=\"\""}',
      'quest_state:t:v:{"search_path=\"\""}', 'quest_tz_forget:t:v:{"search_path=\"\""}'],
    'réglages des fonctions de 2440';
  assert (select pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'wm.deleted_accounts'::regclass and tgname = 'deleted_accounts_quest_tz')
    = 'CREATE TRIGGER deleted_accounts_quest_tz AFTER INSERT ON wm.deleted_accounts FOR EACH ROW EXECUTE FUNCTION wm.quest_tz_forget()',
    'fuseau effacé à la suppression du compte';
  assert not has_table_privilege('authenticated', 'wm.quest_progress', 'select') and not has_table_privilege('anon', 'wm.quest_progress', 'select')
    and not has_function_privilege('authenticated', 'wm.quest_state(uuid, text)', 'execute')
    and has_function_privilege('service_role', 'wm.quest_claim(uuid, text, text, text)', 'execute'), 'droits';
  assert wm.quest_key('2026-03-05') = 'quest:2026-03-05', 'clé du jour';
end $$;

-- Mini-catalogue : une C, une SR, une UR ; gratuit → C (les blocs qui veulent une SR changent les poids) ; brillantes impossibles (scope L).
do $$ begin
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, category) values
    ('Quête C', 'https://fr.wikipedia.org/wiki/Quete_C', 'C', 10, 20, 'Essai'),
    ('Quête SR', 'https://fr.wikipedia.org/wiki/Quete_SR', 'SR', 30, 40, 'Essai'),
    ('Quête UR', 'https://fr.wikipedia.org/wiki/Quete_UR', 'UR', 50, 60, 'Essai');
  perform wm.rebuild_draw_pool();
  update wm.config set value = '{"free":{"C":1},"pro":{"C":1}}' where key = 'draw_weights';
  update wm.config set value = '0' where key = 'open_min_interval_s';
end $$;

-- Joueur neuf : trois objectifs à 0 dans l'ordre de la config (cibles et récompenses de la maquette), aucun bonus ; jour et remise à zéro
-- de minuit dans le fuseau lu ; la lecture garde ce fuseau (quest_tz), sans réécrire une valeur égale. Fuseau inconnu ou null : Paris.
do $$ declare u uuid := pg_temp.player('Quest0'); s jsonb; begin
  s := wm.quest_state(u, 'Europe/Paris');
  assert s = jsonb_build_object('day', pg_temp.today(), 'resets_at', (pg_temp.today() + 1)::timestamp at time zone 'Europe/Paris',
    'quests', '[{"id": "open", "target": 3, "reward": 20, "progress": 0, "claimed_at": null},
      {"id": "sr", "target": 1, "reward": 50, "progress": 0, "claimed_at": null},
      {"id": "win", "target": 1, "reward": 30, "progress": 0, "claimed_at": null}]'::jsonb,
    'bonus', '{"reached": 0, "total": 3, "granted": false, "claimed": false}'::jsonb), s::text;
  assert (select quest_tz from wm.user_state where user_id = u) = 'Europe/Paris', 'fuseau gardé';
  assert wm.quest_state(u, 'Nowhere/Atlantis') = s and wm.quest_state(u, null) = s, 'fuseau inconnu ou null : Paris';
  assert (select quest_tz from wm.user_state where user_id = u) = 'Europe/Paris', 'repli gardé tel quel';
  assert pg_temp.err(format('select wm.quest_state(%L, %L)', gen_random_uuid(), 'Europe/Paris')) ->> 'code' = 'unauthorized', 'profil absent';
end $$;

-- Progression par ouverture : chaque paquet ouvert compte 1 (open_pack, et les trois autres ouvertures par draw_cards), jauge bornée à la
-- cible ; une SR ou mieux tirée compte pour « Trouve une SR » (une seule suffit, deux dans un paquet ne dépassent pas la cible), une C non.
do $$ declare u uuid := pg_temp.player('Quest1'); v uuid := pg_temp.player('QuestUR'); sp uuid; begin
  perform wm.open_pack(u, 'Europe/Paris');
  assert pg_temp.prog(wm.quest_state(u, 'Europe/Paris')) = 'open:1 sr:0 win:0', pg_temp.prog(wm.quest_state(u, 'Europe/Paris'));
  insert into wm.grace_grants (user_id, size) values (u, 1);
  perform wm.claim_grace(u);
  insert into wm.special_packs (name, size) values ('Quête spéciale', 1) returning id into sp;
  perform wm.claim_special(u, sp);
  perform wm.open_pack(u, 'Europe/Paris');
  assert (select progress from wm.quest_progress where user_id = u and day = pg_temp.today() and quest_id = 'open') = 3, 'bornée à la cible';
  assert pg_temp.prog(wm.quest_state(u, 'Europe/Paris')) = 'open:3 sr:0 win:0', 'C seules : aucune SR';
  update wm.config set value = '{"free":{"SR":1},"pro":{"SR":1}}' where key = 'draw_weights';
  perform wm.open_pack(u, 'Europe/Paris');
  assert pg_temp.prog(wm.quest_state(u, 'Europe/Paris')) = 'open:3 sr:1 win:0', 'SR tirée';
  assert (select progress from wm.quest_progress where user_id = u and day = pg_temp.today() and quest_id = 'sr') = 1, 'cinq SR, cible 1';
  update wm.config set value = '{"free":{"UR":1},"pro":{"UR":1}}' where key = 'draw_weights';
  perform wm.open_pack(v, 'Europe/Paris');
  assert pg_temp.prog(wm.quest_state(v, 'Europe/Paris')) = 'open:1 sr:1 win:0', 'mieux qu''une SR';
  update wm.config set value = '{"free":{"C":1},"pro":{"C":1}}' where key = 'draw_weights';
end $$;

-- Progression par victoire : la fin de partie (battle_finish, appelée profils tenus) compte 1 au gagnant, rien au perdant.
do $$ declare a uuid := pg_temp.player('QuestWin'); b uuid := pg_temp.player('QuestLose'); x uuid; begin
  insert into public.battles (challenger_id, opponent_id, status, game_state) values (a, b, 'active', '{"players": {}, "turnHistory": []}')
  returning id into x;
  perform wm.lock_users(array[a, b]);
  perform wm.battle_finish(x, a);
  assert pg_temp.prog(wm.quest_state(a, 'Europe/Paris')) = 'open:0 sr:0 win:1', 'victoire comptée au gagnant';
  assert pg_temp.prog(wm.quest_state(b, 'Europe/Paris')) = 'open:0 sr:0 win:0', 'rien au perdant';
  perform pg_temp.inv('victoire');
end $$;

-- Jour du fuseau du joueur : les crochets comptent dans le fuseau de sa dernière lecture (Kiritimati, UTC+14), la lecture dans un fuseau
-- dont le jour diffère toujours (Pago Pago, UTC−11 : 25 h d'écart) n'en voit rien, et la remise à zéro est le minuit de ce fuseau ; une
-- progression d'hier ne compte pas aujourd'hui.
do $$ declare u uuid := pg_temp.player('QuestTz'); k date := (now() at time zone 'Pacific/Kiritimati')::date; s jsonb; begin
  perform wm.quest_state(u, 'Pacific/Kiritimati');
  perform wm.open_pack(u, 'Europe/Paris');
  assert (select day from wm.quest_progress where user_id = u) = k, 'jour du fuseau gardé, pas celui de la requête du paquet';
  assert pg_temp.prog(wm.quest_state(u, 'Pacific/Kiritimati')) = 'open:1 sr:0 win:0', 'lu dans le même fuseau';
  s := wm.quest_state(u, 'Pacific/Pago_Pago');
  assert pg_temp.prog(s) = 'open:0 sr:0 win:0' and s ->> 'day' = ((now() at time zone 'Pacific/Pago_Pago')::date)::text, 'autre jour : ' || s::text;
  assert (s ->> 'resets_at')::timestamptz = ((now() at time zone 'Pacific/Pago_Pago')::date + 1)::timestamp at time zone 'Pacific/Pago_Pago'
    and (s ->> 'resets_at')::timestamptz > now() and (s ->> 'resets_at')::timestamptz <= now() + interval '1 day', 'remise à zéro : ' || s::text;
  perform wm.open_pack(u, 'Europe/Paris');
  assert pg_temp.prog(wm.quest_state(u, 'Pacific/Pago_Pago')) = 'open:1 sr:0 win:0', 'le nouveau fuseau suit la lecture';
end $$;

do $$ declare u uuid := pg_temp.player('QuestYesterday'); begin
  insert into wm.quest_progress (user_id, day, quest_id, progress) values (u, pg_temp.today() - 1, 'open', 3), (u, pg_temp.today() - 1, 'win', 1);
  assert pg_temp.prog(wm.quest_state(u, 'Europe/Paris')) = 'open:0 sr:0 win:0', 'hier ne compte pas aujourd''hui';
end $$;

-- Réclamation : objectif inconnu → 404 ; pas atteint → 409 ; atteint → +20 W (quest:<jour>:open, une ligne), réponse = l'état relu avec
-- claimed_at ; la même clé rejoue la réponse sans second crédit ; une seconde réclamation → 409 ; un objectif d'hier ne se réclame pas.
do $$ declare u uuid := pg_temp.player('QuestClaim'); k text := gen_random_uuid()::text; r jsonb; again jsonb; e jsonb; begin
  e := pg_temp.err(format('select wm.quest_claim(%L, %L, %L)', u, 'nope', 'Europe/Paris'));
  assert e @> '{"status": 404, "error": "Objectif introuvable"}', e::text;
  e := pg_temp.err(format('select wm.quest_claim(%L, %L, %L)', u, 'open', 'Europe/Paris'));
  assert e @> '{"status": 409, "code": "quest_not_reached", "error": "Cet objectif n''est pas encore atteint"}', e::text;
  insert into wm.quest_progress (user_id, day, quest_id, progress) values (u, pg_temp.today() - 1, 'sr', 1);
  e := pg_temp.err(format('select wm.quest_claim(%L, %L, %L)', u, 'sr', 'Europe/Paris'));
  assert e ->> 'code' = 'quest_not_reached', 'hier : ' || e::text;
  perform wm.open_pack(u, 'Europe/Paris'); perform wm.open_pack(u, 'Europe/Paris'); perform wm.open_pack(u, 'Europe/Paris');
  r := wm.quest_claim(u, 'open', 'Europe/Paris', k);
  assert r - 'quests' = wm.quest_state(u, 'Europe/Paris') - 'quests' and (pg_temp.q(r, 'open') ->> 'claimed_at')::timestamptz = now()
    and pg_temp.q(r, 'open') - 'claimed_at' = '{"id": "open", "target": 3, "reward": 20, "progress": 3}', 'réponse : ' || r::text;
  assert r = wm.quest_state(u, 'Europe/Paris'), 'réponse = état relu';
  assert (select wikibidous_balance from public.profiles where id = u) = 20, 'crédit';
  assert (select array_agg(format('%s %s %s', reason, ref, delta)) from wm.wb_ledger where user_id = u and reason = 'quest')
    = array[format('quest quest:%s:open 20', to_char(pg_temp.today(), 'YYYY-MM-DD'))], 'ligne du grand livre';
  again := wm.quest_claim(u, 'open', 'Europe/Paris', k);
  assert again = r and (select wikibidous_balance from public.profiles where id = u) = 20, 'rejeu sans effet';
  e := pg_temp.err(format('select wm.quest_claim(%L, %L, %L)', u, 'open', 'Europe/Paris'));
  assert e @> '{"status": 409, "code": "already_claimed", "error": "Cet objectif a déjà été réclamé"}', e::text;
  assert (select count(*) from wm.wb_ledger where user_id = u and reason = 'quest') = 1, 'un seul crédit';
  perform pg_temp.inv('réclamation');
end $$;

-- Saut de fuseau (D§7.2, revue adverse I1) : trois jours d'un même instant (Kiritimati, Pago Pago : jours toujours différents ; le troisième
-- par un fuseau POSIX que seul le SQL accepte, la route le refuse) : un même objectif se réclame au plus deux fois sur 23 h glissantes
-- (429, retry_after à la sortie de la deuxième plus récente), et le paquet bonus est posé au plus deux fois sur 23 h ; passée la fenêtre,
-- la réclamation passe, et le bonus est posé au crochet suivant.
do $$ declare u uuid := pg_temp.player('QuestHop'); v uuid := pg_temp.player('QuestHopBonus'); e jsonb; tz text; begin
  insert into wm.quest_progress (user_id, day, quest_id, progress)
  select u, (now() at time zone t)::date, 'win', 1 from unnest(array['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'XYZ-99']) t;
  perform wm.quest_claim(u, 'win', 'Pacific/Kiritimati');
  perform wm.quest_claim(u, 'win', 'Pacific/Pago_Pago');
  e := pg_temp.err(format('select wm.quest_claim(%L, %L, %L)', u, 'win', 'XYZ-99'));
  assert e @> jsonb_build_object('status', 429, 'code', 'quest_hop') and (e ->> 'retry_after')::timestamptz = now() + interval '23 hours', e::text;
  assert (select count(*) from wm.wb_ledger where user_id = u and reason = 'quest') = 2, 'deux réclamations sur 23 h';
  update wm.quest_progress set claimed_at = now() - interval '23 hours 1 second' where user_id = u and day = (now() at time zone 'Pacific/Kiritimati')::date;
  perform wm.quest_claim(u, 'win', 'XYZ-99');
  assert (select count(*) from wm.wb_ledger where user_id = u and reason = 'quest') = 3, 'fenêtre passée';
  foreach tz in array array['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'XYZ-99'] loop
    perform wm.quest_state(v, tz);
    perform wm.quest_bump(v, 'open', 3); perform wm.quest_bump(v, 'sr', 1); perform wm.quest_bump(v, 'win', 1);
  end loop;
  assert (select count(*) from wm.grace_grants where user_id = v) = 2, 'deux paquets bonus sur 23 h';
  assert (wm.quest_state(v, 'XYZ-99') -> 'bonus') = '{"reached": 3, "total": 3, "granted": false, "claimed": false}', 'troisième jour sans bonus';
  update wm.grace_grants set created_at = now() - interval '23 hours 1 second'
  where user_id = v and reason = wm.quest_key((now() at time zone 'Pacific/Kiritimati')::date);
  perform wm.quest_bump(v, 'win', 1);
  assert (wm.quest_state(v, 'XYZ-99') -> 'bonus') = '{"reached": 3, "total": 3, "granted": true, "claimed": false}', 'posé au crochet suivant';
  perform pg_temp.inv('saut de fuseau');
end $$;

-- Écriture d'un joueur : maintenance (503) et compte restreint (403) refusés par wm.actor, avant tout verrou.
do $$ declare u uuid := pg_temp.player('QuestActor'); e jsonb; begin
  insert into wm.quest_progress (user_id, day, quest_id, progress) values (u, pg_temp.today(), 'win', 1);
  update wm.config set value = 'true' where key = 'maintenance';
  e := pg_temp.err(format('select wm.quest_claim(%L, %L, %L)', u, 'win', 'Europe/Paris'));
  update wm.config set value = 'false' where key = 'maintenance';
  assert e ->> 'code' = 'maintenance', e::text;
  insert into wm.sanctions (user_id, kind, reason) values (u, 'restriction', 'Essai de quête');
  e := pg_temp.err(format('select wm.quest_claim(%L, %L, %L)', u, 'win', 'Europe/Paris'));
  assert (e ->> 'status')::int = 403, e::text;
  assert (select claimed_at from wm.quest_progress where user_id = u) is null, 'rien réclamé';
end $$;

-- Bonus : les trois objectifs atteints (réclamés ou non) → une dotation de grâce quest:<jour> de pack_size cartes, hors réserve (réserve
-- pleine intacte) ; jauge « n / 3 » des atteints ; un objectif de plus atteint ne donne pas de seconde dotation ; grace_status la nomme
-- (reason) ; claim_grace la donne sans toucher packs_remaining ni pack_cap ; état terminé : granted et claimed.
do $$ declare u uuid := pg_temp.player('QuestBonus', 10); o uuid := pg_temp.player('QuestOther'); k text := wm.quest_key(pg_temp.today());
  s jsonb; r jsonb; begin
  perform wm.quest_state(u, 'Europe/Paris');
  update wm.config set value = '{"free":{"SR":1},"pro":{"SR":1}}' where key = 'draw_weights';
  perform wm.open_pack(u, 'Europe/Paris');
  update wm.config set value = '{"free":{"C":1},"pro":{"C":1}}' where key = 'draw_weights';
  s := wm.quest_state(u, 'Europe/Paris');
  assert s -> 'bonus' = '{"reached": 1, "total": 3, "granted": false, "claimed": false}', '1 / 3 : ' || s::text;
  perform wm.quest_claim(u, 'sr', 'Europe/Paris');
  perform wm.open_pack(u, 'Europe/Paris'); perform wm.open_pack(u, 'Europe/Paris');
  s := wm.quest_state(u, 'Europe/Paris');
  assert s -> 'bonus' = '{"reached": 2, "total": 3, "granted": false, "claimed": false}', '2 / 3, réclamé compris : ' || s::text;
  assert not exists (select from wm.grace_grants where user_id = u), 'pas de dotation avant le troisième';
  -- Réserve pleine avant la victoire : la dotation ne la touche pas.
  update public.profiles set packs_remaining = pack_cap where id = u;
  perform wm.quest_bump(u, 'win', 1);
  s := wm.quest_state(u, 'Europe/Paris');
  assert s -> 'bonus' = '{"reached": 3, "total": 3, "granted": true, "claimed": false}', '3 / 3 : ' || s::text;
  assert (select array_agg(format('%s %s %s', size, reason, claimed_at is null)) from wm.grace_grants where user_id = u)
    = array[format('5 %s t', k)], 'dotation quest:<jour> de pack_size cartes : '
      || (select array_agg(format('%s %s %s', size, reason, claimed_at is null)) from wm.grace_grants where user_id = u)::text;
  assert (select packs_remaining = pack_cap and pack_cap = 10 from public.profiles where id = u), 'réserve pleine intacte';
  assert wm.grace_status(u) = jsonb_build_object('available', 1, 'size', 5, 'reason', k), wm.grace_status(u)::text;
  perform wm.quest_bump(u, 'win', 1);
  perform wm.open_pack(u, 'Europe/Paris');
  assert (select count(*) from wm.grace_grants where user_id = u) = 1, 'une seule dotation par jour';
  begin
    insert into wm.grace_grants (user_id, size, reason) values (u, 5, k);
    assert false, 'seconde dotation du jour acceptée';
  exception when unique_violation then null;
  end;
  update public.profiles set packs_remaining = pack_cap where id = u;
  r := wm.claim_grace(u);
  assert jsonb_array_length(r -> 'cards') = 5, 'paquet bonus de 5 cartes';
  assert (select packs_remaining = pack_cap and pack_cap = 10 from public.profiles where id = u), 'récupéré sans toucher la réserve';
  assert wm.grace_status(u) = '{"available": 0, "size": null, "reason": null}', 'plus rien';
  perform wm.quest_claim(u, 'open', 'Europe/Paris');
  r := wm.quest_claim(u, 'win', 'Europe/Paris');
  assert r -> 'bonus' = '{"reached": 3, "total": 3, "granted": true, "claimed": true}'
    and (select bool_and(x ->> 'claimed_at' is not null) from jsonb_array_elements(r -> 'quests') x), 'état terminé : ' || r::text;
  assert (select wikibidous_balance from public.profiles where id = u) = 100, '20 + 50 + 30';
  -- La dotation d'un autre joueur, et une dotation de l'équipe, restent à part (reason de la plus ancienne).
  insert into wm.grace_grants (user_id, size, reason) values (o, 3, 'contrat'), (o, 5, k);
  assert wm.grace_status(o) = '{"available": 2, "size": 3, "reason": "contrat"}', wm.grace_status(o)::text;
  perform pg_temp.inv('bonus');
end $$;

-- check_invariants (quest_money) : ligne quest sans objectif réclamé de son auteur, objectif réclamé sans sa ligne ; chaque scénario est
-- annulé par sa sous-transaction (WMT00), d survit à l'annulation.
do $$ declare u uuid := pg_temp.player('QuestInv'); d jsonb; ref text := wm.quest_key(pg_temp.today()) || ':win'; begin
  insert into wm.quest_progress (user_id, day, quest_id, progress) values (u, pg_temp.today(), 'win', 1);
  perform wm.quest_claim(u, 'win', 'Europe/Paris');
  perform pg_temp.inv('réclamé');
  begin
    update wm.quest_progress set claimed_at = null where user_id = u and quest_id = 'win';
    d := wm.check_invariants();
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
  assert d = jsonb_build_array(jsonb_build_object('check', 'quest_money', 'ref', ref, 'user_id', u)), d::text;
  begin
    delete from wm.wb_ledger where user_id = u and reason = 'quest';
    update public.profiles set wikibidous_balance = 0 where id = u;
    d := wm.check_invariants();
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
  assert d = jsonb_build_array(jsonb_build_object('check', 'quest_money', 'day', pg_temp.today(), 'quest_id', 'win', 'user_id', u)), d::text;
  perform pg_temp.inv('après les scénarios');
end $$;

-- Export (droit d'accès) : la progression du joueur, jour par jour ; le fuseau gardé est dans state. Suppression du compte : la progression
-- reste, comme les succès, avec les lignes du grand livre qu'elle justifie ; le fuseau (indice de lieu, G1) est effacé, et contrôlé par
-- check_invariants (deleted_account, quest_tz) dans une sous-transaction annulée.
do $$ declare u uuid := pg_temp.player('QuestExp'); v uuid := pg_temp.player('QuestExp2'); x jsonb; d jsonb; begin
  assert wm.account_export(v) -> 'quests' = '[]', 'export sans objectif';
  perform wm.quest_state(u, 'Europe/Paris');
  insert into wm.quest_progress (user_id, day, quest_id, progress) values (u, pg_temp.today(), 'win', 1);
  perform wm.quest_claim(u, 'win', 'Europe/Paris');
  x := wm.account_export(u);
  assert x -> 'quests' = (select jsonb_agg(to_jsonb(q) order by q.day, q.quest_id) from wm.quest_progress q where q.user_id = u)
    and jsonb_array_length(x -> 'quests') = 1, 'export : ' || (x -> 'quests')::text;
  assert x #>> '{state,quest_tz}' = 'Europe/Paris', 'fuseau exporté';
  perform wm.account_delete(u, 'QuestExp');
  assert exists (select from wm.quest_progress where user_id = u), 'progression gardée';
  assert pg_temp.err(format('select wm.quest_state(%L, %L)', u, 'Europe/Paris')) ->> 'code' = 'unauthorized', 'compte supprimé refusé';
  assert (select quest_tz from wm.user_state where user_id = u) is null, 'fuseau effacé';
  perform pg_temp.inv('après la suppression');
  begin
    update wm.user_state set quest_tz = 'Europe/Paris' where user_id = u;
    d := wm.check_invariants();
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
  assert d = jsonb_build_array(jsonb_build_object('check', 'deleted_account', 'user_id', u, 'problem', 'quest_tz')), d::text;
end $$;

select pg_temp.inv('fin de 45');
