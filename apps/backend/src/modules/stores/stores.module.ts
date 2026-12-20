import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SettingsAdminController } from './settings.admin.controller';
import { StoresAdminController } from './stores.admin.controller';
import { StoresPublicController } from './stores.public.controller';
import { StoresService } from './stores.service';

/** Stores and, from US4, their members (plan.md §13.1). */
@Module({
  imports: [AuthModule],
  controllers: [StoresAdminController, StoresPublicController, SettingsAdminController],
  providers: [StoresService],
  exports: [StoresService],
})
export class StoresModule {}
