const endpoint = import.meta.env?.VITE_TURN_CREDENTIALS_URL

export async function loadRelayServers(signal, url = endpoint, request = fetch) {
  if (import.meta.env?.VITE_PEER_LOCAL === '1' || !url) return []
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) cancel()
  const timer = setTimeout(cancel, 8000)
  try {
    const response = await request(url, { signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw new Error()
    const servers = await response.json()
    if (!Array.isArray(servers) || !servers.some(server => {
      const urls = Array.isArray(server.urls) ? server.urls : [server.urls]
      return urls.some(value => /^turns?:/.test(value))
        && typeof server.username === 'string' && typeof server.credential === 'string'
    })) throw new Error()
    return servers
  } catch {
    throw new Error('中继配置加载失败，请检查网络或免费额度后重试。')
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}
