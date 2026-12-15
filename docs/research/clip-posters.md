# A clip's poster: the moment its presenter looks best (2026-12-10)

The owner asked to see each clip carry a picture made for it, shown on the clip while it waits to play. The media
service already left one poster a clip (`clip-<n>.jpg`), the picture the gallery, the player (`ClipVideo`'s
`poster`) and the publish window show before anything plays; until 0.8.0 it was the clip's frame at its first second.
Media 0.9.0 chooses that frame instead (`addons/media/uwu_media/clips/poster.py`, ADR-159). Everything below was read
or measured by me; no research agent worked on it.

## Why the first second fails

On three of the owner's clips (2026-12-10), the frame at 1.0 s showed the presenter looking down or with her eyes
nearly shut, all three. A clip's first second is where it starts mid-movement, and a speaker's face between two words
is rarely at rest.

## What YuNet gives, and what it cannot

- OpenCV's `FaceDetectorYN` (`modules/objdetect/include/opencv2/objdetect/face.hpp`, the comment on `detect`, read by
  me): each face is fifteen numbers, its box (x, y, width, height), its right eye, its left eye, the tip of its nose,
  the right and left corners of its mouth (a point each), and its score.
- One point an eye cannot say whether the eye is open: the usual blink test (the eye aspect ratio) needs six points an
  eye. So openness is read from the picture: an open eye is a dark iris on white, a shut one a smooth lid, and the
  spread of grey in a small patch around each eye tells them apart.

## How a moment is scored

- **Terms**, each against the clip's own median so its lighting, size and compression decide nothing: the detector's
  score; sharpness (the variance of the face's Laplacian: a still face is sharp, a turning one smeared); the eyes'
  contrast; the smile (the mouth's width against the eyes' distance); the drop (the mouth below the nose, smaller is
  better: a mouth caught open mid-word drops away); the face's size; and how frontal (the nose between the eyes) and
  level (the eyes level) it is. Each ratio is held in a range and raised to its weight (`RANGES`).
- **Steadiness**: a frame counts only as much as its neighbours half a second away allow (the lowest of the three; a
  neighbour without a face counts at half). A poster is a moment that lasts, not a frame between two blinks. A motion
  term (how far the face moved between frames) was tried and left out: steadiness already asks for a still moment.
- **Two looks**: every frame is searched at half size (`IMREAD_REDUCED_COLOR_2`, a quarter of the pixels), the best
  twelve are looked at again whole, where the eyes and mouth are placed exactly, and scored among themselves.
- **Never a reason to lose a clip**: no poster in a clip's first or last second; fewer than three frames with a face,
  or any failure of the detector, takes the poster at 1.0 s as before, and the choice keeps the plain word of why
  (`no-frames`, `no-face`, `proxy-unreadable`, `detector-error`, `no-face-model`, `opencv-missing`). These words stop
  the choice and never the run, so they are not a run's failure words (`poster.Unread`).
- **Frames for free**: the picture checks already decode the clip's small copy; an ffmpeg `split` in that decode leaves
  two frames a second, 540 wide, for the choice. The poster itself is then taken from the clip, not the small copy.
- A burned clip (hook lines, ADR-152) takes its poster at its source clip's moment (`poster_at` in the result).

## Measured on the owner's PC (2026-12-10)

| What | Before | After |
|---|---|---|
| The three posters | 1.0 s each: looking down or eyes nearly shut | 10.5 s, 67.0 s, 29.0 s: eyes open, facing the camera (a hand near the chin in the third) |
| Frames for the choice | a second decode, 0.51 s | the shared decode, 0.09 s more |
| The check's picture and sound passes | one after the other, 0.75 s | side by side, 0.51 s |
| The choice, a clip | none | 1.9 s to 2.7 s |

End to end on one clip: the check with its frames 0.61 to 0.79 s, the choice 2.28 to 2.68 s, the poster 0.14 to
0.15 s. The before-and-after sheet is in the owner's Videos folder (`UwUMat9\posters-2026-12-10`), outside the repo.

## Not measured

- Customer zero's server, where the same run's work has taken from 1.2 to 7 seconds a second of clip on different
  days (`INF-38`): the check's expected seconds a clip went from 6 to 9 as an estimate (`EXPECTED_PER_CLIP`, `W-172`).
- More than three clips of one presenter: the weights were set on these three and a drawn face.

## Proposals left for the owner's word

- The chosen poster as the publish window's default cover.
- The cinematic cover (ADR-151) painted from the poster's moment, sparing the review model its search for a smile.
- Smaller frames for the presenter's framing.
