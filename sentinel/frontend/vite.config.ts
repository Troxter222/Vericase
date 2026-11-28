import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { copyFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
export default defineConfig({
  plugins: [tailwindcss(), {
    name: 'offline-openapi-assets',
    apply: 'build',
    closeBundle() {
      const output = resolve('dist/vendor')
      mkdirSync(output, {recursive: true})
      for (const name of ['swagger-ui-bundle.js', 'swagger-ui.css', 'LICENSE']) {
        copyFileSync(resolve('node_modules/swagger-ui-dist', name), resolve(output, name))
      }
    },
  }],
  server: {proxy: {
    '/api': 'http://127.0.0.1:8010',
    '/ws': {target: 'ws://127.0.0.1:8010', ws: true},
  }},
})
