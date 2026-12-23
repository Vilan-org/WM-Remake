-- ADDITIVE : inscription et pages publiques du M6c (Task 27, O11, Q22) — « Changer d'adresse » côté serveur : wm.signup_release libère un
-- compte jamais confirmé, prouvé par la clé que le formulaire d'inscription garde en mémoire (GoTrue n'en garde que l'empreinte), par
-- wm.account_delete (G1 : pierre tombale, pseudo rendu au commit, sous le verrou du profil), puis la route fait la suppression douce
-- GoTrue ; réserve par défaut lisible (wm.config.pack_cap_default) et règles chiffrées des pages publiques (wm.public_rules, lue en cache
-- par lib/public-rules.ts). Effet sur les règles du jeu : aucun (pack_cap_default vaut le défaut de public.profiles.pack_cap). Fonctions
-- neuves seulement. Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- Lue par l'accueil seulement : la réserve d'un nouveau compte reste le défaut de la colonne (0001_mirror_core.sql), 52_signup_extras
-- vérifie qu'ils sont égaux.
insert into wm.config (key, value, note) values
  ('pack_cap_default', '10', 'Réserve de paquets d''un nouveau compte, montrée par l''accueil : égale au défaut de public.profiles.pack_cap')
on conflict do nothing;

-- Règles chiffrées des pages publiques (accueil, apartés de l'inscription, de la connexion et du mot de passe), sans joueur : une liste
-- blanche de wm.config, le nombre de succès et les trois succès de la démonstration « Progresser » de l'accueil.
create or replace function wm.public_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'config', (select coalesce(jsonb_object_agg(key, value), '{}') from wm.config
      where key in ('pack_size', 'pack_period_s', 'pack_cap_default', 'battle', 'guild')),
    'achievements', (select count(*) from wm.achievement_rules),
    'demo', (select coalesce(jsonb_object_agg(c.code, jsonb_build_object('title', a.title, 'description', a.description,
        'reward', a.wikibidous_reward, 'threshold', a.threshold)), '{}')
      from unnest(array['first_l', 'wins_5', 'cards_250']) c (code)
      join public.achievements a on a.id = md5('wm-ach:' || c.code)::uuid))
$$;

-- POST /api/signup/release (« Changer d'adresse » de l'inscription, sans session) : le formulaire envoie l'id du compte et sa clé (64 hex
-- aléatoires) ; GoTrue garde l'empreinte release_hash dans les métadonnées, qu'une nouvelle inscription de la même adresse ne réécrit pas
-- et que la suppression douce efface. Compte inconnu, supprimé, confirmé ou clé fausse : released faux, sans dire lequel. Sinon
-- wm.account_delete : le pseudo, renommé en pierre tombale sous le verrou du profil, n'est libre qu'au commit ; jusque-là, une inscription
-- du même pseudo reçoit « Ce pseudo est déjà pris » (Q22). Rejouée (réponse perdue, GoTrue en échec) : released vrai tant que GoTrue n'a
-- pas supprimé le compte, pour que la route la refasse. user_id : pour la route (suppression douce GoTrue), jamais rendu au client.
create or replace function wm.signup_release(p_user_id uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  select p.username into v_name
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_user_id and u.deleted_at is null and u.email_confirmed_at is null
    and u.raw_user_meta_data ->> 'release_hash' = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if not found then
    return '{"released": false}';
  end if;
  if not exists (select from wm.deleted_accounts where user_id = p_user_id) then
    begin
      perform wm.account_delete(p_user_id, v_name);
    exception when sqlstate 'P0001' then
      -- Libération concurrente du même compte validée pendant l'attente du verrou : account_delete relit la pierre tombale et refuse.
      if not exists (select from wm.deleted_accounts where user_id = p_user_id) then
        raise;
      end if;
    end;
  end if;
  return jsonb_build_object('released', true, 'user_id', p_user_id);
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
