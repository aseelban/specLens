/**
 * English UI copy for SpecLens, grouped by area.
 * Components import the section they render (for example `explorer as en`).
 */

export const app = {
  errorKind: {
    invalid: 'Invalid specification',
    unsupported: 'Not supported yet',
    unresolved: 'Missing reference',
  },
  loading: {
    status: 'Parsing and validating the spec…',
    progressLabel: 'Spec loading progress',
    preparingWorker: 'Preparing the worker…',
    workerNote:
      'Parsing and model building run in a background worker, so large documents (5–20 MB) do not freeze this page.',
  },
  error: {
    kicker: 'Could not load this spec',
    heading: 'Fix these problems and try again',
    validatePrefix: 'SpecLens could not validate',
    validateSuffix: '. The document stays in your browser.',
    loadDifferentSpec: 'Load a different spec',
  },
} as const

export const imagePreview = {
  defaultTitle: 'Image preview',
  zoom: 'Zoom',
  zoomOut: 'Zoom out',
  resetZoom: 'Reset zoom',
  zoomIn: 'Zoom in',
  close: 'Close image preview',
} as const

export const worker = {
  starting: 'Starting…',
  cancelled: 'The worker request was cancelled.',
  unsupported:
    'This browser does not support Web Workers, so the spec cannot be parsed in the background.',
  startFailed: (message: string) =>
    `The spec worker could not start: ${message}`,
  unexpectedMessage: 'The spec worker sent an unexpected message.',
  crashed: 'The spec worker crashed.',
  layoutWithoutSpec: 'Load a spec before laying out the diagram.',
  contextWithoutSpec: 'Load a spec before requesting endpoint context.',
} as const

export const input = {
  appName: 'SpecLens',
  githubLabel: 'GitHub',
  switchToLightTheme: 'Switch to light theme',
  switchToDarkTheme: 'Switch to dark theme',
  heroHeading: 'Turn complex OpenAPI specs into visual clarity',
  heroDescription:
    'Explore interactive schema diagrams and clear AI-powered explanations for developers and business teams, open-source and fully browser-based.',
  capabilities: {
    clientSide: {
      title: '100% Client-Side',
      description: 'Specs are parsed and visualized entirely in your browser.',
    },
    localAi: {
      title: 'Browser Local AI',
      description: 'Run AI explanations privately on your device with WebGPU.',
    },
    byok: {
      title: 'Bring Your Own Key',
      description:
        'Use Anthropic, OpenAI, Gemini, OpenRouter, or your own endpoint.',
    },
  },
  inputMethodLabel: 'Spec input method',
  tabs: {
    upload: 'Upload File',
    paste: 'Paste Spec',
    url: 'Fetch URL',
  },
  upload: {
    ariaLabel: 'Upload spec file',
    dropPrefix: 'Drop your',
    jsonExtension: '.json',
    or: 'or',
    yamlExtension: '.yaml',
    dropSuffix: 'file here, or',
    clickToBrowse: 'click to browse',
    formatsHint: '.json · .yaml · .yml — read locally, never uploaded',
    fileInputLabel: 'Spec file input',
  },
  paste: {
    label: 'Paste a spec',
    placeholder: 'openapi: 3.0.3',
    submit: 'Visualize Spec',
  },
  url: {
    label: 'Spec URL',
    submit: 'Load from URL',
    hint: 'Fetched directly from your browser — the host must allow CORS.',
  },
  exampleButton: 'Try the Petstore example',
  loading: 'Loading spec…',
  sourceName: {
    moreFiles: (firstPath: string, count: number) =>
      `${firstPath} + ${count} more`,
  },
  errors: {
    invalidFileType:
      'Use a .json, .yaml, or .yml file, or paste the spec instead.',
    emptyFile:
      'That file is empty. Drop another file or paste the spec instead.',
    readFileFailed:
      'Could not read that file. Drop another file or paste the spec instead.',
    zipAlone: 'Upload a ZIP archive by itself, not together with other files.',
    readZipFailed:
      'Could not read that ZIP archive. Try again or upload the files instead.',
    fileNotSpec: (name: string) =>
      `"${name}" is not a .json, .yaml, or .yml file. Select only the spec files.`,
    emptyFileInList: (path: string) =>
      `"${path}" is empty. Remove it and try again.`,
    readFilesFailed:
      'Could not read those files. Try again or paste the spec instead.',
    dropFile: 'Drop a .json, .yaml, or .yml file, or paste the spec instead.',
    pasteEmpty: 'Paste a spec first.',
    urlEmpty: 'Enter a URL to load.',
    urlHttp: (status: number) =>
      `Could not load that URL (HTTP ${status}). Upload the file or paste the spec instead.`,
    urlEmptyDocument:
      'That URL returned an empty document. Upload the file or paste the spec instead.',
    urlFetchFailed:
      'Could not fetch that URL. Browsers block many cross-origin spec URLs (CORS) and offline requests fail the same way. Upload the file or paste the spec instead — those stay on this device.',
  },
} as const

