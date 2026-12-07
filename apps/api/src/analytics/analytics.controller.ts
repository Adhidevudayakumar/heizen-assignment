import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { MetabaseService } from './metabase.service.js';

@Controller('analytics/metabase')
export class AnalyticsController {
  constructor(private readonly metabase: MetabaseService) {}

  /** Embeddable dashboards, each tagged with its app module. */
  @Get('dashboards')
  async dashboards() {
    const list = await this.metabase.listDashboards();
    return list.map((d) => ({ ...d, appUrl: this.metabase.appUrl(d.id) }));
  }

  /** Signed embed URL. Query params fill the dashboard's filters (e.g. ?region=West&customer_id=7). */
  @Get('dashboards/:id/embed')
  embed(@Param('id', ParseIntPipe) id: number, @Query() query: Record<string, string>) {
    return this.metabase.embedUrl(id, query);
  }
}
