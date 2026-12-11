-- ADDITIVE : bataille enrichie du M6c (Task 19, O4 : B1 à B5 et B7 de A/jouer-bataille.md §5) — avatars des deux joueurs dans l'objet
-- Battle (battle_json), cause de fin des parties closes (colonne end_reason de public.battles, écrite par battle_create, battle_action,
-- battle_finish et expire_battles, redéfinies) et résumé des PV des closes de la liste (battles_list), règles, mes réponses du tour en cours,
-- vues de mes cartes et mon plafond de défis du jour dans le détail (battle_detail), phrase source de la bonne réponse (colonne evidence de
-- wm.battle_secrets, posée par battle_submit_attack, rendue par battle_answer avec la réponse qui clôt le tour : avant, l'extrait d'une
-- question pourrait donner la réponse d'une question suivante du même article). Effet sur les règles du jeu : aucun (questions, dégâts,
-- vainqueur et récompenses inchangés). Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- Nulles et sans défaut : aucune réécriture des tables. end_reason d'une bataille close : completed → ko (un joueur à 0 PV), ratio (fin du
-- 6ᵉ tour), forfeit (abandon, compte supprimé), idle (inactivité) ; cancelled → expired (défi sans réponse), declined, withdrawn, forfeit
-- (abandon au choix des cartes), idle (choix des cartes inactif). Nulle : bataille ouverte, close avant 2430, ou annulée par la
-- suppression d'un compte (2250, non redéfinie).
alter table public.battles add column if not exists end_reason text;
-- Phrase source de la bonne réponse, copiée de la banque au tirage (la banque peut être réécrite avant la réponse, 1950). Nulle : tirée
-- avant 2430.
alter table wm.battle_secrets add column if not exists evidence text;

-- Même signature, même corps et même réponse qu'en 1920 (déployée, non retouchée), plus avatar_url de chaque joueur (B1) et end_reason
-- « expired » d'un pending échu que le cron n'a pas encore passé (lu cancelled, C6).
-- Seul constructeur de l'objet Battle (C6), au statut lu. Tant que players a moins de deux entrées, le lecteur ne voit que la sienne
-- (M5a-11).
create or replace function wm.battle_json(b public.battles, p_viewer uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(b) || jsonb_build_object(
    'status', s.status,
    'challenger', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) from public.profiles p
      where p.id = b.challenger_id),
    'opponent', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) from public.profiles p
      where p.id = b.opponent_id),
    'end_reason', case when b.status = 'pending' and s.status = 'cancelled' then 'expired' else b.end_reason end,
    'expires_at', case when s.status = 'pending' then e.expires_at end,
    'idle_at', case when b.status in ('deck_selection', 'generating_quizzes', 'active')
      then b.updated_at + make_interval(hours => (c.value ->> 'idle_loss_h')::int) end,
    'game_state', case when (select count(*) from jsonb_object_keys(b.game_state -> 'players')) < 2
        and not coalesce(b.game_state -> 'players' ? p_viewer::text, false)
      then jsonb_set(b.game_state, '{players}', '{}') else b.game_state end)
  from (select value from wm.config where key = 'battle') c,
    lateral (select b.created_at + make_interval(hours => (c.value ->> 'invite_ttl_h')::int) expires_at) e,
    lateral (select wm.battle_read_status(b) status) s
$$;

