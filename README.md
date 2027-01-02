# Quickfire Importer and Database Dashboard

This directory has its own Git history. Run Git commands here. Use Node.js 22.11+ and npm start. No external packages are required.

- Importer: http://127.0.0.1:4317/import.html
- Import history: http://127.0.0.1:4317/history.html
- Answer bank: http://127.0.0.1:4317/database.html
- Table browser: http://127.0.0.1:4317/tables.html

Keep quickfire-importer and Hungarian Quiz app as sibling folders. For a different CSV destination, set QUIZ_APP_DIR in .env to the quiz project root (absolute or relative to this repository). Only CSV operations need access to that project. The local .env, quiz-snapshot.json and tables-snapshot.json are deliberately untracked. Copy those privately when setting up another workstation. The table browser needs tables-snapshot.json only in offline mode. Stop the local server before running npm test.

Use Node 22.11+ in this directory. Copy .env.example to .env and set TMDB_READ_TOKEN to your API Read Access Token from https://www.themoviedb.org/settings/api. Keep this file private. Run npm start and open http://127.0.0.1:4317. No package installation required. Stop with Ctrl+C. Run npm test with the app stopped.

For local CSV review, enable **Use local CSV review instead of Supabase**. Search returns the first English results page with Hungarian matches by TMDB ID. Refine the query for other results. Check both titles against the linked source. Missing translations can appear as original titles. Select movies and click Add to review to update quiz-categories/Movies/Movie Titles and Release Years/answers.csv. Avoid editing the CSV during imports. Matching IDs or either normalized title are skipped, including remakes with identical titles.

Review the CSV diff before changing human_review to verified. Follow database/README.md in the quiz project to rebuild and apply the answer bank separately. CSV imports do not contact Supabase.

For public distribution, review TMDB licensing and add their approved logo per https://developer.themoviedb.org/docs/faq.

## REST Countries
Get a key at https://restcountries.com/sign-up and add RESTCOUNTRIES_API_KEY=your_key to importer/.env. Restart npm start. Each provider works independently. Select REST Countries in the header and search by English name or code. The first 20 v5 matches are displayed. Hungarian suggestions use Node Intl.DisplayNames and need review.

New entries go to quiz-categories/Geography/Countries and Territories/answers.csv with human_review status. Existing ISO matches are shown for comparison only. Landlocked status is stored in the source note because the current database builder assumes a different source for the structured field.

## Wikidata query builder

Start the importer and choose Wikidata in the provider menu. No API key required. Select a template, change conditions and run the query. Use P IDs for properties and Q IDs for items. For example, combine P27 is Q28 with P106 is Q33999 to find people listed as Hungarian citizens and actors. Conditions are combined with AND. Use separate numeric or year conditions for bounds. Entity matching uses direct statements, without subclass expansion.

Label filters can require both languages or find missing Hungarian translations. The extra property column shows raw values or linked item IDs. Multiple values can produce multiple rows per item. Counts describe the preview only. To change the query freely, expand SPARQL and enable manual editing. Include your own LIMIT in manual SELECT queries. Unchecking manual mode regenerates the visual query. Save as stores templates in the current browser.

Queries are sent to the public Wikidata Query Service. Avoid private information. Results are preview only, up to 500 displayed rows. No CSV or database writes. Historical records and incomplete statements may appear.

## Command-line search and review

Run these commands from this directory with the local server running in another terminal (`npm start`). Search needs access to Wikipedia or Wikidata. For local database reviews, configure the Supabase key on the server only.

```sh
node scripts/quickfire.mjs search scripts/search-example.json
node scripts/quickfire.mjs search scripts/query-example.json
node scripts/quickfire.mjs review scripts/query-example.json
```

### Browse questions and answers

Send authenticated POST requests to `/api` using either envelope below. The CLI accepts the same input object in a JSON file with `node scripts/quickfire.mjs questions config.json` or `node scripts/quickfire.mjs answers config.json`.

```json
{"route":"/questions","input":{"page":1,"pageSize":20}}
{"route":"/answers","input":{"topicKey":"movies","page":1,"pageSize":50}}
```

The first response lists active database topics in `questions`, ordered by `topic_key`, with an exact `answerCount` for each verified game pool. The Hungarian game applies additional prompt selection and localization. Pass a returned `topic_key` as `topicKey` to read `answers` in ID order. Names and aliases stay together on one answer. Unknown or inactive keys return an empty pool.

Both routes accept an optional `search` string (up to 200 characters). Literal substring matching ignores case and accents. Blank searches return the unfiltered page. Question search checks the database title, prompt and topic key. Answer search checks Hungarian and English names and accepted aliases within the given topic. Each matching answer appears once. Pagination and totals apply to matches, while each question's `answerCount` still covers its entire verified pool.