export const explorer = {
  untagged: 'Untagged',
  noSummary: 'No summary',
  unknownType: 'unknown',
  parameters: 'Parameters',
  noParameters: 'No parameters.',
  name: 'Name',
  in: 'In',
  type: 'Type',
  required: 'Required',
  description: 'Description',
  deprecated: 'deprecated',
  yes: 'Yes',
  no: 'No',
  emptyValue: '—',
  requestBody: 'Request body',
  requiredTag: 'required',
  optionalTag: 'optional',
  noRequestBody: 'No request body.',
  anonymousSchema: 'This body uses an anonymous schema.',
  responses: 'Responses',
  noResponses: 'No responses documented.',
  noResponseDescription: 'No description',
  noResponseSchema: 'No schema documented for this response.',
  security: 'Security',
  noSecurity: 'No authentication requirements for this operation.',
  securityScopes: (scopes: string): string => `scopes: ${scopes}`,
  noEndpointSelected: 'No endpoint selected',
  chooseEndpointHint:
    'Choose an endpoint from the sidebar or clear the search filter.',
  operationId: (operationId: string): string => `operationId: ${operationId}`,
  endpointViewLabel: 'Endpoint view',
  overview: 'Overview',
  code: 'Code',
  versionSummary: (version: string, endpointCount: number): string =>
    `Version ${version} · ${endpointCount.toLocaleString()} endpoint${endpointCount === 1 ? '' : 's'}`,
  aiSettings: 'AI settings',
  switchToLightTheme: 'Switch to light theme',
  switchToDarkTheme: 'Switch to dark theme',
  loadDifferentSpec: 'Load different spec',
  confirmLoadTitle: 'Load a Different Spec?',
  confirmLoadMessage:
    'Starting a new specification will discard your current work. Are you sure you want to continue?',
  cancel: 'Cancel',
  startNewSpec: 'Start New Spec',
  searchEndpointsLabel: 'Search endpoints',
  searchPlaceholder: 'Search path, method, summary…',
  endpointCount: (shown: number, total: number): string =>
    `${shown.toLocaleString()} of ${total.toLocaleString()} endpoints`,
  filterHint: 'Type at least 3 characters to filter…',
  apiOverview: 'API Overview',
  endpointsListLabel: 'Endpoints',
  noEndpointsMatching: (query: string): string =>
    `No endpoints found matching '${query}'`,
  explorerViewLabel: 'Explorer view',
  details: 'Details',
  diagram: 'Diagram',
  ai: 'AI',
  loadingDiagram: 'Loading diagram…',
} as const

