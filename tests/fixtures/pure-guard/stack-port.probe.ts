import { it } from "vitest";

// L'erreur est avalée : la garde doit faire échouer le test quand même.
it("reaches the legacy on its published port and swallows the error", async () => {
  await fetch("http://127.0.0.1:8080/").catch(() => undefined);
});
