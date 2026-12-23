-- Violations après le rattrapage, un objet JSON par ligne, rien si tout est juste : celles de wm.check_invariants, plus ce qu'il ne regarde pas.
-- Lecture seule.
--   psql "$URL" -XAtq -f migration/verdict.sql
\set ON_ERROR_STOP on
select v collate "C" as violation from (
  select jsonb_array_elements(wm.check_invariants())::text as v
  union all
  -- Un joueur sans ligne au grand livre y est ignoré.
  select jsonb_build_object('check', 'opening', 'user_id', p.id, 'problem', 'missing')::text from public.profiles p
    where not exists (select from wm.wb_ledger l where l.user_id = p.id and l.reason = 'opening')
  union all
  -- Tirage vide : aucun paquet ne s'ouvrirait.
  select jsonb_build_object('check', 'draw_pool', 'problem', 'empty')::text where not exists (select from wm.draw_pool)
  union all
  -- La copie au séquestre est celle de l'enchère, sur ce que l'enchère en dit.
  select jsonb_build_object('check', 'escrow', 'auction_id', a.id, 'problem', 'different')::text
    from public.auctions a join wm.auction_escrow e on e.auction_id = a.id
    where a.status = 'active' and not e.user_card @> jsonb_strip_nulls(jsonb_build_object('user_id', a.seller_id, 'card_id', a.card_id,
      'is_shiny', a.is_shiny, 'snapshot_rarity', a.snapshot_rarity, 'snapshot_atk', a.snapshot_atk, 'snapshot_def', a.snapshot_def))
) t order by violation;
