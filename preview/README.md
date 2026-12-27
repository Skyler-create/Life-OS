# Preview: the app with sample data, no sign-in
Runs `index.html` unchanged against invented data (`fixtures.js`). It cannot reach the real database. Needs Node 18+.

Open it in a browser (same command on Windows Command Prompt and bash, from the repo folder):

    node preview/serve.mjs

Then go to http://127.0.0.1:4173/preview?scenario=normal (also: clocked-task, clocked-general, overfull, empty, new-user-nulls, vacation, edges, failed). Add `&view=tasks` for another tab, `&now=2027-02-09T22:30` for another time.

Take screenshots, phone and desktop (first time on Windows: `npm install -g playwright` then `npx playwright install chromium`):

    node preview/shot.mjs --view today --scenario all --out shots

Exit code 1 means a page error, console error, stuck load or outside request. More options are at the top of `shot.mjs`.

## The 3D camp on Today

`shot.mjs` takes `--scene stub|real|none|off|fail` (default `stub`):

- `stub`: `preview/scene-stub.js`, a flat picture with the same API as the real scene. Fast, needs no WebGL.
- `real`: the real scene in `scene3d/`, drawn by software WebGL. Slow, so add `--jobs 1`.
- `none`: a browser without WebGL2. `off`: the setting is off. `fail`: the scene cannot start. All three must show Today as it is without the scene.

The scene on its own, with a control for everything it can show: run `node preview/serve.mjs` and open http://127.0.0.1:4173/preview/scene.html

Its checks (camera fit, draw budget, random input, cleanup, lost context and more):

    node preview/scene-shot.mjs check list
    node preview/scene-shot.mjs check all

