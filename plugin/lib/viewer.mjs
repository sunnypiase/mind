// A read-only page on this computer. It shows the file and never changes it.
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, relative, resolve } from 'node:path'
import { brief } from './brief.mjs'
import { SUFFIX, read, reviewState } from './engine.mjs'

const assets = new Map([['/', 'text/html'], ['/app.mjs', 'text/javascript'], ['/layout.mjs', 'text/javascript'],
  ['/model.mjs', 'text/javascript'], ['/style.css', 'text/css'], ['/mind.svg', 'image/svg+xml']])
const asset = path => readFile(new URL('../public' + (path === '/' ? '/index.html' : path), import.meta.url))
const images = new Map([['.png', 'image/png'], ['.webp', 'image/webp'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg']])

// Only files that the map itself cites, and only inside the project.
async function citation(project, file, ref) {
  if (!ref || !read(file).nodes.some(n => n.item.source === ref)) return
  const local = ref.split('#')[0].replaceAll('\\', '/').replace(/^\.\//, '')
  if (isAbsolute(local) || local.includes(':') || local.split('/').some(s => !s || s.startsWith('.'))) return
  const base = await realpath(project), path = await realpath(resolve(base, local))
  const inside = relative(base, path)
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) return
  const info = await stat(path)
  if (!info.isFile() || info.size > 5 * 1024 * 1024) return
  const data = await readFile(path), mime = images.get(extname(path).toLowerCase())
  if (mime) return { mime, data }
  if (!data.includes(0)) return { mime: 'text/plain; charset=utf-8', data }
}

export function payload(file) {
  const map = read(file), name = basename(file, SUFFIX)
  return { name, data: map.data, reviews: Object.fromEntries(map.nodes.map(n => [n.id, reviewState(map, n)])), brief: brief(map, name) }
}

// The whole map as one file that opens without Mind, Claude or a server.
export async function standalone(file) {
  const [html, css, icon, ...code] = (await Promise.all(['/', '/style.css', '/mind.svg', '/model.mjs', '/layout.mjs', '/app.mjs'].map(asset))).map(String)
  const script = code.map(s => s.replace(/^import .*$/gm, '').replace(/^export /gm, '')).join('\n')
  const json = JSON.stringify(payload(file)).replaceAll('<', '\\u003c')
  const svg = 'data:image/svg+xml;base64,' + Buffer.from(icon).toString('base64')
  return html.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
    .replaceAll('/mind.svg', svg)
    .replace(/<script type="module"[^>]*><\/script>/, () => `<script type="application/json" id="embedded">${json}</script>\n<script type="module">${script}</script>`)
}

export function viewer(project, file) {
  return createServer(async (req, res) => {
    const send = (status, data, mime = 'text/plain; charset=utf-8', extra = {}) => {
      res.writeHead(status, { 'Content-Type': mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin', ...extra })
      res.end(req.method === 'HEAD' ? undefined : data)
    }
    if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'Read only')
    if (!['127.0.0.1', 'localhost'].includes(req.headers.host?.split(':')[0])) return send(403, 'Local only')
    const { pathname, searchParams } = new URL(req.url, 'http://127.0.0.1')
    try {
      if (pathname === '/map.json') {
        try { return send(200, JSON.stringify(payload(file)), 'application/json; charset=utf-8') }
        catch (e) { return send(e.code ? 404 : 422, e.code ? 'The map file is unavailable' : e.message) }
      }
      if (pathname === '/export') {
        const saved = encodeURIComponent(basename(file, SUFFIX) + '.html')
        return send(200, await standalone(file), 'text/html; charset=utf-8', { 'Content-Disposition': `attachment; filename*=UTF-8''${saved}` })
      }
      if (pathname === '/source') {
        const source = await citation(project, file, searchParams.get('ref'))
        if (source) return send(200, source.data, source.mime)
      }
      if (assets.has(pathname)) return send(200, await asset(pathname), assets.get(pathname) + '; charset=utf-8')
    } catch { /* Do not disclose paths over HTTP. */ }
    send(404, 'File not found')
  })
}

// The same map gets the same address, so a link survives a new chat.
export async function open(project, file) {
  const wanted = 20000 + createHash('sha256').update(resolve(file).toLowerCase()).digest().readUInt16BE() % 20000
  for (const port of [wanted, 0]) {
    const server = viewer(project, file)
    const ready = await new Promise(done => {
      server.once('error', () => done(false))
      server.listen(port, '127.0.0.1', () => done(true))
    })
    if (ready) return { server, url: `http://127.0.0.1:${server.address().port}/` }
  }
  throw new Error('Could not open the map page.')
}
