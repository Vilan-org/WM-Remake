-- Retire le jeu de démo (demo/jeu.sql) : le job, puis les 12 comptes par la suppression de compte du jeu. À coller dans le SQL Editor.
-- Restent les 12 « Joueur supprimé » et le schéma wm_demo, vide et inerte ; demo/jeu.sql remet tout en place.
-- À une heure creuse : les 12 suppressions tiennent leurs verrous ensemble, et des joueurs actifs reçoivent alors « réessaie dans un instant ».
do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'wm-demo';
  end if;
end $$;

select wm_demo.clear();
