import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { PdfService } from '../../core/services/pdf.service';
import { CreateDeliveryDto, ListDocsQueryDto } from './dto/deliveries.dto';
import { PdfQueryDto } from './dto/sales.dto';
import { DeliveriesService } from './deliveries.service';

@ApiTags('Sales · Deliveries')
@ApiBearerAuth()
@Controller('sales/deliveries')
export class DeliveriesController {
  constructor(private readonly deliveries: DeliveriesService) {}

  @Get()
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'List deliveries' })
  findAll(@Query() query: ListDocsQueryDto) {
    return this.deliveries.findAll(query);
  }

  // Declared before ':id'.
  @Get('from-order/:salesOrderId')
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'What is left to deliver on a sales order (form prefill)' })
  prefill(@Param('salesOrderId', ParseUUIDPipe) salesOrderId: string) {
    return this.deliveries.prefill(salesOrderId);
  }

  @Get(':id')
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'Get a delivery' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.deliveries.findOne(id, user);
  }

  @Post()
  @RequirePermissions('sales.delivery.create')
  @ApiOperation({ summary: 'Deliver goods against a sales order (stock OUT)' })
  create(@Body() dto: CreateDeliveryDto, @CurrentUser() user: RequestUser) {
    return this.deliveries.create(dto, user);
  }

  @Get(':id/pdf')
  @RequirePermissions('sales.order.read')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download the delivery note PDF (no prices)' })
  async getPdf(@Param('id', ParseUUIDPipe) id: string, @Query() q: PdfQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.deliveries.pdfFile(id, q.lang ?? 'en');
    PdfService.send(res, buffer, filename);
  }
}
