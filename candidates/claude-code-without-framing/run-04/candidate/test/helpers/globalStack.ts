import type { TestProject } from 'vitest/node';
import { startStack, type Stack } from './stack.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    baseUrl: string;
    legacyUrl: string;
  }
}

let stack: Stack;

/** Pile partagée par les tests du front (jsdom ne se prête pas à l'hébergement du serveur). */
export async function setup(project: TestProject) {
  stack = await startStack();
  project.provide('baseUrl', stack.baseUrl);
  project.provide('legacyUrl', stack.legacy.url);
}

export async function teardown() {
  await stack.close();
}
