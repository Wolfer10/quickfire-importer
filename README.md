# Quickfire Importer and Database Dashboard

This directory has its own Git history. Run Git commands here. Use Node.js 22.11+ and npm start. No external packages are required.

- Importer: http://127.0.0.1:4317/
- Answer bank: http://127.0.0.1:4317/database.html
- Table browser: http://127.0.0.1:4317/tables.html

Keep quickfire-importer and Hungarian Quiz app as sibling folders. For a different CSV destination, set QUIZ_APP_DIR in .env to the quiz project root (absolute or relative to this repository). Only CSV operations need access to that project. The local .env, quiz-snapshot.json and tables-snapshot.json are deliberately untracked. Copy those privately when setting up another workstation. The table browser needs tables-snapshot.json for its table and column list, including in live mode. Stop the local server before running npm test.

Use Node 22.11+ in this directory. Copy .env.example to .env and set TMDB_READ_TOKEN to your API Read Access Token from https://www.themoviedb.org/settings/api. Keep this file private. Run npm start and open http://127.0.0.1:4317. No package installation required. Stop with Ctrl+C. Run npm test with the app stopped.

Search returns the first English results page with Hungarian matches by TMDB ID. Refine the query for other results. Check both titles against the linked source. Missing translations can appear as original titles. Select movies and click Add to review to update quiz-categories/Movies/Movie Titles and Release Years/answers.csv. Avoid editing the CSV during imports. Matching IDs or either normalized title are skipped, including remakes with identical titles.

Review the CSV diff before changing human_review to verified. Follow database/README.md in the quiz project to rebuild and apply the answer bank separately. CSV imports do not contact Supabase.

For public distribution, review TMDB licensing and add their approved logo per https://developer.themoviedb.org/docs/faq.

## REST Countries
Get a key at https://restcountries.com/sign-up and add RESTCOUNTRIES_API_KEY=your_key to importer/.env. Restart npm start. Each provider works independently. Select REST Countries in the header and search by English name or code. The first 20 v5 matches are displayed. Hungarian suggestions use Node Intl.DisplayNames and need review.

New entries go to quiz-categories/Geography/Countries and Territories/answers.csv with human_review status. Existing ISO matches are shown for comparison only. Landlocked status is stored in the source note because the current database builder assumes a different source for the structured field.

## Wikidata query builder

Start the importer and choose Wikidata in the provider menu. No API key required. Select a template, change conditions and run the query. Use P IDs for properties and Q IDs for items. For example, combine P27 is Q28 with P106 is Q33999 to find people listed as Hungarian citizens and actors. Conditions are combined with AND. Use separate numeric or year conditions for bounds. Entity matching uses direct statements, without subclass expansion.

Label filters can require both languages or find missing Hungarian translations. The extra property column shows raw values or linked item IDs. Multiple values can produce multiple rows per item. Counts describe the preview only. To change the query freely, expand SPARQL and enable manual editing. Include your own LIMIT in manual SELECT queries. Unchecking manual mode regenerates the visual query. Save as stores templates in the current browser.

Queries are sent to the public Wikidata Query Service. Avoid private information. Results are preview only, up to 500 displayed rows. No CSV or database writes. Historical records and incomplete statements may appear.

## Answer bank dashboard

Open http://127.0.0.1:4317/database.html. The server reads the local Git-ignored quiz-snapshot.json when no key is configured. Keep that file private. To refresh directly from the connected quiz project, set SUPABASE_SECRET_KEY in importer/.env and restart. SUPABASE_SERVICE_ROLE_KEY is also supported. Never put keys in browser code. The local server only exposes quiz names, IDs, verification, types and aliases. Use it on a trusted computer only. Reload retrieves current rows when live mode is enabled. Live reads do not replace the snapshot.
