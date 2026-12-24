-- Retire nos succès : tout ce que cutover.sh n'a pas relevé chez lui avant nos migrations. Commun à backfill.sql et rollback-escrow.sql.
-- Une liste vide supprimerait tous les siens, et avec eux les succès des joueurs.
do $$ begin
  if not exists (select from wm_migration.succes) then
    raise exception 'refus : wm_migration.succes est vide';
  end if;
end $$;
delete from public.achievements where id not in (select id from wm_migration.succes);
