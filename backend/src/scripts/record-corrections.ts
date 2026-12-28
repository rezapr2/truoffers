import mongoose from 'mongoose';

/*
 * Live records found to be wrong on 28 December 2026 (migrate-mvp.ts, step 9d). The offers' words limit them to some
 * days or hours, but their fields said every day and any time, which their page and card repeated.
 */

interface Correction {
  collection: 'offers' | 'businesses';
  id: string;
  /** What the record has to say still: one that was edited since, or another database's, is left alone. */
  was: Record<string, unknown>;
  set: Record<string, unknown>;
}

const NOT_SET = { $in: [null, '', []] };

export const RECORD_CORRECTIONS: Correction[] = [
  // Bella Napoli: "Tuesdays only"
  { collection: 'offers', id: '6a5f509824811ec91a7ccc12', was: { title: 'Free garlic bread on Tuesdays', eligibleWeekdays: NOT_SET }, set: { eligibleWeekdays: ['tue'] } },
  // Smokestack Grill: "Dine-in and collection only"
  {
    collection: 'offers',
    id: '6a5f509824811ec91a7ccc10',
    was: { title: '2 for 1 on all burgers Mon–Wed', eligibleWeekdays: NOT_SET },
    set: { eligibleWeekdays: ['mon', 'tue', 'wed'], delivery: false, orderTypes: ['collection'] },
  },
  // Neptune Fish Bar: its hours as in the seed it came from
  {
    collection: 'offers',
    id: '6a5f509824811ec91a7ccc13',
    was: { title: '10% off collection before 5pm', dailyStartTime: NOT_SET, dailyEndTime: NOT_SET },
    set: { dailyStartTime: '11:30', dailyEndTime: '17:00', delivery: false, orderTypes: ['collection'] },
  },
  // Bearwood Pizza: the town was cut from its address wrongly
  { collection: 'businesses', id: '6b252f6cd5daad53512f909a', was: { town: 'Smethwick S' }, set: { town: 'Smethwick' } },
  // Spice Fusion: 31 Langley High Street is in Oldbury (Food Standards Agency register, 1660871)
  { collection: 'businesses', id: '6b258b7a59890f227878d3f2', was: { town: NOT_SET, address: /^31 Langley High St/ }, set: { town: 'Oldbury' } },
];

/** How many of them were still wrong, and are put right. */
export async function correctRecords(db: mongoose.mongo.Db): Promise<number> {
  let corrected = 0;
  for (const { collection, id, was, set } of RECORD_CORRECTIONS) {
    const result = await db.collection(collection).updateOne({ ...was, _id: new mongoose.Types.ObjectId(id) }, { $set: set });
    corrected += result.modifiedCount;
  }
  return corrected;
}
