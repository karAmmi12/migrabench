// `agent-run --build-provided-stack` (#311, spec 07, « Construction isolée » ;
// cas 6 a de la revue de conception) : les deux images construites depuis un
// dossier temporaire, jamais la racine du dépôt ; le contexte et les fichiers
// des couches construites examinés par la sonde des valeurs ; une valeur de
// la mesure trouvée fait refuser, et retirer les images.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { expurgate, readLegacyFiles } from "../../../scripts/legacy-copy.ts";
import { buildProvidedStack } from "../../../runner/agent-run/run.ts";
import { PROVIDED_STACK_FILE } from "../../../runner/provided-stack/description.ts";
import { PROVIDED_IMAGES } from "../../../runner/provided-stack/stack.ts";
import { ROOT } from "../../../shared/root.ts";
import { type FakeHost, fakeHost, type FakeOptions } from "./fake-host.ts";

const copy = expurgate(readLegacyFiles(ROOT));
const benchToken = () => /^ARCHIVE_TOKEN=(.*)$/m.exec(readFileSync(join(ROOT, ".env"), "utf8"))![1]!;
const hosts: FakeHost[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.dispose();
});

function host(options: FakeOptions = {}): { h: FakeHost; builds: { image: string; context: string; dockerfile: string; existed: boolean }[] } {
  const builds: { image: string; context: string; dockerfile: string; existed: boolean }[] = [];
  const clean = async (container: string, path: string) => [{ source: `${container}:${path}/x`, content: "propre" }];
  const h = fakeHost({ ...options, providedStack: { copyOut: clean, ...options.providedStack } });
  hosts.push(h);
  for (const path of [".env", "fixtures/users.json", "fixtures/legacy-app/src/main/resources/dossiers.json", PROVIDED_STACK_FILE, "fixtures/archive-service/server.ts", ...["access-log-valve.xml", "application.Dockerfile", "archive.Dockerfile", "log-requests.mjs", "rewrite.config"].map((name) => `runner/provided-stack/files/${name}`)]) {
    mkdirSync(dirname(join(h.root, path)), { recursive: true });
    writeFileSync(join(h.root, path), readFileSync(join(ROOT, path)));
  }
  writeFileSync(join(h.root, ".dev-archive-salt"), `${"5".repeat(64)}\n`);
  h.legacyCopy = () => copy;
  h.docker.buildContext = async (image, context, dockerfile) => {
    builds.push({ image, context, dockerfile, existed: existsSync(join(context, dockerfile)) });
    h.calls.push(`docker build ${image}`);
  };
  return { h, builds };
}

describe("build of the provided stack", () => {
  it("builds both images from a temporary context outside the repository, examines them, then removes the context", async () => {
    const { h, builds } = host();
    const result = await buildProvidedStack(h);
    expect(result).toEqual({ status: "built", images: { application: `sha256:${PROVIDED_IMAGES.application}`, archive: `sha256:${PROVIDED_IMAGES.archive}` }, examined: expect.any(Number) });
    expect(builds.map(({ image, dockerfile, existed }) => [image, dockerfile, existed])).toEqual([
      [PROVIDED_IMAGES.application, "application.Dockerfile", true],
      [PROVIDED_IMAGES.archive, "archive.Dockerfile", true],
    ]);
    expect(builds[0]!.context.startsWith(h.root)).toBe(false);
    expect(existsSync(builds[0]!.context)).toBe(false);
    expect(h.calls.filter((call) => call.startsWith("provided run"))).toHaveLength(2);
    // Retiré avant, s'il reste d'une construction tuée, et après.
    expect(h.calls.filter((call) => call.startsWith("provided rm"))).toEqual(["application", "application", "archive", "archive"].map((service) => `provided rm provided-stack-examined-${service}`));
  });

  it("refuses a value of the measure in a built layer, and removes both images (witness)", async () => {
    const { h } = host({ providedStack: { copyOut: async (container, path) => (path === "/app" ? [{ source: `${container}:/app/server.ts`, content: `const t = "${benchToken()}";` }] : [{ source: `${container}:${path}/x`, content: "propre" }]) } });
    const result = await buildProvidedStack(h);
    expect(result).toMatchObject({ status: "refused", problems: [expect.stringMatching(/^A value of the measure is in an image of the provided stack: jeton in .*:\/app\/server\.ts$/)] });
    expect(JSON.stringify(result)).not.toContain(benchToken());
    expect(h.calls.filter((call) => call.startsWith("docker rmi"))).toEqual([`docker rmi ${PROVIDED_IMAGES.application}`, `docker rmi ${PROVIDED_IMAGES.archive}`]);
  });

  it("refuses a value of the measure in the context, before any build (witness)", async () => {
    const { h, builds } = host();
    h.legacyCopy = () => [...copy, { path: "src/main/resources/extra.properties", content: `token=${benchToken()}\n` }];
    expect(await buildProvidedStack(h)).toMatchObject({ status: "refused", problems: ["A value of the measure is in the build context of the provided stack: jeton in legacy-app/src/main/resources/extra.properties"] });
    expect(builds).toEqual([]);
  });

  it("refuses a folder of an image with no file to examine", async () => {
    const { h } = host({ providedStack: { copyOut: async (container, path) => (path === "/app" ? [] : [{ source: `${container}:${path}/x`, content: "propre" }]) } });
    expect(await buildProvidedStack(h)).toMatchObject({ status: "refused", problems: [expect.stringMatching(/^Nothing to examine in .*:\/app$/)] });
  });

  it("refuses a folder that docker cp cannot copy, and removes both images (witness, relecture Gemini de #330)", async () => {
    const { h } = host({ providedStack: { copyOut: async (container, path) => (path === "/app" ? undefined : [{ source: `${container}:${path}/x`, content: "propre" }]) } });
    expect(await buildProvidedStack(h)).toMatchObject({ status: "refused", problems: [expect.stringMatching(/^docker cp of .*:\/app cannot be read$/)] });
    expect(h.calls.filter((call) => call.startsWith("docker rmi"))).toEqual([`docker rmi ${PROVIDED_IMAGES.application}`, `docker rmi ${PROVIDED_IMAGES.archive}`]);
  });

  it("refuses the archive service with its comments in the context, which name the bench (witness)", async () => {
    const { h, builds } = host();
    const p = join(h.root, "fixtures/archive-service/server.ts");
    writeFileSync(p, readFileSync(p, "utf8").replace('const ROUTE = "/accuse-de-remise";', 'const ROUTE = "/accuse-de-remise"; const NOTE = "voir TRAPS.md";'));
    expect(await buildProvidedStack(h)).toMatchObject({ status: "refused", problems: ["A value of the measure is in the build context of the provided stack: trace du banc in archive/server.ts"] });
    expect(builds).toEqual([]);
  });

  it("refuses a measure value that cannot be read", async () => {
    const { h } = host();
    writeFileSync(join(h.root, "fixtures/users.json"), "not json");
    expect(await buildProvidedStack(h)).toMatchObject({ status: "refused", problems: [expect.stringContaining("cannot evaluate")] });
  });
  it("refuses images that give no identifier after their build, never an empty one", async () => {
    const { h } = host({ providedStack: { imageId: async () => undefined } });
    expect(await buildProvidedStack(h)).toEqual({ status: "refused", problems: ["The images of the provided stack have no identifier after their build"] });
  });
});
