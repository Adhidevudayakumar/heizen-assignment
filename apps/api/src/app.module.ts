import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { ShopModule } from './shop/shop.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';

@Module({
  imports: [DatabaseModule, ShopModule, AnalyticsModule],
  controllers: [HealthController],
})
export class AppModule {}
