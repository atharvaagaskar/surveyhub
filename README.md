# Franklin Survey Hub (prototype)

Static site, no backend. Data lives in `localStorage`, so each browser has its own copy.

## Run
Open `index.html`, or `python3 -m http.server` and visit localhost:8000.

## How counting works (replaces Tally)
Each survey gets a 6 character hub code. Its completion link is `<site>/#done/<code>`.
Students paste that link into their Google Form confirmation message. Clicking it
adds one completion for that survey, once per browser. The demo button on each card
does the same thing without a Google Form.

## Deploy
GitHub repo, Settings, Pages, deploy from `main` branch root.

## Next: Supabase
All data access is in `js/store.js`. Replace it with calls to `@supabase/supabase-js`
using `supabase/schema.sql`. The rest of the app does not change.