export const aiPanel = {
  defaultTitle: 'AI assistant',
  providerFallbackName: 'the selected provider',
  privacyNotice: (providerName: string) =>
    `Spec content (a compact summary, not the raw file) is sent to ${providerName}. Your key goes directly from your browser to the provider.`,

  featureExplainApiLabel: 'Explain this API',
  featureExplainApiHint:
    'A plain-language overview grouped by business feature.',
  featureExplainEndpointLabel: 'Explain this endpoint',
  featureExplainEndpointHint:
    'What it does, when to call it, and schema gotchas.',
  featureSuggestFlowsLabel: 'Suggest user flows',
  featureSuggestFlowsHint: 'Ordered user flows rendered as a Mermaid diagram.',

  analysisProgressAriaLabel: 'Analysis progress',
  chooseEndpointError: 'Choose an endpoint to explain.',
  activateLocalAiError:
    'Activate Free Local AI first (it downloads once, then runs on your device).',
  invalidSettingsError: 'Invalid AI settings.',
  requestCancelledError: 'Request cancelled.',
  requestFailedError: 'The request failed.',

  notConfiguredTitle: 'AI is not configured yet.',
  notConfiguredHint:
    'Choose a provider and add your API key to use these features.',
  openAiSettings: 'Open AI settings',

  providerModeAriaLabel: 'AI provider mode',
  freeLocalAiLabel: 'Free Local AI (No API Key)',
  byokLabel: 'Bring Your Own Key',

  featureGroupAriaLabel: 'AI feature',
  endpointLabel: 'Endpoint',

  tryAgain: 'Try again',
  generate: 'Generate',

  estimatedInput: (formattedTokens: string) =>
    `Estimated input: ~${formattedTokens} tokens`,
  providerAndModel: (providerName: string) =>
    `Provider: ${providerName} · Model:`,
  confirmPricing: (pricePerMillion: string, cost: string) =>
    `· Input ${pricePerMillion}/1M tokens · est. input cost ~$${cost}`,
  confirmPrivacyNotice: (providerName: string) =>
    `A compact summary of your spec will be sent to ${providerName}. Nothing passes through our servers.`,
  sendToProvider: 'Send to provider',
  cancel: 'Cancel',

  analyzingApi: 'Analyzing the API…',
  streamingResponse: 'Streaming response…',
  streamingPlaceholder: '…',

  diagramTypeAriaLabel: 'Diagram type',
  flowchart: 'Flowchart',
  sequence: 'Sequence',
  newRequest: 'New request',
} as const

export const aiSettings = {
  title: 'AI settings',
  subtitle: 'Free local AI (no key) or bring your own key. Change anytime.',
  closeSymbol: '×',
  closeButtonAriaLabel: 'Close AI settings',
  privacyNotice:
    'Your key and spec go directly from your browser to the provider you choose. Nothing passes through our servers.',
  modeGroupAriaLabel: 'AI mode',
  freeMode: 'Free Local AI (No API Key)',
  byokMode: 'Bring Your Own Key',
  byokTip:
    'Tip: You can get a free API key with no credit card required from Google AI Studio (Gemini) or OpenRouter.',
  providerLabel: 'Provider',
  apiKeyLabel: 'API key',
  modelLabel: 'Model',
  apiKeyRequired: 'Required',
  apiKeyOptional: 'Optional for local servers',
  loadingLiveCatalog: 'Loading live catalog…',
  liveCatalogCount: (count: number) => `Live catalog · ${count} models`,
  popularModels: 'Popular models',
  currentModelOption: (model: string) => `${model} — current`,
  customModelOption: 'Custom model…',
  customModelAriaLabel: 'Custom model ID',
  pricingDependsOnServer: 'Pricing depends on your server.',
  customModelPricing: 'Custom model — pricing is set by the provider.',
  customBaseUrlLabel: 'Custom base URL',
  baseUrlHelpIntro: 'Use the OpenAI-compatible base URL, for example Ollama at',
  baseUrlHelpMiddle: 'or LM Studio at',
  baseUrlHelpSuffix: '.',
  rememberLabel: 'Remember on this device',
  rememberDescription:
    "Stores the key in this browser's localStorage. Leave unchecked to keep it in memory only for this session.",
  clearKey: 'Clear key',
  cancel: 'Cancel',
  save: 'Save',
} as const

