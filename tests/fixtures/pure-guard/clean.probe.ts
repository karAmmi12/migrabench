import { expect, it } from "vitest";

it("uses neither Docker nor the stack", () => {
  expect(1 + 1).toBe(2);
});
