# Voice clean-up for `content-repost`: what to run, and how much of it

> **Asked on 2026-11-11.** The owner watched the first prototype clips and asked for a stage that reduces
> noise "very professionally". This file holds the research behind the choice and what was then measured
> on customer zero's server. The stage itself is tried in the throwaway prototype
> (`prototype/content-repost-clips`, `voice.py`); the plan is `REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md` §٣-١٣.
>
> **How it was gathered.** One read-only researcher on Opus 5.5 read primary pages only (repositories,
> licence files, release assets through GitHub's API, papers' abstracts, vendor documentation). The main
> session then re-read the claims the decision rests on, each on its own source, and they are marked
> **[re-read]** below. Everything measured was measured by the main session on `<contabo-server>`. Dates are as
> of 2026-11-11.

## The recommendation

**Two tools, in this order: DeepFilterNet3 on the whole section (upstream's prebuilt `deep-filter`
binary, with a limit on how far it may turn the not-voice down), then the spectral gate the mastering
chain already had.** The recogniser keeps hearing the untouched sound.

The research picked the cleaner; the measurements showed it is half of the answer:

- DeepFilterNet3 is the only candidate that is at once full-band (48 kHz), licensed for commercial use
  in code and in weights, built for CPUs, and one static file with its model inside. It needs no Python
  and no torch. Its attenuation limit turns the room down by a set number of decibels and never removes it.
- On customer zero's quiet recording it did less alone than the filter already in the chain. Together
  they beat either alone, and under added noise the cleaner decided the result.
- What it costs is known, below: upstream has not released since 2023, the binary carries no published
  checksum, and its own issue tracker says cleaned audio makes Whisper worse.

## Measured on customer zero's server (2026-11-11)

All of it on the three prototype clips of one video (one speaker, one room), with the tools on the
prototype branch (`ml/noise_probe.py`, `ml/dnsmos.py`, `ml/clean_eval.py`). Every candidate went through
the clip's own cut and mastering to -14.0 LUFS and was read over the same stretches between the words.
Room and loudest-tenth figures are dBFS on one channel (the voice sits at -16.6); the three ratings are
DNSMOS's, 1 to 5. Every row is kept on that branch in `examples/S5rdt3RuCSI/clean-eval-round{1,2,3}.jsonl`.

**The recording is quiet.** The room sits about 44 dB under the voice before mastering. What is heard
between the words is breath, the room's echo and cards on the table, and mastering lifts all of it.

