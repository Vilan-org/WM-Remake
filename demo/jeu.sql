-- Jeu de démo : 12 comptes « Demo_… » qui vivent tout seuls sur la démo. Hors des migrations : jamais livré avec un deploy-*.sql.
-- À coller dans le SQL Editor (rejouable). Il crée les objets et pose le job, sans rien remplir : une requête du tableau de bord s'arrête à
-- 60 s. Le premier passage du job (dix minutes au plus) remplit ; les suivants complètent ce qui manque, donc entretiennent et réparent.
-- Regarder : select * from wm_demo.runs order by id desc limit 5; Suspendre pendant une présentation : select cron.alter_job((select jobid
-- from cron.job where jobname = 'wm-demo'), active := false); Reprendre, ce que recoller ce fichier ne fait pas : select cron.alter_job((select
-- jobid from cron.job where jobname = 'wm-demo'), active := true); Tout retirer : demo/retrait.sql.
-- Pendant une présentation, ne pas renommer un compte du jeu ni lui créer une guilde : pseudo, bio, visibilité et guilde neuve restent. Pour
-- réparer : demo/retrait.sql, puis ce fichier, qui rend la nouvelle adresse.
-- Règle : rien ne touche un compte absent de wm_demo.players, et tout passe par les fonctions wm.* du jeu. Compatible pg-safeupdate.

create schema if not exists wm_demo;
revoke all on schema wm_demo from public;

-- Seuls comptes que le jeu fait agir. ord 1 : Demo_Phare, le compte présenté.
create table if not exists wm_demo.players (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  ord int not null unique
);

-- Un passage par ligne : comptes d'objets à la fin, étapes en erreur (étape, code, message). ended_at nul : passage coupé.
create table if not exists wm_demo.runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  objects jsonb,
  errors jsonb not null default '[]'
);

create or replace view wm_demo.names as
  select ord::int, name, balance from unnest(
    array['Demo_Phare', 'Demo_Brume', 'Demo_Cobalt', 'Demo_Dune', 'Demo_Ecume', 'Demo_Fougere', 'Demo_Granit', 'Demo_Houle', 'Demo_Iris',
      'Demo_Jade', 'Demo_Lichen', 'Demo_Nuage'],
    array[4250, 1820, 3140, 960, 2675, 5410, 1385, 3890, 2240, 740, 4615, 1990]) with ordinality n (name, balance, ord);

-- Comptes que le passage fait agir : tous, sauf le compte présenté tant que quelqu'un s'en sert (vu depuis moins de 30 min) et un compte
-- sanctionné, que wm.actor refuse (même condition ; un avertissement ne bloque rien).
create or replace view wm_demo.actors as
  select d.user_id, d.ord from wm_demo.players d join public.profiles p on p.id = d.user_id
  where (d.ord > 1 or coalesce(p.last_seen_at, '-infinity') < now() - interval '30 minutes')
    and not exists (select from wm.sanctions s where s.user_id = d.user_id and s.kind in ('restriction', 'suspension', 'ban') and s.revoked_at is null
      and s.starts_at <= now() and (s.ends_at is null or s.ends_at > now()));

-- Copies qu'un compte de démo peut céder : ni brillantes, ni en vitrine, ni promises dans un échange en attente.
create or replace view wm_demo.spare as
  select uc.id, uc.user_id, uc.card_id, uc.snapshot_rarity rarity, d.ord from public.user_cards uc join wm_demo.players d using (user_id)
  where not uc.is_shiny and not exists (select from public.showcase s where s.user_card_id = uc.id) and not wm.card_locked(uc.user_id, uc.card_id);

-- Adresse d'un compte, connue avant sa création ; un rang s'ajoute après un retrait, dont la pierre tombale garde l'ancienne.
create or replace function wm_demo.email(p_ord int) returns text language sql stable set search_path = '' as $$
  select coalesce((select u.email from wm_demo.players d join auth.users u on u.id = d.user_id where d.ord = p_ord),
    (select lower(n.name) || (select coalesce(nullif(count(*), 0)::text, '') from auth.users u
        where u.email ~ ('^' || lower(n.name) || '[0-9]*@demo\.invalid$')) || '@demo.invalid' from wm_demo.names n where n.ord = p_ord))
$$;

