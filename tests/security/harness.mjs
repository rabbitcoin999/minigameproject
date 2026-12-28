// Real stack for security tests: throwaway Postgres (with Supabase-like roles),
// all migrations, PostgREST, a /rest/v1 proxy, and `next start` instances.
// Needs: PostgreSQL server binaries (PG_BIN) and PostgREST (POSTGREST_BIN),
// plus a finished `next build`. Never touches your real Supabase project.

import { spawn, execFileSync } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync, chmodSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const PG_BIN = process.env.PG_BIN ?? '/usr/lib/postgresql/16/bin'
const POSTGREST = process.env.POSTGREST_BIN ?? 'postgrest'
const PG_PORT = 55432
const REST_PORT = 55433
const PROXY_PORT = 55434
const APP_PORTS = [3101, 3102]
const JWT_SECRET = randomBytes(32).toString('hex')

const asRoot = process.getuid?.() === 0
function pg(bin, args) {
  const cmd = join(PG_BIN, bin)
  return asRoot
    ? execFileSync('runuser', ['-u', 'postgres', '--', cmd, ...args], { stdio: 'pipe' })
    : execFileSync(cmd, args, { stdio: 'pipe' })
}

export function jwt(role) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const body = `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ role })}`
  return `${body}.${createHmac('sha256', JWT_SECRET).update(body).digest('base64url')}`
}

export function sql(query) {
  return execFileSync(
    'psql',
    ['-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-qtAc', query],
    { stdio: 'pipe' }
  ).toString().trim()
}

function sqlFile(path) {
  execFileSync(
    'psql',
    ['-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-qf', path],
    { stdio: 'pipe' }
  )
}

async function waitFor(url) {
  for (let i = 0; i < 150; i++) {
    try {
      await fetch(url)
      return
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  throw new Error(`Timed out waiting for ${url}`)
}

export async function startStack({ apps = APP_PORTS.length } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mgp-pg-'))
  chmodSync(dir, 0o777)
  const data = join(dir, 'data')
  pg('initdb', ['-D', data, '-U', 'postgres', '--auth=trust'])
  pg('pg_ctl', ['-D', data, '-o', `-p ${PG_PORT} -k ${dir}`, '-l', join(dir, 'log'), '-w', 'start'])

  const children = []
  let proxy
  const stop = () => {
    children.forEach((c) => c.kill())
    proxy?.closeAllConnections()
    proxy?.close()
    pg('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'])
    rmSync(dir, { recursive: true, force: true })
  }

  try {
    // Mirror Supabase's roles and permissive default grants.
    sql(`
      CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE ROLE authenticator LOGIN NOINHERIT;
      GRANT anon, authenticated, service_role TO authenticator;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
    `)
    const migrations = resolve('supabase/migrations')
    for (const file of readdirSync(migrations).sort()) sqlFile(join(migrations, file))

    const rest = spawn(POSTGREST, [], {
      stdio: 'ignore',
      env: {
        ...process.env,
        PGRST_DB_URI: `postgres://authenticator@127.0.0.1:${PG_PORT}/postgres`,
        PGRST_DB_SCHEMAS: 'public',
        PGRST_DB_ANON_ROLE: 'anon',
        PGRST_JWT_SECRET: JWT_SECRET,
        PGRST_SERVER_PORT: String(REST_PORT),
      },
    })
    rest.on('error', (err) => console.error('PostgREST failed to start (set POSTGREST_BIN):', err.message))
    children.push(rest)
    await waitFor(`http://127.0.0.1:${REST_PORT}/`)

    // supabase-js talks to <url>/rest/v1/*
    proxy = createServer((req, res) => {
      const upstream = request(
        { port: REST_PORT, method: req.method, path: req.url.replace(/^\/rest\/v1/, ''), headers: req.headers },
        (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res) }
      )
      upstream.on('error', () => { res.writeHead(502); res.end() })
      req.pipe(upstream)
    }).listen(PROXY_PORT)

    const bases = APP_PORTS.slice(0, apps).map((port) => {
      children.push(spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], {
        stdio: 'ignore',
        env: {
          ...process.env,
          NODE_ENV: 'production',
          SUPABASE_URL: `http://127.0.0.1:${PROXY_PORT}`,
          SUPABASE_SERVICE_ROLE_KEY: jwt('service_role'),
          SESSION_SECRET: JWT_SECRET,
        },
      }))
      return `http://localhost:${port}`
    })
    for (const base of bases) await waitFor(`${base}/api/auth/me`)

    return { bases, rest: `http://127.0.0.1:${PROXY_PORT}/rest/v1`, stop }
  } catch (err) {
    stop()
    throw err
  }
}
