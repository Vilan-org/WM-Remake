-- ADDITIVE : succès récents d'un autre joueur datés au jour (M6c, Task 29a, esprit de V9) : un succès se débloque au check du client
-- connecté, sa minute dirait donc quand le joueur était en ligne. Effet sur les règles du jeu : aucun. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- Redéfinie de 2500 : même signature, même corps et même réponse qu'en 2500 (non encore déployée, livrée avec elle), sauf unlocked_at de
-- recent_achievements : l'instant pour soi, le jour seul (AAAA-MM-JJ) pour tout autre lecteur. Fuseau fixe, celui par défaut de l'app
-- (wm.safe_tz) : un fuseau choisi par le lecteur rendrait l'heure en quelques lectures.
-- Pour une vue entière (soi, un ami, un profil public ; rien d'autre qu'une clé nulle sinon) : stats, rank et recent_achievements (les
-- quatre derniers succès atteints, du plus récent) ; présence d'un ami ou d'un membre public de sa guilde (V9) : 2490 et 2500.
create or replace function wm.profile_get(p_uid uuid, p_username text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  v_friend boolean;
  v_full boolean;
begin
  select * into p from public.profiles where lower(username) = lower(p_username);
  if not found then
    perform wm.raise_err(404, null, 'Joueur introuvable');
  end if;
  v_friend := wm.are_friends(p_uid, p.id);
  v_full := p.id = p_uid or v_friend or p.is_public;
  return jsonb_build_object('profile', wm.profile_json(p, v_full) || wm.presence(p, p.id <> p_uid and wm.presence_seen_by(p_uid, p)), 'isOwn', p.id = p_uid, 'isFriend', v_friend,
    'friendship', (select jsonb_build_object('id', f.id, 'status', f.status, 'requester_id', f.requester_id, 'created_at', f.created_at)
      from public.friendships f
      where least(f.requester_id, f.addressee_id) = least(p_uid, p.id) and greatest(f.requester_id, f.addressee_id) = greatest(p_uid, p.id)),
    'stats', case when v_full then jsonb_build_object(
      'cards', wm.achievement_value(p.id, 'cards_total'), 'distinct', wm.achievement_value(p.id, 'distinct_cards'),
      'packs_opened', coalesce((select s.packs_opened from wm.user_stats s where s.user_id = p.id), 0),
      'battles_won', wm.achievement_value(p.id, 'battles_won'), 'battles_played', wm.achievement_value(p.id, 'battles_played'),
      'sales', wm.achievement_value(p.id, 'auctions_sold'), 'trades', wm.achievement_value(p.id, 'trades_done'),
      'auctions_won', wm.achievement_value(p.id, 'auctions_won')) end,
    'rank', case when v_full then wm.leaderboard_me(p.id, 'battles', 'week') -> 'rank' end,
    'recent_achievements', case when v_full then coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title,
        'description', x.description, 'category', x.category, 'unlocked_at', case when p.id = p_uid then to_jsonb(x.unlocked_at)
          else to_jsonb((x.unlocked_at at time zone 'Europe/Paris')::date) end) order by x.unlocked_at desc, x.id)
      from (select a.id, a.title, a.description, a.category, u.unlocked_at from public.user_achievements u
        join public.achievements a on a.id = u.achievement_id
        where u.user_id = p.id order by u.unlocked_at desc, a.id limit 4) x), '[]') end);
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