-- Étapes. Chacune fait la prochaine chose qui manque, par un seul appel wm.* (les verrous d'une seule requête de joueur), et rend vrai ;
-- faux quand il ne manque rien. wm_demo.seed() les rappelle, une transaction par appel.

-- Un compte neuf : solde, cartes, bio, paquets ouverts. Plusieurs appels, sur un compte que personne ne voit avant la validation.
create or replace function wm_demo.account() returns boolean language plpgsql set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  n wm_demo.names;
begin
  -- Compte supprimé depuis le jeu : sa place est rendue.
  delete from wm_demo.players d where exists (select from wm.deleted_accounts x where x.user_id = d.user_id);
  select * into n from wm_demo.names x where not exists (select from wm_demo.players d where d.ord = x.ord) order by x.ord limit 1;
  if not found then
    return false;
  end if;
  -- Écriture directe : aucune fonction du jeu ne crée un compte, GoTrue s'en charge. Les quatre jetons valent '' (nuls, GoTrue échoue).
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', wm_demo.email(n.ord), now(), now(), now(),
    '{"provider": "email", "providers": ["email"]}', jsonb_build_object('username', n.name, 'age_confirmed', true, 'terms_version', 'demo'),
    '', '', '', '');
  insert into wm_demo.players values (v_id, n.ord);
  perform wm.wallet_apply(v_id, n.balance, 'demo', 'demo:start');
  -- Cartes du catalogue tirable, une image d'abord, puis une banque de quiz ; quelques communes en double. La première légendaire du
  -- compte présenté est brillante.
  perform wm.grant_copy(v_id, k.id, n.ord = 1 and q.rarity = 'L' and k.rn = 1)
  from (values ('L'::public.rarity, 5, 1), ('UR', 10, 3), ('SR', 24, 10), ('R', 30, 16), ('PC', 32, 18), ('C', 32, 20)) q (rarity, first, others)
  cross join lateral (
    select c.id, row_number() over () rn from wm.draw_pool d join public.cards c on c.id = d.card_id
    left join wm.card_quizzes b on b.card_id = c.id and b.source = 'llm'
    where d.rarity = q.rarity
    order by c.image_url is not null and not c.hide_image and not c.nsfw_image desc, b.card_id is not null desc, random()
    limit case when n.ord = 1 then q.first else ceil(q.others * (1 + n.ord % 4 * 0.2)) end) k
  cross join lateral generate_series(1, case when q.rarity = 'C' and k.rn <= 4 then 2 else 1 end);
  perform wm.profile_update(v_id, n.name, 'Compte de démonstration.', true);
  -- Paquets ouverts : comptés sans carte (elles sont données ci-dessus), sauf le dernier, tiré pour de vrai et montré par /pulls.
  perform wm.draw_cards(v_id, case when g = 1 then 5 else 0 end, '{C}')
  from generate_series((select count(*) from public.user_cards where user_id = v_id) / 5, 1, -1) g;
  return true;
end $$;

