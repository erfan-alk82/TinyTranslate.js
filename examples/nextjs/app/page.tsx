import { Translator } from './Translator';

/** A server component. The hook's module is marked 'use client', and importing it is safe here. */
export default function Page() {
  return (
    <main>
      <h1>Translator</h1>
      <Translator />
    </main>
  );
}
