import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { pocketRepro } from 'vite-plugin-pocketrepro'

export default defineConfig({
  plugins: [react(), pocketRepro({
    route: '/incidents',
    actionAliases: ['select-incident', 'submit-incident'],
  })],
  server: {
    // Keep the stuck loading state visible when the intentional error occurs.
    hmr: { overlay: false },
  },
  test: {
    environment: 'jsdom',
  },
})