```json
{"route":"/questions","input":{"search":"kave"}}
```

```json
{"route":"/answers","input":{"topicKey":"hu_coffee","search":"jeges","pageSize":10}}
```

Pages start at 1. Both responses include `page`, `pageSize`, `total`, `totalPages` and `hasMore`. Question pages default to 20 (maximum 50) and answer pages to 50 (maximum 100). Local POST routes accept the input object directly and require a Supabase server key.

For agent access, set the same random `QUICKFIRE_AGENT_KEY` (at least 32 characters) in Vercel production and the CLI runtime secret store. Redeploy after setting or rotating it. The CLI uses https://quickfire-importer-api.vercel.app by default when this key is present. Only override `QUICKFIRE_API_ORIGIN` with a trusted deployment, since it receives the key. Treat the agent key as a write credential. Agents can search, preview, inspect the catalog, plan changes and confirm tracked base imports, reviewed column imports and reviewed Wiktionary batches. Use "mappings":[] for base imports. For detail fields use explicit column mappings. Review the selected rows, samples and SQL for any new nullable columns, then confirm with the unchanged review code. The CLI repeats the plan and sends its token as approval. Lookup, fact, attribute and legacy writes, bulk renames and reversals remain administrator-only. Unset the agent key to use local mode or an admin session.

For administrator access to the hosted backend, set `QUICKFIRE_API_ORIGIN` to the trusted HTTPS deployment origin and `QUICKFIRE_ACCESS_TOKEN` to a current Quickfire administrator access token in the client process environment. Keep tokens out of files, arguments and chat. Deploy the updated backend before using keyword search there. The CLI uses the same authenticated API as the hosted frontend.

### Choose a search

- For keyword discovery, use `{"term":"Budapest","language":"en"}`. Pick an article URL from the matches and replace the config with `{"q":"https://en.wikipedia.org/wiki/Budapest","entity":"city"}`. Keyword results alone cannot be imported.
- For category members, use the category URL as `q`. For an article and its linked pages, add `"mode":"links"`.
- For lists and tables, install the optional parser with `npm install --no-save jsdom@26.1.0`. Set `"mode":"list"` and run search to see numbered groups. Add e.g. `"groups":[1]` and search again to resolve titles and extract fields. Missing or merged titles stop the run.
- For Wikidata, set `"source":"wikidata"` and put a public SPARQL SELECT query in `q`. Without `articleColumn`, search displays raw results only. For review, follow [the example](scripts/query-example.json) and select one unique Wikipedia article URL per row, all in one language. Limit the query to 500 rows and use ORDER BY for stable reviews. The client resolves those URLs through Wikipedia search and treats the other variables as candidate fields. Import history records Wikipedia as the source. Keep the query for provenance.

### Wikipedia table rows

Choose **Wikipedia URL → Table rows (including plain text)** and select **Find tables**. Check the three sample rows, choose the name column and confirm the language. The language defaults to the Wikipedia edition, but some Hungarian pages list English names. Blank names are skipped. The other cells are available for mapping. New destination columns start as ignored. You can also add shared manual values.

For the CLI, install the same optional jsdom parser as list mode. Search with `{"mode":"table","q":"https://en.wikipedia.org/wiki/List_of_colors:_A–F"}` to see numbered tables and exact column labels. Set `table` and `name` to extract rows. Try a read-only review with `node scripts/quickfire.mjs review scripts/table-example.json`. This [example](scripts/table-example.json) uses only base fields. It leaves hex codes in the preview because fixed-length character columns are unsupported by the current mapping workflow.

- Set `language` to `en` or `hu`. Set `otherName` to a second column for bilingual tables.
- Alternatively, scan a second page and add a `join` object such as `{"q":"https://hu.wikipedia.org/wiki/Szín","table":4,"on":"Hex (RGB)","key":"RGB (hex) / jel","name":"Név","format":"hex"}`. Verify table numbers and headers against both scans. Only keys unique on both sides supply a translation. The two example lists can have no unique matches. Text matching ignores case and repeated spaces. Hex matching accepts six digits with an optional #. Missing or ambiguous translations reuse the source name on import.
- The top-level `key` defaults to the name column. Choose a stable field unique across the article. Its normalized value, Wikipedia edition and page ID determine the record ID, independent of row order or page title. Rows share the article URL for attribution. Duplicate checks use the record ID and existing name and alias rules.

### Review before writing

Search and review never call `/confirm`. Without `entity`, review lists the available entity keys and duplicate matches. Row indices in `fresh`, `duplicates`, `missingTranslations` and `selected` start at zero. Check names, especially when one language falls back to another. All fresh rows are selected by default. To narrow that set, add `"ids":["Q1781"]` using IDs returned by the preview.

