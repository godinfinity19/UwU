/**
 * What a visitor reads while the product is paused: the words, and the one page that says them. It promises and never
 * explains our machinery. One static document with its own nonce, no script, reloading itself every 30 seconds.
 */

export const PAUSE_WORDS = {
  en: {
    dir: 'ltr',
    title: 'Back in a few minutes',
    body: 'We are improving the service and your work is safe. This page opens by itself when we are done.',
  },
  ar: {
    dir: 'rtl',
    title: 'نعود بعد دقائق قليلة',
    body: 'نحسّن الخدمة الآن، وعملك محفوظ. تُفتح هذه الصفحة من نفسها حين ننتهي.',
  },
} as const

export type PauseLocale = keyof typeof PAUSE_WORDS

export const RELOAD_SECONDS = 30

/** The page in `locale`; its one stylesheet carries `nonce`, the only thing its policy lets style it. */
export function pausePage(locale: PauseLocale, nonce: string): string {
  const { dir, title, body } = PAUSE_WORDS[locale]
  return `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="${RELOAD_SECONDS}">
<title>${title} · UwUMat9</title>
<style nonce="${nonce}">
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;
background:linear-gradient(160deg,#eef1f8,#f7f8fc 55%,#fdeed2);color:#121115;
font:16px/1.7 system-ui,-apple-system,'Segoe UI',Tahoma,sans-serif}
main{max-width:26rem;background:#fff;border:1px solid #e4e6ee;border-radius:20px;padding:32px;text-align:center;
box-shadow:0 12px 32px rgba(18,17,21,.08)}
img{width:64px;height:64px}
h1{font-size:24px;line-height:1.35;margin:16px 0 8px}
p{margin:0;color:#424049}
</style>
</head>
<body>
<main>
<img src="/brand/logo-96.png" alt="UwUMat9" width="64" height="64">
<h1>${title}</h1>
<p>${body}</p>
</main>
</body>
</html>
`
}
