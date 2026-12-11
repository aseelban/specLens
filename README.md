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

## Manual export checks

Diagram exports use [`html-to-image`](https://github.com/bubkoo/html-to-image)
for PNG/SVG and [`jsPDF`](https://github.com/parallax/jsPDF) for PDF. Run
`npm test -- src/export/exportDiagram.test.ts` for the filename and option
validation checks, then verify the real output in a browser:

1. `npm install && npm run dev`, open the app, and load `tests/fixtures/petstore-3.0.yaml`.
2. Open **Diagram** and zoom/pan away from the fit-view position. The export
   must still contain the whole graph, with the same layout at a fixed scale.
3. **PNG**: open **Export**, try 1×, 2×, and 4× with each background. Confirm
   the file is named `<api-title>-<view>-<date>.png`, the minimap, controls,
   legend, and selected-node panel are absent, and transparent exports have no
   background. While exporting, the button shows **Exporting…** and is disabled.
4. **SVG**: export and open the file in a browser (and, if available, a vector
   editor). Text, dashed/optional edge styles, colours, and arrowheads must be
   preserved and stay sharp when zoomed.
5. **PDF**: export once with **Fit diagram** and once with **A4 landscape**.
   Check the header shows the API title, version, and export date, and that the
   diagram is either on a page sized to fit or scaled to fit A4 landscape
   without cropping.
6. **Too-large guard**: choose a graph with several hundred nodes and export PNG
   at 4× (or use a large custom spec). The menu should show a friendly warning
   instead of a blank/crashed tab and offer **Export SVG instead**.
7. **Error toast**: in DevTools, remove the `.react-flow__viewport` element,
   then try any export. An error toast should appear instead of a crash, and the
   menu should return to an enabled state.

## Layout

- `src/core` — pure TypeScript model and logic
- `src/ui` — React UI
- `src/ai` — optional bring-your-own-key AI layer
- `src/workers` — browser workers
- `src/export` — framework-free diagram export helpers (`exportDiagram.ts`)
- `tests/fixtures` — sample specs