With an entity, check the suggested field names, units, types, sample values, schema changes and SQL. The default uses the frontend suggestions. An explicit `mappings` array replaces those suggestions in full. An empty array imports only base fields. Review again after any changes. The example mapping illustrates a population field. Verify that it matches your table and the intended census date before saving.

Only after approving the report, run `node scripts/quickfire.mjs confirm CONFIG.json REVIEW_CODE` with that file and its exact `reviewCode`. Confirmation repeats the search and review. A changed selection, plan or backend origin requires a fresh review. The CLI requires import history tracking and never retries a write. If the response is lost, check history before trying again.

## Answer bank dashboard

Open http://127.0.0.1:4317/database.html. The server reads the local Git-ignored quiz-snapshot.json when no key is configured. Keep that file private. To refresh directly from the connected quiz project, set SUPABASE_SECRET_KEY in importer/.env and restart. SUPABASE_SERVICE_ROLE_KEY is also supported. Never put keys in browser code. The local dashboard shows quiz names, IDs, verification, types and aliases. The history page can access import records and perform confirmed deletions. Use it on a trusted computer only. Reload retrieves current rows when live mode is enabled. Live reads do not replace the snapshot.

## Database tables

Quickfire opens on **Tables** and remembers the last table loaded in the current tab. **More** contains import history, the answer bank, Supabase and hosted sign-out. Tap any row to inspect every field, including hidden columns and missing values. The status shows the current operation or the last completed load time. Use **Retry loading** if a table fails. A link such as [city](https://wolfer10.github.io/quickfire-importer/tables.html?table=city) opens the selected table. Use **Change table** on phones or the searchable table list on larger screens. Live counts appear as tables are opened.

Tables reuses successful reads for up to 60 seconds from the original server read. Each tab keeps an in-memory cache and saves up to 1.5 million characters of table data in session storage for same-tab navigation. Hosted reads are scoped to the signed-in administrator and sign-out clears these saved rows. The server keeps up to 32 entries with a 16 MiB serialized size budget. **Cached** shows the original read time. Supabase changes from other devices can take until the next uncached read to appear. Select **Refresh** to bypass the cache.

A successful import or reversal changes the cache version for this browser. Open table tabs reload, and the post-import redirect reads the new data. Only an opaque version is stored in local storage. Browsers without local storage bypass caching. Duplicate checks, schema planning, writes and reversal reviews always use live database requests.

**Refresh** reloads names, tables, columns and rows. The [import catalog](supabase/migrations/202610120001_import.sql) supplies the current fields and types for supported detail and lookup tables, even when empty. Without it the browser uses the built-in quiz schema. Saved source labels under the column headings describe the latest mapping for each provider and field. They do not establish the source of each individual row.

Choose **Columns** to hide fields and **Show all columns** to restore them. Search visible fields or choose a single column. Click a heading to sort ascending, descending or return to database order. Sorting and searching cover all loaded pages. Linked item names appear with their IDs. These controls are read-only.

## GitHub Pages and Vercel

The site is readable by anyone who can reach Pages. Supabase Auth protects the API. Use a dedicated Vercel project for this backend, never the main quiz project. Do not connect Vercel Git auto-deployment to this repository. Only the Actions workflow should deploy the staged backend.

1. In GitHub Settings → Pages select GitHub Actions. A private repository requires a plan with Pages support. Keep the repo private.
2. In Vercel create a standalone empty project (Other preset, root directory, no custom build command). You can also run npx vercel link from a new empty directory and create a project there. Get its projectId and orgId from .vercel/project.json and a scoped token from https://vercel.com/account/tokens. Use the stable production vercel.app domain.
3. In the github-pages environment set VERCEL_TOKEN, VERCEL_ORG_ID and VERCEL_PROJECT_ID. Enable Google under Supabase Authentication → Providers. Add https://wolfer10.github.io/quickfire-importer/ to Supabase redirect URLs and https://yspgqxdtgcrtfyzgbxxq.supabase.co/auth/v1/callback to Google OAuth redirect URIs.
4. Add TMDB_READ_TOKEN, RESTCOUNTRIES_API_KEY and SUPABASE_SECRET_KEY for their respective features. Use the secret key for the existing quiz project only. The key has elevated access and must stay server-side. Do not add these as variables, commit .env files or paste secrets into chat.
5. Under Variables add API_ORIGIN equal to your production origin, for example https://your-project.vercel.app with or without a trailing slash. This is public. Production must allow the browser to reach the authenticated handler.
6. Run Deploy Quickfire from Actions on main. Before API_ORIGIN is configured only tests run. Rerun after changing secrets. Later pushes to main deploy automatically. The site uses https://wolfer10.github.io/quickfire-importer/ and only accepts this Pages origin. Update the workflow if switching domains.
7. Verify the dashboard, table browser and provider searches. Google sign-in persists in the current tab. CSV writes and local snapshots are available only in the local app. The table browser uses schema.mjs for approved quiz tables and the import catalog for live detail columns and registered lookups. Live queries may hit Vercel response-size or execution limits on large tables.

Local build check: set API_ORIGIN to a valid HTTPS vercel.app origin and run node hosting/build.mjs in a clean checkout. Only _site is for Pages. Never publish the repository root or the local snapshots. Do not add data or secrets to _site or _backend.

Deploy Quickfire runs tests and checks both build outputs on pull requests and pushes to main. The configuration job on main reports missing settings by name in the run summary. Manual runs offer Deploy or Test only. Deploy requires the settings above. Pull requests and Test only runs never deploy.

### Environment settings

Use Settings → Environments → github-pages for the Vercel credentials and provider secrets. Set API_ORIGIN as an environment variable or repository variable. The API origin and Supabase publishable key are public. The github-pages job publishes the validated artifact without receiving backend secrets.

## Quickfire admin access

Sign in with Google on the hosted site. A new account has no privileges. Verify the intended account under Supabase Authentication → Users and copy its UUID. In the Supabase SQL Editor, replace the placeholder with that UUID and run the following for that account only.

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"quickfire_role":"admin"}'::jsonb
where id = 'REPLACE_WITH_VERIFIED_UUID'::uuid and email_confirmed_at is not null
returning id;
```

Reload the site. To revoke access, use the same UUID with UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data - 'quickfire_role' WHERE id = 'REPLACE_WITH_VERIFIED_UUID'::uuid. The API checks the current Supabase user on each request. Never assign roles through user-editable metadata.

## Supabase import

Open **Import**. Select **Wikipedia URL**, **API · TMDB movies** or **API · REST Countries**, enter a URL or query, and choose **Preview entries**. The hosted app uses the existing Google admin check and server-side Supabase key. Local database imports also require a server key. The Wikidata query builder remains preview-only.

Wikipedia accepts language-specific /wiki/ and /w/index.php?title= links. Articles return the subject and optionally linked articles. Categories fetch successive pages of direct articles without recursing into subcategories. The importer requires a complete result before previewing it. Use a smaller source if it exceeds 10,000 rows or the 4 MB request limit. API searches use the provider results shown for that query.

Expand duplicates to see matches by stable key, source URL or normalized name (including aliases) against quiz_item and earlier incoming rows. Equal names can identify different people. Check skipped entries manually. Missing translations reuse an available name or page title. Deselect unwanted rows and choose one entity type for the selection.

In **Entries**, choose an entity type and at least one new row. **Map columns** opens the proposed destinations. Expand a field to edit it, then choose **Review changes and SQL** or **Review import**. Check the sample in **Confirm**. Mapped imports require explicit approval. Go back to edit the selection or mappings and repeat the review.

**Confirm import** asks for final confirmation, repeats the comparison and rejects a changed selection of eligible rows. Base imports create quiz_item records marked human_review. Existing answers are skipped. Category membership and CSV files stay unchanged. The check and insert are separate requests, so avoid simultaneous imports of overlapping sources. After a timeout, preview again before retrying.

After a successful Supabase import, the app opens the mapped detail table, or quiz_item for base imports. It filters by the imported stable keys and linked item IDs, using a temporary receipt in the current tab. Check how many entries were found and switch between affected tables or choose **Show all rows**. This count checks row presence. Inspect individual values in the row view. Refresh if PostgREST is still reloading the schema. The receipt is replaced on the next import and cleared on sign-out.

### Wikipedia list articles

Choose **Wikipedia URL → List or table entries**, paste a URL such as https://hu.wikipedia.org/wiki/Magyarország_városai and click **Find lists**. Review the counts and example titles. Select the city column(s) and leave county or other columns unchecked. The preview button resolves the selected titles and checks Supabase before confirmation.

Each table cell or bullet contributes its first eligible article link. Plain text, image-only links, missing pages and references are skipped. Counts show distinct linked titles per group before resolving redirects and combining selected groups. Review the selection for unusual layouts or multiple links in one cell.

### Enabling schema suggestions and mapped imports

1. Review [the migration](supabase/migrations/202610120001_import.sql) against your Supabase schema in staging. Apply it once as the table owner via the SQL Editor or your migration pipeline. Then apply the [trigger search path correction](supabase/migrations/202610120002_import_trigger_path.sql) if only trusted administrators can create objects in public. This allows triggers that inherit the import function’s search path to resolve predicate and other public tables. If the original migration is already installed, run only the correction. Deploy the API and Pages together. The GitHub workflow does not run database migrations. Until the RPCs are installed, only base fields can be imported.
2. Hosted requests require the verified Google admin described above. Keep the Supabase service key server-side. The local loopback server trusts the machine operator as administrator. Do not expose it or supply production keys on shared machines.
3. Preview a source, choose an entity type and inspect the entries table. The scrollable table shows all new entries and source fields. Choose the entity type to see proposed additions in execution order above the table. Each header shows its destination or whether it is ignored. The confirmation screen shows up to five selected records. For Wikipedia tables select the linked name column only. Neighboring cells supply values for that name. Repeated titles keep the first row in a column and later selected groups can override matching fields. Ordinary articles and categories supply a Wikidata ID when available. API imports use the fields returned by the provider adapters.
4. Choose **Ignore**, **Table column**, **Lookup + FK**, **Item attribute**, or **Existing fact** per field. Suggestions use names, sample types, the schema and previously applied mappings. Check the units and dates yourself. Numbers accept spaces as thousands separators and a comma or dot for decimals. Plain dates use YYYY-MM-DD. For facts choose an existing scalar predicate. Use a distinct attribute name for each property. The importer does not infer a fact's unit or validity period.
5. **Review changes and SQL** validates the selected values and shows the database-generated DDL. Inspect the samples, approve and confirm. Changing selected rows or mappings clears approval. To cancel, leave approval unchecked or cancel the final dialog. With all fields ignored, only base rows are written.
6. Refresh the table browser after PostgREST reloads. Applied plans and administrator IDs are recorded in quickfire_private.import_log. The mapping panel shows the last successful destination per provider, entity and field. Supported detail tables default to physical columns. Lookups, attributes and facts require explicit selection. For cities, county and postal code default to county and postal_code as text. Duplicate-only previews show read-only suggestions and never update existing rows.

Only allowlisted detail tables matching the entity type key and containing item_id support physical columns. New columns are nullable and inherit the existing table's access policies. Lookup creates a restricted qf_ref_NAME label table and a NAME_id foreign key on the detail table. Labels are matched exactly. No arbitrary SQL, drops, type changes or modifications to existing answers are supported. The migration assumes numeric quiz IDs and the repository's existing typed fact and attribute structure. Check required detail columns and constraints in staging. All mapped writes, DDL and audit entries share one PostgreSQL transaction. DDL can lock a table, so schedule large changes appropriately.

### Import history and reversal

After applying the two migrations above, run [202610120003_import_history.sql](supabase/migrations/202610120003_import_history.sql) as the same owner in the [Supabase SQL Editor](https://supabase.com/dashboard/project/yspgqxdtgcrtfyzgbxxq/sql/new). Installation leaves existing quiz rows untouched. GitHub Actions deploys the app separately. Refresh the importer after PostgREST reloads. Before installation, continuing without tracking requires an extra confirmation.

New Supabase imports record exact IDs and snapshots of the inserted quiz items, mapped details, facts and attributes in the same transaction. The private audit tables retain snapshots, administrator IDs, mappings, SQL and reversal records even after deletion. Restrict access to this data. Hosted history requires the Quickfire admin role. Local actions use the identity `local`. CSV imports are outside this history.

1. Open **Import history** and find the batch by number, date, provider and type. Expand **Audit trail** for previous reversals and the item IDs removed.
2. Choose **Preview reversal**. Inspect the entries, related rows, original mappings and SQL. Missing items, changed rows and incoming foreign keys from other records protect an entry. Additional or edited facts and attributes also protect the parent.
3. For an older logged import, choose **Review recovery**. Recovery requires matching source metadata, entity, creation time, batch size and transaction evidence. Database restores and changes can invalidate this evidence. Check the names and IDs manually. **Unlogged entries** shows possible matches for inspection only.
4. Back up the database before deleting. Check any external references or custom triggers since PostgreSQL foreign keys cannot describe every dependency. Type the displayed phrase and confirm within 15 minutes. This permanently deletes all eligible entries and their listed related rows. Tables, columns, shared lookup labels and protected entries stay in place.
5. The database takes short write locks, repeats the checks and rejects a changed plan. A failed transaction rolls back the deletions and audit event together. After a timeout, refresh history and check the audit trail before retrying.

Optional isolated PostgreSQL integration tests from the project root require npm registry access.

```sh
fixture=$(mktemp -d)
npm install --prefix "$fixture" --ignore-scripts @electric-sql/pglite@0.6.4
node scripts/check-import.mjs "$fixture"
node scripts/check-history.mjs "$fixture"
```

### Shared values in an import

Apply `supabase/migrations/202610120004_text_arrays.sql` after the history migration to enable PostgreSQL text arrays. In step 3 choose **Add shared column value** for each manually supplied field. Choose a column name and type, then enter the value for all selected new entries. Use commas to separate entries in a text list. Check the samples and SQL before confirmation. Existing rows are untouched. For mixed groups, select only rows that share the same values.

The CLI supports the same fields in the import config. For example, use the following when the category supports both labels. These labels describe the category and do not verify citizenship.

```json
{"manual":[{"name":"nationality","type":"text[]","value":["Hungarian"]},{"name":"occupation","type":"text","value":"inventor"}]}
```

### Duplicate checks by topic

Choose the target entity type in the importer or set `entity` in the CLI config. The initial untyped preview is provisional. The typed preview allows names and aliases shared with other types and reports those rows under `crossTopic`. Review the matches for people or objects that may already exist under another role. A matching stable key still blocks the row across all types. Source URLs also block duplicates except for Wikipedia table rows, which share a page. Same-type names, aliases, names with unknown type and repeated names within a batch also remain blocked. Changing the type requires a fresh preview.

## Bulk English and Hungarian name edits and aliases

The CLI and API support 1–500 edits at a time. Each edit has a unique `id` and at least one nonblank `hu` or `en` string or, for saved rows only, `addAliases`. Leave a language out to keep its current value. The agent key can edit drafts and preview proposed database changes. Only an administrator can save renames. Agents can confirm reviewed alias-only batches.

### Append aliases to saved answers

Apply `supabase/migrations/202612280001_bulk_aliases.sql` and then `supabase/migrations/202612280002_agent_aliases.sql` before deploying the updated API. POST to `https://quickfire-importer-api.vercel.app/api` with the usual authentication.

