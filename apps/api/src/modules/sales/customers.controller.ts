import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { CustomersService } from './customers.service';
import { CreateCustomerDto, ListCustomersQueryDto, UpdateCustomerDto } from './dto/sales.dto';

@ApiTags('Sales · Customers')
@ApiBearerAuth()
@Controller('sales/customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('sales.customer.read')
  @ApiOperation({ summary: 'List / search customers (with balance)' })
  findAll(@Query() query: ListCustomersQueryDto) {
    return this.customers.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('sales.customer.read')
  @ApiOperation({ summary: 'Get a customer with balance, credit limit and open orders' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.customers.findOne(id);
  }

  @Post()
  @RequirePermissions('sales.customer.write')
  @ApiOperation({ summary: 'Create a customer' })
  create(@Body() dto: CreateCustomerDto, @CurrentUser() user: RequestUser) {
    return this.customers.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('sales.customer.write')
  @ApiOperation({ summary: 'Update a customer (isActive=false deactivates)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.customers.update(id, dto, user);
  }
}
