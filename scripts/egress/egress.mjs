#!/usr/bin/env node
// The acceptance test of a bought ISP address (ADR-097), one command per step. Every file of one
// test lives in one run folder (--dir), outside the repo: it holds the purchased address.
// Keys for the two keyed sources come from the environment: ABUSEIPDB_KEY, IPQS_KEY (and an
// optional IPINFO_TOKEN). Runbook: docs/research/youtube-egress-options.md, "Acceptance on Windows".
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isIP } from 'node:net'
import { gatherFacts } from './lib/sources.mjs'
import { judge, sawProxyService } from './lib/lookup.mjs'
import { startRelay, MB } from './lib/relay.mjs'
import { probeExit } from './lib/connect.mjs'
import { runYtDlp, probeArgs } from './lib/ytdlp.mjs'
import { runRound, judgeProbe } from './lib/round.mjs'
import { decide } from './lib/verdict.mjs'
import { pickVideos, roundsFromLog } from './lib/pick.mjs'

const DEFAULT_PROXY = 'http://127.0.0.1:18080'
const DEFAULT_BUDGET_MB = 400 // IPRoyal refunds up to 500 MB of traffic; we stop well before it
const METER_WRITE_MS = 2000

function parseArgs(argv) {
  const [command, ...rest] = argv
  const opts = {}
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i].replace(/^--/, '')
    const next = rest[i + 1]
    if (next === undefined || next.startsWith('--')) opts[key] = true
    else opts[key] = rest[++i]
  }
  return { command, opts }
}

const readJson = (file, fallback = null) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback)
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 1) + '\n')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const need = (value, what) => {
  if (value === undefined || value === true || value === '') throw new Error(`missing --${what}`)
  return value
}

function runDir(opts) {
  const dir = need(opts.dir, 'dir')
  mkdirSync(dir, { recursive: true })
  return dir
}

function order(dir) {
  const o = readJson(join(dir, 'order.json'))
  if (!o) throw new Error(`no order.json in ${dir}: run "init" first`)
  return o
}

/** yt-dlp and the two tools it needs, by path when given (--ytdlp, --deno, --ffmpeg or EGRESS_*). */
const ytdlpBin = (opts) => opts.ytdlp || process.env.YTDLP || 'yt-dlp'
const toolsOf = (opts) => ({ deno: opts.deno || process.env.EGRESS_DENO, ffmpeg: opts.ffmpeg || process.env.EGRESS_FFMPEG })

function printChecks(checks) {
  for (const c of checks) console.log(`${c.verdict.padEnd(7)} ${c.id.padEnd(19)} ${c.why}${c.remedy ? `  → ${c.remedy}` : ''}`)
}

