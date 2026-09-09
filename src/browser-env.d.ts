// The ONE Node global that exists in the browser bundle.
//
// Next inlines the literal text `process.env.NODE_ENV` at build time, so it is a
// string constant in the shipped JavaScript rather than a lookup on an object
// that is not there. src/components/bandGroups.ts uses it for a development-only
// invariant; under Vite that was `import.meta.env.DEV`, which Turbopack does not
// define — and `import.meta.env.DEV` on an undefined `import.meta.env` does not
// evaluate to false, it throws.
//
// Declared narrowly rather than by adding `@types/node` to
// tsconfig.browser.json. That config's whole job is that `Buffer`, `require` and
// `node:fs` do not compile inside a component; one inlined string constant is
// not a reason to hand all of it back.
//
// The root tsconfig.json EXCLUDES this file, because that project has the real
// `@types/node` and two declarations of `process` would collide.

declare const process: {
  readonly env: { readonly NODE_ENV: 'development' | 'production' | 'test' };
};
