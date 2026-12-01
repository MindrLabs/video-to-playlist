import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

import { STYLE_BAND_COUNTS, type StyleKey } from '../src/shared/constants.ts'

export const TEMPLATE_STYLES = Object.keys(STYLE_BAND_COUNTS) as StyleKey[]

const TEMPLATE_URL = /^\/templates\/([a-z]+)\.html(\?.*)?$/
const TEMPLATE_SOURCE_PATH = /^\/src\/templates\/([a-z]+)\/index\.html$/
const TEMPLATE_SOURCE = /^([a-z]+)\/index\.html$/

export function rewriteTemplateUrl(url: string): string | null {
  const match = TEMPLATE_URL.exec(url)

  if (!match || !(TEMPLATE_STYLES as string[]).includes(match[1])) return null

  return `/src/templates/${match[1]}/index.html${match[2] ?? ''}`
}

export function templateOutputName(fileName: string): string | null {
  const match = TEMPLATE_SOURCE.exec(fileName)

  return match ? `templates/${match[1]}.html` : null
}

export function templateDevServer(): Plugin {
  return {
    name: 'template-dev-server',
    apply: 'serve',
    transformIndexHtml(_html, context) {
      const source = TEMPLATE_SOURCE_PATH.exec(context.path)

      if (!source) return

      return [
        { tag: 'base', attrs: { href: `/src/templates/${source[1]}/` }, injectTo: 'head-prepend' },
      ]
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const rewritten = request.url ? rewriteTemplateUrl(request.url) : null

        if (!rewritten) return next()

        try {
          const sourcePath = rewritten.split('?')[0]
          const source = await readFile(resolve(server.config.root, sourcePath.slice(1)), 'utf8')

          response.setHeader('Content-Type', 'text/html')
          response.end(await server.transformIndexHtml(sourcePath, source))
        } catch (error) {
          next(error)
        }
      })
    },
  }
}

export function templateOutputLayout(): Plugin {
  return {
    name: 'template-output-layout',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const [key, chunk] of Object.entries(bundle)) {
        const outputName = templateOutputName(key)

        if (!outputName) continue

        chunk.fileName = outputName
        bundle[outputName] = chunk
        delete bundle[key]
      }
    },
  }
}
