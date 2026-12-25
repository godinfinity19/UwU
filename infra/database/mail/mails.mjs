/**
 * The mails our sign-in service sends, in English with the Arabic under it: at the time of writing one, the service does
 * not know which language the person reads.
 *
 *   node infra/database/mail/mails.mjs      writes ../stack/mail/<name>.html, which the gateway hands to the service
 *
 * `{{ .ConfirmationURL }}` is GoTrue's own mark for the link: the site's door `/auth/verify`, then the token.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const MAIL_FOLDER = new URL('../stack/mail/', import.meta.url)

/** GoTrue's name for each mail the product causes. The rest of its mails are never asked for, so they stay its own. */
export const MAILS = Object.freeze({
  confirmation: {
    subject: 'Confirm your email · تأكيد بريدك الإلكتروني',
    en: {
      title: 'Confirm your email',
      line: 'One press and your UwUMat9 account is ready.',
      button: 'Confirm email',
      note: 'The link works once, within an hour, in the browser you signed up in. If you did not sign up, ignore this email.',
    },
    ar: {
      title: 'أكّد بريدك الإلكتروني',
      line: 'ضغطة واحدة ويصبح حسابك على UwUMat9 جاهزًا.',
      button: 'تأكيد البريد',
      note: 'يعمل الرابط مرة واحدة خلال ساعة، في المتصفح الذي سجّلت منه. إن لم تُنشئ حسابًا فتجاهل هذه الرسالة.',
    },
  },
  magic_link: {
    subject: 'Your sign-in link · رابط دخولك',
    en: {
      title: 'Your sign-in link',
      line: 'Press the button to enter your UwUMat9 account. No password needed.',
      button: 'Sign in',
      note: 'The link works once, within an hour, in the browser you asked from. If you did not ask for it, ignore this email.',
    },
    ar: {
      title: 'رابط دخولك',
      line: 'اضغط الزر لتدخل إلى حسابك على UwUMat9 من دون كلمة سر.',
      button: 'تسجيل الدخول',
      note: 'يعمل الرابط مرة واحدة خلال ساعة، في المتصفح الذي طلبته منه. إن لم تطلبه فتجاهل هذه الرسالة.',
    },
  },
  recovery: {
    subject: 'Choose a new password · اختر كلمة سر جديدة',
    en: {
      title: 'Choose a new password',
      line: 'Press the button to set a new password for your UwUMat9 account.',
      button: 'Set a new password',
      note: 'The link works once, within an hour, in the browser you asked from. If you did not ask for it, ignore this email: your password stays as it is.',
    },
    ar: {
      title: 'اختر كلمة سر جديدة',
      line: 'اضغط الزر لتضع كلمة سر جديدة لحسابك على UwUMat9.',
      button: 'كلمة سر جديدة',
      note: 'يعمل الرابط مرة واحدة خلال ساعة، في المتصفح الذي طلبته منه. إن لم تطلبه فتجاهل هذه الرسالة، وتبقى كلمة سرك كما هي.',
    },
  },
})

// The site's own colours. A mail client reads no stylesheet, so every style is written on its element.
const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Tahoma,Arial,sans-serif"
const DIRECTION = { en: 'ltr', ar: 'rtl' }

const voice = (lang, { title, line, button, note }) => `
          <tr>
            <td dir="${DIRECTION[lang]}" lang="${lang}" style="padding:28px 32px;border-top:1px solid #E4E6EE;${FONT};color:#121115">
              <h1 style="margin:0 0 8px;font-size:20px;line-height:1.4;font-weight:600">${title}</h1>
              <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#424049">${line}</p>
              <a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#FAC4B2;color:#121115;font-size:15px;font-weight:600;text-decoration:none">${button}</a>
              <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#424049">${note}</p>
            </td>
          </tr>`

/** The whole page of one mail. */
export const pageOf = ({ en, ar }) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${en.title}</title>
  </head>
  <body style="margin:0;background:#F7F8FC">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F8FC">
      <tr>
        <td align="center" style="padding:32px 16px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#FFFFFF;border:1px solid #E4E6EE;border-radius:20px">
          <tr>
            <td style="padding:24px 32px;${FONT};font-size:17px;font-weight:700;color:#121115">UwUMat9</td>
          </tr>${voice('en', en)}${voice('ar', ar)}
        </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(MAIL_FOLDER, { recursive: true })
  for (const [name, mail] of Object.entries(MAILS)) writeFileSync(new URL(`${name}.html`, MAIL_FOLDER), pageOf(mail))
}
