# SpecLens

SpecLens is a static, browser-only OpenAPI and Swagger visualizer that helps developers understand API specifications without uploading them anywhere. It parses valid JSON or YAML specs locally, turns them into a navigable model, and presents endpoints, schemas, authentication requirements, example requests, mock responses, and interactive diagrams in one interface.

Large or multi-file specifications are often difficult to read directly: references span files, schemas nest deeply, and understanding how endpoints relate to each other takes time. SpecLens addresses that by combining a structured API explorer with a visual endpoint map, diagram export, generated code snippets, and optional AI explanations. It is aimed at frontend and backend developers, API integrators, and technical writers who need to inspect real-world API specifications quickly and privately.

## Key Features

### Specification Import and Validation

- Load specifications by uploading JSON/YAML files or pasting a document.
- Import multi-file and ZIP archives; relative and remote `$ref` references are resolved and bundled in the browser.
- Supports Swagger 2.0 (converted to OpenAPI 3.0) and OpenAPI 3.0, 3.1, and 3.2.
- Validates documents and reports issues with their path, category, and readable messages.
- Runs parsing, validation, and diagram layout in a Web Worker so large specifications do not block the page.

### API Explorer

- Browse endpoints in a tag-grouped sidebar with keyboard navigation.
- Search endpoints by path, method, summary, or operation ID (minimum 3 characters).
- Inspect parameters, request bodies, responses, schemas, and security requirements for each endpoint.
- Generate request snippets in `fetch`, `axios`, and React Query formats.
- Generate deterministic mock JSON from response schemas and copy snippets or mock data.
- Switch between light and dark themes.

### API Overview

- Opens on an API Overview page that provides API-level AI actions: **Explain this API** and **Suggest user flows**.
- The overview content is generated from a compact summary of the normalized API model, not the raw specification file.

### AI-Powered Explanations and Suggested User Flows

- **Explain this API** produces a plain-language overview grouped by business feature.
- **Explain this endpoint** describes what an endpoint does, when to call it, and relevant schema details.
- **Suggest user flows** returns ordered user flows rendered as Mermaid diagrams, with a toggle between flowchart and sequence views.
- Specifications with multiple tags are analyzed tag by tag in sequential chunks (and large single-tag specifications are split into chunks), with live progress, partial results when a chunk fails, and cached retries.
- AI is optional; the application is fully usable without configuring it.

### Interactive Flowcharts and Diagram Views

- Interactive endpoint map powered by React Flow and laid out with Dagre.
- Filter by tag, search diagram nodes, and click nodes to highlight related context.
- The currently selected endpoint is focused automatically when the diagram opens, zoomed in 3× to its node, and clicking an endpoint node updates the app-wide selection.
- Open endpoint details directly from the endpoint map.
- Export diagrams as PNG (with selectable scale and background), SVG, or PDF (fit to diagram or A4 landscape).
- Includes a warning and SVG fallback when a diagram exceeds safe browser canvas limits for PNG export.

## Tech Stack

| Area                      | Technologies                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| Application and UI        | React 18, TypeScript, Vite, Tailwind CSS, `lucide-react`                                                 |
| OpenAPI processing        | `@scalar/openapi-parser`, `js-yaml`, `swagger2openapi`                                                   |
| Interactive diagrams      | `@xyflow/react` (React Flow), `@dagrejs/dagre`, `mermaid`                                                |
| State and persistence     | `@tanstack/react-query`, `@tanstack/react-query-persist-client`                                          |
| Import, export, rendering | `fflate` (ZIP), `html-to-image` (PNG/SVG), `jsPDF` (PDF), `react-window`, `react-markdown`, `remark-gfm` |
| AI                        | `@mlc-ai/web-llm` (in-browser local models), direct browser requests to supported provider APIs, `zod`   |
| Analytics                 | Google Tag Manager (`GTM-TSPBWBHT`), loaded globally from `index.html`                                   |
| Testing and tooling       | Vitest, Testing Library, jsdom, ESLint, Prettier                                                         |

There is no backend, database, or server-side component. Parsed models and UI state are cached in browser storage so a reload can restore the previous spec. Google Tag Manager is the only third-party analytics script loaded by the app.

## Getting Started

### Prerequisites

