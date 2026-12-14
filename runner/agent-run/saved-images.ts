// Relevé des images d'agent sauvegardées hors de Docker (#312, spec 07,
// « Le contrôle des conditions ») : les reconstruire ne redonnerait pas
// forcément le même contenu. Le relevé doit décrire les images que les runs
// citent dans leur `provenance/agent-run.json`.

export const DECEMBER_SAVED_IMAGES_FILE = "results/agent-images/2026-12.json";

export type RunImage = {
  run: string;
  tool: string;
  toolVersion: string;
  image: { name: string; id?: string; dockerfileDigest?: string };
};

export type SavedImage = {
  tool: string;
  toolVersion: string;
  image: { name: string; id: string; dockerfileDigest: string; platform: string; created: string };
  archive: { file: string; sha256: string; bytes: number };
};

export type SavedImages = {
  savedAt: string;
  docker: { desktop: string; engine: string };
  command: string;
  location: string;
  images: SavedImage[];
};

// Un problème par écart ; une liste vide seulement si des runs ont été
// examinés.
export function savedImageProblems(record: SavedImages, runs: RunImage[]): string[] {
  if (runs.length === 0) return ["Saved images checked against no run"];
  const problems: string[] = [];
  for (const run of runs) {
    const saved = record.images.find((entry) => entry.tool === run.tool);
    if (saved === undefined) {
      problems.push(`${run.run}: no saved image for ${run.tool}`);
      continue;
    }
    const fields: { what: string; saved: string; run: string | undefined }[] = [
      { what: "tool version", saved: saved.toolVersion, run: run.toolVersion },
      { what: "image name", saved: saved.image.name, run: run.image.name },
      { what: "image id", saved: saved.image.id, run: run.image.id },
      { what: "Dockerfile digest", saved: saved.image.dockerfileDigest, run: run.image.dockerfileDigest },
    ];
    const differences = fields.filter((field) => field.saved !== field.run).map((field) => `${field.what} ${field.run ?? "missing"}, saved ${field.saved}`);
    if (differences.length > 0) problems.push(`${run.run}: ${differences.join("; ")}`);
  }
  for (const saved of record.images) {
    if (!runs.some((run) => run.tool === saved.tool)) problems.push(`Saved image of ${saved.tool} used by no run`);
  }
  return problems;
}
