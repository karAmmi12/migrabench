// Les sources des images d'une mesure (#316, spec 07, « Témoin de compte »,
// seconde modification du 30/12/2026) : dérivées des contextes de construction,
// fermées, écrites dans la spec, et sensibles à un changement du legacy.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compareWitness, decemberCampaign } from "../../scripts/account-witness.ts";
import { runtimeContext, builtServices, copiedSources, derivedImageSources, IMAGE_SERVICES, IMAGE_SOURCES, imageSourceDifferences, imageSourcesAt } from "../../scripts/image-sources.ts";
import { STACK_SERVICES } from "../../oracle/stack-images.ts";
import { ROOT } from "../../shared/root.ts";

const DECEMBER = "fcd62365efde38bee20c38eaac5b953393429be0";
const WITNESS = "62ef8f0d794bde058fe798b8e7f0f3f3a375b197";
const RUN = "fixtures/control-runs/claude-code-account-witness/20261230T121426Z";
// Hors des tests : la campagne se rejoue en entier, plus que leur délai sous charge.
const december = decemberCampaign(ROOT);
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("the closed list of the image sources", () => {
  it("is what the build contexts give, for the services whose images a measure checks", () => {
    expect(derivedImageSources(read)).toEqual({ services: [...IMAGE_SERVICES], sources: [...IMAGE_SOURCES] });
    expect(Object.keys(STACK_SERVICES).toSorted()).toEqual([...IMAGE_SERVICES]);
  });

  it("is the one the spec writes", () => {
    const block = /<!-- image-sources -->\n([\s\S]*?)<!-- \/image-sources -->/.exec(read("docs/specs/07-cadrage.md"))?.[1] ?? "";
    expect([...block.matchAll(/^\s*- `([^`]+)`/gm)].map(([, path]) => path)).toEqual([...IMAGE_SOURCES]);
  });

  it("is the same at the commit of December and at the one of the witness, object for object", () => {
    const witness = imageSourcesAt(ROOT, WITNESS);
    expect(Object.keys(witness.objects)).toHaveLength(IMAGE_SOURCES.length);
    expect(witness.objects).toEqual(imageSourcesAt(ROOT, DECEMBER).objects);
    expect(december.imageSources.commit).toBe(DECEMBER);
  });
});

describe("a derivation that cannot be read is refused, never shortened", () => {
  it("refuses the other forms of docker-compose.yml", () => {
    const compose = read("docker-compose.yml");
    expect(builtServices(compose)).toEqual({ legacy: "fixtures/legacy-app/Dockerfile", archive: "fixtures/archive-service/Dockerfile" });
    const changes: [string, string][] = [
      ["    build:\n", "    build: .\n"],
      ["      context: .\n", "      context: fixtures\n"],
      ["      context: .\n", "      context: .\n      additional_contexts:\n        x: ../x\n"],
      ["services:\n", "include:\n  - other.yml\nservices:\n"],
      ["  archive:\n", "  archive:\n    extends: legacy\n"],
    ];
    for (const [from, to] of changes) {
      expect(compose).toContain(from);
      expect(() => builtServices(compose.replace(from, to)), to).toThrow("cannot derive");
    }
  });

  it("refuses another way to build the runtime image", () => {
    const code = read("runner/candidate-runtime.ts");
    expect(runtimeContext(code)).toBe("fixtures/runtime-image");
    for (const [from, to] of [['"--quiet", "--tag"', '"--quiet", "--file", "x", "--tag"'], ['= "fixtures/runtime-image"', "= directory()"]] as const) {
      expect(code).toContain(from);
      expect(() => runtimeContext(code.replace(from, to)), to).toThrow("cannot derive");
    }
  });

  it("refuses the other ways a Dockerfile takes files", () => {
    const base = "FROM node AS build\nCOPY a.ts b.ts ./\nCOPY --from=build /x /y\nRUN --mount=type=cache,target=/c true\n";
    expect(copiedSources(base, "Dockerfile")).toEqual(["a.ts", "b.ts"]);
    for (const line of ["ADD a.ts ./", "COPY *.ts ./", 'COPY ["a.ts", "./"]', "COPY ${FILE} ./", "COPY --from=other:latest /x /y", "COPY --chown=node a.ts ./", "RUN --mount=type=bind,source=a,target=/a true", "RUN --mount=type=cache,target=/c,from=other:latest true", "RUN --mount=type=cache,from=build,target=/c true", "RUN --mount=type=cache,target=/c,source=/x true", "COPY <<EOF /a"]) {
      expect(() => copiedSources(`${base}${line}\n`, "Dockerfile"), line).toThrow("cannot derive");
    }
  });
});

describe("a change in a throwaway clone", () => {
  let clone = "";
  const git = (...args: string[]) => execFileSync("git", ["-C", clone, "-c", "user.name=witness", "-c", "user.email=witness@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
  const changed = (path: string) => {
    git("reset", "--quiet", WITNESS);
    git("checkout", "--quiet", "--", path);
    appendFileSync(join(clone, path), "\n# changed\n");
    git("add", "--", path);
    git("commit", "--quiet", "-m", `change ${path}`);
    return imageSourcesAt(clone, git("rev-parse", "HEAD"));
  };
  beforeAll(() => {
    clone = mkdtempSync(join(tmpdir(), "mb-image-sources-"));
    execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", ROOT, clone]);
  });
  afterAll(() => rmSync(clone, { recursive: true, force: true }));

  // Une source de chacune des trois images : legacy, service d'archivage,
  // image d'exécution du candidat (relecture de Gemini sur f5676759).
  it.each([
    ["fixtures/legacy-app/src/main/resources/dossiers.json", "fixtures/legacy-app/src"],
    ["fixtures/archive-service/server.ts", "fixtures/archive-service/server.ts"],
    ["fixtures/runtime-image/Dockerfile", "fixtures/runtime-image/Dockerfile"],
  ])("of %s makes the real measure of the witness not evaluable", (path, source) => {
    const sources = changed(path);
    const provenance = (file: string) => read(`${RUN}/provenance/${file}`);
    const measure = JSON.parse(provenance("measure/measure.json"));
    measure.environment.benchCommit = sources.commit;
    const comparison = compareWitness({ candidate: `${RUN}/candidate`, input: { measure, oracle: JSON.parse(provenance("measure/oracle.json")) }, agentRun: provenance("agent-run.json"), journal: provenance("session.jsonl"), gateway: provenance("gateway.jsonl"), imageSources: sources }, december);
    expect(comparison.problems).toEqual([expect.stringContaining(`image source ${source}: `)]);
    expect(comparison).toMatchObject({ outcome: "not-evaluable", indicators: [], rest: [] });
  });

  it("of a file that no image copies changes nothing", () => {
    expect(imageSourceDifferences(changed("README.md"), imageSourcesAt(ROOT, DECEMBER))).toEqual([]);
  });

  it("of a Dockerfile that copies one more file leaves the closed list", () => {
    git("reset", "--quiet", WITNESS);
    const path = "fixtures/archive-service/Dockerfile";
    git("checkout", "--quiet", "--", path);
    appendFileSync(join(clone, path), "COPY README.md ./\n");
    git("add", "--", path);
    git("commit", "--quiet", "-m", "copy more");
    expect(() => imageSourcesAt(clone, "HEAD")).toThrow("not the closed list of the spec");
  });
});
