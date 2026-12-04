// Image variants of a declared bucket (server 2.11, `GET …/files/{id}/file?preset=thumb` or `w`/`h`/`fit`/`format`). The
// server does not announce a bucket's variants (plan 38 phase 1), so the app names a preset it declared. Pure: no Nuxt/Vue.
import type { ServerError } from './serverError'
import { DEPENDENCY_MISSING_CODE, NOT_AN_IMAGE_CODE } from './serverError'

/** The parameters of an image variant, as the file route takes them. */
export interface FileVariant {
  w?: number
  h?: number
  fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside'
  format?: 'webp' | 'avif' | 'jpeg' | 'png'
  preset?: string
}

/**
 * Why a variant failed: `noSupport` — the server lacks the optional `sharp` (501, 5013), no variant of any file will work;
 * `refused` — the bucket has no such preset / no variants or is not declared (400), none will work either; `notImage` —
 * this file is no image (415, 4152); `other` — anything else (one file).
 */
export type VariantFailure = 'noSupport' | 'refused' | 'notImage' | 'other'

export function variantFailure(error: Pick<ServerError, 'status' | 'code'>): VariantFailure {
  if (error.code === DEPENDENCY_MISSING_CODE || error.status === 501) return 'noSupport'
  if (error.code === NOT_AN_IMAGE_CODE) return 'notImage'
  if (error.status === 400) return 'refused'
  return 'other'
}

/** `true` when no further variant request is worth sending (the whole bucket is affected). */
export function stopsAllVariants(failure: VariantFailure): boolean {
  return failure === 'noSupport' || failure === 'refused'
}
