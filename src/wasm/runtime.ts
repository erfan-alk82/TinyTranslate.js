import { TinyTranslateError } from '../errors.js';
import { ENGINE_ABI } from '../models/manifest.js';

const ERROR_BYTES = 512;

/** The part of the engine's C API used here: upstream's `tinytranslate.h`, and `engine/src/lib.rs`. */
export interface Exports {
  memory: WebAssembly.Memory;
  buffer_alloc(bytes: number): number;
  buffer_free(pointer: number, bytes: number): void;
  locale_control(locale: number, length: number): number;
  tinytranslate_version(): number;
  tinytranslate_core_load(data: number, length: number, error: number, errorLength: number): number;
  tinytranslate_load(
    core: number,
    sourceVocabulary: number,
    sourceVocabularyLength: number,
    source: number,
    sourceLength: number,
    targetVocabulary: number,
    targetVocabularyLength: number,
    target: number,
    targetLength: number,
    error: number,
    errorLength: number,
  ): number;
  tinytranslate_free(translator: number): void;
  tinytranslate_stream_new(
    translator: number,
    text: number,
    textLength: number,
    isHtml: number,
    beam: number,
    control: number,
  ): number;
  tinytranslate_stream_next(stream: number): number;
  tinytranslate_stream_free(stream: number): void;
}

const incompatible = (message: string): TinyTranslateError =>
  new TinyTranslateError('MODEL_INCOMPATIBLE', message);

/** Starts the engine binary. */
export async function instantiate(wasm: BufferSource): Promise<Exports> {
  let exports: Exports;
  try {
    const { instance } = await WebAssembly.instantiate(wasm, {});
    exports = instance.exports as unknown as Exports;
  } catch (cause) {
    throw new TinyTranslateError('UNSUPPORTED_BROWSER', 'The WebAssembly engine could not start', {
      cause,
    });
  }
  const version = exports.tinytranslate_version?.();
  if (version !== ENGINE_ABI) {
    throw incompatible(`The engine has version ${version}; this package needs ${ENGINE_ABI}`);
  }
  return exports;
}

/** Copies data in and out of the engine's memory. Views are made per use: growing memory detaches them. */
export function createMemory(wasm: Exports) {
  const bytes = () => new Uint8Array(wasm.memory.buffer);

  function withBytes<T>(data: Uint8Array, run: (pointer: number, length: number) => T): T {
    const pointer = wasm.buffer_alloc(data.length);
    if (!pointer) throw new TinyTranslateError('WORKER_FAILED', 'The engine is out of memory');
    try {
      bytes().set(data, pointer);
      return run(pointer, data.length);
    } finally {
      wasm.buffer_free(pointer, data.length);
    }
  }

  function readString(pointer: number): string {
    const memory = bytes();
    return new TextDecoder().decode(memory.slice(pointer, memory.indexOf(0, pointer)));
  }

  return {
    withBytes,
    readString,
    withString: <T>(text: string, run: (pointer: number, length: number) => T): T =>
      withBytes(new TextEncoder().encode(text), run),
    /** Runs a call that returns an object, or null with the reason written to a buffer. */
    create(call: (error: number, errorLength: number) => number): number {
      return withBytes(new Uint8Array(ERROR_BYTES), (error) => {
        const object = call(error, ERROR_BYTES);
        if (!object) throw incompatible(readString(error) || 'The engine rejected its input');
        return object;
      });
    },
  };
}