```json
{"route":"/bulk-edit/preview","input":{"entity":"general_item","edits":[{"id":"WP-Q42630","addAliases":["szibériai"]}]}}
```

Use the entity type and stable key, not the topic key or numeric ID. Provide 1–50 nonblank strings per row, each up to 512 characters without control characters. Alias-only edits preserve both display names and existing aliases. You may combine additions with a rename. Whitespace is collapsed and duplicates ignore case and Unicode composition but retain accent differences. Draft edits reject this field.

Inspect `changes[].after.aliases`, `duplicates` and `crossTopic`. Skip unchanged batches (confirmation returns No changes). Same-type conflicts block confirmation. The agent key receives a review code for alias-only batches. Renames still require an administrator. Repeat the same input with that code inside input and route `/bulk-edit/confirm`. The response contains batch and count. Verify saved aliases through /answers.

Run `node scripts/quickfire.mjs edit-review scripts/cat-aliases.json` to preview six Hungarian cat breeds.

### Before import

Run search, then add an `edits` array to your import configuration using the exact IDs returned by search. For example, `"edits":[{"id":"Q123","hu":"Magyar név"}]` illustrates the format. For table rows use the full `row:…` ID. Keep the original table title in one language and fill the other language. Run the normal CLI review. Check `editsApplied`, `missingTranslations`, the updated rows and duplicates. Table extraction stats describe the original scan. The edits are reapplied on confirmation and bound to the import review code.

