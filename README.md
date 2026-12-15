# Franklin Survey Hub

A better hub for Franklin surveys

Static site for GitHub Pages. With `config.js` empty it runs in demo mode (saves to the visitor's browser, fake sign-in). With Supabase filled in it uses real Franklin Google sign-in and a shared database.

## Supabase setup
1. Create a project at supabase.com. Copy the Project URL and the `anon` public key
   (Project Settings, API) into `config.js`. The anon key is meant to be public.
2. SQL Editor: paste and run `supabase/schema.sql`.
3. Authentication, Providers, Email: turn it on and keep "Confirm email" on.
4. Authentication, Emails (Templates), "Magic Link": replace the body so it shows the code, for example
   `<p>Your Franklin Survey Hub code is <b>{{ .Token }}</b></p>`.
5. Email sending. Supabase's built-in sender only allows a few emails an hour, so add your own
   under Authentication, SMTP Settings (Resend, Brevo or a Gmail app password all work).
6. Authentication, URL Configuration: set Site URL to the GitHub Pages address
   (https://atharvaagaskar.github.io/surveyhub/) and add it under Redirect URLs.
7. Commit `config.js`.

Students enter their @franklinjc.org email, get a code by email, and type it in. The email must
be confirmed that way before anything is saved under their name.
Admin is the email in `db.js` and `supabase/schema.sql` (`2028aagaskar@franklinjc.org`).
Only that account sees the Admin tab, and the database refuses approvals from anyone else.

## Email reminders
Students tick "Opt in for email reminders". When the admin approves a survey, the
`notify-new-survey` Supabase function emails everyone who opted in (once per survey).
It needs one secret: in Supabase, Edge Functions, Secrets, add `RESEND_API_KEY`.
Deploy changes to the function with the Supabase CLI or the dashboard editor.

## Tracking submissions

A survey counts as taken only after the student presses Submit on the Google Form. Each form gets a small Apps Script
(shown on the Upload page and in Admin > Edit) that calls `record_submission` in Supabase when a response comes in.
Surveys that were added before this existed stay in the old click-to-count mode until an admin sets them up with Edit.
