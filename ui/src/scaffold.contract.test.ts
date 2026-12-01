import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = process.cwd()

describe('T1 scaffold contract', () => {
  it('configures the API proxy to use the loopback API by default', () => {
    const viteConfig = readFileSync(`${root}/vite.config.ts`, 'utf8')

    expect(viteConfig).toContain("'/api': {")
    expect(viteConfig).toContain("target: process.env.FLUID_API_URL ?? 'http://127.0.0.1:8080'")
    expect(viteConfig).toContain('changeOrigin: true')
  })

  it('pins Node 24 and exposes every required UI verification script', () => {
    const pkg = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')) as {
      scripts: Record<string, string>
    }

    expect(readFileSync(`${root}/.nvmrc`, 'utf8').trim()).toBe('24')
    expect(pkg.scripts).toMatchObject({
      dev: 'vite',
      build: 'tsc -b && vite build',
      lint: 'eslint .',
      typecheck: 'tsc -b --noEmit',
      test: 'vitest run',
    })
  })

  it('runs UI tests in jsdom with the required graph API mocks', () => {
    const viteConfig = readFileSync(`${root}/vite.config.ts`, 'utf8')
    const setup = readFileSync(`${root}/src/test/setup.ts`, 'utf8')

    expect(viteConfig).toContain("environment: 'jsdom'")
    expect(viteConfig).toContain("setupFiles: ['./src/test/setup.ts']")
    expect(setup).toContain('ResizeObserver')
    expect(setup).toContain('DOMMatrix')
  })
})
