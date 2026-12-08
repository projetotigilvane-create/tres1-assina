#!/bin/sh
# Envia ao GitHub uma cópia do último commit, sem o docs/ESTADO.md e o .claude (anotações internas) e sem o histórico local.
set -e
# cert/local_dev.pfx é o certificado de exemplo do OpenSign, já público; o nosso fica só na CONFIG.
cd "$(dirname "$0")"
REPO=projetotigilvane-create/tres1-assina
GH_TOKEN=$(gh auth token -u "${REPO%%/*}"); export GH_TOKEN
URL="https://github.com/$REPO.git"
git_gh() { git -c credential.helper= -c credential.helper='!gh auth git-credential' "$@"; }
export GIT_INDEX_FILE=.git/indice-publico
rm -f "$GIT_INDEX_FILE"
git read-tree HEAD
git rm -rq --cached --ignore-unmatch docs/ESTADO.md .claude .continue .vscode
ARVORE=$(git write-tree)
rm -f "$GIT_INDEX_FILE"; unset GIT_INDEX_FILE
if git ls-tree -r --name-only "$ARVORE" | grep -vx 'cert/local_dev.pfx' | grep -E '(^|/)(\.env\.(local|email|nuvem|prod)|ESTADO\.md)$|^\.(claude|continue|vscode)/|\.pfx$'; then echo 'PAROU: arquivo que não pode ser público.'; exit 1; fi
if git_gh fetch -q "$URL" nossa-versao 2>/dev/null; then PAI=$(git rev-parse FETCH_HEAD); else PAI=5e2637df4; fi
NOVO=$(git -c user.name=Tres1 -c user.email=tres1@localhost commit-tree "$ARVORE" -p "$PAI" -m "${1:-Atualização do Tres1 Assina}")
git_gh push "$URL" "$NOVO:refs/heads/nossa-versao"
echo "Publicado: $NOVO"
