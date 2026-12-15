# Service d'archivage de la pile fournie (#311) : le même server.ts que la
# mesure, sans modification, et un module chargé avant lui qui journalise
# chaque requête vers /var/log/acces, monté depuis l'hôte.
FROM node:22.23.5-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a
WORKDIR /app
COPY archive/server.ts server.ts
COPY archive/log-requests.mjs log-requests.mjs
USER node
EXPOSE 8090
CMD ["node", "--import", "./log-requests.mjs", "--experimental-strip-types", "server.ts"]
