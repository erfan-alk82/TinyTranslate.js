import { getCapabilities } from './capabilities.js';
import { TinyTranslateError, aborted } from './errors.js';
import type { EngineInfo, Options } from './types.js';

export interface RuntimeAssets {
  wasm: ArrayBuffer;
  runtime: EngineInfo['runtime'];
}

function decodeBase64(text: string): ArrayBuffer {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Fetches the engine binary at `wasmUrl`, or decodes the fastest embedded one this browser runs.
 * Embedding it as a lazily loaded module works in every bundler without configuration.
 */
export async function loadWasm({
  wasmUrl,
  signal,
}: Pick<Options, 'wasmUrl' | 'signal'>): Promise<RuntimeAssets> {
  if (wasmUrl !== undefined) {
    try {
      const response = await fetch(wasmUrl, { signal: signal ?? null });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return { wasm: await response.arrayBuffer(), runtime: 'custom' };
    } catch (cause) {
      if (signal?.aborted) throw aborted();
      throw new TinyTranslateError('MODEL_DOWNLOAD_FAILED', `Could not load ${wasmUrl}`, { cause });
    }
  }
  const isRelaxed = getCapabilities().relaxedSimd;
  try {
    const { default: base64 } = isRelaxed
      ? await import('./generated/wasm-relaxed-simd.js')
      : await import('./generated/wasm-simd.js');
    return { wasm: decodeBase64(base64), runtime: isRelaxed ? 'relaxed-simd' : 'simd' };
  } catch (cause) {
    throw new TinyTranslateError('MODEL_DOWNLOAD_FAILED', 'Could not load the engine', { cause });
  }
}

/** Runs `run` with a URL for embedded source code, or with the given URL of a hosted copy. */
export async function withScriptUrl<T>(
  hostedUrl: string | undefined,
  source: string,
  run: (url: string) => T | Promise<T>,
): Promise<T> {
  if (hostedUrl !== undefined) return run(hostedUrl);
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  try {
    return await run(url);
  } finally {
    // Later than this task: browsers may start fetching a worker's script after its constructor.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
