#!/usr/bin/env node
// Faux Chromium du test de la passerelle CDP (#169) : il parle le protocole de
// `--remote-debugging-pipe` (messages JSON terminés par un octet nul, lus sur
// le descripteur 3, écrits sur le 4) et répond à chaque commande par son `id`
// et sa méthode. Il ignore les options de Chromium.
import { createReadStream, createWriteStream } from "node:fs";

const output = createWriteStream(null, { fd: 4 });
let buffered = "";
createReadStream(null, { fd: 3 }).on("data", (chunk) => {
  buffered += chunk.toString("utf8");
  let end;
  while ((end = buffered.indexOf("\0")) !== -1) {
    const { id, method } = JSON.parse(buffered.slice(0, end));
    buffered = buffered.slice(end + 1);
    output.write(`${JSON.stringify({ id, result: { method, product: "FakeChromium/1.0" } })}\0`);
  }
});
