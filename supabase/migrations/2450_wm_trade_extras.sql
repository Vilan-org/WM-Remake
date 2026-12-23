-- ADDITIVE : échanges enrichis du M6c (Task 21, O5) — carte complète de chaque élément (catégorie, ATK, DEF, drapeaux de l'image) et
-- avatar des deux joueurs dans l'objet Trade (trade_json), pour les vraies cartes du face-à-face et des vignettes de la liste ; mes
-- exemplaires de chacune de mes cartes dans le détail (trade_detail : « Tu en as N », « dont 1 en vente », « Ta seule copie »). Effet sur
-- les règles du jeu : aucun (lectures seulement). Idempotente.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : tout DELETE/UPDATE garde un WHERE.

-- Même signature, même corps et même réponse qu'en 1700 (déployée, non retouchée), plus avatar_url de chaque joueur et, dans la carte de
-- chaque élément, category, atk, def, hide_image et nsfw_image (ceux du catalogue, comme image_url et rarity).
-- Seul constructeur de l'objet Trade (P7). Une ligne pending échue, que le cron n'a pas encore passée, se lit expired (P3).
create or replace function wm.trade_json(t public.trades)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(t) || jsonb_build_object(
    'status', case when t.status = 'pending' and t.expires_at <= clock_timestamp() then 'expired' else t.status::text end,
    'initiator', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) from public.profiles p
      where p.id = t.initiator_id),
    'recipient', (select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url) from public.profiles p
      where p.id = t.recipient_id),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('offered_by', i.offered_by, 'card_id', i.card_id, 'user_card_id', i.user_card_id,
          'snapshot_rarity', i.snapshot_rarity, 'is_shiny', i.is_shiny,
          'card', jsonb_build_object('id', c.id, 'wikipedia_title', c.wikipedia_title, 'image_url', c.image_url, 'rarity', c.rarity,
            'category', c.category, 'atk', c.atk, 'def', c.def, 'hide_image', c.hide_image, 'nsfw_image', c.nsfw_image))
        order by i.offered_by <> t.initiator_id, i.snapshot_rarity desc, c.wikipedia_title, i.id), '[]')
      from public.trade_items i join public.cards c on c.id = i.card_id where i.trade_id = t.id),
    'counter_trade_id', (select k.id from public.trades k where k.parent_trade_id = t.id order by k.created_at desc, k.id desc limit 1))
$$;

-- Même signature, même corps et même réponse qu'en 1740 (déployée, non retouchée), plus, sur chaque élément offert par le lecteur, ses
-- exemplaires de la carte, lus maintenant : my_count (ceux de sa collection, toutes piles et brillances comprises, et ceux de ses ventes
-- en cours, que le séquestre a sortis de sa collection) et my_on_sale (ces ventes). Les éléments de l'autre joueur n'en ont pas : ses
-- exemplaires ne regardent pas le lecteur. trade_json n'a pas de lecteur (P7) : la liste et les réponses des écritures n'en ont pas non plus.
create or replace function wm.trade_detail(p_uid uuid, p_trade_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.trades; j jsonb;
begin
  select * into t from public.trades where id = p_trade_id and p_uid in (initiator_id, recipient_id);
  if not found then
    perform wm.raise_err(404, null, 'Échange introuvable');
  end if;
  j := wm.trade_json(t);
  return jsonb_build_object('trade', j || jsonb_build_object('items', (select coalesce(jsonb_agg(case when i ->> 'offered_by' = p_uid::text
      then i || jsonb_build_object('my_count', h.n + s.n, 'my_on_sale', s.n) else i end order by o), '[]')
    from jsonb_array_elements(j -> 'items') with ordinality e (i, o),
      lateral (select coalesce(sum(uc.count), 0) n from public.user_cards uc where i ->> 'offered_by' = p_uid::text and uc.user_id = p_uid
        and uc.card_id = (i ->> 'card_id')::uuid) h,
      lateral (select count(*) n from public.auctions a where i ->> 'offered_by' = p_uid::text and a.seller_id = p_uid
        and a.card_id = (i ->> 'card_id')::uuid and a.status = 'active') s)));
end $$;

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
