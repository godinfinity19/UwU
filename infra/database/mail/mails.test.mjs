/** What a sign-in mail may be, and that what the gateway hands out is what `mails.mjs` says today. */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MAIL_FOLDER, MAILS, pageOf } from './mails.mjs'

const STACK = readFileSync(new URL('../compose.yaml', MAIL_FOLDER), 'utf8')
const ARABIC = /\p{Script=Arabic}/u
const LATIN = /\p{Script=Latin}+/gu

const eachMail = (hold) => {
  for (const [name, mail] of Object.entries(MAILS)) hold(name, mail, pageOf(mail))
}

test('the files the gateway hands out are the ones written from the words, and no others', () => {
  assert.deepEqual(readdirSync(MAIL_FOLDER).sort(), Object.keys(MAILS).map((name) => `${name}.html`).sort())
  eachMail((name, _mail, page) => {
    assert.equal(readFileSync(new URL(`${name}.html`, MAIL_FOLDER), 'utf8'), page, `run node infra/database/mail/mails.mjs (${name})`)
  })
})

test('the service is told the address of each mail and its subject', () => {
  eachMail((name, { subject }) => {
    const setting = name.toUpperCase()
    assert.ok(STACK.includes(`GOTRUE_MAILER_TEMPLATES_${setting}: http://gateway:8002/${name}.html\n`), name)
    assert.ok(STACK.includes(`GOTRUE_MAILER_SUBJECTS_${setting}: ${subject}\n`), name)
  })
})

test('each language stands alone: no Arabic in the English, nothing Latin but the name in the Arabic', () => {
  eachMail((name, { en, ar }) => {
    assert.doesNotMatch(Object.values(en).join(' '), ARABIC, name)
    assert.deepEqual([...new Set(Object.values(ar).join(' ').match(LATIN))].filter((word) => word !== 'UwUMat'), [], name)
  })
})

test('a mail carries the one link twice, once a language, and fetches nothing', () => {
  eachMail((name, _mail, page) => {
    assert.deepEqual([...page.matchAll(/href="([^"]*)"/g)].map(([, address]) => address), ['{{ .ConfirmationURL }}', '{{ .ConfirmationURL }}'], name)
    assert.doesNotMatch(page, /<(?:img|script|link|iframe|form)\b|https?:|url\(/i, name)
  })
})
