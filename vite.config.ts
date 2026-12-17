import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    watch: { ignored: ['**/.qa/**','**/.taste-skill/**','**/release/**','**/build/**','**/docs/**'] }
  },
  build: {
    target: 'es2022',
    assetsDir: 'res',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'spatial'
        }
      }
    }
  }
})
