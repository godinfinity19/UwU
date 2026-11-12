# The editor's footprint, workflow tiers, and where the model service runs

> Asked by the owner on 2026-11-12: how much RAM, GPU memory and CPU the editor («المونتير») takes while it works
> and while it is idle; the smallest server that runs it with no bottleneck while other workflows run beside it;
> how every workflow's quality and resource draw are measured so it gets a server tier; and where it runs for
> 1,000 to 5,000 customers, in his words "15 or 20 V16 engines running flat out, all in one place". Researched
> on 2026-11-12 by a read-only agent from this repository and vendors' pages. The main session re-read the prices
> that the conclusions rest on the same day (RunPod, Modal, Contabo, Google AI Studio), and they matched.
>
> Tags: **M** measured in this repository (file:line), **P** published (sources at the end, read 2026-11-12),
> **E** estimate (arithmetic shown), **?** never measured. Nothing here was run on a GPU, and the repository holds
> speeds for every stage but no memory figure for any of them, so every RAM and VRAM figure is P or E.

## Verdict

The picture fits neither part.

- **The editor is small and mostly idle.** It is a 2.5 GiB model file. One 24 GB card covers the average load of
  1,000 customers at about half its capacity (E, section 4), and the rest of the time it only holds memory.
- **The heavy work is on each customer's server:** transcription and rendering, in bursts of one to three hours a
  video, idle otherwise. There isolation decides, not horsepower. Speech recognition went from 2.1–2.8× its
  audio length to 4.2× when builds and a render ran beside it (M, own-model-program.md:348-350, 364-367), and six
  threads lost to three (M, own-model-program.md:313). That is contention, and the answer is one heavy run at a
  time (`addons/media/uwu_media/runs.py:3-4`), memory caps and CPU shares (`addons/media/compose.yaml:24-25`).
- **Where:** the editor runs centrally, never per customer. Per-second serverless GPUs with a worker that batches
  requests fit 1,000 customers; monthly cards pay once one would be busy more than about 40–45% of the month.

## 1. Footprints

### The editor alone: `llama-server` with Qwen3.5-4B Q4_K_M (`REMASTER-PLAN/MODEL-PROGRAM.ar.md`:36-38)

| Stage | Tool | CPU or GPU | RAM | VRAM | Time per job | Holds while idle |
|---|---|---|---|---|---|---|
| Serving | GGUF file, 2.54 GiB (M, own-model-program.md:306) | either | ≈3–3.5 GB on CPU (E) | ≈3.5 GiB for one 8K request; ≈8 GiB for sixteen (E) | – | all its memory, ~0 compute |
| Score one chapter (1.6k tokens in, ≈300 out), JSON held by a schema (own-model-program.md:321-331) | same | CPU (VPS 6, 3 threads) or GPU (L4) | as above | as above | 4B: 256–275 s; 2B: 136–144 s (M). L4: ≈4 s (E) | – |
| One whole video, four tasks (≈50k tokens in, 10k out, E¹) | same | CPU or GPU (L4) | as above | as above | CPU: 4B ≈3.3 h, 2B ≈57 min (E from the M rates, own-model-program.md:306-308). L4: ≈2.4 min alone, ≈40 GPU-seconds when batched (E) | – |