export const localAi = {
  cardTitle: 'Free Local AI',
  cardSubtitle: '(Browser-based — No API Key)',
  readyStatus: 'Local AI Ready',
  cachedDescriptionPrefix: 'This model is already downloaded in your browser.',
  cachedActivate: 'Activate',
  cachedDescriptionSuffix: 'to load it into memory — no download needed.',
  downloadNote:
    'Runs privately on your device using WebGPU. Requires a one-time ~1.1GB download cached in your browser.',
  nothingSent: 'Nothing is sent to a server.',
  activateLocalAi: 'Activate Local AI',
  activateAndDownload: 'Activate & Download Model',
  checkingSupport: 'Checking for WebGPU support…',
  downloading: 'Downloading model…',
  downloadProgressAriaLabel: 'Local model download progress',
  percent: (value: number) => `${value}%`,
  preparing: 'Preparing…',
  keepTabOpen: 'Keep this tab open while it downloads.',
  readyDescription:
    'The model is loaded and running locally. Unload it to free GPU/RAM when you are done.',
  unloadFromRam: 'Unload from RAM',
  errorFallback: 'The local model could not be loaded.',
  tryAgain: 'Try again',
  insufficientLimitsTitle:
    'Local In-Browser AI is not supported in this browser',
  insufficientLimitsPrefix: (currentLimit: number, requiredBuffers: number) =>
    `Your browser's WebGPU engine limits shader storage buffers to ${currentLimit} (${requiredBuffers} required by WebLLM)`,
  firefoxLimitationBefore: '—a known limitation in ',
  firefoxName: 'Firefox',
  firefoxLimitationAfter: ' and older integrated GPUs.',
  otherLimitation:
    '—a known limitation of some browsers and older integrated GPUs.',
  howToUseFreeLead: 'How to use AI for free:',
  howToUseFreeSwitchTo: 'Switch to',
  recommendedBrowsers: 'Chrome, Edge, or Brave',
  howToUseFreeAfterBrowsers: 'for local browser AI, or use the',
  byokLabel: 'Bring Your Own Key (BYOK)',
  howToUseFreeSuffix:
    'tab with a free API key from Google AI Studio (Gemini) or OpenRouter.',
  webgpuUnavailableTitle: 'WebGPU Hardware Acceleration Unavailable',
  webgpuUnavailableMessage:
    'Your current browser or device does not have WebGPU enabled. Please enable hardware acceleration in your browser settings, try a Chromium-based browser (Chrome/Edge), or switch to the BYOK (API Key) option.',
  switchToByok: 'Switch to API Key (BYOK)',
} as const

export const endpointCode = {
  snippetLanguage: 'Snippet language',
  languages: {
    fetch: 'fetch',
    axios: 'axios',
    reactQuery: 'React Query',
  },
  copied: 'Copied',
  copyCode: 'Copy code',
  copyJson: 'Copy JSON',
  mockData: 'Mock data',
  generateMockTitle: 'Generate example JSON from the response schema',
  generateMockUnavailableTitle:
    'This endpoint has no response schema to generate from',
  copyFailed: 'Copy failed. Select the text and copy it manually.',
  mockResponse: (status: string) => `${status} response`,
  mockSchemaName: (schemaName: string) => ` · ${schemaName}`,
  mockSeeded: ' · seeded',
  mockMissing:
    "This endpoint's success response has no schema, so there is nothing to generate.",
} as const

export const schemaTree = {
  moreValues: (count: number) => `+${count} more`,
  collapse: (name: string) => `Collapse ${name}`,
  expand: (name: string) => `Expand ${name}`,
  required: 'required',
  optional: 'optional',
  circular: 'circular',
  circularTitle:
    'This reference points back to a schema already open in the tree.',
  enum: 'enum',
  missingSchema: (name: string) =>
    `Schema “${name}” is not defined in this document.`,
  treeLabel: (name: string) => `Schema ${name}`,
} as const

export const mermaid = {
  renderFailed: 'The diagram could not be rendered.',
  diagramLabel: 'User flow diagram',
  rendering: 'Rendering diagram…',
} as const

