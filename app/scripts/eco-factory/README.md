# The hero's automation factory (ADR-086)

The landing page's hero is a 3D factory built in Blender **from this folder's code**: the
UwUMat9 logo as a ceramic slab, a curved belt with four processing gates, a feed arm and a
receiving arm, and task cubes (blank → gear → branch → stop → done). The brief it follows is the
owner's production pack (`UwUMat9_Blender_Production_Pack/`, kept outside git).

| File | What it is |
|---|---|
| `factory/` | The build, from data: `config.py` holds every size and timing; `build.py` makes the scene "UwU Automation Factory" (it deletes only what an earlier build made, so it is safe in a file with other work) |
| `factory/moods/white.json` · `dark.json` | Each mood's palette, world, finishes and lights, on the same meshes, rig and camera |
| `run.py` | Builds in the open Blender (UI or MCP's `execute_blender_code`) |
| `render.py` | Builds headless and renders a still, frames, the loop, reference views, or saves the `.blend` |
| `trace_logo.py` → `logo_outline.json` | The logo's outline, traced once from the brand PNG (smoothed; the star is a hole) |
| `encode.mjs` | The loop's PNG frames → `public/brand/eco-hero.webp` (1120 and 640 px), `eco-hero.webm` (VP9 with alpha), previews, and `stamp.json` |
| `qa.py` | Frame count, loop seam, alpha halos, contact sheets |

## The loop

12 s at 60 fps (frames 0–719; frame 720 must equal frame 0). 0–6 s the arms work while the belt
stands still; 6–11 s the belt moves one pitch in two halves, and in the dwell between them every
cube changes state **behind closed gate doors**; 11–12 s everything holds. Cubes appear and leave
only behind the stations' shutters. Nothing is swapped in sight, so the loop closes by construction.

## Rebuild the hero

```powershell
$blender = "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
$frames = "$env:TEMP\eco-factory\seq-white"
& $blender -b --factory-startup -P app/scripts/eco-factory/render.py -- sequence --out $frames --engine CYCLES --size 1120 --samples 64
python app/scripts/eco-factory/qa.py count $frames --first 0 --last 719 --validation 720
python app/scripts/eco-factory/qa.py seam  $frames --first 0 --validation 720
cd app; npm run eco:hero -- --frames $frames --preview-dir "$env:TEMP\eco-factory\preview"
```

About an hour on an RTX 5060. `encode.mjs` starts the web loop on `fromFrame` from
`src/app/_site/eco/still.ts`, so the still and the video's first frame are the same picture, and
writes the stamp last; `still.test.ts` then holds every source to it (ISSUES `ME-36`).

**A render stamps its own mood only.** A sequence's `manifest.json` hashes the build, its entry
points, the logo and `moods/<mood>.json`; the site is light only, so its stamp holds
`moods/white.json` and retuning Dark never makes the site's loop stale. Any other change under
`factory/` does: render White again.

**Before a long render, run the commit gate on what it will stamp** (`gitleaks git --staged`).
A file whose name says key, token, secret or password, written in a manifest beside its hash,
reads as a credential to gitleaks, and renaming it afterwards means rendering again (`ME-41`).

Other outputs: `render.py -- still --out hero.png --engine CYCLES --size 2400 --samples 256
--frame 168 [--mood dark]`, `-- views --out <dir>` (front, side, back, top, three-quarter of
the same meshes), `-- blend --out UwUMat9_Automation_Factory.blend`. The pack's Dark loop is a
`sequence --mood dark` (32 samples are enough); encode its previews with throwaway `--out` and
`--stamp-out` so the site's files and stamp stay as they are.

Tests: `npm run eco:test` (encoder), `python -m unittest discover -s app/scripts/eco-factory -p "test_*.py"`.

**Blender MCP:** build headless. A build run from MCP's timer stopped the addon's server in the
open Blender once (ISSUES `ME-39`); `run.py` no longer switches the window's scene, and
`render.py` does it only in a background Blender.
