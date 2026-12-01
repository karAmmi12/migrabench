// Une directive juste après la parenthèse ouvrante d'un appel.
declare function take(value: number): void;
take(// @ts-ignore
"bad");
export {};
