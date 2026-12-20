# Workers AI Whisper large v3 turbo: what the model takes and gives (read 2026-12-20)

For plan decision D2 (`docs/plans/2026-12-20-youtube-official-source.md` §7) and YT-6.

## Sources
- Model page: https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/ (read 2026-12-20). The page
  lists the parameters and the price, and links the schemas without showing them.
- The schema itself, from Cloudflare's documentation repository:
  `https://raw.githubusercontent.com/cloudflare/cloudflare-docs/production/src/content/workers-ai-models/whisper-large-v3-turbo.json`
  (read 2026-12-20).

## Facts
- Model id: `@cf/openai/whisper-large-v3-turbo`. Property `async_queue: true`.
- Price: **$0.000513 per audio minute** (USD). An hour of sound is about $0.031.
- Input, required `audio`: either a base64 string of the audio data, or `{ body, contentType }`.
  Optional fields: `task` (`transcribe` by default, or `translate`), `language`, `vad_filter` (false), `initial_prompt`,
  `prefix`, `beam_size` (5), `condition_on_previous_text` (true), `no_speech_threshold` (0.6),
  `compression_ratio_threshold` (2.4), `log_prob_threshold` (-1), `hallucination_silence_threshold`.
- Output: `transcription_info` (`language`, `language_probability`, `duration`, `duration_after_vad`), `text`,
  `word_count`, `segments[]` (`start`, `end`, `text`, `temperature`, `avg_logprob`, `compression_ratio`,
  `no_speech_prob`, `words[]` with `word`, `start`, `end` in seconds), and `vtt`.
- Neither the page nor the schema gives a limit on the audio's size or length. Cloudflare's chunking tutorial
  (https://developers.cloudflare.com/workers-ai/tutorials/build-a-workers-ai-whisper-with-chunking) sends 1 MB chunks
  and returns plain text. Its example decodes an MP3.

## What is not known yet (needs a real call)
- Whether an Ogg/Opus chunk is decoded. The product sends MP3, the format Cloudflare's own example uses.
- The quality of the word timings on Arabic and English speech, and the real cost of a run. The plan asks for two
  samples (one Arabic, one English). No Cloudflare account was reachable from the session that read this
  (ISSUES `W-210`).

## The choice it supports (D2, provisional)
Whisper on Workers AI, not Gemini audio through the model seat. Reasons:
1. Its schema gives the start and end of each word, which captions and cutting need. A general model gives words
   without a contract on their times.
2. It runs on the Worker's own binding, with no key to hold (ADR-150), at about $0.031 an hour of sound.
