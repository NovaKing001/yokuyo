import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = {
  '@shared': resolve('src/shared'),
  '@engine': resolve('src/engine'),
  '@': resolve('src/renderer/src'),
}
export default defineConfig({
  // node_modules stays out of the package, so what the main process uses has to be bundled
  main: { resolve: { alias }, build: { externalizeDeps: { exclude: ['yauzl', 'ws'] } } },
  preload: { resolve: { alias }, build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: {
    root: 'src/renderer',
    publicDir: resolve('public'),
    resolve: { alias },
    worker: { format: 'es' },
    optimizeDeps: { include: ['kuromoji/src/Tokenizer.js', 'kuromoji/src/dict/DynamicDictionaries.js', 'onnxruntime-web/wasm'] },
    plugins: [react()],
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } },
  },
})
