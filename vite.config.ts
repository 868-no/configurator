import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Relative asset paths, so the build works from any subdirectory (GitHub Pages).
  base: './',
  plugins: [react()],
  test: { include: ['tests/**/*.test.{ts,tsx}'] },
})
