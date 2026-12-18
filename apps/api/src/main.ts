import 'reflect-metadata';
import { env } from './config/env';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'fs';
import { join } from 'path';
import { AppModule } from './app.module';
import { migrate, one } from './database/database';
import { seed } from './database/seed/seed';
import { ensureDemoUsers } from './auth/demo-users';

/** Serves the built React app, falling back to index.html for client-side routes. */
function serveWebApp(app: NestExpressApplication) {
  if (!existsSync(env.paths.web)) return false;
  app.useStaticAssets(env.paths.web);
  app.use((req: any, res: any, next: any) =>
    req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/mcp') ? res.sendFile(join(env.paths.web, 'index.html')) : next());
  return true;
}

async function bootstrap() {
  await migrate();
  const { n } = await one<{ n: number }>('SELECT count(*)::int n FROM restaurants');
  if (!n) await seed();
  await ensureDemoUsers();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { cors: true });
  app.useBodyParser('json', { limit: '1mb' });
  app.enableShutdownHooks();
  const web = serveWebApp(app);

  await app.listen(env.port);
  console.log(`Twiggy API on http://localhost:${env.port}  (MCP: /mcp, web: ${web ? 'served' : 'not built'})`);
}

bootstrap();
