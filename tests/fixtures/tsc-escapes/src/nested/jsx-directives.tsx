// Deux `@ts-ignore` et un `@ts-expect-error` : dans une expression JSX vide,
// que l'arbre ne rattache à aucun nœud, et entre les arguments d'un appel. Le
// texte JSX du paragraphe n'est pas une directive. Chaque directive précède
// une ligne en erreur (tests/fixtures/tsc-directives/README.md).
export const Directives = () => (
  <div>
    {/* @ts-ignore */}
    <span title={1} />
    {/* @ts-expect-error */}
    <b title={2} />
    <p>// @ts-ignore</p>
  </div>
);
export const sum = (a: number, b?: number) => a + (b ?? 0);
sum(
  1,
  // @ts-ignore
  "two",
);
