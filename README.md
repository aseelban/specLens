# SpecLens

Open-source, static-only web app that helps frontend developers understand Swagger/OpenAPI specs visually. Specs stay in the browser.

## Prerequisites

Node.js 22 or newer.

## Scripts

| Script              | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| `npm install`       | Install dependencies                                 |
| `npm run dev`       | Start the Vite dev server                            |
| `npm run build`     | Typecheck and create the production build in `dist/` |
| `npm run preview`   | Serve the production build locally                   |
| `npm run lint`      | Run ESLint and check formatting with Prettier        |
| `npm run test`      | Run unit and component tests with Vitest             |
| `npm run typecheck` | Run the TypeScript project build in check mode       |

## GitHub Pages

`vite.config.ts` sets `base` to `./`, so the built JS, CSS, and favicon resolve on a project site such as `https://<user>.github.io/<repo>/`. Publish the `dist/` directory.

## Layout

- `src/core` — pure TypeScript model and logic
- `src/ui` — React UI
- `src/ai` — optional bring-your-own-key AI layer
- `src/workers` — browser workers
- `src/export` — export helpers
- `tests/fixtures` — sample specs
