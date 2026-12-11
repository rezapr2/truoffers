import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Business, BusinessSchema } from '../schemas/business.schema';
import { FhrsService } from './fhrs.service';
import { HygieneService } from './hygiene.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Business.name, schema: BusinessSchema }])],
  providers: [FhrsService, HygieneService],
  exports: [FhrsService, HygieneService],
})
export class HygieneModule {}
