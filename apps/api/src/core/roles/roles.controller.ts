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
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequestUser } from '../../common/types/request-user';
import { RolesService } from './roles.service';
import { CreateRoleDto, UpdateRoleDto } from './dto/role.dto';

@ApiTags('Admin · Roles')
@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get('permissions')
  @RequirePermissions('admin.roles.manage')
  @ApiOperation({ summary: 'List every permission, grouped by module' })
  getPermissions() {
    return this.rolesService.listPermissions();
  }

  @Get()
  @RequirePermissions('admin.roles.manage')
  @ApiOperation({ summary: 'List roles (with user and permission counts)' })
  findAll() {
    return this.rolesService.list();
  }

  @Get(':id')
  @RequirePermissions('admin.roles.manage')
  @ApiOperation({ summary: 'Get a role with its permissions' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.get(id);
  }

  @Post()
  @RequirePermissions('admin.roles.manage')
  @ApiOperation({ summary: 'Create a role' })
  create(@Body() dto: CreateRoleDto, @CurrentUser() user: RequestUser) {
    return this.rolesService.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions('admin.roles.manage')
  @ApiOperation({ summary: 'Update a role name / description / permissions' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.rolesService.update(id, dto, user);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('admin.roles.manage')
  @ApiOperation({ summary: 'Delete a role (not allowed for system roles or roles still assigned)' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.rolesService.remove(id, user);
  }
}
