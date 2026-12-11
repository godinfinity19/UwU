# Creative thumbnails: the owner's references, the principles, and what the painters can do

> Read on 2026-12-11 for the Thumbnail Maker the owner asked for that day. Google's lines come from Google's own
> pages, fetched as text; MrBeast's from the onboarding document his company wrote (2024), quoted on Simon Willison's
> weblog, and YouTube's from YouTube's own blog and help pages. A line marked *widely reported* comes from neither
> and is a claim. Prices and model names change: read the page again before relying on a number.

## 1. What the owner asked for

His words of 2026-12-11, in short: not a good frame of the clip, a **designed thumbnail** like the ones he makes for
his own channel's videos: effects, 3D, a scene the model changes, the same people with their features kept well,
smart about the idea, MrBeast's thumbnail principles adopted and learned, his own thumbnails studied (style,
precision, quality, visual language, professionalism), made for each clip on its own.

He sent seventeen of his thumbnails. They are two families.

## 2. His thumbnails, read one by one

**Family A: the dramatic story thumbnail (5 of 17).** One idea a picture, told by people and props, not by words.

| # | Words on it | Picture |
|---|---|---|
| 1, 2 | "WILL HE MAKE A MOVE?" (English, with a padlock and a key drawn beside it) and «هياخد خطوة؟» (Arabic, brush calligraphy) | The presenter holds a wax-sealed envelope; tarot cards fly around her; behind her a man in a suit, a silhouette, holds flowers in a lit doorway at the top of stairs; two decks and a key lie on a table; warm cinematic light |
| 3 | «ما القادم لك؟ في العمل والعاطفة كشف دقيق بحروف اسمك» | The presenter holds one card; a purple, magical ground with a crystal ball, candles, rose petals, golden sparks and flying cards; bold gold Arabic letters |
| 4 | «أفعاله ومشاعر» in large white calligraphy | The presenter in red holds a fan of cards; red and gold glow, lanterns, flying cards |
| 5 | «كارما الظالم» in embossed 3D gold | The presenter holds two cards, one gold, one blue; a zodiac wheel, a sunset fantasy scene, an ornate frame |

**Family B: the horoscope series (12 of 17).** One template for a month's twelve signs: «توقعات برج [البرج]» with a
pill «شهر نوفمبر 2026»; the presenter in a different outfit each time holds that sign's card; behind her a sculpture
of the sign (a ram, a bull, a bust of twins, a crab, a lion, wheat, scales, an arrow, a scorpion, an ibex, fish, a
vase) in an elegant interior; the sign's name in cream calligraphy.

**What holds across all seventeen**

- **One person, always the presenter, large, near the middle, eyes to the camera**, her face lit and sharp; her
  features never change from one thumbnail to the next. She **holds something that is the story** (an envelope, a
  card, a fan of cards).
- **The scene is invented**, never the room she filmed in: a set built for the idea (a doorway with a man in it, a
  zodiac wheel, a sculpture). The scene carries the story the words only name.
- **Words are few and huge**: two to five words, in Arabic calligraphy or 3D gold, in one block, usually across the
  top or the lower third; the English one adds two small icons. Never a sentence in body type.
- **Depth in three planes**: props or cards in front of her, she in the middle, the set behind, with haze, sparks or
  light rays between them; a vignette pulls the eye in.
- **A palette per thumbnail with one dominant colour** (purple, red and gold, warm amber), saturated, with the face
  kept natural.
- **Finish**: glow, rim light, gold leaf, embossing, particles; nothing flat.

## 3. MrBeast's principles, from his company's own document

From "How to succeed in MrBeast production" (2024), as quoted by Simon Willison:

- "This is what dictates what we do for videos. 'I Spent 50 Hours In My Front Yard' is lame and you wouldn't click
  it. But you would hypothetically click 'I Spent 50 Hours In Ketchup' […] An image of someone sitting in ketchup in a
  bathtub is exponentially more interesting than someone sitting in their front yard." **One extraordinary image of
  one idea**, readable at a glance.
- The creative process for every video starts with the title and thumbnail: **they set the viewer's expectations**,
  and a viewer who feels them unmet clicks away, which costs the average view duration. **A thumbnail promises only
  what the video delivers.**
- "Your goal here is to make the best YOUTUBE videos possible […] Not the highest quality videos." **Made for the
  feed**: what matters is what it does in a small rectangle among others.

YouTube's own guidance (YouTube Insider, "Thumbnails: your video's billboard", and Help 12340300): it should look good
small and large; faces engage; show the finished result, not the process; composition, contrast and colour count; it
must portray the video accurately (a misleading one hurts the channel, and racy ones are penalized).

*Widely reported* (interviews, his designers; not checked against a primary source here): bright, saturated colour
and high contrast; one focal point; an exaggerated, readable facial expression; three words or fewer, often none;
the thumbnail and the title say different things that add up; several variants tested against each other.

