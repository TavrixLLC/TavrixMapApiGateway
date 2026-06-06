export async function checkUrl(url, timeoutMs) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    return { ok: response.ok, status: response.status, latency_ms: Date.now() - started };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'timeout' : 'connection_refused', latency_ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}
