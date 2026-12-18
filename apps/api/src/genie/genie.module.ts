import { Module } from '@nestjs/common';
import { GenieController } from './genie.controller';

@Module({ controllers: [GenieController] })
export class GenieModule {}
