# Thumbnail nodes inside Long-To-Shorts-Workflow: platforms, typesetting, n8n, craft, Google's painters

Read on 2026-12-15 by the one research reader of the step (ADR-085's one subagent, Opus 5.5 at medium). It does not
repeat what `creative-thumbnails.md`, `clip-covers.md` and `workflow-model-nodes.md` hold. Tags: [official] the
vendor's own page or spec, [source code] a repository file, [community] a third-party guide, [study] a peer-reviewed
paper, [tree] this repository. Where the reader worked a number out, the note says so.

**Re-read by me before the build leans on it (2026-12-15, in the built-in browser or the tree):**
- Meta's Reels Publishing guide: "Duration 3 to 90 seconds", and the error "Reels duration must be between 3 and 90
  seconds" (https://developers.facebook.com/docs/video-api/guides/reels-publishing/).
- Meta's IG User Media reference: `cover_url` "File size: 8MB maximum"; a cover that is not 9:16 is cropped to "the
  middle most 9:16 rectangle", and "If you share a reel to your feed, we crop the image and use the middle most 1:1
  square" (https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media).
- `app/src/lib/editor/thumbnail/layout.ts`: `THUMBNAIL_SAFE.top = 0.125` and `MARGIN = 0.02`, so the `top` band's
  first line starts near row 278 of 1920, outside the feed square's rows 420 to 1500; the `lower` band ends near row
  1498. The defect stands.

Everything else below is the reader's word until a build re-reads it.

## A. Covers on the platforms (9:16 clips)

| Platform | What it takes | Limits | Source |
|---|---|---|---|
| Facebook Reels | `POST /{video-id}/thumbnails` with `source` (an image file) and `is_preferred` (default `false`); the Reels guide sends "Add a custom cover photo for your reel" there | "Maximum thumbnail file size 10MB"; no format list (its example is a `.jpg`); "use thumbnails with the same aspect ratio as the video"; Reel video 1080×1920 recommended, 540×960 minimum | [official] https://developers.facebook.com/docs/graph-api/reference/video/thumbnails/ , https://developers.facebook.com/docs/video-api/guides/reels-publishing/ |
| Instagram Reels | `cover_url` wins over `thumb_offset` | JPEG, 8 MB, sRGB; the middle 9:16 for the Reels tab, **the middle 1:1 when shared to the feed** (re-read above); no pixel size given | [official] https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media |
| Instagram profile grid | a 3:4 tile, centre-cropped, movable in the app | no official page found | [community] https://www.planoly.com/blog/guide-to-instagrams-new-vertical-grid.md |
| YouTube Shorts | `thumbnails.set` applies to Shorts, "only after the video finishes processing … might not be applied to the Short" | 50 MiB (2 MiB for `Movies`); JPEG, PNG; the help page: Shorts thumbnail 9:16, 2160×3840 recommended, at least 640 high; "Vertical videos with 16:9 custom thumbnails will be replaced by an auto-generated 4:5 thumbnail" on some surfaces; the A/B test "is not available for Shorts" | [official] https://developers.google.com/youtube/v3/docs/thumbnails/set , https://support.google.com/youtube/answer/72431 , https://support.google.com/youtube/answer/13861714 |
| Pinterest video Pin | `media_source` (`video_id`) takes `cover_image_url`, or `cover_image_data` (Base64) with `cover_image_content_type`, or `cover_image_key_frame_time` (seconds; past the end, the last frame) | image Pins JPEG or PNG, 20 MB, 2:3 recommended; "greater than 2:3 might get cut off" | [source code] https://raw.githubusercontent.com/pinterest/api-description/main/v5/openapi.yaml ; [official] https://help.pinterest.com/en/business/article/pinterest-product-specs |
| TikTok | a moment only, `video_cover_timestamp_ms` | n/a | `clip-covers.md` |

**What survives every crop** (the reader's arithmetic on a 1080×1920 master): Instagram's feed square keeps rows 420
to 1500 (21.9% to 78.1%); a 3:4 grid tile rows 240 to 1680 ([community]); a 2:3 trim, wherever it cuts, rows 150 to
1770. The "14% top, 35% bottom, 6% sides" safe zone circulating for Reels is Meta's ads guidance as reported by third
parties, not an organic-cover rule ([community] https://www.socialync.io/tools/safe-zones/instagram-reels).

## B. Setting the words in our media service

- **libass shapes Arabic already**: its `configure.ac` requires `fribidi >= 0.19.1` and `harfbuzz >= 1.2.3`
  ([source code] https://github.com/libass/libass/blob/master/configure.ac). FFmpeg's `ass`/`subtitles` filter has
  `shaping` (`complex` is "Required for correct rendering of complex scripts such as Arabic … Requires libass to be
  built with HarfBuzz", the default `auto` the best available), `fontsdir`, `force_style`, `original_size`
  ([official] https://github.com/FFmpeg/FFmpeg/blob/master/doc/filters.texi).
- **The service holds what a still needs** [tree]: `captions.py` writes `PlayResX: 1080`, `PlayResY: 1920`,
  `ScaledBorderAndShadow: yes`; `render.py` and `hook.py` burn with `ass=`; the image ships ffmpeg, fontconfig and
  Cairo Bold. A still is an event from `0:00:00.00` and `-frames:v 1` (the reader's inference, not run).
- **Pillow is not in the service**; its Raqm layout loads libfribidi at run time, so a slim image without it falls back
  to basic layout and Arabic comes out unjoined ([official] Pillow's `building-from-source.rst`, `ImageFont.rst`).
- **Measuring**: `layout.ts` needs a `measure(line)`; libass draws but reports no width. `uharfbuzz` 0.57.0 shapes with
  the engine libass uses ([official] https://pypi.org/project/uharfbuzz/); that its widths match libass's drawing is
  the reader's inference, to be measured.
- **Repositories worth copying** (stars from GitHub's API on 2026-12-15): `vercel/satori` (14,289; HarfBuzz for
  complex scripts, lay out before drawing, load missing glyphs per segment); `harry0703/MoneyPrinterTurbo` (149,261;
  `app/services/video.py` wraps text with the real font's metrics before drawing, line height from ascent and descent,
  a fallback font per glyph: measure with the drawing font, never estimate); `mifi/editly` (5,680; a thumbnail as one
  declarative spec rendered by one pure function).

## C. n8n 2.47.3

- **Community chains** on n8n.io describe steps, not settings [community]: 19214 (vision analysis, an agent writes
  prompts, the Images API by HTTP Request, Convert to File, **a vision check with up to three regenerations, then a
  person's review**); 9216 (Extract from File to base64, a data URL, Gemini by HTTP Request, Convert to File).
- **Binary** [source code @2.47.3]: Convert to File is `n8n-nodes-base.convertToFile` 1 to 1.2; "Move Base64 String to
  File" is operation `toBinary` with `sourceProperty`, `binaryPropertyName` (default `data`) and
  `options.{mimeType, fileName, dataIsBase64}` (`packages/nodes-base/nodes/Files/ConvertToFile/`).
- **Limits**: `N8N_PAYLOAD_SIZE_MAX` (16 MiB) and `N8N_FORMDATA_FILE_SIZE_MAX` (200 MiB) cap what comes into n8n, not
  an HTTP Request node's answer (`packages/@n8n/config/src/configs/endpoints.config.ts`); binary data is `filesystem`
  unless queue mode ([official] https://docs.n8n.io/hosting/configuration/environment-variables/binary-data/).
- **Edit Image** needs GraphicsMagick (in n8n's official image); whether customer zero's image has it, and whether it
  shapes Arabic, is unknown. The typesetter does not need it.

## D. Craft

- YouTube: a misleading thumbnail is removed and may bring a strike (answer 9229980); "Use a font that's easy to read",
  "Try not to make the design too complex" (12340300); test variants at 1280×720 or more (13861714) [official].
- Bakhshi, Shamma and Gilbert, CHI 2014, about 1.1 M Instagram photos: photos with faces about 38% more likely to be
  liked and 32% more likely to be commented on; correlational [study] https://doi.org/10.1145/2556288.2557403 .
- Li and Xie, *JMR* 57(1), 2020: image presence, quality and colourfulness relate to engagement; the face effect sizes
  could not be read [study].
- Large non-peer-reviewed samples disagree on faces: vidIQ, a face in 69% of breakout thumbnails; a 300K-video set,
  faces "about the same" overall [community].

**Testable rules the reader proposes** (each still to be weighed when the brief is written):
- *Concept writer*: the words repeat no 3-word run of the title (checkable in code); every noun of the prop and the
  scene is said in the clip or is setting only (a question for the second reader); the feeling is heard in the voice,
  not inferred; the band is `lower` unless the face sits low, and inside rows 420 to 1500 when the clip is shared to
  Instagram's feed.
- *Painter*: the geometry in numbers (the face's centre between 30% and 55% of the height, the face at least 18% of the
  height, the reader's threshold, unmeasured); no face but the frame's people; the words' band said positively ("a
  smooth, dark, out-of-focus area"), as Google advises semantic negative prompts
  ([official] https://aistudio.google.com/docs/image-generation.md).
- *Checks after painting, before any model reader*: YuNet finds as many faces as in the frame; the largest face's box
  lies inside rows 420 to 1500; the band's busyness (Laplacian variance) under a measured ceiling; the words' fill at
  least 4.5:1 against the band's mean luminance.

## E. Google's painters (read 2026-12-15 by the reader)

- Models that edit from a reference: `gemini-nano-banana-3`, `gemini-nano-banana-2.1`, `gemini-3.1-flash-image`,
  `gemini-3-pro-image`, `gemini-3.1-flash-lite-image`, `gemini-2.5-flash-image` (deprecated, shutdown 2027-03-15)
  ([official] https://aistudio.google.com/docs/image-generation.md , /pricing.md , /models/gemini-nano-banana-3.md).
- 9:16 sizes: Nano Banana 3 756×1344 (1K), 1530×2720 (2K), 3060×5440 (4K), 6120×10880 (8K); Nano Banana 2.1 768×1376,
  1536×2752, 3072×5504. **The aspect ratio must be set: by default the output follows the input picture.**
- Price a picture: Nano Banana 3 and 2.1 $0.0336 (1K), $0.0504 (2K), $0.113 (4K); Pro $0.134 (1K or 2K).
- Inputs: up to 14 references; inline about 14 MB raw; thinking `minimal`, `medium` (default) or `high`; `ar-EG` among
  the best-supported languages; SynthID on every picture. Nano Banana 3 adds hard-mask editing (a PNG the base's size,
  white editable, black kept).
- Against `app/src/lib/editor/gemini/models.ts`: `gemini-nano-banana-2.1` at `1K` is still listed Stable at the same
  price; nothing must move. A mask over the person would keep their pixels exactly: a choice for an ADR, not a fact.

## Could not establish

Where YouTube shows a Short's 9:16 thumbnail and whether it crops it; Facebook's accepted formats for `/thumbnails` and
whether Reels surfaces crop the cover; Instagram's grid crop from an official page; whether Meta's 14/35/6 zone applies
to organic covers; Pinterest's crop position for 9:16; the full text of Li and Xie (2020); whether customer zero's n8n
image ships GraphicsMagick; whether uharfbuzz's widths match libass's drawing to the pixel.

## What follows for the build (the reader's proposals, weighed in the ADR that builds it)

- **Gateway**: `gateway.ts` refuses every shape but `hook`; a `thumbnail` shape needs its own checks (a JPEG frame by
  its first bytes) and answer (words, band, language, the scene as base64), which n8n turns into a file with Convert to
  File (`toBinary`).
- **Budget**: a pass holds 20 asks in three hours; nine hooks and nine thumbnails are 18 before any retry: a budget per
  shape.
- **The painter's frame**: the poster is 540 wide (`poster.py`), smaller than a 1K painting; lend a full-width frame
  at the poster's moment (`clip-<n>-frame.jpg`) and ask for 9:16 outright.
- **Nodes**, mirroring the hook lane: Thumbnails asked for? (If), Thumbnail craft (Set, versioned), Clips to dress
  (Split Out), Lend the frame (GET, file), Design the thumbnail (multipart POST, five minutes, goes on past its error),
  Thumbnail to file (Convert to File), Set the words (the media service), Gather the thumbnails (Aggregate); one paint
  at a time.
- **The typesetter** in the media service: `clip-<n>-thumb.jpg` from an ASS file on the caption header, `shaping`
  complex, Cairo Bold and Montserrat, measured with the drawing engine.
- **One master**: a 1080×1920 sRGB JPEG of at most 390 KB (the publish window's cap) fits Instagram, Facebook, YouTube
  and Pinterest; TikTok keeps the poster's moment.
- **The safe band**: fix `THUMBNAIL_SAFE` so words and face lie inside rows 420 to 1500 when the clip is shared to
  Instagram's feed.
