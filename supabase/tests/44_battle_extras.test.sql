-- Bataille enrichie (2430_wm_battle_extras.sql, M6c Task 19, O4) : avatars de l'objet Battle (B1), cause de fin et résumé des closes (B2),
-- règles (B3), phrase source de la bonne réponse rendue à la fin du tour seulement (B4), mes réponses de l'attaque en cours (B5), vues de mes
-- cartes (B7). Une seule transaction pour tout le fichier (now() figé) ; chaque bloc fait tout dans une sous-transaction annulée (WMT00) ;
-- banques posées à la main (aucun tirage de modèle), le catalogue d'essai n'est pas chargé ; check_invariants est global.

create function pg_temp.inv(p_label text) returns void language plpgsql as $$ begin
  assert wm.check_invariants() = '[]'::jsonb, p_label || ' : ' || wm.check_invariants()::text;
end $$;

create function pg_temp.player(p_name text) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

create function pg_temp.friends(p_a uuid, p_b uuid) returns void language sql as $$
  insert into public.friendships (requester_id, addressee_id, status) values (p_a, p_b, 'accepted')
$$;

-- Carte R au titre unique (vues p_views), sa banque de 3 questions posée à la main (evidence « <titre> : phrase i »), une copie pour p_uid ;
-- rend l'id de la carte.
create function pg_temp.card(p_uid uuid, p_title text, p_atk int, p_def int, p_views int) returns uuid language plpgsql as $$
declare c uuid; begin
  insert into public.cards (wikipedia_title, wikipedia_url, rarity, atk, def, pageviews, category, summary)
  values (p_title, 'https://fr.wikipedia.org/wiki/' || replace(p_title, ' ', '_'), 'R', p_atk, p_def, p_views, 'Catégorie', 'Résumé.')
  returning id into c;
  insert into wm.card_quizzes (card_id, prompt_version, source, model, questions)
  select c, 1, 'llm', 'test', jsonb_agg(jsonb_build_object('kind', 'llm', 'prompt', format('Question %s sur %s ?', i, p_title),
    'options', jsonb_build_array('A' || i, 'B' || i, 'C' || i, 'D' || i), 'correct', 0, 'evidence', format('%s : phrase %s', p_title, i)) order by i)
  from generate_series(1, 3) i;
  insert into public.user_cards (user_id, card_id, count, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def)
  values (p_uid, c, 1, p_title, 'R', 'Catégorie', p_atk, p_def);
  return c;
end $$;

-- Trois cartes de p_uid, titrées « p_prefix i » : ATK p_atk, DEF p_def, vues 1000 × i.
create function pg_temp.deck(p_uid uuid, p_prefix text, p_atk int, p_def int) returns uuid[] language sql as $$
  select array_agg(pg_temp.card(p_uid, p_prefix || ' ' || i, p_atk, p_def, 1000 * i) order by i) from generate_series(1, 3) i
$$;

-- Défi de A (amis au besoin) accepté par B ; avec les decks, la bataille active.
create function pg_temp.accepted(p_a uuid, p_b uuid) returns uuid language plpgsql as $$
declare x uuid; begin
  if not wm.are_friends(p_a, p_b) then
    perform pg_temp.friends(p_a, p_b);
  end if;
  x := (wm.battle_create(p_a, p_b) ->> 'id')::uuid;
  perform wm.battle_action(p_b, x, 'accept');
  return x;
end $$;

create function pg_temp.active(p_a uuid, p_b uuid, p_a_cards uuid[], p_b_cards uuid[]) returns uuid language plpgsql as $$
declare x uuid := pg_temp.accepted(p_a, p_b); begin
  perform wm.battle_action(p_a, x, 'submit_deck', jsonb_build_object('card_ids', p_a_cards));
  perform wm.battle_action(p_b, x, 'submit_deck', jsonb_build_object('card_ids', p_b_cards));
  return x;
end $$;