-- Vitrine (les quatre plus belles, avec image d'abord), puis avatar tiré de la vitrine.
create or replace function wm_demo.profile() returns boolean language plpgsql set search_path = '' as $$
declare r record;
begin
  select a.user_id into r from wm_demo.actors a where (select count(*) from public.showcase s where s.user_id = a.user_id) < 4 limit 1;
  if found then
    perform wm.showcase_set_all(r.user_id, (select jsonb_agg(jsonb_build_object('position', rn - 1, 'user_card_id', id)) from (
      select id, row_number() over (order by img desc, is_shiny desc, snapshot_rarity desc, id) rn from (
        select distinct on (uc.card_id) uc.id, uc.is_shiny, uc.snapshot_rarity, c.image_url is not null and not c.hide_image and not c.nsfw_image img
        from public.user_cards uc join public.cards c on c.id = uc.card_id where uc.user_id = r.user_id order by uc.card_id, uc.is_shiny desc, uc.id
      ) x) y where rn <= 4));
    return true;
  end if;
  select a.user_id, p.username, s.user_card_id into r
  from wm_demo.actors a join public.profiles p on p.id = a.user_id join public.showcase s on s.user_id = a.user_id
  join public.user_cards uc on uc.id = s.user_card_id join public.cards c on c.id = uc.card_id
  where p.avatar_url is null and c.image_url is not null and not c.hide_image and not c.nsfw_image
  order by s.position limit 1;
  if found then
    perform wm.profile_update(r.user_id, r.username, null, null, r.user_card_id, true);
  end if;
  return found;
end $$;

-- Tous amis entre eux ; la demande de Demo_Nuage (12) au compte présenté reste à accepter, et repart si elle l'a été.
create or replace function wm_demo.friendship() returns boolean language plpgsql set search_path = '' as $$
declare r record;
begin
  select f.id, f.addressee_id, f.status into r from public.friendships f
  join wm_demo.players a on a.user_id = f.requester_id join wm_demo.actors b on b.user_id = f.addressee_id
  where (f.status = 'accepted') = (a.ord = 12 and b.ord = 1) limit 1;
  if found and r.status = 'accepted' then
    perform wm.friend_remove(r.addressee_id, r.id);
    return true;
  elsif found then
    perform wm.friend_action(r.addressee_id, r.id, 'accept');
    return true;
  end if;
  select a.user_id a, b.user_id b into r from wm_demo.actors a join wm_demo.players b on a.ord > b.ord
  where not exists (select from public.friendships f where least(f.requester_id, f.addressee_id) = least(a.user_id, b.user_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(a.user_id, b.user_id))
  order by a.ord, b.ord limit 1;
  if found then
    perform wm.friend_request(r.a, r.b);
  end if;
  return found;
end $$;

-- Deux guildes de six (ord 1 à 6, 7 à 12), complétées si un membre manque.
create or replace function wm_demo.guild() returns boolean language plpgsql set search_path = '' as $$
declare
  g record;
  u uuid;
begin
  for j in 0 .. 1 loop
    select x.id, x.leader_id into g from public.guilds x join public.guild_members m on m.guild_id = x.id
    join wm_demo.players d on d.user_id = m.user_id where (d.ord - 1) / 6 = j group by x.id order by count(*) desc, x.id limit 1;
    if not found then
      select user_id into u from wm_demo.actors where ord = 1 + 6 * j;
      continue when not found;
      perform wm.guild_create(u, (array['Les Encyclopédistes', 'Le Cabinet des cartes'])[j + 1],
        'Guilde de démonstration : entraide, échanges et batailles.');
      return true;
    end if;
    select a.user_id into u from wm_demo.actors a where (a.ord - 1) / 6 = j
      and not exists (select from public.guild_members m where m.user_id = a.user_id) order by a.ord limit 1;
    continue when not found;
    if exists (select from wm.guild_invites where guild_id = g.id and user_id = u) then
      perform wm.guild_join(u, g.id);
      return true;
    elsif exists (select from wm_demo.actors where user_id = g.leader_id) then
      perform wm.guild_invite(g.leader_id, u);
      return true;
    end if;
  end loop;
  return false;
end $$;

-- Chat de guilde : la conversation d'abord, puis une réplique par jour, pour qu'il ne vieillisse pas ; muet dès qu'un vrai joueur est membre, ou
-- quand un compte y est seul.
-- Premier nombre : rang du membre dans sa guilde ; s'il ne peut pas parler, le suivant dit la réplique, sinon la conversation s'arrêterait là.
create or replace function wm_demo.guild_chat() returns boolean language plpgsql set search_path = '' as $$
declare
  v_lines constant jsonb := '[
    [2, "Bonjour tout le monde ! La semaine commence bien ?"],
    [4, "Très bien, une ultra rare dans mon premier paquet. Je n''y croyais plus."],
    [1, "Félicitations ! Tu la gardes ou tu la vends ?"],
    [4, "Je la garde, elle va droit dans ma vitrine."],
    [3, "Il me manque une seule carte pour finir ma série. Mon vœu est sur la page de la guilde, si quelqu''un l''a en double."],
    [5, "Je regarde mes doubles ce soir."],
    [6, "On est à combien de points cette semaine ?"],
    [1, "Assez pour rester devant, si chacun gagne encore une bataille."],
    [6, "Compte sur moi."],
    [2, "Qui veut s''entraîner ? Je cherche un adversaire pas trop fort."],
    [5, "Moi ! Mais je te préviens, j''ai révisé."],
    [3, "Et moi je surveille le marché : il y a de belles cartes qui partent pour presque rien."]]';
  r record;
begin
  select a.user_id, l ->> 1 line into r
  from (select m.guild_id from public.guild_members m join wm_demo.players d on d.user_id = m.user_id group by 1 having count(*) > 1) g
  cross join lateral (select count(*)::int n, max(created_at) last from public.guild_chat_messages c where c.guild_id = g.guild_id) c
  cross join lateral (select v_lines -> (c.n % jsonb_array_length(v_lines)) l) x
  cross join lateral (select a.user_id from wm_demo.actors a join public.guild_members m on m.user_id = a.user_id and m.guild_id = g.guild_id
    order by (a.ord - (l ->> 0)::int + 6) % 6 limit 1) a
  where (c.n < jsonb_array_length(v_lines) or c.last < now() - interval '1 day') and not exists (select from public.guild_members x
    where x.guild_id = g.guild_id and x.user_id not in (select user_id from wm_demo.players)) limit 1;
  if found then
    perform wm.guild_chat_send(r.user_id, r.line);
  end if;
  return found;
end $$;

-- Un vœu ouvert par membre, pour une carte qu'un autre membre peut donner ; ceux des membres 2 et 3 visent les cartes du compte présenté.
create or replace function wm_demo.guild_wish() returns boolean language plpgsql set search_path = '' as $$
declare r record;
begin
  select a.user_id, s.card_id into r from wm_demo.actors a
  join public.guild_members m on m.user_id = a.user_id
  join public.guild_members o on o.guild_id = m.guild_id and o.user_id <> m.user_id
  join wm_demo.spare s on s.user_id = o.user_id
  where not exists (select from public.guild_wishlists w where w.user_id = a.user_id and w.fulfilled_at is null)
    and not exists (select from public.user_cards uc where uc.user_id = a.user_id and uc.card_id = s.card_id)
  order by (s.ord = 1) = (a.ord in (2, 3)) desc, s.rarity between 'PC' and 'SR' desc, random() limit 1;
  if found then
    perform wm.guild_wish_set(r.user_id, r.card_id);
  end if;
  return found;
end $$;

-- Deux dons par guilde et par jour, jamais du compte présenté.
create or replace function wm_demo.guild_gift() returns boolean language plpgsql set search_path = '' as $$
declare r record;
begin
  select a.user_id, w.id wish, s.id copy into r from public.guild_wishlists w
  join wm_demo.players d on d.user_id = w.user_id
  join public.guild_members m on m.guild_id = w.guild_id and m.user_id <> w.user_id
  join wm_demo.actors a on a.user_id = m.user_id and a.ord > 1
  join wm_demo.spare s on s.user_id = a.user_id and s.card_id = w.card_id
  where w.fulfilled_at is null
    and not exists (select from public.guild_donations g where g.recipient_id = w.user_id and g.created_at > now() - interval '1 day')
    and (select count(*) from public.guild_donations g where g.guild_id = w.guild_id and g.created_at > now() - interval '1 day') < 2
  order by random() limit 1;
  if found then
    perform wm.guild_donate(r.user_id, r.wish, r.copy);
  end if;
  return found;
end $$;

-- Conversations du compte présenté avec quatre amis (ord 2 à 5) : la réplique suivante de chacune, puis un mot par jour, à tour de rôle entre
-- ceux qui peuvent écrire.
create or replace function wm_demo.message() returns boolean language plpgsql set search_path = '' as $$
declare
  -- [ami, au compte présenté de parler, texte]
  v_lines constant jsonb := '[
    [2, false, "Salut ! J''ai vu ta vitrine, elle est superbe."],
    [2, true, "Merci ! J''ai mis du temps à la remplir."],
    [2, false, "Tu accepterais d''échanger une super rare ? Je t''ai envoyé une offre."],
    [2, true, "Je regarde ça ce soir, promis."],
    [2, false, "Pas de souci, elle reste ouverte une semaine."],
    [3, true, "Bien joué pour la bataille, je n''avais aucune chance sur la dernière question."],
    [3, false, "Merci ! J''ai hésité jusqu''au bout, moi aussi."],
    [3, true, "On remet ça ?"],
    [3, false, "Quand tu veux. En attendant, je révise mes cartes de géographie."],
    [4, false, "Tu mises encore sur la légendaire du marché ?"],
    [4, true, "Oui, mais je garde de quoi finir la semaine."],
    [4, false, "Attends la dernière minute, c''est là que tout se joue."],
    [4, true, "Toi, tu vas encore me surenchérir..."],
    [4, false, "Moi ? Jamais. Enfin, peut-être."],
    [5, false, "Un petit défi pour se réveiller ?"],
    [5, true, "Avec plaisir, je prépare mes trois cartes."]]';
  v_daily constant text[] := array['Tu as vu les ventes du jour ? Il y a de quoi se faire plaisir.', 'Je viens d''ouvrir deux paquets : que des communes. Et toi ?',
    'Encore une bataille gagnée et notre guilde prend le large !', 'On se retrouve sur le marché ce soir ?', 'J''ai enfin gagné une bataille sans me tromper une seule fois.',
    'Il me manque toujours une légendaire. Si tu en vois passer une, pense à moi.', 'Tu me conseilles quoi pour ma vitrine ?'];
  r record;
