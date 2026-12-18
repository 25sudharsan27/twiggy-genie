/** Switches an Express response to Server-Sent Events and returns a typed sender. */
export function openSse(res: any) {
  // Hints that ask proxies (nginx, CDNs) not to buffer: exact content type (res.set would append a charset),
  // no-transform, X-Accel-Buffering and an immediate first byte. Some tunnels (e.g. Cloudflare quick tunnels)
  // still buffer, so the web app also polls while an order is active.
  res.setHeader('Content-Type', 'text/event-stream');
  res.set({ 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders?.();
  res.write(': connected\n\n');
  return {
    send: (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    data: (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`),
    ping: () => res.write(': ping\n\n'),
    end: () => res.end(),
  };
}
