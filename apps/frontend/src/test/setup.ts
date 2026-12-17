import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Vitest runs without globals, so Testing Library cannot unmount on its own.
afterEach(() => cleanup())

// jsdom has no ResizeObserver; Radix measures some controls (the checkbox) with it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// Photo previews only need a string; the environment's own object URLs
// do not accept jsdom's File.
URL.createObjectURL = () => `blob:test/${Math.random().toString(36).slice(2)}`
URL.revokeObjectURL = () => {}
