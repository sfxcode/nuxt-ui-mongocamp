// A declared collection (server 2.3) for the contract tests in test/embedded.test.ts: a hand-written Standard Schema (no
// schema library needed) plus its MongoDB $jsonSchema validator; `validation: 'error'` refuses invalid writes with `issues`.
interface Declared { name: string, qty?: number }

const schema = {
  '~standard': {
    version: 1 as const,
    vendor: 'e2e',
    validate(value: unknown) {
      const doc = (value ?? {}) as Record<string, unknown>
      const issues: Array<{ message: string, path: string[] }> = []
      if (typeof doc.name !== 'string' || doc.name === '') issues.push({ message: 'is required', path: ['name'] })
      if (doc.qty !== undefined && (typeof doc.qty !== 'number' || doc.qty < 1)) issues.push({ message: 'must be at least 1', path: ['qty'] })
      return issues.length > 0 ? { issues } : { value: doc as unknown as Declared }
    },
    types: undefined as unknown as { input: Declared, output: Declared },
  },
}

export default defineMongocampCollection({
  name: 'e2e_declared',
  schema,
  validation: 'error',
  validator: { $jsonSchema: { bsonType: 'object', required: ['name'], properties: { name: { bsonType: 'string' }, qty: { bsonType: ['int', 'long', 'double'], minimum: 1 } } } },
})