**What this means for a clip's thumbnail**: one idea per thumbnail, drawn from what the clip actually says; the
presenter's face large and true; a scene that shows the idea; at most four words, which add to the title rather than
repeat it; legible at the size of a phone's grid; never a promise the clip does not keep.

## 4. What Google's painters can do (read 2026-12-11)

Sources: `aistudio.google.com/docs/{models,pricing,image-generation}.md`, `…/models/gemini-nano-banana-3.md`.

| Model | Price a picture (standard) | What matters here |
|---|---|---|
| `gemini-nano-banana-2.1` (the seat today, ADR-151) | $0.0336 at 1K, $0.0504 at 2K, $0.113 at 4K | "improved visual quality, multi-turn character consistency, accurate text rendering" |
| `gemini-nano-banana-3` (new, December 2026) | the same prices, plus $0.3402 at 8K | everything 2.1 does, plus **native alpha transparency** (`response_format.background: "transparent"`, RGBA PNG), **layer decomposition** (3 to 6 full-canvas layers in one request), **object segmentation** (cut-outs onto transparency, hair kept), **layered SVG with live `<text>`** (`image_config.task: "svg_layering"`), hard mask editing, direct upscaling, thinking levels `minimal`/`medium`/`high` |
| `gemini-3-pro-image` (Nano Banana Pro) | $0.134 at 1K or 2K, $0.24 at 4K | "a professional design engine with a reasoning core for studio-quality 4K visuals, complex layouts, and precise text rendering"; **up to 3 style references** and 5 characters |
| `gemini-3.1-flash-lite-image` (Nano Banana 2 Lite) | $0.0336 at 1K | fastest and cheapest; "not optimized for multiple reference inputs": wrong for a likeness |

Limits from the image-generation page:

- Nano Banana 3, 2.1 and 3.1 Flash Image keep **up to 4 characters** and up to 10 objects across 14 reference images;
  Pro keeps 5 characters, 6 objects and 3 style references.
- **Arabic is one of the languages they render best** ("EN, ar-EG, de-DE, …"), and "when generating text for an image,
  Gemini works best if you first generate the text and then ask for an image with the text".
- 9:16 and 16:9 are both offered (with 1:1, 4:5, 21:9, 1:8 and others).
- **Video-to-image** (Nano Banana 3, 2.1, 3.1 Flash and Flash Lite): a video is a reference, "useful for creating
  high-quality video thumbnails, cinematic posters".
- Every painted picture carries an invisible SynthID watermark. Grounding with Google Search never uses real images
  of people.
- 4K and 8K at `high` thinking, and layer decomposition, can take minutes (a 300-second client timeout is asked).

## 5. What the project already holds

- **ADR-151, the cinematic cover**: the review model names the smiling moment from the clip's small copy, the page
  draws that frame, Nano Banana 2.1 paints a 9:16 scene at 1K with "keep every face" first and **no letter allowed**,
  and the review model compares frame and cover (same people, no flaw of painting, no letter); one retry, then held.
  `app/src/lib/editor/cover.ts`, `app/src/app/(dashboard)/workflows/editor-actions.ts` (`paintCover`),
  `app/src/app/(dashboard)/workflows/publish/cinematic.tsx`.
- **ADR-159, the poster** (media 0.9.0, installed on customer zero's server 2026-12-11): the service scores every
  frame's face (sharpness, open eyes, smile, size, frontal) and keeps the clip's best moment as `clip-<n>.jpg`. That
  frame is a better likeness reference than any frame a model names.
- **The writer** (`lib/editor/`) already writes a clip's title, words and story hook from the clip alone, and the
  code enforces every length a platform sets.
- **The rules that bind**: the clip is all of a customer's that a model is handed (ADR-138); one platform key for every
  customer (ADR-150); no model is trusted with a rule (ADR-137).

## 6. The gap

The cinematic cover forbids every letter, keeps the filmed pose, and paints one generic "cinematic" scene. The owner's
thumbnails are the opposite on all three: a few huge words in calligraphy or 3D gold, a scene that tells the idea
(props in hand, a set built for it), and a palette chosen for the story. The likeness rule and the reader that
compares stay; everything else is new.

## 7. What was decided (ADR-161)

Three asks, each with its own checker: the idea (designed from the clip, its words fit by the room, read by a second
model), the scene (painted around the clip's people and compared with the frame by the cover's own loop), and the
words, set by our typesetter, never painted, because a reader model misses a dropped Arabic dot. House looks drawn
from his two families (`mystic`, `story`, `series`), never his pictures. The first slice is built and tested
(`app/src/lib/editor/thumbnail/`); the page, the server actions and a live measurement are next (`W-174`).
