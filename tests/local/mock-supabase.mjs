// Minimal local stand-in for Supabase (tests only): anonymous auth + PostgREST proxy.
// Realtime is not emulated; the app also syncs on open, after changes and every minute.
import { createHmac, randomUUID } from 'node:crypto'
import http from 'node:http'

const PORT = Number(process.env.PORT || 54321)
const REST = process.env.REST || 'http://127.0.0.1:3000'
const SECRET = process.env.JWT_SECRET || 'local-test-secret-local-test-secret-123'

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url')
function sign(payload) {
  const h = b64({ alg: 'HS256', typ: 'JWT' })
  const p = b64(payload)
  const s = createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')
  return `${h}.${p}.${s}`
}
const refreshTokens = new Map()
function session(userId) {
  const now = Math.floor(Date.now() / 1000)
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }
  const access_token = sign({ sub: userId, role: 'authenticated', aud: 'authenticated', is_anonymous: true, iat: now, exp: now + 3600 })
  const refresh_token = randomUUID()
  refreshTokens.set(refresh_token, userId)
  return { access_token, refresh_token, token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user }
}
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'access-control-expose-headers': '*',
}
function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', ...cors })
  res.end(JSON.stringify(body))
}
const readBody = (req) => new Promise((r) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => r(d)) })

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end() }
  const url = new URL(req.url, 'http://x')
  if (url.pathname.startsWith('/auth/v1/')) {
    const body = await readBody(req)
    if (url.pathname === '/auth/v1/signup') return json(res, 200, session(randomUUID()))
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const { refresh_token } = JSON.parse(body || '{}')
      const uid = refreshTokens.get(refresh_token)
      return uid ? json(res, 200, session(uid)) : json(res, 400, { error: 'invalid_grant' })
    }
    if (url.pathname === '/auth/v1/logout') { res.writeHead(204, cors); return res.end() }
    if (url.pathname === '/auth/v1/user') {
      const tok = (req.headers.authorization || '').replace(/^Bearer /, '')
      const payload = JSON.parse(Buffer.from(tok.split('.')[1] || 'e30', 'base64url').toString())
      return json(res, 200, { id: payload.sub, aud: 'authenticated', role: 'authenticated', is_anonymous: true })
    }
    return json(res, 404, { msg: 'not emulated' })
  }
  if (url.pathname.startsWith('/rest/v1/')) {
    const target = REST + url.pathname.replace('/rest/v1', '') + url.search
    const headers = { ...req.headers }
    delete headers.host
    delete headers.apikey
    if (!headers.authorization || !headers.authorization.includes('.')) delete headers.authorization
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req)
    try {
      const r = await fetch(target, { method: req.method, headers, body })
      const out = Buffer.from(await r.arrayBuffer())
      const h = { ...cors }
      r.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k) && !k.startsWith('access-control')) h[k] = v })
      res.writeHead(r.status, h)
      return res.end(out)
    } catch (e) {
      return json(res, 502, { message: String(e) })
    }
  }
  json(res, 404, { msg: 'not found' })
}).listen(PORT, () => console.log(`mock supabase on ${PORT}`))
