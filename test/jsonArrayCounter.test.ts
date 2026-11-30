import { describe, expect, it } from 'vitest'
import { createJsonArrayCounter } from '../src/runtime/utils/jsonArrayCounter'

function count(text: string, chunkSize = 3): number {
  const counter = createJsonArrayCounter()
  const bytes = new TextEncoder().encode(text)
  for (let i = 0; i < bytes.length; i += chunkSize) counter.push(bytes.slice(i, i + chunkSize))
  return counter.count
}

describe('createJsonArrayCounter', () => {
  it('counts the top-level elements across chunk borders', () => {
    expect(count('[{"a":1},{"b":[1,2,{"c":"x"}]},{"d":{"e":[]}}]')).toBe(3)
    expect(count('[\n  {"a": 1},\n  {"a": 2}\n]\n', 1)).toBe(2)
    expect(count('[]')).toBe(0)
    expect(count('[ ]')).toBe(0)
  })

  it('is not fooled by structure inside strings, escapes or multi-byte text', () => {
    expect(count('[{"s":"],[,{"},{"t":"a\\"],{"},{"ü":"€,["}]')).toBe(3)
    expect(count('[{"s":"\\\\"},{"s":"x"}]', 2)).toBe(2)
  })

  it('counts plain values too, and stops counting what a cut-off stream did not start', () => {
    expect(count('[1, "two", true, null, -3.5]')).toBe(5)
    expect(count('[{"a":1},{"b"')).toBe(2)
  })
})
