import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { PdfService } from '../../core/services/pdf.service';
import {
  CreateFromSuggestionsDto,
  CreatePurchaseOrderDto,
  ListPurchaseOrdersQueryDto,
  PoPdfQueryDto,
  PoProductSearchQueryDto,
  UpdatePurchaseOrderDto,
} from './dto/purchasing.dto';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PoSuggestionsService } from './po-suggestions.service';

@ApiTags('Purchasing · Orders')
@ApiBearerAuth()
@Controller('purchasing/orders')
export class PurchaseOrdersController {
  constructor(
    private readonly orders: PurchaseOrdersService,
    private readonly suggestionsService: PoSuggestionsService,
  ) {}

  @Get()
  @RequirePermissions('purchasing.order.read')
  @ApiOperation({ summary: 'List purchase orders (status, supplier, dates, number)' })
  findAll(@Query() query: ListPurchaseOrdersQueryDto) {
    return this.orders.list(query);
  }

  // Static routes are declared before ':id'.
  @Get('lookups')
  @RequirePermissions('purchasing.order.write')
  @ApiOperation({ summary: 'Active suppliers and warehouses for the order form' })
  lookups() {
    return this.orders.lookups();
  }

  @Get('products')
  @RequirePermissions('purchasing.order.write')
  @ApiOperation({ summary: 'Search active products with purchase units and default prices' })
  products(@Query() query: PoProductSearchQueryDto) {
    return this.orders.productOptions(query.search);
  }

  @Get('suggestions')
  @RequirePermissions('purchasing.order.write')
  @ApiOperation({ summary: 'Products below their minimum stock, grouped by supplier' })
  suggestions() {
    return this.suggestionsService.suggestions();
  }

  @Post('suggestions')
  @RequirePermissions('purchasing.order.write')
  @ApiOperation({ summary: 'Create draft purchase orders from suggestion groups' })
  createFromSuggestions(@Body() dto: CreateFromSuggestionsDto, @CurrentUser() user: RequestUser) {
    return this.suggestionsService.createFromSuggestions(dto, user);
  }

  @Get(':id')
  @RequirePermissions('purchasing.order.read')
  @ApiOperation({ summary: 'Get a purchase order with lines and receipts' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(id);
  }

  @Post()
  @RequirePermissions('purchasing.order.write')
  @ApiOperation({ summary: 'Create a draft purchase order' })
  create(@Body() dto: CreatePurchaseOrderDto, @CurrentUser() user: RequestUser) {
    return this.orders.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('purchasing.order.write')
  @ApiOperation({ summary: 'Update a draft purchase order (lines replace all lines)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.update(id, dto, user);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @RequirePermissions('purchasing.order.confirm')
  @ApiOperation({ summary: 'Confirm a draft purchase order' })
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.orders.confirm(id, user);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('purchasing.order.confirm')
  @ApiOperation({ summary: 'Cancel a purchase order (only when nothing was received)' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.orders.cancel(id, user);
  }

  @Get(':id/pdf')
  @RequirePermissions('purchasing.order.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download the purchase order PDF (lang=en|fr|ar, ar prints right to left)' })
  async getPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PoPdfQueryDto,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.orders.pdfFile(id, query.lang);
    const download = query.download === '1' || query.download === 'true';
    PdfService.send(res, buffer, filename, !download);
  }
}
