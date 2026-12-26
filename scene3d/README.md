# scene3d: the 3D basecamp

A small 3D world shown at the top of Today. It only displays state the app gives it. It never reads or writes app data, never calls the network, and the app works the same without it.

- `basecamp.js` is the entry (ES module). It may import sibling files in this folder and `../vendor/three/three.module.min.js`. Nothing else.
- `index.html` loads it lazily with `import('./scene3d/basecamp.js')` after Today's lists are on screen.
- `preview/scene.html` is a playground with sliders and sample data.

## API

```js
import { mount, supported } from './scene3d/basecamp.js';

supported()                      // true when a WebGL2 context can be created (cheap, no three.js work)

const camp = await mount(host, {
  mode: 'hero',                  // 'hero' | 'full'
  reducedMotion: false,          // true: draw single frames only when something changes
  insets: {top:0, right:0, bottom:0, left:0},   // CSS px of the host covered by app UI
  onTag(name) {},                // full mode: "Open" was pressed on a tag. name: 'score' | 'streak' | 'credits' | 'you' | 'cantmiss' | 'emails'
  onLost() {},                   // the WebGL context is gone for good; the app shows its fallback
  debug: false,                  // true adds camp.debug, used by the checks in preview/scene-shot.mjs
});                              // resolves after the first frame is on screen; rejects if it cannot start

camp.update(state)               // cheap and idempotent; the app calls it after every render
camp.setMode('hero' | 'full')
camp.setInsets({top, right, bottom, left})
camp.setRunning(bool)            // false: no frame loop (another tab or a sheet is open)
camp.info()                      // {mode, running, frames, calls, triangles, geometries, textures} for checks
camp.destroy()                   // frees GPU memory, observers and listeners; removes its DOM
```

### Moving the host

The app rebuilds its page often and puts the host back into a new parent each time, then calls `update()`. So `update()` checks the host's parent: when it is not the one the last frame was drawn in, it draws one frame before it returns, also when not running and under reduced motion. The canvas must never be on screen empty or stale after a move. `setMode`, `setInsets` and a size change redraw the same way.

### DOM rules

- `host` is a positioned box that the app sizes with CSS. The module adds exactly one child, `.b3d-root` (absolute, inset 0), holding the canvas and the tag layer. It adds one `<style id="b3d-css">` to `<head>`, with every selector under `.b3d-root`.
- The app may move `host` to another parent or resize it at any time. The module follows with a ResizeObserver. It must not assume a parent.
- The only global listener allowed is `visibilitychange`. Everything else is on `.b3d-root`.
- Text from the app (the session label) goes in with `textContent`, never as HTML.
- The canvas is `aria-hidden`. In hero mode `.b3d-root` has `role="img"` and an `aria-label` that says the state in one sentence. In full mode it has `role="group"` with the same label, so a screen reader can reach the tags. Tags are real buttons, at least 44px to hit.

### Modes

- **hero**: a picture. No tags, no camera control and no pointer handling: the app lays its own tap target over it, so the module must not stop clicks, scrolling or swipes. A slow idle drift is the only camera motion. At most 30 frames a second.
- **full**: the explorable view. Tags are shown. Drag orbits within limits (about ±50° around, 4° to 28° up), wheel or pinch zooms a little. Tapping a tag or its object selects it: the camera glides to it and the tag grows to show its detail line and an "Open" button. Pressing "Open" calls `onTag(name)`. Tapping empty ground returns to the overview. The app owns the Escape key and the Close button. `.b3d-root` has `touch-action:none` here. Up to 60 frames a second.

Frames are drawn only while running, on screen (IntersectionObserver) and the page is visible.

### Camera

The camera fits itself to the host. The summit, the hiker and the camp must be inside the part of the host not covered by `insets`, at every aspect ratio from 0.45 (tall phone, full) to 6 (wide laptop hero, for example 1700 by 300). No edge of the world may show, at any orbit angle or zoom.

## State

Every field is optional. `null` or missing means unknown: keep the last known value, or a neutral look if there never was one, and show no tag for it. Unknown must never look like bad news (no dead fire because the streak has not loaded). No combination of values may throw.

| Field | Type | Shown as |
| --- | --- | --- |
| `now` | ms or Date, default the device clock | Sky, sun or moon, stars, light, season |
| `score`, `goal` | 0 to 100, goal default 70 | Trail markers lit up to the score. Camp at the goal height raises its flag when reached. Summit beacon at 100 |
| `streak` | days | Size of the campfire. 0 is a cold fire ring |
| `shields` | 0 to 3 | Shields on a rack by the tent |
| `credits` | minutes, can be negative | Lit lanterns on the line, one per 10 minutes, six in all |
| `sleepHours` | hours last night | Haze. 8 or more is clear, 4 is thick |
| `session` | `null` or `{energy:'DEEP'|'FOCUS'|'LIGHT', label, startedAt}` | Hiker climbs to the score height with a ring in the energy color. `null`: sits by the fire |
| `doneToday` | count | When it rises between two updates, the hiker cheers with a burst of sparks. Never on the first update |
| `campTier` | 0 to 4 | How built-up the camp is (below) |
| `trophies` | count | Pennants on a line, 12 at most |
| `cantMiss`, `overdue` | counts | Notes pinned on the notice board, 6 at most. A red note when `overdue` is above 0 |
| `emails` | count | Mailbox flag is up when above 0 |
| `load` | `'ok'` \| `'tight'` \| `'over'` | `'over'`: dark clouds around the summit |
| `coffeeMg` | mg of caffeine today | A mug on the log steams when above 0 |
| `onBreak` | boolean | A hammock hangs between two pines |
| `detail` | `{score, streak, credits, you, cantmiss, emails}`, each a short string | The detail line of a selected tag. A missing one shows no line |
| `season` | `'winter'` \| `'spring'` \| `'summer'` \| `'autumn'` | Default: from the month of `now` |

Energy colors: DEEP `#818CF8`, FOCUS `#FBBF24`, LIGHT `#6EE7B7`.

Camp tiers. Each adds to the one before:

| Tier | Level | Camp |
| --- | --- | --- |
| 0 | 1 to 4 | Tent, fire ring, one log, lantern line, notice board, mailbox |
| 1 | 5 to 9 | Second log seat, wood pile, stump with an axe |
| 2 | 10 to 19 | Cooking tripod with a pot, backpack and crates |
| 3 | 20 to 29 | Canoe on the lake shore, signpost, drying line |
| 4 | 30 and up | Small log cabin with a lit window, flagpole |

Tag wording (full mode), sentence case, numbers from state:

- `score`: "Camp 70 · 24 to go", "Camp 70 reached", "Summit reached"
- `streak`: "12 day streak", "Fire is out"
- `credits`: "38 min left", "Lanterns out"
- `you`: "Resting", or "Deep · 0h37 · label" with the time counted from `startedAt`
- `cantmiss`: "3 can't miss", or "3 can't miss · 1 overdue". Hidden at 0
- `emails`: "2 emails to answer". Hidden at 0

## Budget

- 150 draw calls and 200,000 triangles at most. One light casts shadows, refreshed at most every fourth frame. Four point lights at most.
- Device pixel ratio capped at 2. No post-processing passes. No images or models from the network: everything is built in code.
- No allocations inside the frame loop.
- `webglcontextlost` is handled: free what was on the GPU, wait a few seconds of visible page for the restore, then rebuild. A phone can drop the context every time the app goes to the background, so any number of restores is fine. `onLost` is called only when a restore does not come or the rebuild fails.
- After `destroy()`, `renderer.info.memory` is back to zero and no timer, observer or listener is left.
