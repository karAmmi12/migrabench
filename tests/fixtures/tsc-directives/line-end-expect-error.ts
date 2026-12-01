// Un `@ts-expect-error` en fin de ligne : il vaut pour la ligne suivante.
let x: number = 0; // @ts-expect-error
x = "bad";
export { x };
