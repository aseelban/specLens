/**
 * Minimal type declarations for `swagger2openapi`.
 *
 * The package ships no TypeScript types. We only use `convertObj`, which
 * converts an in-memory Swagger 2.0 object into an OpenAPI 3.0 object.
 */
declare module 'swagger2openapi' {
  export interface ConvertOptions {
    /** Target OpenAPI 3.x version, defaults to 3.0.0. */
    targetVersion?: string
    /** Apply small spec fixes while converting. */
    patch?: boolean
    /** Collect recoverable problems as `x-s2o-warning` instead of throwing. */
    warnOnly?: boolean
    /** Resolve external references (not supported in the browser). */
    resolve?: boolean
    [key: string]: unknown
  }

  export interface ConvertResult {
    openapi: Record<string, unknown>
    [key: string]: unknown
  }

  export function convertObj(
    swagger: unknown,
    options?: ConvertOptions,
  ): Promise<ConvertResult>

  const swagger2openapi: { convertObj: typeof convertObj }
  export default swagger2openapi
}
