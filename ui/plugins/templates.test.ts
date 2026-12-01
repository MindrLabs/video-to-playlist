import { describe, expect, it } from 'vitest'

import { STYLE_BAND_COUNTS } from '../src/shared/constants.ts'
import { TEMPLATE_STYLES, rewriteTemplateUrl, templateOutputName } from './templates.ts'

describe('TEMPLATE_STYLES', () => {
  it('builds a template for every style the editor offers', () => {
    expect(TEMPLATE_STYLES).toEqual(Object.keys(STYLE_BAND_COUNTS))
  })
})

describe('rewriteTemplateUrl', () => {
  it('maps a template page to its source page', () => {
    expect(rewriteTemplateUrl('/templates/minimal.html')).toBe('/src/templates/minimal/index.html')
  })

  it('keeps the query string', () => {
    expect(rewriteTemplateUrl('/templates/stacked.html?t=1')).toBe(
      '/src/templates/stacked/index.html?t=1',
    )
  })

  it('maps the orbit page to its source page', () => {
    expect(rewriteTemplateUrl('/templates/orbit.html')).toBe('/src/templates/orbit/index.html')
  })

  it('ignores unknown styles and other paths', () => {
    expect(rewriteTemplateUrl('/templates/unknown.html')).toBeNull()
    expect(rewriteTemplateUrl('/templates/minimal.js')).toBeNull()
    expect(rewriteTemplateUrl('/api/templates/minimal.html')).toBeNull()
  })
})

describe('templateOutputName', () => {
  it('maps a built style page to dist/templates/<style>.html', () => {
    expect(templateOutputName('refined/index.html')).toBe('templates/refined.html')
  })

  it('ignores other output files', () => {
    expect(templateOutputName('index.html')).toBeNull()
    expect(templateOutputName('assets/index.js')).toBeNull()
  })
})
