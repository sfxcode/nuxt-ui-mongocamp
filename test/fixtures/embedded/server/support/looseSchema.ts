// A hand-written Standard Schema that accepts any object and requires a non-empty `name` — enough for the behaviour
// declarations of the contract tests (no schema library in the fixture).
export function looseSchema<T extends { name: string }>(vendor: string) {
  return {
    '~standard': {
      version: 1 as const,
      vendor,
      validate(value: unknown) {
        const doc = (value ?? {}) as Record<string, unknown>
        if (typeof doc.name !== 'string' || doc.name === '') return { issues: [{ message: 'is required', path: ['name'] }] }
        return { value: doc as unknown as T }
      },
      types: undefined as unknown as { input: T, output: T },
    },
  }
}
