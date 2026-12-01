// Leurres d'`explicitAny` (spec de l'étape 4, « directives tsc ») : aucun de
// ces `any` n'est un type. Ne compte aucun `any` explicite.
export const label: string = "any value, any company";
export const template = `typed as any`;
/* any */
export const company = { anyone: "any" };
const any = 2;
export const total = any + 1;
// Pas une directive : ts-ignore sans arobase, ni un texte « voir @ts-expect-error ».
export interface Anything { anyField: string }
