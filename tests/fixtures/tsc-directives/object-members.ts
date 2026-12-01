// Des directives entre les membres d'un objet et d'un type.
export const o: { a: number } = {
  // @ts-ignore
  a: "x",
};
export type T = {
  /* @ts-expect-error */
  b: missingType;
};
