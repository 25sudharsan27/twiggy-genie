import 'reflect-metadata';
import { Controller, Get, Module, Param, Post, Query, Req, Res } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'fs';
import { join, resolve } from 'path';
import { AuthController, userFromAuth } from './auth';
import * as C from './commerce';
import { migrate, one, q } from './db';
import { GenieController } from './genie';
import { McpController } from './mcp.controller';
import { orderBus, startSimulator } from './simulator';
import { runTool } from './tools';
import { seed } from './seed';

/** Plain REST mirror of the tools, used by the web UI's cart panel and order tracker. */
@Controller('api')
class RestController {
  @Get('health') health() { return { ok: true }; }
  @Get('cities') async cities() { return q('SELECT city, count(*)::int restaurants FROM restaurants GROUP BY city ORDER BY city'); }
  @Get('restaurants') async search(@Req() r: any, @Query() qs: any) { return runTool('search_restaurants', await userFromAuth(r.headers.authorization), { ...qs, open_now: qs.open_now === 'true' }); }
  @Get('restaurants/:id/menu') async menu(@Req() r: any, @Param('id') id: string) { return runTool('get_menu', await userFromAuth(r.headers.authorization), { restaurant_id: id }); }
  @Get('cart') async cart(@Req() r: any) { return C.viewCart(await userFromAuth(r.headers.authorization)); }
  @Get('orders') async orders(@Req() r: any) { return C.listOrders(await userFromAuth(r.headers.authorization)); }
  @Get('orders/:id') async order(@Req() r: any, @Param('id') id: string) { return runTool('track_order', await userFromAuth(r.headers.authorization), { order_id: id }); }
  @Post('orders/:id/cancel') async cancel(@Req() r: any, @Param('id') id: string) { return runTool('cancel_order', await userFromAuth(r.headers.authorization), { order_id: id, reason: 'Cancelled from app' }); }

  /** SSE stream of the user's order status changes. EventSource can't set headers, so the token comes as ?token=. */
  @Get('orders-stream')
  async stream(@Query('token') token: string, @Res() res: any) {
    let u: C.User;
    try { u = await userFromAuth(`Bearer ${token}`); } catch { res.status(401).end(); return; }
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    const fn = (e: any) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    orderBus.on(`user:${u.id}`, fn);
    res.on('close', () => { clearInterval(ping); orderBus.off(`user:${u.id}`, fn); });
  }
}

@Module({ controllers: [AuthController, RestController, McpController, GenieController] })
class AppModule {}

async function bootstrap() {
  await migrate();
  const n = await one('SELECT count(*)::int n FROM restaurants');
  if (!n.n) { await seed(); }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { cors: true });
  app.useBodyParser('json', { limit: '1mb' });
  const web = resolve(__dirname, '../../web/dist');
  if (existsSync(web)) {
    app.useStaticAssets(web);
    app.use((req: any, res: any, next: any) => (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/mcp') ? res.sendFile(join(web, 'index.html')) : next()));
  }
  startSimulator();
  const port = Number(process.env.PORT || 3000);
  await app.listen(port);
  console.log(`Twiggy API on http://localhost:${port}  (MCP: /mcp, web: ${existsSync(web) ? 'served' : 'not built'})`);
}
bootstrap();
