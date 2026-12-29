#!/usr/bin/env node
// 'models': browse what OpenRouter (oc) and Phala (ocp) offer, with list prices, fetched live.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { getJson, usable } from './container-usable.mjs'

const HELP = `Usage: models [--phala] [--list] [--sort COLUMN] [--reverse] [SEARCH]

Browse the models 'oc' (OpenRouter) and 'ocp' (Phala) can use, one provider at a time.
Tab switches provider. Click a column title, or press its key, to sort by it; again
to reverse. The highlight sticks to its model through all of that, and through edits
to the filter, so you can find a model you know and then look around its price.
Enter prints the model id, so this works:
  oc -m "$(models)"            ocp -m "$(models --phala)"

  --phala     start on Phala instead of OpenRouter
  --only      show one provider, without tabs: openrouter or phala
  --list      print a plain table instead of opening the browser
  --sort      in, out, cache, context, new, hosts or name (default)
  --reverse   reverse the order

Prices are list prices in US dollars per million tokens. What you are billed can
differ: OpenRouter serves a model from several hosts at different prices.
* marks a model newer than this image; 'parrock --rebuild' makes it usable.`

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: 'boolean', short: 'h' },
    phala: { type: 'boolean' },
    only: { type: 'string' },
    list: { type: 'boolean' },
    sort: { type: 'string', default: 'name' },
    reverse: { type: 'boolean' },
    // Used by the browser's own key bindings and preview.
    show: { type: 'string' },
    rows: { type: 'boolean' },
    head: { type: 'boolean' },
    tab: { type: 'boolean' },
    by: { type: 'string' },
    click: { type: 'boolean' },
    jump: { type: 'boolean' },
  },
})

const providers = { openrouter: 'OpenRouter (oc)', phala: 'Phala (ocp)' }
const pages = { openrouter: 'https://openrouter.ai', phala: 'https://phala.com/models' }

// Colors generated from palette.json; outside the image, the defaults.
function paletteColors() {
  const defaults = {
    price_in: '#cba6f7', price_out: '#f2cdcd', price_cache: '#b4befe', context: '#89b4fa', added: '#89dceb',
    hosts: '#f2cdcd', maker: '#94e2d5', free: '#a6e3a1', varies: '#f9e2af', tab: '#cba6f7', title: '#cba6f7',
    label: '#94e2d5', link: '#89dceb', prompt: '#cba6f7', pointer: '#cba6f7', match: '#94e2d5',
    info: '#b4befe', border: '#b4befe', spinner: '#89dceb',
  }
  try {
    return { ...defaults, ...JSON.parse(readFileSync('/usr/local/share/parrock/theme/models.json', 'utf8')) }
  } catch {
    return defaults
  }
}
const hex = paletteColors()
const truecolor = ['truecolor', '24bit'].includes(process.env.COLORTERM)
const nearest = ([r, g, b]) => {
  const step = v => (v < 48 ? 0 : v < 115 ? 1 : Math.floor((v - 35) / 40))
  return 16 + 36 * step(r) + 6 * step(g) + step(b)
}
const channels = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
const C = Object.fromEntries(Object.entries(hex).map(([name, color]) =>
  [name, truecolor ? `38;2;${channels(color).join(';')}` : `38;5;${nearest(channels(color))}`]))
const fzfColor = name => (truecolor ? hex[name] : nearest(channels(hex[name])))

let colored = !process.env.NO_COLOR
const paint = (code, text) => (colored ? `\x1b[${code}m${text}\x1b[0m` : text)
const [DIM, BOLD] = ['2', '1']

// What oc and ocp were built with; unknown (nothing gets marked) outside the image.
function builtIn(file, provider) {
  try {
    const config = JSON.parse(readFileSync(`/usr/local/share/parrock/${file}`, 'utf8'))
    return new Set(config.provider[provider].whitelist)
  } catch {
    return null
  }
}

async function fetchModels() {
  const sources = [
    ['openrouter', 'https://openrouter.ai/api/v1/models', builtIn('oc.json', 'openrouter')],
    ['phala', 'https://inference.phala.com/v1/models', builtIn('ocp.json', 'phala')],
  ]
  const results = await Promise.allSettled(sources.map(async ([provider, url, known]) =>
    (await getJson(url)).data.filter(usable)
      .map(m => ({ ...m, provider, ref: `${provider}/${m.id}`, fresh: known !== null && !known.has(m.id) }))))
  for (const [i, r] of results.entries())
    if (r.status === 'rejected') console.error(`models: could not load ${sources[i][0]}: ${r.reason.message}`)
  const models = results.flatMap(r => r.value ?? [])
  if (!models.length) process.exit(1)
  return models
}

