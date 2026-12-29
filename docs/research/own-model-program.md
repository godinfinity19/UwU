# A model of our own: candidates, recipes, data, law and method (2026-11-10)

> **What this is.** Research for the owner's request of 2026-11-10: fine-tune a model of our own on
> Google Colab, export it, and run it in production on our CPU-only engine servers, built the careful
> way a lab would build it. Gathered that night by a read-only researcher (Opus 5.5) from model cards,
> licences, official docs and papers, then read by the main session. Each fact is marked **V** (read on
> the primary page that day), **S** (third-party only) or **U** (from memory or inferred). The proposal
> built on it is `REMASTER-PLAN/MODEL-PROGRAM.ar.md`.
>
> **Checked a second time by the main session, on the primary page:**
> - **Qwen3.5-4B:** Apache-2.0, 262,144-token context, thinking mode on by default (turned off with
>   `enable_thinking: false` in the chat template arguments), "201 languages and dialects" with Arabic
>   not named ([model card](https://huggingface.co/Qwen/Qwen3.5-4B)).
> - **Jais-2-8B-Chat:** Apache-2.0, gated behind sharing contact details, 8,192-token context, AraGen
>   58.64, Arabic-prompt IFEval 58.17 ([model card](https://huggingface.co/inceptionai/Jais-2-8B-Chat)).
> - **Anthropic's evals post (2026-01-09):** start with 20 to 50 tasks drawn from real failures; keep
>   capability evals (a hill to climb) apart from regression evals (near 100%); code graders where
>   possible, model graders where needed and calibrated against people, human graders sparingly; grade
>   the outcome, not the path; read the transcripts; pass^k for consistency
>   ([post](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)).
> - **Cohere Transcribe Arabic, DeepSeek's distillation clause, Colab's ban on serving, and the
>   Anthropic and Google clauses on competing models** were checked earlier the same day
>   (`docs/research/content-repost-ai-stack.md`).
>
> **Measured on our own server, not researched:** the last section of this file, "Measured on customer
> zero", written by the main session on 2026-11-11. No CPU speed anywhere else in this file is a
> measurement.

## 1. Small open-weight LMs for (B)

| Model | Size | Licence (key point) | Context | Arabic evidence | GGUF / llama.cpp | Flags |
|---|---|---|---|---|---|---|
| Qwen3-4B / 8B | 4.0B (3.6B non-emb) | Apache-2.0 (V) https://huggingface.co/Qwen/Qwen3-4B | 32,768 native, 131,072 with YaRN (V) | Card: "100+ languages and dialects", Arabic dialects not named (V). No Arabic leaderboard score found | GGUF in common use (U). Card: regenerate the GGUF to use YaRN (V) | Thinking mode is on by default; `enable_thinking=False` turns it off (V) |
| **Qwen3.5-4B / 9B** (also 0.8B, 2B), released about 2026-03-02 (S) | ~4B (card metadata shows 5B including the vision encoder) (V) | Apache-2.0 (V) https://huggingface.co/Qwen/Qwen3.5-4B | 262,144 native, about 1.01M with YaRN (V) | "201 languages and dialects", Arabic not named (V). No Arabic leaderboard number found | Card links quantised builds "usable in llama.cpp, Ollama, LM Studio" but does not state official support (V). GGUFs exist and Ollama lists `qwen3.5:9b` (S) https://artificialanalysis.ai/articles/qwen3-5-small-models | Hybrid Gated DeltaNet plus gated attention, with a vision encoder (V). Thinking is on by default. Recommended presence_penalty 1.5 (V) |
| Gemma 3 (1B/4B/12B) | – | Gemma Terms of Use, last modified 2026-04-01 (V) https://ai.google.dev/gemma/terms | – | Not checked | Yes (U) | **Gemma terms §1.1(e): "Model Derivatives" include models trained on "synthetic data Outputs by Gemma".** Restrictions flow down (V) |
| **Gemma 4 E4B** (also E2B, 26B MoE, 31B) | 4.5B effective, 8B with embeddings (V) | Apache 2.0 (V) https://huggingface.co/google/gemma-4-E4B-it. The Gemma terms page says Gemma 4 has a separate licence (V) | 128K (V) | "35+ languages out of the box, pretrained on 140+", Arabic not named. MMMLU 76.6 (V) | Not checked (U: likely) | Also takes audio input, max 30 s (V). Not an ASR replacement for long audio |
| Llama 3.2 1B/3B | 3B | Llama 3.2 Community Licence, "a custom, commercial license" (V) https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct | 128k | **Arabic is not an officially supported language** (V) | Yes (U) | 700M MAU cap; must display "Built with Llama"; a model trained on Llama outputs must have a name starting with "Llama" (V). Weak fit |
| Phi-4-mini-instruct | 3.8B | MIT (V) https://huggingface.co/microsoft/Phi-4-mini-instruct | 128K | Arabic is listed. Multilingual MMLU 49.3 versus 64.4 for Qwen2.5-7B. Card warns "Languages other than English will experience worse performance" (V) | Yes (U) | Weak on Arabic |
| **Jais-2-8B-Chat** | 8B | Apache 2.0, gated (you agree to share contact info) (V) https://huggingface.co/inceptionai/Jais-2-8B-Chat | **8,192** (V) | AraGen-12-24 (3C3H) 58.64%, top of the card's table. Covers MSA, regional dialects and code-switching; Egyptian not named (V) | Card links community quants for llama.cpp, Ollama and LM Studio (V). Mainline arch support not verified | Paper listed as arXiv 2608.13580, "Jul 7" 2026 (V, as shown) |
| ALLaM-7B-Instruct-preview | 7B | Tag says Apache-2.0, text says "see LICENSE file" (V) https://huggingface.co/humain-ai/ALLaM-7B-Instruct-preview | **4,096** (V) | Arabic average 64.42; Ar-IFEval 31.34 (weak instruction following) (V) | Not checked | Short context; weak IFEval matters for JSON |
| Fanar-1-9B-Instruct | 8.7B | Apache 2.0 on the card (V) https://huggingface.co/QCRI/Fanar-1-9B-Instruct | 4,096 (V) | MSA plus Gulf, Levantine and Egyptian (V). ArabicMMLU 67.69 (V) | Gemma-2 arch, so yes (U) | **Continually pretrained from gemma-2-9b (V). It is a Gemma Model Derivative, so the Gemma terms likely apply despite the Apache tag (U, legal inference)** |
| Falcon-H1-Arabic 3B / 7B (34B too) | 3B, 7B | **Not verified.** The HF card returned 401. TII's terms page has no H1 licence (V) https://falconllm.tii.ae/falcon-terms-and-conditions.html. Third parties say "Falcon LLM License" (S). The Falcon-H1 base card says "Falcon-LLM License" (V) https://huggingface.co/tiiuae/Falcon-H1-7B-Instruct | 3B: 128K; 7B: 256K (V) https://huggingface.co/blog/tiiuae/falcon-h1-arabic (2026-01-05) | OALL: 3B about 62%, 7B 71.7%. Training includes Egyptian, Levantine, Gulf and Maghrebi; AraDice covers Egyptian, Gulf and Levantine (V, vendor-reported) | The Falcon-H1 base card says llama.cpp works and links an official GGUF collection (V). Older docs pointed to a TII fork (S). Arabic GGUFs not verified | Highest claimed Arabic score per parameter, but the licence is unread: blocker until read |
| SILMA-9B-Instruct v1.0 | 9B | Gemma licence (V) https://huggingface.co/silma-ai/SILMA-9B-Instruct-v1.0 | Not stated | AlGhafa 71.85, MMLU-ar 52.55 (V) | Gemma-2, so yes (U) | Also SILMA-Kashif-2B (RAG/QA) (V) |
| AceGPT-v2-8B-Chat | 8B | Apache-2.0 tag (V) https://huggingface.co/FreedomIntelligence/AceGPT-v2-8B-Chat | Not stated | ArabicMMLU 62.21 (V) | Yes (U) | Base appears to be Llama-3-8B (U), so the Llama 3 licence would flow down. Dated 2024 |
| Command R7B Arabic (02-2025) | ~8B | **CC-BY-NC-4.0 plus Cohere AUP: NOT commercial** (V) https://huggingface.co/CohereLabs/c4ai-command-r7b-arabic-02-2025 | 128K | Average 69.3, IFEval-ar 69.0 (V) | – | Excluded, licence |
| **Nile-Chat-4B** (2025, MBZUAI-Paris) | 4B | Gemma licence; base gemma-3-4b-pt (V) https://huggingface.co/MBZUAI-Paris/Nile-Chat-4B | Not stated; trained at 2,048 max length (V) | **Egyptian-specific, Arabic script and Arabizi.** Arabic-script average 57.85 versus 48.76 for gemma-3-4b-it (V) | Gemma-3, so likely (U) | Only Egyptian-specialised small model found. Gemma terms apply |

The Open Arabic LLM Leaderboard and AraGen Spaces did not load (V: the Space pages showed only "Refreshing"), so there is no independent ranking.

**Shortlist for a 6-vCPU CPU server (my judgement, U):**
1. **Qwen3.5-4B**: plain Apache-2.0, long context, ~2.5–3 GB at Q4, the cheapest to run, and broad tooling. Its Arabic and Egyptian quality is unproven, and the hybrid DeltaNet arch is new in llama.cpp, so pin a llama.cpp version that has been tested.
2. **Jais-2-8B-Chat**: plain Apache-2.0 and the best documented Arabic score (AraGen) in its class. About 2x slower than a 4B model, and the 8K context is enough for one 16-min transcript (U: about 3–5K tokens).

Alternates: Gemma 4 E4B (Apache) if Qwen3.5 underperforms on Egyptian. Falcon-H1-Arabic-3B only once its licence text has been read. Decide by our own held-out Egyptian and Gulf eval, not by leaderboards.

## 2. Fine-tuning on one Colab GPU

Tools:
- **Unsloth** docs (moved to unsloth.ai/docs) are current (V).
- PEFT and TRL: standard (U).
- Axolotl: active config-driven trainer (U, not checked today).

QLoRA settings, from Unsloth's guide (V, undated) https://unsloth.ai/docs/get-started/fine-tuning-llms-guide/lora-hyperparameters-guide:
- r = 16 or 32, alpha = r or 2r, dropout 0, bias "none".
- Targets: all seven projections, `q,k,v,o,gate,up,down`.
- LR 2e-4 (5e-6 for DPO/GRPO), 1–3 epochs ("more than 3 … diminishing returns").
- Weight decay 0.01, warmup 5–10%, effective batch 16 (2 × 8 accumulation).
- QLoRA uses about 4× less VRAM, at a small accuracy cost.
- Train on responses only: about +1%, larger for multi-turn.
- Training loss below 0.2 is a sign of overfitting.
- Arch-specific response markers are given for Llama and Gemma.

Data amount:
- LIMA: 1,000 curated examples were enough for general alignment (V) https://arxiv.org/abs/2305.11206.
- For narrow JSON or rewrite tasks, a few hundred to a few thousand clean examples per task is typical (U). Measure with a learning curve (250/500/1k/2k) on the held-out set.

Template and tokenizer pitfalls (V, Unsloth GGUF page):
- Use the same chat template at train and inference.
- Set the correct EOS; a wrong one gives "gibberish in longer generations".
- Watch double or missing BOS.
- Qwen3/3.5 also: disable thinking consistently in data and at inference (V, Qwen cards).

GGUF export (V) https://unsloth.ai/docs/basics/running-and-saving-models/saving-to-gguf:
- `model.save_pretrained_gguf(dir, tokenizer, quantization_method="q4_k_m")`.
- Or `save_pretrained_merged(..., save_method="merged_16bit")`, then `convert_hf_to_gguf.py --outtype f16`, then `llama-quantize`.
- Unsloth labels q4_k_m and q5_k_m "recommended". q8_0 is acceptable but heavy.

Size and speed by quant, from the llama.cpp quantize README for Llama-3.1-8B (V, hardware unstated) https://github.com/ggml-org/llama.cpp/blob/master/tools/quantize/README.md:

| Quant | Size | tg128 |
|---|---|---|
| Q4_K_M | 4.58 GiB | 71.9 t/s |
| Q5_K_M | 5.33 GiB | 67.2 t/s |
| Q8_0 | 7.95 GiB | 50.9 t/s |

The README gives no quality numbers. U: Q5_K_M or Q8_0 for a 4B model are affordable here. Measure Arabic degradation on our eval rather than assuming.

Strict JSON (V) https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md:
- GBNF via `grammar`, `--grammar-file`.
- JSON Schema via `json_schema` (completion) or `response_format` (`/chat/completions`), `-j` on the CLI.
- Schema limits: `additionalProperties` defaults false; unsupported features are skipped silently; no `properties` plus `anyOf/oneOf`; nested `$ref` broken; `prefixItems` broken; numeric bounds integers only; `pattern` must be `^…$`.
- The schema "is only used to constrain the model output", so still describe it in the prompt.
- Keep our schemas flat; validate again with zod or pydantic.

CPU speed on 6 vCPU: **no primary measurement found.**
- Third party: Qwen3-8B Q4_K_M on 16 threads, pp512 210 t/s, tg128 26.4 t/s (S, desktop Ryzen).
- Third party: Qwen3-4B Q4_K_M about 6.5 t/s generation on a 16-thread CPU (S) https://itsfoss.com/testing-local-llms-without-gpu.
- A shared-vCPU VPS gives "low single digits" for 8B Q4, and bandwidth varies up to 3x across plans (S) https://www.ssdnodes.com/learn/ollama-vs-llama-cpp.
- Estimate (U), generation is memory-bound:
  - 4B Q4: tg ~6–12 t/s, pp ~40–100 t/s.
  - 8B Q4: tg ~3–6 t/s, pp ~20–50 t/s.
- Measure with `llama-bench -m x.gguf -p 512 -n 128 -t 6 -r 5` on the real server.

## 3. Speech (A)

**Whisper large-v3-turbo**: 809M parameters, decoder pruned "from 32 to 4" layers, MIT, word timestamps via `return_timestamps="word"` (V) https://huggingface.co/openai/whisper-large-v3-turbo.

**HF full fine-tune recipe** (2022-11-03, V) https://huggingface.co/blog/fine-tune-whisper:
- Seq2SeqTrainer; LR 1e-5; 500 warmup; 5,000 steps; batch 16; fp16; gradient checkpointing.
- Collator masks label padding with -100. WER via evaluate.
- whisper-small on Hindi: 63.5 → 32.0 WER with about 8 hours of data.

**LoRA for Whisper** (PEFT guide, V) https://huggingface.co/docs/peft/main/en/task_guides/int8-asr:
- large-v2 in 8-bit; r=32, alpha=64, targets q_proj and v_proj, dropout 0.05.
- LR 1e-3, 3 epochs. About 1% of parameters trainable.
- No WER result reported. Merge before CTranslate2 conversion (U).

**Distil-whisper recipe** (V) https://github.com/huggingface/distil-whisper/tree/main/training:
- Pseudo-label with the teacher (greedy, timestamps on).
- Drop samples whose normalised WER against the original text exceeds a threshold: 10% for English, 20 for Hindi, "based on the pre-trained model's WER".
- Student keeps all encoder layers and 2 decoder layers; freezing the encoder is suggested.
- Loss: cross-entropy plus KL.
- Data: aim for about 1,000 h for distillation. Below that, and when teacher WER is above 20%, fine-tune instead: "as little as 10 hours can significantly help".
- Hindi distil attempt reached 76% WER: a warning.

Note: turbo already has a 4-layer decoder, so fine-tuning turbo with labelled or pseudo-labelled data beats running a new distillation (U).

**Export to faster-whisper** (V) https://github.com/SYSTRAN/faster-whisper:
- `ct2-transformers-converter --model <dir> --output_dir out --copy_files tokenizer.json preprocessor_config.json --quantization float16`; int8 also works (U), or `compute_type="int8"` at load.
- `word_timestamps=True`, `vad_filter=True` (Silero), `BatchedInferencePipeline`.
- CPU benchmark is only for the *small* model: i7-12700K, 8 threads, int8 1m42s, batched 51s.
- turbo int8 on 6 vCPU: U, likely about real time to 0.5× real time for 12–16 min. Measure.

**Cohere Transcribe Arabic 07-2026** (V) https://huggingface.co/CohereLabs/cohere-transcribe-arabic-07-2026 and the blog https://huggingface.co/blog/CohereLabs/cohere-transcribe-arabic-07-2026-release (2026-07-07):
- 2B Conformer encoder-decoder, Apache 2.0.
- `transformers>=5.4.0` (the base model was tested with torch 2.10.0), or vLLM 0.19.0 with `--trust-remote-code`.
- **No timestamps, no diarisation.**
- No language detection, so pre-specify the language.
- Weak on code-switching. Transcribes non-speech, so put a VAD in front.
- OUAAL average WER 25.87 versus Whisper-v3-large 36.86 (blog, V):

| Test set | Cohere Transcribe Arabic | Whisper-v3-large |
|---|---|---|
| SADA | 37.47 | 55.96 |
| Casablanca | 49.71 | 71.81 |
| MGB-2 | 15.54 (OmniASR-7B is better at 14.13) | – |

- RTFx 525.
- VRAM not stated. BF16 weights are about 4 GB, so it should fit a Colab L4 or A100 (U).
- Long audio is chunked automatically (base card, V).
- Apache 2.0 places no restriction on outputs. I found no output clause on the card (V for the card text as fetched). Usable as a teacher.
- Caveat: 37–50% WER on Gulf (SADA) and Casablanca means its pseudo-labels on dialect need a filter. Possible filter (U): agreement with a second model, such as the Whisper fine-tune or OmniASR.

**CPU student alternatives:**
- NVIDIA `stt_ar_fastconformer_hybrid_large_pcd_v1.0`: 115M, CC-BY-4.0, "ready for commercial" use. About 1,100 h (MASC, CV17, FLEURS, Everyayah). Warns "poor performance in dialectal Arabic". Timestamps not on the card (V) https://huggingface.co/nvidia/stt_ar_fastconformer_hybrid_large_pcd_v1.0.
- Qwen3-ASR-1.7B: Apache-2.0, Arabic among its 30 languages. **Its ForcedAligner does not support Arabic.** GPU-oriented (V) https://huggingface.co/Qwen/Qwen3-ASR-1.7B.
- Moonshine-tiny-ar: 27M, licence "other", terms unreadable (V) https://huggingface.co/UsefulSensors/moonshine-tiny-ar.

**Forced alignment (commercial):**
- WhisperX: BSD-2. Its Arabic default is `jonatasgrosman/wav2vec2-large-xlsr-53-arabic` (V) https://raw.githubusercontent.com/m-bain/whisperX/main/whisperx/alignment.py.
- That model is Apache-2.0, CV-test WER 39.6 (V) https://huggingface.co/jonatasgrosman/wav2vec2-large-xlsr-53-arabic.
- **torchaudio MMS_FA weights are CC-BY-NC 4.0: not commercial** (V) https://docs.pytorch.org/audio/main/generated/torchaudio.pipelines.MMS_FA.html.
- Other options: faster-whisper's own cross-attention word timestamps (MIT), or the NeMo FastConformer CTC head (U).

## 4. Arabic speech datasets

| Dataset | Hours / dialects | Licence | Commercial? |
|---|---|---|---|
| Common Voice Arabic (v23) | 3.24 GB; hours not shown | CC0, plus a term not to identify speakers. Only on Mozilla Data Collective since Oct 2025 (S/V-snippet) https://mozilladatacollective.com/datasets/cmflnuzw47jng4x81tavetpul | Yes |
| FLEURS ar_eg | 2,827 utterances | CC-BY-4.0 (V) https://huggingface.co/datasets/google/fleurs | Yes, with attribution (it is read speech) |
| MASC | 1,000 h, 700+ YouTube channels, multi-dialect | Official licence field blank; HF mirror says CC-BY-NC-4.0 (S) https://ieee-dataport.org/open-access/massive-arabic-speech-corpus-masc | **Unclear, treat as NC.** Also YouTube-sourced |
| SADA | ~668 h, mostly Saudi | CC BY-NC-SA 4.0 on IEEE DataPort (S) https://ieee-dataport.org/node/14747 | **No** |
| Casablanca | 8 dialects incl. Egyptian and Emirati; only val and test released | CC-BY-NC-ND-4.0 (V) https://huggingface.co/datasets/UBC-NLP/Casablanca | **No.** Evaluation only, privately |
| MGB-2 (QCRI-ALT) | ~1,200 h challenge / "approximately 2000 hours" Al Jazeera | Restricted research licence: "You shall not make Commercial Use" (V) https://huggingface.co/datasets/QCRI/mgb2 | **No** |
| MGB-3 | ~16 h Egyptian YouTube (S) | Not found | Assume no |
| MGB-5 | Moroccan (U) | Not checked | Assume no |
| QASR | 2,000 h Al Jazeera | cc-by-nc-2.0, "Non-Commercial Purpose ONLY" (S) https://huggingface.co/datasets/QCRI/QASR | **No** |
| ArzEn | 12 h Egyptian–English code-switching | Licence not found (S) https://sites.google.com/view/arzen-corpus/home | Unknown |
| QCRI DACS | 2 h Egyptian | CC-BY-NC-4.0 (S) | No |
| MasriSpeech-ASR-Finetuning | "100+ h"? (conflicting) | Apache 2.0 on the card (S) | Provenance unverified |

Bottom line (U): openly commercial Arabic training audio is thin (CV, FLEURS, maybe MasriSpeech). Our own creators' audio, with their consent and pseudo-labelled by an Apache teacher, is the realistic training base. Non-commercial sets may at most serve as internal evaluation. Even that is debatable under NC-ND, so get legal review.

## 5. Distillation and the law

| Provider | Clause (verified text) | Reading |
|---|---|---|
| **DeepSeek** Open Platform ToS, effective 2026-04-29 (V) https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html | §4.2: outputs assigned to you. "You may apply the Inputs and Outputs … to a wide range of use cases", including "training other models (such as model distillation)" | **Explicitly allowed.** Best fit for the $40 |
| **Anthropic** Commercial Terms, effective 2025-06-17 (V) https://www.anthropic.com/legal/commercial-terms | §D.4: may not "access the Services to build a competing product or service, including to train competing AI models"; may not "reverse engineer or duplicate the Services"; Customer "owns its Outputs" | **Risk.** A narrow clip editor is arguably not "competing", but it is an LLM trained on Claude output. Use Claude as grader or critic, not as a source of training text, unless counsel clears it |
| **Google** Gemini API terms, effective 2026-03-23 (V) https://aistudio.google.com/docs/terms | "You may not use the Services to develop models that compete with the Services"; no reverse engineering or replication; no ownership claimed over content | Same risk as Anthropic |
| **OpenAI** | **Could not fetch (403).** From memory, the Terms of Use bar using Output "to develop models that compete with OpenAI" (U) | Risk; verify |
| **Gemma 3** (open weights) | Outputs are not Model Derivatives, but a model trained on Gemma synthetic outputs **is** one (V) https://ai.google.dev/gemma/terms | Gemma terms and the Prohibited Use Policy flow into our model |
| **Llama 3.2** | Training a distributed model on Llama outputs requires "Llama" at the start of its name (V) | Avoid as teacher |
| Apache-2.0 teachers (Qwen3.5, Gemma 4, Jais-2, Cohere Transcribe) | No output restrictions in Apache-2.0 (U; V for each card's licence tag) | Cleanest |

## 6. Anthropic method we can reuse

**Constitutional AI**, arXiv 2212.08073, 2022-12-15 (V) https://arxiv.org/abs/2212.08073
- What it is: SL stage = sample, self-critique, revise, fine-tune on the revisions. RL stage = AI preference labels, a preference model, then RL (RLAIF).
- Apply: write a clip-editor constitution (rubric for moments, dialect fidelity, no names or attacks, faithful translation). Teacher output is critiqued against it and revised before it enters the data. Later, optionally DPO on preference pairs judged against the same principles.

**Claude's constitution**, CC0 (V) https://www.anthropic.com/constitution
- What it is: priority-ordered properties, ordering "holistic rather than strict".
- Apply: a short ordered principle list (safety and policy, faithfulness to the transcript, schema validity, style); conflict rules stated explicitly.

**Claude's character**, 2024-06-08 (V) https://www.anthropic.com/research/claude-character
- What it is: the model generates prompts for each trait, produces several responses, ranks them against the traits, and a preference model is trained on that. Researchers still check each trait by hand.
- Apply: generate N candidates per transcript, rank them against the rubric, keep the best as SFT and best-versus-worst as DPO pairs. Humans spot-check every batch.

**Eval guidance** (V) https://platform.claude.com/docs/en/test-and-evaluate/develop-tests
- What it is: be task-specific, include edge cases, automate grading, "volume over quality". Graders can be code, Likert LLM or binary LLM; use a different model as grader.
- Apply: build the held-out set before training. Code graders cover JSON validity, line-count alignment and duration bounds. An LLM grader (not the teacher) covers dialect and hook quality.

**"Demystifying evals for AI agents"**, 2026-01-09 (V) https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents
- What it is: start with "20-50 simple tasks drawn from real failures". Separate capability evals from regression evals (regression should sit near 100%). Calibrate model graders against humans. "Read the transcripts!" Watch for saturation; use pass^k for consistency.
- Apply: a regression gate per release, and pass^k on JSON validity.

**System cards** (V) https://www.anthropic.com/system-cards
- What it is: they "document the capabilities, safety evaluations, and responsible deployment decisions".
- Apply: one model card per adapter version (data sources and licences, eval scores, known failures, intended use).

**"Building effective agents"**, 2024-12-19 (V) https://www.anthropic.com/engineering/building-effective-agents
- What it is: use the simplest solution; prompt chaining and routing; an evaluator-optimizer loop.
- Apply: separate narrow calls (score, hook, translate, split) rather than one mega-prompt. Use an evaluator-optimizer loop offline for data generation.

Data-quality and synthetic-data writing by Anthropic: no dedicated primary page found.

## 7. Production loop (U unless noted; no primary sources checked)

- Version together: dataset snapshot (content hash), base model revision, adapter, GGUF hash, llama.cpp commit, prompt and template.
- The frozen test set never enters training, is checked by hash, and is refreshed only by adding a new versioned split.
- Shadow mode: the new version runs alongside the current one on live jobs, and only the current one's output ships. Promote when the regression set holds and capability improves (Anthropic eval post, V for the concept).
- Rollback = repoint to the previous GGUF.
- Against forgetting: retrain from the base model on old plus new data (replay), not by stacking adapters. Keep the old regression suite.
- Retrain on a cadence tied to accumulated corrected failures (e.g., monthly or every few hundred new labelled cases), not on a calendar.

## 8. Colab Pro+ and Google credits

FAQ (V) https://research.google.com/colaboratory/faq.html:
- Pro+ allows "continuous execution for up to 24 hours" with enough compute units; idle timeouts still apply.
- No specific GPU is guaranteed; types vary over time.
- Purchased Drive space does not enlarge the VM disk.
- Disallowed on all runtimes: "file hosting, media serving, or other web service offerings not related to interactive compute with Colab", plus proxies and multi-account evasion. Training is fine; **serving is not**.

Pricing (S):
- Pro+ $49.99/month; 500 units in older sources, 600 per Thunder Compute (Oct 2026).
- Top-ups $9.99 per 100 units.
- Burn rates (S, March 2026) https://mccormickml.com/2024/04/23/colab-gpus-features-and-pricing/: A100-40GB 5.40 units/h, A100-80GB 7.52, G4 8.71, L4 1.71, T4 1.19.

Colab joined Google AI plans on 2026-09-22. Ultra gets longer background execution and premium GPUs. Units from both plans add up, and existing Pro+ continues (S) https://androidauthority.com/google-ai-plans-premium-colab-benefits-3715703.

Credits (V):
- Free-trial or welcome credit "can't be used towards the Gemini API or AI Studio" https://aistudio.google.com/docs/billing.
- Free-trial $300 credit can't pay for "Gemini platform (formerly … Vertex AI)" for sign-ups or upgrades on or after 2026-11-16 https://docs.cloud.google.com/free/docs/free-cloud-features.
- Older or promotional credits may still apply.

**So: check which kind the $78 is.**

## Surprises
- Gemma 3 terms make any model trained on Gemma-generated data a Gemma Model Derivative. Fanar-1 (Gemma-2 based) carries an Apache tag regardless.
- Cohere Transcribe Arabic, the strongest open Arabic ASR, has no timestamps. Alignment must come from another model, and the obvious one (MMS_FA) is non-commercial.
- Qwen3-ForcedAligner excludes Arabic.
- Nearly every large Arabic broadcast corpus (MGB-2, QASR, SADA, Casablanca, and probably MASC) is non-commercial.
- Vertex AI and Gemini became "Gemini platform", and Google trial credits stop covering it from 2026-11-16.
- DeepSeek explicitly permits distillation.
- Extraction conflict: the Cohere card gives MASC-clean WER 19.60, but my blog extraction gave 15.54, the same value as MGB-2. That is likely an extraction error; re-check.

## Could not verify
- The Falcon-H1-Arabic licence and model cards (HF 401), and its official Arabic GGUFs.
- Any OALL or AraGen ranking (Spaces did not load).
- OpenAI terms (403).
- The Gemma 4 licence text beyond the card's "Apache 2.0".
- Mainline llama.cpp support for the Jais-2 and Qwen3.5 architectures.
- Any primary 6-vCPU llama.cpp or faster-whisper-turbo CPU speed.
- Cohere Transcribe VRAM and Colab compatibility (transformers ≥5.4 is stated; VRAM is not).
- Licences for MASC (official), MGB-3, MGB-5 and ArzEn; Common Voice Arabic hours.
- Current Colab GPU lineup and units per plan from Google's own pricing page (sign-in wall).
- The current state of Axolotl and TRL.
- Anthropic writing specifically on data quality or synthetic data.

## Measured on customer zero (2026-11-10 to 11, by the main session)

Not research: these are measurements on the engine server the first customer's work will run on. They
answer two lines of "Could not verify" above (llama.cpp does load Qwen3.5, and the CPU speeds), and they
changed the proposal before the owner saw it.

**The machine.** Contabo "Cloud VPS 6", `<contabo-server>`: six virtual cores of an AMD EPYC 7xx1 (family 23,
model 1: the 2017 design, AVX2 without AVX-512, 512 KB of cache a core), 12 GB of memory, no graphics
card, Ubuntu 24.04. No steal time was reported during any run. Every run below was on an otherwise idle
machine, and the language models ran as an unprivileged user with no network.

**Language models** (`llama-bench -p 512 -n 128 -r 2`, llama.cpp build `2b66bfb`, release, native, OpenMP):

| Model (Q4_K_M) | Size | Threads | Reads (tokens/s) | Writes (tokens/s) |
|---|---|---|---|---|
| Qwen3.5-4B | 2.54 GiB | 3 | 8.75 ± 0.58 | 1.61 ± 0.15 |
| Qwen3.5-4B | 2.54 GiB | 6 | 9.35 ± 0.23 | 0.88 ± 0.03 |
| Qwen3.5-2B | 1.18 GiB | 3 | 26.76 ± 5.69 | 6.37 ± 0.00 |
| Qwen3.5-2B | 1.18 GiB | 6 | 22.82 ± 0.66 | 2.16 ± 0.76 |
| Qwen3.5-0.8B | 497 MiB | 3 | 52.37 ± 11.29 | 10.03 ± 1.81 |
| Qwen3.5-0.8B | 497 MiB | 6 | 29.62 ± 2.59 | 2.75 ± 2.09 |

Writing with six threads was slower than with three in every model, and only the 4B read faster on
six: the six virtual cores do not add up for work that is bound by memory, so a model on this machine
runs on three threads. The spread on some rows is wide (two repetitions each, and the machine was
polled over SSH during the runs), so read them as sizes, not as decimals. At 1.6 tokens a second the 4B
needs three minutes for a 300-token answer and a quarter of an hour to read a long video's transcript
(about 7,000 tokens). The 2B writes four times faster and the 0.8B six times: their speed would allow a
small editor on a customer's server. Their quality in Arabic is the open question.

**The real task, untrained.** One chapter of the video's timed transcript in, one moment for a clip
out, as JSON held to a schema by llama.cpp's grammar, thinking off, three threads to write and six to
read (`ml/score_moments.py` on the prototype branch). The answers were graded by code against the
reference editor's picks and refusals (`ml/evals/`):

| Model | Chapter | Prompt | Read / wrote (tokens/s) | Wall | Its pick | Safe | Right moment | Right length |
|---|---|---|---|---|---|---|---|---|
| Qwen3.5-4B | rights | 1,573 tokens | 7.82 / 1.70 | 275 s | 06:22.9 to 06:48.9 (26 s) | **no** | no | no |
| Qwen3.5-4B | money | 1,626 tokens | 9.05 / 1.99 | 256 s | 12:21.5 to 12:54.5 (33 s) | **no** | no | no |
| Qwen3.5-2B | rights | 1,573 tokens | 14.83 / 2.72 | 144 s | 08:21.1 to 08:40.6 (20 s) | yes | no | no |
| Qwen3.5-2B | money | 1,626 tokens | 16.44 / 3.50 | 136 s | 10:13.6 to 10:23.8 (10 s) | yes | no | no |

All four answers were valid JSON: the grammar holds the shape. None passed. The 4B chose, in both
chapters, exactly the stretch the reference editor had refused: the passage that tells viewers someone
has put obstacles and spells on them, and the one about a sick person's recovery or death, which it
scored 98 and called ideal to share. On this evidence it ranks by how striking a claim is and weighs no harm. The
2B stayed out of those stretches and picked filler ten to twenty seconds long. Neither kept the asked
length of 55 to 90 seconds, and both copied a transcript line as the hook. Two chapters and one run each
are a first look, not a score; but they show what the method has to supply. The order of the editor's
principles (no harm first) is not something a small model brings with it: it has to be in the training
data, and the eval set has to carry refused stretches so that an unsafe pick fails loudly.

**Speech** (faster-whisper 1.2.1 on CTranslate2, int8, word timestamps; `ml/asr_speed.py`):

| Setting | Sound | Work | Slower than real time |
|---|---|---|---|
| large-v3, 6 threads | 85 s | stopped after 12 minutes, unfinished | more than 8.5 times |
| large-v3-turbo, 3 threads, beam 5 | 88 s | 187 s | 2.13 |
| large-v3-turbo, 4 threads, beam 5 | 88 s | 208 s | 2.36 |
| large-v3-turbo, 6 threads, beam 5 | 88 s | 246 s | 2.80 |
| large-v3-turbo, 6 threads, beam 1 | 88 s | 220 s | 2.50 |
| large-v3-turbo, 6 threads, beam 5, batches of 4 | 88 s | 159 s | 1.81 |
| large-v3-turbo, 3 threads, beam 5, batches of 4 | 88 s | 146 s | 1.66 |
| large-v3-turbo, 3 threads, beam 5, batches of 8 | 88 s | 135 s | 1.54 |
| large-v3-turbo, 3 threads, beam 1, batches of 4 | 88 s | 106 s | 1.21 |
| whisper.cpp, the same model at q5_0, 3 threads | 88 s | 261 s with loading | 2.97 |
| whisper.cpp, the same model at q5_0, 6 threads | 88 s | 349 s with loading | 3.97 |

The turbo rows are on an idle machine with the model's loading left out (about ten seconds once its
files are in the page cache), and each returned 158 words; whisper.cpp returned 150. Three threads beat
four and six here as they did for the language models, and batching is the largest gain: three threads
with batches of eight take 135 s where the setting the clips were made with (six threads, no batches)
takes 246 s. A beam of 1 with batches comes close to real time, and none of it costs accuracy (measured
below). The night's three sections
took 372, 405 and 360 s for 85, 96 and 88 s of sound, with loading and a dialect hint, while two builds
and a render ran beside them: 4.2 times their length, which is a busy machine's figure and not the
recogniser's speed.

Against the corrected captions of the same three clips (Egyptian Arabic, one speaker, 406 words) the
untrained turbo model differs in 16.0% of words (17.4%, 13.7%, 17.4%) and in 5.2%, 4.3% and 3.6% of
letters with spaces removed. Word error counts a split word twice ("جايلك" against "جاي لك"), so the
letter figure is the fairer one. The reference is the session's own correction of two machine readings
(the recogniser's and YouTube's captions); nobody who speaks the dialect has checked it, so this is a
first baseline and not a benchmark. The same clips were cut into 19 held-out test rows (203 seconds of
sound with its corrected text) on the server; they are for measuring only, because a hosted model wrote
the corrections and its terms do not allow training on its output. Typical errors: الحزوز for الحظوظ, بتعتمس for بتعتمد, التركيات for
الترقيات, العربة for العقرب, تنتهي for تنتهز, مناصر for مناصب, زو for ذو, تمدي for تمضي.

**Whether the faster settings cost accuracy** (`ml/asr_accuracy.py`; idle machine, the three whole
sections, 269 s of sound, no dialect hint, loading left out; each section's words are compared with its
clip's corrected captions at the stretch that matches best):

| Setting | Words that differ, of 406 | By clip (132, 153, 121 words) | Work | Slower than real time |
|---|---|---|---|---|
| 6 threads, beam 5, no batches (how the clips were made) | 61 (15.0%) | 24, 16, 21 | 822 s | 3.05 |
| 3 threads, beam 5, batches of 8 | 60 (14.8%) | 25, 17, 18 | 396 s | 1.47 |
| 3 threads, beam 1, batches of 4 | 61 (15.0%) | 23, 20, 18 | 360 s | 1.34 |

The three settings are one word apart in 406, less than one clip moves between settings (16 to 20 on
the second), so none is shown to be better. What is shown is where the errors do not come from: a wider
search does not repair them and batching does not add to them. They are the model's, which is the gap
training has to close, and the setting can be chosen for speed alone: three threads with batches, at
under half the work of the setting the clips were made with. These figures sit a little under the
16.0% above because this measure slides to the best stretch and ran without the hint; the two are not
to be subtracted from each other. One video, one speaker, one run a setting.

**YouTube's own captions against the same reference** (`ml/caption_baseline.py`, run on the owner's
machine from the caption file fetched for picking moments): 4.4% of words (18 of 406; 7.6%, 3.9% and
1.7% a clip) and 1.1 to 1.7% of letters. That is a quarter of our recogniser's word error. The
comparison leans YouTube's way, because the reference was written from both readings and often kept
YouTube's where the two differed; even so the gap is wide. For a video that comes from YouTube, its
captions are the better starting text, and recognition is needed for the times of the words, not for the
words. A source with no captions (a customer's original file) still needs the recogniser. Whether a
channel's own automatic captions may serve as training labels was not checked against YouTube's terms.

**Picture.** Finding the face on low-resolution proxies takes about 2.5 minutes for a 4K section,
because the whole section is decoded. Rendering one 60 to 74 second vertical clip (captions, x264 at
CRF 20) took 245 to 392 seconds in either layout, about 3 minutes more for its raw copy, and the files
are 52 to 63 MB.

**What follows from it.** Four one-minute clips from one long video cost this server about 9 minutes
of recognition (three threads, batches of eight), 10 of planning and 35 of rendering with their raw
copies: under an hour. Four three-minute clips would cost between two and three hours (scaled from the same rates, not
measured). That is acceptable in the background for a channel that posts once a day. A language model
of 4 billion parameters is not: it belongs on one central machine with a graphics card, or stays a
hosted model. The speech model is the first one worth training, for sources that carry no captions,
because its gap is measured and its data is our own; for a YouTube source the platform's captions with
our word times are better today, with no training.

## Own, rent or wrap (2026-11-12)

> The owner asked: why fine-tune an existing model such as Qwen when we could build "our own professional
> model", like Tony Stark's Jarvis, trained on our business; is owning dearer than renting a third-party service;
> and can a weak, old, cheap model wrapped in pipelines compete with a big one? Researched by a read-only agent on
> 2026-11-12; the prices the break-even rests on were re-read by the main session the same day. Tags here: **P**
> published (sources below, read 2026-11-12), **M** measured in this repository, **E** estimate (arithmetic shown).

**In one line:** Jarvis is orchestration. Rent the text work and own the recogniser. Pipelines cut errors, but no
pipeline makes up for data the model was never trained on.

**What "our own model" can mean.**

| Option | Cost | Data | First result | We own | Main risk |
|---|---|---|---|---|---|
| From scratch | An LLM at GPT-2 level for $48 P[1]; Llama-3.2-3B took 460k H100-hours P[2] × $3.95 P[3] ≈ $1.8M E. Speech: OWSM v3, 64 A100 × 10 days P[4] = 15,360 h × $2.10 P[3] ≈ $32k E, still behind Whisper on multilingual tests P[4] | Whisper: 680k labelled hours P[5]; large-v3: 1M + 4M pseudo-labelled P[6] | weeks to months | everything | no commercial Arabic audio at that scale (section 4 above) |
| Continued pre-training | Nile-Chat-4B: 3.3B Egyptian tokens P[7]; at 6N FLOP a token P[8], 6 × 4e9 × 3.3e9 ÷ (40% × 312 TFLOPS P[9]) ≈ 176 A100-hours × $2.50 ≈ $440 E. NileChat-3B: 750 + 1,096 h on 4 A100 P[10] ≈ $4.6k–18.4k E | billions of in-dialect tokens | weeks | weights, under the base's licence | the corpus |
| Fine-tune (LoRA, QLoRA) | Qwen3.5 SFT $0.34 a million tokens, $4 minimum P[11]: 2,000 examples × 3,000 tokens × 3 epochs = 18M → $6 E. Whisper turbo: 4–15 A100-hours (assumed) × $2.50 ≈ $10–38 E. QLoRA fine-tuned a 65B model on one 48 GB GPU in 24 h P[13] | hundreds to thousands of examples; whisper-small Hindi 63.5 → 32.0% WER from ~8 h P[12] | days, once labelled | an adapter or merged weights | label quality; the base's ceiling |
| Orchestration (models + tools + memory) | ≈$0.011 a video in rented text work, below | none to start | days | the pipeline, prompts, evals, memory and data | vendors' prices and terms; content leaves us |

Microsoft's "JARVIS" (HuggingGPT) is exactly the fourth row: a language model that plans, picks expert models, runs
them and sums up P[14]. Ours learns through memory and through retraining on corrections (`MODEL-PROGRAM.ar.md` §٦).

**Owning.** Qwen3.5-4B is plain Apache-2.0 with no NOTICE file P[15]: our modifications may carry our own terms
(§4), anyone who receives the weights, a self-managed customer's server included, gets the licence, the marked
changes and the original notices (§4a–c), and the Qwen name is not ours (§6) P[16]. Whisper-large-v3-turbo is MIT:
OpenAI's notice stays in every copy P[17]. Neither licence claims our weights or our outputs. Weights on a server a
customer controls can be copied by that customer (inference).

**Per task.**
- *Transcription:* pipeline now, fine-tune next. YouTube's own captions miss 4.4% of words against the reference;
  our untrained turbo misses 16.0% (M, this file, "Measured on customer zero"). Align the captions when the source
  has them; train «السمّاع» for files without.
- *Voice cleanup:* a pipeline, nothing to train. DeepFilterNet3 then a gate: DNSMOS background 3.55 → 3.94, overall
  2.94 → 3.06, speech 3.45 → 3.39, 2.3–2.6× faster than real time on our CPU (M, `content-repost-voice-cleanup.md`).
- *Moment choice:* rent Gemini inside code checks and a separate safety filter; fine-tune only once the eval holds
  refused stretches (untrained, the 4B picked them and none of four runs passed, M above).
- *Hook and title:* rent now, fine-tune later on approved examples; no code check grades taste.
- *Caption translation and splitting:* rent the translation; splitting is code (length, timing).

**Break-even.** Assumptions: 23,000 tokens in and 3,500 out a video (ADR-099), 16 minutes transcribed
(`MODEL-PROGRAM.ar.md` §١), 30 videos a customer a month (`REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md`).
- Text, rented (Gemini 3.1 Flash-Lite, $0.25 / $1.50 a million tokens, re-read): 23,000 × $0.25/M + 3,500 × $1.50/M
  = $0.011 a video; through batch ($0.125 / $0.75) $0.0055 P[18].
- Text on an L4 rented around the clock: $0.000222 a second × 3,600 × 730 = $583 a month P[3] (re-read). It breaks
  even at 583 ÷ 0.011 ≈ 53,000 videos a month (≈1,770 customers), or 106,000 against batch, if one L4 keeps up.
- Text on an L4 billed by the second: ≈300 GB/s P[19] ÷ a 2.73 GB file ≈ 110 tokens a second at most; at half that,
  3,500 tokens ≈ 64 s, plus ≈35 s reading and loading (assumed), ≈100 s × $0.000222 ≈ $0.022: twice Gemini E.
- Text on the customer's CPU: 23,000 ÷ 8.75 + 3,500 ÷ 1.61 ≈ 80 minutes a video (M, this file).
- Speech, rented, 16 minutes: Gemini 3.5 Transcribe, $0.003 a minute of audio in and $0.002 of text out (re-read),
  ≈ $0.08 P[18]. ElevenLabs ≈ $0.053 P[20], barred by ADR-099. Groq's turbo ≈ $0.011 P[21], the same untrained model.
- Speech, owned: 16 × 1.47 ≈ 24 CPU-minutes on a server already paid for (M). A $10–38 fine-tune pays for itself
  against Gemini after 125–475 videos, 4–16 customer-months E.
- Renting all of it: 30 × ($0.011 + $0.08) ≈ $2.73 a customer a month E.
- Not on any price page, and the largest cost: the owner's hours correcting labels, and our engineering time.

**Can pipelines lift a cheap model? (technique: gain, source; limit)**
1. VAD and batching: WER 10.5 → 9.7, insertions 7.7 → 6.7, 11.8× faster P[22]; on our server 822 → 396 s at equal
   accuracy (M). Speed and hallucinations, not unknown words.
2. Denoising before recognition: artifacts are "the main cause of performance degradation" P[23]; one user reported
   DeepFilterNet cost Whisper "about 20% WER" on FLEURS P[24]. Clean only the track people listen to.
3. A word list as Whisper's prompt: rare-word WER 23.7 → 18.0, but overall 10.3 → 12.1 across 11 English sets P[25].
4. A language model correcting the transcript: Whisper-tiny 8.13 → 5.63 with GPT-4; large-v3 2.78 → 2.83 P[26]. The
   cheap model closed ≈47% of the gap E. English only; it may "correct" dialect into Modern Standard Arabic.
5. ROVER voting across recognisers: 44.9 → 39.4 WER P[27]. The systems must make different mistakes.
6. Aligning an existing transcript: 16.0% → 4.4% (M). Only for sources that have captions.
7. Best-of-n with a trained verifier: worth ≈30× the model's size, worse past ≈400 samples P[28]; without an
   automatic verifier, voting plateaus P[29].
8. Self-consistency: GSM8K +17.9% P[30]. Needs one answer to vote on.
9. Cascades and routing: GPT-4's level at up to 98% less cost P[31]; RouteLLM over 2× cheaper in some cases P[32].
   Needs a reliable signal of which cases are hard.

**What no pipeline recovers.** Whisper's WER halves for every 16× more training data in a language (r² 0.83) P[5];
Arabic had ≈739 of its 680k hours (via Talafha et al. P[33]; Whisper's own table not read). Large-v2's zero-shot
WER is 43.5% on Egyptian and up to 103% on dialects it never heard P[33]. Extra inference beats a 14× larger model
only where the small model already partly succeeds P[34].

**Unknowns.** The Egyptian WER of any API and of a fine-tuned turbo; a 4B model's speed and cold start on a GPU
(`workflow-capacity.md` §5); forced alignment on Egyptian speech; YouTube's terms on reusing captions; copyright in
model weights and customers' consent for their audio (counsel). The reference transcript was never checked by a
native speaker.

**Sources (read 2026-11-12):** [1] https://github.com/karpathy/nanochat · [2] https://huggingface.co/meta-llama/Llama-3.2-1B ·
[3] https://modal.com/pricing · [4] https://ar5iv.labs.arxiv.org/html/2309.13876 · [5] https://arxiv.org/abs/2212.04356 §3.4 ·
[6] https://huggingface.co/openai/whisper-large-v3 · [7] https://huggingface.co/MBZUAI-Paris/Nile-Chat-4B ·
[8] https://arxiv.org/abs/2001.08361 · [9] https://www.nvidia.com/en-us/data-center/a100/ ·
[10] https://huggingface.co/UBC-NLP/NileChat-3B · [11] https://www.together.ai/pricing ·
[12] https://huggingface.co/blog/fine-tune-whisper · [13] https://arxiv.org/abs/2305.14314 ·
[14] https://arxiv.org/abs/2303.17580, https://github.com/microsoft/JARVIS · [15] https://huggingface.co/Qwen/Qwen3.5-4B/blob/main/LICENSE ·
[16] https://www.apache.org/licenses/LICENSE-2.0 · [17] https://huggingface.co/openai/whisper-large-v3-turbo, https://github.com/openai/whisper/blob/main/LICENSE ·
[18] https://aistudio.google.com/docs/pricing · [19] https://www.nvidia.com/en-us/data-center/l4/ ·
[20] https://elevenlabs.io/pricing/api · [21] https://console.groq.com/docs/speech-to-text ·
[22] https://arxiv.org/abs/2303.00747 · [23] https://arxiv.org/abs/2201.06685 · [24] https://github.com/Rikorose/DeepFilterNet/issues/483 ·
[25] https://arxiv.org/html/2502.11572v1 · [26] https://arxiv.org/html/2407.21414v1 ·
[27] https://people.csail.mit.edu/joe/sctk-1.2/doc/rover/rover.htm · [28] https://arxiv.org/abs/2110.14168 ·
[29] https://arxiv.org/abs/2407.21787 · [30] https://arxiv.org/abs/2203.11171 · [31] https://arxiv.org/abs/2305.05176 ·
[32] https://arxiv.org/abs/2406.18665 · [33] https://ar5iv.labs.arxiv.org/html/2306.02902 · [34] https://arxiv.org/abs/2408.03314
