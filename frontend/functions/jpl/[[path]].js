export async function onRequest(context) {
  const incomingUrl = new URL(context.request.url)
  const subpath = incomingUrl.pathname.replace(/^\/jpl/, '')
  const targetUrl = `https://ssd.jpl.nasa.gov${subpath}${incomingUrl.search}`

  const upstream = await fetch(targetUrl, {
    method: context.request.method,
    headers: {
      'User-Agent': 'SpaceWeatherDashboard/1.0',
      Accept: context.request.headers.get('Accept') || '*/*',
    },
  })

  const headers = new Headers(upstream.headers)
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Cache-Control', 'public, max-age=300')

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  })
}