export const diagram = {
  legend: {
    methodHeading: 'HTTP method',
    referenceHeading: 'Reference',
    required: 'required',
    array: 'array',
    optional: 'optional',
  },
  panel: {
    ariaLabel: 'Selected diagram node',
    kindSchema: 'Schema',
    kindTag: 'Tag',
    kindEndpoint: 'Endpoint',
    clearSelection: 'Clear selection',
    clearSymbol: '×',
    refitFocus: 'Re-fit focus',
    focusOnSchema: 'Focus on this schema',
    exitFocus: 'Exit focus',
    depth: 'Depth',
    depthHelp: 'Includes incoming and outgoing references up to this depth.',
    tagSummary: (count: number) =>
      `${count} endpoint${count === 1 ? '' : 's'} in this tag. The connected endpoints and schemas are highlighted.`,
    openEndpointDetails: 'Open endpoint details',
  },
  errors: {
    layoutFallback: 'The diagram could not be laid out.',
  },
  selection: {
    endpointLabel: (method: string, path: string) => `${method} ${path}`,
    tagLabel: (name: string) => `Tag · ${name}`,
    schemaLabel: (name: string) => `Schema · ${name}`,
    focusingPrefix: 'Focusing: ',
    clearFocusAria: 'Clear focus',
    clear: 'Clear ✕',
  },
  tabs: {
    ariaLabel: 'Diagram view',
    schemaGraph: 'Schema graph',
    endpointMap: 'Endpoint map',
  },
  toolbar: {
    searchLabel: 'Search diagram nodes',
    searchPlaceholder: 'Search nodes…',
    tag: 'Tag',
    allTags: 'All tags',
    focus: 'Focus',
    noFocus: 'No focus',
    depth: 'Depth',
    minSearchHint: 'Type at least 3 characters to filter…',
  },
  status: {
    layingOut: 'Laying out…',
    matchCount: (count: number) =>
      `${count.toLocaleString()} match${count === 1 ? '' : 'es'}`,
    nodeCount: (count: number) => `${count.toLocaleString()} nodes`,
    noMatches: (query: string) =>
      `No visible node matches “${query}”. Try another name or clear the tag/focus filters.`,
    layingOutDiagram: 'Laying out the diagram…',
  },
  banner: {
    clearFilters: 'Clear filters',
    retryLayout: 'Retry layout',
  },
  focusBanner: {
    prefix: 'Focused on ',
    upToDepth: (depth: number) => ` up to depth ${depth}.`,
    exitFocus: 'Exit focus',
  },
  empty: {
    title: 'No nodes to show',
    description: 'Adjust the tag filter or focus selection to widen the graph.',
  },
} as const

export const exportMenu = {
  errors: {
    withMessage: (message: string) => `Export failed: ${message}`,
    generic: 'Export failed. Please try again.',
    canvasLoading:
      'The diagram canvas is still loading. Wait for it to appear, then try again.',
    noNodes: 'There are no diagram nodes to export.',
  },
  toast: {
    downloaded: (filename: string) => `${filename} downloaded.`,
    dismiss: 'Dismiss notification',
    closeSymbol: '×',
  },
  aria: {
    exportDiagram: 'Export diagram',
    closeMenu: 'Close export menu',
  },
  trigger: {
    exporting: 'Exporting…',
    export: 'Export',
  },
  dialog: {
    title: 'Export diagram',
    subtitle: 'The full graph is captured, not just the visible area.',
    closeSymbol: '×',
  },
  tooLarge: {
    title: 'This diagram is too large for PNG',
    dimensions: (
      width: string,
      height: string,
      maxDimension: string,
      maxPixels: string,
    ) =>
      `${width} × ${height} px exceeds the ${maxDimension} px / ${maxPixels} pixel browser limit.`,
    exportSvgInstead: 'Export SVG instead',
    tryOneX: 'Try 1×',
  },
  png: {
    title: 'PNG',
    badge: 'Raster image',
    scale: 'Scale',
    scale1: '1×',
    scale2: '2×',
    scale4: '4×',
    background: 'Background',
    transparent: 'Transparent',
    white: 'White',
    dark: 'Dark',
    exportAria: 'Export PNG',
    exporting: 'Exporting PNG…',
    export: 'Export PNG',
  },
  svg: {
    title: 'SVG',
    badge: 'Vector',
    description: 'Keeps text and edge styles sharp at any size.',
    exportAria: 'Export SVG',
    exporting: 'Exporting SVG…',
    export: 'Export SVG',
  },
  pdf: {
    title: 'PDF',
    badge: 'Printable',
    pageSize: 'Page size',
    fitDiagram: 'Fit diagram',
    a4Landscape: 'A4 landscape',
    description: 'The header includes the API title, version, and export date.',
    exportAria: 'Export PDF',
    exporting: 'Exporting PDF…',
    export: 'Export PDF',
  },
} as const

export const diagramNodes = {
  endpoint: {
    noSummary: 'No summary',
  },
  schema: {
    required: 'required',
    noProperties: 'No properties',
    showFewerFields: 'Show fewer fields',
    showAllFields: 'Show all fields',
    showLess: 'Show less',
    moreFields: (count: number) => `+${count} more`,
  },
} as const
