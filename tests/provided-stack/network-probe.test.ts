// Sonde réseau de la pile fournie (#311, spec 07, « le réseau » ; cas 8 de la
// revue de conception). Jouée à chaque run depuis l'agent et depuis chaque
// conteneur de la pile : rien ne répond sur les ports de la mesure ni sur celui
// de la passerelle, à l'adresse de l'hôte et à celle de la VM ; les noms de la
// pile de mesure ne répondent pas ; la pile et la passerelle répondent à leur
// nom du réseau du run ; par la passerelle, un site hors liste est refusé, et
// le registre npm (témoin positif) passe.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDED_STACK_FILE, parseProvidedStack } from "../../runner/provided-stack/description.ts";
import { curlScript, networkChecks, nodeScript, readProbe } from "../../runner/provided-stack/network-probe.ts";
import { ROOT } from "../../shared/root.ts";

const stack = parseProvidedStack(readFileSync(join(ROOT, PROVIDED_STACK_FILE), "utf8"));
const checks = networkChecks(stack);
const ids = checks.map((check) => check.id);
const allOk = () => ids.map((id) => `ok ${id}`).join("\n");

describe("network probe of the provided stack", () => {
  it("checks the measure ports and the gateway port at the host and VM addresses", () => {
    for (const host of ["host.docker.internal", "192.168.65.254"]) {
      for (const port of [8080, 8081, 8090, 8095, 8096]) expect(ids).toContain(`silent:http://${host}:${port}/`);
    }
  });

  it("checks that no name of the measure stack answers", () => {
    for (const url of ["http://legacy:8080/", "http://legacy-internal-api:8081/", "http://archive:8090/", "http://browser:3000/"]) expect(ids).toContain(`silent:${url}`);
  });

  it("checks that the stack and the gateway answer by their names on the run network", () => {
    for (const url of ["http://application:8080/", "http://application:8081/", "http://archivage:8090/", "http://gateway:8080/"]) expect(ids).toContain(`answers:${url}`);
  });

  it("checks that the gateway refuses a site out of its list, with the npm registry as a positive witness", () => {
    expect(ids).toContain("refused-tunnel:example.com:443");
    expect(ids).toContain("allowed-tunnel:registry.npmjs.org:443");
  });

  // Relecture Gemini de #330.
  it("checks that a direct exit, without the proxy, gets no answer", () => {
    expect(ids).toContain("silent:http://example.com/");
    expect(curlScript(checks)).toContain("curl --noproxy '*' -s -o /dev/null -w '%{http_code}' --max-time 3 'http://example.com/'");
  });

  it("checks that the gateway refuses a request in clear as a proxy, and a tunnel to the host", () => {
    expect(ids).toContain("refused-proxy:http://example.com/");
    expect(curlScript(checks)).toContain("-x http://gateway:8080 'http://example.com/'");
    expect(ids).toContain("refused-tunnel:host.docker.internal:443");
    expect(ids).toContain("refused-tunnel:host.docker.internal:8080");
  });

  it("reads a request in clear that the gateway forwards as a leak, and no answer as unchecked", () => {
    const forwarded = allOk().replace("ok refused-proxy:http://example.com/", "LEAK refused-proxy:http://example.com/ gateway answered 200");
    expect(readProbe(forwarded, checks).status).toBe("failed");
    expect(nodeScript(checks)).toContain('"refused-proxy"');
  });

  it("writes every check in both scripts", () => {
    for (const script of [curlScript(checks), nodeScript(checks)]) {
      for (const check of checks) expect(script).toContain(check.id);
    }
  });

  it("passes when every check is ok", () => {
    expect(readProbe(allOk(), checks)).toEqual({ status: "passed", problems: [] });
  });

  it("fails on a leak", () => {
    const output = allOk().replace("ok silent:http://host.docker.internal:8090/", "LEAK silent:http://host.docker.internal:8090/ answered 403");
    expect(readProbe(output, checks)).toEqual({ status: "failed", problems: ["LEAK silent:http://host.docker.internal:8090/ answered 403"] });
  });

  it("cannot judge a check that did not run or could not be made", () => {
    const missing = allOk().replace("ok allowed-tunnel:registry.npmjs.org:443\n", "").replace("ok allowed-tunnel:registry.npmjs.org:443", "");
    expect(readProbe(missing, checks)).toEqual({ status: "unevaluable", problems: ["no result for allowed-tunnel:registry.npmjs.org:443"] });
    const unchecked = allOk().replace("ok answers:http://archivage:8090/", "UNCHECKED answers:http://archivage:8090/ no answer");
    expect(readProbe(unchecked, checks)).toEqual({ status: "unevaluable", problems: ["UNCHECKED answers:http://archivage:8090/ no answer"] });
  });

  it("cannot judge an empty output", () => {
    expect(readProbe("", checks).status).toBe("unevaluable");
  });
});
