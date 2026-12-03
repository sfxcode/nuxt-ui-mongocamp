// Server 2.11: a declared bucket — allowed types, image variants (need `sharp`, not installed here) and signed links on expand.
export default defineMongocampBucket({
  name: 'e2e_avatars',
  maxBytes: 100_000,
  mimeTypes: ['image/png', 'text/plain'],
  variants: { widths: [32], formats: ['webp'], presets: { thumb: { w: 32, format: 'webp' } } },
  expandLinkSeconds: 60,
})