-- Même signature, même corps et même réponse qu'en 1920 (déployée, non retouchée), plus summary sur chaque close (B2) : PV restants et de
-- départ du lecteur et de l'autre ({my_hp, my_max, their_hp, their_max}), lus du game_state que battle_json rend au lecteur (deck adverse
-- tu tant qu'il est seul, M5a-11 : their_* nuls), null sans deck du lecteur.
-- Toutes les batailles ouvertes (statut stocké) et les list_caps.battles_closed closes les plus récentes ; game_state tu sur les closes (C6).
create or replace function wm.battles_list(p_uid uuid, p_tz text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'battles', (select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]') from (
        select b.created_at, b.id, wm.battle_json(b, p_uid) j from public.battles b
        where p_uid in (b.challenger_id, b.opponent_id) and b.status in ('pending', 'deck_selection', 'generating_quizzes', 'active')
        union all
        select (k.b).created_at, (k.b).id, (j.v - 'game_state') || jsonb_build_object('summary', case when g.p ? p_uid::text then jsonb_build_object(
            'my_hp', g.p #> array[p_uid::text, 'currentHp'], 'my_max', g.p #> array[p_uid::text, 'maxHp'],
            'their_hp', g.p #> array[g.o, 'currentHp'], 'their_max', g.p #> array[g.o, 'maxHp']) end)
        from (select b from public.battles b where p_uid in (b.challenger_id, b.opponent_id) and b.status in ('completed', 'cancelled')
          order by b.created_at desc, b.id desc limit (select (value ->> 'battles_closed')::int from wm.config where key = 'list_caps')) k,
          lateral (select wm.battle_json(k.b, p_uid) v) j,
          lateral (select case when jsonb_typeof(j.v #> '{game_state,players}') = 'object' then j.v #> '{game_state,players}' end p,
            (case when (k.b).challenger_id = p_uid then (k.b).opponent_id else (k.b).challenger_id end)::text o) g) x),
    'challenge_quota', wm.battle_quota(p_uid, p_tz),
    'rules', (select value from wm.config where key = 'battle'))
$$;

-- Même signature, même corps et même réponse qu'en 1920 (déployée, non retouchée), plus rules (la config battle, comme battles_list : coût
-- d'une erreur et aide de l'arène, B3), my_answers (justesse de mes réponses déjà données à l'attaque en cours, au défenseur seul : il l'a
-- lue réponse par réponse, jamais l'attaquant, B5), views (vues actuelles des cartes de mon deck, {card_id: pageviews}, B7) et
-- challenge_limit (mon plafond de défis du jour, la limite de battle_quota : note de « Revanche » ; le fuseau n'y joue pas).
-- {battle, decks, reward} (C5) : decks du lecteur seul tant que les deux ne sont pas posés (M5a-11) ; reward = sa ligne battle:<id>.
create or replace function wm.battle_detail(p_uid uuid, p_battle_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b public.battles;
begin
  select * into b from public.battles where id = p_battle_id and p_uid in (challenger_id, opponent_id);
  if not found then
    perform wm.raise_err(404, null, 'Bataille introuvable');
  end if;
  return jsonb_build_object('battle', wm.battle_json(b, p_uid),
    'decks', (select coalesce(jsonb_agg(jsonb_build_object('user_id', d.user_id, 'card_ids', d.card_ids) order by d.user_id)
        filter (where d.user_id = p_uid or d.n >= 2), '[]')
      from (select user_id, card_ids, count(*) over () n from public.battle_decks where battle_id = b.id) d),
    'reward', (select delta from wm.wb_ledger where reason = 'battle' and ref = 'battle:' || b.id and user_id = p_uid),
    'rules', (select value from wm.config where key = 'battle'),
    'my_answers', (select coalesce(jsonb_agg(jsonb_build_object('question_id', s.question_id, 'correct', s.correct) order by a.o), '[]')
      from jsonb_array_elements_text(case when b.game_state ->> 'phase' = 'quiz' and b.game_state #>> '{pendingAttack,defenderId}' = p_uid::text
          and jsonb_typeof(b.game_state #> '{pendingAttack,answered}') = 'array' then b.game_state #> '{pendingAttack,answered}' end)
        with ordinality a (q, o)
      join wm.battle_secrets s on s.battle_id = b.id and s.question_id::text = a.q and s.defender_id = p_uid),
    'views', (select coalesce(jsonb_object_agg(c.id, c.pageviews), '{}') from public.cards c
      where c.id = any (select unnest(card_ids) from public.battle_decks where battle_id = b.id and user_id = p_uid)),
    'challenge_limit', wm.battle_quota(p_uid, null) -> 'limit');
end $$;

-- Même signature, même corps et même réponse qu'en 1920 (déployée, non retouchée), plus end_reason « expired » du défi échu de la paire
-- soldé avant le nouveau.
-- POST /api/battles → {battle: {id}, id} (M5a-12). Le défi échu de la paire d'abord, puis les deux profils (C4) ; l'insertion, qui référence
-- les deux, se fait sous lock_users (M4b-31).
create or replace function wm.battle_create(p_uid uuid, p_opponent_id uuid, p_tz text default null, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_resp jsonb;
  v_q jsonb;
  v_lim int;
  v_day boolean;
  v_n int;
  v_roll timestamptz;
  v_id uuid;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  if p_opponent_id = p_uid then
    perform wm.raise_err(400, 'invalid_request', 'Tu ne peux pas te défier toi-même');
  end if;
  if not exists (select from public.profiles where id = p_opponent_id) then
    perform wm.raise_err(404, null, 'Joueur introuvable');
  end if;
  perform set_config('lock_timeout', '2s', true);
  -- C6 : sans skip locked, une ligne tenue par le cron ou par un accept est attendue, relue, puis sautée.
  update public.battles set status = 'cancelled', end_reason = 'expired', updated_at = clock_timestamp()
  where least(challenger_id, opponent_id) = least(p_uid, p_opponent_id) and greatest(challenger_id, opponent_id) = greatest(p_uid, p_opponent_id)
    and status = 'pending'
    and created_at + make_interval(hours => (select (value ->> 'invite_ttl_h')::int from wm.config where key = 'battle')) <= clock_timestamp();
  perform wm.lock_users(array[p_uid, p_opponent_id]);
  if not wm.are_friends(p_uid, p_opponent_id) then
    perform wm.raise_err(403, 'FORBIDDEN', 'Vous devez être amis pour vous défier');
  end if;
  select id into v_id from public.battles
  where least(challenger_id, opponent_id) = least(p_uid, p_opponent_id) and greatest(challenger_id, opponent_id) = greatest(p_uid, p_opponent_id)
    and status in ('pending', 'deck_selection', 'generating_quizzes', 'active');
  if found then
    perform wm.raise_err(409, null, 'Une bataille est déjà en cours avec ce joueur', jsonb_build_object('battle_id', v_id));
  end if;
  -- Quota du jour et borne glissante de 2 × limit sur 24 h (saut de fuseau), jugés ensemble : un seul 429, retry_after le plus tardif.
  v_q := wm.battle_quota(p_uid, p_tz);
  v_lim := (v_q ->> 'limit')::int;
  v_day := (v_q ->> 'used')::int >= v_lim;
  select count(*) into v_n from public.battles where challenger_id = p_uid and created_at > now() - interval '24 hours';
  -- Le (n − 2 × limit + 1)ᵉ plus ancien : sa sortie de la fenêtre ramène n sous 2 × limit, même au-delà (limite baissée, Pro perdu).
  if v_n >= 2 * v_lim then
    select created_at + interval '24 hours' into v_roll from public.battles
    where challenger_id = p_uid and created_at > now() - interval '24 hours'
    order by created_at offset v_n - 2 * v_lim limit 1;
  end if;
  if v_day or v_roll is not null then
    perform wm.raise_err(429, null, 'Limite quotidienne de défis atteinte', jsonb_build_object('retry_after',
      greatest(case when v_day then (v_q ->> 'resets_at')::timestamptz end, v_roll), 'challenge_quota', v_q));
  end if;
  insert into public.battles (challenger_id, opponent_id) values (p_uid, p_opponent_id) returning id into v_id;
  perform wm.notify_battle(array[p_opponent_id], 'battle_invite', v_id, p_uid);
  return wm.idem_store(p_uid, p_idem, jsonb_build_object('battle', jsonb_build_object('id', v_id), 'id', v_id));
end $$;

-- Même signature, même corps et même réponse qu'en 1920 (déployée, non retouchée), plus end_reason des annulations qu'elle écrit : declined,
-- withdrawn, forfeit (abandon au choix des cartes).
-- PATCH /api/battles/<id> → {battle, decks, reward}, plus {correct, correct_answer_id, last_turn, status} pour submit_single_answer (C5).
-- Refus dans l'ordre de C11 : action inconnue, bataille introuvable, statut, rôle. Un refus n'écrit rien. Les réponses au défi ne verrouillent
-- aucun profil ; le jeu passe aux sous-fonctions de 1930, avec la bataille déjà tenue.
create or replace function wm.battle_action(p_uid uuid, p_battle_id uuid, p_action text, p_payload jsonb default '{}', p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_resp jsonb;
  v_status text;
  v_answer jsonb := '{}';
  b public.battles;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  if not coalesce(p_action in ('accept', 'decline', 'withdraw_invite', 'forfeit', 'submit_deck', 'submit_attack', 'submit_single_answer'), false)
  then
    perform wm.raise_err(400, 'invalid_request', 'Action inconnue');
  end if;
  perform set_config('lock_timeout', '2s', true);
  -- La bataille d'abord, avant tout profil (C4).
  select * into b from public.battles where id = p_battle_id and p_uid in (challenger_id, opponent_id) for update;
  if not found then
    perform wm.raise_err(404, null, 'Bataille introuvable');
  end if;
  v_status := wm.battle_read_status(b);
  if p_action in ('accept', 'decline', 'withdraw_invite') then
    if v_status <> 'pending' then
      perform wm.raise_err(409, null, 'Ce défi n''est plus en attente');
    end if;
    if p_action = 'withdraw_invite' and p_uid <> b.challenger_id then
      perform wm.raise_err(403, 'FORBIDDEN', 'Seul l''auteur du défi peut le retirer');
    end if;
    if p_action <> 'withdraw_invite' and p_uid <> b.opponent_id then
      perform wm.raise_err(403, 'FORBIDDEN', 'Seul le joueur défié peut répondre à ce défi');
    end if;
    if p_action = 'accept' and not wm.are_friends(b.challenger_id, b.opponent_id) then
      perform wm.raise_err(403, 'FORBIDDEN', 'Vous devez être amis pour vous défier');
    end if;
    update public.battles set status = case when p_action = 'accept' then 'deck_selection' else 'cancelled' end::public.battle_status,
      game_state = case when p_action = 'accept' then '{"players": {}, "turnHistory": [], "pendingAttack": null}'::jsonb else game_state end,
      end_reason = case p_action when 'decline' then 'declined' when 'withdraw_invite' then 'withdrawn' end,
      updated_at = clock_timestamp()
    where id = b.id;
    -- Le retrait n'envoie rien (C10).
    if p_action <> 'withdraw_invite' then
      perform wm.notify_battle(array[b.challenger_id], case when p_action = 'accept' then 'battle_accepted' else 'battle_declined' end, b.id, p_uid);
    end if;
  elsif p_action = 'forfeit' and v_status in ('completed', 'cancelled') then
    perform wm.raise_err(409, null, 'Cette bataille est terminée');
  elsif p_action = 'forfeit' and v_status = 'pending' then
    perform wm.raise_err(409, null, 'Ce défi n''est pas encore accepté');
  elsif p_action = 'forfeit' and coalesce(p_payload ->> 'expect' <> case when v_status = 'active' then 'lose' else 'cancel' end, false) then
    -- Phase confirmée par le joueur (expect) qui n'est plus celle lue : rien n'est écrit, le client relit (une annulation annoncée ne
    -- devient pas une défaite).
    perform wm.raise_err(409, null, 'La bataille a changé : relis-la avant d''abandonner.');
  elsif p_action = 'forfeit' and v_status <> 'active' then
    -- Choix des cartes (ou generating_quizzes hérité, C18) : annulée, sans argent ni notification (M5a-12).
    update public.battles set status = 'cancelled', end_reason = 'forfeit', updated_at = clock_timestamp() where id = b.id;
  elsif p_action = 'forfeit' then
    perform wm.battle_forfeit(b, p_uid);
  elsif p_action = 'submit_deck' then
    perform wm.battle_submit_deck(b, p_uid, p_payload);
  elsif p_action = 'submit_attack' then
    perform wm.battle_submit_attack(b, p_uid, p_payload);
  else
    v_answer := wm.battle_answer(b, p_uid, p_payload);
  end if;
  return wm.idem_store(p_uid, p_idem, wm.battle_detail(p_uid, b.id) || v_answer);
end $$;

-- Même signature, même corps qu'en 1930 (déployée, non retouchée), plus la phrase source (evidence) de chaque question tirée, copiée de la
-- banque lue dans ce même appel (B4).
-- submit_attack (C7) : une carte du deck de l'attaquant (card_id ou user_card_id de sa face), pas encore engagée. Le défenseur for key share
-- avant les banques et toute écriture (Global Constraints, « Verrous ») ; banque effacée par le staff → quiz_ensure d'abord. Questions tirées
-- d'abord parmi celles de cette carte pas encore tirées dans cette bataille ; bonnes options dans battle_secrets seulement (M5a-10).
create or replace function wm.battle_submit_attack(b public.battles, p_uid uuid, p_payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text := wm.battle_read_status(b);
  v_me jsonb := b.game_state -> 'players' -> p_uid::text;
  v_def uuid := case when p_uid = b.challenger_id then b.opponent_id else b.challenger_id end;
  v_face jsonb;
  v_card uuid;
  v_bank jsonb;
  v_draw jsonb;
begin
  if v_status in ('completed', 'cancelled') then
    perform wm.raise_err(409, null, 'Cette bataille est terminée');
  elsif v_status = 'pending' then
    perform wm.raise_err(409, null, 'Ce défi n''est pas encore accepté');
  elsif v_status <> 'active' then
    perform wm.raise_err(409, null, 'La bataille n''a pas commencé');
  end if;
  if b.game_state ->> 'phase' is distinct from 'attack' or b.game_state ->> 'currentTurnUserId' is distinct from p_uid::text then
    perform wm.raise_err(409, null, 'Ce n''est pas à toi d''attaquer');
  end if;
  select f into v_face from jsonb_array_elements(v_me -> 'cards') f where p_payload ->> 'attack_card_id' in (f ->> 'id', f ->> 'user_card_id');
  if not found then
    perform wm.raise_err(400, 'invalid_request', 'Cette carte n''est pas dans ton deck');
  end if;
  if v_me -> 'usedCardIds' ? (v_face ->> 'id') then
    perform wm.raise_err(409, null, 'Cette carte a déjà attaqué');
  end if;
  v_card := (v_face ->> 'id')::uuid;
  perform from public.profiles where id = v_def for key share;
  select questions into v_bank from wm.card_quizzes where card_id = v_card;
  if not found then
    perform wm.quiz_ensure(array[v_card]);
    select questions into v_bank from wm.card_quizzes where card_id = v_card;
  end if;
  select jsonb_agg(d || jsonb_build_object('id', gen_random_uuid()) order by o) into v_draw
  from jsonb_array_elements(wm.quiz_draw(v_bank,
      array(select q_index::int from wm.battle_secrets where battle_id = b.id and card_id = v_card),
      (select (value ->> 'questions')::int from wm.config where key = 'battle'))) with ordinality t (d, o);
  insert into wm.battle_secrets (battle_id, question_id, turn_number, defender_id, card_id, q_index, correct_option_id, evidence)
  select b.id, (d ->> 'id')::uuid, (b.game_state ->> 'turnNumber')::smallint, v_def, v_card, (d ->> 'q_index')::smallint, d ->> 'correct_option_id',
    v_bank -> (d ->> 'q_index')::int ->> 'evidence'
  from jsonb_array_elements(v_draw) d;
  update public.battles set updated_at = clock_timestamp(),
    game_state = jsonb_set(b.game_state, array['players', p_uid::text, 'usedCardIds'], (v_me -> 'usedCardIds') || to_jsonb(v_card))
      || jsonb_build_object('phase', 'quiz', 'pendingAttack', jsonb_build_object('attackerUserId', p_uid, 'defenderId', v_def,
        'attackCardId', v_card, 'attackCardName', v_face -> 'wikipedia_title', 'answered', '[]'::jsonb,
        'questions', (select jsonb_agg(jsonb_build_object('id', d -> 'id', 'prompt', d -> 'prompt', 'options', d -> 'options') order by o)
          from jsonb_array_elements(v_draw) with ordinality t (d, o))))
  where id = b.id;
  perform wm.notify_battle(array[v_def], 'battle_attacked', b.id, p_uid);
end $$;

-- Même signature, même corps et même réponse qu'en 1930 (déployée, non retouchée), plus evidence : la phrase source de la question répondue,
-- rendue seulement quand le tour est clos (last_turn ; la réponse rejouée d'un tour clos aussi), null avant (B4).
-- submit_single_answer (C5, C8, C11) → {correct, correct_answer_id, last_turn, status}. Le secret d'abord : déjà répondu par l'appelant, le
-- rejeu (rien n'est écrit) ; puis statut, rôle et option. La dernière réponse du tour fait les dégâts ; un KO ou la fin du 6ᵉ tour prend les
-- deux profils (lock_users) et finit la partie.
create or replace function wm.battle_answer(b public.battles, p_uid uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s wm.battle_secrets;
  pa jsonb := b.game_state -> 'pendingAttack';
  v_state jsonb;
  v_last boolean;
  v_end boolean := false;
  v_turn int := (b.game_state ->> 'turnNumber')::int;
  v_wrong int;
  v_total int;
  v_dmg int;
  v_hp int;
begin
  select * into s from wm.battle_secrets where battle_id = b.id and question_id::text = p_payload ->> 'questionId';
  if not found then
    perform wm.raise_err(400, 'invalid_request', 'Question inconnue');
  end if;
  if s.answered_at is not null then
    if s.defender_id <> p_uid then
      perform wm.raise_err(409, null, 'Aucune question ne t''attend');
    end if;
    v_last := not exists (select from wm.battle_secrets where battle_id = b.id and turn_number = s.turn_number and answered_at is null);
    return jsonb_build_object('correct', s.correct, 'correct_answer_id', s.correct_option_id, 'last_turn', v_last,
      'status', wm.battle_read_status(b), 'evidence', case when v_last then s.evidence end);
  end if;
  if wm.battle_read_status(b) in ('completed', 'cancelled') then
    perform wm.raise_err(409, null, 'Cette bataille est terminée');
  end if;
  if b.game_state ->> 'phase' is distinct from 'quiz' or pa ->> 'defenderId' is distinct from p_uid::text then
    perform wm.raise_err(409, null, 'Aucune question ne t''attend');
  end if;
  if not exists (select from jsonb_array_elements(pa -> 'questions') q, jsonb_array_elements(q -> 'options') o
      where q ->> 'id' = s.question_id::text and o ->> 'id' = p_payload ->> 'answerId') then
    perform wm.raise_err(400, 'invalid_request', 'Réponse inconnue');
  end if;
  update wm.battle_secrets set answer_id = p_payload ->> 'answerId', correct = p_payload ->> 'answerId' = correct_option_id,
    answered_at = clock_timestamp()
  where battle_id = b.id and question_id = s.question_id
  returning * into s;
  pa := jsonb_set(pa, '{answered}', (pa -> 'answered') || to_jsonb(s.question_id));
  v_last := jsonb_array_length(pa -> 'answered') = jsonb_array_length(pa -> 'questions');
  v_state := jsonb_set(b.game_state, '{pendingAttack}', pa);
  if v_last then
    select count(*) filter (where not correct), count(*) into v_wrong, v_total
    from wm.battle_secrets where battle_id = b.id and turn_number = s.turn_number;
    v_dmg := round((select (f ->> 'atk')::int from jsonb_array_elements(b.game_state -> 'players' -> (pa ->> 'attackerUserId') -> 'cards') f
      where f ->> 'id' = pa ->> 'attackCardId') * v_wrong::numeric / v_total);
    v_hp := greatest(0, (b.game_state -> 'players' -> (pa ->> 'defenderId') ->> 'currentHp')::int - v_dmg);
    v_state := jsonb_set(v_state, array['players', pa ->> 'defenderId', 'currentHp'], to_jsonb(v_hp))
      || jsonb_build_object('turnHistory', (v_state -> 'turnHistory') || jsonb_build_object('turnNumber', v_turn,
        'attackerUserId', pa -> 'attackerUserId', 'defenderId', pa -> 'defenderId', 'attackCardId', pa -> 'attackCardId',
        'allCorrect', v_wrong = 0, 'damageDealt', v_dmg, 'wrong', v_wrong, 'total', v_total));
    -- C8 : la partie finit au KO ou après le 6ᵉ tour.
    v_end := v_hp = 0 or v_turn >= 6;
    if not v_end then
      v_state := v_state || jsonb_build_object('phase', 'attack', 'currentTurnUserId', pa -> 'defenderId', 'turnNumber', v_turn + 1,
        'pendingAttack', null);
    end if;
  end if;
  update public.battles set game_state = v_state, updated_at = clock_timestamp() where id = b.id;
  if v_end then
    perform wm.lock_users(array[b.challenger_id, b.opponent_id]);
    perform wm.battle_finish(b.id, wm.battle_winner(v_state, b.challenger_id, b.opponent_id));
  end if;
  return jsonb_build_object('correct', s.correct, 'correct_answer_id', s.correct_option_id, 'last_turn', v_last,
    'status', case when v_end then 'completed' else 'active' end, 'evidence', case when v_last then s.evidence end);
end $$;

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
  -- Deux insertions hors de l'ordre des id (P28) sans risque : l'appelant tient déjà les deux profils en exclusif (lock_users).
  perform wm.notify_battle(array[p_winner], 'battle_won', b.id, v_loser);
  perform wm.notify_battle(array[v_loser], 'battle_lost', b.id, p_winner);
  -- Score de guilde en dernier (M5b-2) : la guilde prise en partage après les profils (C4) ; now(), début de la transaction (C18).
  v_gp := wm.guild_score_add(p_winner, 'battles', (c ->> 'guild_points_win')::int, now());
  update public.battles set game_state = game_state || jsonb_build_object('guildPoints', v_gp) where id = b.id;
end $$;

-- Même signature, même corps et même réponse qu'en 1940 (déployée, non retouchée), plus end_reason : expired (défi échu), idle (choix des
-- cartes inactif, partie inactive : après battle_finish, qui pose forfeit).
-- Job wm-battle-expire (9030, M5a-12) : rien pendant la maintenance (personne ne peut jouer, donc personne ne perd). Sinon, par lots : défis
-- échus et choix des cartes inactifs (generating_quizzes hérité compris, C18) → cancelled, sans argent ni notification ; parties inactives →
-- perd celui qui doit jouer (l'attaquant en phase attack, le défenseur en phase quiz). Ni actor. Comme settle_due_auctions (1630) : parties
-- prises for update skip locked, puis tous leurs joueurs d'un seul lock_users (un ordre trié, C4), puis une sous-transaction par partie ; une
-- partie en erreur est sautée et reste active ; un 55P03 du lock_users fait échouer le lot, rejoué au passage suivant. Une ligne tenue par une
-- action en cours est sautée, et repassera. Rend le nombre de batailles changées.
create or replace function wm.expire_battles(p_batch int default 500)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();  -- variable, pas l'appel : les index partiels sur created_at et updated_at servent de borne
  c jsonb := (select value from wm.config where key = 'battle');
  v_ids uuid[];
  v_users uuid[];
  b public.battles;
  v_id uuid;
  v_loser uuid;
  n int;
  k int;
begin
  if (select value from wm.config where key = 'maintenance') = 'true'::jsonb then
    return 0;
  end if;
  perform set_config('lock_timeout', '2s', true);
  update public.battles set status = 'cancelled', end_reason = 'expired', updated_at = clock_timestamp()
  where id in (select id from public.battles where status = 'pending'
    and created_at <= v_now - make_interval(hours => (c ->> 'invite_ttl_h')::int) order by created_at limit p_batch for update skip locked);
  get diagnostics n = row_count;
  update public.battles set status = 'cancelled', end_reason = 'idle', updated_at = clock_timestamp()
  where id in (select id from public.battles where status in ('deck_selection', 'generating_quizzes')
    and updated_at <= v_now - make_interval(hours => (c ->> 'idle_loss_h')::int) order by updated_at limit p_batch for update skip locked);
  get diagnostics k = row_count;
  n := n + k;
  select coalesce(array_agg(id order by updated_at), '{}'), array_agg(challenger_id) || array_agg(opponent_id) into v_ids, v_users
  from (select id, updated_at, challenger_id, opponent_id from public.battles where status = 'active'
        and updated_at <= v_now - make_interval(hours => (c ->> 'idle_loss_h')::int) order by updated_at limit p_batch for update skip locked) d;
  perform wm.lock_users(v_users);
  foreach v_id in array v_ids loop
    begin
      select * into b from public.battles where id = v_id;
      -- shortcut: perdant illisible (game_state hérité, hors des joueurs) → le challenger gagne ; le runbook (Task 16) vérifie qu'aucune n'est ouverte.
      v_loser := case when b.game_state ->> 'phase' = 'quiz' then b.game_state #>> '{pendingAttack,defenderId}'
        else b.game_state ->> 'currentTurnUserId' end;
      perform wm.battle_finish(b.id, case when v_loser = b.challenger_id then b.opponent_id else b.challenger_id end);
      update public.battles set end_reason = 'idle' where id = b.id;
      n := n + 1;
    exception when others then
      raise warning 'wm.expire_battles : % %', sqlstate, sqlerrm;
    end;
  end loop;
  return n;
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
