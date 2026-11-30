// The edit form (FUAutoForm) shapes a field from every row of the page: when one row has an object there, the field is a
// FormKit group — and FormKit refuses to set a group to `null` ("Cannot set x to non object value: null"), so the dialog
// of a row with `null` in that field broke. Such a `null` starts as `{}` in the form and goes back to `null` on save when
// the group was left empty, so an edit that does not touch it does not change it. Pure: no Nuxt/Vue imports.

type Record_ = Record<string, unknown>

function isRecord(value: unknown): value is Record_ {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
}

/** A copy of `value` with every `null` that some sample holds an object for replaced by `{}`, and the key paths replaced. */
export function nullGroupsToObjects(value: Record_, samples: readonly unknown[]): { form: Record_, paths: string[][] } {
  const paths: string[][] = []
  const walk = (current: Record_, shapes: Record_[], prefix: string[]): Record_ => {
    const copy: Record_ = { ...current }
    for (const [key, field] of Object.entries(current)) {
      const nested = shapes.map(shape => shape[key]).filter(isRecord)
      if (nested.length === 0) continue
      if (field === null) {
        copy[key] = {}
        paths.push([...prefix, key])
      }
      else if (isRecord(field)) {
        copy[key] = walk(field, nested, [...prefix, key])
      }
    }
    return copy
  }
  return { form: walk(value, samples.filter(isRecord), []), paths }
}

function isEmptyDeep(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  if (isRecord(value)) return Object.values(value).every(isEmptyDeep)
  return false
}

/** A copy of the form's value with every group of `paths` that was left empty written back as `null`. */
export function emptyGroupsToNull(value: Record_, paths: readonly string[][]): Record_ {
  if (paths.length === 0) return value
  const copy: Record_ = { ...value }
  for (const path of paths) {
    let parent: Record_ = copy
    let ok = true
    for (const key of path.slice(0, -1)) {
      const next = parent[key]
      if (!isRecord(next)) {
        ok = false
        break
      }
      parent[key] = { ...next }
      parent = parent[key] as Record_
    }
    const last = path[path.length - 1]!
    if (ok && Object.hasOwn(parent, last) && isEmptyDeep(parent[last])) parent[last] = null
  }
  return copy
}

/**
 * The dotted paths (as FUAutoForm names them) of every field inside the groups of `paths`, taken from the samples: the form
 * infers a group's fields from the rows that have the object only, so it would make them required — but the document had
 * `null` there and may keep it.
 */
export function fieldsInNullGroups(paths: readonly string[][], samples: readonly unknown[]): string[] {
  const found = new Set<string>()
  const collect = (value: Record_, prefix: string) => {
    for (const [key, field] of Object.entries(value)) {
      const path = `${prefix}.${key}`
      if (isRecord(field)) collect(field, path)
      else found.add(path)
    }
  }
  for (const path of paths) {
    for (const sample of samples) {
      let current: unknown = sample
      for (const key of path) current = isRecord(current) ? current[key] : undefined
      if (isRecord(current)) collect(current, path.join('.'))
    }
  }
  return [...found]
}
