/**
 * Framework-free diagram export helpers.
 *
 * The React menu lives in `src/ui/diagram/ExportMenu.tsx` and only owns UI
 * state. Everything here takes a DOM element plus plain options and can be
 * unit tested without React.
 *
 * The capture target is the React Flow viewport (`.react-flow__viewport`).
 * `getNodesBounds` + `getViewportForBounds` give us a transform that fits the
 * *whole* graph into the output canvas, no matter how the user has panned or
 * zoomed the live diagram.
 */

import {
  getNodesBounds,
  getViewportForBounds,
  type Node as FlowNode,
  type Rect,
  type Viewport,
} from '@xyflow/react'

export type ExportFormat = 'png' | 'svg' | 'pdf'
export type PngScale = 1 | 2 | 4
export type ExportBackground = 'transparent' | 'white' | 'dark'
export type PdfPageSize = 'fit' | 'a4-landscape'

/** Browser canvases get unreliable above these sizes (Safari is stricter). */
export const PNG_MAX_DIMENSION = 8192
export const PNG_MAX_PIXELS = 32 * 1024 * 1024
/** Breathing room, in diagram pixels, around the exported graph. */
export const EXPORT_PADDING = 32
/** jsPDF/PDF readers reject pages larger than 14400 pt (200 in). */
export const PDF_MAX_PAGE_POINTS = 14400

const EXPORT_MIN_ZOOM = 0.05
const EXPORT_MAX_ZOOM = 8
const EXPORT_FORMATS: readonly ExportFormat[] = ['png', 'svg', 'pdf']
const BACKGROUNDS: readonly ExportBackground[] = [
  'transparent',
  'white',
  'dark',
]
const PDF_PAGE_SIZES: readonly PdfPageSize[] = ['fit', 'a4-landscape']

const EXTENSIONS: Record<ExportFormat, string> = {
  png: 'png',
  svg: 'svg',
  pdf: 'pdf',
}

/**
 * Elements that are chrome rather than diagram content. They normally live
 * outside the React Flow viewport, but keeping the filter makes the export
 * robust if a caller captures a larger container.
 */
const EXCLUDED_SELECTOR =
  '.react-flow__minimap, .react-flow__controls, .react-flow__panel, .react-flow__attribution'

export type ExportDiagramOptions = {
  format: ExportFormat
  /**
   * Graph nodes shown on the canvas. Parent/child positions are resolved, so
   * callers can pass exactly what they render.
   */
  nodes: FlowNode[]
  apiTitle: string
  apiVersion?: string
  /** Diagram view name, e.g. `schema-graph` or `endpoint-map`. */
  view: string
  /** Injectable clock so filenames and headers are deterministic in tests. */
  date?: Date
  /** PNG scale. Ignored by SVG and PDF (PDF picks an internal print scale). */
  scale?: PngScale
  /** PNG background. SVG stays transparent; PDF is always white. */
  background?: ExportBackground
  /** PDF page layout. Defaults to a page sized to the diagram. */
  pdfPageSize?: PdfPageSize
  /** Padding around the graph in output pixels. Defaults to 32. */
  padding?: number
}

export type ResolvedExportOptions = {
  format: ExportFormat
  nodes: FlowNode[]
  apiTitle: string
  apiVersion: string
  view: string
  date: Date
  scale: PngScale
  background: ExportBackground
  pdfPageSize: PdfPageSize
  padding: number
}

export type ExportResult = {
  filename: string
  format: ExportFormat
  /** Set for PNG/SVG. */
  dataUrl?: string
  /** Set for PDF. */
  blob?: Blob
  width: number
  height: number
}

export type ExportLayout = {
  bounds: Rect
  /** Output canvas width in pixels. */
  width: number
  /** Output canvas height in pixels. */
  height: number
  viewport: Viewport
  /** CSS transform applied to the cloned viewport during capture. */
  transform: string
}

export type PngCanvasCheck =
  | { ok: true; width: number; height: number }
  | {
      ok: false
      width: number
      height: number
      reason: 'dimension' | 'pixels'
    }

export class ExportValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ExportValidationError'
  }
}

export class ExportTooLargeError extends Error {
  readonly width: number
  readonly height: number
  readonly maxDimension = PNG_MAX_DIMENSION
  readonly maxPixels = PNG_MAX_PIXELS

