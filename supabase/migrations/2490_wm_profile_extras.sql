-- ADDITIVE : profil, paramètres et notifications enrichis du M6c (Task 25, O10) — statistiques, rang et succès récents d'un profil
-- (profile_get) ; sujets push en plus (batailles, succès, guilde : wm.config.push_types, avec PUSH_FAMILIES de lib/notification-view.ts) ;
-- « Pro depuis » (wm.subscriptions.started_at, servi par shop_state) ; formulaire de contact (wm.contact_messages, file du staff dans
-- staff_dashboard, admin_contact_done) ; débit par fenêtre partagé (wm.rate_take : contact, changement d'adresse) ; rareté et image de la
-- carte dans les notifications d'enchère et de souhait (notification_data ; image et drapeaux relus par notifications_list : vignettes
-- de la cloche) ; vitrine en une écriture (showcase_set_all) ; préférence « Réduire les animations » (wm.user_prefs.reduce_motion, lue
-- par get_prefs, écrite par wm.set_pref) ; effacement G1 (trigger) et export des données neuves ; check_invariants : contact et débit
-- gardés par une pierre tombale.
-- Effet sur les règles du jeu : aucun (lectures, préférences, messages au staff). Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

insert into wm.config (key, value, note) values
  ('rate_limits', '{"contact": {"count": 3, "window_s": 3600}, "email_change": {"count": 3, "window_s": 3600}}',
    'Demandes par fenêtre glissante et par joueur (wm.rate_take) : formulaire de contact, changement d''adresse courriel (O10)')
on conflict do nothing;

