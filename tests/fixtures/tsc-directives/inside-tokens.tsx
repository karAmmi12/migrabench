// Des textes de directive dans des jetons : aucun n'est une directive.
export const t = `// @ts-ignore`;
export const n1: number = "1";
export const r = /\/\/ @ts-ignore/;
export const n2: number = "2";
export const s = "// @ts-ignore";
export const n3: number = "3";
export const multiline = `
// @ts-ignore
${missingInTemplate}
`;
export const text = (
  <p>
    text
    // @ts-ignore
    {missingInJsx}
  </p>
);