begin
  select case when l.mine then d.user_id else a.user_id end me, case when l.mine then a.user_id else d.user_id end peer, l.line into r
  from wm_demo.actors a join wm_demo.actors d on d.ord = 1
  join lateral (select (x ->> 1)::boolean mine, x ->> 2 line, row_number() over (order by o) n from jsonb_array_elements(v_lines) with ordinality e (x, o)
    where (x ->> 0)::int = a.ord) l on l.n = 1 + (select count(*) from public.chat_messages c
      where (c.sender_id, c.recipient_id) in ((a.user_id, d.user_id), (d.user_id, a.user_id)))
  order by a.ord desc limit 1;
  if not found then
    select a.user_id me, d.user_id peer, v_daily[1 + c.n % cardinality(v_daily)] line into r from wm_demo.actors d
    cross join lateral (select count(*)::int n, max(m.created_at) last from public.chat_messages m
      where (m.sender_id = d.user_id and m.recipient_id in (select user_id from wm_demo.players))
        or (m.recipient_id = d.user_id and m.sender_id in (select user_id from wm_demo.players))) c
    cross join lateral (select user_id from wm_demo.actors where ord between 2 and 5 order by (ord + 2 - c.n % 4) % 4 limit 1) a
    where d.ord = 1 and c.last < now() - interval '1 day';
    if not found then
      return false;
    end if;
  end if;
  -- Écriture directe : la suite d'une conversation vient quand le reste est lu. Le site marque lu par un PATCH sous RLS, sans fonction wm.*.
  update public.chat_messages set read = true where not read and (sender_id, recipient_id) in ((r.me, r.peer), (r.peer, r.me));
  if not found then
    perform wm.chat_send(r.me, r.peer, r.line);
  end if;
  return true;
