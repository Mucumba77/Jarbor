import assert from 'node:assert/strict'

// Direct Playwright API calls share cookies with the UI, including after reload and session rotation.
export async function sessionRequest(context, operation, url, options) {
  const request = context.request
  const method = operation === 'fetch' ? options.method : operation
  if (/^(GET|HEAD|OPTIONS)$/i.test(method)) return request[operation](url, options)

  const origin = new URL(process.env.DEPOT_URL).origin
  assert.equal(new URL(url).origin, origin)
  const status = await request.get(origin + '/api/v1/auth/status', {
    headers: {'X-Depot-CSRF':'fetch'}, maxRedirects:0
  })
  assert.equal(status.status(), 200)
  const csrf = status.headers()['x-csrf-token']
  if ((await status.json()).authenticated) assert(csrf, 'Missing CSRF token for test session')
  await status.dispose()
  const headers = {...options.headers, ...(csrf && {'X-CSRF-TOKEN':csrf})}
  return request[operation](url, {...options, headers, maxRedirects:0})
}
