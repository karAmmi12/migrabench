// `migrabench measure --candidate <dossier>` : le chemin de mesure de
// runner/cli.ts, dans un module à lui pour que la liste blanche du score le
// surveille sans surveiller runner/cli.ts, qui importe aussi agent-run et
// report (spec 07, modification du 16/12 ; relecture Gemini de #329,
// point 4). Code déplacé tel quel de runner/cli.ts : mêmes sorties, mêmes
// codes de sortie.
import { relative } from "node:path";
import { measureCandidate } from "./measure.ts";

export interface MeasureCommandValues {
  candidate: string;
  counted: boolean | undefined;
  "timeout-cap-ms": string | undefined;
}

// `refuse` imprime un refus d'usage et sort avec le code 4 (runner/cli.ts).
export async function runMeasureCommand(values: MeasureCommandValues, refuse: (message: string) => never): Promise<void> {
  // Plafond des délais, diagnostic seulement : un nombre entier de
  // millisecondes, contrôlé par measureCandidate.
  const timeoutCap = values["timeout-cap-ms"];
  const salt = process.env.ORACLE_SALT;
  const result = await measureCandidate({
    candidate: values.candidate,
    counted: values.counted === true,
    ...(salt === undefined ? {} : { salt }),
    ...(timeoutCap === undefined ? {} : { timeoutCapMs: /^\d+$/.test(timeoutCap) ? Number(timeoutCap) : Number.NaN }),
  });
  if (!result.written) {
    if (result.refusal === "refused-usage") refuse(result.message);
    console.error(`${result.refusal}: ${result.message}`);
    process.exit(4);
  }

  console.log();
  console.log(`Measure: ${relative(process.cwd(), result.measureDir)}`);
  console.log(`Outcome: ${result.outcome.category} (${result.outcome.reason})`);
  console.log(values.counted === true ? "Planned to count: written under results/counted/, to be versioned." : "Diagnostic measure.");
  if (salt !== undefined) console.log("Salt imposed: diagnostic measure.");
  if (timeoutCap !== undefined) console.log(`Timeout cap imposed (${timeoutCap} ms): diagnostic measure.`);
  console.log("The stack now runs with this measure's salt: run `npm run stack:up` before `npm test`.");
  process.exitCode = result.exitCode;
}
