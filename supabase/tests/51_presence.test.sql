-- Présence en ligne (2500_wm_presence.sql, M6c Task 26, O8, V9) : last_seen_at posé par access_seen au plus une fois toutes les 5 min ;
-- montrée (wm.presence : last_seen_at et online) aux amis (friendship_json acceptée), aux membres de sa guilde quand le profil est public
-- (guild_members, online_count de guild_get) et sur le profil d'un ami ou d'un membre public de sa guilde (profile_get) : wm.presence_seen_by ;
-- jamais à un inconnu, à un non-ami sur un profil privé ou à soi sur son profil ; « Masquer ma présence » (wm.user_prefs.hide_presence :
-- get_prefs, set_pref) ; effacement G1 (et pierres tombales d'avant 2500) et garde-fou de check_invariants. Une seule transaction pour tout
-- le fichier (now() figé).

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

create function pg_temp.player(p_name text) returns uuid language plpgsql as $$
declare u uuid := tests.make_user(p_name); begin
  perform wm.set_human_verified(u);
  return u;
end $$;

create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from public.profiles where username = p_name $$;

-- Dernière visite de p_name il y a p_ago (null : jamais vu).
create function pg_temp.seen(p_name text, p_ago interval) returns void language sql as $$
  update public.profiles set last_seen_at = now() - p_ago where username = p_name
$$;

do $$ begin
  assert (select count(*) from public.profiles) = 0, 'base sans joueur';
end $$;
select pg_temp.inv('début de 51');

-- Rejeu de 2500 deux fois (M5b-18, R-num). Réglages des fonctions neuves et redéfinies, aucun droit hors service_role, trigger G1, colonne.
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
do $$ declare fs text[] := array['access_seen', 'check_invariants', 'friendship_json', 'get_prefs', 'guild_get', 'guild_members',
  'presence', 'presence_forget', 'presence_seen_by', 'profile_get', 'set_pref']; begin
  assert (select array_agg(format('%s:%s:%s', proname, prosecdef, provolatile) order by proname)
    from pg_proc where pronamespace = 'wm'::regnamespace and proname = any (fs) and proconfig = array['search_path=""'])
    = array['access_seen:t:v', 'check_invariants:t:v', 'friendship_json:t:s', 'get_prefs:t:v', 'guild_get:t:s', 'guild_members:t:s',
      'presence:t:s', 'presence_forget:t:v', 'presence_seen_by:t:s', 'profile_get:t:s', 'set_pref:t:v'], 'réglages des fonctions';
  assert not exists (select from pg_proc p where p.pronamespace = 'wm'::regnamespace and p.proname = any (fs)
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 'droits';
  assert (select count(*) from pg_trigger where tgname = 'deleted_accounts_presence' and not tgisinternal) = 1, 'trigger G1';
  assert (select format('%s:%s:%s', data_type, is_nullable, column_default) from information_schema.columns
    where table_schema = 'wm' and table_name = 'user_prefs' and column_name = 'hide_presence') = 'boolean:NO:false', 'colonne';
end $$;

-- Écriture bornée (access_seen) : jamais vu → now() ; vu il y a 4 min → inchangé ; il y a 6 min → now() ; refus de access_check (suspension,
-- pierre tombale, inconnu) rendus tels quels, sans écriture.
do $$ declare u uuid := pg_temp.player('MoiO8'); s uuid := pg_temp.player('SuspenduO8'); begin
  assert (select last_seen_at from public.profiles where id = u) is null, 'jamais vu';
  assert wm.access_seen(u) = '{"ok": true}', 'réponse de access_check';
  assert (select last_seen_at from public.profiles where id = u) = now(), 'premier passage';
  perform pg_temp.seen('MoiO8', interval '4 minutes');
  perform wm.access_seen(u);
  assert (select last_seen_at from public.profiles where id = u) = now() - interval '4 minutes', 'moins de 5 min : inchangé';
  perform pg_temp.seen('MoiO8', interval '5 minutes 1 second');
  perform wm.access_seen(u);
  assert (select last_seen_at from public.profiles where id = u) = now(), 'plus de 5 min : relevé';
  insert into wm.sanctions (user_id, kind) values (s, 'suspension');
  assert pg_temp.err(format('select wm.access_seen(%L)', s)) = pg_temp.err(format('select wm.access_check(%L)', s))
    and pg_temp.err(format('select wm.access_seen(%L)', s)) ->> 'status' = '403', 'suspendu : 403';
  assert (select last_seen_at from public.profiles where id = s) is null, 'suspendu : rien d''écrit';
  assert pg_temp.err(format('select wm.access_seen(%L)', gen_random_uuid())) ->> 'status' = '401', 'inconnu : 401';
end $$;

-- Joueurs de la visibilité : MoiO8 ; AmiO8 (ami) ; MasqueO8 (ami qui masque sa présence) ; DemandeO8 (demande en attente) ; MembreO8
-- (membre public de ma guilde, pas ami) ; PriveO8 (membre privé de ma guilde, pas ami) ; AmiPriveO8 (membre privé de ma guilde, ami) ;
-- InconnuO8 (profil public, aucun lien).
do $$ declare me uuid := pg_temp.id('MoiO8'); g uuid; n text; begin
  foreach n in array array['AmiO8', 'MasqueO8', 'DemandeO8', 'MembreO8', 'PriveO8', 'AmiPriveO8', 'InconnuO8'] loop
    perform pg_temp.player(n);
    perform pg_temp.seen(n, interval '1 minute');
  end loop;
  update public.profiles set is_public = false where username in ('PriveO8', 'AmiPriveO8');
  insert into public.friendships (requester_id, addressee_id, status) values (me, pg_temp.id('AmiO8'), 'accepted'),
    (pg_temp.id('MasqueO8'), me, 'accepted'), (me, pg_temp.id('DemandeO8'), 'pending'), (pg_temp.id('AmiPriveO8'), me, 'accepted');
  g := (wm.guild_create(me, 'Guilde O8') -> 'guild' ->> 'id')::uuid;
  insert into public.guild_members (guild_id, user_id, role) values (g, pg_temp.id('MembreO8'), 'member'), (g, pg_temp.id('PriveO8'), 'member'),
    (g, pg_temp.id('MasqueO8'), 'member'), (g, pg_temp.id('AmiPriveO8'), 'member');
end $$;

-- Préférence : défaut faux ; set_pref la pose (liste blanche : hide_presence en plus de reduce_motion), réponse de get_prefs.
do $$ declare h uuid := pg_temp.id('MasqueO8'); begin
  assert wm.get_prefs(h) = '{"sounds": true, "hide_sensitive": true, "is_public": true, "reduce_motion": false, "hide_presence": false}',
    'défauts : ' || wm.get_prefs(h)::text;
  assert wm.set_pref(h, 'hide_presence', true) = wm.get_prefs(h) and (wm.get_prefs(h) ->> 'hide_presence')::boolean, 'masquée';
  assert (wm.set_pref(h, 'reduce_motion', true) ->> 'reduce_motion')::boolean, 'reduce_motion toujours permise';
  assert pg_temp.err(format('select wm.set_pref(%L, %L, true)', h, 'sounds')) ->> 'status' = '400', 'clé hors liste';
end $$;

-- Amitiés (friendship_json, friends_list) : l'autre côté d'une amitié acceptée porte last_seen_at et online ; une demande en attente, un
-- ami qui masque sa présence : aucune clé. En ligne : vu il y a moins de 10 min ; au-delà, hors ligne avec la date.
do $$ declare me uuid := pg_temp.id('MoiO8'); l jsonb; begin
  l := wm.friends_list(me) -> 'friendships';
  assert (select x -> 'addressee' from jsonb_array_elements(l) x where x #>> '{addressee,username}' = 'AmiO8')
    @> jsonb_build_object('last_seen_at', now() - interval '1 minute', 'online', true), 'ami en ligne : ' || l::text;
  assert (select x -> 'requester' from jsonb_array_elements(l) x where x #>> '{addressee,username}' = 'AmiO8')
    @> jsonb_build_object('last_seen_at', now(), 'online', true), 'soi, côté de l''amitié : sa présence';
  assert not (select (x -> 'requester') ? 'online' or (x -> 'requester') ? 'last_seen_at' from jsonb_array_elements(l) x
    where x #>> '{requester,username}' = 'MasqueO8'), 'ami masqué : aucune clé';
  assert not (select (x -> 'addressee') ? 'online' or (x -> 'addressee') ? 'last_seen_at' from jsonb_array_elements(l) x
    where x #>> '{addressee,username}' = 'DemandeO8'), 'demande en attente : aucune clé';
  perform pg_temp.seen('AmiO8', interval '10 minutes');
  assert (select x -> 'addressee' from jsonb_array_elements(wm.friends_list(me) -> 'friendships') x where x #>> '{addressee,username}' = 'AmiO8')
    @> jsonb_build_object('last_seen_at', now() - interval '10 minutes', 'online', false), 'il y a 10 min : hors ligne';
  perform pg_temp.seen('AmiO8', null);
  assert (select x -> 'addressee' from jsonb_array_elements(wm.friends_list(me) -> 'friendships') x where x #>> '{addressee,username}' = 'AmiO8')
    @> '{"last_seen_at": null, "online": false}', 'jamais vu';
  perform pg_temp.seen('AmiO8', interval '1 minute');
end $$;

-- Profil (profile_get) : présence dans profile pour un ami (au profil privé compris) et un membre public de ma guilde ; jamais pour soi, un
-- inconnu au profil public, un membre au profil privé non ami (vue réduite), un ami qui la masque.
do $$ declare me uuid := pg_temp.id('MoiO8'); n text; begin
  foreach n in array array['AmiO8', 'AmiPriveO8', 'MembreO8'] loop
    assert wm.profile_get(me, n) -> 'profile' @> jsonb_build_object('last_seen_at', now() - interval '1 minute', 'online', true), n;
  end loop;
  foreach n in array array['MoiO8', 'InconnuO8', 'PriveO8', 'MasqueO8', 'DemandeO8'] loop
    assert not (wm.profile_get(me, n) -> 'profile') ?| array['last_seen_at', 'online'], n || ' : ' || (wm.profile_get(me, n) -> 'profile')::text;
  end loop;
  assert (wm.profile_get(me, 'MasqueO8') ->> 'isFriend')::boolean and wm.profile_get(me, 'PriveO8') -> 'stats' = 'null', 'cas vérifiés';
  -- L'inconnu ami de MembreO8 ne voit pas MoiO8 (aucun lien avec lui).
  assert not (wm.profile_get(pg_temp.id('InconnuO8'), 'MoiO8') -> 'profile') ?| array['last_seen_at', 'online'], 'inconnu → moi';
end $$;

-- Guilde : chaque membre porte sa présence (soi compris), sauf qui la masque et un membre au profil privé qui n'est pas mon ami (V9) ;
-- online_count de guild_get compte les membres en ligne dont je vois la présence (moi, MembreO8, AmiPriveO8 : 3 ; MasqueO8 masqué et PriveO8
-- privé non ami, en ligne tous les deux, ne comptent pas).
do $$ declare me uuid := pg_temp.id('MoiO8'); m jsonb := wm.guild_members(me) -> 'members'; begin
  assert (select jsonb_object_agg(x ->> 'username', jsonb_build_object('online', x -> 'online', 'last_seen_at', x -> 'last_seen_at'))
    from jsonb_array_elements(m) x) = jsonb_build_object(
      'MoiO8', jsonb_build_object('online', true, 'last_seen_at', now()),
      'MembreO8', jsonb_build_object('online', true, 'last_seen_at', now() - interval '1 minute'),
      'PriveO8', jsonb_build_object('online', null, 'last_seen_at', null),
      'AmiPriveO8', jsonb_build_object('online', true, 'last_seen_at', now() - interval '1 minute'),
      'MasqueO8', jsonb_build_object('online', null, 'last_seen_at', null)), 'membres : ' || m::text;
  assert wm.guild_get(me) -> 'online_count' = '3', 'en ligne : ' || (wm.guild_get(me) -> 'online_count')::text;
  perform pg_temp.seen('AmiPriveO8', interval '2 hours');
  assert wm.guild_get(me) -> 'online_count' = '2', 'un de moins';
  assert wm.guild_get(pg_temp.id('InconnuO8')) -> 'online_count' = '0', 'sans guilde : 0';
end $$;

-- Suppression du compte (G1) : last_seen_at et les deux dates de visite de la Collection (2410), rendus par l'export, effacés par le
-- trigger, préférence partie avec wm.user_prefs ; garde-fou de check_invariants
-- pour une présence gardée par la pierre tombale, effacée par 2500 rejouée (pierres tombales d'avant 2500) ; access_seen refuse ensuite le
-- compte sans rien écrire.
do $$ declare u uuid := pg_temp.id('InconnuO8'); x jsonb; c text; begin
  perform wm.set_pref(u, 'hide_presence', true);
  perform wm.collection_seen(u);
  perform wm.collection_seen(u);
  x := wm.account_export(u);
  assert x #> '{account,last_seen_at}' = to_jsonb(now() - interval '1 minute') and (x #>> '{preferences,hide_presence}')::boolean, 'export';
  assert (select to_jsonb(array[p.collection_seen_at, p.collection_seen_prev_at]) = jsonb_build_array(x #> '{account,collection_seen_at}',
    x #> '{account,collection_seen_prev_at}') and p.collection_seen_prev_at is not null from public.profiles p where p.id = u), 'export, visites';
  perform wm.account_delete(u, 'InconnuO8');
  assert (select num_nulls(last_seen_at, collection_seen_at, collection_seen_prev_at) from public.profiles where id = u) = 3, 'effacées';
  perform pg_temp.inv('après la suppression');
  assert pg_temp.err(format('select wm.access_seen(%L)', u)) ->> 'status' = '401', 'supprimé : 401';
  foreach c in array array['collection_seen_at', 'collection_seen_prev_at', 'last_seen_at'] loop
    execute format('update public.profiles set last_seen_at = null, collection_seen_at = null, collection_seen_prev_at = null where id = %L', u);
    execute format('update public.profiles set %I = now() where id = %L', c, u);
    assert wm.check_invariants() = jsonb_build_array(jsonb_build_object('check', 'deleted_account', 'user_id', u, 'problem', 'last_seen')),
      c || ' : ' || wm.check_invariants()::text;
  end loop;
end $$;
\ir ../migrations/2500_wm_presence.sql
\ir ../migrations/2530_wm_recent_day.sql
\ir ../migrations/2540_wm_m7_fixes.sql
select pg_temp.inv('2500 rejouée sur une pierre tombale datée');

select pg_temp.inv('fin de 51');
