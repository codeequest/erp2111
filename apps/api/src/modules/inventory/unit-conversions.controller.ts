import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { RequestUser } from '../../common/types/request-user';
import { UnitConversionsService } from './unit-conversions.service';
import {
  ConvertQueryDto,
  CreateUnitConversionDto,
  UpdateUnitConversionDto,
} from './dto/reference.dto';

@ApiTags('Inventory · Categories & units')
@Controller('inventory/unit-conversions')
export class UnitConversionsController {
  constructor(private readonly conversions: UnitConversionsService) {}

  @Get()
  @RequirePermissions('inventory.product.read')
  @ApiOperation({ summary: 'List unit conversions (1 from = factor x to)' })
  findAll() {
    return this.conversions.list();
  }

  @Get('convert')
  @RequirePermissions('inventory.product.read')
  @ApiOperation({ summary: 'Convert a quantity using a direct or inverse conversion' })
  convert(@Query() q: ConvertQueryDto) {
    return this.conversions.convert(q);
  }

  @Post()
  @RequirePermissions('inventory.product.write')
  @ApiOperation({ summary: 'Create a unit conversion' })
  create(@Body() dto: CreateUnitConversionDto, @CurrentUser() user: RequestUser) {
    return this.conversions.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('inventory.product.write')
  @ApiOperation({ summary: 'Edit a unit conversion' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUnitConversionDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.conversions.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('inventory.product.write')
  @ApiOperation({ summary: 'Delete a unit conversion' })
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    await this.conversions.remove(id, user);
  }
}
