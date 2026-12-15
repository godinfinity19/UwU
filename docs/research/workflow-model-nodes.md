# Model nodes inside Long-To-Shorts-Workflow: what n8n, Gemini, the platforms and Workers say

Read 2026-12-15 by the one research reader of the step (Opus 5.5), before the hook's and the thumbnail's nodes were
built (ADR-115 #4). Every line is the reader's claim with its source; the ones the build leans on were read again by
the session that built it, and say so. "Source @tag" is a file at
`raw.githubusercontent.com/n8n-io/n8n/n8n@2.47.3/<path>`; "docs" is the vendor's own page. Google's `ai.google.dev`
pages answer with a redirect to `aistudio.google.com/docs/…`, whose `.md` text was read. What the earlier notes
already hold (`creative-thumbnails.md`, `clip-covers.md`, `caption-craft.md`, `long-to-shorts-one-workflow.md`,
`models-credits-sentry-2026-12-11.md`) is not repeated.

## A. n8n 2.47.3 (source @tag unless said otherwise)

**A1. Binary data.**
- `N8N_DEFAULT_BINARY_DATA_MODE` takes `default`, `filesystem`, `s3`, `azure`, `database`. Unset, it is `filesystem` in
  regular mode and `database` in queue mode (`this.mode ??= executionsConfig.mode === 'queue' ? 'database' :
  'filesystem'`); `availableModes` defaults to `['filesystem','s3','database']`
  (`packages/core/src/binary-data/binary-data.config.ts`).
- An in-memory path still exists: with no manager for the mode (`default`), `store()` buffers the stream and writes it
  as base64 into `binaryData.data`. With a manager the bytes go to the store and only an `id` of the form
  `"<mode>:<fileId>"` stays on the item (`packages/core/src/binary-data/binary-data.service.ts`).
- With response format `file` the HTTP Request node sets `encoding=null, json=false, useStream=true` and hands the
  body stream to `prepareBinaryData` (`packages/nodes-base/nodes/HttpRequest/V3/HttpRequestV3.node.ts` 542-545,
  1047-1069).
- Inferred, not traced to the database writer: in filesystem mode a saved execution, failed or not, holds the
  reference and not the bytes.

**A2. HTTP Request node.**
- Latest typeVersion **4.5**; 3 to 4.5 all map to `HttpRequestV3` (`nodes/HttpRequest/HttpRequest.node.ts`).
- Raw binary body: `"sendBody": true, "contentType": "binaryData", "inputDataFieldName": "<binary prop>"`. Streamed
  (`getBinaryStream(id)`), `content-length` from the stored file's size, `content-type` from the item's mime type
  (`HttpRequestV3.node.ts` 476-497, `V3/Description.ts` 684-695).
- Multipart: `"contentType": "multipart-form-data"` with `bodyParameters.parameters[]` of
  `{ "parameterType": "formBinaryData", "name", "inputDataFieldName" }` and `{ "parameterType": "formData", "name",
  "value" }`; streamed, `knownLength` from the metadata (`Description.ts` 515-595, `HttpRequestV3.node.ts` 405-430).
- A failed item under `onError: "continueRegularOutput"`: `{ json: { error: <the raw reason>, details: { message,
  description?, httpCode, body, context } }, pairedItem: { item: i } }`; `details` only when the node's version is
  4.5 or later; an item that fails while its request is built gives `{ json: { error: "<message>" } }`
  (`HttpRequestV3.node.ts` 870-925, `V3/utils/error-details.ts`).
- Batching: `"options": { "batching": { "batch": { "batchSize": 1, "batchInterval": 2000 } } }`. **It staggers the
  start of each request and does not wait for the answer before:** every item's request is created in the loop
  without `await` and all are settled together, so requests overlap whenever an answer takes longer than the interval
  (`HttpRequestV3.node.ts` 345-354, 770-845).
- Timeout: the field defaults to 10000 ms in the UI once added; absent, the code uses 300000 ms. Its description:
  "Time in ms to wait for the server to send response headers (and start the response body)"
  (`HttpRequestV3.node.ts` 394-398, `Description.ts` 1240-1248).

**A3. A list out and back with no Code node.**
- `n8n-nodes-base.splitOut`, versions 1 and 1.1: `fieldToSplitOut`, `include` (`noOtherFields`, `allOtherFields`,
  `selectedOtherFields`), `fieldsToInclude`, `options.{disableDotNotation, destinationFieldName, includeBinary}`
  (`nodes/Transform/SplitOut/SplitOut.node.ts`).
- `n8n-nodes-base.aggregate`, version 1: `aggregate` (`aggregateIndividualFields`, `aggregateAllItemData`),
  `fieldsToAggregate.fieldToAggregate[].{fieldToAggregate, renameField, outputFieldName}`, `destinationFieldName`
  (default `data`), `include`, `options.{disableDotNotation, mergeLists, includeBinaries, keepOnlyUnique,
  keepMissing}`. Its output item is paired to every input index (`nodes/Transform/Aggregate/Aggregate.node.ts`).
- `n8n-nodes-base.splitInBatches`, latest version 3 ("Loop Over Items"): `batchSize` (default 1), `options.reset`;
  `outputNames: ['done', 'loop']`, so **output 0 is done and output 1 is loop**
  (`nodes/SplitInBatches/v3/SplitInBatchesV3.node.ts`). The node keeps `nodeContext.currentRunIndex`, from 0, one more
  a pass. What `$runIndex` is inside the loop was not read.
- `n8n-nodes-base.merge`, default version 3.2: `mode` (`append`, `combine`, `combineBySql`, `chooseBranch`),
  `combineBy` (`combineByFields`, `combineByPosition`, `combineAll`), `numberInputs` (2 to 10)
  (`nodes/Merge/Merge.node.ts`, `v3/`).

**A4. Expressions** (`packages/workflow/src/workflow-data-proxy.ts`).
- `$('Node').first()`, `.last()`, `.all()` read that node's output by branch and run and do not use pairing; with no
  run given they read its latest run (lines 137, 541-543, 1520-1575).
- `.item` walks `pairedItem` and throws "Multiple matching items" when the walk finds more than one source, so
  `$('Earlier').item` after an Aggregate is expected to fail (inferred; the branch was not traced).
- `$jmespath` is available (1780, 1791). Callbacks are allowed (`expression-sandboxing.ts` handles
  `function` expressions; no rule against arrow functions was found). No limit on an expression's length was found.

**A5. A Wait node with several items, or in a loop.**
- `Wait.execute` runs once a node run with all its items, reads every parameter at index 0 and parks the execution
  once.
- On resume the node builds one item from the request (`{ json: { headers, params, query, body } }`,
  `nodes/Webhook/Webhook.node.ts` 339-378): the items that came in are not carried through and are read again with
  `$('Node').all()` (the last step was not traced).
- `resumeToken` is made once when the execution starts and carried into every rebuild
  (`run-execution-data-factory.ts`, `run-execution-data.v1.ts` 76-80), so `$execution.resumeUrl` is the same on every
  pass of a loop.

## B. Gemini API (docs)

- **B1.** `gemini-4-hydrogen`, `gemini-3.5-flash-lite` and `gemini-nano-banana-2.1` are listed, the last two "Stable",
  each with "No shutdown date announced" (released 2026-11-12, 2026-07-21, 2026-10-06)
  ([models](https://aistudio.google.com/docs/models.md),
  [deprecations](https://aistudio.google.com/docs/deprecations.md)). Prices a million tokens
  ([pricing](https://aistudio.google.com/docs/pricing.md)): Hydrogen $1.50 in, $7.50 out; 3.5 Flash-Lite $0.30 in
  (text, image, video, audio), $2.50 out; Nano Banana 2.1 $1.50 in, $30.00 for image tokens out, which is $0.0336 a
  picture at 1K.
- **B2. Video in** ([video understanding](https://aistudio.google.com/docs/video-understanding.md)). One frame a
  second; the page totals about 100 tokens a second at the default (low) and about 300 at high. The media-resolution
  page gives 70 tokens a frame for Gemini 4 and 3 at unspecified, low and medium and 280 at high, with 25 tokens a
  second of audio ([media resolution](https://aistudio.google.com/docs/media-resolution.md)): the two pages disagree.
  Files are kept 48 hours; a file's largest size is 2 GB on the Files page and 20 GB (paid) in the video page's table.
  Inline video is for requests under 20 MB in the text and under 100 MB in the table. Long synchronous requests "can
  exceed connection or authentication token validity windows"; the page advises streaming or background execution.
- **B3. The image model** ([image generation](https://aistudio.google.com/docs/image-generation.md)). "By default, the
  model matches the output image size to that of your input image, or otherwise generates 1:1"; the ratio is
  `response_format.aspect_ratio`, the size `image_size`; 9:16 is listed.
- **B4. Structured output and thinking.** `response_format: { type: "text", mime_type: "application/json", schema }`,
  supported on all three. `minLength`, `maxLength` and the like are stripped and ignored; `minItems` and `maxItems`
  are enforced ([structured output](https://aistudio.google.com/docs/structured-output.md)). Thinking is
  `generation_config.thinking_level`: Hydrogen low, medium, high, xhigh (default high); 3.5 Flash-Lite minimal, low,
  medium, high (default minimal); Nano Banana 2.1 minimal, medium, high, no `low`
  ([thinking](https://aistudio.google.com/docs/thinking.md)). Nothing is said of structured output together with
  video input.

## C. What the platforms themselves say about craft

- **YouTube, thumbnails** ([answer 72431](https://support.google.com/youtube/answer/72431)): a Short's thumbnail is
  9:16, 2160×3840 recommended, 640 high at the least, JPG or PNG, 50 MB at most on desktop; "Vertical videos with 16:9
  thumbnails may be replaced by an auto-generated 4:5 thumbnail on some pages."
- **YouTube, thumbnail and title tips** ([answer 12340300](https://support.google.com/youtube/answer/12340300)): "a
  shocked face" for casual viewers; "use a font that's easy to read"; "Try not to make the design too complex"; titles
  "Be accurate".
- **YouTube, thumbnails policy** ([answer 9229980](https://support.google.com/youtube/answer/9229980)): no "thumbnail
  that misleads viewers to think they're about to view something that's not in the video"; the thumbnail is removed and
  a strike may follow.
- **Instagram, a Reel's cover by the API**
  ([IG User Media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media)):
  JPEG, 8 MB at most, sRGB; 9:16 recommended, and otherwise "the middle-most 9:16 rectangle is used".
- **Meta, engagement bait**
  ([guideline](https://transparency.meta.com/features/approach-to-ranking/content-distribution-guidelines/engagement-bait/)):
  "Posts that explicitly request engagement (such as votes, shares, comments, tags, likes, or other reactions)".
- **TikTok, for advertisers**
  ([creative best practices](https://ads.tiktok.com/help/article/creative-best-practices), updated June 2025):
  "Prioritize your hook in the first 6 seconds"; "Introduce your content proposition in the first 3 seconds";
  "displaying 5-10 words per second when using text". The page is written for ads, not for organic posts.
- No YouTube Help page gives advice on a Short's opening seconds.

## D. Cloudflare Workers ([limits](https://developers.cloudflare.com/workers/platform/limits/index.md))

- A request's body: by the zone's plan, 100 MB on Free and Pro, 200 MB on Business; over it the answer is 413. The
  page does not say what a workers.dev host takes.
- A Request's `body` may be a `ReadableStream`; `FixedLengthStream(length)` makes the runtime send `Content-Length`
  and any other stream goes out chunked
  ([TransformStream](https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/index.md)).
  128 MB of memory an isolate.
- Waiting on `fetch` is not CPU time (30 s a request by default, up to 5 minutes with `cpu_ms`); an HTTP request has
  no wall-clock limit while its client stays connected; `waitUntil` adds 30 s at most; six outgoing connections may
  wait for headers at once.

## Could not establish

What `$runIndex` is inside a Split In Batches loop; that a failed execution's stored row holds no bytes; how the Wait
node's resume item becomes its output; which of Google's disagreeing numbers holds (video tokens, the inline limit,
the Files API's largest file); structured output together with video input; what Google says of Arabic in pictures
beyond what `creative-thumbnails.md` holds; Instagram's profile-grid crop (its help page loads only with JavaScript);
where YouTube shows a Short's thumbnail; TikTok's guidance for a cover's text or for organic hooks; any sound-off
figure; Meta's guidance on a Reel's hook.
