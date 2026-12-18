import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import { userFromAuth } from '../auth/auth.service';
import { openSse } from '../common/sse';
import { ChatMessage, User } from '../common/types';
import { buildAgentTools } from './genie.tools';
import { systemPrompt } from './genie.prompt';
import { estimateCostUsd, llmConfigured, streamAgentTurn } from './llm-router';
import { YesGate } from './yes-gate';

const MAX_HISTORY = 30;

/**
 * POST /api/genie/chat {messages} -> SSE stream of:
 * text, tool-call, tool-result, cart, preview, order, error, done({toolCalls, latencyMs, tokens, cost}).
 */
@Controller('api/genie')
export class GenieController {
  @Post('chat')
  async chat(@Req() req: any, @Res() res: any, @Body() body: { messages?: ChatMessage[] }) {
    let user: User;
    try { user = await userFromAuth(req.headers.authorization); } catch { res.status(401).json({ error: 'unauthorized' }); return; }

    const messages = (body?.messages || []).filter((m) => m?.content && (m.role === 'user' || m.role === 'assistant')).slice(-MAX_HISTORY);
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const sse = openSse(res);
    const started = Date.now();
    let toolCalls = 0;

    if (!llmConfigured()) {
      sse.send('text', { delta: 'Genie is not configured: set GEMINI_API_KEY on the server.' });
      sse.send('done', { toolCalls: 0, latencyMs: 0 });
      return sse.end();
    }

    const gate = new YesGate(user.id, lastUserMessage);
    const tools = buildAgentTools(user, gate, sse.send, () => toolCalls++);
    const result = await streamAgentTurn({ system: systemPrompt(user), messages, tools, emit: sse.send });

    if (result.ok) {
      sse.send('done', {
        toolCalls, latencyMs: Date.now() - started, model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens,
        costUsd: estimateCostUsd(result.inputTokens, result.outputTokens), billedUsd: 0,
      });
    } else {
      sse.send('error', { message: result.error });
      sse.send('done', { toolCalls, latencyMs: Date.now() - started });
    }
    sse.end();
  }
}
