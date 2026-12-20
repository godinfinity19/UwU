// Offline inventory only. No shell execution, downloads, installation or file changes.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { strict as assert } from 'node:assert'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const reg = JSON.parse(readFileSync(resolve(root, 'skills-registry.json'), 'utf8'))
const entries = [...reg.local, ...reg.external]
const byId = new Map(entries.map(item => [item.id, item]))
const validName = /^[a-z0-9][a-z0-9-]{0,63}$/
const validPath = /^skills\/(?:[A-Za-z0-9_-]+\/)+SKILL\.md$/

function validate() {
  assert.equal(reg.schemaVersion, 1)
  assert.equal(byId.size, entries.length, 'duplicate skill')
  for (const item of entries) {
    assert.match(item.id, validName)
    assert.match(item.path, /^(?:plugin\/)?skills\/(?:[A-Za-z0-9_-]+\/)+SKILL\.md$/)
  }
  for (const item of reg.local) {
    assert.equal(item.path, 'skills/' + item.id + '/SKILL.md')
    const body = readFileSync(resolve(root, item.path), 'utf8')
    assert.equal(body.match(/^name:\s*([a-z0-9-]+)\s*$/m)?.[1], item.id)
    assert.ok(/^description:\s*\S+/m.test(body))
  }
  for (const item of reg.external) {
    assert.match(item.repo, /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/)
    assert.match(item.commit, /^[a-f0-9]{40}$/)
    assert.equal(item.link, 'https://github.com/' + item.repo + '/blob/' + item.commit + '/' + item.path)
    assert.ok(['review','graphify-tool','claude-mem-plugin','discovery','owner-invoked','community-review'].includes(item.mode))
  }
  for (const ids of Object.values(reg.routes)) for (const id of ids) assert.ok(byId.has(id), id)
  const used = new Set(Object.values(reg.routes).flat())
  for (const item of entries) assert.ok(used.has(item.id), 'unrouted ' + item.id)
}
function select(tags) {
  const out = new Set(reg.routes.always)
  for (const tag of tags) {
    if (!Object.hasOwn(reg.routes, tag)) throw new Error('Unknown route ' + tag)
    for (const id of reg.routes[tag]) out.add(id)
  }
  return [...out].map(id => byId.get(id))
}
function suggestion(item) {
  if (!item.repo) return '# Review bundled ' + item.path
  if (!['review','community-review','discovery','owner-invoked'].includes(item.mode)) return '# Use reviewed tool channel for ' + item.id
  assert.match(item.path, validPath)
  return 'gh skill install ' + item.repo + ' ' + item.path + ' --pin ' + item.commit + ' --dir ./uwu-skill-review'
}
function main() {
  validate()
  const args = process.argv.slice(2)
  if (args.includes('--self-test')) {
    const ids = select(['feature','ops','rust','api','supabase','redis','review']).map(s => s.id)
    assert.equal(ids.filter(x => x === 'rust-best-practices').length, 1)
    for (const key of ['graphify','uwu-project-memory','tdd','uwu-api-contracts','uwu-ops-handoff','supabase','redis-security','code-review']) assert.ok(ids.includes(key))
    assert.ok(!ids.includes('mem-search'))
    assert.ok(!ids.includes('to-tickets'))
    assert.ok(!ids.includes('n8n-workflow-patterns'))
    assert.ok(select(['n8n']).some(x => x.id === 'uwu-product-runtime'))
    assert.throws(() => select(['bad-route']))
    assert.throws(() => select(['__proto__']))
    for (const e of entries) {
      const cmd = suggestion(e)
      if (!cmd.startsWith('#')) {
        assert.ok(cmd.includes('--pin ' + e.commit))
        assert.ok(!/--force|--all|--scope user/.test(cmd))
      }
    }
    console.log('PASS  ' + reg.local.length + ' local, ' + reg.external.length + ' pinned upstream, ' + Object.keys(reg.routes).length + ' routes')
    return
  }
  if (!args.length || args.includes('--help')) {
    console.log('Usage: node tools/skill-plan.mjs <tags...> [--commands] [--inventory file.json] | --all | --self-test')
    console.log('Tags: ' + Object.keys(reg.routes).join(' '))
    console.log('Inventory is a JSON array of discovered skill IDs. Commands are printed only. Review first.')
    return
  }
  const i = args.indexOf('--inventory')
  let present
  if (i !== -1) {
    assert.ok(args[i + 1], 'missing inventory path')
    const list = JSON.parse(readFileSync(args[i + 1], 'utf8'))
    assert.ok(Array.isArray(list) && list.every(s => typeof s === 'string'), 'inventory must be a JSON array of IDs')
    present = new Set(list)
    args.splice(i, 2)
  }
  const tags = args.filter(t => !['--all','--commands'].includes(t))
  const chosen = args.includes('--all') ? entries : select(tags)
  const commands = args.includes('--commands')
  for (const item of chosen) {
    if (commands) {
      if (!present?.has(item.id)) console.log(suggestion(item))
    } else {
      const state = !present ? 'candidate' : present.has(item.id) ? 'listed' : 'missing'
      console.log([state,item.id,item.mode || 'bundled',item.link || item.path].join('\t'))
    }
  }
  for (const tag of Object.keys(reg.existingHouseSkills)) {
    if (tags.includes(tag) || args.includes('--all')) console.log('# Keep existing ' + tag + ' project skills: ' + reg.existingHouseSkills[tag].join(', '))
  }
}
try { main() } catch (error) { console.error(error.message); process.exitCode = 1 }
