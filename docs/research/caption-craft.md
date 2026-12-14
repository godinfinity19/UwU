# Captions that look made by hand: what the craft is, and what our renderer can do (2026-12-15)

On 2026-12-15 the owner said what his "50% faster" meant for a workflow: not a shorter run but deeper, smarter work
in the same time, and named captions first: more professional text, a smarter place on the picture, animation. This
note gathers what the leading tools ship, what the subtitle standards say, and what our renderer (libass inside the
media image's ffmpeg) can and cannot do, so the proposals that follow from it rest on facts. One research agent read
the pages on 2026-12-15 (ADR-085's one subagent); every fact marked **re-read** I opened again myself on the owner's
own page or in our image, and the rest is the agent's reading, cited.

## What we draw today

`addons/media/uwu_media/clips/captions.py`: one phrase at a time (at most 26 characters and 5 words, broken at a
pause of 0.45 s); Arabic in Cairo Bold, white, with a thin stroke and a soft halo (`\bord9\blur7`); an English row in
Montserrat under it with a yellow to orange gradient in ten slices, drawn only when a line has English, which no line
has yet: nothing translates (the module's own docstring); the block's bottom at 38% of the height from the bottom, a
context tag at 16% from the top. Arabic is 67 px (the first clips' 56 grown by 1.2 at the owner's word, `LOOK`), which
is already the BBC's 3.5% of a 1920-line picture. No word is lit as it is spoken, no word is weighed above another,
nothing moves, and the place never looks at the face.

## What the leading tools ship

- **Submagic**: captions "timed word by word", key words in colour with emoji, dozens of animated styles, a
  highlight colour and a size (https://www.submagic.co/).
- **Captions**: four kinds of emphasis (the spoken word lit by colour, size, a box, or a mix; a chosen word
  "supersized"; emoji matched to words; any word styled by hand); breaks set by hand or automatically.
  **Re-read**: supersize "one or two words per video, at most"
  (https://captions.ai/help/docs/es/guides/engagement/highlight-keywords.md).
- **OpusClip**: animated templates, a brand vocabulary for spellings, emoji chosen by its model; Arabic is not in the
  languages it lists (https://opus.pro/captions, https://help.opus.pro/docs/article/ai-emojis-keywords.md).
- **VEED**: karaoke lighting each word as it is said, dynamic subtitles that emphasise key phrases, a box highlight
  (https://www.veed.io/tools/auto-subtitle-generator-online).
- **Descript**: the active word styled apart (fill, stroke, background) from the words still to come; enter and exit
  animations by word, line or paragraph (https://help.descript.com/visuals/captions.md).
- **CapCut**: its page confirms templates and animated captions only.

What they share, read from their pages rather than any default they publish: the spoken word lit, one or two words
weighed above the rest, a short entrance, and emoji as an option.

## What the standards say

- **Netflix, Arabic (re-read)**: 42 characters a line, two lines, up to 20 characters a second for adults; no italics
  at all; avoid a second line of one word; bottom-heavy pyramid subtitles recommended
  (https://partnerhelp.netflixstudios.com/hc/en-us/articles/215517947). Its general rules (agent's reading): break
  after punctuation and before conjunctions and prepositions, never between an adjective and its noun or a verb and
  its subject (https://partnerhelp.netflixstudios.com/hc/en-us/articles/215758617).
- **BBC (re-read)**: guidance for 9:16 apart from 16:9; a line within 90% of the width, which it puts at 25
  characters; at most three lines for vertical video
  (https://www.bbc.co.uk/accessibility/forproducts/guides/subtitles/). The agent's reading of the same page: a size
  of about 3.5% of the height (67 px on 1920 lines), lines 3.9 to 4.5% apart, 160 to 180 words a minute, segments at
  clause boundaries, and in vertical video the text a little higher than the lower third, never over the mouth.

## Safe zones

No platform prints its numbers in text: TikTok ships template files (with separate right-to-left ones for the Arabic
region), Meta and Google draw diagrams. The common "14% top, 35% bottom, 6% sides" is third-party. Against it our
block's bottom (38%) clears the bottom band and our tag (16%) clears the top by 38 px. Unconfirmed until the
platforms' own templates are measured.

## What libass can and cannot do

- **Re-read** in libass's `ass.h` and `Changelog`: without whole-text layout, the text of each run between override
  tags is shaped in isolation and the runs are laid left to right even when they hold right-to-left text, so a colour
  change inside an Arabic line reverses its word order and one inside a word breaks its joins. `Encoding=-1` (since
  0.16.0; a fix to it in 0.17.1) applies bidi and shaping to the whole unsplit event.
- **Re-read** in our image: ffmpeg 6.1.1 with `--enable-libass`, libass 0.17.1 (`libass9 1:0.17.1-2build1`). And
  `captions.py` already gives its Arabic and tag styles `Encoding -1` (`DIRECTION_FROM_TEXT`). So a word lit in an
  Arabic line is possible here, if the change sits on whole words.
- `\kf` fills from the leftmost point (agent's reading of `ass_render.c`): against Arabic reading order. A lit word
  is a colour switch per word interval, not a sweep.
- `\t` animates scale, colours, alpha, border, shadow and blur; scale is better animated than size (Aegisub's tag
  reference). Anything animated is rasterised again on each frame it moves, and a blur is the costly part, so a short
  entrance on a few events is cheap and continuous motion under a blurred halo is not (agent's reasoning, unmeasured).

## Placement

Hu, Kautz, Yu and Wang, "Speaker-Following Video Subtitles" (ACM TOMM 11(2), 2014, https://arxiv.org/abs/1407.5145),
place each subtitle near its speaker in a quiet part of the picture, and their study found less eyestrain than fixed
subtitles; Kurzhals et al. (CHI 2017) tested the same with eye tracking. No maintained open implementation was found.
We already find the presenter's face in every clip (`clips/framing.py`, YuNet), so the box needed is in hand.

## Open projects worth reading

captacity (MIT: word highlight options), pycaps (MIT: style by rules on tagged words), stable-ts (MIT, archived
2026-05-30: regrouping by gap, punctuation and length), Remotion's `createTikTokStyleCaptions` (a page held through
short silences so nothing flickers).

## What could not be confirmed

Any platform's safe-zone numbers on its own page; the factory defaults of the tools above; whether libass draws
colour emoji (probably not: an emoji would be an overlay picture); any controlled study of watch time (the figures
quoted by vendors cite none); Reddit, which the agent's tools could not open.

## What follows

The proposals made to the owner on 2026-12-15 (each with its benefit, cost, novelty and difficulty) start from this
note: the spoken word lit on whole words; phrases broken by meaning within the Netflix and BBC limits; the block kept
off the presenter's mouth with the face box we already have; a short entrance; the word the speaker stresses, read
from the voice itself, weighed above the rest; and, once a model can be asked during a run, the words corrected and
the English row filled. A lighter halo is measured against today's before any of them, so the time they cost is
known. None is built before he says so.
