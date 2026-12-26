/**
 * The one page of `back-soon.ts`: one static document with its own nonce, no script, reloading itself every 30
 * seconds. Its picture is a file the Worker answers itself.
 */

export const BACK_SOON = {
  en: { dir: 'ltr', title: 'Back in a few minutes' },
  ar: { dir: 'rtl', title: 'نعود بعد دقائق قليلة' },
} as const

export type BackSoonLocale = keyof typeof BACK_SOON

const RELOAD_SECONDS = 30

/** The page in `locale`; its one stylesheet carries `nonce`, the only thing its policy lets style it. */
export function backSoonPage(locale: BackSoonLocale, reason: string, nonce: string): string {
  const { dir, title } = BACK_SOON[locale]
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
<p>${reason}</p>
</main>
</body>
</html>
`
}