end $$;

-- Échanges du compte présenté : deux reçus (2, 4) et deux envoyés (3, 5) en attente, conclus la veille de leur échéance ; trois conclus et un
-- refusé d'emblée (6 à 9).
create or replace function wm_demo.trade() returns boolean language plpgsql set search_path = '' as $$
declare
  r record;
  v_items jsonb;
begin
  select t.id, t.recipient_id, greatest(a.ord, b.ord) ord into r from public.trades t
  join wm_demo.players a on a.user_id = t.initiator_id join wm_demo.actors b on b.user_id = t.recipient_id
  where t.status = 'pending' and t.expires_at > now() and 1 in (a.ord, b.ord)
    and (greatest(a.ord, b.ord) between 6 and 9 or t.expires_at < now() + interval '1 day') limit 1;
  if found then
    begin
      perform wm.trade_action(r.recipient_id, r.id, case when r.ord = 9 then 'decline' else 'accept' end);
    exception when sqlstate 'P0001' then
      -- Solde ou carte qui manque : refusé, sinon il arrêterait l'étape à chaque passage jusqu'à son échéance.
      perform wm.trade_action(r.recipient_id, r.id, 'decline');
    end;
    return true;
  end if;
  select d.user_id me, a.user_id peer, a.ord into r from wm_demo.actors a join wm_demo.players d on d.ord = 1
  where a.ord between 2 and 9 and (a.ord % 2 = 0 or exists (select from wm_demo.actors where ord = 1)) and wm.are_friends(a.user_id, d.user_id)
    and not exists (select from public.trades t where (t.initiator_id, t.recipient_id) in ((a.user_id, d.user_id), (d.user_id, a.user_id))
      and (t.status = 'pending' and t.expires_at > now() or a.ord > 5 and t.status in ('accepted', 'declined')))
  order by a.ord desc limit 1;
  if not found then
    return false;
  end if;
  -- Une carte de même rareté de chaque côté, et un appoint en wikibidous de qui propose.
  select jsonb_agg(jsonb_build_object('user_card_id', x.id, 'card_id', x.card_id, 'offered_by', x.user_id)) into v_items from (
    select distinct on (s.user_id) s.* from wm_demo.spare s where s.user_id in (r.me, r.peer)
    order by s.user_id, s.rarity = (case when r.ord in (2, 5, 8) then 'SR' else 'R' end)::public.rarity desc, random()) x;
  perform wm.create_trade(case when r.ord % 2 = 0 then r.peer else r.me end, case when r.ord % 2 = 0 then r.me else r.peer end, v_items,
    least(10 * (r.ord % 4), (select wikibidous_balance from public.profiles where id = case when r.ord % 2 = 0 then r.peer else r.me end)));
  return true;
end $$;

-- Vérification humaine des comptes du jeu (12 h, retirée par dix mises en une minute).
create or replace function wm_demo.human() returns boolean language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select a.user_id into u from wm_demo.actors a join wm.user_state s using (user_id)
  where coalesce(s.human_verified_until, '-infinity') < now() + interval '1 hour' limit 1;
  if found then
    perform wm.set_human_verified(u);
  end if;
  return found;
end $$;

-- Un paquet pour un compte tombé sous 60 cartes, vendues ou données à de vrais joueurs.
create or replace function wm_demo.pack() returns boolean language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select a.user_id into u from wm_demo.actors a where (select count(*) from public.user_cards uc where uc.user_id = a.user_id) < 60 limit 1;
  if found then
    perform wm.lock_user(u);
    perform wm.draw_cards(u, 5);
  end if;
  return found;
end $$;

-- 24 ventes qui tiendront encore au passage suivant : celles qui finissent d'ici là sont remplacées d'avance. Quatre au plus par compte, deux
-- au moins au compte présenté ; vend d'abord qui a le plus de cartes. Toutes les raretés à chances égales, à un prix d'usage.
create or replace function wm_demo.sale() returns boolean language plpgsql set search_path = '' as $$
declare
  u uuid;
  k record;
begin
  if (select count(*) from public.auctions a join wm_demo.players d on d.user_id = a.seller_id
      where a.status = 'active' and a.end_at > now() + interval '11 minutes') >= 24 then
    return false;
  end if;
  select a.user_id into u from wm_demo.actors a join wm.user_state s using (user_id)
  cross join lateral (select count(*) n from public.auctions x where x.seller_id = a.user_id and x.status = 'active') v
  where s.human_verified_until > now() and v.n < 4
  order by a.ord = 1 and v.n < 2 desc, (select count(*) from public.user_cards uc where uc.user_id = a.user_id) desc limit 1;
  select s.id, s.rarity into k from wm_demo.spare s where s.user_id = u order by md5(s.rarity::text || now()), random() limit 1;
  if not found then
    return false;
  end if;
  perform wm.create_auction(u, k.id,
    ceil(case k.rarity when 'C' then 2 when 'PC' then 5 when 'R' then 15 when 'SR' then 60 when 'UR' then 250 else 900 end
      * (array[0.8, 1, 1.2, 1.5])[1 + floor(random() * 4)::int])::int,
    (array[60, 180, 360, 720, 1440])[1 + floor(random() * 5)::int]);
  return true;
