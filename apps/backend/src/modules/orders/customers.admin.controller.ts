import { Controller, Get, Header, Query } from '@nestjs/common';
import {
  type CustomerLookup,
  type CustomerLookupQuery,
  customerLookupQuerySchema,
} from '@orderflow/shared';
import { type CurrentMember, Member } from '../../common/auth/current-member';
import { RequirePermission } from '../../common/auth/require-permission.decorator';
import { OrderRegisterService } from './order-register.service';

/**
 * `/api/admin/customers` (specs/006-admin-orders contracts/http-api.md,
 * FR-023): the phone lookup the order form uses. Only the name and the
 * number of orders leave; never an id, an address, or another store's
 * customer. Needs `customers.read`.
 */
@Controller('admin/customers')
export class CustomersAdminController {
  constructor(private readonly register: OrderRegisterService) {}

  @Get('lookup')
  @Header('Cache-Control', 'no-store')
  @RequirePermission('customers.read')
  lookup(
    @Member() member: CurrentMember,
    @Query({ schema: customerLookupQuerySchema }) query: CustomerLookupQuery,
  ): Promise<CustomerLookup> {
    return this.register.lookup(member, query.phone);
  }
}
