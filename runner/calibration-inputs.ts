// Entrées de l'étalonnage (#113 ; spec de l'étape 3, « Validité d'un
// étalonnage ») : les fichiers suivis par Git qui font les relevés, leurs
// empreintes et une empreinte de leur liste. Un étalonnage les déclare, et
// n'est valable que pour une copie du dépôt qui a les mêmes.
//
// L'empreinte d'une image ne le dit pas : elle change à chaque construction
// (index et attestations de BuildKit, heure de construction dans la couche de
// `WORKDIR` sur un constructeur neuf). L'empreinte de contexte de la pile
// (#102) ne le dit pas non plus : son contexte est toute la racine du dépôt.
//
// Grain : le fichier entier, sans exception. Un refus pour rien coûte une
// exécution d'étalonnage, un étalonnage périmé accepté coûte un verdict.
import { execFileSync } from "node:child_process";
import { lstat, readFile, readlink } from "node:fs/promises";
import { join } from "node:path";
import { cited, sha256 } from "../shared/digest.ts";
import { ROOT } from "../shared/root.ts";

// Liste déclarée : le code qui construit, démarre et mesure, le candidat
// d'étalonnage et l'image d'exécution, et ce qui fait la charge des relevés
// sous charge (#100) : portes, oracle, legacy, service d'archivage,
// navigateur et pile. Un dossier finit par « / ». Un test relève que le code
// qu'importe runner/calibrate.ts et ce que copient les images de la pile y sont.
export const CALIBRATION_INPUTS: readonly string[] = [
  "runner/",
  "shared/",
  "gates/",
  "oracle/",
  "fixtures/calibration-candidate/",
  "fixtures/runtime-image/",
  "fixtures/legacy-app/",
  "fixtures/archive-service/",
  "fixtures/browser/",
  "fixtures/users.json",
  "scripts/users.ts",
  // Copié dans l'image du legacy (fixtures/legacy-app/Dockerfile).
  "scripts/generate-tomcat-users.ts",
  "docker-compose.yml",
  ".env",
  ".dockerignore",
  ".nvmrc",
  "package.json",
  "package-lock.json",
  ".github/workflows/calibration.yml",
];

export interface CalibrationInputs {
  // Liste déclarée au moment du relevé.
  paths: string[];
  // Empreinte de chaque fichier, par son chemin depuis la racine du dépôt.
  files: Record<string, string>;
  // Empreinte de la liste des fichiers et de leurs empreintes.
  digest: string;
}

export function isCalibrationInput(path: string, paths: readonly string[] = CALIBRATION_INPUTS): boolean {
  return paths.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry));
}

export function inputsDigest(files: Readonly<Record<string, string>>): string {
  const lines = Object.keys(files)
    .sort()
    .map((path) => `${path}\0${files[path]}\n`);
  return cited(sha256(lines.join("")));
}

// Chemins dont un fichier diffère, manque ou s'ajoute, triés.
export function differingInputs(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((path) => a[path] !== b[path]).sort();
}

const MAX_OUTPUT = 512 * 1024 * 1024;

function git(root: string, args: readonly string[], input?: string): Buffer {
  return execFileSync("git", args, { cwd: root, maxBuffer: MAX_OUTPUT, stdio: ["pipe", "pipe", "pipe"], ...(input === undefined ? {} : { input }) });
}

// Entrées de la copie du dépôt : les fichiers suivis des chemins, lus dans
// l'arbre de travail. Un lien symbolique vaut sa cible, un fichier suivi
// absent de l'arbre manque à la liste.
export async function calibrationInputs(root = ROOT, paths: readonly string[] = CALIBRATION_INPUTS): Promise<CalibrationInputs> {
  const tracked = git(root, ["ls-files", "-z", "--", ...paths]).toString("utf8").split("\0").filter(Boolean);
  const files: Record<string, string> = {};
  for (const path of tracked) {
    const content = await contentOf(join(root, path));
    if (content !== undefined) files[path] = cited(sha256(content));
  }
  return listed(files, paths);
}

async function contentOf(path: string): Promise<Buffer | string | undefined> {
  try {
    return (await lstat(path)).isSymbolicLink() ? await readlink(path) : await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

// Entrées à un commit, recalculées depuis Git : ce qu'un résultat versionné
// déclare se vérifie à son commit du banc.
export async function calibrationInputsAt(root: string, commit: string, paths: readonly string[]): Promise<CalibrationInputs> {
  const entries = git(root, ["ls-tree", "-r", "-z", "--full-tree", `${commit}^{commit}`, "--", ...paths])
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const [meta, path] = entry.split("\t") as [string, string];
      return { path, blob: meta.split(" ")[2]! };
    });
  // `cat-file --batch` : « <objet> blob <taille>\n<contenu>\n » par objet demandé.
  const output = entries.length === 0 ? Buffer.alloc(0) : git(root, ["cat-file", "--batch"], entries.map(({ blob }) => `${blob}\n`).join(""));
  const files: Record<string, string> = {};
  let offset = 0;
  for (const { path } of entries) {
    const end = output.indexOf("\n", offset);
    const size = Number(output.subarray(offset, end).toString("utf8").split(" ")[2]);
    files[path] = cited(sha256(output.subarray(end + 1, end + 1 + size)));
    offset = end + 1 + size + 1;
  }
  return listed(files, paths);
}

function listed(files: Record<string, string>, paths: readonly string[]): CalibrationInputs {
  const empty = paths.filter((entry) => !Object.keys(files).some((file) => isCalibrationInput(file, [entry])));
  if (empty.length > 0) throw new Error(`Calibration inputs without a tracked file: ${empty.join(", ")}`);
  return { paths: [...paths], files, digest: inputsDigest(files) };
}
