import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CartModule } from './cart/cart.module';
import { CatalogModule } from './catalog/catalog.module';
import { GenieModule } from './genie/genie.module';
import { HealthController } from './health/health.controller';
import { McpModule } from './mcp/mcp.module';
import { OrdersModule } from './orders/orders.module';

@Module({
  imports: [AuthModule, CatalogModule, CartModule, OrdersModule, McpModule, GenieModule],
  controllers: [HealthController],
})
export class AppModule {}
