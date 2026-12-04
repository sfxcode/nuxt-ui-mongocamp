// Server 2.11: a declared bucket (plan 38 phases 12–14) — image types only, at most 2 MB, image variants (need the optional
// `sharp` in the playground), and signed links added to `expand` of a file reference (`customers.avatarId`).
export default defineMongocampBucket({
  name: 'avatars',
  maxBytes: 2_000_000,
  mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
  variants: { widths: [64, 320], formats: ['webp', 'png'], presets: { thumb: { w: 64, h: 64, fit: 'cover', format: 'webp' }, preview: { w: 320, format: 'webp' } } },
  expandLinkSeconds: 600,
})