| Candidate, mean of the three clips | Room between words | Loudest tenth between words | Speech | Background | Overall |
|---|---|---|---|---|---|
| nothing | -55.0 | -40.1 | 3.45 | 3.55 | 2.94 |
| the gate alone (`afftdn=nr=8:nf=-30`, what the first clips carried) | -62.6 | -45.1 | 3.40 | 3.84 | 3.02 |
| the cleaner alone, limit 18 dB | -60.5 | -41.1 | 3.43 | 3.75 | 3.01 |
| cleaner at 12 dB, then the gate | -67.2 | -46.5 | 3.39 | 3.92 | 3.06 |
| **cleaner at 18 dB, then the gate (the prototype's second round)** | **-68.4** | **-46.6** | **3.39** | **3.94** | **3.06** |
| cleaner at 18 dB, then a gate 12 dB deep | -72.1 | -49.1 | 3.37 | 3.97 | 3.05 |
| cleaner with no limit, then the gate | -69.0 | -46.3 | 3.39 | 3.96 | 3.08 |
| cleaner at 18 dB, then an expander in the gate's place | -70.5 | -44.8 | 3.41 | 3.85 | 3.05 |
| cleaner with no limit, then the expander | -69.8 | -44.6 | 3.42 | 3.88 | 3.06 |

| Clip 2 with pink noise laid 20 dB under the voice | Room | Loudest tenth | Speech | Background | Overall |
|---|---|---|---|---|---|
| nothing | -37.0 | -35.6 | 3.47 | 2.38 | 2.34 |
| the gate alone | -44.8 | -43.7 | 3.40 | 2.97 | 2.58 |
| the cleaner alone, limit 18 dB | -52.8 | -50.3 | 3.48 | 3.35 | 2.86 |
| cleaner at 12 dB, then the gate | -55.8 | -54.2 | 3.37 | 3.45 | 2.83 |
| cleaner at 18 dB, then the gate | -60.5 | -58.1 | 3.35 | 3.68 | 2.92 |
| cleaner with no limit, then the gate | -70.0 | -64.5 | 3.40 | 3.97 | 3.09 |
| cleaner with no limit, then the expander | -71.5 | -60.3 | 3.46 | 3.95 | 3.13 |

What follows from it:

1. **On a quiet recording the cleaner alone is not the answer.** An earlier round gave it five limits
   and gave ffmpeg's `afftdn` its noise tracking; the first clips' own filter beat them all (background
   3.67, against 3.55 for the cleaner with no limit and 3.22 for tracked `afftdn`; that round's masters
   were on one channel, so its figures compare with each other only). That filter is `afftdn` told the
   noise floor is at -30 dB: a spectral gate that turns down, band by band and by up to 8 dB, whatever
   is quieter than that.
2. **Together they beat either alone:** the room 6 dB lower than the gate alone and the background
   rating 0.10 higher on the quiet clips, with speech unchanged; under noise the gate alone is poor.
3. **The limit hardly matters on a quiet section and matters most on a noisy one.** 12, 18 and no limit
   are within 0.02 of each other on the quiet clips; under noise the background goes 3.45, 3.68, 3.97.
   So a fixed limit is the wrong design. **Proposed for the spec:** measure the room against the voice
   first, then clean as far as it takes to bring the room a set distance under the voice, and no
   further. That rule is not measured yet, and one voice in one room cannot settle it.
4. **The gate costs a little speech:** the speech rating falls 0.05 with it, and 0.11 on one clip. An
   expander in its place kept more of the speech and less of the background, a tie overall.
5. **The cleaned voice sits on the picture to the sample** (the lag was 0 samples on every run), and the
   tool drops its last 30 ms, which are padded back.
6. **Speed:** 85, 96 and 88 s of sound took 36, 40 and 34 s on the idle server, one at a time: 2.3 to 2.6
   times faster than real time, against the authors' 5 times on a notebook CPU.

**What these figures cannot say.** DNSMOS was trained on ratings of English-language tests, so its
differences are worth more here than its absolute numbers. The noise was synthetic and steady; a fan
that changes, a street, music or a second voice were not tried. Echo is not treated by anything here.
Nobody had listened to the files when this was written: the owner's ears are the test.

## Self-hosted candidates

| Candidate | Code licence | Weights licence | Sample rate | CPU speed the authors report | How upstream says to get it | Maintained? | Main risk |
|---|---|---|---|---|---|---|---|
| **DeepFilterNet 3** (`deep-filter` binary, LADSPA plugin) | MIT or Apache-2.0 | MIT or Apache-2.0: "All code and model weights in this repository are dual-licensed" (README §License, commit `7b14b89`, 2026-11-06) **[re-read]** | 48 kHz | DFN3: a real-time factor of 0.19 on one thread of a notebook CPU ([arXiv 2305.08227](https://arxiv.org/abs/2305.08227)); DFN2: 0.04 on a notebook Core i5 ([arXiv 2205.05474](https://arxiv.org/abs/2205.05474)) | The README says to download the pre-compiled binary from the release page **[re-read]**; asset `deep-filter-0.5.6-x86_64-unknown-linux-musl`, 36,417,296 bytes **[re-read]** | Release v0.5.6 on 2023-08-31; last code commit 2024-10-17; the licence commit 2026-11-06 **[re-read]** | Releases stalled; no digest and no attestation on the assets **[re-read]** |
| **RNNoise** (xiph) and ffmpeg's `arnndn` | BSD-3 | rnnoise 0.2: trained on public datasets, no separate licence file found. `arnndn` reads the 2018 models of GregorR/rnnoise-models | 48 kHz | not verified | source tarball `rnnoise-0.2.tar.gz` | v0.2 on 2024-04-15 | Quality below the neural 48 kHz options; `arnndn` reads only the old model format (inferred from its source, not tested) |
| **ClearerVoice-Studio** (MossFormer2_SE_48K and 16 kHz models) | Apache-2.0 | tagged Apache-2.0 on its model card, which says it was trained on open and private data | 48 kHz for MossFormer2_SE_48K | not verified | `pip install clearvoice`, weights fetched at first use | no releases; last commit 2025-08-14 | PyTorch, CPU speed unknown, private training data |
| **Resemble Enhance** | MIT | tagged MIT | 44.1 kHz | not verified | `pip install resemble-enhance` | 0.0.1 in 2023 | Its enhancer is generative; only the denoise-only mode is safe; stale |
| **Meta denoiser** | CC BY-NC 4.0 | the same | 16 kHz | "runs in real-time on a laptop CPU" | `pip install denoiser` | archived | **Excluded: non-commercial** |
| **GTCRN**, **DTLN**, **SpeechBrain MetricGAN+** | MIT, MIT, Apache-2.0 | in their repositories or tagged the same | 16 kHz | GTCRN: 0.07 on an i5-12400 | clone, or SpeechBrain | mixed | 16 kHz drops everything above 8 kHz, and with it the detail of Arabic sibilants and fricatives |
| **VoiceFixer** | MIT | not verified | 44.1 kHz vocoder | not verified | `pip install voicefixer` | 2021 | Generative restoration: it can change the voice |
| **`noisereduce`** | MIT | none (signal processing) | any | not verified | `pip install noisereduce` | 2025 | Spectral gating |
| **ffmpeg `afftdn`, `anlmdn`** | part of the ffmpeg already installed | none | any | not verified | already there | n/a | Musical noise when pushed |

NSNet2 is left out: no licence for it could be opened.

### DeepFilterNet, from its source at v0.5.6

- **The model is inside the binary.** The release workflow builds with the `default-model` feature, which
  embeds `DeepFilterNet3_onnx.tar.gz`. The README's help text still says DeepFilterNet2: it is out of date.
- **It reads WAV files.** The README says only 48 kHz; the source resamples other rates to the model's
  rate and back. The number of channels follows the input.
- **Its flags** **[re-read by running `--help`]**: `-a/--atten-lim-db` (default 100; "0 dB means no noise
  reduction", 100 means no limit; it works "by mixing the enhanced signal with the noisy signal"), `--pf`
  (a post-filter that upstream says slightly over-attenuates very noisy sections), `-D` (compensate the
  delay), `-o` (the output directory), and three thresholds left at their defaults here.
- **The LADSPA plugin** uses the low-latency model with no lookahead and asserts 48 kHz. An open issue
  reports choppy audio in real-time use. It is not used here.
- **The Python package does not fit Python 3.12:** its wheels stop at 3.11, it pins numpy below 2, and it
  needs torch. The binary is the way in.

## Hosted alternatives

All of them send the customer's audio to a third party, and none of their retention terms was verified.

| Service | Price on its own page | Notes |
|---|---|---|
| Auphonic | free 2 h a month; paid plans from 9 to 250 h a month (prices are drawn by script: not verified) | |
| ElevenLabs Voice Isolator | 1,000 characters of quota a minute of audio; files to 500 MB or one hour | the cost in dollars depends on the plan: not verified |
| Dolby.io Media Enhance | its documentation now redirects elsewhere | no sunset notice found: not verified |
| Adobe Podcast Enhance | no public API, by an Adobe employee's reply in Adobe's forum (February 2025) | |
| Cleanvoice | $0.90 to $2.20 an hour | an API only under a custom plan |

## Proving it helps without listening

- **DNSMOS P.835** (Microsoft, [arXiv 2110.01763](https://arxiv.org/abs/2110.01763)) rates speech (SIG),
  background (BAK) and the whole (OVRL) from 1 to 5 with no clean reference. Its model files and its
  script are in `microsoft/DNS-Challenge` under `DNSMOS/`: 16 kHz, windows of 9.01 s a second apart, the
  raw outputs passed through the script's polynomials **[re-read: the script, and the model's git blob
  `814b8dc` at commit `785ab12`]**. The repository carries CC BY 4.0 and, for code, MIT; which of the two
  covers the model files is not stated. It is used here to measure, and is not shipped.
- **NISQA:** code MIT, weights CC BY-NC-SA 4.0. Not used.
- **SCOREQ:** code MIT; the licence of its weights was not verified. Not used.
- For this stage BAK should rise and SIG must not fall.

## What professional practice says

- iZotope's RX manual for Spectral De-noise: apply only as much suppression as needed, because strong
  suppression degrades low-level signal; musical noise comes from sub-band gates triggering at random and
  sounds chirpy or watery; an unnaturally white noise floor brings problems of its own.
- iZotope's Dialogue De-noise sets a maximal depth of reduction in decibels, a band.
- **Not found on a primary page:** a recommended number of decibels, and the order of noise reduction
  against equalisation, compression and de-essing. The order used here (cleaning first) follows from what
  the later stages do: compression and loudness gain raise whatever the cleaner left.
- EBU R 128 sets programme loudness at -23 LUFS. **No official loudness or true-peak figure was found
  for YouTube, TikTok or Instagram**; -14 LUFS is a choice we make, not a platform's rule.

## Speech recognition on cleaned audio

- DeepFilterNet's issue #483 (a user's report, closed): on FLEURS, cleaning made Whisper's word error
  rate about 20% worse.
- [arXiv 2603.04710](https://arxiv.org/abs/2603.04710), a different enhancer before Whisper on Bengali
  and English: word and character error rose in every configuration.
- So the recogniser hears the original, and the cleaned track is for the listener only.

## Dependency vetting

- **DeepFilterNet:** the project's README links to its release page for the binary; the asset is named
  and sized as GitHub's API lists it; GitHub returns no digest for it (a 2023 upload) and the release
  workflow has no attestation step. So the upstream link carries all the weight, and the hash we got is
  recorded here for the next install to compare with:
  `70775e251eee44c0f2451a1e833326cf8bcbbe304d3e7cd12851e6fce72ef7da`. On the server it runs with no
  network, as `nobody`, on a read-only system, and may write to one directory.
- **DNSMOS model:** fetched from `raw.githubusercontent.com/microsoft/DNS-Challenge` at commit `785ab12`
  and accepted only when its git blob id equals the one the repository lists.
- **RNNoise** and **ClearerVoice** were not installed.

## Not verified

- CPU speed of any model but DeepFilterNet3 on this class of server, and whether `deep-filter` uses more
  than one thread.
- The licence of the DNSMOS model files in particular, of SCOREQ's and VoiceFixer's weights, and of the
  data behind GTCRN, DTLN and ClearerVoice.
- Whether `arnndn` can load an rnnoise 0.2 model.
- Auphonic's prices, ElevenLabs' cost per hour, every hosted service's data terms, Dolby's API status.
- A numeric recommendation from iZotope, EBU's true-peak figure, AES TD1008 (its download was refused),
  and any platform's loudness rule.
