#!/usr/bin/env bash
# Alerte d'un workflow planifié : ouvre l'issue de titre $1 avec le texte $2, ou la commente si elle est déjà ouverte.
# GH_TOKEN (issues: write) et GH_REPO dans l'environnement.
set -euo pipefail

# Un `gh issue list` en échec arrête le script au lieu de créer un doublon.
n="$(gh issue list --state open --search "in:title \"$1\"" --json number,title --jq "map(select(.title == \"$1\")) | .[0].number // empty")"
if [[ -n "$n" ]]; then gh issue comment "$n" --body "$2"; else gh issue create --title "$1" --body "$2"; fi
