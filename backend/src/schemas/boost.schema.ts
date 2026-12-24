import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { BoostPlace } from '../common/enums';

export type BoostDocument = HydratedDocument<Boost>;

/**
 * A super admin puts a takeaway, or one of its offers, at the top of the places they choose for as long as they
 * choose: a kick-start for a new client, or part of a sponsorship. Labelled "Promoted" like a paid placement, shown
 * after the paid ones, and never taking one of their slots.
 */
@Schema({ timestamps: true })
export class Boost {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Business', required: true, index: true })
  businessId: Types.ObjectId;

  // Every place shows an offer except the takeaways page, which shows the takeaway itself
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Offer' })
  offerId?: Types.ObjectId;

  @Prop({ type: [{ type: String, enum: Object.values(BoostPlace) }], required: true })
  places: BoostPlace[];

  // Homepage: true shows it to every visitor, false only to those the takeaway reaches (or who set no location)
  @Prop({ default: false })
  everyone: boolean;

  // Offers page: only searches from these postcode districts; empty is every search the takeaway comes up in
  @Prop({ type: [String], default: [] })
  areas: string[];

  // Cuisine: only these; empty is each of the takeaway's own
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Category' }], default: [] })
  categoryIds: Types.ObjectId[];

  @Prop({ type: Date, required: true })
  startsAt: Date;

  @Prop({ type: Date, required: true })
  endsAt: Date;

  // An admin ended it early
  @Prop({ type: Date })
  stoppedAt?: Date;

  // Its turn in each place, set by an admin; without one it comes after those that have one, oldest first
  @Prop({ type: Object, default: {} })
  order?: Partial<Record<BoostPlace, number>>;

  @Prop()
  note?: string;

  @Prop({ default: true })
  tellOwner: boolean;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  createdBy?: Types.ObjectId;

  @Prop({ type: Date }) liveNotifiedAt?: Date;
  @Prop({ type: Date }) endedNotifiedAt?: Date;
}

export const BoostSchema = SchemaFactory.createForClass(Boost);
BoostSchema.index({ endsAt: 1, startsAt: 1 });
