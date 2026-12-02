// Garde du projet `pure` (#209) : un test qui n'est pas dans STACK_TESTS
// (tests/stack-scope.ts) ne lance pas Docker et ne joint pas la pile. `npm
// test` ne prend ni le verrou du banc ni ne reconstruit la pile pour lui :
// un test qui s'en servirait quand même tournerait sans l'une ni l'autre.
//
// Deux chemins, un échec à la fin du test même si l'erreur est avalée :
// - `docker` : un faux `docker`, en tête du PATH, note l'appel et échoue ;
// - la pile : toute connexion TCP vers un port publié par docker-compose.yml.
// Limite : un `docker` appelé par un chemin absolu, et une connexion qui ne
// passe pas par `net.Socket`, ne sont pas vus. Un test qui remplace lui-même
// le PATH (faux `docker` à lui) n'est pas concerné : il ne lance pas Docker.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, afterEach } from "vitest";
import { STACK_PORTS } from "./stack-scope.ts";

const dir = mkdtempSync(join(tmpdir(), "mb-pure-guard-"));
const log = join(dir, "violations.log");
writeFileSync(log, "");
writeFileSync(
  join(dir, "docker"),
  `#!/bin/sh
echo "docker $*" >> "${log}"
echo "pure test: Docker is not available outside STACK_TESTS (tests/stack-scope.ts)" >&2
exit 97
`,
);
chmodSync(join(dir, "docker"), 0o755);
process.env.PATH = `${dir}${delimiter}${process.env.PATH ?? ""}`;

const violations: string[] = [];
const connect = Socket.prototype.connect;
Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
  // net.connect() passe ses arguments normalisés : [options, rappel].
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const port = typeof first === "object" && first !== null ? (first as { port?: unknown }).port : first;
  if (typeof port === "number" || typeof port === "string") {
    if (STACK_PORTS.includes(Number(port))) {
      const message = `connection to the stack, port ${port}`;
      violations.push(message);
      throw new Error(`pure test: ${message}, outside STACK_TESTS (tests/stack-scope.ts)`);
    }
  }
  return (connect as (...a: unknown[]) => Socket).apply(this, args);
} as typeof Socket.prototype.connect;

afterEach(() => {
  const seen = [...violations.splice(0), ...readFileSync(log, "utf8").split("\n").filter(Boolean)];
  writeFileSync(log, "");
  if (seen.length > 0) throw new Error(`A test outside STACK_TESTS reached the real stack: ${seen.join("; ")}`);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));
