import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { CreateSupplierDto, ListSuppliersQueryDto, UpdateSupplierDto } from './dto/purchasing.dto';
import { SuppliersService } from './suppliers.service';

@ApiTags('Purchasing · Suppliers')
@ApiBearerAuth()
@Controller('purchasing/suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  @RequirePermissions('purchasing.supplier.read')
  @ApiOperation({ summary: 'List / search suppliers' })
  findAll(@Query() query: ListSuppliersQueryDto) {
    return this.suppliers.list(query);
  }

  @Get(':id')
  @RequirePermissions('purchasing.supplier.read')
  @ApiOperation({ summary: 'Get a supplier with balance due and recent orders' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.get(id);
  }

  @Post()
  @RequirePermissions('purchasing.supplier.write')
  @ApiOperation({ summary: 'Create a supplier (empty code = generated SUP-00001)' })
  create(@Body() dto: CreateSupplierDto, @CurrentUser() user: RequestUser) {
    return this.suppliers.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('purchasing.supplier.write')
  @ApiOperation({ summary: 'Update a supplier' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.suppliers.update(id, dto, user);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @RequirePermissions('purchasing.supplier.write')
  @ApiOperation({ summary: 'Deactivate a supplier (hidden from new orders)' })
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.suppliers.setActive(id, false, user);
  }

  @Post(':id/activate')
  @HttpCode(200)
  @RequirePermissions('purchasing.supplier.write')
  @ApiOperation({ summary: 'Reactivate a supplier' })
  activate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.suppliers.setActive(id, true, user);
  }
}
