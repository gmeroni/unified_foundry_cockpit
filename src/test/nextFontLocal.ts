// `next/font/local`, for Vitest only. Aliased in vitest.config.ts.
//
// WHY THIS FILE EXISTS. `next/font/local` is not a library; it is a BUILD-TIME
// MACRO. The published module exports a function that throws the moment it is
// called outside the Next compiler, because the real work -- reading the woff2
// off disk, measuring it, emitting the @font-face and the hashed family name --
// happens in a webpack/Turbopack loader that rewrites the call site. Importing
// it under Vitest gets you the un-rewritten stub, and the failure is
// `TypeError: (0 , default) is not a function` at the top of app/fonts.ts, with
// app/boundaries.test.tsx -- which renders app/global-error.tsx, which renders
// the <html> that carries the font class -- reported as a FAILED SUITE rather
// than a failed assertion. 25 tests collected by nobody.
//
// WHAT IT RETURNS is the real loader's shape and deliberately NOT a real font:
// a stable, obviously-fake family name. Nothing in jsdom loads a webfont or
// measures a glyph, so the only thing a test can meaningfully assert about this
// value is that it was threaded to the right element -- and a recognisable
// sentinel makes a test that accidentally depends on the hashed production name
// fail loudly instead of passing by coincidence.

export interface LocalFontStub {
  className: string;
  variable: string;
  style: { fontFamily: string; fontWeight?: number; fontStyle?: string };
}

export default function localFont(options: { variable?: string }): LocalFontStub {
  const name = options.variable ?? '--font-test';
  return {
    className: `test-font${name}`,
    variable: `test-font${name}`,
    style: { fontFamily: `test-font${name}` },
  };
}