end $$;

-- Mises entre comptes du jeu, sur leurs ventes seulement. Chaque vente a son succès (tiré de son id) : ses mises viennent peu à peu, de zéro à
-- huit. Le compte présenté passe d'abord, tant qu'il ne mise pas sur trois ventes.
create or replace function wm_demo.bid() returns boolean language plpgsql set search_path = '' as $$
declare
  r record;
  a public.auctions;
begin
  select x.id, b.user_id into r from public.auctions x join wm_demo.players d on d.user_id = x.seller_id
  join wm.auction_escrow e on e.auction_id = x.id
  cross join lateral (select c.user_id, c.ord = 1 and (select count(distinct y.id) from public.auctions y join public.auction_bids z on z.auction_id = y.id
      where y.status = 'active' and z.bidder_id = c.user_id) < 3 first
    from wm_demo.actors c join public.profiles p on p.id = c.user_id join wm.user_state s on s.user_id = c.user_id
    where c.user_id <> x.seller_id and c.user_id is distinct from x.current_bidder_id and s.human_verified_until > now()
      and p.wikibidous_balance > 2 * wm.min_next_bid(x)) b
  where x.status = 'active' and x.end_at > now() + interval '1 minute'
    and (x.current_bidder_id is null or x.current_bidder_id in (select user_id from wm_demo.players))
    and x.bids_count < floor((hashtext(x.id::text) & 127) / 128.0
      * (4 + 5 * least(1, 10 * floor(extract(epoch from now() - x.created_at) / 600) / e.duration_minutes)))
  order by b.first desc, random() limit 1;
  if not found then
    return false;
  end if;
  -- L'enchère d'abord, comme wm.place_bid, puis le meneur relu : un vrai joueur passé en tête entre-temps n'est jamais surenchéri.
  select * into a from public.auctions where id = r.id for update;
  if a.current_bidder_id is null or a.current_bidder_id in (select user_id from wm_demo.players) then
    perform wm.place_bid(r.user_id, a.id, (wm.min_next_bid(a) * (1 + random() * 0.1))::int);
  end if;
  return true;
end $$;

-- Batailles, un coup par appel. Le compte présenté : six terminées, puis une en cours, qui attend ses réponses au troisième tour, et un défi
-- reçu ; après 23 h sans coup elle se finit seule, et le défi reçu, valable 24 h, prend sa place. Les autres : de plus en plus de batailles au
-- fil de la semaine, pour les classements. Un défi entre comptes qui ne sont plus amis est refusé : accepté, il arrêterait l'étape à chaque
-- passage jusqu'à son échéance.
create or replace function wm_demo.battle() returns boolean language plpgsql set search_path = '' as $$
declare
  r record;
  v_me uuid := (select user_id from wm_demo.players where ord = 1);
  v_done int := (select count(*) from public.battles where status = 'completed' and v_me in (challenger_id, opponent_id));
