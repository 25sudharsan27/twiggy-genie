import { All, Controller, Post, Req, Res } from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { userFromAuth } from '../auth/auth.service';
import { createMcpServer } from './mcp-server.factory';

const rpcError = (code: number, message: string) => ({ jsonrpc: '2.0', error: { code, message }, id: null });

/** Remote MCP over Streamable HTTP, stateless: a fresh server + transport per request, bound to the bearer token's user. */
@Controller('mcp')
export class McpController {
  @Post()
  async handle(@Req() req: any, @Res() res: any) {
    let user;
    try {
      user = await userFromAuth(req.headers.authorization);
    } catch {
      res.status(401).set('WWW-Authenticate', 'Bearer').json(rpcError(-32001, 'Unauthorized: pass Authorization: Bearer <token> from POST /api/eval/token'));
      return;
    }
    const server = createMcpServer(user);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  @All()
  other(@Res() res: any) {
    res.status(405).set('Allow', 'POST').json(rpcError(-32000, 'Method not allowed (stateless server: use POST)'));
  }
}
