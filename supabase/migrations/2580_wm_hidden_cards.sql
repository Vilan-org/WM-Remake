-- ADDITIVE : tableau de bord du staff (wm.staff_dashboard, 2490) — compter les images masquées relisait tout le catalogue à chaque ouverture :
-- 4,2 s en moyenne et 6,4 au plus sur la démo, à 117 703 cartes, et l'hébergeur coupe à 8 s. Mêmes réponses. Effet sur les règles du jeu :
-- aucun. Idempotente.
create index if not exists cards_hidden_idx on public.cards (id) where hide_image;
