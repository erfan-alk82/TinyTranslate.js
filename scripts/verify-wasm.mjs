/** Checks the vendored engine binaries against the pinned checksums. */
import { verifyWasm } from './lib.mjs';

console.log(`verified: ${(await verifyWasm()).join(', ')}`);
