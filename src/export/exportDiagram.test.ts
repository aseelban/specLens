import type { Node } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import {
  buildExportFilename,
  checkPngCanvasSize,
  computeExportLayout,
  ExportValidationError,
  formatExportDate,
  PNG_MAX_DIMENSION,
  slugify,
  validateExportOptions,
  type ExportDiagramOptions,
} from './exportDiagram.ts'

const nodes: Node[] = [
  {
    id: 'schema:Pet',
    position: { x: 40, y: 80 },
    width: 240,
    height: 148,
    data: {},
  },
]

function baseOptions(
  overrides: Partial<ExportDiagramOptions> = {},
): ExportDiagramOptions {
  return {
    format: 'png',
    nodes,
    apiTitle: 'Swagger Petstore',
    apiVersion: '1.0.0',
    view: 'schema-graph',
    ...overrides,
  }
}

describe('filename generation', () => {
  it('uses <api-title>-<view>-<date>.<ext>', () => {
    expect(
      buildExportFilename({
        apiTitle: 'Swagger Petstore',
        view: 'schema-graph',
        format: 'png',
        date: new Date(2026, 0, 5),
      }),
    ).toBe('swagger-petstore-schema-graph-2026-01-05.png')
  })

  it('changes the extension per format', () => {
    const date = new Date(2026, 11, 9)

    expect(
      buildExportFilename({
        apiTitle: 'Billing API',
        view: 'endpoint-map',
        format: 'svg',
        date,
      }),
    ).toBe('billing-api-endpoint-map-2026-12-09.svg')

    expect(
      buildExportFilename({
        apiTitle: 'Billing API',
        view: 'endpoint-map',
        format: 'pdf',
        date,
      }),
    ).toBe('billing-api-endpoint-map-2026-12-09.pdf')
  })

  it('slugifies punctuation, accents, and whitespace safely', () => {
    expect(slugify('  Café & Orders — API v2.1  ')).toBe('cafe-orders-api-v2-1')
    expect(
      buildExportFilename({
        apiTitle: 'Café & Orders — API v2.1',
        view: 'Schema Graph',
        format: 'svg',
        date: new Date(2026, 4, 1),
      }),
    ).toBe('cafe-orders-api-v2-1-schema-graph-2026-05-01.svg')
  })

  it('falls back to readable slugs for blank titles and views', () => {
    expect(
      buildExportFilename({
        apiTitle: '   ',
        view: '   ',
        format: 'png',
        date: new Date(2026, 0, 5),
      }),
    ).toBe('api-diagram-2026-01-05.png')
  })

  it('rejects unsupported formats and invalid dates', () => {
    expect(() =>
      buildExportFilename({
        apiTitle: 'Petstore',
        view: 'schema-graph',
        format: 'jpeg' as never,
      }),
    ).toThrow(ExportValidationError)

    expect(() => formatExportDate(new Date('not a date'))).toThrow(
      ExportValidationError,
    )
  })
})

describe('options validation', () => {
  it('fills in safe defaults', () => {
    const resolved = validateExportOptions(baseOptions())

    expect(resolved).toMatchObject({
      format: 'png',
      apiVersion: '1.0.0',
      scale: 1,
      background: 'transparent',
      pdfPageSize: 'fit',
      padding: 32,
    })
    expect(resolved.date).toBeInstanceOf(Date)
  })

  it('accepts every supported option combination', () => {
    for (const format of ['png', 'svg', 'pdf'] as const) {
      for (const scale of [1, 2, 4] as const) {
        for (const background of ['transparent', 'white', 'dark'] as const) {
          for (const pdfPageSize of ['fit', 'a4-landscape'] as const) {
            expect(() =>
              validateExportOptions(
                baseOptions({ format, scale, background, pdfPageSize }),
              ),
            ).not.toThrow()
          }
        }
      }
    }
  })

  it('rejects an unsupported format', () => {
    expect(() =>
      validateExportOptions(baseOptions({ format: 'webp' as never })),
    ).toThrow(/Unsupported export format/)
  })

  it('rejects an invalid PNG scale', () => {
    expect(() =>
      validateExportOptions(baseOptions({ scale: 3 as never })),
    ).toThrow(/PNG scale/)
  })

  it('rejects an invalid background', () => {
    expect(() =>
      validateExportOptions(baseOptions({ background: 'blue' as never })),
    ).toThrow(/PNG background/)
  })

  it('rejects an invalid PDF page size', () => {
    expect(() =>
      validateExportOptions(baseOptions({ pdfPageSize: 'letter' as never })),
    ).toThrow(/PDF page size/)
  })

  it('rejects an empty or malformed node list', () => {
    expect(() => validateExportOptions(baseOptions({ nodes: [] }))).toThrow(
      /no visible nodes/,
    )

    expect(() =>
      validateExportOptions(
        baseOptions({
          nodes: [{ id: 'broken', position: { x: 0 } }] as never,
        }),
      ),
    ).toThrow(/no usable position/)
  })

  it('rejects missing view names, negative padding, and bad dates', () => {
    expect(() => validateExportOptions(baseOptions({ view: '  ' }))).toThrow(
      /view name/,
    )

    expect(() => validateExportOptions(baseOptions({ padding: -1 }))).toThrow(
      /padding/,
    )

    expect(() =>
      validateExportOptions(baseOptions({ date: new Date('nope') })),
    ).toThrow(/export date/)
  })
})

describe('geometry and limits', () => {
  it('sizes the capture from the whole node bounds plus padding', () => {
    const layout = computeExportLayout(nodes, 1, 32)

    expect(layout.bounds).toMatchObject({
      x: 40,
      y: 80,
      width: 240,
      height: 148,
    })
    expect(layout.width).toBe(240 + 64)
    expect(layout.height).toBe(148 + 64)
  })

  it('multiplies the canvas and transform for higher PNG scales', () => {
    const one = computeExportLayout(nodes, 1, 32)
    const two = computeExportLayout(nodes, 2, 32)

    expect(two.width).toBe(one.width * 2)
    expect(two.height).toBe(one.height * 2)
    expect(two.viewport.zoom).toBeCloseTo(2, 5)
    expect(two.transform).toContain('scale(2')
  })

  it('flags canvases that exceed the browser-safe dimension or area', () => {
    expect(checkPngCanvasSize(1000, 1000).ok).toBe(true)

    const tooWide = checkPngCanvasSize(PNG_MAX_DIMENSION + 1, 100)
    expect(tooWide.ok).toBe(false)
    if (!tooWide.ok) expect(tooWide.reason).toBe('dimension')

    const tooManyPixels = checkPngCanvasSize(8000, 8000)
    expect(tooManyPixels.ok).toBe(false)
    if (!tooManyPixels.ok) expect(tooManyPixels.reason).toBe('pixels')
  })

  it('resolves parent-relative child positions before measuring', () => {
    const parent: Node = {
      id: 'tag:pets',
      position: { x: 100, y: 50 },
      width: 300,
      height: 200,
      data: {},
    }
    const child: Node = {
      id: 'endpoint:listPets',
      parentId: 'tag:pets',
      position: { x: 14, y: 48 },
      width: 220,
      height: 56,
      data: {},
    }

    const layout = computeExportLayout([parent, child], 1, 0)
    expect(layout.bounds).toMatchObject({
      x: 100,
      y: 50,
      width: 300,
      height: 200,
    })
  })
})
