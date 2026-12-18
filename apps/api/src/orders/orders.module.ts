import { Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { startSimulator } from './simulator';

@Module({ controllers: [OrdersController] })
export class OrdersModule implements OnModuleInit, OnApplicationShutdown {
  private stop?: () => void;
  onModuleInit() { this.stop = startSimulator(); }
  onApplicationShutdown() { this.stop?.(); }
}
