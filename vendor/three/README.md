# three.js (vendored)

Version 0.185.1, MIT license (see LICENSE). Used only by `scene3d/` for the 3D basecamp on Today.

The two files are copied unchanged from the npm package `three@0.185.1`, folder `build/`:

| File | sha256 |
| --- | --- |
| three.module.min.js | 86bcee248b64f44bcfc23c331ae74619061957d59cab040171dcb6fb5900beb6 |
| three.core.min.js | 05b2609338c76cd65daf74f3ac515bc9a5045e1b3b33edc07d8c9bd55250fa90 |

`three.module.min.js` imports `./three.core.min.js`, so keep both in this folder.

To update: `npm pack three@<version>`, copy the same two files and LICENSE, update this table, then run the checks in `preview/README.md`. 0.185.1 is the last release that ships minified builds.
