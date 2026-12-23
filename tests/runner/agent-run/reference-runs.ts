// Les cinq runs sans cadrage de Claude Code sur l'hôte factice, d'où la sonde
// de #324 et l'agent auteur de #313 lisent leurs conditions. Copies des vrais
// relevés, où ce que l'hôte factice fixe autrement est remplacé : l'image.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { cited, sha256 } from "../../../shared/digest.ts";
import { configuration, type FakeHost } from "./fake-host.ts";

export const IMAGE = { present: true, id: "sha256:image-of-the-test", dockerfileDigest: cited(sha256("FROM node\n")) };
const RUNS = [1, 2, 3, 4, 5].map((rank) => `candidates/claude-code-without-framing/run-0${rank}`);

export function writeReferenceRuns(host: FakeHost, change: (record: any, rank: number) => void = () => undefined): void {
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(host.root, path)), { recursive: true });
    writeFileSync(join(host.root, path), content);
  };
  write("results/configurations/claude-code-without-framing.json", JSON.stringify(configuration({ model: "claude-sonnet-5-5", effort: "high", annexModels: [], access: { mode: "subscription", offer: "Claude Pro" }, runs: RUNS })));
  RUNS.forEach((run, rank) => {
    const record = JSON.parse(readFileSync(`${run}/provenance/agent-run.json`, "utf8"));
    record.image = { ...record.image, id: IMAGE.id, dockerfileDigest: IMAGE.dockerfileDigest };
    change(record, rank);
    write(`${run}/provenance/agent-run.json`, JSON.stringify(record));
    write(`${run}/provenance/gateway.jsonl`, readFileSync(`${run}/provenance/gateway.jsonl`, "utf8"));
  });
}
