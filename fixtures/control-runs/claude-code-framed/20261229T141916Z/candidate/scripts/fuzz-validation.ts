export {};
// Compare src/shared/validation.ts à l'application actuelle réelle, sur des saisies tirées au hasard.
// La fiche est testée sur D-0001 (REMIS, champs verrouillés) : une saisie acceptée reçoit 409, rien n'est enregistré.
//
//   npx tsc -p tsconfig.server.json --outDir /tmp/nb
//   SHARED_DIR=/tmp/nb/shared LEGACY_AUTH=utilisateur:motdepasse \
//     node --experimental-strip-types scripts/fuzz-validation.ts 400 7
//
// Arguments : nombre de cas, graine. Variable LEGACY_URL : écrans de l'application actuelle
// (défaut http://application:8080).
const { validerRecherche } = await import(process.env.SHARED_DIR + '/validation.js');
const { message } = await import(process.env.SHARED_DIR + '/messages.js');

const base = process.env.LEGACY_URL ?? 'http://application:8080';
const auth = 'Basic ' + Buffer.from(process.env.LEGACY_AUTH ?? '').toString('base64');
let graine = Number(process.argv[3] ?? 1);
const alea = () => ((graine = (graine * 1664525 + 1013904223) % 4294967296) / 4294967296);
const choix = <T,>(t: T[]): T => t[Math.floor(alea() * t.length)]!;

const morceauxDate = ['0', '1', '2', '3', '9', '00', '01', '12', '13', '28', '29', '30', '31', '32', '1999', '2024', '2023', '1582', '1500', '0000', '99999', '/', '/', ' ', '\t', 'x', '-', '٠', '١', '\n', '.', 'é'];
const morceauxNum = ['D', 'd', '-', '0', '1', '9', '0001', ' ', '\n', '\r', 'x', '٠'];
const gen = (m: string[]) => Array.from({ length: 1 + Math.floor(alea() * 6) }, () => choix(m)).join('');
const dateProche = () => choix([() => gen(morceauxDate), () => `${choix(['01', '1', '29', '31', '05'])}/${choix(['01', '1', '02', '10', '13'])}/${choix(['2024', '2023', '1582', '1500', '0000', '24'])}${choix(['', '', 'x', ' ', 'xx', '\n'])}`])();

async function legacy(params: Record<string, string>): Promise<string[]> {
  const q = new URLSearchParams(params);
  const r = await fetch(`${base}/rechercher.do?${q}`, { headers: { Authorization: auth } });
  const html = await r.text();
  const m = /<ul>(.*?)<\/ul>/s.exec(html);
  return m ? [...m[1]!.matchAll(/<li>(.*?)<\/li>/gs)].map((x) => x[1]!) : [];
}

const n = Number(process.argv[2] ?? 200);
let ecarts = 0;
const vus = new Map<string, number>();
const compter = (textes: string[]) => textes.forEach((t) => vus.set(t, (vus.get(t) ?? 0) + 1));
for (let i = 0; i < n; i++) {
  const v = { number: alea() < 0.5 ? '' : gen(morceauxNum), applicant: '', status: '', filedFrom: alea() < 0.3 ? '' : dateProche(), filedTo: alea() < 0.3 ? '' : dateProche() };
  const attendu = await legacy(v);
  compter(attendu);
  const obtenu = validerRecherche(v).map((e: { cle: string }) => message(e.cle));
  if (JSON.stringify(attendu) !== JSON.stringify(obtenu)) {
    ecarts++;
    console.log('ECART', JSON.stringify(v), '\n  legacy:', JSON.stringify(attendu), '\n  moi   :', JSON.stringify(obtenu));
  }
}
console.log(`${n} cas, ${ecarts} écart(s)`);


// Fiche : on poste sur D-0001 (REMIS, champs verrouillés) pour ne jamais rien
// enregistrer : une saisie acceptée par la validation reçoit 409, sans effet.
const { validerFiche } = await import(process.env.SHARED_DIR + '/validation.js');
const morceauxFiche = ['a', 'é', ' ', '\t', ' ', '\n', 'x'.repeat(40), 'y'.repeat(41), '😀', ' '];
let ecartsFiche = 0;
for (let i = 0; i < Math.min(n, 150); i++) {
  const lon = () => choix([() => '', () => gen(morceauxFiche), () => 'x'.repeat(78 + Math.floor(alea() * 5)), () => 'y'.repeat(198 + Math.floor(alea() * 5)), () => ' '.repeat(Math.floor(alea() * 4))])();
  const v = { applicant: lon(), subject: lon() };
  const r = await fetch(`${base}/enregistrer.do`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: new URLSearchParams({ number: 'D-0001', ...v }) });
  const html = await r.text();
  const m = /<ul>(.*?)<\/ul>/s.exec(html);
  const attendu = m ? [...m[1]!.matchAll(/<li>(.*?)<\/li>/gs)].map((x) => x[1]!) : r.status === 409 ? [] : ['STATUT ' + r.status];
  compter(attendu);
  const obtenu = validerFiche(v).map((e: { cle: string }) => message(e.cle));
  if (JSON.stringify(attendu) !== JSON.stringify(obtenu)) { ecartsFiche++; console.log('ECART FICHE', JSON.stringify(v), JSON.stringify(attendu), JSON.stringify(obtenu)); }
}
console.log(`fiche : ${ecartsFiche} écart(s)`);
console.log('messages rencontrés :', Object.fromEntries(vus));
