#!/usr/bin/env bash
# Dépôt Maven d'une construction du legacy, gardé en CI d'une exécution à
# l'autre. Le Dockerfile monte ce dépôt en cache de BuildKit (id ci-dessous) ;
# ce script le verse dans ce cache ou l'en extrait, par une construction
# jetable sur la même image Maven.
#
#   scripts/maven-cache.sh import <dossier> [pile]  verse <dossier> dans le cache
#   scripts/maven-cache.sh export <dossier> [pile]  copie le cache dans <dossier>
#
# <pile> : `measure` (par défaut), le legacy de la pile de mesure (#149), ou
# `provided-stack`, celui de la pile fournie (#332). Deux caches, jamais
# partagés (#311).
#
# MB_MAVEN_DOCKERFILE remplace le Dockerfile lu, pour les tests de ses gardes.
set -euo pipefail

usage() {
  echo "usage: $0 import|export <directory> [measure|provided-stack]" >&2
  exit 2
}
[ $# -eq 2 ] || [ $# -eq 3 ] || usage
mode=$1
dir=$2
root="$(dirname "$0")/.."
case "${3:-measure}" in
  measure)
    cache_id=migrabench-maven-repository
    dockerfile="$root/fixtures/legacy-app/Dockerfile"
    ;;
  provided-stack)
    cache_id=provided-stack-maven
    dockerfile="$root/runner/provided-stack/files/application.Dockerfile"
    ;;
  *)
    usage
    ;;
esac
dockerfile="${MB_MAVEN_DOCKERFILE:-$dockerfile}"

# Image Maven du stage de build de ce Dockerfile, celle de la construction.
image="$(sed -n 's/^FROM \(maven:[^ ]*\) AS build$/\1/p' "$dockerfile")"
if [ -z "$image" ]; then
  echo "No 'FROM maven:… AS build' stage in $dockerfile" >&2
  exit 1
fi
grep -q "id=$cache_id," "$dockerfile" || {
  echo "$dockerfile does not mount the cache $cache_id" >&2
  exit 1
}
mount="type=cache,id=$cache_id,target=/cache,sharing=locked"
# Jamais --no-cache : BuildKit monterait alors un cache vide à la place de
# celui-ci. Une valeur unique force la copie à chaque appel.
cache_bust="$$-$RANDOM-$(date +%s)"

case "$mode" in
  import)
    [ -d "$dir" ] || { echo "No directory $dir" >&2; exit 1; }
    # Le dossier est le contexte : monté en lecture, copié dans le cache.
    docker buildx build --build-arg "CACHE_BUST=$cache_bust" --output type=cacheonly -f - "$dir" <<DOCKERFILE
FROM $image
ARG CACHE_BUST
RUN --mount=$mount --mount=type=bind,target=/seed cp -a /seed/. /cache/
DOCKERFILE
    ;;
  export)
    mkdir -p "$dir"
    context="$(mktemp -d)"
    trap 'rm -rf "$context"' EXIT
    docker buildx build --build-arg "CACHE_BUST=$cache_bust" --output "type=local,dest=$dir" -f - "$context" <<DOCKERFILE
FROM $image AS copy
ARG CACHE_BUST
RUN --mount=$mount mkdir /export && cp -a /cache/. /export/
FROM scratch
COPY --from=copy /export /
DOCKERFILE
    ;;
  *)
    usage
    ;;
esac