- **KV cache** (the model's `config.json`, P [3]): only 8 of the 32 layers keep keys and values:
  8 × 2 × 4 heads × 256 × 2 bytes = 32 KiB per token, 256 MiB at 8K. Each request also holds ≈48 MiB of DeltaNet
  state (E). The cache is never the limit.
- ¹ **Tokens per video**, the upper case: in, the transcript 30k (content-repost-ai-stack.md:297), hooks 8k,
  translation 5k, line splitting 6k; out, 18 chapters × 250, hooks 0.6k, translation 3.3k, splitting 2k. The test
  video's transcript was about 7k tokens (own-model-program.md:317-318).

### One video, four clips, on a Cloud VPS 6 (the whole pipeline)

| Stage | Tool | CPU or GPU | RAM | VRAM | Time per job | Holds while idle |
|---|---|---|---|---|---|---|
| fetch | yt-dlp (ISSUES `PRD-18`) | network | ? | – | 152 MB in 67 s (M) | nothing |
| listen | faster-whisper turbo int8, 3 threads, batch 8 (own-model-program.md:386) | CPU; GPU possible | ?; the README's *small* model at batch 8 used 3,608 MB (P [4]) | large-v2 int8 batch 8: 4,500 MB (P [4]) | 1.47 × the audio's length (M): 12 min of audio → 18 min. GPU: 13 min of audio in 16 s (P [4]) | nothing (≈10 s to load, own-model-program.md:359-360) |
| clean | DeepFilterNet3 (ISSUES `INF-16`) | CPU | ? | – | 0.39–0.42 × the audio's length (M) | nothing |
| frame | face finding on low-resolution copies (own-model-program.md:406-407) | CPU | ? | – | ≈2.5 min per section (M) | nothing |
| render | ffmpeg 6.1.1, libx264 medium CRF 20 (`addons/media/uwu_media/kinds/check.py`:29-30, `addons/media/Dockerfile`:3) | CPU; NVENC possible | ? | ? | 245–392 s per 60–74 s clip, plus ≈3 min for its raw copy (M, own-model-program.md:407-409). NVENC: 283 fps per encoder, H.264 1080p at P5 (P [5]); an L4 has two encoders (P [6]). Captions stay on the CPU | nothing |
| whole run | the media service, one run at a time (`runs.py`:3-4) | CPU | capped by `mem_limit: 3g` (`compose.yaml`:24) | – | under an hour for 4 × 1-minute clips (M); 2–3 h for 4 × 3-minute clips (E, own-model-program.md:411-414) | at one video a day, idle ≈21–23 h (E) |

**Fix before moving `listen` into the media container:** batched turbo will probably exceed `mem_limit: 3g`. Today
the image holds only python3 and ffmpeg (`Dockerfile`:8); the prototype ran the recogniser outside it. ISSUES `W-54`.

## 2. Specs

**The editor service.**
- Smallest: one GPU with 16–24 GB, on a host with 4 vCPU and 16 GB (Cloud Run's minimum for an L4,
  content-repost-ai-stack.md:249). `llama-server -np 16 -c 131072` with the JSON schema, and the hosted-model
  fallback kept (`MODEL-PROGRAM.ar.md`:119-120).
- Recommended: two 24 GB cards on two hosts, with the listener («السمّاع») on the same cards.
- Published speed (llama-bench tg128 on a 3.56 GiB 7B Q4_0 model, P [1]): RTX 4090 186–189 tokens/s, RTX PRO 4000
  Blackwell 132–136, A5000 130–136, A10G 108–112 (from a comment). No L4 row. Our file is 1.40× smaller, so ≈260,
  190, 185 and 155 tokens/s (E). L4 ≈80 tokens/s (E: 300 GB/s [6] ÷ 2.73 GB per token × 0.7). Sixteen requests at
  once give ≈5.8× the total output speed (P [2], hardware not stated).

**The customer's server.**
- Smallest: Cloud VPS 6 (`app/src/lib/contabo/products.ts`:27), the only plan measured. 1.0 GiB in use after the
  reinstall (M, REMASTER-PLAN/SESSION-LOG.md:4620). n8n with two or three light workflows ≈1.5 GB (E), and one
  heavy run ≤5 GB (E): ≤8 of the 12 GB.
- For three-minute clips, more than one video a day, or analytics later: Cloud VPS 8 (`products.ts`:28), but only
  if its `check` run (`kinds/check.py`:98-117) shows a higher encode speed; more vCPUs did not help memory-bound work on
  VPS 6 (own-model-program.md:313-316).
- Cloud VPS 4 (`products.ts`:26) only for a customer whose workflows are all light.

## 3. Measuring a workflow and placing it in a tier (proposed; the owner decided the principle, ADR-103)

**What to record for each job, on a reference plan:** peak RSS and CPU-seconds; wall time per stage (already sent
as `elapsed`, `docs/CONTENT_REPOST_SPEC.md`:56-59); VRAM peak; disk peak; RSS and CPU over ten idle minutes; and
the pressure it puts on n8n meanwhile. Each per unit of work (audio minute, clip minute, 1k tokens), so a plan can
predict the next job the way `check` already does (`kinds/check.py`:47-54).

**How to capture it:** one cgroup per workflow (its container, or
`systemd-run --scope -p MemoryAccounting=yes -p CPUAccounting=yes`), reading `memory.peak`, `cpu.stat`, `io.stat`,
and n8n's `cpu.pressure` and `memory.pressure`; `/usr/bin/time -v` around a single process;
`nvidia-smi --query-gpu=memory.used --format=csv -lms 200` for VRAM; `du -sb` for disk.

**How many runs:** at least five on an idle server for each input size (short, typical, long), and at least three
beside two light workflows firing every minute. Keep the median and the maximum. The repository's figures come
from one or two runs each (own-model-program.md:315, 395).

**Quality, 0–100%:** the share of a frozen set of 20–50 cases that passes every check graded by code, scored as
pass³ (three tries, all pass). The set keeps the passages that were refused for safety. The editor: a safe pick,
the right moment, the right length (own-model-program.md:325-331). The listener: 100 − CER on the 19 held-out rows
(own-model-program.md:374-375). The render: the share of clips that pass `inspect`
(`CONTENT_REPOST_SPEC.md`:97). The owner judges the output by eye as a viewer too (2026-11-12, س١٠); the code
checks are the floor, his verdict is the bar.

**Tier rule (proposed):**
- A workflow that needs VRAM runs on the central service, by quota, never on a customer's plan.
- Otherwise it installs only if all of these hold, measured per plan:
  - baseline + every workflow's idle RSS + the light workflows' peaks + the largest heavy peak ≤ 75% of RAM;
  - total daily CPU-seconds ≤ 50% × effective cores × 86,400 (effective cores measured per plan: 3 on VPS 6,
    own-model-program.md:313-316);
  - predicted wall time × 1.5 ≤ the workflow's wait limit (3 h, `CONTENT_REPOST_SPEC.md`:125);
  - disk ≤ 60%.
- If any fails, the dashboard offers the next plan.
- Bands: **light** ≤300 MB and ≤0.1 core-hour a day; **medium** ≤1.5 GB and ≤1 core-hour a day; **heavy** ≤6 GB and
  ≤6 core-hours a day, queued one at a time.

## 4. Capacity for 1,000 and 5,000 customers

**Assumptions:** 30 videos per customer a month (`REMASTER-PLAN/CONTENT-REPOST-PLAN.ar.md`:379); a 60-minute
source and 12 minutes published per video (same file, :306); tokens as in note ¹; the busiest hour carries 15% of a
day's videos (E); cards sized to stay at or under 70% load. GPU-seconds per video (E): L4 40
(50k ÷ 3,000 + 10k ÷ (80 × 5.8)); RTX 4090 12; Hetzner GEX45 28 (from its 432 GB/s, a secondary source [13]).
Volume: 30,000 videos a month at 1,000 customers (150 in the busiest hour); 150,000 at 5,000 (750).

Each cell: the count sized for the busiest hour, then the count sized for the average plus one spare. The
workflow may wait up to three hours, so a queue can absorb the busiest hour.

| Placement | 1,000 customers | 5,000 customers |
|---|---|---|
| L4 pods, $0.59/h [7] ($431 a month each) | 3 = $1,292 / 2 = $861 | 12 = $5,168 / 5 = $2,154 |
| RTX 4090 pods, $0.89/h [7] | 1 = $650 / 2 = $1,300 | 4 = $2,600 / 2 = $1,300 |
| Hetzner GEX45 (RTX PRO 4000 SFF, 24 GB), €214 a month + €209 setup, before VAT [10] | 2 = €428 | 9 = €1,926 / 4 = €856 |
| Serverless, per second: RunPod 24 GB $0.75/h [8]; Modal L4 $0.000222/s [9] | $250–266 with batching; ≈$1,260–1,345 without, with a 60 s cold start a video | $1,250–1,332 with batching; ≈$6,300–6,720 without |
| On each customer's own CPU | 4B: ≈3.3 h a video, longer than the 3-hour wait. 2B: +57 CPU-minutes a video. VPS 6 → VPS 8 costs +€5.20–6.50 a month a customer [12]: €5,200–6,500 a month | €26,000–32,500 a month |

- RunPod's serverless bills from a worker's start to its stop; the default idle timeout is 5 s [8].
- **Contabo sells one GPU product:** a VPS with an RTX PRO 6000 (96 GB), 18 cores, 96 GB RAM, €999 a month or an
  effective €799.20 on a 24-month term; no hourly billing, and the page shows a "notify me" form beside "Get
  Started" [11]. Whether one such card carries the editor for 5,000 customers is the first unknown's question.
- Hetzner was refusing new cloud customers when last read (`docs/research/reseller-servers.md`:23-25); confirm the
  GPU line accepts us before counting on it.
- The plan's "$580" a month for a card (`CONTENT-REPOST-PLAN.ar.md`:325) is now above list prices.
- Running the listener on the same card costs ≈$94–188 a month at 1,000 customers (E) and frees ≈18 CPU-minutes a
  video on every customer's server.

## 5. Unknowns, each with its cheapest measurement

1. Our GGUF's speed on a GPU (its DeltaNet layers are new to llama.cpp; vLLM not tried): one hour of a RunPod L4
   pod ($0.59) running `llama-bench -p 512,2048,8192 -n 128` and `llama-batched-bench -npl 1,4,8,16,32`.
2. Real tokens per video: the hosted model's usage counts over 10 videos.
3. Peak RSS of batched turbo, DeepFilterNet3 and the render: `/usr/bin/time -v` around each on customer zero.
4. Whether VPS 8 renders faster: one month of it (about €14), the `check` run plus one real render.
5. Turbo and NVENC on a GPU: the same L4 hour.
6. Serverless cold start: one deployment, 20 cold calls.
7. The share of videos in the busiest hour: publish times from the target channels' RSS feeds.
8. n8n's memory beside two or three light workflows: the cgroup's `memory.peak` over one day.
9. Whether a trained 2B model passes the eval: the planned training run (`MODEL-PROGRAM.ar.md`:185-186).

## Sources (read 2026-11-12)

1. https://github.com/ggml-org/llama.cpp/discussions/15013
2. https://github.com/ggml-org/llama.cpp/blob/master/tools/batched-bench/README.md
3. https://huggingface.co/Qwen/Qwen3.5-4B/raw/main/config.json
4. https://github.com/SYSTRAN/faster-whisper
5. https://docs.nvidia.com/video-technologies/video-codec-sdk/13.0/nvenc-application-note/index.html
6. https://www.nvidia.com/en-us/data-center/l4/
7. https://www.runpod.io/pricing (re-read by the main session: L4 $0.59/h Secure, $0.44 Community; RTX 4090 $0.89 and $0.34)
8. https://docs.runpod.io/serverless/pricing (and the pricing page: 24 GB serverless $0.75/h)
9. https://modal.com/pricing (re-read: L4 $0.000222 a second)
10. https://www.hetzner.com/dedicated-rootserver/matrix-gpu/
11. https://contabo.com/en/gpu-vps/ (re-read)
12. https://contabo.com/en/vps/
13. https://www.pugetsystems.com/parts/Video-Card/NVIDIA-RTX-PRO-4000-SFF-Blackwell-24GB-PCI-E-16227/
