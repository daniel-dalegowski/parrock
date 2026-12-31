#!/bin/bash
# Exercise startup in disposable homes without running Podman.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
echo '{}' > "$tmp/plain-settings.json"
if [[ $# == 1 ]]; then
    ln -s "$1" "$tmp/superpowers"
else
    mkdir -p "$tmp/superpowers/skills/using-superpowers"
    touch "$tmp/superpowers/skills/using-superpowers/SKILL.md"
fi
for workflow in none superpowers; do
    for ponytail in true false; do
        export HOME="$tmp/$workflow-$ponytail"
        c=$HOME/.claude
        mkdir -p "$c/plugins"
        cp container-claude.md "$c/CLAUDE.md"
        # Simulate a build context from the read-only Nix store.
        chmod 0444 "$c/CLAUDE.md"
        echo ponytail > "$c/settings.json"
        touch "$c/ponytail-statusline.sh" "$c/.ponytail-band"
        PARROCK_WORKFLOW=$workflow PARROCK_PONYTAIL=$ponytail bash container-workflow "$tmp"
        [[ -w $c/CLAUDE.md ]]
        grep -q 'Container environment' "$c/CLAUDE.md"
        [[ ! -e $c/agents ]]
        if grep -q Escalation "$c/CLAUDE.md"; then exit 1; fi
        for dir in "$c/skills" "$HOME/.agents/skills"; do
            if [[ $workflow == superpowers ]]; then
                [[ -f $dir/using-superpowers/SKILL.md ]]
            else
                [[ ! -e $dir ]]
            fi
        done
        if $ponytail; then
            [[ -d $c/plugins && -f $c/ponytail-statusline.sh ]]
            grep -q ponytail "$c/settings.json"
        else
            [[ ! -e $c/plugins && ! -e $c/ponytail-statusline.sh && ! -e $c/.ponytail-band ]]
            cmp "$tmp/plain-settings.json" "$c/settings.json"
        fi
    done
done
echo ok
