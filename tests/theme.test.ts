import { afterEach, expect, it, vi } from 'vitest'
import { loadTheme, resolveTheme, saveTheme } from '../src/theme'

afterEach(() => vi.unstubAllGlobals())

/** A localStorage holding `items`, for the test that follows. */
const storage = (items: Record<string, string>) => {
  const map = new Map(Object.entries(items))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  })
  return map
}

it('follows the browser until the viewer chooses', () => {
  expect(resolveTheme('system', true)).toBe('light')
  expect(resolveTheme('system', false)).toBe('dark')
  expect(resolveTheme('dark', true)).toBe('dark')
  expect(resolveTheme('light', false)).toBe('light')
})

it('keeps a choice in local storage, and "system" as nothing', () => {
  const map = storage({})
  expect(loadTheme()).toBe('system')
  saveTheme('light')
  expect([...map]).toEqual([['868configurator.theme', 'light']])
  expect(loadTheme()).toBe('light')
  saveTheme('system')
  expect(map.size).toBe(0)
})

it('follows the browser when storage is unavailable or holds something else', () => {
  expect(loadTheme()).toBe('system') // no localStorage at all here
  expect(() => saveTheme('dark')).not.toThrow()
  storage({ '868configurator.theme': 'sepia' })
  expect(loadTheme()).toBe('system')
})
