import { Controller, Get, Headers, Param, Post, Query, Res } from '@nestjs/common';
import { userFromAuth } from '../auth/auth.service';
import { User } from '../common/types';
import { openSse } from '../common/sse';
import { runTool } from '../tools/tool-registry';
import { listOrders } from './orders.service';
import { orderBus } from './simulator';

@Controller('api')
export class OrdersController {
  @Get('orders')
  async list(@Headers('authorization') authorization: string) {
    return listOrders(await userFromAuth(authorization));
  }

  @Get('orders/:id')
  async track(@Headers('authorization') authorization: string, @Param('id') id: string) {
    return runTool('track_order', await userFromAuth(authorization), { order_id: id });
  }

  @Post('orders/:id/cancel')
  async cancel(@Headers('authorization') authorization: string, @Param('id') id: string) {
    return runTool('cancel_order', await userFromAuth(authorization), { order_id: id, reason: 'Cancelled from app' });
  }

  /** SSE stream of the user's order status changes. EventSource can't set headers, so the token comes as ?token=. */
  @Get('orders-stream')
  async stream(@Query('token') token: string, @Res() res: any) {
    let u: User;
    try { u = await userFromAuth(`Bearer ${token}`); } catch { res.status(401).end(); return; }
    const sse = openSse(res);
    const onEvent = (e: unknown) => sse.data(e);
    const ping = setInterval(sse.ping, 15000);
    orderBus.on(`user:${u.id}`, onEvent);
    res.on('close', () => { clearInterval(ping); orderBus.off(`user:${u.id}`, onEvent); });
  }
}
