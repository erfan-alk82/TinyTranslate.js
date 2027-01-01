import type { SerializedError } from '../errors.js';
import type { ResolvedPair } from '../models/manifest.js';
import type { EngineInfo, Progress, Style } from '../types.js';

/** Checked at start-up, because a self-hosted worker can be older than the package. */
export const PROTOCOL_VERSION = 1;

export interface InitConfig {
  pair: ResolvedPair;
  cache: boolean;
  sameOriginCredentials?: boolean;
  wasm: ArrayBuffer;
  runtime: EngineInfo['runtime'];
}

/** `id` names a job. Jobs run one after another. */
export type Command =
  | { type: 'INIT'; id: number; protocol: number; config: InitConfig }
  | { type: 'LOAD'; id: number; pair: ResolvedPair }
  | {
      type: 'TRANSLATE';
      id: number;
      pair: ResolvedPair;
      text: string;
      style: Style;
      /** Whether somebody listens to PARTIAL. */
      partials: boolean;
    }
  | { type: 'CANCEL'; id: number };

export type WorkerEvent =
  | { type: 'PROGRESS'; id: number; progress: Progress }
  | { type: 'READY'; id: number; info: EngineInfo }
  | { type: 'LOADED'; id: number }
  | { type: 'PARTIAL'; id: number; text: string }
  | { type: 'RESULT'; id: number; text: string }
  | { type: 'ERROR'; id: number; error: SerializedError };