-- Question i de l'attaque en cours ; sa bonne option, ou une autre.
create function pg_temp.q(p_battle uuid, p_i int) returns uuid language sql as $$
  select (game_state #>> array['pendingAttack', 'questions', (p_i - 1)::text, 'id'])::uuid from public.battles where id = p_battle
$$;

create function pg_temp.opt(p_battle uuid, p_question uuid, p_right boolean) returns text language sql as $$
  select o ->> 'id' from public.battles t, jsonb_array_elements(t.game_state #> '{pendingAttack,questions}') q, jsonb_array_elements(q -> 'options') o,
    wm.battle_secrets s
  where t.id = p_battle and q ->> 'id' = p_question::text and s.battle_id = t.id and s.question_id = p_question
    and (o ->> 'id' = s.correct_option_id) = p_right
  order by o ->> 'id' limit 1
$$;

create function pg_temp.ans(p_uid uuid, p_battle uuid, p_question uuid, p_right boolean) returns jsonb language sql as $$
  select wm.battle_action(p_uid, p_battle, 'submit_single_answer',
    jsonb_build_object('questionId', p_question, 'answerId', pg_temp.opt(p_battle, p_question, p_right)))
$$;

-- Un tour : p_att attaque avec p_card, puis p_def répond, les p_wrong dernières fausses ; rend la dernière réponse.
create function pg_temp.turn(p_battle uuid, p_att uuid, p_def uuid, p_card uuid, p_wrong int) returns jsonb language plpgsql as $$
declare r jsonb; begin
  perform wm.battle_action(p_att, p_battle, 'submit_attack', jsonb_build_object('attack_card_id', p_card));
  for i in 1 .. 3 loop
    r := pg_temp.ans(p_def, p_battle, pg_temp.q(p_battle, i), i <= 3 - p_wrong);
  end loop;
  return r;
end $$;

-- Ce que la liste de p_uid rend de la bataille p_battle.
create function pg_temp.listed(p_uid uuid, p_battle uuid) returns jsonb language sql as $$
  select x from jsonb_array_elements(wm.battles_list(p_uid, 'Europe/Paris') -> 'battles') x where x ->> 'id' = p_battle::text
$$;

select pg_temp.inv('début de 44');

-- Rejeu de 1920, 1930 et 1940, qui définissent les neuf fonctions de 2430 (battle_finish passe aussi par 2040, rejouée dans 31) et dont
-- toutes les autres fonctions ont là leur dernière définition, puis de 2430 deux fois (M5b-18, R-num) : la suite exerce les corps qu'on
-- obtient dans l'ordre lexical. Colonnes nulles, sans défaut ; réglages des fonctions redéfinies ; aucun droit hors service_role.
\ir ../migrations/1920_wm_battles.sql
\ir ../migrations/1930_wm_battle_play.sql
\ir ../migrations/1940_wm_battle_expire.sql
\ir ../migrations/2430_wm_battle_extras.sql
\ir ../migrations/2430_wm_battle_extras.sql
-- Puis 2440 (Task 20, O2), qui redéfinit draw_cards, battle_finish, grace_status, check_invariants et account_export (M5b-18).
\ir ../migrations/2440_wm_daily_quests.sql
-- Puis 2480 (Task 24, O9), qui redéfinit account_export (statistiques par membre) et guild_score_add (M5b-18).
\ir ../migrations/2480_wm_social_extras.sql
\ir ../migrations/2490_wm_profile_extras.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
-- Puis 2570, qui redéfinit battles_list.
\ir ../migrations/2570_wm_load_reads.sql
do $$ begin
  assert (select string_agg(format('%s.%s %s %s %s', table_schema, column_name, udt_name, is_nullable, coalesce(column_default, '-')), ', '
      order by table_schema)
    from information_schema.columns where (table_schema, table_name, column_name) in (('public', 'battles', 'end_reason'),
      ('wm', 'battle_secrets', 'evidence'))) = 'public.end_reason text YES -, wm.evidence text YES -', 'colonnes';
  assert (select count(*) from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname in ('battle_json', 'battles_list',
      'battle_detail', 'battle_create', 'battle_action', 'battle_submit_attack', 'battle_answer', 'battle_finish', 'expire_battles')
      and p.prosecdef and p.proconfig = array['search_path=""']) = 9, 'security definer et search_path';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname in ('battle_json', 'battles_list',
      'battle_detail', 'battle_create', 'battle_action', 'battle_submit_attack', 'battle_answer', 'battle_finish', 'expire_battles')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
        or not has_function_privilege('service_role', p.oid, 'execute'))), 'droits';