-- Sujets push ajoutés (O10) : batailles, succès, guilde, unis à ceux de 1800 (triés, dédoublonnés : rejouable). Relu par
-- lib/notifications.test.ts : garder le littéral juste après « jsonb_array_elements_text( ».
update wm.config set value = (select jsonb_agg(distinct t order by t) from (
    select jsonb_array_elements_text(value)
    union all
    select jsonb_array_elements_text('["achievement_unlocked","battle_accepted","battle_attacked","battle_declined","battle_invite","battle_lost",
      "battle_started","battle_won","guild_donation","guild_invite","guild_kicked"]')) x (t))
where key = 'push_types';

-- « Réduire les animations » (/settings) : défaut faux, la préférence du système joue seule.
alter table wm.user_prefs add column if not exists reduce_motion boolean not null default false;

-- « Pro depuis » : date de la première application d'un événement de l'abonnement (stripe_apply insère la ligne sans la nommer : le
-- défaut la pose, la mise à jour sur conflit ne la touche pas), donc celle de la création de l'abonnement, même encore `incomplete` ;
-- lignes d'avant : la date du premier pro_started (premier passage actif), nulle sans lui (aucune date inventée). Les deux ne diffèrent
-- que du délai du premier paiement (23 h au plus chez Stripe, après quoi l'abonnement passe incomplete_expired).
alter table wm.subscriptions add column if not exists started_at timestamptz;
update wm.subscriptions s set started_at = (select min(n.created_at) from public.notifications n
    where n.user_id = s.user_id and n.type = 'pro_started' and n.data ->> 'subscription_id' = s.id)
where s.started_at is null;
alter table wm.subscriptions alter column started_at set default now();

-- Messages du formulaire de contact (R§7.1 : le contact passe par les Paramètres) ; file du staff : les ouverts (done_at nul), du plus ancien.
-- Effacés à la suppression du compte (G1, trigger ci-dessous), exportés par account_export.
create table if not exists wm.contact_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null check (subject in ('game', 'bug', 'billing', 'data')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null
);
create index if not exists contact_messages_open_idx on wm.contact_messages (created_at, id) where done_at is null;
create index if not exists contact_messages_user_idx on wm.contact_messages (user_id);

-- Demandes comptées par wm.rate_take (une ligne par demande acceptée, purgée à la demande suivante du même genre une fois hors fenêtre).
create table if not exists wm.rate_events (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  at timestamptz not null default now()
);
create index if not exists rate_events_user_idx on wm.rate_events (user_id, kind, at);

-- G1 (M6a) : la pierre tombale garde sa ligne profiles, la cascade ne joue pas ; messages et demandes du joueur effacés avec ses autres
-- données (account_delete écrit la pierre tombale en dernier ; ensuite wm.actor refuse le joueur). Trigger, comme pack_log (2420).
create or replace function wm.contact_forget()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from wm.contact_messages where user_id = new.user_id;
  delete from wm.rate_events where user_id = new.user_id;
  return null;
end $$;

create or replace trigger deleted_accounts_contact after insert on wm.deleted_accounts
  for each row execute function wm.contact_forget();

-- Débit par fenêtre glissante (wm.config.rate_limits -> p_kind : count demandes par window_s secondes) : 429 avec retry_after (fin de la
-- plus ancienne demande de la fenêtre), sinon la demande est comptée. Appelée sous wm.lock_user(p_uid) : deux demandes du même joueur ne
-- se croisent pas. Un genre absent de la config : XX000 (erreur interne, jamais P0001).
create or replace function wm.rate_take(p_uid uuid, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c jsonb := (select value -> p_kind from wm.config where key = 'rate_limits');
  v_win interval;
  v_first timestamptz;
begin
  if c is null then
    raise exception 'wm.rate_take : genre inconnu (%)', p_kind using errcode = 'XX000';
  end if;
  v_win := make_interval(secs => (c ->> 'window_s')::int);
  delete from wm.rate_events where user_id = p_uid and kind = p_kind and at <= now() - v_win;
  if (select count(*) from wm.rate_events where user_id = p_uid and kind = p_kind) >= (c ->> 'count')::int then
    select min(at) into v_first from wm.rate_events where user_id = p_uid and kind = p_kind;
    perform wm.raise_err(429, null, 'Le site demande de ralentir',
      jsonb_build_object('retry_after', greatest(1, ceil(extract(epoch from v_first + v_win - now())))::int));
  end if;
  insert into wm.rate_events (user_id, kind) values (p_uid, p_kind);
end $$;

-- POST /api/contact : un message au staff (sujet parmi quatre, 1 à 2 000 caractères après les blancs de bord), au plus rate_limits.contact.
create or replace function wm.contact_send(p_uid uuid, p_subject text, p_body text, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_resp jsonb;
  v_id uuid;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  perform wm.rate_take(p_uid, 'contact');
  begin
    -- Blancs de bord retirés, retours à la ligne et tabulations compris (btrim n'ôte que les espaces) : un message fait de blancs est vide.
    insert into wm.contact_messages (user_id, subject, body) values (p_uid, p_subject, regexp_replace(p_body, '^\s+|\s+$', '', 'g'))
    returning id into v_id;
  exception when check_violation or not_null_violation then
    -- Sujet hors des quatre, texte vide ou trop long (contraintes de la table, seule liste des règles) : l'erreur annule aussi la demande
    -- comptée par rate_take.
    perform wm.raise_err(400, 'invalid_request', 'Message invalide');
  end;
  return wm.idem_store(p_uid, p_idem, jsonb_build_object('ok', true, 'id', v_id));
end $$;

-- POST /api/account/email, avant la demande à GoTrue : la demande est comptée (rate_limits.email_change), qu'elle aboutisse ou non chez
-- GoTrue (une adresse déjà prise compte aussi : le sondage d'adresses par la route est borné par ce débit ; GoTrue, appelé en direct avec
-- la session du navigateur, répond de même sous ses seules limites). L'adresse actuelle, à la casse près, est refusée sans être comptée :
-- GoTrue n'enverrait rien. Aucune adresse n'est écrite ici.
drop function if exists wm.email_change_take(uuid);
create or replace function wm.email_change_take(p_uid uuid, p_email text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform wm.actor(p_uid);
  if lower(p_email) = (select lower(email) from auth.users where id = p_uid) then
    perform wm.raise_err(400, 'invalid_request', 'C''est déjà ton adresse courriel.');
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  perform wm.rate_take(p_uid, 'email_change');
  return '{"ok": true}';
end $$;

-- « Marquer comme traité » de la file du staff (modérateur au moins), avec son motif et l'audit (chemin des wm.admin_*, 2200 ; cible :
-- l'auteur du message) : done_at et done_by posés une fois ; un message déjà traité n'est pas une erreur (deux membres du staff au même
-- moment) et n'écrit rien.
create or replace function wm.admin_contact_done(p_uid uuid, p_message_id uuid, p_reason text, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_resp jsonb;
  v_reason text;
  v_author uuid;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.staff_actor(p_uid);
  v_reason := wm.admin_reason(p_reason);
  perform set_config('lock_timeout', '2s', true);
  update wm.contact_messages set done_at = now(), done_by = p_uid where id = p_message_id and done_at is null returning user_id into v_author;
  if found then
    perform wm.staff_log(p_uid, 'contact_done', 'user', v_author::text, v_reason, jsonb_build_object('message_id', p_message_id));
  elsif not exists (select from wm.contact_messages where id = p_message_id) then
    perform wm.raise_err(404, null, 'Message introuvable');
  end if;
  return wm.idem_store(p_uid, p_idem, jsonb_build_object('ok', true));
end $$;

-- Redéfinie de 1100 : même signature, même corps et même réponse qu'en 1100 (déployée, non retouchée), plus reduce_motion.
-- Lecture sans verrou : un profil migré sans ligne user_prefs lit les défauts de la table.
create or replace function wm.get_prefs(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  select jsonb_build_object('sounds', coalesce(u.sounds, true), 'hide_sensitive', coalesce(u.hide_sensitive, true), 'is_public', p.is_public,
    'reduce_motion', coalesce(u.reduce_motion, false))
  into r from public.profiles p left join wm.user_prefs u on u.user_id = p.id where p.id = p_uid;
  if not found then
    perform wm.raise_err(401, 'unauthorized', 'Session expirée, reconnecte-toi.');
  end if;
  return r;
end $$;

-- Une préférence booléenne de wm.user_prefs hors de set_prefs, dont la signature ne change pas (O10) : liste blanche des colonnes (la
-- présence de la Task 26 s'y ajoute) ; même chemin que set_prefs, même réponse (get_prefs).
create or replace function wm.set_pref(p_uid uuid, p_key text, p_value boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform wm.actor(p_uid);
  if p_key is null or p_key not in ('reduce_motion') or p_value is null then
    perform wm.raise_err(400, 'invalid_request', 'Préférence inconnue');
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  execute format('update wm.user_prefs set %I = $1 where user_id = $2', p_key) using p_value, p_uid;
  return wm.get_prefs(p_uid);
end $$;

-- Redéfinie de 1600 : même signature, même corps et même réponse qu'en 1600 (déployée, non retouchée), plus la rareté de la copie vendue :
-- la vignette de la cloche (notificationCard, lib/notification-view.ts). Image et drapeaux de la carte : relus à la lecture
-- (notifications_list ci-dessous), jamais figés ici (modération).
-- data des notifications (M3-8), en snake_case. Lit le séquestre : à appeler avant escrow_release.
create or replace function wm.notification_data(p_type text, p_auction_id uuid, p_amount int default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('auction_id', a.id, 'card_id', a.card_id, 'card_title', e.user_card ->> 'snapshot_title',
      'wikipedia_title', c.wikipedia_title)
    || jsonb_strip_nulls(jsonb_build_object('amount', p_amount))
    || case when p_type = 'wishlist_listed' then jsonb_build_object('end_at', a.end_at) else '{}' end
    || jsonb_build_object('rarity', coalesce(e.user_card ->> 'snapshot_rarity', c.rarity::text))
  from public.auctions a join public.cards c on c.id = a.card_id join wm.auction_escrow e on e.auction_id = a.id
  where a.id = p_auction_id
$$;

-- Redéfinie de 1740 : même signature, même corps et même réponse qu'en 1740 (déployée, non retouchée), plus, dans data d'une notification
-- d'enchère ou de souhait qui porte sa rareté (notification_data ci-dessus), l'image et les drapeaux actuels de la carte : une image
-- masquée ou marquée sensible après la notification l'est aussi dans la cloche (lecture comme last_pack, 2420 ; carte absente du
-- catalogue : sans image).
create or replace function wm.notifications_list(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('notifications', coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'type', n.type,
      'data', n.data || case when n.card then jsonb_build_object('image_url', c.image_url, 'hide_image', coalesce(c.hide_image, false),
        'nsfw_image', coalesce(c.nsfw_image, false)) else '{}' end,
      'read', n.read, 'created_at', n.created_at) order by n.created_at desc, n.id desc), '[]'))
  from (select *, type ~ '^(auction|wishlist)_' and data ? 'rarity' card from public.notifications where user_id = p_uid
    order by created_at desc, id desc limit (select (value ->> 'notifications')::int from wm.config where key = 'list_caps')) n
  left join public.cards c on c.id = case when n.card then (n.data ->> 'card_id')::uuid end
$$;

-- La vitrine entière en une écriture (O10, M « Enregistrer la vitrine ») : p_slots = [{ position, user_card_id }], 0 à 4 entrées ; mêmes
-- refus que showcase_put, plus un emplacement ou une copie en double ; les emplacements absents sont vidés. Réponse de showcase_put.
create or replace function wm.showcase_set_all(p_uid uuid, p_slots jsonb, p_idem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_resp jsonb;
begin
  v_resp := wm.idem_claim(p_uid, p_idem);
  if v_resp is not null then
    return v_resp;
  end if;
  perform wm.actor(p_uid);
  if jsonb_typeof(p_slots) is distinct from 'array' or jsonb_array_length(p_slots) > 4
     or exists (select from jsonb_array_elements(p_slots) s where jsonb_typeof(s) <> 'object' or coalesce(s ->> 'position', '') !~ '^[0-3]$')
     or (select count(distinct s ->> 'position') from jsonb_array_elements(p_slots) s) <> jsonb_array_length(p_slots) then
    perform wm.raise_err(400, 'invalid_request', 'Emplacement de vitrine inconnu (0 à 3)');
  end if;
  -- Ids comparés en minuscules (le texte d'un uuid en base) : un id en majuscules, que z.uuid() accepte, désigne la même copie.
  if (select count(distinct lower(s ->> 'user_card_id')) from jsonb_array_elements(p_slots) s) <> jsonb_array_length(p_slots) then
    perform wm.raise_err(400, 'invalid_request', 'Cette carte est déjà dans ta vitrine');
  end if;
  perform set_config('lock_timeout', '2s', true);
  perform wm.lock_user(p_uid);
  if exists (select from jsonb_array_elements(p_slots) s
             where not exists (select from public.user_cards where id::text = lower(s ->> 'user_card_id') and user_id = p_uid)) then
    perform wm.raise_err(403, '42501', 'Vous ne possédez pas cette carte');
  end if;
  delete from public.showcase where user_id = p_uid;
  insert into public.showcase (user_id, position, user_card_id)
  select p_uid, (s ->> 'position')::int, (s ->> 'user_card_id')::uuid from jsonb_array_elements(p_slots) s;
  return wm.idem_store(p_uid, p_idem, wm.my_showcase(p_uid));
end $$;

-- Redéfinie de 2480 : même signature, même corps et même réponse qu'en 2480 (non encore déployée, livrée avec elle), plus, pour une vue
-- entière (soi, un ami, un profil public ; rien d'autre qu'une clé nulle sinon) : stats (cartes et cartes différentes, paquets ouverts,
-- batailles gagnées et jouées, ventes, échanges, enchères remportées : les métriques des succès, wm.achievement_value, et
-- user_stats.packs_opened), rank (rang au classement des victoires de la semaine, celui de leaderboard_me : nul hors classement) et
-- recent_achievements (les quatre derniers succès atteints, du plus récent, avec la catégorie qui choisit leur médaille).
-- Profil par pseudo (M4b-5) : entier pour soi, un ami ou un profil public. friendship : la ligne de la paire, quel qu'en soit le statut.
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
  return jsonb_build_object('profile', wm.profile_json(p, v_full), 'isOwn', p.id = p_uid, 'isFriend', v_friend,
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
        'description', x.description, 'category', x.category, 'unlocked_at', x.unlocked_at) order by x.unlocked_at desc, x.id)
      from (select a.id, a.title, a.description, a.category, u.unlocked_at from public.user_achievements u
        join public.achievements a on a.id = u.achievement_id
        where u.user_id = p.id order by u.unlocked_at desc, a.id limit 4) x), '[]') end);
end $$;

-- Redéfinie de 2420 : même signature, même corps et même réponse qu'en 2420 (non encore déployée, livrée avec elle), plus
-- me.subscription.started_at (« Pro depuis » de l'abonnement de /settings, nul pour une ligne d'avant 2490 sans pro_started).
-- Boutique, en-tête, /settings, « Comment ça marche ? » (G34, G46). Lecture sans actor : la route fait access_check (403) ; ici 401
-- pour un profil absent ou supprimé. subscription : la plus récente non terminale, sinon la plus récente. purchase : seulement une
-- session de p_uid (retour de Checkout, G33).
create or replace function wm.shop_state(p_uid uuid, p_session text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.profiles;
  c jsonb := (select jsonb_object_agg(key, value) from wm.config where key in ('pack_size', 'pack_period_s', 'pro_daily',
    'max_concurrent_auctions', 'battle', 'sales_detail_window', 'shop', 'maintenance', 'antisnipe'));
begin
  select * into p from public.profiles where id = p_uid;
  if not found or exists (select from wm.deleted_accounts where user_id = p_uid) then
    perform wm.raise_err(401, 'unauthorized', 'Session expirée, reconnecte-toi.');
  end if;
  return jsonb_build_object(
    'rules', jsonb_build_object('pack_size', c -> 'pack_size', 'pack_period_s', c -> 'pack_period_s',
      'pro_daily_size', c -> 'pro_daily' -> 'size', 'max_concurrent_auctions', c -> 'max_concurrent_auctions',
      'battle_quota', jsonb_build_object('free', c -> 'battle' -> 'quota_free', 'pro', c -> 'battle' -> 'quota_pro'),
      'sales_detail_days', c -> 'sales_detail_window' -> 'days', 'wb_2500', c -> 'shop' -> 'wb_2500', 'antisnipe', c -> 'antisnipe'),
    'me', jsonb_build_object('balance', p.wikibidous_balance, 'is_pro', p.is_pro, 'is_vip', p.is_vip, 'pack_cap', p.pack_cap,
      'has_customer', exists (select from wm.stripe_customers where user_id = p_uid),
      'subscription', (select jsonb_build_object('status', s.status, 'current_period_end', s.current_period_end,
          'cancel_at_period_end', s.cancel_at_period_end, 'cancel_at', s.cancel_at, 'started_at', s.started_at)
        from wm.subscriptions s where s.user_id = p_uid
        order by s.status in ('canceled', 'incomplete_expired'), s.event_created desc, s.id limit 1)),
    'purchase', (select jsonb_build_object('item', u.item, 'created_at', u.created_at)
      from wm.purchases u where u.session_id = p_session and u.user_id = p_uid),
    'maintenance', coalesce(c -> 'maintenance' = 'true'::jsonb, false),
    'nav', wm.nav_state(p_uid));
end $$;

-- Redéfinie de 2320 : même signature, même corps et même réponse qu'en 2320 (déployée, non retouchée), plus la file des messages de
-- contact (O10) : contact_open, le nombre de messages ouverts, et contact_messages, les 20 plus anciens (sujet, texte, pseudo et adresse
-- courriel de l'auteur, pour lui répondre).
-- Tableau de bord : compteurs globaux et wm.health() (D:644, G18).
create or replace function wm.staff_dashboard(p_uid uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform wm.staff_actor(p_uid);
  return jsonb_build_object(
    'open_reports', (select count(*) from public.reports r where not exists (select from wm.report_reviews v where v.report_id = r.id)),
    'image_reports', (select count(distinct card_id) from wm.card_image_reports),
    -- Masquée d'office : hide_image encore vrai et aucune décision du staff sur la carte depuis l'auto-masquage.
    'auto_hidden_cards', (select count(*) from public.cards c
      where c.hide_image and (select a.action from wm.staff_actions a where a.target_type = 'card' and a.target_id = c.id::text
        order by a.created_at desc, a.id desc limit 1) = 'image_auto_hide'),
    'active_sanctions', (select count(*) from wm.sanctions s
      where s.revoked_at is null and s.starts_at <= now() and (s.ends_at is null or s.ends_at > now())),
    'removed_cards', (select count(*) from wm.card_removals),
    'auth_pending', (select count(*) from wm.deleted_accounts where auth_done_at is null),
    'health', wm.health(),
    'stripe_disputes_open', (select count(*) from wm.stripe_disputes where status not in ('won', 'lost', 'warning_closed', 'prevented')),
    'stripe_disputes', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'amount', d.amount, 'currency', d.currency, 'reason', d.reason,
        'status', d.status, 'created_at', d.created_at) order by d.created_at desc, d.id)
      from (select * from wm.stripe_disputes where status not in ('won', 'lost', 'warning_closed', 'prevented')
        order by created_at desc, id limit 20) d), '[]'),
    'stripe_pending', (select count(*) from wm.deleted_accounts where stripe_pending),
    'stripe_pending_users', coalesce((select jsonb_agg(jsonb_build_object('user_id', d.user_id, 'username', p.username,
        'deleted_at', d.deleted_at) order by d.deleted_at, d.user_id)
      from (select * from wm.deleted_accounts where stripe_pending order by deleted_at, user_id
        limit coalesce((select (value ->> 'page')::int from wm.config where key = 'admin'), 50)) d
      join public.profiles p on p.id = d.user_id), '[]'),
    -- Achat enregistré après la suppression du compte (created_at = insertion par le webhook : un paiement d'avant la suppression dont
    -- le webhook arrive après compte aussi, son crédit est inerte) ; le compte et les 20 plus récents.
    'purchases_on_deleted', (select count(*) from wm.purchases u join wm.deleted_accounts d on d.user_id = u.user_id
      where u.created_at >= d.deleted_at),
    'purchases_on_deleted_list', coalesce((select jsonb_agg(jsonb_build_object('session_id', u.session_id, 'user_id', u.user_id,
        'item', u.item, 'amount', u.amount, 'currency', u.currency, 'created_at', u.created_at) order by u.created_at desc, u.session_id)
      from (select u.* from wm.purchases u join wm.deleted_accounts d on d.user_id = u.user_id where u.created_at >= d.deleted_at
        order by u.created_at desc, u.session_id limit 20) u), '[]'),
    'contact_open', (select count(*) from wm.contact_messages where done_at is null),
    'contact_messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'subject', m.subject, 'body', m.body,
        'created_at', m.created_at, 'user_id', m.user_id, 'username', p.username, 'email', a.email) order by m.created_at, m.id)
      from (select * from wm.contact_messages where done_at is null order by created_at, id limit 20) m
      join public.profiles p on p.id = m.user_id left join auth.users a on a.id = m.user_id), '[]'));
end $$;

-- Redéfinie de 2480 : même signature, même corps et même réponse qu'en 2480 (non encore déployée, livrée avec elle), plus
-- contact_messages et rate_events : messages de contact et demandes gardés par une pierre tombale (deleted_account). En-tête : 2320.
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
    -- Statistiques de guilde gardées par une pierre tombale (2480). Requête à part, comme quest_tz (seuil JIT) ; une ligne par joueur.
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', 'guild_member_scores')
    from wm.deleted_accounts d where exists (select from wm.guild_member_scores s where s.user_id = d.user_id)
    union all
    -- Messages de contact et demandes comptées gardés par une pierre tombale (2490). Requête à part, comme quest_tz (seuil JIT).
    select jsonb_build_object('check', 'deleted_account', 'user_id', d.user_id, 'problem', k.problem)
    from wm.deleted_accounts d
    join (select user_id, 'contact_messages' problem from wm.contact_messages union select user_id, 'rate_events' from wm.rate_events) k
      using (user_id)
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

-- Redéfinie de 2480 : même signature, même corps et même réponse qu'en 2480 (non encore déployée, livrée avec elle), plus
-- subscriptions.started_at, contact_messages (ses messages au staff), rate_events (ses demandes comptées) et ses deux dates de visite de
-- la Collection (2410) dans account : droit d'accès.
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
        'is_public', p.is_public, 'created_at', p.created_at, 'last_seen_at', p.last_seen_at,
        'collection_seen_at', p.collection_seen_at, 'collection_seen_prev_at', p.collection_seen_prev_at, 'is_pro', p.is_pro, 'is_vip', p.is_vip,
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
        where i.user_id = p_uid), '[]'),
      'scores', coalesce((select jsonb_agg(to_jsonb(s) order by s.week_start, s.guild_id) from wm.guild_member_scores s
        where s.user_id = p_uid), '[]')),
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
        'latest_invoice_status', s.latest_invoice_status, 'updated_at', s.updated_at, 'started_at', s.started_at) order by s.updated_at, s.id)
      from wm.subscriptions s where s.user_id = p_uid), '[]'),
    'purchases', coalesce((select jsonb_agg(jsonb_build_object('session_id', u.session_id, 'item', u.item, 'amount', u.amount,
        'currency', u.currency, 'consent', u.consent, 'wb', u.wb, 'created_at', u.created_at) order by u.created_at, u.session_id)
      from wm.purchases u where u.user_id = p_uid), '[]'),
    'last_pack', (select to_jsonb(l) from wm.pack_log l where l.user_id = p_uid),
    'quests', coalesce((select jsonb_agg(to_jsonb(q) order by q.day, q.quest_id) from wm.quest_progress q where q.user_id = p_uid), '[]'),
    'contact_messages', coalesce((select jsonb_agg(jsonb_build_object('subject', m.subject, 'body', m.body, 'created_at', m.created_at,
        'done_at', m.done_at) order by m.created_at, m.id) from wm.contact_messages m where m.user_id = p_uid), '[]'),
    'rate_events', coalesce((select jsonb_agg(to_jsonb(r) - 'user_id' order by r.at, r.kind) from wm.rate_events r where r.user_id = p_uid), '[]'));
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