- Node.js 22 or newer
- npm
- A modern browser. Free Local AI requires WebGPU support; the rest of the application works without it.

### Installation and Local Development

```bash
git clone <repository-url>
cd <repository-directory>
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

### Environment Configuration

SpecLens requires no environment variables. There is no backend and no build-time secret configuration. AI provider settings and API keys are entered in the application's **AI settings** dialog and stored only in the browser, as described in [AI Configuration](#ai-configuration).

### Available Scripts

| Command             | Description                                          |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Start the Vite development server                    |
| `npm run build`     | Typecheck and create the production build in `dist/` |
| `npm run preview`   | Serve the production build locally                   |
| `npm run lint`      | Run ESLint and check formatting with Prettier        |
| `npm test`          | Run the Vitest test suite                            |
| `npm run typecheck` | Run the TypeScript project check                     |

`vite.config.ts` sets `base` to `./`, so the contents of `dist/` can be deployed to GitHub Pages or any static host without path-specific configuration.

## Project Structure

```text
.
├── public/                 # Static assets such as the logo
├── src/
│   ├── ai/                 # Providers, prompts, streaming, chunked analysis, settings, local WebLLM service
│   ├── core/               # Parsing, model building, reference bundling, graph layout, codegen, mocks
│   ├── export/             # Framework-free PNG, SVG, and PDF diagram export helpers
│   ├── locales/            # English UI copy (src/locales/en.ts)
│   ├── types/              # Type declarations
│   ├── ui/                 # React components
│   │   └── diagram/        # Diagram views, nodes, canvas, and export menu
│   ├── workers/            # Worker protocol and spec worker for parsing and layout
│   ├── App.tsx             # Application shell and persisted model loading
│   └── main.tsx            # Entry point
├── tests/                  # Test setup and sample specifications in tests/fixtures/
├── index.html
├── vite.config.ts
└── package.json
```

Most unit and component tests live next to the code they cover as `*.test.ts` or `*.test.tsx`. Run a single test file with `npx vitest run path/to/file.test.ts`.

## AI Configuration

AI features are optional and configured from the **AI settings** dialog in the application header.

| Provider                     | Default model                             | API key      | Notes                                                        |
| ---------------------------- | ----------------------------------------- | ------------ | ------------------------------------------------------------ |
| Free Local AI                | `Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC` | Not required | Runs in the browser via WebLLM; requires WebGPU              |
| Anthropic                    | `claude-sonnet-4-6`                       | Required     | Requests go directly from the browser to Anthropic           |
| OpenAI                       | `gpt-4.1-mini`                            | Required     | Requests go directly from the browser to OpenAI              |
| Google Gemini                | `gemini-2.5-flash`                        | Required     | Requests go directly from the browser to Google              |
| OpenRouter                   | `openai/gpt-4.1-mini`                     | Required     | Requests go directly from the browser to OpenRouter          |
| Custom OpenAI-compatible URL | `llama3.2`                                | Optional     | For local or self-hosted servers such as Ollama or LM Studio |

### Free Local AI

Free Local AI is the default provider. It uses `@mlc-ai/web-llm` to run the Qwen2.5-Coder 1.5B Instruct model entirely on the user's device.

- The model is not downloaded on page load. It is fetched on first activation (approximately 1.1 GB, one-time), then reused from browser cache.
- WebGPU is required. If the browser or GPU is unsupported, the settings UI explains the limitation and suggests switching to a bring-your-own-key provider.
- Prompts and model output stay on the device because inference runs locally.

### Bring Your Own Key

- Choose Anthropic, OpenAI, Google Gemini, OpenRouter, or a custom OpenAI-compatible base URL (for example `http://localhost:11434/v1` for Ollama or `http://localhost:1234/v1` for LM Studio).
- Model selection includes catalog options with context and pricing information, plus support for custom model IDs where applicable.
- API keys are kept in memory by default. They are written to `localStorage` only when **Remember on this device** is explicitly enabled.
- Keys are sent only from the browser directly to the selected provider. They are never logged, placed in URLs, or sent through a SpecLens backend, because no backend exists.
- Long specifications are summarized into compact context and processed in chunks rather than sending the raw specification file.

## License

This project is licensed under the **MIT License**. See [LICENSE](LICENSE) for the full text.

Copyright (c) 2026 SpecLens contributors.
