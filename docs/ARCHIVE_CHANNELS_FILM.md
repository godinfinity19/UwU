# CHANNELS, the first brand film: where it went, and what we kept

> On 2026-11-05 the owner moved the cloud session's film work out of the project ("isolate it, we
> will come back to it later, or take the important information and delete it"). It never reached
> `main`. This note is the map, and it keeps what matters from it.

## Where it lives

- **Branch `archive/channels-film`**, head `2011e54` (2026-10-28 19:47 UTC), on `origin`. These
  are the eight commits the cloud session pushed as `claude/wonderful-mayer-d73bs4`
  (2026-10-27 15:26 UTC to 2026-10-28 19:47 UTC): 63 files, 5,374 lines added, nothing under
  `app/src`.
- To look: `git fetch origin archive/channels-film && git switch -c look archive/channels-film`.
  Never merge it whole: its `ISSUES.md`, `ROADMAP.md` and `SESSION-LOG.md` changes conflict with
  `main`. Take what you need by path (`git checkout archive/channels-film -- app/scripts/film`).
- **Ids it used, burned on `main`:** `ADR-094`, `W-44`, `ME-63` to `ME-70`. They come back with
  the work if it returns.
- **A known false alarm (ISSUES `INF-15`):** TruffleHog (`--only-verified`) reports a 40-character
  test function name in `app/scripts/film/engine/test_google_check.py` (line 42, commit `2011e54`)
  as a working Lob key; the project never used Lob. It turned one CI run red on 2026-11-05 and comes
  back in any full-history scan (`npm run scan:live`). How to silence it is the owner's call.
- **Outside git:**
  - the 38-frame storyboard of "A Day in London", made by Codex on 2026-10-28 in
    `D:\UwU Ads\CHANNELS_London_v1`;
  - the three London visions, each with a prototype prompt, a master prompt and 38 frame prompts:
    https://claude.ai/artifact/J6WCsjvzCt9LkbFgjMUSo9 (private);
  - the photoreal master prompt (story, look, five characters, nineteen shots):
    https://claude.ai/artifact/LnTW3FWfoPACtKxCTYPjSv (private).

## What it contains (paths on the branch)

| Area | Paths |
|---|---|
| The engine: cut, grade, mix and QC from JSON | `app/scripts/film/engine/` (`assemble.py`, `grade.py`, `mix.py`, `sources.py`, `eleven.py`, `google_check.py`, two test files) |
| The film | `app/scripts/film/channels/`: `world.py` (the clay world in Blender), `cut.py` (one timeline for picture and sound), `capture.cjs` (the product's screens), `vo.py`, `music.py`, `sfx.py`, `type.py`, `render_all.py`, `BIBLE.md` |
| The paid takes | `app/scripts/film/channels/audio/` (3.3 MB): George's eight lines on `eleven_v4`, the Eleven Music score, 20 effects and the sonic logo |
| Set-up | `app/scripts/film/README.md`, `requirements.txt`, `fetch_assets.py` (free assets, checked by hash) |
| Docs | `ADR-094` and its amendment, `W-44`, `ME-63` to `ME-70`, notes in `REMASTER-PLAN/HANDOFF.md`, session blocks |

## What we kept

### The company, in the film's words

- **The idea.** In the owner's words: "we are a clay-like environment, any workflow anyone can
  imagine." The customer tells us what repeats in their life. We shape the channel with them. They
  watch every drop from one calm place.
- **The name** is said "Oo-woo-mate". The line is "Control the Eco" (ADR-082). The only colour is
  the logo's own (ADR-093).
- **The voice-over** (George, an ElevenLabs premade voice, warm British storyteller, `eleven_v4`):
  1. Long before machines, someone carved a channel in clay... so the water would find its own way.
  2. Every life still runs on channels.
  3. Medicine, at eight. Bread, before dawn. The next patient, on time. A field, never thirsty. Every guest, answered.
  4. You were never meant to carry the water.
  5. You were meant to shape where it goes.
  6. Tell us what repeats in your life. We'll shape it with you.
  7. Then watch every drop, from one calm place.
  8. Oo-woo-mate. Control the Eco. (On screen: UwUMat9 · Control the Eco · uwumat9.com)
- **What a film may say** follows the site (ADR-058):
  - "We'll shape it with you" is the real service: we design the workflow with the customer and
    install it on their engine.
  - "Watch every drop" is the runs view.
  - Nothing unbuilt is shown working: no numbers, no customers, no third-party logos.
  - The screens are the real product with sample names.

### Rules for any future film (ADR-094)

1. **A film is code.** Picture and sound are cut from one timeline, so a cut moved once moves the
   light, the effects and the music together.
2. **Paid takes are committed.** The credits that bought them expire, and a new generation never
   comes out the same. Renders, mixes and encodes are rebuilt from the code, never committed.
3. **The licence is part of the film** (`W-44`). On a self-serve plan, Eleven Music is for online
   use only: YouTube, social media and the site. A TV or radio cut needs another score or an
   Enterprise licence. The voice and the effects may go to broadcast on a paid plan.
4. **The owner's verdicts.**
   - The clay maquette was rejected: "a Lego world, not a professional ad that would come out of a
     company like OpenAI".
   - The next look is photoreal and modern, in a city: London in 2026, with technology as it
     already is, like Google's Project Astra film.
   - The three visions:
     - **A Day in London**: handheld, documentary. Recommended.
     - **Canal Light**: anamorphic, the Regent's Canal at golden and blue hour.
     - **Night to First Light**: the city at night, to a pink dawn.

### Lessons (`ME-63` to `ME-70`)

- **`ME-69`:** a style is approved from one frame before any production. One picture takes
  minutes; the two rejected cuts took hours.
- **`ME-70`:** options differ first in their world (place, time, people), taken from the owner's
  references and the brand's audience, a modern technology company. They do not differ only in
  camera or grade.
- **`ME-64`:** a tool called a limiter is not a ceiling until it is measured. The first master came
  out at −9 LUFS and +0.8 dBTP instead of −14 and −1.
- **`ME-66`:** time one frame at preview settings before queuing a render.
- **`ME-67`:** review each shot alone, graded, as soon as it renders, not after the full assembly.
- **`ME-63`:** never `pkill -f` a pattern that matches your own command line.
- **`ME-65`, `ME-68`:** Blender drops a datablock with no users when it saves, and `matrix_world`
  is right only after `view_layer.update()`.

### How the tools reach image and video models (as the branch recorded it on 2026-10-28)

- **ElevenLabs' Image & Video API** (`/v1/flows/*`) needs a Pro plan. On the owner's Creator plan
  it answers 402 `paid_plan_required`.
- **A Gemini API key** goes in the header `x-goog-api-key` for
  `generativelanguage.googleapis.com`.
  - Veo 3.1's previews shut down on 2026-10-22. Gemini's video model is `gemini-omni-1.1-flash`
    (first and last frame, 16:9 or 9:16), and its newest image model is
    `gemini-nano-banana-2.1`.
  - Google rejects an unrestricted Cloud API key on the Gemini API.
  - Cloud welcome credits from after 2026-03-02 do not pay for it.
- **Vertex AI** (renamed Gemini Enterprise Agent Platform, still `aiplatform.googleapis.com`) is
  the other door, through a service account.
- **`engine/google_check.py`** tries both doors with free calls and says what to fix.
