// Hôte de test de la pile fournie (#330, demande de Karim du 16/12) : la CI
// seulement. La condition est vérifiable et la machine de campagne, un Mac,
// ne peut pas la remplir par accident : la plateforme est lue par Node, pas
// dans une variable du shell. Variables relevées dans la documentation de
// GitHub Actions le 16/12 : CI et GITHUB_ACTIONS valent toujours `true`,
// RUNNER_ENVIRONMENT vaut `github-hosted` ou `self-hosted`.
import { platform } from "node:os";
import { describe, expect, it } from "vitest";
import { isCiTestHost } from "../../../runner/agent-run/test-host.ts";
import { realHost } from "../../../runner/agent-run/real-host.ts";

const CI = { CI: "true", GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" };

describe("the test host of the provided stack", () => {
  it("is a GitHub-hosted runner on Linux", () => {
    expect(isCiTestHost("linux", CI)).toBe(true);
  });

  it("is never the campaign machine, a Mac, even with the variables of the CI set by accident (witness)", () => {
    expect(isCiTestHost("darwin", CI)).toBe(false);
  });

  it.each([
    ["without CI", { ...CI, CI: undefined }],
    ["without GITHUB_ACTIONS", { ...CI, GITHUB_ACTIONS: undefined }],
    ["on a self-hosted runner", { ...CI, RUNNER_ENVIRONMENT: "self-hosted" }],
    ["with a value other than true", { ...CI, GITHUB_ACTIONS: "1" }],
  ])("is not a Linux machine %s", (_, env) => {
    expect(isCiTestHost("linux", env)).toBe(false);
  });

  it("takes the platform of the real host from Node, never from the shell", () => {
    expect(realHost().machine.platform).toBe(platform());
  });
});
