// Types de cdp-gateway.mjs, monté tel quel dans le conteneur du navigateur.
import type { Server } from "node:net";

export type Route = { kind: "refused" } | { kind: "launch" } | { kind: "close"; id: string } | { kind: "cdp"; id: string };

export const CHROMIUM_FLAGS: readonly string[];
export function chromiumArgs(userDataDir: string): string[];
export function webSocketServerClass(utilsBundle: unknown): new (options: { noServer: true }) => { handleUpgrade: Function };
export class MessageSplitter {
  constructor(onMessage: (message: string) => void);
  push(chunk: Buffer): void;
}
export function removeProfile(userDataDir: string, remove?: (path: string, options: { recursive: boolean; force: boolean; maxRetries: number; retryDelay: number }) => Promise<void>): Promise<void>;
export function routeRequest(head: string, token: string | undefined): Route;
export function startCdpGateway(options: { port: number; token: string | undefined; executablePath: string; WebSocketServer: new (options: { noServer: true }) => unknown }): { server: Server; closeAll(): void };
