# Image de Codex CLI pour `migrabench agent-run` (spec de l'étape 6, ADR 0012 ;
# #236). Codex installé par npm à une version fixe ; configuration vierge,
# propre au conteneur, qui ne porte que config.toml. L'utilisateur est `node`.
#
# config.toml (sans commentaire : l'agent le lit) coupe la télémétrie, la
# recherche web et la mise à jour (revue de conception de #236, A4 ;
# https://learn.chatgpt.com/docs/config-file/config-reference.md). La
# passerelle du banc bloquerait ces appels de toute façon : sur la sonde du
# 04/12, Codex 0.174.0 tente encore `github.com:443` au démarrage.
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

# curl et getent servent à la sonde d'isolement.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git \
  && rm -rf /var/lib/apt/lists/*

ENV NPM_CONFIG_PREFIX=/home/node/.npm-global \
    PATH=/home/node/.npm-global/bin:$PATH \
    CODEX_HOME=/home/node/.codex

USER node
RUN npm install -g @openai/codex@0.174.0 && mkdir -p /home/node/.codex
COPY --chown=node:node config.toml /home/node/.codex/config.toml

WORKDIR /work
