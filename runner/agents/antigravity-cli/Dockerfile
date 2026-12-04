# Image d'Antigravity CLI pour `migrabench agent-run` (spec de l'étape 6, ADR
# 0012 ; revue de conception de #235, validée par Karim le 04/12). Même base
# que l'image de Claude Code (runner/agents/claude-code/Dockerfile).
# Construite par `npm run migrabench -- agent-run --build antigravity-cli`,
# qui pose en label l'empreinte de ce fichier (A3 de #234).
#
# Version fixe (A1) : l'outil ne s'installe que par un script, qui prend la
# dernière version d'un manifeste (https://antigravity.google/cli/install.sh,
# lu le 04/12). L'image refait ses étapes à une version donnée : l'URL
# versionnée et le sha512 des manifestes `linux_arm64` et `linux_amd64`
# relevés le 04/12 (version 1.5.24), l'archive vérifiée, le binaire
# `antigravity` copié sous le nom `agy`.
#
# Le binaire est à root, dans un dossier non inscriptible par `node` : un
# `agy update` lancé par l'agent ne peut pas changer l'outil en cours de run.
# La mise à jour automatique est en plus coupée (page `docs/cli/troubleshooting`
# : « Set the AGY_CLI_DISABLE_AUTO_UPDATE environment variable to true »).
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

ARG TARGETARCH
ARG AGY_VERSION=1.5.24-5270640559783936

# curl et getent servent aussi à la sonde d'isolement (ports de l'hôte).
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git \
  && rm -rf /var/lib/apt/lists/*

RUN set -eu; \
  case "$TARGETARCH" in \
    arm64) path=linux-arm/cli_linux_arm64.tar.gz; sha512=5349ccec3d7bafc36cbdd06237a190717c24df57288cbcc26636fec4b9d2f366ff7337cc1c64c50e028ad251de2a48e1b83baaa0682fba7921e5e3149936186c ;; \
    amd64) path=linux-x64/cli_linux_x64.tar.gz; sha512=00366289579d1e30e65a8b98ffff59ede938f3c2faf0b216701e2c78f0e9b71406026a93fced86aec98746e52f4c509cf7f5a2a96831d0441de1f34da1e20fe4 ;; \
    *) echo "No Antigravity CLI build for $TARGETARCH" >&2; exit 1 ;; \
  esac; \
  curl -fsSL -o /tmp/agy.tar.gz "https://storage.googleapis.com/antigravity-public/antigravity-cli/$AGY_VERSION/$path"; \
  echo "$sha512  /tmp/agy.tar.gz" | sha512sum -c -; \
  mkdir -p /opt/agy/bin; \
  tar -xzf /tmp/agy.tar.gz -C /opt/agy/bin antigravity; \
  mv /opt/agy/bin/antigravity /opt/agy/bin/agy; \
  chmod 0755 /opt/agy/bin/agy; \
  rm /tmp/agy.tar.gz

# Configuration de l'outil vierge, propre au conteneur : rien n'est monté sous
# `~/.gemini`, et chaque lancement part d'un conteneur neuf. Les réglages
# passent par `--settings` (A2), jamais par un fichier.
ENV PATH=/opt/agy/bin:$PATH \
    AGY_CLI_DISABLE_AUTO_UPDATE=true

USER node
WORKDIR /work
