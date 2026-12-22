-- ADDITIVE : progression enrichie du M6c (Task 23, O7) — progression vers le seuil de chaque succès (achievements_progress, lue par les
-- barres de /achievements) ; notification achievement_unlocked de chaque succès débloqué par le check (achievements_check redéfinie ;
-- cloche seulement : le type n'est pas dans push_types) ; ta guilde de la semaine hors cache, rang compris au-delà du top et « ta part »
-- (guild_board_me, servie avec le classement partagé) ; agrégat des guildes de la semaine partagé par guild_leaderboard (redéfinie) et
-- guild_board_me (C12) ; défaites du lecteur au classement des victoires (leaderboard_me redéfinie). Revient sur G16 du M5b par V7
-- (docs/decisions-graphify.md). Effet sur les règles du jeu : aucun (lectures, et une notification de plus). Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- GET /api/achievements/progress : { progress: { <achievement_id>: { value, threshold } } } pour chaque succès, mêmes règles que
-- collection_progress (2410) : valeur de la métrique bornée au seuil (atteint mais pas encore vérifié : 100 %). Une lecture par métrique
-- (16 couples métrique-rareté pour 51 succès), pas une par succès.
create or replace function wm.achievements_progress(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with m as (
    select d.metric, d.rarity, wm.achievement_value(p_uid, d.metric, d.rarity) v from (select distinct metric, rarity from wm.achievement_rules) d
  )
  select jsonb_build_object('progress', coalesce(jsonb_object_agg(r.achievement_id,
    jsonb_build_object('value', least(m.v, r.threshold), 'threshold', r.threshold)), '{}'))
  from wm.achievement_rules r join m on m.metric = r.metric and m.rarity is not distinct from r.rarity
$$;

-- Redéfinie de 2050 : même signature, même corps et même réponse qu'en 2050 (déployée, non retouchée), plus une notification
-- achievement_unlocked par succès débloqué (data : achievement_id, title ; G16 du M5b revu par V7). unlocked compte toujours les lignes
-- user_achievements créées : une par notification (ON CONFLICT DO NOTHING ne rend pas la ligne déjà là).
-- POST /api/achievements/check : crée les lignes user_achievements des règles atteintes (jamais claim), au plus une fois par
-- achievements.check_interval_s ; un check sans déblocage compte (M5b-5). Un 429 n'écrit rien (l'exception annule idem_claim).
create or replace function wm.achievements_check(p_uid uuid, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_resp jsonb;
  v_int int := (select (value ->> 'check_interval_s')::int from wm.config where key = 'achievements');
  v_win interval := make_interval(secs => v_int);
  v_at timestamptz;
  n int;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  select achievements_checked_at into v_at from wm.user_state where user_id = p_uid;
  if v_at > now() - v_win then
    perform wm.raise_err(429, null, 'Le site demande de ralentir',
      jsonb_build_object('retry_after', least(v_int, greatest(1, ceil(extract(epoch from v_at + v_win - now())))::int)));
  end if;
  with ins as (
    insert into public.user_achievements (user_id, achievement_id)
    select p_uid, r.achievement_id from wm.achievement_rules r
    where wm.achievement_value(p_uid, r.metric, r.rarity) >= r.threshold
    on conflict do nothing
    returning achievement_id
  )
  insert into public.notifications (user_id, type, data)
  select p_uid, 'achievement_unlocked', jsonb_build_object('achievement_id', a.id, 'title', a.title)
  from ins join public.achievements a on a.id = ins.achievement_id order by a.sort_order;
  get diagnostics n = row_count;
  update wm.user_state set achievements_checked_at = now() where user_id = p_uid;
  return wm.idem_store(p_uid, p_idem, jsonb_build_object('ok', true, 'unlocked', n));
end $$;

-- Guildes classées de la semaine en cours (lignes de ws seulement, D:575) et leur rang : agrégat unique de guild_leaderboard (le top) et de
-- guild_board_me (la guilde du lecteur, où qu'elle soit), qui ne peuvent donc pas diverger (C12, comme leaderboard_values).
create or replace function wm.guild_week_values()
returns table (guild_id uuid, name text, score_battles bigint, score_wb bigint, total_score bigint, rnk bigint)
language sql stable security definer set search_path = '' as $$
  select s.guild_id, g.name, s.score_battles, s.score_wb, s.total_score, rank() over (order by s.total_score desc)
  from public.guild_weekly_scores s join public.guilds g on g.id = s.guild_id
  where s.week_start = wm.week_start(now())
$$;

-- Redéfinie de 2060 : même signature et même réponse qu'en 2060 (déployée, non retouchée), corps repris en entier, le top lu de
-- wm.guild_week_values au lieu de sa propre agrégation (même filtre de semaine, même rang).
-- Guildes de la semaine en cours : seules les lignes de ws sont lues (aucune remise à zéro, D:575). week_end exclusif ; season et week_end
-- en UTC quel que soit le TimeZone de session (C3) : to_char(timestamptz) lirait la zone de session.
create or replace function wm.guild_leaderboard()
returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select wm.week_start(now()) ws),
  shown as (
    select * from wm.guild_week_values() order by total_score desc, name, guild_id
    limit (select (value ->> 'leaderboard')::int from wm.config where key = 'list_caps')
  )
  select jsonb_build_object(
    'entries', coalesce((select jsonb_agg(jsonb_build_object('rank', t.rnk, 'guild_id', t.guild_id, 'guild_name', t.name,
        'member_count', (select count(*) from public.guild_members m where m.guild_id = t.guild_id),
        'score_battles', t.score_battles, 'score_wb', t.score_wb, 'total_score', t.total_score)
        order by t.total_score desc, t.name, t.guild_id) from shown t), '[]'),
    'week_start', w.ws,
    'week_end', (w.ws at time zone 'UTC' + interval '7 days') at time zone 'UTC',
    'season', 'S' || to_char(w.ws at time zone 'UTC', 'IW'))
  from w
$$;

-- GET /api/guilds/leaderboard, hors cache (G11) : { user_guild_id, mine }. user_guild_id : la guilde du lecteur (guild_of), sinon nul.
-- mine : sa ligne du classement de la semaine, mêmes clés qu'une entrée de guild_leaderboard, rang réel même au-delà du top, plus my_score
-- (« ta part » : les points que le lecteur a rapportés à cette guilde cette semaine) et ahead (la guilde de devant : le plus petit total
-- au-dessus du sien, la dernière de l'ordre de la table à ce total ; nul en tête) ; nul sans guilde ou pour une guilde sans point cette
-- semaine (non classée). my_score relit les sources de guild_score_add (2040) depuis son entrée dans la guilde ou le lundi : victoires
-- (completed, winner) au barème courant, prix final de ses ventes réglées.
-- shortcut: barème relu à la lecture (guild_points_win courant) et départ à joined_at (quitter puis revenir dans la même semaine efface
-- la part d'avant) ; borné au total de la guilde ; une table des points par membre (Task 24, O9) si l'écart se voit.
create or replace function wm.guild_board_me(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('user_guild_id', gm.guild_id, 'mine', (
    select jsonb_build_object('rank', v.rnk, 'guild_id', v.guild_id, 'guild_name', v.name,
      'member_count', (select count(*) from public.guild_members m where m.guild_id = v.guild_id),
      'score_battles', v.score_battles, 'score_wb', v.score_wb, 'total_score', v.total_score,
      'my_score', least(v.total_score,
        (select count(*) from public.battles b where b.status = 'completed' and b.winner_id = p_uid
          and b.updated_at >= greatest(wm.week_start(now()), gm.joined_at))
        * (select (value ->> 'guild_points_win')::bigint from wm.config where key = 'battle')
        + (select coalesce(sum(a.final_price), 0) from public.auctions a where a.status = 'settled_sold' and a.seller_id = p_uid
          and a.settled_at >= greatest(wm.week_start(now()), gm.joined_at))),
      'ahead', (select jsonb_build_object('guild_name', o.name, 'total_score', o.total_score) from wm.guild_week_values() o
        where o.total_score > v.total_score order by o.total_score, o.name desc, o.guild_id desc limit 1))
    from wm.guild_week_values() v where v.guild_id = gm.guild_id))
  from (select null) x left join public.guild_members gm on gm.user_id = p_uid
$$;

-- Redéfinie de 2060 : même signature, même corps et même réponse qu'en 2060 (déployée, non retouchée), plus losses au classement des
-- victoires : batailles finies (completed, toujours un gagnant) perdues par le joueur, sur la même période que ses victoires.
-- Rang réel parmi tous (pas seulement le top) et valeur du joueur ; nul (SQL NULL) à 0 (D-C14).
create or replace function wm.leaderboard_me(p_uid uuid, p_board text, p_period text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rank', l.rnk, 'value', l.value) || case when p_board = 'battles' then jsonb_build_object('losses', (
      select count(*) from public.battles b where b.status = 'completed' and p_uid in (b.challenger_id, b.opponent_id) and b.winner_id <> p_uid
        and (p_period = 'all' or b.updated_at >= wm.week_start(now())))) else '{}' end
  from wm.leaderboard_values(p_board, p_period) l
  where l.user_id = p_uid
$$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
