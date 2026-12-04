# Franklin Survey Hub

A better hub for Franklin surveys

Static site for GitHub Pages. With `config.js` empty it runs in demo mode (saves to the visitor's browser, fake sign-in). With Supabase filled in it uses real Franklin Google sign-in and a shared database.

## Supabase setup
1. Create a project at supabase.com. Copy the Project URL and the `anon` public key
   (Project Settings, API) into `config.js`.
2. SQL Editor: paste and run `supabase/schema.sql`.
3. Google sign-in. In Google Cloud Console create a project, then APIs and Services,
   OAuth consent screen, then Credentials, Create OAuth client ID, type Web application.
   Add this Authorized redirect URI: `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`.
   In Supabase go to Authentication, Providers, Google. Turn it on and paste the client ID and secret.
4. Supabase, Authentication, URL Configuration: set Site URL to the GitHub Pages address
   (https://atharvaagaskar.github.io/surveyhub/) and add the same address under Redirect URLs.
5. Commit `config.js`. Done.

Admin is the email in `db.js` and `supabase/schema.sql` (`2028aagaskar@franklinjc.org`).
Only that account sees the Admin tab, and the database refuses approvals from anyone else.
