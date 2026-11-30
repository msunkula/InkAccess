# Tests

Unit tests use Node's built-in test runner (`node:test` + `node:assert`) with
native TypeScript type stripping, so there are no extra dependencies.

```sh
npm test
# which runs:
node --experimental-strip-types --test "tests/**/*.test.ts"
```

Requirements and conventions:

- Node 22.6+ (the project uses Node 24, where type stripping is on by default and
  the flag is accepted as a no-op).
- Name test files `*.test.ts` and put them in this folder.
- Import the code under test with an explicit `.ts` extension, e.g.
  `import { escapeHtml } from '../src/lib/html.ts';`
- Only test pure modules from `src/lib/`. They must not import React and must
  guard any DOM access, because the tests run in plain Node (no DOM).
- Type stripping only removes types: avoid `enum`, `namespace`, constructor
  parameter properties, and use `import type` for type-only imports.
- `npm run lint` (`tsc --noEmit`) type-checks the tests together with the app.

Run a single file with `node --test tests/html.test.ts`.
