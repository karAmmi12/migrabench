# La passerelle du banc (#236, runner/agents/gateway/gateway.ts) : seul chemin
# du conteneur de l'agent vers l'extérieur. Aucune dépendance : le fichier seul.
# Construite avec l'image de l'adaptateur, par
# `npm run migrabench -- agent-run --build <outil>`.
FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
COPY gateway.ts /gateway/gateway.ts
USER node
CMD ["node", "/gateway/gateway.ts"]
