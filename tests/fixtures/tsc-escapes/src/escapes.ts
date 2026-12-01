// Cinq `any` explicites, deux `@ts-ignore` et un `@ts-expect-error`.
export let loose: any = 1;
export const list: Array<any> = [];
export function pass(value: any): any {
  return value as any;
}
// @ts-ignore
export const a: number = "1";
/* @ts-ignore */
export const b: number = "2";
// @ts-expect-error: une chaîne n'est pas un nombre
export const c: number = "3";