The API route `/bulk-edit` takes `rows`, `edits` and an optional `entity`. It returns an updated Wikipedia draft with a fresh preview and writes nothing. Keep the returned rows or the edit configuration. There is no server-side draft storage.

### Saved names

Install `supabase/migrations/202610120005_bulk_names.sql` once after the import migrations. Saved edits target the full database stable key in one entity. For example, use the following as a deliberate duplicate test.

```json
{"entity":"color","edits":[{"id":"color:green","hu":"Fekete"}]}
```

Use `node scripts/quickfire.mjs edit-review edits.json` for a read-only comparison. Inspect changes, duplicate conflicts and allowed cross-topic matches. Same-topic conflicts block the entire batch. To apply valid edits, an administrator must review with their own credentials and run `node scripts/quickfire.mjs edit-confirm edits.json REVIEW_CODE`. A changed target, different administrator or changed batch invalidates approval.

Hosted clients POST the existing `{route,input}` envelope to `/api`. Use `/bulk-edit/preview` and `/bulk-edit/confirm` for saved records, adding `reviewCode` to the input only on confirmation. The server updates names and accepted names in one transaction, preserves extra aliases and records before and after values in a private audit log. Edited rows may block reversal of the original import. Check the saved values before retrying an interrupted write.

## Hungarian Wiktionary imports