const commands = {
  /** init --dir D --ip X --country DE [--asn N] [--vendor V] [--order ID] [--attempt 1] */
  init(opts) {
    const dir = runDir(opts)
    const ip = need(opts.ip, 'ip')
    if (!isIP(ip)) throw new Error(`not an address: ${ip}`)
    const o = { ip, country: need(opts.country, 'country').toUpperCase(), asn: opts.asn || null, vendor: opts.vendor || null, orderId: opts.order || null, attempt: Number(opts.attempt || 1), createdAt: new Date().toISOString() }
    writeJson(join(dir, 'order.json'), o)
    console.log(`run folder ready: ${dir}`)
  },

  /** lookup --dir D [--phase t0|end]: every lookup source, no traffic through the proxy. */
  async lookup(opts) {
    const dir = runDir(opts)
    const o = order(dir)
    const phase = opts.phase === 'end' ? 'end' : 't0'
    const facts = await gatherFacts(o.ip, { cacheDir: dir })
    writeJson(join(dir, `lookup-${phase}.json`), facts)
    const t0 = phase === 'end' ? readJson(join(dir, 'lookup-t0.json')) : null
    const detectedAtDelivery = t0 ? sawProxyService(judge(t0, { orderedCountry: o.country, phase: 't0' })) : undefined
    printChecks(judge(facts, { orderedCountry: o.country, expectedAsn: o.asn, manual: readJson(join(dir, 'manual.json'), {}), phase, detectedAtDelivery }))
    if (!facts.keys.abuseipdb || !facts.keys.ipqs) console.log('\nset ABUSEIPDB_KEY and IPQS_KEY to run R2 and R3')
    console.log(`\nby hand: https://check.spamhaus.org/results/?query=${o.ip}  then: manual --dir ${dir} --spamhaus clean|pbl|listed`)
  },

  /** manual --dir D [--accept A2[,A3]] [--spamhaus clean|pbl|listed] [--ipqs-page low|risky] [--dedicated yes|no] [--aup yes|no|waived] [--home-control pass|fail] [--vendor-mb N] */
  manual(opts) {
    const dir = runDir(opts)
    const file = join(dir, 'manual.json')
    const m = readJson(file, {})
    const yes = (v) => (v === 'yes' ? true : v === 'no' ? false : undefined)
    if (opts.spamhaus) m.spamhaus = ['clean', 'pbl', 'listed'].includes(opts.spamhaus) ? opts.spamhaus : need(undefined, 'spamhaus clean|pbl|listed')
    if (opts.accept) m.accepted = [...new Set([...(m.accepted || []), ...String(opts.accept).split(',').map((s) => s.trim().toUpperCase())])]
    if (opts['ipqs-page']) m.ipqsPage = ['low', 'risky'].includes(opts['ipqs-page']) ? opts['ipqs-page'] : need(undefined, 'ipqs-page low|risky')
    if (opts.dedicated) m.dedicatedInWriting = yes(opts.dedicated)
    if (opts.aup === 'waived') m.aupWaived = true // the owner's call: the vendor's answer is no longer waited for
    else if (opts.aup) m.aupCleared = yes(opts.aup)
    if (opts['home-control']) m.homeControl = opts['home-control']
    if (opts['vendor-mb']) m.vendorCounterBytes = Number(opts['vendor-mb']) * 1e6
    writeJson(file, m)
    console.log(JSON.stringify(m))
  },

  /** relay --dir D --upstream HOST:PORT [--listen 18080] [--budget-mb 400]: runs until stopped. */
  async relay(opts) {
    const dir = runDir(opts)
    const [upstreamHost, upstreamPort] = need(opts.upstream, 'upstream HOST:PORT').split(':')
    const budgetBytes = Number(opts['budget-mb'] || DEFAULT_BUDGET_MB) * MB
    const file = join(dir, 'meter.json')
    // A restart continues the count in meter.json: one test has one budget.
    const carried = readJson(file, {})
    if (carried.total) console.log(`continuing the earlier count: ${carried.total} bytes`)
    let last = 0
    let latest = null
    const flush = () => latest && writeJson(file, { ...latest, writtenAt: new Date().toISOString() })
    const relay = await startRelay({
      listenPort: Number(opts.listen || 18080), upstreamHost, upstreamPort: Number(upstreamPort), budgetBytes, carried,
      onChange: (s) => {
        latest = s
        if (s.budgetHit || Date.now() - last > METER_WRITE_MS) {
          last = Date.now()
          flush()
        }
      },
    })
    latest = relay.stats()
    flush()
    setInterval(flush, METER_WRITE_MS * 5)
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
      latest = relay.stats()
      flush()
      process.exit(0)
    })
    console.log(`meter on 127.0.0.1:${relay.port} → ${upstreamHost}:${upstreamPort}, budget ${budgetBytes / MB} MB, writing ${file}`)
  },

  /** sample --dir D [--proxy P] [--count 1] [--every 30] [--ipv6]: exit address checks into exit.csv. */
  async sample(opts) {
    const dir = runDir(opts)
    const o = order(dir)
    const proxy = opts.proxy || DEFAULT_PROXY
    const file = join(dir, 'exit.csv')
    if (!existsSync(file)) writeFileSync(file, 'ts,target,ok,ip,ms,error_class\n')
    const count = Number(opts.count || 1)
    const targets = opts.ipv6 ? ['api6.ipify.org'] : ['api.ipify.org']
    for (let i = 0; i < count; i++) {
      for (const target of targets) {
        const r = await probeExit({ proxy, target, timeoutMs: target.startsWith('api6') ? 10_000 : 15_000 })
        appendFileSync(file, [new Date().toISOString(), target, r.ok, r.ip || '', r.ms, r.errorClass || ''].join(',') + '\n')
        const mark = target.startsWith('api6') ? (r.ok ? 'IPv6 egress: YES (check step 3 ip= values)' : 'IPv6 egress: no') : r.ok ? (r.ip === o.ip ? 'ok, the purchased address' : `WRONG ADDRESS ${r.ip}`) : `failed: ${r.errorClass} ${r.error}`
        console.log(`${new Date().toISOString()} ${target} ${mark} (${r.ms} ms)`)
      }
      if (i < count - 1) await sleep(Number(opts.every || 30) * 1000)
    }
  },

  /** pick --dir D --channel URL [--via proxy]: choose the videos of the test from our own channel. */
  async pick(opts) {
    const dir = runDir(opts)
    const channel = need(opts.channel, 'channel').replace(/\/+$/, '')
    const proxy = opts.via === 'proxy' ? opts.proxy || DEFAULT_PROXY : ''
    const run = await runYtDlp({ bin: ytdlpBin(opts), args: ['--ignore-config', '--no-cookies', '--proxy', proxy, '--flat-playlist', '-J', `${channel}/videos`] })
    if (run.code !== 0) throw new Error(`listing failed: ${run.stderr.split(/\r?\n/).find((l) => l.startsWith('ERROR:')) || run.code}`)
    const entries = (JSON.parse(run.stdout).entries || []).filter((e) => e.id && typeof e.duration === 'number')
    writeJson(join(dir, 'ids.json'), pickVideos(entries))
    console.log(JSON.stringify(readJson(join(dir, 'ids.json'))))
  },

  /** control --dir D: the negative control, three probes straight from the server (no proxy). */
  async control(opts) {
    const dir = runDir(opts)
    const ids = need(readJson(join(dir, 'ids.json')), 'ids.json (run "pick")')
    for (const id of ids.probes[2].slice(-3)) {
      const run = await runYtDlp({ bin: ytdlpBin(opts), args: probeArgs('', id, toolsOf(opts)) })
      const j = judgeProbe(run, null)
      const line = { ts: new Date().toISOString(), round: 0, action: 'control', video_id: id, exit_code: run.code, error_class: j.errorClass, first_error_line: j.firstError }
      appendFileSync(join(dir, 'run.jsonl'), JSON.stringify(line) + '\n')
      console.log(`${id}: ${j.errorClass || 'passed (the server is not blocked directly: the test cannot show the proxy made the difference)'}`)
    }
  },

  /** round --dir D --n 1|2 [--proxy P]: one YouTube round through the meter. */
  async round(opts) {
    const dir = runDir(opts)
    const o = order(dir)
    const n = Number(need(opts.n, 'n 1|2'))
    const ids = need(readJson(join(dir, 'ids.json')), 'ids.json (run "pick")')
    const bin = ytdlpBin(opts)
    const dl = join(dir, 'dl')
    mkdirSync(dl, { recursive: true })
    const log = (entry) => appendFileSync(join(dir, 'run.jsonl'), JSON.stringify(entry) + '\n')
    const version = await runYtDlp({ bin, args: ['--version'] })
    log({ ts: new Date().toISOString(), round: n, action: 'start', yt_dlp_version: version.stdout.trim() })
    const proxy = opts.proxy || DEFAULT_PROXY
    const summary = await runRound({
      n, ids, proxy, expectIp: o.ip, dir: dl, tools: toolsOf(opts),
      deps: {
        run: (args) => runYtDlp({ bin, args }),
        exit: () => probeExit({ proxy }),
        meter: () => need(readJson(join(dir, 'meter.json')), 'meter.json (start the relay)'),
        sleep,
        log,
        now: () => new Date(),
        fileSize: (p) => (existsSync(p) ? statSync(p).size : null),
        remove: (p) => existsSync(p) && unlinkSync(p),
      },
    })
    console.log(`round ${n}: ${summary.passed ? 'PASSED' : 'NOT PASSED'} ${[...summary.reasons, ...summary.incomplete].join('; ')}`)
  },

  /** verdict --dir D: every piece of evidence → the decision. */
  verdict(opts) {
    const dir = runDir(opts)
    const o = order(dir)
    const manual = readJson(join(dir, 'manual.json'), {})
    const t0Facts = readJson(join(dir, 'lookup-t0.json'))
    const endFacts = readJson(join(dir, 'lookup-end.json'))
    const t0 = t0Facts && judge(t0Facts, { orderedCountry: o.country, expectedAsn: o.asn, manual, phase: 't0', now: new Date(t0Facts.at) })
    const end = endFacts && judge(endFacts, { orderedCountry: o.country, expectedAsn: o.asn, manual, phase: 'end', detectedAtDelivery: t0 ? sawProxyService(t0) : undefined, now: new Date(endFacts.at) })
    const lines = existsSync(join(dir, 'run.jsonl')) ? readFileSync(join(dir, 'run.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
    const rounds = roundsFromLog(lines)
    const samples = existsSync(join(dir, 'exit.csv'))
      ? readFileSync(join(dir, 'exit.csv'), 'utf8').split('\n').slice(1).filter(Boolean).map((l) => l.split(',')).filter((c) => c[1] === 'api.ipify.org').map((c) => ({ ok: c[2] === 'true', ip: c[3] }))
      : []
    const result = decide({ attempt: o.attempt, expectIp: o.ip, t0, end, rounds, samples, meter: readJson(join(dir, 'meter.json'), {}), manual })
    writeJson(join(dir, 'verdict.json'), { at: new Date().toISOString(), ...result })
    console.log(`DECISION: ${result.decision}`)
    for (const k of ['refund', 'replace', 'hold', 'notes']) for (const x of result[k]) console.log(`  ${k.padEnd(7)} ${x}`)
  },
}

const { command, opts } = parseArgs(process.argv.slice(2))
if (!commands[command]) {
  console.log('usage: node scripts/egress/egress.mjs <init|lookup|manual|relay|sample|pick|control|round|verdict> --dir <run folder> [options]')
  process.exit(command ? 1 : 0)
}
try {
  await commands[command](opts)
} catch (error) {
  console.error(`egress ${command}: ${error.message}`)
  process.exit(1)
}
