# Long to Shorts pictures

The workflow page's three pictures, built from code in Blender and rendered once per platform (ADR-116):
`hero` (a vertical short in front of the long video it was cut from), `stack` (three clips fanned, for full
automation) and `screen` (the long video with its cuts, for one video by its link; YouTube only).

No platform logo is ever rendered. Each picture keeps a plate square to the camera, `render.py` writes where it
lands in the picture to `app/src/app/(dashboard)/workflows/long-to-shorts/lts-art.json`, and the page lays the
official logo there (`art.tsx`). The colours are `lib/platforms/brand.ts`'s, measured from the platforms' own
files; `brand.test.ts` fails if `render.py` and `brand.ts` disagree.

## Render

1. In Blender (5.x), with the BlenderMCP add-on enabled: 3D view sidebar (N), BlenderMCP, "Connect". It listens
   on `127.0.0.1:9876`. Your open file is never touched: every piece is a scene of its own (`UWU-LTS-<piece>`).
2. One piece per command (six pictures, about a minute on the GPU; never one long job, ISSUES `ME-39`):

   ```bash
   node app/scripts/lts-art/bridge.mjs piece hero <outDir>
   node app/scripts/lts-art/bridge.mjs piece stack <outDir>
   node app/scripts/lts-art/bridge.mjs piece screen <outDir>
   ```

3. To the page's sizes: `python -I app/scripts/lts-art/webp.py <outDir> app/public/brand/lts`
4. Remove the scenes from Blender: `node app/scripts/lts-art/bridge.mjs cleanup`

Headless works too, where `blender` may run: `blender -b --factory-startup -P render.py -- <piece> <platform> <out.png>`.

A change to a piece's camera, plate or size means all of its platforms and `lts-art.json` again (ISSUES §3).
