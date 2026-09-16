-- Sessions are stateless JWTs; the app never reads HCA OAuth tokens back.
-- Clear them at rest so a DB dump can't leak live Hack Club tokens.
UPDATE "Account"
SET access_token = NULL, refresh_token = NULL, id_token = NULL
WHERE provider = 'hackclub'
  AND (access_token IS NOT NULL OR refresh_token IS NOT NULL OR id_token IS NOT NULL);