// API prices are dollars per token, as strings; -1 means a router picks the model.
function dollars(value) {
  if (value === undefined || value === null) return '-'
  const n = Number(value) * 1e6
  return n < 0 ? 'varies' : n === 0 ? 'free' : n.toFixed(n < 0.1 ? 3 : 2)
}

const size = n => (!n ? '-' : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`)
const date = seconds => new Date(seconds * 1000).toISOString().slice(0, 10)

// Unknown and router-chosen prices are null, and sort last in either direction.
const amount = value => (value === undefined || value === null || Number(value) < 0 ? null : Number(value))

// Phala first, then alphabetical, with the one very long name cut short.
const hosts = m => [...m.providers]
  .map(name => (name === '0g-private-computer' ? '0g' : name))
  .sort((a, b) => (b === 'phala') - (a === 'phala') || a.localeCompare(b))

// In screen order. 'first' is the direction of the first press: 1 ascending, -1 descending.
const columns = [
  { sort: 'in', key: 'alt-i', title: 'IN$', width: 6, color: C.price_in, first: 1,
    value: m => amount(m.pricing.prompt), text: m => dollars(m.pricing.prompt) },
  { sort: 'out', key: 'alt-o', title: 'OUT$', width: 6, color: C.price_out, first: 1,
    value: m => amount(m.pricing.completion), text: m => dollars(m.pricing.completion) },
  { sort: 'cache', key: 'alt-h', title: 'CACHE$', width: 6, color: C.price_cache, first: 1,
    value: m => amount(m.pricing.input_cache_read), text: m => dollars(m.pricing.input_cache_read) },
  { sort: 'context', key: 'alt-c', title: 'CTX', width: 5, color: C.context, first: -1,
    value: m => m.context_length, text: m => size(m.context_length) },
  { sort: 'new', key: 'alt-n', title: 'ADDED', width: 10, color: C.added, first: -1,
    value: m => m.created, text: m => date(m.created) },
  // Only Phala says who serves each model. Its own name goes first, the rest are counted.
  { sort: 'hosts', key: 'alt-t', title: 'HOSTS', width: 11, color: C.hosts, first: 1, only: 'phala',
    value: m => (m.providers?.length ? hosts(m).join() : null),
    text: m => (m.providers?.length ? hosts(m)[0] + (m.providers.length > 1 ? ` +${m.providers.length - 1}` : '') : '-') },
  { sort: 'name', key: 'alt-m', title: 'MODEL', width: 0, color: C.maker, first: 1,
    value: m => m.id },
]

const column = name => columns.find(c => c.sort === name)
const shownColumns = provider => columns.filter(c => !c.only || c.only === provider)

function ordered(models, { sort, reverse }) {
  const { value, first } = column(sort)
  const direction = reverse ? -first : first
  return [...models].sort((a, b) => {
    const [x, y] = [value(a), value(b)]
    if (x === null || y === null) return (x === null) - (y === null) || a.id.localeCompare(b.id)
    const difference = typeof x === 'string' ? x.localeCompare(y) : x - y
    return difference * direction || a.id.localeCompare(b.id)
  })
}

function cell(c, m) {
  const text = c.text(m)
  const color = text === 'free' ? C.free : text === 'varies' ? C.varies : text === '-' ? DIM : c.color
  return paint(color, text.padStart(c.width))
}

// The maker's part of the id is colored, so that models group visually.
function label(m) {
  const slash = m.id.indexOf('/')
  return paint(C.maker, m.id.slice(0, slash + 1)) + m.id.slice(slash + 1) + (m.fresh ? paint(C.varies, ' *') : '')
}

// The full id comes last, after a tab, so fzf can hand it back.
const lines = (models, state) => ordered(models.filter(m => m.provider === state.provider), state)
  .map(m => [...shownColumns(state.provider).slice(0, -1).map(c => cell(c, m)), label(m)].join('  ') + `\t${m.ref}`)

// Column titles, with an arrow on the sorted one.
function titles({ provider, sort, reverse }) {
  return shownColumns(provider).map(c => {
    const arrow = c.sort !== sort ? '' : (reverse ? -c.first : c.first) === 1 ? '▲' : '▼'
    const text = c.width ? (c.title + arrow).padStart(c.width) : c.title + arrow
    return paint(c.sort === sort ? `${BOLD};4;${c.color}` : `${BOLD};${c.color}`, text)
  }).join('  ')
}

const tabLabel = name => ` ${providers[name]} `

function head(state) {
  const tabs = Object.keys(providers).filter(name => !state.only || name === state.only)
    .map(name => paint(name === state.provider ? `${BOLD};7;${C.tab}` : DIM, tabLabel(name))).join(' ')
  const keys = shownColumns(state.provider).map(c => `${c.key.slice(4)} ${c.sort}`).join(' · ')
  return [state.only ? tabs : `${tabs}  ${paint(DIM, 'tab: switch')}`, paint(DIM, `sort: alt + ${keys}`), titles(state)].join('\n')
}

const sorted = (state, sort) => ({ ...state, sort, reverse: state.sort === sort && !state.reverse })
const switched = state => (state.only ? state : { ...state, provider: state.provider === 'phala' ? 'openrouter' : 'phala' })

// A click on a tab (first header line) or on a column title (third).
function clicked(state, line, at) {
  if (line === 1 && !state.only) {
    let start = 0
    for (const name of Object.keys(providers)) {
      const end = start + tabLabel(name).length
      if (at > start && at <= end) return { ...state, provider: name }
      start = end + 1
    }
  }
  if (line === 3) {
    let start = 0
    for (const c of shownColumns(state.provider)) {
      const end = start + (c.width || Infinity)
      // The two spaces before a title count as part of it.
      if (at <= end) return sorted(state, c.sort)
      start = end + 2
    }
  }
  return state
}

// fzf 0.60 only wraps by character, marking each break, so the preview is wrapped here between words.
// Color codes take no room on screen. A single word longer than the pane is still left to fzf.
function wrap(text, width) {
  const visible = part => part.replace(/\x1b\[[0-9;]*m/g, '').length
  return text.split('\n').map(line => {
    let out = ''
    let used = 0
    for (const [i, word] of line.split(' ').entries()) {
      const fits = used + 1 + visible(word) <= width
      out += i === 0 ? word : (fits ? ' ' : '\n') + word
      used = i && fits ? used + 1 + visible(word) : visible(word)
    }
    return out
  }).join('\n')
}

function details(m) {
  const inputs = (m.architecture ?? m).input_modalities
  const scores = Object.entries(m.benchmarks?.artificial_analysis ?? {})
    .filter(([name, score]) => score !== null && /intelligence|coding|agentic/.test(name))
    .map(([name, score]) => `${name.replace('_index', '')} ${score}`)
  const field = (name, value) => value && `${paint(`${BOLD};${C.label}`, name.padEnd(13))}${value}`
  const price = (name, value, color) => `${name} ${paint(color, dollars(value))}`
  return [
    paint(`${BOLD};${C.title}`, m.name) + (m.fresh ? paint(C.varies, '  (* parrock --rebuild to use)') : ''),
    paint(DIM, m.ref),
    // The model's web page. OpenRouter's API shortens descriptions, so the rest is there.
    paint(`4;${C.link}`, `${pages[m.provider]}/${m.id}`),
    '',
    field('$/M tokens', [
      price('in', m.pricing.prompt, C.price_in),
      price('out', m.pricing.completion, C.price_out),
      price('cache read', m.pricing.input_cache_read, C.price_cache),
      price('cache write', m.pricing.input_cache_write, C.price_cache),
    ].join(', ')),
    field('Context', `${paint(C.context, size(m.context_length))}, max output ` +
      paint(C.context, size(m.max_output_length ?? m.top_provider?.max_completion_tokens))),
    field('Hosts', m.providers?.length && paint(C.hosts, hosts(m).join(', '))),
    field('Input', inputs.join(', ')),
    field('Reasoning', m.reasoning ? (m.reasoning.supported_efforts?.join(', ') ?? 'yes') : 'no'),
    field('Added', paint(C.added, date(m.created))),
    field('Knowledge', m.knowledge_cutoff && `up to ${m.knowledge_cutoff}`),
    field('Goes away', m.expiration_date && paint(C.varies, m.expiration_date)),
    field('Deprecated', m.deprecation_date && paint(C.varies, m.deprecation_date)),
    field('Quantization', m.quantization),
    field('Privacy', m.is_tee && paint(C.free, 'runs in a TEE')),
    field('Scores', scores.length && `${scores.join(', ')} (Artificial Analysis)`),
    '',
    m.description,
  ].filter(x => typeof x === 'string').join('\n')
}

async function main() {
  if (opt.help) return console.log(HELP)
  if (!column(opt.sort)) throw new Error(`--sort must be one of: ${columns.map(c => c.sort).join(', ')}`)
  const search = positionals.join(' ')
  if (opt.only && !Object.hasOwn(providers, opt.only))
    throw new Error(`--only must be one of: ${Object.keys(providers).join(', ')}`)
  const provider = opt.only ?? (opt.phala ? 'phala' : 'openrouter')
  let state = { provider, only: opt.only, sort: opt.sort, reverse: Boolean(opt.reverse) }

  // Inside the browser, fzf calls back into this script, which keeps the list and the view in 'dir'.
  const dir = process.env.PARROCK_MODELS_DIR
  if (dir) {
    const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'))
    state = read('state.json')
    const models = read('models.json')
    const save = next => writeFileSync(join(dir, 'state.json'), JSON.stringify(next))
    // fzf passes {n}, the highlighted line's place among those it was last given, so the model under
    // the highlight can be remembered per provider before the view changes.
    const highlighted = at => ordered(models.filter(m => m.provider === state.provider), state)[Number(at)]?.ref
    const keep = (next, at) =>
      save({ ...next, focus: { ...state.focus, [state.provider]: highlighted(at) } })
    // A switch away cannot record the highlight: with nothing matching the filter there is none, and
    // the switch must work anyway. Each provider keeps the highlight it had, so one comes back.
    if (opt.tab) return save(switched(state))
    if (opt.by) return keep(sorted(state, opt.by), positionals[0])
    if (opt.click)
      return keep(clicked(state, Number(process.env.FZF_CLICK_HEADER_LINE), Number(process.env.FZF_CLICK_HEADER_COLUMN)), positionals[0])
    if (opt.jump) {
      // After a reload, put the highlight back on the remembered model, at its place in the order
      // the current filter leaves. Filtering again, exactly as fzf shows it, takes another fzf over
      // the same rows: --nth keeps the search to the visible text, like the browser's own
      // --with-nth. 'first' is the fallback: no remembered model, or another provider's, as right
      // after a switch between tabs.
      const wanted = state.focus?.[state.provider]
      const visible = wanted && spawnSync('fzf',
        ['--exact', '--ansi', '--no-sort', '--delimiter=\t', '--nth=1', `--filter=${process.env.FZF_QUERY ?? ''}`],
        { input: lines(models, state).join('\n'), encoding: 'utf8' }).stdout
      const at = visible?.split('\n').findIndex(line => line.endsWith(`\t${wanted}`))
      return console.log(at === undefined || at < 0 ? 'first' : `pos(${at + 1})`)
    }
    if (opt.head) return console.log(head(state))
    if (opt.rows) return console.log(lines(models, state).join('\n'))
    const shown = models.find(m => m.ref === opt.show)
    return console.log(shown ? wrap(details(shown), Number(process.env.FZF_PREVIEW_COLUMNS) || 80) : '')
  }

  const models = await fetchModels()
  if (opt.list) {
    colored &&= Boolean(process.stdout.isTTY)
    const wanted = models.filter(m => `${m.ref} ${m.name}`.toLowerCase().includes(search.toLowerCase()))
    return console.log([titles(state), ...lines(wanted, state).map(line => line.split('\t')[0])].join('\n'))
  }

  const temp = mkdtempSync(join(tmpdir(), 'models-'))
  writeFileSync(join(temp, 'models.json'), JSON.stringify(models))
  writeFileSync(join(temp, 'state.json'), JSON.stringify(state))
  const self = `'${process.execPath}' '${fileURLToPath(import.meta.url)}'`
  // After a key changes the view, redraw the rows and the header. The sorts and the clicks carry
  // {n}, fzf's place for the highlighted line, so its model is recorded; the switch cannot, so
  // that it works even when the filter leaves nothing to record. The jump lands on 'load', after
  // the reloaded rows arrive, where fzf can tell the filter as it stands by then, not as it stood
  // at the keypress, so the highlight survives even a filter typed while the redraw runs.
  const redraw = (change, n) =>
    `execute-silent(${self} ${change}${n ? ' {n}' : ''})+reload(${self} --rows)+transform-header(${self} --head)`
  const fzf = spawnSync('fzf', [
    '--ansi', '--exact', '--no-sort', '--no-hscroll', '--layout=reverse', '--delimiter=\t', '--with-nth=1',
    '--track', `--query=${search}`, `--header=${head(state)}`, '--prompt=search: ',
    `--preview=${self} --show {2}`, '--preview-window=down,45%,wrap',
    `--color=${['prompt', 'pointer', 'info', 'border', 'spinner'].map(n => `${n}:${fzfColor(n)}`).join(',')},` +
      `hl:${fzfColor('match')},hl+:${fzfColor('match')}${colored ? '' : ',bw'}`,
    `--bind=tab,shift-tab:${redraw('--tab')}`,
    ...columns.map(c => `--bind=${c.key}:${redraw(`--by ${c.sort}`, true)}`),
    `--bind=click-header:${redraw('--click', true)}`,
    `--bind=load:transform(${self} --jump)`,
  ], {
    input: lines(models, state).join('\n'),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, SHELL: '/bin/sh', PARROCK_MODELS_DIR: temp },
  })
  rmSync(temp, { recursive: true, force: true })
  if (fzf.error) throw new Error(`cannot run fzf (${fzf.error.message}); try 'models --list'`)
  // With --with-nth, fzf still prints the whole line.
  const picked = fzf.stdout.trim().split('\t')[1]
  if (picked) console.log(picked)
}

main().catch(error => {
  console.error(`models: ${error.message}`)
  process.exit(1)
})
