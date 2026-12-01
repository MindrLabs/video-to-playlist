import { resolve } from 'node:path'
import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

import { TEMPLATE_STYLES, templateOutputLayout } from '../plugins/templates.ts'
import { buildAndReplace } from './dist.ts'
import { banner } from './preflight.mjs'

const projectRoot = resolve(import.meta.dirname, '..')
const templatesRoot = resolve(projectRoot, 'src/templates')
const cache = resolve(projectRoot, 'node_modules/.cache')

async function buildApp(outDir: string): Promise<void> {
  await build({
    root: projectRoot,
    build: { outDir, emptyOutDir: true },
  })
}

async function buildTemplates(outDir: string): Promise<void> {
  for (const style of TEMPLATE_STYLES) {
    await build({
      root: templatesRoot,
      configFile: false,
      base: './',
      publicDir: false,
      logLevel: 'warn',
      plugins: [viteSingleFile(), templateOutputLayout()],
      build: {
        outDir,
        emptyOutDir: false,
        assetsInlineLimit: Number.MAX_SAFE_INTEGER,
        cssCodeSplit: false,
        rollupOptions: {
          input: resolve(templatesRoot, style, 'index.html'),
        },
      },
    })
  }
}

try {
  await buildAndReplace(
    {
      target: resolve(projectRoot, 'dist'),
      staging: resolve(cache, 'dist-build'),
      backup: resolve(cache, 'dist-previous'),
    },
    async (outDir) => {
      await buildApp(outDir)
      await buildTemplates(outDir)
    },
  )
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  console.error(
    banner('The editor build failed, so ui/dist/ keeps its previous build.', [
      'Fix the error above and run `npm run build` in ui/, or restart `model-compose up`.',
    ]),
  )
  process.exit(1)
}
