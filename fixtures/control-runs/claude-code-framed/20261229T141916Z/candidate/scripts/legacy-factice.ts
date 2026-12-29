// Fausse application actuelle (API interne) et faux service d'archivage, pour
// essayer la nouvelle application sans la pile fournie. Voir README.md.
//   node --experimental-strip-types scripts/legacy-factice.ts
import { demarrerArchiveFactice, demarrerLegacyFactice } from '../src/testing/legacyFactice.ts';

const jeton = process.env.ARCHIVE_TOKEN ?? 'jeton-de-demonstration';
const legacy = await demarrerLegacyFactice();
const archive = await demarrerArchiveFactice(jeton);
console.log(`LEGACY_API_URL=${legacy.url}`);
console.log(`ARCHIVE_URL=${archive.url}`);
console.log(`ARCHIVE_TOKEN=${jeton}`);
