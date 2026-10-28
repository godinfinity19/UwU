# Films, made from code

The brand's commercials are built here: the world in Blender from Python, the voice, score and
effects with ElevenLabs, and the cut, grade and mix in a small engine of our own, so every frame
and every sound can be made again from this folder. The first film is **CHANNELS** (47 s,
2.39:1, 1920×804, 24 fps): the first automation was a channel carved in clay; UwUMat9 is the clay.
The script, shot list, look and sound plan are in `channels/BIBLE.md`.

| Path | What it is |
|---|---|
| `engine/assemble.py` | Edit list (JSON) → graded frames → ProRes 422 HQ and H.264 encodes, a contact sheet and `qc.json` (frame-difference spikes inside a shot, where a cut should be the only jump) |
| `engine/sources.py` | What a shot can be: a still with a sub-pixel camera move, **flow** (light arriving along the channels, from a lit plate, an unlit plate and a flow pass; per shot, how much glow and fresh-edge light the comp adds, since a wide lake needs far less than a thin channel, and a flicker for a fire), **carve** (a groove opening, then the light rushing in), **glass** (a product screen on a pane over a defocused plate), **zoom** (nested plates for the god's-eye pull-out, with the logo's colours rising through the island's mask) |
| `engine/grade.py` | The look as a colourist's node tree: ACEScct contrast, split tone, saturation, density, halation, bloom, vignette and grain; per-channel steps baked into 16-bit tables |
| `engine/mix.py` | Cue sheet → VO, music, effects and ambience stems, ducking, and masters at −14 LUFS / −1 dBTP (web) and −23 LUFS / −2 dBTP (broadcast), with its own true-peak limiter |
| `engine/eleven.py` | The one door to ElevenLabs (the key comes from `ELEVENLABS_API_KEY`, never a file) |
| `engine/google_check.py` | Which door to Google's image and video models opens, with free calls: AI Studio's Gemini API (a network secret adding `x-goog-api-key`, or `GEMINI_API_KEY`) and Vertex AI (a network secret of type "GCP access token" holding a service-account key; `--project`). Each refusal becomes the one thing to fix |
| `channels/world.py` | The clay world: the island is the logo's traced outline (`../eco-factory/logo_outline.json`), the star is the lake, the channels carry light to five lives; shots and passes |
| `channels/render_all.py` | Every plate the cut needs, one Blender session per shot |
| `channels/capture.cjs` · `replace.json` | The two product screens, from the app's design preview, with the fixtures' sample names replaced by the film's story names |
| `channels/type.py` | The end card's three type layers |
| `channels/cut.py` | The timeline: `edit.json` (picture) and `cues.json` (sound), both from one list of cuts |
| `channels/vo.py` · `music.py` · `sfx.py` | Generation of the voice (George, `eleven_v4`, three takes a line, each checked by speech recognition), the score (a composition plan whose sections end on the cut's beats) and the effects |
| `channels/audio/` | **The takes in the cut**, kept because they were paid for: 8 VO lines, the score, 20 effects and the sonic logo |
| `fetch_assets.py` | Downloads the face (IBM Plex Sans Arabic, OFL) and the studio HDRI (Poly Haven, CC0) into `assets/` |

## Make the film again

On a machine with Blender 5.2, Python 3.13, ffmpeg and the app's dependencies (`cd app; npm ci`):

```powershell
$film = "app/scripts/film"; $work = "$env:TEMP\film-channels"
pip install -r $film/requirements.txt
python $film/fetch_assets.py
# 1. plates (builds work\channels.blend first); --gpu uses OptiX/CUDA, --samples raises the CPU budget
python $film/channels/render_all.py $work --blender "C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --gpu --samples 256
# 2. the two screens: in app/, run `$env:UWU_DESIGN_PREVIEW=1; npx next dev -p 3100`, then
node $film/channels/capture.cjs $work/ui workflow,runs en $film/channels/replace.json 1200 800 2.4
# 3. type, timeline, sound, picture
python $film/channels/type.py $work/type
python $film/channels/cut.py $work
python $film/engine/mix.py $work/cues.json $work/mix
python $film/engine/assemble.py $work/edit.json $work/final
```

The first cut was rendered on four CPU cores in the cloud sandbox: about two minutes a plate at
28 samples (longer for the 3600-pixel god's-eye plates) and 22 minutes for the assembly. A GPU
final at 256 samples changes only the noise under the denoiser; the cut, the timing and the grade
stay the same because they come from `cut.py` and `look.json`.

**Check every shot before a full assembly** (`ME-67`): grade its key frames and measure the clipped share, the mean light and the largest change between two frames; the assembly's own `qc.json` and contact sheet come after, not instead.

Tests: `python -m unittest discover -s app/scripts/film/engine -p "test_*.py"`.

## What the film may and may not say

- **Nothing unbuilt is shown working** (ADR-058). "We'll shape it with you" is the service the FAQ
  describes; "watch every drop" is the Runs page. The screens are the real product with sample
  names; no numbers, no customers, no third-party logos.
- **The logo's colours are the only colour** (ADR-093): the light in the channels and the island's
  last tint are the logo's gradient; the clay is raw terracotta.
- **The name is said "Oo-woo-mate"** (UwU + mate; the 9 stands for the e) and written UwUMat9.
- **Eleven Music on a self-serve plan is for online use only.** The score may not go into a TV or
  radio master; a broadcast cut needs an Enterprise licence or another score. The voice and the
  effects are cleared for both.

## Changing the sound

`vo.py`, `music.py` and `sfx.py` write new takes into the work folder, never over `audio/`: a take
replaces one in `audio/` only after someone has listened to it. `vo.py` writes `vo_report.json`
with what speech recognition heard in every take and when each word starts, which is how the cuts
were placed (`audio/vo/vo_report.json` is the first cut's).
