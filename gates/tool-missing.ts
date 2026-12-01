// Outil d'analyse absent : cause `tool-missing`, à l'étape où il manque
// (ADR 0008). À part du registre, pour qu'une porte l'importe sans cycle.
export class ToolMissing extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolMissing";
  }
}
