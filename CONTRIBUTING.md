# Contributing

1. Fork, then `npm install && npm run build`.
2. Capture the example: `cd example/site && node ../../dist/cli/index.js capture`.
3. Make your change, then run `npm run typecheck` and `npm test`.
4. Keep the widget under 12KB gzipped. `npm run build` prints its size.
5. Open a pull request that says what changed and how you checked it.

Bug reports are most useful with the old site's stack (static, Astro, Next, Gatsby and so on), the `capture` output, and the browser you saw it in.

No em-dashes in docs, comments or UI copy.
