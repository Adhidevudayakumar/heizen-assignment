import { Controller, Get, Query } from '@nestjs/common';
import { ShopService } from './shop.service.js';

const clamp = (value: string | undefined, fallback: number, max: number) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
};

@Controller()
export class ShopController {
  constructor(private readonly shop: ShopService) {}

  @Get('customers')
  customers() {
    return this.shop.listCustomers();
  }

  @Get('products')
  products() {
    return this.shop.listProducts();
  }

  @Get('orders')
  orders(@Query('limit') limit?: string) {
    return this.shop.listOrders(clamp(limit, 20, 200));
  }

  @Get('stats/summary')
  summary(@Query('days') days?: string) {
    return this.shop.summary(clamp(days, 30, 365));
  }
}
