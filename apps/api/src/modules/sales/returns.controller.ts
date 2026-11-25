import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { CreateReturnDto, ListDocsQueryDto } from './dto/deliveries.dto';
import { ReturnsService } from './returns.service';

@ApiTags('Sales · Returns')
@ApiBearerAuth()
@Controller('sales/returns')
export class ReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  @Get()
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'List customer returns' })
  findAll(@Query() query: ListDocsQueryDto) {
    return this.returns.findAll(query);
  }

  // Declared before ':id'.
  @Get('from-order/:salesOrderId')
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'What can be returned on a sales order (form prefill)' })
  prefill(@Param('salesOrderId', ParseUUIDPipe) salesOrderId: string) {
    return this.returns.prefill(salesOrderId);
  }

  @Get(':id')
  @RequirePermissions('sales.order.read')
  @ApiOperation({ summary: 'Get a customer return' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.returns.findOne(id);
  }

  @Post()
  @RequirePermissions('sales.return.create')
  @ApiOperation({ summary: 'Register a customer return (stock IN + credit note)' })
  create(@Body() dto: CreateReturnDto, @CurrentUser() user: RequestUser) {
    return this.returns.create(dto, user);
  }
}
