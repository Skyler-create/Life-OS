# Preview: the app with sample data, no sign-in
Runs `index.html` unchanged against invented data (`fixtures.js`). It cannot reach the real database. Needs Node 18+.

Open it in a browser (same command on Windows Command Prompt and bash, from the repo folder):

    node preview/serve.mjs

Then go to http://127.0.0.1:4173/preview?scenario=normal (also: clocked-task, clocked-general, overfull, empty, new-user-nulls, vacation, edges, failed). Add `&view=tasks` for another tab, `&now=2027-02-09T22:30` for another time.

Take screenshots, phone and desktop (first time on Windows: `npm install -g playwright` then `npx playwright install chromium`):

    node preview/shot.mjs --view today --scenario all --out shots

Exit code 1 means a page error, console error, stuck load or outside request. More options are at the top of `shot.mjs`.
