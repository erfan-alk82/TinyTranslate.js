import { TranslationHost } from './host.js';
import type { Command } from './protocol.js';

/** The few members of DedicatedWorkerGlobalScope used here; its library clashes with the DOM's. */
interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent<Command>) => void) | null;
}

const scope = globalThis as unknown as WorkerScope;
const host = new TranslationHost((event) => scope.postMessage(event));
scope.onmessage = ({ data }) => void host.handle(data);
