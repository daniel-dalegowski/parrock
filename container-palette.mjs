// Run at image build: turns palette.json (plus the user's override, if any) into the files the
// launcher, shell, tmux, models browser and opencode read. Usage: PARROCK_PALETTE=<base64 override>
// node container-palette.mjs PALETTE OUTDIR
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const BASE = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
export const ANSI = [...BASE, ...BASE.map(name => `bright_${name}`)]

const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const rgbToHex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
// n colors evenly spaced from 'from' to 'to' (both ends included), for things like the banner logo
// that want a few hand-picked palette colors to shade into each other instead of a flat color.
export const gradient = (from, to, n) => {
  const a = hexToRgb(from), b = hexToRgb(to)
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1)
    return rgbToHex(a.map((c, j) => c + (b[j] - c) * t))
  })
}

const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x)
export const merge = (base, over) => (isObject(base) && isObject(over)
  ? Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(over)])]
    .map(k => [k, k in over ? merge(base[k], over[k]) : base[k]]))
  : over)

// A color is '#rrggbb', 'terminal.NAME', 'ansi.NAME', or the name of a role or a color.
export function resolve(palette, ref, seen = []) {
  if (typeof ref !== 'string') throw new Error(`not a color: ${JSON.stringify(ref)}`)
  if (/^#[0-9a-f]{6}$/i.test(ref)) return ref.toLowerCase()
  if (seen.includes(ref)) throw new Error(`color refers to itself: ${[...seen, ref].join(' -> ')}`)
  const [head, name] = ref.split('.')
  const table = name && head === 'terminal' ? palette.terminal
    : name && head === 'ansi' ? palette.terminal?.ansi
      : Object.hasOwn(palette.roles ?? {}, ref) ? palette.roles : palette.colors
  const next = table?.[name ?? ref]
  if (next === undefined) throw new Error(`unknown color '${ref}'`)
  return resolve(palette, next, [...seen, ref])
}

export function build(palette) {
  const color = ref => resolve(palette, ref)
  const tokens = name => Object.fromEntries(Object.entries(palette.components[name].tokens)
    .map(([k, v]) => {
      try {
        return [k, color(v)]
      } catch (error) {
        throw new Error(`${name}.${k}: ${error.message}`)
      }
    }))
  const t = palette.terminal
  const terminal = Object.fromEntries(['background', 'foreground', 'cursor', 'selection'].map(k => [k, color(t[k])]))
  const ansi = ANSI.map(name => color(t.ansi[name]))
  const [bannerTokens, shell, models, tmux, opencode] = ['banner', 'shell', 'models', 'tmux', 'opencode'].map(tokens)
  const logoColors = gradient(...palette.components.banner.gradient.map(color), 6)
  const banner = { ...bannerTokens, ...Object.fromEntries(logoColors.map((hex, i) => [`logo_${i + 1}`, hex])) }

  // Read by the 'parrock' launcher on the host, which accepts nothing but these two line shapes.
  const host = [
    `apply=${t.apply === false ? 0 : 1}`,
    ...Object.entries(terminal).map(([k, v]) => `${k}=${v}`),
    ...ansi.map((v, i) => `ansi${i}=${v}`),
    ...Object.entries(banner).map(([k, v]) => `${k}=${v}`),
  ]

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const cube = hex => {
    const [r, g, b] = rgb(hex).map(v => (v < 48 ? 0 : v < 115 ? 1 : Math.floor((v - 35) / 40)))
    return 16 + 36 * r + 6 * g + b
  }
  const osc = body => `\\e]${body}\\e\\\\`
  const apply = [
    ...ansi.map((v, i) => osc(`4;${i};${v}`)),
    osc(`10;${terminal.foreground}`), osc(`11;${terminal.background}`),
    osc(`12;${terminal.cursor}`), osc(`17;${terminal.selection}`),
  ].join('')
  const sgr = hex => `if [[ \${COLORTERM:-} == @(truecolor|24bit) ]]; then echo '38;2;${rgb(hex).join(';')}'; else echo '38;5;${cube(hex)}'; fi`
  const shellScript = `# Generated from palette.json; sourced by the sandbox user's .bashrc.
__parrock_user() { ${sgr(shell.prompt_user)}; }
__parrock_path() { ${sgr(shell.prompt_path)}; }
PS1='\\[\\e]0;\\u@\\h: \\w\\a\\]\\[\\e[1;'"$(__parrock_user)"'m\\]\\u@\\h\\[\\e[0m\\]:\\[\\e[1;'"$(__parrock_path)"'m\\]\\w\\[\\e[0m\\]\\$ '
unset -f __parrock_user __parrock_path
export FZF_DEFAULT_OPTS="\${FZF_DEFAULT_OPTS:---color=16}"
# The launcher sets the terminal's colors and restores them. Set them again at each prompt, as
# 'reset' and some programs put the terminal back to its own.
if [[ \${PARROCK_TERM_COLORS:-} == 1 ]]; then
    __parrock_colors() { printf '${apply}'; }
    PROMPT_COMMAND="__parrock_colors\${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
fi
`

  const tmuxConf = [
    `set -g status-style "bg=${tmux.status_bg},fg=${tmux.status_fg}"`,
    `set -g window-status-current-style "bg=${tmux.window_current_bg},fg=${tmux.window_current_fg}"`,
    `set -g pane-border-style "fg=${tmux.pane_border}"`,
    `set -g pane-active-border-style "fg=${tmux.pane_border_active}"`,
    `set -g message-style "bg=${tmux.window_current_bg},fg=${tmux.window_current_fg}"`,
    // Without this tmux rounds the colors above to 256.
    `set -as terminal-features ",*:RGB"`,
  ]

  return {
    'host.theme': host.join('\n') + '\n',
    'shell.sh': shellScript,
    'tmux.conf': tmuxConf.join('\n') + '\n',
    'models.json': JSON.stringify(models, null, 2) + '\n',
    'opencode.json': JSON.stringify({ $schema: 'https://opencode.ai/theme.json', theme: opencode }, null, 2) + '\n',
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file, out] = process.argv.slice(2)
  try {
    const encoded = process.env.PARROCK_PALETTE
    const base = JSON.parse(readFileSync(file, 'utf8'))
    const palette = encoded ? merge(base, JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))) : base
    const files = build(palette)
    mkdirSync(out, { recursive: true })
    for (const [name, content] of Object.entries(files)) writeFileSync(`${out}/${name}`, content)
  } catch (error) {
    console.error(`palette: ${error.message}${process.env.PARROCK_PALETTE ? ' (check your ~/.config/parrock/palette.json)' : ''}`)
    process.exit(1)
  }
}