Install migrations 202610120006 and 202610120007 in that order on a compatible Quickfire database. The first checks the existing game function before extending it. The second creates dictionary import batches, senses and relationship evidence. Neither migration imports words. Keep the four starter topics inactive until reviewed answers are available.

In **Import → Wiktionary · Hungarian words**, enter up to 25 headwords, or choose a category and page through its members. Choose English, Hungarian or both Wiktionary editions. Category membership comes from English Wiktionary even when the definitions come from the Hungarian edition. Expand each entry to inspect the analysis, definitions, labels, proposed relations and source revision links. Deselect unwanted entries, review the remaining selection, then confirm as an administrator. This saves unverified records only.

For the CLI, use `node scripts/quickfire.mjs search scripts/dictionary-example.json` or replace `search` with `review` to check saved spellings. To page through a category, use a config like `{"source":"wiktionary","category":"Hungarian compound nouns","edition":"both"}` and pass the returned `next` string as `cursor` on the next search. Other category values are Hungarian nouns, Hungarian verbs, Hungarian adjectives and Hungarian lemmas. Supply an optional `ids` array of new normalized spellings to limit a review. Administrators and agents can review and confirm with the same credentials, unchanged config and exact review code. Agent confirmations accept only Wiktionary source options, selected IDs and optional empty mappings. Apply migration 20261228170628 before enabling agent imports. Direct callers use the existing /search, /preview and /confirm routes with the same input and a reviewCode on confirmation. The server fetches the entries again and rejects changed selections or source revisions. No user-supplied SQL or row contents are accepted.

