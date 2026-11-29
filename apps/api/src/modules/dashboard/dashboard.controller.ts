import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { sendXlsx, writeWorkbook, type WorkbookSheet } from '../../common/excel';
import type { RequestUser } from '../../common/types/request-user';
import { ProductsService } from '../inventory/products.service';
import { DashboardService } from './dashboard.service';
import { ReportQueryDto } from './dto/report-query.dto';
import {
  lowStockSheet,
  profitByCategorySheet,
  profitByProductSheet,
  salesOverTimeSheet,
  topProductsSheet,
} from './report-export';

/** Dashboard figures and reports (T12). Contract: packages/shared/src/reports.ts */
@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
    private readonly productsService: ProductsService,
  ) {}

  @Get('summary')
  @RequirePermissions('dashboard.summary.view')
  @ApiOperation({
    summary: 'Key figures: sales today / month, receivables, payables, low stock (each per module permission)',
  })
  getSummary(@CurrentUser() user: RequestUser) {
    return this.dashboardService.summary(user);
  }

  @Get('top-products')
  @RequirePermissions('dashboard.summary.view', 'invoicing.invoice.read')
  @ApiOperation({ summary: 'Best-selling products for a period (default: this month, 5 rows)' })
  getTopProducts(@Query() q: ReportQueryDto) {
    return this.dashboardService.topProducts(q, 5);
  }

  @Get('low-stock')
  @RequirePermissions('dashboard.summary.view')
  @ApiOperation({ summary: 'Products below their minimum stock' })
  getLowStock() {
    return this.productsService.lowStockSummary();
  }

  // ── Reports ────────────────────────────────────────────────────────────────

  @Get('reports/top-products')
  @RequirePermissions('dashboard.reports.view')
  @ApiOperation({ summary: 'Best sellers: net quantity and revenue per product' })
  topProducts(@Query() q: ReportQueryDto) {
    return this.dashboardService.topProducts(q);
  }

  @Get('reports/top-products/export')
  @RequirePermissions('dashboard.reports.view')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Best sellers as .xlsx' })
  async topProductsExport(@Query() q: ReportQueryDto, @Res() res: Response) {
    const data = await this.dashboardService.topProducts(q);
    await this.send(res, `top-products_${data.period.from}_${data.period.to}`, topProductsSheet(data, q.lang ?? 'en'));
  }

  @Get('reports/profit-by-product')
  @RequirePermissions('dashboard.reports.view', 'inventory.cost.view')
  @ApiOperation({ summary: 'Revenue, cost, profit and margin per product' })
  profitByProduct(@Query() q: ReportQueryDto, @CurrentUser() user: RequestUser) {
    return this.dashboardService.profitByProduct(q, user);
  }

  @Get('reports/profit-by-product/export')
  @RequirePermissions('dashboard.reports.view', 'inventory.cost.view')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Profit per product as .xlsx' })
  async profitByProductExport(@Query() q: ReportQueryDto, @CurrentUser() user: RequestUser, @Res() res: Response) {
    const data = await this.dashboardService.profitByProduct(q, user);
    await this.send(res, `profit-by-product_${data.period.from}_${data.period.to}`, profitByProductSheet(data, q.lang ?? 'en'));
  }

  @Get('reports/profit-by-category')
  @RequirePermissions('dashboard.reports.view', 'inventory.cost.view')
  @ApiOperation({ summary: 'Revenue, cost, profit and margin per category' })
  profitByCategory(@Query() q: ReportQueryDto, @CurrentUser() user: RequestUser) {
    return this.dashboardService.profitByCategory(q, user);
  }

  @Get('reports/profit-by-category/export')
  @RequirePermissions('dashboard.reports.view', 'inventory.cost.view')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Profit per category as .xlsx' })
  async profitByCategoryExport(@Query() q: ReportQueryDto, @CurrentUser() user: RequestUser, @Res() res: Response) {
    const data = await this.dashboardService.profitByCategory(q, user);
    await this.send(res, `profit-by-category_${data.period.from}_${data.period.to}`, profitByCategorySheet(data, q.lang ?? 'en'));
  }

  @Get('reports/sales-over-time')
  @RequirePermissions('dashboard.reports.view')
  @ApiOperation({ summary: 'Net revenue per day or month (zero-filled series)' })
  salesOverTime(@Query() q: ReportQueryDto) {
    return this.dashboardService.salesOverTime(q);
  }

  @Get('reports/sales-over-time/export')
  @RequirePermissions('dashboard.reports.view')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Sales over time as .xlsx' })
  async salesOverTimeExport(@Query() q: ReportQueryDto, @Res() res: Response) {
    const data = await this.dashboardService.salesOverTime(q);
    await this.send(
      res,
      `sales-by-${data.granularity}_${data.period.from}_${data.period.to}`,
      salesOverTimeSheet(data, q.lang ?? 'en'),
    );
  }

  @Get('reports/low-stock')
  @RequirePermissions('dashboard.reports.view')
  @ApiOperation({ summary: 'Active products below their minimum stock' })
  lowStock() {
    return this.dashboardService.lowStock();
  }

  @Get('reports/low-stock/export')
  @RequirePermissions('dashboard.reports.view')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  @ApiOperation({ summary: 'Low stock as .xlsx' })
  async lowStockExport(@Query() q: ReportQueryDto, @Res() res: Response) {
    const data = await this.dashboardService.lowStock();
    await this.send(res, `low-stock_${this.dashboardService.today()}`, lowStockSheet(data, q.lang ?? 'en'));
  }

  private async send(res: Response, name: string, sheet: WorkbookSheet) {
    sendXlsx(res, `${name}.xlsx`, await writeWorkbook([sheet]));
  }
}