begin
  select b.id, b.status, b.game_state g, m.id mover, friends into r from public.battles b
  join wm_demo.players x on x.user_id = b.challenger_id join wm_demo.players y on y.user_id = b.opponent_id
  cross join lateral (select case when b.status = 'pending' then b.opponent_id
    when b.status = 'deck_selection' then case when b.game_state -> 'players' ? b.challenger_id::text then b.opponent_id else b.challenger_id end
    else coalesce(b.game_state #>> '{pendingAttack,defenderId}', b.game_state ->> 'currentTurnUserId')::uuid end id) m
  cross join wm.are_friends(b.challenger_id, b.opponent_id) friends
  join wm_demo.actors a on a.user_id = m.id
  where b.status in ('pending', 'deck_selection', 'active') and wm.battle_read_status(b) <> 'cancelled' and (a.ord > 1 or case
    when b.status = 'pending' then not friends or not exists (select from public.battles o where o.status in ('deck_selection', 'active')
      and v_me in (o.challenger_id, o.opponent_id))
    else v_done < 6 or coalesce((b.game_state ->> 'turnNumber')::int, 1) <> 3 or b.updated_at < now() - interval '23 hours'
      or (select count(*) from wm.battle_secrets s where s.battle_id = b.id and s.answered_at is null) in (1, 2) end)
  order by b.created_at limit 1;
  if found then
    perform wm.battle_action(r.mover, r.id, case when r.status = 'pending' and r.friends then 'accept' when r.status = 'pending' then 'decline'
        when r.status = 'deck_selection' then 'submit_deck' when r.g ->> 'phase' = 'quiz' then 'submit_single_answer' else 'submit_attack' end,
      case when r.status = 'pending' then '{}'
        -- Trois cartes différentes, celles qui ont une vraie banque de quiz d'abord, puis les plus fortes.
        when r.status = 'deck_selection' then jsonb_build_object('card_ids', (select jsonb_agg(id) from (
          select k.id from (select distinct on (uc.card_id) uc.id, uc.card_id, uc.snapshot_def from public.user_cards uc
            where uc.user_id = r.mover order by uc.card_id, uc.snapshot_def desc) k
          left join wm.card_quizzes q on q.card_id = k.card_id and q.source = 'llm'
          order by q.card_id is not null desc, k.snapshot_def * random() desc limit 3) z))
        -- Bonne réponse trois fois sur quatre pour le compte présenté, un peu moins pour les autres.
        when r.g ->> 'phase' = 'quiz' then (select jsonb_build_object('questionId', s.question_id,
            'answerId', case when random() < case when r.mover = v_me then 0.7 else 0.5 end then s.correct_option_id else q #>> '{options,0,id}' end)
          from wm.battle_secrets s join jsonb_array_elements(r.g #> '{pendingAttack,questions}') q on q ->> 'id' = s.question_id::text
          where s.battle_id = r.id and s.answered_at is null limit 1)
        else jsonb_build_object('attack_card_id', (select c from jsonb_array_elements_text(r.g #> array['players', r.mover::text, 'cardIds']) c
          where not r.g #> array['players', r.mover::text, 'usedCardIds'] ? c limit 1)) end);
    return true;
  end if;
  select a.user_id a, b.user_id b into r from wm_demo.actors a join wm_demo.players b on a.ord > 1 and a.user_id <> b.user_id
  where case when b.ord = 1 then not exists (select from public.battles x join wm_demo.players d on d.user_id = x.challenger_id
      where x.opponent_id = b.user_id and wm.battle_read_status(x) = 'pending')
    else (select count(*) from public.battles x join wm_demo.players c on c.user_id = x.challenger_id join wm_demo.players d on d.user_id = x.opponent_id
      where c.ord > 1 and d.ord > 1 and x.updated_at >= wm.week_start(now())) < 8 + 2 * extract(day from now() - wm.week_start(now())) end
    and wm.are_friends(a.user_id, b.user_id)
    and not exists (select from public.battles x where least(x.challenger_id, x.opponent_id) = least(a.user_id, b.user_id)
      and greatest(x.challenger_id, x.opponent_id) = greatest(a.user_id, b.user_id) and x.status in ('pending', 'deck_selection', 'active'))
    and (select (q ->> 'used')::int < (q ->> 'limit')::int from wm.battle_quota(a.user_id, 'UTC') q)
  order by b.ord = 1 desc, random() limit 1;
  if found then
    perform wm.battle_create(r.a, r.b, 'UTC');
  end if;
  return found;
end $$;

-- Succès vérifiés chaque heure, et réclamés ; le compte présenté en garde quatre à réclamer.
create or replace function wm_demo.achievement() returns boolean language plpgsql set search_path = '' as $$
declare r record;
begin
  select a.user_id into r from wm_demo.actors a join wm.user_state s using (user_id)
  where coalesce(s.achievements_checked_at, '-infinity') < now() - interval '1 hour' limit 1;
  if found then
    perform wm.achievements_check(r.user_id);
    return true;
  end if;
  select x.user_id, x.achievement_id into r from public.user_achievements x join wm_demo.actors a using (user_id)
  join public.achievements t on t.id = x.achievement_id
  where x.claimed_at is null
    and (a.ord > 1 or (select count(*) from public.user_achievements y where y.user_id = x.user_id and y.claimed_at is null) > 4)
  order by t.sort_order limit 1;
  if found then
    perform wm.achievements_claim(r.user_id, r.achievement_id);
  end if;
  return found;
end $$;

-- Présence : deux tiers des comptes en ligne, à tour de rôle selon l'heure. Jamais le compte présenté : sa date dit qui s'en sert.
create or replace function wm_demo.presence() returns boolean language plpgsql set search_path = '' as $$
declare u uuid;
begin
  select a.user_id into u from wm_demo.actors a join public.profiles p on p.id = a.user_id
  where a.ord > 1 and a.ord % 3 <> extract(hour from now())::int % 3 and coalesce(p.last_seen_at, '-infinity') < now() - interval '5 minutes' limit 1;
  if found then
    perform wm.access_seen(u);
  end if;
  return found;
end $$;

-- Un passage : premier remplissage, entretien et remise en état. Sans clause SET : une procédure qui en porte une ne peut pas valider
-- (documentation de PostgreSQL, CREATE PROCEDURE) ; les noms y sont donc qualifiés.
-- Un commit après chaque appel : d'un seul tenant, les verrous s'accumulent sans ordre et s'interbloquent avec de vrais joueurs.
create or replace procedure wm_demo.seed() language plpgsql as $$
declare
  v_run bigint;
  v_step text;
  v_more boolean;
  v_taken text;
begin
  select string_agg(n.name, ', ') into v_taken from wm_demo.names n join public.profiles p on lower(p.username) = lower(n.name)
  where not exists (select from wm_demo.players d where n.ord = d.ord);
  if v_taken is not null then
    raise exception 'pseudo de démo déjà pris par un compte hors du jeu : %', v_taken;
  end if;
  insert into wm_demo.runs default values returning id into v_run;
  commit;
  foreach v_step in array array['account', 'profile', 'friendship', 'guild', 'guild_chat', 'guild_wish', 'guild_gift', 'guild_wish', 'message', 'trade',
      'human', 'pack', 'sale', 'bid', 'battle', 'achievement', 'presence'] loop
    for i in 1 .. 1000 loop  -- garde contre une étape qui ne finirait pas ; la plus longue (battle) en demande 750 au premier passage
      begin
        perform pg_advisory_xact_lock(hashtext('wm_demo'));  -- deux passages, ou un retrait, ne se croisent pas au milieu d'une étape
        if (select ended_at from wm_demo.runs where id = v_run) is not null then
          return;  -- retrait demandé pendant ce passage
        end if;
        execute format('select wm_demo.%I()', v_step) into v_more;
      exception when others then
        -- L'étape reprendra au passage suivant ; les autres continuent.
        v_more := false;
        update wm_demo.runs set errors = errors || jsonb_build_object('step', v_step, 'code', sqlstate, 'message', sqlerrm) where id = v_run;
      end;
      commit;
      exit when not v_more;
    end loop;
  end loop;
  update wm_demo.runs set ended_at = clock_timestamp(), objects = (with d as (select user_id from wm_demo.players) select jsonb_build_object(
      'players', (select count(*) from d),
      'cards', (select count(*) from public.user_cards where user_id in (table d)),
      'friendships', (select count(*) from public.friendships where requester_id in (table d) and addressee_id in (table d)),
      'guilds', (select count(distinct guild_id) from public.guild_members where user_id in (table d)),
      'guild_messages', (select count(*) from public.guild_chat_messages where user_id in (table d)),
      'wishes', (select count(*) from public.guild_wishlists where user_id in (table d)),
      'donations', (select count(*) from public.guild_donations where donor_id in (table d)),
      'messages', (select count(*) from public.chat_messages where sender_id in (table d)),
      'trades', (select count(*) from public.trades where initiator_id in (table d)),
      'auctions_live', (select count(*) from public.auctions where seller_id in (table d) and status = 'active'),
      'auctions', (select count(*) from public.auctions where seller_id in (table d)),
      'bids', (select count(*) from public.auction_bids where bidder_id in (table d)),
      'battles', (select count(*) from public.battles where challenger_id in (table d)),
      'achievements', (select count(*) from public.user_achievements where user_id in (table d))))
  where id = v_run;
  delete from wm_demo.runs where id <= v_run - 200;
end $$;

-- Retrait par la suppression de compte du jeu : 12 « Joueur supprimé », et rien de perdu chez qui a traité avec eux. Un passage en cours
-- s'arrête. Tout ou rien : un refus « Le site est très sollicité » se relance.
create or replace function wm_demo.clear() returns jsonb language plpgsql set search_path = '' as $$
declare
  r record;
  n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('wm_demo'));
  update wm_demo.runs set ended_at = now() where ended_at is null;
  for r in select p.id, p.username from wm_demo.players d join public.profiles p on p.id = d.user_id
      where not exists (select from wm.deleted_accounts x where x.user_id = p.id) order by d.ord desc loop
    perform wm.account_delete(r.id, r.username);
    -- Aucune route n'appellera GoTrue pour eux, et le jeu les refuse déjà : sans cela, /admin demanderait 12 resynchronisations à la main.
    perform wm.account_auth_done(r.id);
    n := n + 1;
  end loop;
  delete from wm_demo.players where true;
  return jsonb_build_object('deleted', n, 'invariants', wm.check_invariants());
end $$;

revoke all on all functions in schema wm_demo from public, anon, authenticated;
revoke all on procedure wm_demo.seed() from public, anon, authenticated;
revoke all on all tables in schema wm_demo from public, anon, authenticated;

do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('wm-demo', '*/10 * * * *', 'call wm_demo.seed()');
  end if;
end $$;

-- Le compte présenté, et la ligne à lancer après le premier passage pour lui donner un mot de passe (jamais dans le dépôt).
select wm_demo.email(1) as adresse, format('update auth.users set encrypted_password = extensions.crypt(''TON MOT DE PASSE'', '
  || 'extensions.gen_salt(''bf'')) where email = %L;', wm_demo.email(1)) as mot_de_passe;
