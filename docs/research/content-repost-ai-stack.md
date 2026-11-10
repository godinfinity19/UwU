# content-repost: the AI and media stack, and what it costs (2026-11-10)

> **What this is.** Research for the `content-repost` plan (`REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md`),
> gathered on 2026-11-10 by a read-only researcher (Opus 5.5) from vendors' own pages, model cards and
> repositories, then read by the main session. Each fact is marked **V** (read on the primary page that
> day), **S** (third-party only) or **U** (from memory or inferred). Prices change, and several are
> scheduled to: re-read the page before building on a line. Every CPU timing below is an estimate until
> it is measured on an engine server.
>
> **Checked a second time by the main session:**
> - **Claude prices:** Opus 5.5 $4 / $20, Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50 up to 100K prompt
>   tokens, Batch at half price (the Claude API reference bundled with Claude Code, cached 2026-11-03).
> - **ElevenLabs Scribe v3 and v2:** $0.20 an audio hour ([API pricing](https://elevenlabs.io/pricing/api)).
> - **Gemini's YouTube-URL input:** a preview, free of charge, public videos only, about 100 tokens a
>   second at low media resolution, up to 3 hours in a 1M context
>   ([video understanding](https://aistudio.google.com/docs/video-understanding)).
> - **DeepSeek's Open Platform terms, section 4.2:** inputs and outputs may be used for "training other
>   models (such as model distillation)"; governing law is the PRC
>   ([terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html),
>   effective 2026-04-29).
> - **Cohere Transcribe Arabic:** 2B parameters, Apache-2.0, published 2026-07-07, no timestamps and no
>   diarization; leaderboard average WER 25.87 against 36.86 for Whisper large-v3
>   ([Cohere's release post](https://huggingface.co/blog/CohereLabs/cohere-transcribe-arabic-07-2026-release)).
> - **Not settled:** two readings of that post disagree on which dialect column is which, so the
>   per-dialect table was removed from this file. Every reading has Cohere ahead of Whisper large-v3 in
>   each dialect.

Tags: **V** = I read it on the primary page today. **S** = third-party source only. **U** = from memory or my own inference, not verified. All prices are USD.

## 1. Arabic speech recognition

### 1a. Commercial APIs

| Service / model | Price | Word timestamps | Diarization | Arabic notes | Tag / source |
|---|---|---|---|---|---|
| OpenAI gpt-4o-transcribe | $0.006/min ($0.36/h); tokens $2.50 in / $10 out per M | not on the pricing page (U: whisper-1 has word granularity, the gpt-4o models historically did not) | separate model: gpt-4o-transcribe-diarize, $0.006/min | no Arabic evaluation found | V: https://developers.openai.com/api/docs/pricing |
| OpenAI gpt-4o-mini-transcribe | $0.003/min ($0.18/h) | as above | – | – | V, same page |
| OpenAI gpt-transcribe (new) | $0.0045/min ($0.27/h) | not stated | not stated | – | V, same page |
| OpenAI Whisper | $0.006/min | U: yes (verbose_json) | no | – | V (price) |
| OpenAI transcription batch discount | none listed for transcription | | | | V |
| Google **Gemini 3.5 Transcribe** (`gemini-3.5-transcribe`) | audio in $2.00/M (shown as $0.003/min); text out $12/M (shown as $0.002/min), so about **$0.30/h**. The pricing page shows "Free of charge" on the free tier, where data may be used to improve products | **yes, word level only.** The docs say it "may degrade overall transcription accuracy" | yes, up to 8 speakers; 3 or more is experimental | **The only Arabic locale listed is `ar-EG`.** 1 h per request, but **30 min per request when diarization or word timestamps are on** | V: https://aistudio.google.com/docs/pricing, https://aistudio.google.com/docs/transcribe |
| Gemini 3.5 Transcribe Live | audio $3.50/M, text $21/M (about $0.009/min) | S: not supported on the live endpoint | S: no | 10-minute session cap (S) | V (price) |
| Gemini general models with audio input | 3.5 Flash-Lite: $0.30/M for all input types. 3.1 Flash-Lite: audio $0.50/M. Audio is 32 tokens/s, about 115k tokens/h | only what the model writes (no native word timing) | prompt-based | – | V |
| Google Cloud Speech-to-Text V2 (Chirp 2/3) | **could not read** (page truncated) | U: yes | U: Chirp 3 yes | – | failed: https://cloud.google.com/speech-to-text/pricing |
| ElevenLabs Scribe v3 / v2 | **$0.20/h** in the API pricing table; keyterms +$0.05/h; realtime (v3 Live) $0.22/h | U: yes (word timestamps are a known Scribe feature) | the page praises diarization; no surcharge listed | Arabic WER figures on ElevenLabs' own pages contradict each other (S: 11.1% vs 3.1% FLEURS) | V (price): https://elevenlabs.io/pricing/api. Rows were matched to plans by order; $0.20 is lower than the $0.40/h I remember (U), so re-check |
| Deepgram Nova-3 | monolingual $0.0043/min ($0.26/h); multilingual $0.0052/min ($0.31/h); keyterm +$0.0013/min | U: yes | included free | Arabic in Nova-3 only, with locales including `ar-EG`, `ar-SA`, `ar-AE`, `ar-QA`, `ar-KW`, `ar-SY`, `ar-LB`, `ar-JO`, `ar-IQ`, `ar-MA` and others; no quality data | V: https://deepgram.com/pricing, https://developers.deepgram.com/docs/models-languages-overview |
| AssemblyAI | Universal-3.5 Pro $0.21/h; Universal-2 $0.15/h; diarization +$0.02/h | U: yes | +$0.02/h | **Arabic support not confirmed** on the pricing page | V: https://www.assemblyai.com/pricing |
| Groq hosted Whisper | large-v3-turbo **$0.04/h**; large-v3 $0.111/h; minimum billed 10 s; 25 MB upload limit on the free tier, 100 MB on dev, or pass a URL | yes (`timestamp_granularities=word`) | no | Arabic is plain Whisper quality | V: https://console.groq.com/docs/speech-to-text |
| Fireworks Whisper | not on the pricing page | – | – | – | failed: https://fireworks.ai/pricing |
| **Cohere Transcribe Arabic** (July 2026, Arabic-specialist) | hosted API with "free access subject to rate limits"; dedicated Model Vault priced per instance-hour, no rate given | **no timestamps, no diarization** | no | best on the Arabic leaderboard (table below) | V: https://huggingface.co/blog/CohereLabs/cohere-transcribe-arabic-07-2026-release |
| Speechmatics, SESTEK | not checked | | | vendor-only claims | S |

Arabic leaderboard: the Open Universal Arabic ASR Leaderboard snapshot of 23 June 2026, as reproduced by Cohere. These are vendor-reported WER figures, and lower is better.

| Model | Avg | SADA (Saudi) | CV | MASC clean | MASC noisy | MGB-2 | Casablanca (Maghreb) |
|---|---|---|---|---|---|---|---|
| Cohere Transcribe Arabic | 25.87 | 37.47 | 5.82 | 15.54 | 27.07 | 15.54 | 49.71 |
| OmniASR-LLM-7B | 28.32 | 41.61 | 9.75 | 19.69 | 29.29 | 14.13 | 56.46 |
| Whisper large-v3 | 36.86 | 55.96 | 17.83 | 24.66 | 34.63 | 16.26 | 71.81 |

Cohere also publishes its own WER by dialect (Egyptian, Gulf, Levantine, Arabic-English code-switching). Two readings of that table disagreed on its columns, so it is not reproduced here; in every reading Cohere is ahead of Whisper large-v3 in each dialect.

- The live leaderboard Space did not render for me: https://huggingface.co/spaces/elmresearchcenter/open_universal_arabic_asr_leaderboard. Its paper is https://arxiv.org/abs/2412.13788.
- **No independent Arabic WER found** for Gemini 3.5 Transcribe, ElevenLabs, Deepgram, AssemblyAI or OpenAI gpt-4o-transcribe.

### 1b. Open models on a CPU-only server (6 vCPU, 12 GB)

| Model | Licence | Arabic | CPU facts | Tag |
|---|---|---|---|---|
| Whisper large-v3 / large-v3-turbo via faster-whisper | MIT (faster-whisper) | dialect WER as in the tables above | The only official CPU benchmark is model *small* on a 13-min file, 8 threads, i7-12700K: int8 1m42s; int8 with batch_size=8 took 51 s and 3.6 GB. **No large-v3 or turbo CPU numbers published.** | V: https://github.com/SYSTRAN/faster-whisper |
| whisper.cpp | MIT | same | large uses about 3.9 GB RAM (2.9 GiB on disk); integer quantization; VAD with Silero; word timestamps via `-ml 1`, marked experimental. The README does not mention DTW | V: https://github.com/ggml-org/whisper.cpp |
| Realistic real-time factor (RTF) on 6 VPS vCPU | – | – | **U (my inference):** turbo int8 about 2–4× real time (1 h of audio in 15–30 min); large-v3 int8 about 0.7–1.5× real time (40–90 min). Measure on the server | U |
| Cohere Transcribe Arabic 2B | Apache-2.0, gated on Hugging Face (accept terms) | best in the tables above | runs on transformers ≥ 5.4 and vLLM; **CPU and ONNX not mentioned**; no timestamps | V: https://huggingface.co/CohereLabs/cohere-transcribe-arabic-07-2026 |
| Meta Omnilingual ASR (CTC and LLM, 300M–7B; v2 "Unlimited" Dec 2025) | Apache-2.0 for code and models | 7B LLM is second on the leaderboard | GPU (A100) figures only; 7B is a 30 GiB FP32 download, so 300M/1B CTC are the only realistic CPU sizes (U); timestamps not documented | V: https://github.com/facebookresearch/omnilingual-asr |
| NVIDIA Parakeet TDT 0.6B v3 | CC-BY-4.0 | **no Arabic** (25 European languages) | word timestamps; GGUF q8 available | V: https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3 |
| NVIDIA Canary with Arabic | not found | | | – |
| Hugging Face dialect fine-tunes (e.g. `datahiveai/whisper-large-v3-ar-dialects`, `lemura-arabic-asr-qwen3`: SADA 32.3, Casablanca 43.2) | not checked | self-reported | – | S: https://friendli.ai/models/lemuralabs/lemura-arabic-asr-qwen3 |

### 1c. Forced alignment (Arabic word timings)

| Tool | Licence | Arabic | Tag |
|---|---|---|---|
| WhisperX alignment | BSD (U) | default `ar` model is `jonatasgrosman/wav2vec2-large-xlsr-53-arabic` | V: whisperx/alignment.py |
| That model | **Apache-2.0**; Common Voice WER 39.59%, CER 18.18% | trained on Common Voice 6.1 and the Arabic Speech Corpus (mostly MSA); dialect alignment quality not measured | V: https://huggingface.co/jonatasgrosman/wav2vec2-large-xlsr-53-arabic |
| ctc-forced-aligner | code BSD-2. **Default model `mms-300m-1130-forced-aligner` is CC-BY-NC 4.0**, and the README says to use another model for commercial use. It can run with the Arabic wav2vec2 model above without `--romanize` | | V: https://github.com/MahmoudAshraf97/ctc-forced-aligner |
| torchaudio `MMS_FA` | **CC-BY-NC 4.0 weights** | | V: https://docs.pytorch.org/audio/main/generated/torchaudio.pipelines.MMS_FA.html |
| whisper.cpp DTW | not described in the README | | not found |

## 2. Language models: prices and terms

### Anthropic (V: https://platform.claude.com/docs/en/about-claude/pricing)

| Model | Input | 5 m cache write | 1 h cache write | Cache hit | Output | Batch in / out |
|---|---|---|---|---|---|---|
| Opus 5.5 | $4 | $5 | $8 | $0.20 (0.05×) | $20 | $2 / $10 |
| Sonnet 5.5 | $2 | $2.50 | $4 | $0.10 (0.05×) | $10 | $1 / $5 |
| Sonnet 5 | $2 | $2.50 | $4 | $0.20 | $10 | $1 / $5 |
| Haiku 5.5, prompt ≤ 100k | $0.10 | $0.125 | $0.20 | $0.01 | $0.50 | $0.05 / $0.25 |
| Haiku 5.5, prompt > 100k | $0.50 | $0.625 | $1 | $0.05 | $2.50 | $0.25 / $1.25 |
| Haiku 4.5 | $1 | $1.25 | $2 | $0.10 | $5 | – |
| Fable 5.2 / Mythos 5.2 (Mythos limited) | $8 | $10 | $16 | $0.20 | $40 | $4 / $20 |

- Batch is 50% off and stacks with caching.
- `inference_geo:"us"` costs 1.1×.
- The 1M-token context is at standard price on 4.6+ models, except Haiku 5.5.
- The tokenizer used since 4.7 produces about 30% more tokens for the same text.
- Terms (V: https://www.anthropic.com/legal/commercial-terms, version effective Jun 17 2025):
  - "Anthropic may not train models on Customer Content from Services."
  - The customer "owns its Outputs."
  - D.4(a) prohibits using the Services "to build a competing product or service, including to train competing AI models."
- Processing location: global routing by default, with a US-only option. A Gulf or EU region on the first-party API was not found.
- Retention period: not checked (U: about 30 days by default).

### Google Gemini API (V: https://aistudio.google.com/docs/pricing; no date on the page, read through 100k of 109k characters)

| Model | Input (text/img/video) | Audio input | Output | Batch | Cache | Notes |
|---|---|---|---|---|---|---|
| Gemini 3.8 Flash / 3.6 Flash | $0.75 | same | $3.75 | $0.375 / $1.875 | $0.075 | **rises to $1.50 / $7.50 on Jan 1 2027** |
| Gemini 3.5 Flash-Lite | $0.30 (all inputs) | $0.30 | $2.50 | $0.15 / $1.25 | $0.03 | free tier |
| Gemini 3.1 Flash-Lite | $0.25 | $0.50 | $1.50 | $0.125 / $0.75 | $0.025 | |
| Gemini 2.5 Flash-Lite | $0.10 | $0.30 | $0.40 | $0.05 / $0.20 | $0.01 | not marked deprecated in what I read |
| Gemini 3.1 Pro Preview | $2 (≤ 200k) / $4 | – | $12 / $18 | $1 / $6 | $0.20 | no free tier |
| Gemini 4 Carbon / Argon | $2 | – | $10 | $1 / $5 | $0.10 | **doubles to $4 / $20 on Dec 1 2026** |

- Gemini 2.5 Flash is deprecated and routes to 3.5 Flash-Lite on Dec 1 2026.
- Gemini 2.5 Pro is deprecated and routes to 3.8 Flash on Dec 1 2026.
- Terms (V: https://aistudio.google.com/docs/terms, effective Mar 23 2026):
  - Unpaid tier: Google uses submitted content and responses "to provide, improve, and develop", and "human reviewers may read, annotate, and process your API input and output."
  - Paid tier: "Google doesn't use your prompts or responses to improve our products." Prompts are logged "for a limited period" solely to detect Prohibited Use Policy violations.
  - Outputs: "You may not use the Services to develop models that compete with the Services."
  - Region: only Paid Services may be offered to users in the EEA, Switzerland and the UK.
  - Processing location: not stated.

### DeepSeek (V: https://api-docs.deepseek.com/quick_start/pricing; no date on the page)

| Model | Cache hit, off-peak / peak | Cache miss, off-peak / peak | Output, off-peak / peak | Context |
|---|---|---|---|---|
| deepseek-flash (V4.1-Flash-1017) | $0.003 / $0.006 | $0.15 / $0.30 | $0.60 / $1.20 | 1M |
| deepseek-v4-pro (0813) | $0.022 / $0.044 | $0.66 / $1.32 | $1.98 / $3.96 | 1M |

- Peak is 01:00–04:00 and 06:00–10:00 UTC, Monday to Friday. Off-peak is half price.
- Vision input on flash only.
- Terms (V: https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html, released Apr 22 2026, effective Apr 29 2026):
  - 4.2(2): "We assign any rights, title, and interests—if any—in the Outputs of the Services to you."
  - **4.2(3) lists "training other models (such as model distillation)" among permitted uses**, subject to law and the Terms.
  - 8.1: you must disclose to end users that output is AI-generated.
  - Governing law is PRC (10.1).
- Training on API data: the Terms are silent.
- Privacy Policy (V, Feb 10 2026: https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html): data is stored "in People's Republic of China". The policy excludes "applications developed by developers using our open platform services" from its scope, so API training use is **not stated anywhere I found**.

### OpenAI small models (V: https://developers.openai.com/api/docs/pricing)

| Model | Input / cached / output per M | Batch |
|---|---|---|
| gpt-6-luna | $0.10 / $0.01 / $0.50 | half |
| gpt-5-mini | $0.25 / $0.025 / $2.00 | half |
| gpt-5-nano | $0.05 / $0.005 / $0.40 | half |
| gpt-5.4-mini | $0.75 / $0.075 / $4.50 | half |

- Data (V: https://developers.openai.com/api/docs/guides/your-data):
  - "data sent to the OpenAI API is not used to train or improve OpenAI models" (opt-in only).
  - Abuse logs are kept 30 days.
  - Zero data retention needs approval; `/v1/audio/transcriptions` is eligible for it.
  - Residency: full processing in the US and EU; **UAE processing for select models**.
- Output and competing-model clause: services-agreement page returned 403 (U: it prohibits using output to develop competing models).

## 3. Gemini YouTube-URL video input (V: https://aistudio.google.com/docs/video-understanding; no date on the page)

- Status: "in preview and is available at no charge". Pricing and rate limits "likely to change". The page does not say whether tokens are billed during the preview; it reads as free.
- Daily cap: free tier 8 h of YouTube video per day; paid tier "no limit based on video length".
- Videos per request: up to 10 for Gemini 2.5 and later.
- **Public videos only (not private or unlisted)**, so it cannot be used before publication or on unlisted uploads.
- Tokens:
  - Frames are sampled at 1 fps.
  - Low resolution: 66 tokens per frame. Default/high: 258 tokens per frame.
  - Audio: 32 tokens/s.
  - Page summary: "≈100 tokens/s at default (low) media resolution", "≈300 tokens/s at high".
  - A 1M-context model takes about 3 h of video at low resolution, 1 h at high.
- Cost of 1 h of video if billed (U, my arithmetic at preview-free tokens otherwise):
  - Low resolution, about 360k tokens: 3.5 Flash-Lite $0.11; 3.8 Flash $0.27 now, $0.54 after Jan 1 2027.
  - High resolution, about 1.08M tokens: over 1M, so it does not fit; needs splitting or clipping.
- Terms: the Gemini API terms have **no YouTube clause**. The YouTube Terms of Service were not checked.

## 4. Vision on CPU

| Component | Licence | Format | Notes | Tag |
|---|---|---|---|---|
| YuNet face detector (OpenCV Zoo) | **MIT** | ONNX: 2023mar fp32/int8/int8bq; **2026may is the default, with dynamic input size** | OpenCV `FaceDetectorYN`, 5 landmarks (U); no ms/frame on the page (U: a few ms at 320 px) | V: https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet |
| SCRFD / RetinaFace / buffalo_l (InsightFace) | code MIT; **pretrained models "non-commercial research purposes only"**; buffalo_l needs a licence by e-mail | ONNX | **Not usable commercially without a licence** | V: https://github.com/deepinsight/insightface |
| MediaPipe Face Detection (BlazeFace), Face Landmarker, Hands, Pose | U: Apache-2.0 | tflite; JS/WASM (`@mediapipe/tasks-vision`) runs in the browser or Node with workarounds (U) | | U |
| RTMPose (MMPose) | U: Apache-2.0 | ONNX via rtmlib (U) | | U |
| TalkNet-ASD | MIT; AVA validation mAP 92.3 | PyTorch, CUDA by default; CPU needs code edits | face detector in the demo not named on the page (U: S3FD) | V: https://github.com/TaoRuijie/TalkNet-ASD |
| Light-ASD | MIT; AVA mAP 94.06; weights included | no ONNX mentioned | U: about 1M parameters, CPU-friendly | V: https://github.com/Junhua-Liao/Light-ASD |
| LoCoNet, newer active-speaker models | not checked | | | – |

CPU speed on low-resolution proxies: no primary benchmarks found. U: YuNet at 320×180 plus Light-ASD on 112-px face crops should run faster than real time on 6 vCPU if detection runs at 5–10 fps with tracking in between.

## 5. Shots, audio events, beats

| Tool | Licence | Flag | Tag |
|---|---|---|---|
| PySceneDetect v0.7.3 (Nov 8 2026) | BSD-3 | – | V: https://github.com/Breakthrough/PySceneDetect |
| TransNetV2 | repo MIT (weights not stated separately); F1 77.9 ClipShots / 96.2 BBC / 93.9 RAI; PyTorch inference available | – | V: https://github.com/soCzech/TransNetV2 |
| AutoShot | not checked | – | – |
| YAMNet | U: Apache-2.0 | – | U |
| PANNs | U: MIT | – | U |
| inaSpeechSegmenter | U: MIT | – | U |
| librosa | U: ISC | – | U |
| aubio | U: GPL-3.0 | **copyleft** | U |
| madmom | code BSD; **models and data CC BY-NC-SA 4.0** | **non-commercial models** | V: https://github.com/CPJKU/madmom |
| BeatNet | repo shows CC-BY-4.0; depends on madmom for DBN inference (U whether it pulls in the non-commercial models) | check | V/U: https://github.com/mjhydri/BeatNet |
| Essentia | **AGPL-3.0, "for non-commercial applications"**, commercial licence from UPF; **TF models CC BY-NC-SA 4.0** | **AGPL + non-commercial** | V: https://essentia.upf.edu/licensing_information.html |

## 6. Prior art for reframing and AI clipping

- **Google AutoFlip:** a legacy MediaPipe solution, "Support ended" as of Mar 1 2023; code stays as-is (S, from the MediaPipe Solutions guide https://ai.google.dev/mediapipe). U on how it worked: shot detection, then salient-region detection, then a per-shot camera mode (stationary, panning or tracking) chosen from motion, then path smoothing.
- **ClipsAI:** MIT. Finds clips from a WhisperX transcript, uses pyannote diarization (Hugging Face token) to follow the current speaker, then resizes to 9:16. Arabic not mentioned. 68 commits; last-commit date not shown (V: https://github.com/ClipsAI/clipsai).
- Algorithms worth borrowing (U, standard literature, not verified today):
  - Grundmann et al., "Auto-Directed Video Stabilization with Robust L1 Optimal Camera Paths" (CVPR 2011): an L1-optimal path that is piecewise constant, linear or parabolic, which gives static shots and smooth pans.
  - A dead zone or hysteresis band around the subject, so the camera holds until the face leaves the band.
  - Speaker cuts: switch the crop target only on a speaker change lasting at least about 1–1.5 s, and cut hard at shot boundaries instead of panning across them.
  - A two-speaker split-screen fallback when both are active.
- Commercial tools' published methods (Opus Clip and others): not checked.

## 7. Upscaling a 608×1080 crop to 1080×1920 (factor 1.78)

- **Real-ESRGAN:**
  - BSD-3 code; weight licence not stated separately.
  - Models: x4plus, x2plus, realesr-general-x4v3 ("tiny"), animevideov3.
  - The ncnn-vulkan portable binary is dated 20220424, so the project has been dormant since 2022.
  - V: https://github.com/xinntao/Real-ESRGAN
- **SeedVR2** (ByteDance, one-step diffusion video restoration, 3B/7B):
  - Licence reported as Apache-2.0 (S, ComfyUI wiki).
  - arXiv v2 Jan 28 2026 (S): https://arxiv.org/abs/2506.05301
  - fal hosts an image version at $0.001/megapixel (V: https://fal.ai/pricing). For 12 min at 30 fps (21,600 frames of 2.07 MP) that is about **$45** (U arithmetic).
- **FlashVSR** (CVPR 2026): about 17 fps at 768×1408 on an A100 (S, CVPR abstract). Weights and licence unconfirmed.
- CPU speed: Real-ESRGAN on CPU is far too slow for 21,600 frames (U).
- GPU cost (U, my estimate): general-x4v3 on an L4 at an assumed 10–20 fps output gives 18–36 min of GPU time, so $0.25–0.50 on Modal L4 ($0.80/h).
- **Cheap path:** download the 1440p or 2160p source. A 9:16 crop of 2160p is 1215×2160, so it only needs downscaling; of 1440p it is 810×1440, about 1.33× up. Then Lanczos plus mild unsharp in ffmpeg. Near-zero cost (U), though it depends on the creator uploading 1440p or more.

## 8. GPUs that scale to zero

| Provider | Price | Notes | Tag |
|---|---|---|---|
| Modal | per second: T4 $0.000164 ($0.59/h); L4 $0.000222 ($0.80/h); A10 $1.10/h; L40S $1.95/h; A100-80 $2.50/h; H100 $3.95/h | CPU $0.0000131 per core-s; $30/month free on Starter; picking a region costs 1.15–1.75× | V: https://modal.com/pricing |
| RunPod Serverless | per hour by VRAM: 16 GB $0.58; 24 GB (L4/A5000/3090) $0.75; 4090 $1.34; 48 GB L40S $1.75; A100-80 $2.72; H100 $5.39 | the page does not split flex and active worker rates; Pods: L4 $0.59/h secure, 4090 $0.89 secure / $0.34 community | V: https://www.runpod.io/pricing |
| Replicate | T4 $0.81/h; L40S $3.51/h; A100-80 $5.04/h; H100 $5.49/h; CPU $0.36/h | **private models bill setup and idle time** | V: https://replicate.com/pricing |
| fal | H100 $4.50/h list, "as low as" $2.49/h | | V: https://fal.ai/pricing |
| Google Cloud Run GPU | **price not readable** | L4: at least 4 CPU / 16 GiB (8/32 recommended). RTX PRO 6000: at least 20 CPU / 80 GiB. Instance-based billing required; GPU billed for the whole instance lifecycle. Scales to zero; about 5 s start with drivers preinstalled. Default quota 3 GPUs per region with zonal redundancy off (redundancy on is the default and costs more). L4 regions: asia-southeast1, europe-west1/4, us-central1, us-east4, asia-south1 by invitation | V: https://docs.cloud.google.com/run/docs/configuring/services/gpu |

- **Colab** (V: https://research.google.com/colaboratory/faq.html, no date): always disallowed on all managed runtimes: "file hosting, media serving, or other web service offerings not related to interactive compute with Colab". Paid plans lift only the free-tier restrictions (SSH, web UI, distributed workers). **Production or API serving from Colab Pro+ is not allowed.** The FAQ points to Colab Enterprise or GCP instead.
- Google Cloud credits and Gemini API / Vertex AI: **not verified**. U: credits usually apply to Vertex AI and to Gemini API usage billed through a Cloud billing account; some programs exclude third-party Marketplace models.

## 9. Burned-in captions (Arabic RTL in Cairo, plus a Latin line with a gradient fill)

- **libass:** 0.17.5 released 2026-06-24 (V: https://github.com/libass/libass). HarfBuzz/FriBidi not mentioned on that page; U: libass shapes with HarfBuzz and handles bidi with FriBidi.
- U: ASS colour tags `\1c` and `\3c` are solid colours only. The VSFilterMod gradient tags (`\1vc` and similar) are **not supported by libass**. The README says libass is "mostly compatible with VSFilter", and VSFilterMod's extensions are separate.
- **Clip-slice technique (U):** duplicate the Latin event N times, each with `\clip(x1,y1,x2,y2)` on a horizontal band (2–4 px) and its own `\1c` interpolated from yellow (#FFD700) to orange. Put the `\bord` and `\3c` stroke on a separate base event underneath, so the stroke is not repeated per slice.
  - Cost: render time grows with N events.
  - Pitfall: with `\blur` or `\be`, the slice edges can show seams.
  - Pitfall: per-word karaoke highlighting multiplies the event count.
- **Arabic in libass (U):**
  - Set `Encoding=1` and font `Cairo`.
  - Avoid inline override tags in the middle of a word: a tag splits the shaping run and breaks letter joining.
  - Mixed Arabic and Latin on one line can reorder; keep each language on its own event or line.
  - Ship the font through `fontsdir` in ffmpeg's `subtitles` filter, or use `ass=...:fontsdir=` to avoid falling back to system fonts.
- **Alternative, image overlay (U):** render each caption frame or word state as a PNG and composite with ffmpeg `overlay`, so the gradient and stroke are trivial.
  - **@napi-rs/canvas:** Skia-based with zero system dependencies; `GlobalFonts.registerFromPath`; `strokeText` (V: https://github.com/Brooooooklyn/canvas). Arabic shaping and bidi not stated on the page (U: Skia's text layout uses HarfBuzz, and canvas `fillStyle = createLinearGradient()` works on text).
  - **Pango/Cairo** (`node-canvas`, `pango-view`, or Python pangocairo): shaping with HarfBuzz and bidi via FriBidi, mature for Arabic (U).
  - Performance (U): overlaying a pre-rendered transparent PNG or QuickTime-animation sequence on a 1080×1920 encode is cheap next to the x264 encode itself. Use `-filter_complex` with `overlay=enable='between(t,a,b)'` per caption, or one transparent video track.

## 10. Picking moments that will perform

- **yt-dlp:** the info dict has a `heatmap` field: "A list of dictionaries", each with a "value" normalized float from 0 to 1 (V, `yt_dlp/extractor/common.py`). U: there are also start_time and end_time keys, and the field is present only when YouTube shows "Most replayed", i.e. enough views. A brand-new video has none, so it does not help at publication time.
- A comments list is available (V, same file). Mining timestamped comments (U) is equally delayed after publication.
- yt-dlp now needs `yt-dlp-ejs` and a JavaScript runtime ("deno (recommended)"; "Only deno is enabled by default") for full YouTube support (V: yt-dlp README).
- LLM-based highlight detection evaluations, short-video engagement predictors, and posting-time bandits: **not researched today**. U leads: the QVHighlights / Moment-DETR benchmarks; Thompson-sampling bandits over posting slots are a standard pattern.

## 11. Open-weight Arabic LLMs (fine-tune candidates)

| Model | Size | Licence | Arabic standing | Tag |
|---|---|---|---|---|
| Jais-2-70B-Chat (and Jais-2-8B) | 70B (72B in BF16), 8k context | **Apache-2.0** per card; gated | developers claim top AraGen scores; covers MSA, dialects and code-switching (dialects not named); paper arXiv 2608.13580 (2026) | V: https://huggingface.co/inceptionai/Jais-2-70B-Chat |
| Falcon-H1-Arabic | 3B / 7B / 34B, Jan 2026, hybrid Mamba-Transformer | "Falcon LLM License", Apache-based with an acceptable-use policy (S); the Hugging Face card returned 401 | reported #1 on OALL (S, 75.36) | S |
| ALLaM-7B-Instruct-preview (HUMAIN) | 7B, **4k context** | Apache-2.0 | ArabicMMLU 67.78, average 64.42 (vendor) | V: https://huggingface.co/humain-ai/ALLaM-7B-Instruct-preview |
| Fanar-1-9B-Instruct (QCRI) | 8.7B, built on Gemma-2-9B | Apache-2.0 tag on the card (U: interacts with the Gemma base terms) | MSA, Gulf, Levantine, **Egyptian**; OALL v2 66.29, ArabicMMLU 67.69 | V: https://huggingface.co/QCRI/Fanar-1-9B-Instruct |
| SILMA-9B-Instruct v1.0 | 9B, Gemma 2 base | **Gemma Terms of Use** | claimed top open Arabic model "until February 2025"; Kashif 2B is for RAG | V: https://huggingface.co/silma-ai/SILMA-9B-Instruct-v1.0 |
| Gemma (≤ 3) | – | Gemma Terms of Use (last modified Apr 1 2026), with a prohibited-use policy and Google's right "to restrict (remotely or otherwise) usage". **Gemma 4 has a separate licence at ai.google.dev/gemma/apache_2** (Apache-2.0 implied, not confirmed) | – | V: https://ai.google.dev/gemma/terms |
| Qwen3 / Qwen2.5, Llama 3.x, AceGPT | – | U: Qwen Apache-2.0; Llama community licence (700M monthly-user cap, attribution) | not checked | U |

The QIMMA leaderboard (TII, 2026, https://huggingface.co/blog/tiiuae/qimma-arabic-leaderboard) is a newer, quality-filtered Arabic leaderboard; not read.

## 12. Worked cost for one 1-hour Arabic video giving 4 × 3-minute clips

Shared assumptions (U):
- About 140 spoken words per minute, so about 8,400 words.
- Transcript with segment timestamps for the LLM is about 30k tokens (Arabic at about 2.5 tokens per word, plus timestamps; +30% on Claude 4.7+ tokenizers is already folded in).
- Selection output is about 3k tokens.
- Captions and metadata per clip: about 3.5k tokens in (clip transcript about 1.5k plus style guide about 2k) and about 3k out (Arabic and English lines with timings, title, description, hashtags). For 4 clips that is about 14k in and 12k out.
- Rendering and cutting run on the customer's server; the marginal cost there is $0.

### A. Everything through APIs

| Step | Choice | Cost |
|---|---|---|
| Full-hour ASR with word timings | ElevenLabs Scribe $0.20/h (V price), or Gemini 3.5 Transcribe about $0.30/h in two 30-min requests, or Deepgram Nova-3 multilingual $0.31/h | $0.20–0.31 |
| Visual pass on the long video | Gemini 3.8 Flash on the YouTube URL, low resolution, about 360k tokens in plus 4k out | $0.29 if billed ($0 during the free preview; $0.57 after Jan 1 2027) |
| Selection | Sonnet 5.5: 30k in × $2 + 3k out × $10 | $0.09 (Opus 5.5: $0.18) |
| Captions and translation | Sonnet 5.5: 14k × $2 + 12k × $10 | $0.15 (Haiku 5.5: $0.007) |
| Upscale (optional) | Real-ESRGAN tiny on a Modal L4, 18–36 min | $0.25–0.50 (U) |
| **Total** | | **about $0.75 without upscale; about $1.25 with it; about $1.40 with Opus** |

### B. Everything on the 6-vCPU server

| Step | Choice | Time (U) |
|---|---|---|
| ASR | faster-whisper large-v3-turbo int8 (or large-v3) | 15–30 min (40–90 min for large-v3) |
| Alignment | WhisperX with the Apache Arabic wav2vec2 model | about 5–10 min |
| Selection | 7–9B Q4 LLM (Fanar or ALLaM), about 6 GB RAM | ALLaM's 4k and Jais-2's 8k context force chunking; prefill at an assumed 30–60 tokens/s means 10–20 min for 30k tokens; generation 3–8 tokens/s |
| Faces, active speaker, shots | CPU, on low-resolution proxies | about 10–20 min |
| **Total** | | **$0 marginal; about 1–2.5 h of full-CPU time**, which competes with n8n and rendering |

Quality lost in design B:
- Dialect WER: on Cohere's own evaluation Whisper large-v3 trails Cohere Arabic in every dialect (the per-dialect figures need a re-read). Turbo is somewhat worse than v3 (Groq lists 12% against 10.3% WER).
- Moment selection and English translation are much weaker from a 7–9B model.
- No visual understanding beyond faces and shots.
- Long runs risk overlapping with the next job.
- Cohere Transcribe Arabic (Apache-2.0, best Arabic WER) has no CPU guidance and no timestamps, so it would still need forced alignment.

### C. Hybrid

| Step | Choice | Cost |
|---|---|---|
| Coarse full-hour transcript | Groq whisper-large-v3-turbo ($0.04/h), or local turbo at $0 | $0–0.04 |
| Coarse visual pass | Gemini 3.5 Flash-Lite on the YouTube URL, about 360k tokens × $0.30 | $0 during the preview, $0.11 if billed |
| Selection | Sonnet 5.5 through the Batch API: 30k × $1 + 3k × $5 | $0.045 (Haiku 5.5 standard: $0.005) |
| Premium ASR on the selected 12 min plus margins, about 16 min | ElevenLabs Scribe or Gemini 3.5 Transcribe (under the 30-min cap, so one request) | $0.05–0.08 |
| Captions | Sonnet 5.5 standard $0.15, or batch $0.075 | $0.075–0.15 |
| Upscale | avoided by downloading 1440p/2160p; Lanczos plus sharpen in ffmpeg | $0 |
| **Total** | | **about $0.17–0.42 per video** |

Hybrid caveats:
- A coarse Whisper transcript may misread dialect during selection; the selection pass tolerates that, the captions do not.
- The Groq and Gemini free tiers involve data use: Gemini's unpaid tier allows training and human review, so use the paid tier for customer content.
- Data leaves the region: Groq, Google and Anthropic default routing; OpenAI is the only provider with a UAE processing option found today.

## Surprises

- **Claude prices changed.** Opus 5.5 is $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50. Haiku 5.5 becomes 5× more expensive above 100k prompt tokens. Cache hits are 0.05× on Opus and Sonnet 5.5. Tokenizers since 4.7 produce about 30% more tokens. Sonnet 5's introductory $2/$10 became permanent.
- **Gemini prices are scheduled to double:** Gemini 4 Carbon/Argon on Dec 1 2026; 3.8/3.6 Flash, Flash TTS and Robotics ER on Jan 1 2027. Gemini 2.5 Flash and 2.5 Pro are deprecated and auto-routed on Dec 1 2026. A design pinned to a 2025 model name will silently change model.
- **Gemini 3.5 Transcribe** gives word timestamps and diarization at about $0.30/h, but caps a request at 30 min when those features are on. It lists only `ar-EG` for Arabic and warns that word timestamps can reduce accuracy.
- **Gemini YouTube-URL input is free during the preview**, works only for public videos, and takes 10 videos per request on 2.5+. One hour is about 360k tokens at low resolution, and high resolution does not fit an hour into 1M.
- **The best Arabic ASR is now an Apache-2.0 open model** (Cohere Transcribe Arabic, 2B, July 2026), but it has no timestamps and no diarization. Parakeet v3 has no Arabic.
- **Licences that block commercial use:** the MMS forced-aligner weights, including ctc-forced-aligner's default model (CC-BY-NC); InsightFace's pretrained models (SCRFD, RetinaFace); madmom's models; Essentia (AGPL plus non-commercial models); aubio is GPL (U).
- **DeepSeek's terms explicitly allow distillation** from outputs. Anthropic forbids training competing AI models, and Google forbids developing models that compete with its services. DeepSeek data sits in the PRC, under PRC law, and the API training policy is unstated. DeepSeek now has peak and off-peak prices.
- **Replicate bills private models for idle and setup time.** Cloud Run GPUs require instance billing and at least 4 vCPU / 16 GiB for an L4. **Colab may not serve web services**, even on paid plans.
- **AutoFlip support ended in March 2023.** Real-ESRGAN has been dormant since 2022.
- **yt-dlp now needs deno** for full YouTube support. The heatmap is empty on new videos.
- **Jais 2 (70B) is Apache-2.0** per its card. Gemma 4 has a separate licence (apache_2), while SILMA stays under the Gemma terms.
- **OpenAI offers UAE in-region processing** for select models, and its transcription endpoint is eligible for zero data retention.

## Could not verify

- Google Cloud Speech-to-Text (Chirp 2/3) prices: the page was truncated.
- Cloud Run GPU per-second price: neither the page nor the search showed numbers.
- Fireworks Whisper price: not on its pricing page.
- Groq's general pricing page showed nothing; I used its speech docs instead.
- OpenAI services agreement (output and competing-model clause): HTTP 403.
- The live Open Universal Arabic ASR Leaderboard: the Space did not render. The numbers above are Cohere's vendor reproduction.
- Falcon-H1-Arabic model card: HTTP 401. Its licence is from secondary sources only.
- ElevenLabs $0.20/h: the rows were matched to plans by order and the figure conflicts with my memory; re-check.
- AssemblyAI Arabic support.
- Whether OpenAI gpt-4o-transcribe and gpt-transcribe return word timestamps.
- Deepgram feature support for Arabic.
- whisper.cpp DTW (not in the README).
- CPU real-time factors for large-v3 and turbo: no primary benchmark exists. All CPU timings above are my estimates.
- From memory, not checked today: the MediaPipe, RTMPose, YAMNet, PANNs, inaSpeechSegmenter, librosa and aubio licences; LoCoNet and AutoShot.
- Gemma 4 licence text.
- Google Cloud credits coverage of the Gemini API.
- Anthropic data retention period and processing regions beyond global/US.
- YouTube Terms of Service for Gemini URL ingestion.
- Research on engagement prediction, LLM highlight detection and posting-time bandits: not researched.
- GPU speed of Real-ESRGAN, SeedVR2 and FlashVSR: no primary numbers; the cost figures are mine.
- Whether @napi-rs/canvas shapes Arabic correctly.
- libass gradient behaviour: from memory.