- Spelling is case-insensitive, NFC-normalized and accent-sensitive. Hyphens are preserved. Other topics, translations and synonyms never participate in dictionary duplicate checks. Multiword expressions, unrecognized templates and detectable inflection-only entries are skipped. The parser covers common templates, not every Wiktionary layout. Review the original revisions before verifying entries.
- English and Hungarian glosses stay separate. Each definition with explicit synonyms gets a draft group. Matching target spellings with compatible parts of speech are linked as unverified near-synonyms, including targets imported in later batches. Whole-entry suggestions and antonyms are recorded separately. They do not create playable synonyms.
- Letter estimates and vowel-based syllable estimates stay in the batch snapshot. Source-provided syllable counts can populate the word row. Missing or conflicting analyses need review, including affixes, registers, difficulty and safety labels. Word verification, sense review, group membership and topic activation are separate editorial tasks. Review register and exact versus near relationships before enabling a group.
- Check `dictionary_import_batch` and `dictionary_word.import_batch_id` for receipts. Dictionary batches use a separate audit log and are outside the ordinary import history reversal workflow. Never retry a timed-out confirmation without a fresh preview.
- Wiktionary contributors supply the source material under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The importer adapts wiki markup into glosses and metadata. Preserve revision links and attribution when republishing.

### Read-only table search

Use the Quickfire agent key with the hosted POST endpoint.

```json
{"route":"/table-search","input":{"table":"city","filters":{"county":["Győr-Moson-Sopron","Vas","Zala"]},"pageSize":50}}
```

All allowed quiz tables and catalogued lookup tables support this route. The agent key can read their rows across pages. The admin dashboard route stays restricted. Use `/catalog` for current detail fields. Each match has a `row` and, for linked item IDs, an optional `item` with names and aliases. Literal `search` checks row values and linked names. Text ignores accents and case. Filters compare exact values, matching any of up to 50 choices per column and all supplied columns (up to 16). Page numbers start at 1, with 50 rows by default and 100 maximum. The service scans live batches for exact totals, so large tables may take longer.

### Cooperative board-game discovery

Use the hosted CLI search and review stages with this configuration after deploying the provider.

```json
{"source":"tarsasjatekok","q":"kooperativ","page":1,"entity":"board_game"}
```

Follow numeric `next` pages until null. Review `held` separately. Source slugs and URLs identify listings, not necessarily distinct games. Merge alternate editions during review and check the rules for a shared outcome in standard play. The default mappings save only source_slug and play_styles. Leave shared_outcome, release_year and original_title unknown without evidence. The provider returns listing titles only. Check Hungarian localization and missing translations before selecting explicit fresh IDs. Search and review do not confirm imports.

### Publish reviewed cooperative questions

Send the agent-authenticated hosted route `/review-question` with `topicKey` (hu_ prefix), `title`, `titleEn`, `prompt`, `type` (board_game) and `keys` (1–100 distinct TJ- stable keys). Inspect the selected items. To create a new topic, send the same input with its `reviewCode` to `/publish-question`. This verifies only the selected shared-outcome items, links a new category and checks the active answer pool in one transaction. Existing topics cannot be overwritten. On an uncertain result check /questions and /answers first. The game also requires a Hungarian topic allowlist entry.

For an automatic cooperative game review use `{"source":"tarsasjatekok","q":"kooperativ","entity":"board_game","allPages":true}` with the CLI review command. The hosted search returns bounded batches of pages. The CLI follows next until null, rejects repeats or gaps, records sourcePage and deduplicates by source slug before database review. Omit allPages for the original single-page response. A cooperative tag alone does not establish a shared win condition.

