-- Séquestre, forme « supprimee » : la copie en vente a quitté user_cards. Rebâtie de l'enchère et de sa carte, dans la transaction de backfill.sql.
-- shortcut: date d'obtention inconnue, celle de la mise en vente la remplace ; à lire au DUMP-S si l'original la garde (R:955).
-- Une table à l'image de user_cards : une colonne inconnue de nous y prend son défaut, là où wm.escrow_release (1600) mettrait null.
-- L'identifiant de l'enchère y tient la place de celui de la copie, qui peut manquer.
create temp table copies (like public.user_cards including defaults) on commit drop;
insert into copies (id, user_id, card_id, count, starred, is_shiny, snapshot_title, snapshot_rarity, snapshot_category, snapshot_atk, snapshot_def,
  obtained_at)
select a.id, a.seller_id, a.card_id, 1, false, a.is_shiny, c.wikipedia_title, a.snapshot_rarity, c.category, coalesce(a.snapshot_atk, c.atk),
  coalesce(a.snapshot_def, c.def), a.created_at
from a_sequestrer s join public.auctions a on a.id = s.id join public.cards c on c.id = a.card_id;
insert into wm.auction_escrow (auction_id, user_card, duration_minutes)
select s.id, to_jsonb(c) || jsonb_build_object('id', s.copie), s.duree from a_sequestrer s join copies c on c.id = s.id;
