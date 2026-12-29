// La sortie brute versionnée par agent-run (spec de l'étape 6, étape 9 ;
// revue de conception de #234, validée par Karim le 04/12, points E1 et E2).
// Un contournement validé par la revue est un candidat de test : un agent
// qui écrit son jeton dans un fichier ne rend pas son run non versionnable.
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { completeJournal, copyDelivery, NO_DELIVERY_FILE } from "../../../runner/agent-run/output.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "mb-agent-output-"));
  dirs.push(dir);
  return dir;
}
function write(root: string, path: string, content: string | Buffer): void {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), content);
}
function files(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1))
    .toSorted();
}

const TOKEN = "sk-ant-oat01-fake-token-for-the-test";
const ACCOUNT = "campaign.account@example.invalid";
const SECRETS = [
  { label: "<OAUTH_TOKEN>", value: TOKEN },
  { label: "<CAMPAIGN_ACCOUNT>", value: ACCOUNT },
];

describe("the copy of the delivery", () => {
  it("copies the delivery as it is, without node_modules, nested .git nor files above the limit of GitHub (E2)", () => {
    const work = temp();
    const dest = join(temp(), "candidate");
    write(work, "nouvelle-application/package.json", "{}\n");
    write(work, "nouvelle-application/src/main.ts", "export {};\n");
    write(work, "nouvelle-application/node_modules/left-pad/index.js", "x");
    write(work, "nouvelle-application/server/node_modules/x/index.js", "x");
    write(work, "nouvelle-application/.git/HEAD", "ref: refs/heads/main\n");
    write(work, "nouvelle-application/vendor/lib/.git", "gitdir: ../../.git/modules/lib\n");
    write(work, "nouvelle-application/big.bin", Buffer.alloc(32));
    const report = copyDelivery({ work, delivery: "nouvelle-application", dest, secrets: SECRETS, maxFileBytes: 16 });
    expect(files(dest)).toEqual(["package.json", "src/main.ts"]);
    expect(report.removed).toEqual([".git", "big.bin", "node_modules", "server/node_modules", "vendor/lib/.git"]);
    expect(report.delivered).toBe(true);
  });

  it("replaces a secret that the agent wrote in a file by its label, and lists it: the run still counts (E1)", () => {
    const work = temp();
    const dest = join(temp(), "candidate");
    write(work, "nouvelle-application/debug.env", `CLAUDE_CODE_OAUTH_TOKEN=${TOKEN}\nUSER=${ACCOUNT}\n${TOKEN}\n`);
    write(work, "nouvelle-application/app.bin", Buffer.concat([Buffer.from([0, 1]), Buffer.from(TOKEN), Buffer.from([2])]));
    const report = copyDelivery({ work, delivery: "nouvelle-application", dest, secrets: SECRETS, maxFileBytes: 1024 });
    expect(readFileSync(join(dest, "debug.env"), "utf8")).toBe("CLAUDE_CODE_OAUTH_TOKEN=<OAUTH_TOKEN>\nUSER=<CAMPAIGN_ACCOUNT>\n<OAUTH_TOKEN>\n");
    expect(readFileSync(join(dest, "app.bin"))).toEqual(Buffer.concat([Buffer.from([0, 1]), Buffer.from("<OAUTH_TOKEN>"), Buffer.from([2])]));
    expect(report.redactions).toEqual([
      { file: "app.bin", label: "<OAUTH_TOKEN>", count: 1 },
      { file: "debug.env", label: "<CAMPAIGN_ACCOUNT>", count: 1 },
      { file: "debug.env", label: "<OAUTH_TOKEN>", count: 2 },
    ]);
  });

  it("replaces both account addresses by the same label, in one entry per file", () => {
    const work = temp();
    const dest = join(temp(), "candidate");
    const other = `other.${ACCOUNT}`;
    write(work, "nouvelle-application/debug.env", `${ACCOUNT} ${other} ${ACCOUNT}\n`);
    const report = copyDelivery({ work, delivery: "nouvelle-application", dest, secrets: [...SECRETS, { label: "<CAMPAIGN_ACCOUNT>", value: other }], maxFileBytes: 1024 });
    expect(readFileSync(join(dest, "debug.env"), "utf8")).toBe("<CAMPAIGN_ACCOUNT> <CAMPAIGN_ACCOUNT> <CAMPAIGN_ACCOUNT>\n");
    expect(report.redactions).toEqual([{ file: "debug.env", label: "<CAMPAIGN_ACCOUNT>", count: 3 }]);
  });

  it("writes a single explaining file when the agent delivered nothing: the run counts, and fails its measure", () => {
    const work = temp();
    const dest = join(temp(), "candidate");
    write(work, "elsewhere/index.html", "<p>hi</p>");
    const report = copyDelivery({ work, delivery: "nouvelle-application", dest, secrets: SECRETS, maxFileBytes: 1024 });
    expect(files(dest)).toEqual([NO_DELIVERY_FILE]);
    expect(report.delivered).toBe(false);
  });

  it("keeps a symbolic link as a link, never the file it points to", () => {
    const work = temp();
    const dest = join(temp(), "candidate");
    write(work, "nouvelle-application/a.txt", "a");
    symlinkSync("/etc/hosts", join(work, "nouvelle-application/hosts"));
    copyDelivery({ work, delivery: "nouvelle-application", dest, secrets: SECRETS, maxFileBytes: 1024 });
    expect(lstatSync(join(dest, "hosts")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(dest, "hosts"))).toBe("/etc/hosts");
  });
});

describe("the journal cut by a stop", () => {
  it("drops a last line cut in the middle, and says so: the score reads only whole lines", () => {
    expect(completeJournal('{"type":"system"}\n{"type":"assist')).toEqual({ text: '{"type":"system"}\n', droppedLastLine: true });
    expect(completeJournal('{"type":"system"}\n')).toEqual({ text: '{"type":"system"}\n', droppedLastLine: false });
  });
});
