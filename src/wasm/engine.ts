import { TinyTranslateError } from '../errors.js';
import type { Style } from '../types.js';
import { createMemory, instantiate } from './runtime.js';

/** Beam widths: how many alternatives the decoder keeps while it writes. */
const BEAMS = { fast: 1, balanced: 2, best: 4 } as const;

/** Bits of the engine's control mask, from upstream's `tinytranslate.h`. */
const CONTROL = {
  speaker: { female: 1 << 0, male: 1 << 5 },
  formality: { informal: 1 << 1, formal: 1 << 2 },
  addressee: { plural: 1 << 3, female: 1 << 4, male: 1 << 6 },
} as const;

/** The unpacked files of one direction. */
export interface PairFiles {
  sourceVocabulary: Uint8Array;
  source: Uint8Array;
  targetVocabulary: Uint8Array;
  target: Uint8Array;
}

export interface Translator {
  /**
   * Yields the translation so far after each step of work; the last value is the result. Stopping the
   * iteration frees everything. `text` must contain more than white space.
   */
  translate(text: string, locale: string, style: Style): Generator<string, void, undefined>;
  free(): void;
}

export interface Engine {
  readonly version: number;
  createTranslator(files: PairFiles): Translator;
}

function toControl({ speaker, formality, addressee }: Style): number {
  return (
    (speaker ? CONTROL.speaker[speaker] : 0) |
    (formality ? CONTROL.formality[formality] : 0) |
    (addressee ? CONTROL.addressee[addressee] : 0)
  );
}

/** Starts the engine and loads the part of the model that all languages share. */
export async function createEngine(source: BufferSource, coreFile: Uint8Array): Promise<Engine> {
  const wasm = await instantiate(source);
  const memory = createMemory(wasm);
  const core = memory.withBytes(coreFile, (pointer, length) =>
    memory.create((error, errorLength) =>
      wasm.tinytranslate_core_load(pointer, length, error, errorLength),
    ),
  );

  return {
    version: wasm.tinytranslate_version(),

    createTranslator({ sourceVocabulary, source, targetVocabulary, target }) {
      const translator = memory.withBytes(sourceVocabulary, (...first) =>
        memory.withBytes(source, (...second) =>
          memory.withBytes(targetVocabulary, (...third) =>
            memory.withBytes(target, (...fourth) =>
              memory.create((...error) =>
                wasm.tinytranslate_load(core, ...first, ...second, ...third, ...fourth, ...error),
              ),
            ),
          ),
        ),
      );
      return {
        *translate(text, locale, style) {
          const control =
            toControl(style) | memory.withString(locale, (...code) => wasm.locale_control(...code));
          const isHtml = Number(style.format === 'html');
          const beam = BEAMS[style.quality ?? 'best'];
          // The engine copies the text, so its buffer can go at once.
          const stream = memory.withString(text, (...input) =>
            wasm.tinytranslate_stream_new(translator, ...input, isHtml, beam, control),
          );
          if (!stream) {
            throw new TinyTranslateError('WORKER_FAILED', 'The engine could not read the text');
          }
          try {
            for (;;) {
              const partial = wasm.tinytranslate_stream_next(stream);
              if (!partial) return;
              yield memory.readString(partial);
            }
          } finally {
            wasm.tinytranslate_stream_free(stream);
          }
        },
        free: () => wasm.tinytranslate_free(translator),
      };
    },
  };
}
