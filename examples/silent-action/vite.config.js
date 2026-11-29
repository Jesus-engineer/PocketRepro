import { defineConfig } from 'vite'
import { pocketRepro } from 'vite-plugin-pocketrepro'

export default defineConfig({
  plugins: [pocketRepro({ route: '/requests', actionAliases: ['review-request'] })],
})
