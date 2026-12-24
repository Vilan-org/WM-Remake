-- Séquestre, forme « marquee » : la copie en vente est restée dans user_cards, sa colonne booléenne :marque à vrai. Elle en sort, dans la
-- transaction de backfill.sql ; ce que son départ efface (étiquettes, vitrine, avatar) est gardé dans liens pour reconcile.sql et le retour.
create table if not exists wm_migration.liens (
  auction_id uuid primary key,
  etiquettes uuid[] not null,
  position smallint,
  avatar boolean not null,
  avatar_url text
);
select pg_temp.refus('enchères actives sans copie marquée : ' || string_agg(s.id::text, ' ' order by s.id))
from a_sequestrer s left join public.user_cards u on u.id = s.copie where (to_jsonb(u) -> :'marque' = 'true') is not true;
-- liens ne rendrait pas ces copies telles quelles, ni ce qu'une autre clé étrangère emporterait avec elles.
select pg_temp.refus('copies en vente à démêler : ' || string_agg(copie::text, ' ' order by copie)) from (:ventes) v;
select pg_temp.refus('clés étrangères inconnues vers user_cards : ' || string_agg(cle, ' ' order by cle)) from (:cles) c;
insert into wm_migration.liens (auction_id, etiquettes, position, avatar, avatar_url)
select s.id, array(select tag_id from public.user_card_tags where user_card_id = u.id), v.position, p.id is not null, p.avatar_url
from a_sequestrer s join public.user_cards u on u.id = s.copie
left join public.showcase v on v.user_card_id = u.id and v.user_id = u.user_id
left join public.profiles p on p.avatar_user_card_id = u.id and p.id = u.user_id;
insert into wm.auction_escrow (auction_id, user_card, duration_minutes)
select s.id, to_jsonb(u), s.duree from a_sequestrer s join public.user_cards u on u.id = s.copie;
delete from public.user_cards u using a_sequestrer s where u.id = s.copie;
