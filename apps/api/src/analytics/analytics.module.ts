import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller.js';
import { MetabaseService } from './metabase.service.js';

@Module({
  controllers: [AnalyticsController],
  providers: [MetabaseService],
  exports: [MetabaseService],
})
export class AnalyticsModule {}