end $$;

-- B1, B3, B7 : avatar_url des deux joueurs (l'un sans image), rules = la config battle, views de mes cartes seulement ({} sans deck) ;
-- end_reason nul tant que la bataille est ouverte ; challenge_limit = la limite de battle_quota (quota_free, quota_pro en Pro ou VIP).
do $$ declare a uuid; b uuid; ca uuid[]; cb uuid[]; x uuid; d jsonb; begin
  begin
    a := pg_temp.player('BxAvaA'); b := pg_temp.player('BxAvaB');
    update public.profiles set avatar_url = 'https://upload.wikimedia.org/a.png' where id = a;
    ca := pg_temp.deck(a, 'BxAva A', 1000, 500); cb := pg_temp.deck(b, 'BxAva B', 1000, 500);
    x := pg_temp.accepted(a, b);
    d := wm.battle_detail(b, x);
    assert d #> '{battle,challenger}' = jsonb_build_object('id', a, 'username', 'BxAvaA', 'avatar_url', 'https://upload.wikimedia.org/a.png')
      and d #> '{battle,opponent}' = jsonb_build_object('id', b, 'username', 'BxAvaB', 'avatar_url', null), d::text;
    assert d -> 'rules' = (select value from wm.config where key = 'battle'), d::text;
    assert d -> 'challenge_limit' = d #> '{rules,quota_free}' and d -> 'challenge_limit' <> d #> '{rules,quota_pro}', d::text;
    update public.profiles set is_pro = true where id = b;
    assert wm.battle_detail(b, x) -> 'challenge_limit' = d #> '{rules,quota_pro}', 'plafond Pro';
    update public.profiles set is_pro = false, is_vip = true where id = b;
    assert wm.battle_detail(b, x) -> 'challenge_limit' = d #> '{rules,quota_pro}', 'plafond VIP';
    update public.profiles set is_vip = false where id = b;
    assert d -> 'views' = '{}' and d -> 'my_answers' = '[]' and d #> '{battle,end_reason}' = 'null', d::text;
    perform wm.battle_action(a, x, 'submit_deck', jsonb_build_object('card_ids', ca));
    assert wm.battle_detail(a, x) -> 'views' = jsonb_build_object(ca[1], 1000, ca[2], 2000, ca[3], 3000), wm.battle_detail(a, x)::text;
    assert wm.battle_detail(b, x) -> 'views' = '{}', 'vues du deck adverse';
    perform wm.battle_action(b, x, 'submit_deck', jsonb_build_object('card_ids', cb));
    -- Vues actuelles de la carte, pas celles du deck posé.
    update public.cards set pageviews = 7 where id = cb[1];
    assert wm.battle_detail(b, x) -> 'views' = jsonb_build_object(cb[1], 7, cb[2], 2000, cb[3], 3000), wm.battle_detail(b, x)::text;
    assert pg_temp.listed(a, x) #> '{opponent,avatar_url}' = 'null' and pg_temp.listed(b, x) #>> '{challenger,avatar_url}' like 'https://%'
      and not pg_temp.listed(a, x) ? 'summary', pg_temp.listed(a, x)::text;
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
end $$;

-- B4 et B5 : evidence copiée de la banque au tirage, jamais lisible avant la fin du tour (ni dans le détail des deux, ni dans la liste, ni
-- dans les deux premières réponses, null) ; la réponse qui clôt le tour rend la phrase de sa question ; la réponse rejouée de Q1, tour clos,
-- la sienne. my_answers : au défenseur seul, dans l'ordre des réponses ; vide pour l'attaquant et une fois le tour clos. Banque réécrite
-- entre le tirage et la réponse : la phrase du tirage reste.
do $$ declare a uuid; b uuid; ca uuid[]; cb uuid[]; x uuid; q uuid[]; r jsonb; v jsonb; begin
  begin
    a := pg_temp.player('BxEviA'); b := pg_temp.player('BxEviB');
    ca := pg_temp.deck(a, 'BxEvi A', 900, 5000); cb := pg_temp.deck(b, 'BxEvi B', 900, 5000);
    x := pg_temp.active(a, b, ca, cb);
    perform wm.battle_action(a, x, 'submit_attack', jsonb_build_object('attack_card_id', ca[1]));
    q := array[pg_temp.q(x, 1), pg_temp.q(x, 2), pg_temp.q(x, 3)];
    assert (select count(*) from wm.battle_secrets s where s.battle_id = x
      and s.evidence = (select qq ->> 'evidence' from wm.card_quizzes cq, jsonb_array_elements(cq.questions) with ordinality t (qq, i)
        where cq.card_id = ca[1] and t.i = s.q_index + 1)) = 3, 'evidence du tirage';
    update wm.card_quizzes set questions = jsonb_set(questions, '{0,evidence}', '"réécrite"') where card_id = ca[1];
    r := pg_temp.ans(b, x, q[1], true);
    assert r -> 'evidence' = 'null' and r -> 'my_answers' = jsonb_build_array(jsonb_build_object('question_id', q[1], 'correct', true)), r::text;
    r := pg_temp.ans(b, x, q[2], false);
    assert r -> 'evidence' = 'null' and r -> 'my_answers' = jsonb_build_array(jsonb_build_object('question_id', q[1], 'correct', true),
      jsonb_build_object('question_id', q[2], 'correct', false)), r::text;
    assert wm.battle_detail(a, x) -> 'my_answers' = '[]', 'my_answers de l''attaquant';
    -- Aucune phrase nulle part ; justesse dans le seul détail du défenseur (my_answers).
    assert not jsonb_path_exists(wm.battle_detail(b, x), 'lax $.**.evidence'), 'evidence dans le détail du défenseur';
    foreach v in array array[wm.battle_detail(a, x), wm.battles_list(a, null), wm.battles_list(b, null)] loop
      assert not jsonb_path_exists(v, 'lax $.**.evidence') and not jsonb_path_exists(v, 'lax $.**.correct'), 'avant la fin du tour : ' || v::text;
    end loop;
    r := pg_temp.ans(b, x, q[3], true);
    assert r ->> 'last_turn' = 'true' and r ->> 'evidence' = (select evidence from wm.battle_secrets where battle_id = x and question_id = q[3])
      and r ->> 'evidence' like 'BxEvi A 1 : phrase _' and r -> 'my_answers' = '[]', r::text;
    -- Rejeu sans clé de Q1, tour clos : sa réponse enregistrée et sa phrase (celle du tirage, même si la banque a changé).
    r := pg_temp.ans(b, x, q[1], false);
    assert r ->> 'correct' = 'true' and r ->> 'evidence' = (select evidence from wm.battle_secrets where battle_id = x and question_id = q[1])
      and r ->> 'evidence' <> 'réécrite', r::text;
    -- Tour suivant, B attaque : A défend, my_answers le suit.
    perform wm.battle_action(b, x, 'submit_attack', jsonb_build_object('attack_card_id', cb[1]));
    r := pg_temp.ans(a, x, pg_temp.q(x, 1), false);
    assert r -> 'my_answers' = jsonb_build_array(jsonb_build_object('question_id', pg_temp.q(x, 1), 'correct', false))
      and wm.battle_detail(b, x) -> 'my_answers' = '[]', r::text;
    perform pg_temp.inv('evidence');
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
end $$;

-- B2, annulations : refus (declined), retrait (withdrawn), défi échu lu avant le cron (expired, statut stocké pending), soldé par un
-- nouveau défi de la paire (expired) ou par le cron (expired), abandon au choix des cartes (forfeit), choix des cartes inactif (idle) ;
-- summary des closes : null sans mon deck, mes PV seuls quand l'autre n'a pas posé le sien.
do $$ declare a uuid; b uuid; c uuid; d uuid; ca uuid[]; x uuid; y uuid; z uuid; begin
  begin
    a := pg_temp.player('BxEndA'); b := pg_temp.player('BxEndB'); c := pg_temp.player('BxEndC'); d := pg_temp.player('BxEndD');
    -- VIP : 10 défis par jour, le bloc en lance plus de 3.
    update public.profiles set is_vip = true where id in (a, b, c, d);
    perform pg_temp.friends(a, b); perform pg_temp.friends(a, c); perform pg_temp.friends(a, d);
    ca := pg_temp.deck(a, 'BxEnd A', 1000, 400);
    x := (wm.battle_create(a, b) ->> 'id')::uuid;
    perform wm.battle_action(b, x, 'decline');
    assert (select end_reason from public.battles where id = x) = 'declined' and pg_temp.listed(a, x) ->> 'end_reason' = 'declined'
      and pg_temp.listed(a, x) -> 'summary' = 'null' and not pg_temp.listed(a, x) ? 'game_state', pg_temp.listed(a, x)::text;
    x := (wm.battle_create(a, b) ->> 'id')::uuid;
    perform wm.battle_action(a, x, 'withdraw_invite');
    assert wm.battle_detail(b, x) #>> '{battle,end_reason}' = 'withdrawn', wm.battle_detail(b, x)::text;
    -- Échu : lu expired avant le cron, stocké pending ; un nouveau défi de la paire le solde.
    x := (wm.battle_create(a, b) ->> 'id')::uuid;
    update public.battles set created_at = created_at - interval '25 hours' where id = x;
    assert wm.battle_detail(a, x) #>> '{battle,status}' = 'cancelled' and wm.battle_detail(a, x) #>> '{battle,end_reason}' = 'expired'
      and (select status::text || coalesce(end_reason, '-') from public.battles where id = x) = 'pending-', 'échu lu';
    y := (wm.battle_create(b, a) ->> 'id')::uuid;
    assert (select status::text || ' ' || end_reason from public.battles where id = x) = 'cancelled expired', 'échu soldé par un défi';
    update public.battles set created_at = created_at - interval '25 hours' where id = y;
    perform wm.expire_battles();
    assert (select status::text || ' ' || end_reason from public.battles where id = y) = 'cancelled expired', 'échu soldé par le cron';
    -- Abandon au choix des cartes, après le deck de A seul.
    x := pg_temp.accepted(a, c);
    perform wm.battle_action(a, x, 'submit_deck', jsonb_build_object('card_ids', ca));
    perform wm.battle_action(c, x, 'forfeit', '{"expect": "cancel"}');
    assert (select status::text || ' ' || end_reason from public.battles where id = x) = 'cancelled forfeit', 'abandon au choix des cartes';
    assert pg_temp.listed(a, x) -> 'summary' = jsonb_build_object('my_hp', 1200, 'my_max', 1200, 'their_hp', null, 'their_max', null)
      and pg_temp.listed(c, x) -> 'summary' = 'null', pg_temp.listed(a, x)::text || pg_temp.listed(c, x)::text;
    -- Choix des cartes inactif depuis 49 h.
    z := pg_temp.accepted(a, d);
    update public.battles set updated_at = updated_at - interval '49 hours' where id = z;
    perform wm.expire_battles();
    assert (select status::text || ' ' || end_reason from public.battles where id = z) = 'cancelled idle', 'choix des cartes inactif';
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
end $$;

-- B2, fins : KO (ko, my_hp 0 chez le perdant), six tours (ratio), abandon en partie, pendant un quiz (forfeit) et inactivité (idle, par le
-- cron : battle_finish pose forfeit, remplacé) ; récompenses inchangées ; summary des deux côtés.
do $$ declare a uuid; b uuid; ca uuid[]; cb uuid[]; x uuid; i int; begin
  begin
    a := pg_temp.player('BxFinA'); b := pg_temp.player('BxFinB');
    update public.profiles set is_vip = true where id in (a, b);
    ca := pg_temp.deck(a, 'BxFin A', 1000, 400); cb := pg_temp.deck(b, 'BxFin B', 100, 400);
    -- KO au tour 1 : Σ DEF de B = 1 200, deux attaques de A à 1 000 sans réponse juste.
    x := pg_temp.active(a, b, ca, cb);
    perform pg_temp.turn(x, a, b, ca[1], 3);
    perform pg_temp.turn(x, b, a, cb[1], 0);
    perform pg_temp.turn(x, a, b, ca[2], 3);
    assert (select status::text || ' ' || end_reason || ' ' || (winner_id = a) from public.battles where id = x) = 'completed ko true', 'KO';
    assert pg_temp.listed(b, x) -> 'summary' = jsonb_build_object('my_hp', 0, 'my_max', 1200, 'their_hp', 1200, 'their_max', 1200)
      and pg_temp.listed(a, x) -> 'summary' = jsonb_build_object('my_hp', 1200, 'my_max', 1200, 'their_hp', 0, 'their_max', 1200),
      pg_temp.listed(b, x)::text;
    -- Six tours sans erreur : ratio.
    x := pg_temp.active(a, b, ca, cb);
    for i in 1 .. 3 loop
      perform pg_temp.turn(x, a, b, ca[i], 0);
      perform pg_temp.turn(x, b, a, cb[i], 0);
    end loop;
    assert (select status::text || ' ' || end_reason from public.battles where id = x) = 'completed ratio', 'ratio';
    -- Abandon au 6ᵉ tour, cinq tours joués : forfeit, pas ratio.
    x := pg_temp.active(a, b, ca, cb);
    for i in 1 .. 3 loop
      perform pg_temp.turn(x, a, b, ca[i], 0);
      if i < 3 then
        perform pg_temp.turn(x, b, a, cb[i], 0);
      end if;
    end loop;
    perform wm.battle_action(b, x, 'forfeit');
    assert (select status::text || ' ' || end_reason from public.battles where id = x) = 'completed forfeit', 'abandon au 6e tour';
    -- Abandon avant toute attaque (turnHistory vide), puis pendant un quiz.
    x := pg_temp.active(a, b, ca, cb);
    perform wm.battle_action(b, x, 'forfeit');
    assert (select status::text || ' ' || end_reason || ' ' || (winner_id = a) from public.battles where id = x) = 'completed forfeit true', 'abandon';
    x := pg_temp.active(a, b, ca, cb);
    perform pg_temp.turn(x, a, b, ca[1], 1);
    perform wm.battle_action(b, x, 'submit_attack', jsonb_build_object('attack_card_id', cb[1]));
    perform wm.battle_action(b, x, 'forfeit', '{"expect": "lose"}');
    assert (select status::text || ' ' || end_reason from public.battles where id = x) = 'completed forfeit', 'abandon pendant un quiz';
    -- Inactivité.
    x := pg_temp.active(a, b, ca, cb);
    update public.battles set updated_at = updated_at - interval '49 hours' where id = x;
    perform wm.expire_battles();
    assert (select status::text || ' ' || end_reason || ' ' || (winner_id = b) from public.battles where id = x) = 'completed idle true', 'inactivité';
    assert (select jsonb_object_agg(user_id, delta) from wm.wb_ledger where reason = 'battle' and ref = 'battle:' || x) = jsonb_build_object(a, 10, b, 50),
      'récompenses';
    perform pg_temp.inv('fins');
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
end $$;

-- Suppression d'un compte (2250, non redéfinie) : sa partie active est finie par battle_finish (forfeit : « X a abandonné la partie. ») ;
-- son défi en attente est annulé sans cause (end_reason nul : la ligne du lobby n'a que sa date et « Annulée »).
do $$ declare a uuid; b uuid; c uuid; x uuid; y uuid; begin
  begin
    a := pg_temp.player('BxDelA'); b := pg_temp.player('BxDelB'); c := pg_temp.player('BxDelC');
    x := pg_temp.active(a, b, pg_temp.deck(a, 'BxDel A', 1000, 500), pg_temp.deck(b, 'BxDel B', 1000, 500));
    perform pg_temp.friends(a, c);
    y := (wm.battle_create(a, c) ->> 'id')::uuid;
    assert wm.account_delete(a, 'BxDelA') @> '{"finished_battles": 1, "cancelled_battles": 1}', 'suppression';
    assert (select status::text || ' ' || end_reason || ' ' || (winner_id = b) from public.battles where id = x) = 'completed forfeit true',
      'partie finie par la suppression';
    assert (select status::text || ' ' || coalesce(end_reason, 'nul') from public.battles where id = y) = 'cancelled nul',
      'défi annulé par la suppression';
    perform pg_temp.inv('suppression d''un compte');
    raise exception using errcode = 'WMT00';
  exception when sqlstate 'WMT00' then null;
  end;
end $$;

select pg_temp.inv('fin de 44');