  constructor(width: number, height: number) {
    super(
      `This diagram needs a ${formatNumber(width)} × ${formatNumber(height)} px canvas. ` +
        `Browsers cannot reliably export images above ${formatNumber(PNG_MAX_DIMENSION)} px per side ` +
        `or ${formatNumber(PNG_MAX_PIXELS)} pixels. Try a lower scale, or export as SVG instead — ` +
        'vector output has no fixed pixel size.',
    )
    this.name = 'ExportTooLargeError'
    this.width = width
    this.height = height
  }
}

/* -------------------------------------------------------------------------- */
/* Naming                                                                     */
/* -------------------------------------------------------------------------- */

function formatNumber(value: number): string {
  return value.toLocaleString('en-US')
}

/** Make a filesystem-safe slug that keeps Unicode letters and numbers. */
export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}

/** Local calendar date in `YYYY-MM-DD` form. */
export function formatExportDate(date: Date = new Date()): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new ExportValidationError('The export date is not a valid date.')
  }

  const pad = (value: number) => String(value).padStart(2, '0')
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(
    date.getMonth() + 1,
  )}-${pad(date.getDate())}`
}

/** `<api-title>-<view>-<date>.<ext>` */
export function buildExportFilename(params: {
  apiTitle: string
  view: string
  format: ExportFormat
  date?: Date
}): string {
  const extension = EXTENSIONS[params.format]
  if (!extension) {
    throw new ExportValidationError(
      `Unsupported export format "${String(params.format)}". Use PNG, SVG, or PDF.`,
    )
  }

  const title = slugify(params.apiTitle) || 'api'
  const view = slugify(params.view) || 'diagram'
  return `${title}-${view}-${formatExportDate(params.date)}.${extension}`
}

/* -------------------------------------------------------------------------- */
/* Options validation                                                         */
/* -------------------------------------------------------------------------- */

function isFormat(value: unknown): value is ExportFormat {
  return (
    typeof value === 'string' &&
    (EXPORT_FORMATS as readonly string[]).includes(value)
  )
}

function isPngScale(value: unknown): value is PngScale {
  return value === 1 || value === 2 || value === 4
}

function isBackground(value: unknown): value is ExportBackground {
  return (
    typeof value === 'string' &&
    (BACKGROUNDS as readonly string[]).includes(value)
  )
}

function isPdfPageSize(value: unknown): value is PdfPageSize {
  return (
    typeof value === 'string' &&
    (PDF_PAGE_SIZES as readonly string[]).includes(value)
  )
}

/**
 * Validate and fill defaults for an export request.
 *
 * Throws {@link ExportValidationError} with a message that is safe to show in
 * a toast.
 */
export function validateExportOptions(
  options: ExportDiagramOptions,
): ResolvedExportOptions {
  if (!options || typeof options !== 'object') {
    throw new ExportValidationError('Choose an export format first.')
  }

  if (!isFormat(options.format)) {
    throw new ExportValidationError(
      `Unsupported export format "${String(options.format)}". Choose PNG, SVG, or PDF.`,
    )
  }

  if (!Array.isArray(options.nodes)) {
    throw new ExportValidationError('Pass the diagram nodes when exporting.')
  }

  if (options.nodes.length === 0) {
    throw new ExportValidationError(
      'There are no visible nodes to export. Adjust the filters and try again.',
    )
  }

  for (const node of options.nodes) {
    if (
      !node ||
      typeof node.id !== 'string' ||
      !node.position ||
      !Number.isFinite(node.position.x) ||
      !Number.isFinite(node.position.y)
    ) {
      throw new ExportValidationError(
        'One of the diagram nodes has no usable position.',
      )
    }
  }

  if (typeof options.apiTitle !== 'string') {
    throw new ExportValidationError('The API title must be a string.')
  }

  if (
    options.apiVersion !== undefined &&
    typeof options.apiVersion !== 'string'
  ) {
    throw new ExportValidationError('The API version must be a string.')
  }

  if (typeof options.view !== 'string' || options.view.trim() === '') {
    throw new ExportValidationError('The diagram view name is required.')
  }

  const scale = options.scale ?? 1
  if (!isPngScale(scale)) {
    throw new ExportValidationError(
      `Choose a PNG scale of 1×, 2×, or 4× (received ${String(scale)}).`,
    )
  }

  const background = options.background ?? 'transparent'
  if (!isBackground(background)) {
    throw new ExportValidationError(
      `Choose a PNG background of transparent, white, or dark (received ${String(
        background,
      )}).`,
    )
  }

  const pdfPageSize = options.pdfPageSize ?? 'fit'
  if (!isPdfPageSize(pdfPageSize)) {
    throw new ExportValidationError(
      `Choose a PDF page size of fit or A4 landscape (received ${String(
        pdfPageSize,
      )}).`,
    )
  }

  const padding = options.padding ?? EXPORT_PADDING
  if (!Number.isFinite(padding) || padding < 0) {
    throw new ExportValidationError(
      'Export padding must be a finite number of pixels.',
    )
  }

  const date = options.date ?? new Date()
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new ExportValidationError('The export date is not a valid date.')
  }

  return {
    format: options.format,
    nodes: options.nodes,
    apiTitle: options.apiTitle,
    apiVersion: options.apiVersion ?? '',
    view: options.view,
    date,
    scale,
    background,
    pdfPageSize,
    padding,
  }
}

/* -------------------------------------------------------------------------- */
/* Geometry                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * React Flow stores child positions relative to their parent. Resolve them to
 * absolute coordinates before asking `getNodesBounds` for the graph extent.
 */
export function toAbsoluteNodes(nodes: FlowNode[]): FlowNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const cache = new Map<string, { x: number; y: number }>()

  function resolve(
    node: FlowNode,
    visiting: Set<string>,
  ): { x: number; y: number } {
    const cached = cache.get(node.id)
    if (cached) return cached

    const relative = { x: node.position.x, y: node.position.y }
    if (!node.parentId || visiting.has(node.id)) {
      cache.set(node.id, relative)
      return relative
    }

    const parent = byId.get(node.parentId)
    if (!parent) {
      cache.set(node.id, relative)
      return relative
    }

    visiting.add(node.id)
    const parentPosition = resolve(parent, visiting)
    visiting.delete(node.id)

    const absolute = {
      x: parentPosition.x + relative.x,
      y: parentPosition.y + relative.y,
    }
    cache.set(node.id, absolute)
    return absolute
  }

  return nodes.map((node) => {
    const position = resolve(node, new Set())
    return position.x === node.position.x && position.y === node.position.y
      ? node
      : { ...node, position }
  })
}

/** Bounding box of every visible node, including nested children. */
export function computeDiagramBounds(nodes: FlowNode[]): Rect {
  const bounds = getNodesBounds(toAbsoluteNodes(nodes))

  if (
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height) ||
    bounds.width <= 0 ||
    bounds.height <= 0
  ) {
    throw new ExportValidationError(
      'The diagram has no measurable content to export.',
    )
  }

  return bounds
}

/**
 * Compute the capture canvas and the viewport transform that fits the full
 * diagram. `scale` multiplies both the canvas and the transform, so a 2× export
 * is the same layout at higher resolution.
 */
export function computeExportLayout(
  nodes: FlowNode[],
  scale: number = 1,
  padding: number = EXPORT_PADDING,
): ExportLayout {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new ExportValidationError('Export scale must be a positive number.')
  }
  if (!Number.isFinite(padding) || padding < 0) {
    throw new ExportValidationError(
      'Export padding must be a finite number of pixels.',
    )
  }

  const bounds = computeDiagramBounds(nodes)
  const baseWidth = Math.ceil(bounds.width) + padding * 2
  const baseHeight = Math.ceil(bounds.height) + padding * 2
  const width = Math.max(1, Math.round(baseWidth * scale))
  const height = Math.max(1, Math.round(baseHeight * scale))

  const viewport = getViewportForBounds(
    bounds,
    width,
    height,
    EXPORT_MIN_ZOOM,
    EXPORT_MAX_ZOOM,
    padding * scale,
  )

  return {
    bounds,
    width,
    height,
    viewport,
    transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
  }
}

/** Check whether a proposed PNG canvas is within browser-safe limits. */
export function checkPngCanvasSize(
  width: number,
  height: number,
): PngCanvasCheck {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new ExportValidationError('The PNG canvas size is invalid.')
  }

  if (width > PNG_MAX_DIMENSION || height > PNG_MAX_DIMENSION) {
    return { ok: false, width, height, reason: 'dimension' }
  }

  if (width * height > PNG_MAX_PIXELS) {
    return { ok: false, width, height, reason: 'pixels' }
  }

  return { ok: true, width, height }
}

/**
 * Filter passed to html-to-image. Minimap, controls, panels (including the
 * React Flow attribution), and anything marked `data-export-exclude` are
 * dropped from the clone.
 */
export function includeExportNode(node: Node): boolean {
  // html-to-image recurses through text and comment nodes too.
  if (node.nodeType !== 1) return true

  const element = node as HTMLElement
  if (element.dataset?.exportExclude === 'true') return false
  if (typeof element.matches !== 'function') return true

  return !element.matches(EXCLUDED_SELECTOR)
}

/* -------------------------------------------------------------------------- */
/* Rendering                                                                  */
/* -------------------------------------------------------------------------- */

function backgroundFor(background: ExportBackground): string | undefined {
  if (background === 'white') return '#ffffff'
  if (background === 'dark') return '#020617'
  return undefined
}

function captureStyle(layout: ExportLayout): Partial<CSSStyleDeclaration> {
  return {
    width: `${layout.width}px`,
    height: `${layout.height}px`,
    transform: layout.transform,
    transformOrigin: 'top left',
  }
}

type PngRender = {
  dataUrl: string
  width: number
  height: number
}

async function renderPng(
  element: HTMLElement,
  nodes: FlowNode[],
  padding: number,
  scale: number,
  background: ExportBackground,
  enforceCanvasLimit: boolean,
): Promise<PngRender> {
  const layout = computeExportLayout(nodes, scale, padding)

  if (enforceCanvasLimit) {
    const check = checkPngCanvasSize(layout.width, layout.height)
    if (!check.ok) {
      throw new ExportTooLargeError(layout.width, layout.height)
    }
  }

  // Loaded lazily so the diagram view does not pay for the rasterizer upfront.
  const { toPng } = await import('html-to-image')

  const dataUrl = await toPng(element, {
    width: layout.width,
    height: layout.height,
    // Our scale is the only multiplier; avoid devicePixelRatio surprises.
    pixelRatio: 1,
    backgroundColor: backgroundFor(background),
    style: captureStyle(layout),
    filter: includeExportNode,
    // The size check above is the real guard; do not silently downscale.
    skipAutoScale: true,
  })

  return { dataUrl, width: layout.width, height: layout.height }
}

type SvgRender = {
  dataUrl: string
  width: number
  height: number
}

async function renderSvg(
  element: HTMLElement,
  nodes: FlowNode[],
  padding: number,
): Promise<SvgRender> {
  // SVG is resolution independent, so a 1× canvas is the natural size.
  const layout = computeExportLayout(nodes, 1, padding)
  const { toSvg } = await import('html-to-image')

  // html-to-image inlines computed styles and embeds webfont CSS. That keeps
  // React Flow's SVG edge dashes, colours, markers, and the UI font stack.
  const dataUrl = await toSvg(element, {
    width: layout.width,
    height: layout.height,
    style: captureStyle(layout),
    filter: includeExportNode,
    skipAutoScale: true,
  })

  return { dataUrl, width: layout.width, height: layout.height }
}

/* -------------------------------------------------------------------------- */
/* PDF                                                                        */
/* -------------------------------------------------------------------------- */

type JsPdfDocument = import('jspdf').jsPDF

function pdfRasterScale(baseWidth: number, baseHeight: number): number {
  const limit = Math.min(
    2,
    PNG_MAX_DIMENSION / Math.max(1, baseWidth),
    PNG_MAX_DIMENSION / Math.max(1, baseHeight),
    Math.sqrt(PNG_MAX_PIXELS / Math.max(1, baseWidth * baseHeight)),
  )
  return Math.max(0.05, limit)
}

function truncateText(value: string, max: number): string {
  const trimmed = value.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed
}

function addPdfHeader(
  pdf: JsPdfDocument,
  params: {
    title: string
    version: string
    view: string
    date: string
    x: number
    y: number
    width: number
    fontScale: number
  },
): number {
  const { x, y, width, fontScale } = params
  const titleSize = 16 * fontScale
  const metaSize = 9 * fontScale

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(titleSize)
  pdf.setTextColor(15, 23, 42)
  pdf.text(truncateText(params.title || 'API', 84), x, y + titleSize)

  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(metaSize)
  pdf.setTextColor(100, 116, 139)
  pdf.text(
    `Version ${params.version || '—'} · ${params.view} · Exported ${params.date}`,
    x,
    y + titleSize + metaSize + 3 * fontScale,
  )

  const lineY = y + titleSize + metaSize * 2 + 7 * fontScale
  pdf.setDrawColor(226, 232, 240)
  pdf.setLineWidth(0.5)
  pdf.line(x, lineY, x + width, lineY)

  return titleSize + metaSize * 2 + 12 * fontScale
}

type PdfRender = {
  blob: Blob
  width: number
  height: number
}

async function renderPdf(
  element: HTMLElement,
  options: ResolvedExportOptions,
): Promise<PdfRender> {
  const base = computeExportLayout(options.nodes, 1, options.padding)
  const rasterScale = pdfRasterScale(base.width, base.height)

  // White raster keeps transparent node backgrounds from turning black in PDF.
  const raster = await renderPng(
    element,
    options.nodes,
    options.padding,
    rasterScale,
    'white',
    false,
  )

  // One diagram pixel maps to one PDF point at 1×.
  const contentWidth = raster.width / rasterScale
  const contentHeight = raster.height / rasterScale
  return buildPdf(raster.dataUrl, contentWidth, contentHeight, options)
}

type PdfPageOptions = {
  apiTitle: string
  apiVersion: string
  view: string
  date: Date
  pdfPageSize: PdfPageSize
}

async function buildPdf(
  rasterDataUrl: string,
  contentWidth: number,
  contentHeight: number,
  options: PdfPageOptions,
): Promise<PdfRender> {
  const date = formatExportDate(options.date)
  const view = options.view.replace(/-/g, ' ')

  const { jsPDF } = await import('jspdf')

  if (options.pdfPageSize === 'a4-landscape') {
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: 'a4',
    })

    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    const margin = 32
    const headerHeight = addPdfHeader(pdf, {
      title: options.apiTitle,
      version: options.apiVersion,
      view,
      date,
      x: margin,
      y: margin,
      width: pageWidth - margin * 2,
      fontScale: 1,
    })

    const availableWidth = pageWidth - margin * 2
    const availableHeight = pageHeight - margin * 2 - headerHeight
    const fit = Math.min(
      availableWidth / contentWidth,
      availableHeight / contentHeight,
    )
    const drawWidth = contentWidth * fit
    const drawHeight = contentHeight * fit

    pdf.addImage(
      rasterDataUrl,
      'PNG',
      margin + (availableWidth - drawWidth) / 2,
      margin + headerHeight,
      drawWidth,
      drawHeight,
    )
    pdf.setProperties({
      title: options.apiTitle,
      subject: `${options.view} diagram`,
      creator: 'SpecLens',
    })

    return {
      blob: pdf.output('blob'),
      width: pageWidth,
      height: pageHeight,
    }
  }

  // Fit: the page grows with the diagram, capped at the PDF maximum page size.
  const margin = 24
  const headerHeight = 52
  const rawPageWidth = contentWidth + margin * 2
  const rawPageHeight = contentHeight + margin * 2 + headerHeight
  const shrink = Math.min(
    1,
    PDF_MAX_PAGE_POINTS / rawPageWidth,
    PDF_MAX_PAGE_POINTS / rawPageHeight,
  )
  const pageWidth = rawPageWidth * shrink
  const pageHeight = rawPageHeight * shrink

  const pdf = new jsPDF({
    orientation: pageWidth >= pageHeight ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [pageWidth, pageHeight],
  })

  const scaledMargin = margin * shrink
  const scaledHeaderHeight = headerHeight * shrink
  addPdfHeader(pdf, {
    title: options.apiTitle,
    version: options.apiVersion,
    view,
    date,
    x: scaledMargin,
    y: scaledMargin,
    width: pageWidth - scaledMargin * 2,
    fontScale: Math.max(0.6, shrink),
  })

  pdf.addImage(
    rasterDataUrl,
    'PNG',
    scaledMargin,
    scaledMargin + scaledHeaderHeight,
    contentWidth * shrink,
    contentHeight * shrink,
  )
  pdf.setProperties({
    title: options.apiTitle,
    subject: `${options.view} diagram`,
    creator: 'SpecLens',
  })

  return {
    blob: pdf.output('blob'),
    width: pageWidth,
    height: pageHeight,
  }
}

/* -------------------------------------------------------------------------- */
/* Public entry points                                                        */
/* -------------------------------------------------------------------------- */

/**
 * Render and return an export. The caller decides when to download it, which
 * keeps this usable from tests and from the menu's progress state.
 */
export async function exportDiagram(
  element: HTMLElement,
  options: ExportDiagramOptions,
): Promise<ExportResult> {
  if (!element) {
    throw new ExportValidationError(
      'The diagram canvas is not available yet. Wait for it to render, then try again.',
    )
  }

  const resolved = validateExportOptions(options)
  const filename = buildExportFilename({
    apiTitle: resolved.apiTitle,
    view: resolved.view,
    format: resolved.format,
    date: resolved.date,
  })

  if (resolved.format === 'png') {
    const result = await renderPng(
      element,
      resolved.nodes,
      resolved.padding,
      resolved.scale,
      resolved.background,
      true,
    )
    return {
      filename,
      format: 'png',
      dataUrl: result.dataUrl,
      width: result.width,
      height: result.height,
    }
  }

  if (resolved.format === 'svg') {
    const result = await renderSvg(element, resolved.nodes, resolved.padding)
    return {
      filename,
      format: 'svg',
      dataUrl: result.dataUrl,
      width: result.width,
      height: result.height,
    }
  }

  const result = await renderPdf(element, resolved)
  return {
    filename,
    format: 'pdf',
    blob: result.blob,
    width: result.width,
    height: result.height,
  }
}

/* -------------------------------------------------------------------------- */
/* Generic element export (e.g. a rendered Mermaid diagram)                   */
/* -------------------------------------------------------------------------- */

export type ElementExportOptions = {
  format: ExportFormat
  apiTitle: string
  apiVersion?: string
  view: string
  date?: Date
  scale?: PngScale
  background?: ExportBackground
  pdfPageSize?: PdfPageSize
  padding?: number
}

/** Fit an arbitrary rendered element (not a React Flow graph) into a canvas. */
export function computeElementLayout(
  element: HTMLElement,
  scale = 1,
  padding = EXPORT_PADDING,
): ExportLayout {
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new ExportValidationError('Export scale must be a positive number.')
  }
  if (!Number.isFinite(padding) || padding < 0) {
    throw new ExportValidationError(
      'Export padding must be a finite number of pixels.',
    )
  }

  const rect = element.getBoundingClientRect()
  let width = rect.width
  let height = rect.height

  if (!Number.isFinite(width) || width <= 0) {
    width = element.scrollWidth || element.clientWidth
  }
  if (!Number.isFinite(height) || height <= 0) {
    height = element.scrollHeight || element.clientHeight
  }

  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(height) ||
    height <= 0
  ) {
    throw new ExportValidationError(
      'The diagram is not visible yet. Wait for it to render, then try again.',
    )
  }

  const baseWidth = Math.ceil(width)
  const baseHeight = Math.ceil(height)
  const canvasWidth = Math.max(1, Math.round((baseWidth + padding * 2) * scale))
  const canvasHeight = Math.max(
    1,
    Math.round((baseHeight + padding * 2) * scale),
  )
  const offset = padding * scale

  return {
    bounds: { x: 0, y: 0, width: baseWidth, height: baseHeight },
    width: canvasWidth,
    height: canvasHeight,
    viewport: { x: offset, y: offset, zoom: scale },
    transform: `translate(${offset}px, ${offset}px) scale(${scale})`,
  }
}

function validateElementExportOptions(
  options: ElementExportOptions,
): Omit<ResolvedExportOptions, 'nodes'> {
  if (!options || typeof options !== 'object') {
    throw new ExportValidationError('Choose an export format first.')
  }
  if (!isFormat(options.format)) {
    throw new ExportValidationError(
      `Unsupported export format "${String(options.format)}". Choose PNG, SVG, or PDF.`,
    )
  }
  if (typeof options.apiTitle !== 'string') {
    throw new ExportValidationError('The API title must be a string.')
  }
  if (
    options.apiVersion !== undefined &&
    typeof options.apiVersion !== 'string'
  ) {
    throw new ExportValidationError('The API version must be a string.')
  }
  if (typeof options.view !== 'string' || options.view.trim() === '') {
    throw new ExportValidationError('The diagram view name is required.')
  }

  const scale = options.scale ?? 1
  if (!isPngScale(scale)) {
    throw new ExportValidationError(
      `Choose a PNG scale of 1×, 2×, or 4× (received ${String(scale)}).`,
    )
  }
  const background = options.background ?? 'transparent'
  if (!isBackground(background)) {
    throw new ExportValidationError(
      'Choose a PNG background of transparent, white, or dark.',
    )
  }
  const pdfPageSize = options.pdfPageSize ?? 'fit'
  if (!isPdfPageSize(pdfPageSize)) {
    throw new ExportValidationError(
      'Choose a PDF page size of fit or A4 landscape.',
    )
  }
  const padding = options.padding ?? EXPORT_PADDING
  if (!Number.isFinite(padding) || padding < 0) {
    throw new ExportValidationError(
      'Export padding must be a finite number of pixels.',
    )
  }
  const date = options.date ?? new Date()
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new ExportValidationError('The export date is not a valid date.')
  }

  return {
    format: options.format,
    apiTitle: options.apiTitle,
    apiVersion: options.apiVersion ?? '',
    view: options.view,
    date,
    scale,
    background,
    pdfPageSize,
    padding,
  }
}

/**
 * Export a rendered element (such as a Mermaid SVG) using the same formats and
 * limits as the diagram export. The element is captured at its natural size.
 */
export async function exportElement(
  element: HTMLElement,
  options: ElementExportOptions,
): Promise<ExportResult> {
  if (!element) {
    throw new ExportValidationError(
      'The diagram is not available yet. Wait for it to render, then try again.',
    )
  }

  const resolved = validateElementExportOptions(options)
  const filename = buildExportFilename({
    apiTitle: resolved.apiTitle,
    view: resolved.view,
    format: resolved.format,
    date: resolved.date,
  })

  if (resolved.format === 'png') {
    const layout = computeElementLayout(
      element,
      resolved.scale,
      resolved.padding,
    )
    const check = checkPngCanvasSize(layout.width, layout.height)
    if (!check.ok) {
      throw new ExportTooLargeError(layout.width, layout.height)
    }

    const { toPng } = await import('html-to-image')
    const dataUrl = await toPng(element, {
      width: layout.width,
      height: layout.height,
      pixelRatio: 1,
      backgroundColor: backgroundFor(resolved.background),
      style: captureStyle(layout),
      filter: includeExportNode,
      skipAutoScale: true,
    })
    return {
      filename,
      format: 'png',
      dataUrl,
      width: layout.width,
      height: layout.height,
    }
  }

  if (resolved.format === 'svg') {
    const layout = computeElementLayout(element, 1, resolved.padding)
    const { toSvg } = await import('html-to-image')
    const dataUrl = await toSvg(element, {
      width: layout.width,
      height: layout.height,
      style: captureStyle(layout),
      filter: includeExportNode,
      skipAutoScale: true,
    })
    return {
      filename,
      format: 'svg',
      dataUrl,
      width: layout.width,
      height: layout.height,
    }
  }

  const base = computeElementLayout(element, 1, resolved.padding)
  const rasterScale = pdfRasterScale(base.width, base.height)
  const rasterLayout = computeElementLayout(
    element,
    rasterScale,
    resolved.padding,
  )
  const { toPng } = await import('html-to-image')
  const dataUrl = await toPng(element, {
    width: rasterLayout.width,
    height: rasterLayout.height,
    pixelRatio: 1,
    backgroundColor: '#ffffff',
    style: captureStyle(rasterLayout),
    filter: includeExportNode,
    skipAutoScale: true,
  })

  const pdf = await buildPdf(
    dataUrl,
    rasterLayout.width / rasterScale,
    rasterLayout.height / rasterScale,
    resolved,
  )
  return {
    filename,
    format: 'pdf',
    blob: pdf.blob,
    width: pdf.width,
    height: pdf.height,
  }
}

/**
 * Trigger a browser download for an export result.
 *
 * Data URLs are turned into Blobs first: very large graph exports can exceed
 * Chromium's anchor-`href` limit, which otherwise produces an empty download.
 */
export async function downloadExport(result: ExportResult): Promise<void> {
  let blob = result.blob

  if (!blob && result.dataUrl) {
    const response = await fetch(result.dataUrl)
    blob = await response.blob()
  }

  if (!blob) {
    throw new ExportValidationError('The export produced no file.')
  }

  const href = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.download = result.filename
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()

  // Keep the URL alive long enough for large downloads to start.
  window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
}
