import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { WarehousesService } from './warehouses.service';
import { CreateWarehouseDto, UpdateWarehouseDto } from './dto/reference.dto';

@ApiTags('Inventory · Warehouses')
@Controller('inventory/warehouses')
export class WarehousesController {
  constructor(private readonly warehouses: WarehousesService) {}

  @Get()
  @RequirePermissions('inventory.stock.read')
  @ApiOperation({ summary: 'List warehouses (default first, then by code)' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  findAll(
    @Query('includeInactive', new ParseBoolPipe({ optional: true })) includeInactive?: boolean,
  ) {
    return this.warehouses.list(includeInactive ?? false);
  }

  @Get(':id')
  @RequirePermissions('inventory.stock.read')
  @ApiOperation({ summary: 'Get a warehouse' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.warehouses.get(id);
  }

  @Post()
  @RequirePermissions('inventory.warehouse.manage')
  @ApiOperation({ summary: 'Create a warehouse (the first one becomes the default)' })
  create(@Body() dto: CreateWarehouseDto, @CurrentUser() user: RequestUser) {
    return this.warehouses.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('inventory.warehouse.manage')
  @ApiOperation({ summary: 'Edit code, name, address or (de)activate a warehouse' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWarehouseDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.warehouses.update(id, dto, user);
  }

  @Post(':id/set-default')
  @HttpCode(200)
  @RequirePermissions('inventory.warehouse.manage')
  @ApiOperation({ summary: 'Make this warehouse the only default one' })
  setDefault(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.warehouses.setDefault(id, user);
  }
}
