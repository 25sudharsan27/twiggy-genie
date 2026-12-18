/** Switches an Express response to Server-Sent Events and returns a typed sender. */
export function openSse(res: any) {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders?.();
  return {
    send: (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    data: (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`),
    ping: () => res.write(': ping\n\n'),
    end: () => res.end(),
  };
}
