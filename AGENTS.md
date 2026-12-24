# SpecLens: agent instructions

Static, browser-only web app that visualizes Swagger/OpenAPI specs (graphs, explorer, type generation, PNG/PDF export, optional BYOK AI).
Stack: React 18 + TypeScript (strict) + Vite + Tailwind + Vitest. No backend.

## Commands

- `npm run dev` start | `npm run build` build | `npm run lint` | `npm run typecheck` | `npm test` (Vitest)
- Run a single test: `npx vitest run path/to/file.test.ts`
- Before saying "done": run `typecheck` and the related test only (not the whole suite) unless asked.

## Layout (read only the folder you need)

- `src/core/` pure TS logic: parse.ts, model.ts, buildModel.ts, graph.ts, diff.ts, codegen.ts, mock.ts (no React, unit-tested)
- `src/ui/` React components (read from ApiModel only, never from the raw spec)
- `src/ai/` provider layer, features, prompts
- `src/workers/` Web Worker for parsing and layout
- `src/export/` PNG/SVG/PDF export
- `tests/fixtures/` sample specs (large files, do NOT open)

## Hard rules

- Everything runs in the browser. Specs are never uploaded.
- Parsing and diagrams are deterministic. AI is optional.
- Every feature reads from the normalized `ApiModel` (src/core/model.ts).
- AI keys: in memory by default, localStorage only with explicit opt-in, sent only browser -> provider. Never log keys.
- No third-party analytics, scripts, or fonts. Sanitize any spec-provided markdown/HTML.

## Token-saving rules (important)

1. **Plan first, briefly.** List the files you will touch in 3-6 lines, then code. No long explanations.
2. **Read narrowly.** Use Grep/Glob to find the symbol, then Read only the needed line range. Never read whole large files or whole folders.
3. **Never open or print:** `node_modules/`, `dist/`, `coverage/`, `package-lock.json`, `tests/fixtures/*` (large specs), `*.min.js`, `*.map`, generated files, images. If a fixture is needed, read only its first ~40 lines (`head`).
4. **Edit, don't rewrite.** Use targeted edits/diffs. Do not re-output unchanged code or whole files.
5. **One task per session.** If the task grows, stop and tell me instead of expanding scope.
6. **No unrequested extras:** no refactors, renames, new dependencies, docs, or comments outside the task. Ask before adding a dependency.
7. **Don't re-verify needlessly.** Do not re-read a file you just edited. Do not re-run passing tests.
8. **Short output.** After finishing: max 3 lines (what changed, files touched, how to verify). No recap of the steps.
9. **Test output:** pipe long command output through `tail -n 30` or grep for failures only.
10. **Ask one short question** if a requirement is ambiguous, rather than guessing and rewriting later.
11. **AI feature prompts** (in src/ai/prompts): send compact summaries from ApiModel, never the raw spec.

## Code style

- TypeScript strict, no `any` (use `unknown` + narrowing). Prefer small pure functions.
- Named exports. Components are function components with typed props.
- Comment only non-obvious logic. Tests next to the code as `*.test.ts`.

## Definition of done

- Typechecks, lint clean, related tests pass, no new dependency without approval.

## Language requirements

- Respond exclusively in English.
- Never use Chinese, Arabic, or any other language unless explicitly requested.
- All headings, descriptions, explanations, and technical labels must be in English.
- Do not mix languages under any circumstances.
