-- Contrôle préalable de la base de l'original : une ligne « controle|gravite|detail » par défaut trouvé, triée octet par octet. Le détail porte
-- des identifiants, jamais un pseudo ni un courriel.
--   bloquant      une migration ou une de nos fonctions échouerait, ou des wikibidous se perdraient : à trancher à la main
--   a_corriger    corrections.sql s'en charge après le gel
--   avertissement rien n'empêche la bascule
-- Lecture seule, sans supposer que wm existe ; nos propres triggers ne comptent pas, le contrôle se relance donc entre deux migrations.
--   psql "$URL" -XAtq -v reserve=debit|blocage -f migration/preflight.sql
\set ON_ERROR_STOP on
-- Noms toujours qualifiés dans les définitions comparées, quel que soit le search_path du rôle.
select set_config('search_path', '', false) \gset
\ir communes.sql
select case when to_regclass('cron.job') is null then 'null where false'
  else $q$concat_ws(' ', jobid, jobname) from cron.job where active and username <> current_user$q$ end as jobs_etrangers \gset

with tetes as (:tetes),
defauts (controle, gravite, detail) as (
  -- Types que les migrations citent par leur nom.
  select 'type_absent', 'bloquant', nom from unnest(array['rarity', 'battle_status', 'guild_role', 'report_reason', 'trade_status']) nom
    where to_regtype('public.' || nom) is null
  union all
  -- Clés dont dépend un « on conflict » (1810, 1830, 1840, 2000, 2050) : colonnes en ordre alphabétique, index unique ni partiel ni différable.
  select 'cle_absente', 'bloquant', format('%s (%s)', cle.nom, array_to_string(cle.colonnes, ', '))
    from (values ('showcase', array['position', 'user_id']), ('reports', array['reported_user_id', 'reporter_id']), ('push_subscriptions', array['endpoint']),
      ('guild_weekly_scores', array['guild_id', 'week_start']), ('achievements', array['id']), ('user_achievements', array['achievement_id', 'user_id'])
    ) cle (nom, colonnes)
    where not exists (select from pg_index i where i.indrelid = to_regclass('public.' || cle.nom) and i.indisunique and i.indimmediate and i.indisvalid
      and i.indpred is null and i.indexprs is null
      and cle.colonnes = (select array_agg(a.attname::text order by a.attname) from pg_attribute a
        where a.attrelid = i.indrelid and a.attnum = any ((i.indkey::int2[])[0:i.indnkeyatts - 1])))
  union all
  -- Colonne inconnue de nous : vide après nos insertions, ou calculée, donc refusée à la sortie du séquestre, qui recopie toute la ligne (1600).
  select 'colonne_obligatoire', 'bloquant', 'user_cards.' || quote_ident(attname) from pg_attribute
    where attrelid = 'public.user_cards'::regclass and attnum > 0 and not attisdropped
      and (attnotnull and not atthasdef and attidentity = '' or attidentity = 'a' or attgenerated <> '')
      and attname <> all (array['id', 'user_id', 'card_id', 'count', 'starred', 'is_shiny', 'snapshot_title', 'snapshot_rarity', 'snapshot_category',
        'snapshot_atk', 'snapshot_def', 'obtained_at'])
  union all
  -- D'un autre propriétaire : ni le gel n'en retire les droits, ni « index » n'y pose d'index.
  select 'objet_etranger', 'avertissement', oid::regclass::text from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f', 'S') and not pg_has_role(relowner, 'USAGE')
  union all
  -- Seul son propriétaire peut le couper : le gel échouerait.
  select 'job_etranger', 'bloquant', detail from (select :jobs_etrangers) j (detail)
  union all
  -- Un second créateur de profil ferait échouer toutes les inscriptions. À retirer sous le gel, pas avant : celles de l'original en dépendent.
  select 'trigger_etranger', 'bloquant', t.tgrelid::regclass || '.' || quote_ident(t.tgname) from pg_trigger t join pg_proc f on f.oid = t.tgfoid
    where t.tgrelid in ('auth.users'::regclass, 'public.profiles'::regclass) and not t.tgisinternal and t.tgenabled <> 'D'
      and f.pronamespace::regnamespace::text not in ('wm', 'wm_migration')
  union all
  -- Nos fonctions écrivent avec un search_path vide : celle d'un trigger à lui qui n'en fixe pas y échouerait si elle nomme une table sans schéma.
  select 'trigger_sans_chemin', 'avertissement', t.tgrelid::regclass || '.' || quote_ident(t.tgname) from pg_trigger t
    join pg_class c on c.oid = t.tgrelid join pg_proc f on f.oid = t.tgfoid
    where c.relnamespace = 'public'::regnamespace and c.relname <> 'profiles' and not t.tgisinternal and t.tgenabled <> 'D'
      and f.pronamespace is distinct from to_regnamespace('wm') and array_to_string(f.proconfig, ' ') ~ '(^| )search_path=' is not true
      and f.prolang not in (select oid from pg_language where lanname in ('internal', 'c'))
  union all
  -- Les deux fonctions publiques gardées telles quelles (0003) : nom et type des paramètres, colonnes rendues. Le corps se compare à la main.
  select 'fonction_differente', 'bloquant', 'public.' || nom
    from (values ('sync_profile_packs', 'user_id uuid', 'TABLE(username text, avatar_url text, is_pro boolean, is_vip boolean, pack_cap integer, '
        'packs_remaining integer, packs_last_regen_at timestamp with time zone, wikibidous_balance integer, next_regen_at timestamp with time zone)'),
      ('get_my_profile', '', 'SETOF public.profiles')) attendue (nom, parametres, rend)
    where not exists (select from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = nom
      and pg_get_function_identity_arguments(p.oid) = parametres and pg_get_function_result(p.oid) = rend)
  union all
  -- Au dégel, le navigateur retrouve le droit de l'appeler : après un GO, elle écrirait à côté de wm.
  select 'fonction_ouverte', 'avertissement', oid::regprocedure::text from pg_proc
    where pronamespace = 'public'::regnamespace and prosecdef and prorettype <> 'trigger'::regtype
      and oid::regprocedure::text not in ('public.sync_profile_packs(uuid)', 'public.get_my_profile()')
      and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))
  union all
  -- Toute bataille ouverte : nos fonctions ne lisent pas son game_state, et deux pour une paire font échouer l'index unique de 1900.
  select 'bataille_ouverte', 'a_corriger', id::text from public.battles where status in ('pending', 'deck_selection', 'generating_quizzes', 'active')
  union all
  -- Points de guilde que 2480 ne peut pas lire en entier : il ne lit que la semaine en cours. Ce qui n'est pas un nombre ne s'arrondit pas.
  select 'points_illisibles', case when not pg_input_is_valid(points, 'numeric') then 'bloquant'
      when pg_input_is_valid(round(points::numeric)::text, 'integer') then 'a_corriger' else 'bloquant' end, id::text
    from (select id, game_state ->> 'guildPoints' as points from public.battles
      where status = 'completed' and updated_at >= date_trunc('week', now() at time zone 'UTC') at time zone 'UTC') b
    where not pg_input_is_valid(points, 'integer')
  union all
  -- Index uniques de 2000.
  select 'guilde_double', 'bloquant', user_id::text from public.guild_members group by user_id having count(*) > 1
  union all
  select 'chef_double', 'bloquant', guild_id::text from public.guild_members where role = 'leader' group by guild_id having count(*) > 1
  union all
  select 'souhait_double', 'bloquant', user_id::text from public.guild_wishlists where fulfilled_at is null group by user_id having count(*) > 1
  union all
  -- place_bid (1620) rembourse au meneur dépassé sa dernière mise : si le meneur, ses mises et leur compte se contredisent, des wikibidous se
  -- perdent ou naissent.
  select 'meneur_sans_mise', 'bloquant', id::text from tetes where couverte is not true
  union all
  select 'vente_ambigue', 'bloquant', copie::text from (:ventes) v
  union all
  select 'cle_etrangere', 'bloquant', cle from (:cles) c
  union all
  select 'pseudo_double', 'bloquant', string_agg(id::text, ' ' order by id) from public.profiles group by lower(username) having count(*) > 1
  union all
  select 'solde_negatif', 'bloquant', id::text from public.profiles where wikibidous_balance < 0
  union all
  select 'pack_cap_nul', 'bloquant', id::text from public.profiles where pack_cap is null
  union all
  -- Une mise bloquée sera débitée par le rattrapage, sauf s'il est déjà passé : le joueur doit pouvoir payer toutes celles où il mène.
  select 'solde_insuffisant', 'bloquant', p.id::text from public.profiles p
    join (select meneur, sum(mise) as mises from tetes where not debitee group by 1) m on m.meneur = p.id
    where :'reserve' = 'blocage' and p.wikibidous_balance < m.mises
  union all
  -- Lecture d'un profil par un autre que son propriétaire (0002).
  select 'profils_lisibles', 'avertissement', quote_ident(polname) from pg_policy
    where polrelid = 'public.profiles'::regclass and polpermissive and polcmd in ('r', '*')
      and pg_get_expr(polqual, polrelid) !~ '^\((id = )?(auth\.uid\(\)|\( SELECT auth\.uid\(\) AS uid\))( = id)?\)$'
  union all
  -- À rattraper à la main après la bascule : nous n'inventons pas de pseudo.
  select 'compte_sans_profil', 'avertissement', u.id::text from auth.users u where not exists (select from public.profiles p where p.id = u.id)
)
select format('%s|%s|%s', controle, gravite, detail) collate "C" as ligne from defauts order by ligne;
