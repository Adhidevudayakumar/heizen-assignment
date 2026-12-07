import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ShopService, type NewOrder } from './shop.service.js';

const clamp = (value: string | undefined, fallback: number, max: number) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
};

@Controller()
export class ShopController {
  constructor(private readonly shop: ShopService) {}

  @Get('customers')
  customers(@Query('region') region?: string) {
    return this.shop.listCustomers(region || undefined);
  }

  @Get('customers/:id')
  customer(@Param('id', ParseIntPipe) id: number) {
    return this.shop.getCustomer(id);
  }

  @Get('products')
  products() {
    return this.shop.listProducts();
  }

  @Get('orders')
  orders(@Query('limit') limit?: string, @Query('region') region?: string) {
    return this.shop.listOrders(clamp(limit, 20, 200), region || undefined);
  }

  @Post('orders')
  createOrder(@Body() body: NewOrder) {
    return this.shop.createOrder(body);
  }

  /** Demo helper: generate random orders now. */
  @Post('orders/simulate')
  simulate(@Body() body: { count?: number }) {
    return this.shop.simulateOrders(clamp(String(body?.count ?? ''), 5, 50));
  }

  @Get('stats/summary')
  summary(@Query('days') days?: string) {
    return this.shop.summary(clamp(days, 30, 365));
  }
}
