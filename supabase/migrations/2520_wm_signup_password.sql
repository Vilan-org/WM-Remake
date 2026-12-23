-- ADDITIVE : mot de passe d'un compte (M6c, Task 27b) — seul celui de la personne qui confirme l'adresse est valable. Trigger sur
-- auth.users : quand une adresse est confirmée par un courriel, le mot de passe posé avant elle est vidé ; le formulaire enregistre alors
-- celui de la personne (updateUser, avec la session que rend la confirmation), sinon « Mot de passe oublié ? » le lui rend. Fonction et
-- trigger neufs seulement. Idempotente. À déployer avec l'application du M6c.
-- Compatible pg-safeupdate (préchargé par le PostgREST hébergé, même dans les fonctions) : aucun DELETE/UPDATE ici.

-- null : la valeur de GoTrue pour « sans mot de passe » (HasPassword, internal/models/user.go) ; la connexion répond invalid_credentials.
create or replace function wm.email_confirmed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.encrypted_password := null;
  return new;
end $$;

-- Un courriel est parti (code d'inscription, ou lien de mot de passe demandé par un compte en attente) : l'adresse vient d'être prouvée.
-- Compte créé déjà confirmé (API admin, inscription sans confirmation, import par INSERT) : aucun courriel, mot de passe gardé ; compte
-- déjà confirmé (changement d'adresse, réinitialisation) : email_confirmed_at n'était pas nul, rien ne change. Dates d'envoi lues sur la
-- ligne d'avant : une confirmation qui les effacerait dans la même écriture vide aussi le mot de passe.
create or replace trigger wm_on_auth_email_confirmed before update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null
    and coalesce(old.confirmation_sent_at, old.recovery_sent_at) is not null)
  execute function wm.email_confirmed();

revoke all on schema wm from public, anon, authenticated;
grant usage on schema wm to service_role;
revoke all on all tables in schema wm from public, anon, authenticated;
revoke execute on all functions in schema wm from public, anon, authenticated;
grant execute on all functions in schema wm to service_role;