Large allPages reviews above 5,000 candidates or 2.5 MB combine multiple read-only previews. They return fresh indices without an approval code. Use individual pages for mapped reviews and confirmations.

### Approve pending cooperative game answers

Use the hosted agent route `/review-answers` with `topicKey` set to `hu_cooperative_board_games` and `keys` containing 1–10000 distinct TJ- keys. Only uncategorized pending cooperative records qualify. Send the unchanged input plus the returned `reviewCode` to `/approve-answers` after approval. Verification and category links commit together only if the resulting answer pool matches. The source tag and shared_outcome remain unchanged. After uncertain responses recheck /answers before taking further action.

The same review and publication routes accept WP-Q keys for plant_species (hu_flowers) and city (hu_cities_west, hu_cities_south, hu_cities_north). A city selection must match the full three-county group in the current catalog. Check the returned names and counties before approval.

The question review and publish routes also accept hu_professions (profession), hu_sports (sport) and hu_spoken_languages (language) with up to 100 distinct WP-Q keys. Sports can reuse quickfire-olympics keys. Apply the topic_selection migration first.

## Reviewed API topics

For a new Hungarian question with a fixed answer set, send /review-question with topicKey hu_api_<slug> (2–52 lowercase ASCII letters, digits or underscores starting with a letter), title, titleEn, prompt, type (one catalog entity type except dictionary_word) and keys (1–100 distinct saved stable keys). Check every returned answer. Send the unchanged input plus reviewCode to /publish-question. The API verifies pending answers and activates the exact pool under general_knowledge in one transaction. The game recognizes this category and topic pair automatically. Existing specialized routes retain their checks.

## Compact question sessions

Use authenticated POST /api with route /import-session/prepare and input {draft:{topicKey,title,titleEn,prompt,type,keys},expected,source:{q,titles},edits}. Keys are optional saved stable keys. Source is optional for saved pools. Use a Wikipedia URL with titles or a category, optionally links:true. Wikipedia batches follow redirects and page automatically. Limit the combined selection to 100 and one catalog type. Use existing mapped imports for detail fields and other providers, then pass saved keys. Specify edits by Wikidata ID or original article title with hu, en and aliases. Use /import-session/create, /collect and /analyze for separate steps under the same prefix.

Use sessionId for status, resolve, commit, review, publish and verify. Resolve accepts edits or exclude (source IDs). Inspect details:"issues" or details:"rows" with page (25 rows). Commit requires the ready reviewCode and returns the tracked receipt and a fresh publication code. Publish requires that new reviewCode. Verify checks the active catalog, pool, aliases and normalized keys. Reconcile uncertain responses via status before proceeding. If committed without a publication code, use review. Do not retry writes blindly.

Use /search-questions with query for lexical similarity. /search-answers accepts names, keys, ids (Q IDs), urls, entity, category, fuzzy, page, pageSize, countOnly or compact:false. It matches aliases exactly after folding and fuzzy matches primary names. External name matches are informational for distinct source identities. Review factual eligibility separately.

Use /questions-compact for active [topic_key,prompt] pairs. POST /import-session/batch with action prepare and items (1–10 distinct drafts in session prepare format). Add names to specify the exact expected answer manifest. Without source or keys the backend resolves names in the specified type. With either it checks every proposed identity against the manifest. Missing, ambiguous, repeated and unexpected members block that item. Resolve ambiguous names with explicit stable keys. Results follow input order. For commit and publish pass items containing sessionId and the current reviewCode. For status, review or verify pass sessionId only. Each item is independent. Check status after uncertain writes. No batch-wide rollback.

Preparation, analysis and resolution block pending records linked to active categories with cross-topic-activation, the saved key and affected topic keys. No commit code is issued. Verified reuse and unrelated same-name records remain eligible. The publication transaction independently checks current links.

Gameplay rotation is separate from answer categories. In session drafts provide category (geography, science, history, language, literature, transport, sports, everyday, food, nature, entertainment, music) and a reusable lowercase subcategory slug. Review the suggested pair at preparation. For /rotation-catalog read [topic key, category, subcategory] rows. Send items of {topicKey,category,subcategory} to /rotation-review, inspect previous values and send unchanged items plus reviewCode to /rotation-confirm. Read back the catalog.

For Wikipedia sessions provide titles plus the independent names manifest. Preparation resolves canonical redirects and unique hyphen, dash and apostrophe variants, discovers stored identities, and checks for unambiguous legacy matches with the same type and both names. Inspect unresolved titles or ambiguous-saved issues. Batch verify returns the live rotation pair and fails when it differs from the saved draft.
