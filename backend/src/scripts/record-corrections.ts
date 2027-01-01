import mongoose from 'mongoose';

/*
 * Live records found to be wrong on 28 December 2026 (migrate-mvp.ts, step 9d). The offers' words limit them to some
 * days or hours, but their fields said every day and any time, which their page and card repeated. The addresses came
 * later (step 9e): the website cleans up how one is written, but can't tell that part of it is wrong.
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

// As the Food Standards Agency's register has them, by its entry's number
export const ADDRESS_CORRECTIONS: Correction[] = [
  // Bearwood Pizza (1709332): "Smethwick S" was cut from "Smethwick" and what followed
  { collection: 'businesses', id: '6b252f6cd5daad53512f909a', was: { address: '609 Bearwood Road, Smethwick S' }, set: { address: '609 Bearwood Road' } },
  // UK Fried Chicken & Grill (the listing's own register entry): a heading of its website was read as part of the address
  { collection: 'businesses', id: '6b252f8cd5daad53512f913f', was: { address: '96 Weoley Castle Road, Birmingham Halal Food' }, set: { address: '96 Weoley Castle Road' } },
  // Stanley Fish Bar (1716528, at the same number and postcode): its name stood where the road should
  { collection: 'businesses', id: '6b1bc2081d9bbd18e3cc0fd4', was: { address: '20 Stanley Fish Bar, Oldbury' }, set: { address: '20 Stanley Road' } },
  // Santinos Pizzeria (1748564): misspelt, and the road given as its town
  {
    collection: 'businesses',
    id: '6b1aacffaa82a8a255491ea5',
    was: { address: /^Unit 9b Preimer Trading Estate/, town: 'Darthmouth Middleway' },
    set: { address: 'Unit 9b Premier Trading Estate, Dartmouth Middleway', town: 'Birmingham' },
  },
];

// Listed under their county before towns were checked. Both are in Birmingham, by their postcodes.
export const TOWN_CORRECTIONS: Correction[] = [
  // Pizza Marinos, B14 6EB
  { collection: 'businesses', id: '6b33eeb48bb726395c54c0e2', was: { town: 'West Midlands' }, set: { town: 'Birmingham' } },
  // Krispyz, B44 8PX
  { collection: 'businesses', id: '6b3538912f8ec8d60a869297', was: { town: 'West Midlands' }, set: { town: 'Birmingham' } },
];

/** How many of them were still wrong, and are put right. */
export async function correctRecords(db: mongoose.mongo.Db, corrections = RECORD_CORRECTIONS): Promise<number> {
  let corrected = 0;
  for (const { collection, id, was, set } of corrections) {
    const result = await db.collection(collection).updateOne({ ...was, _id: new mongoose.Types.ObjectId(id) }, { $set: set });
    corrected += result.modifiedCount;
  }
  return corrected;
}

const OLD_BADGE = '✓ TruOffers verified';
const NEW_BADGE = '✓ Verified';

/**
 * The badge reads "✓ Verified" since 29 December 2026: the help page's question about it and the blog post that
 * explains it quoted the old words. Only those words change, so anything else an admin has edited there stays.
 */
export async function correctBadgeWording(db: mongoose.mongo.Db): Promise<{ questions: number; posts: number }> {
  const question = await db
    .collection('sitecontents')
    .updateOne({ key: 'faqs', 'value.question': `What does “${OLD_BADGE}” mean?` }, { $set: { 'value.$.question': `What does “${NEW_BADGE}” mean?` } });
  const reworded = (field: string) => ({ $replaceAll: { input: `$${field}`, find: OLD_BADGE, replacement: NEW_BADGE } });
  const post = await db.collection('blogposts').updateOne(
    { slug: 'how-truoffers-verifies-takeaways', $or: [{ excerpt: { $regex: OLD_BADGE } }, { body: { $regex: OLD_BADGE } }] },
    [{ $set: { excerpt: reworded('excerpt'), body: reworded('body'), updatedAt: '$$NOW' } }],
  );
  return { questions: question.modifiedCount, posts: post.modifiedCount };
}

/**
 * The two emails that tell an owner the takeaway is verified, where an admin saved their own version: it wins over the
 * built-in text (platform/email-templates.ts), so it would go on naming the badge by its old words.
 */
export async function correctEmailWording(db: mongoose.mongo.Db): Promise<number> {
  const old = 'TruOffers verified';
  const reworded = (field: string) => ({
    $replaceAll: { input: { $replaceAll: { input: `$${field}`, find: `${old} badge`, replacement: 'Verified badge' } }, find: old, replacement: 'verified' },
  });
  const result = await db.collection('emailtemplates').updateMany(
    { key: { $in: ['claim_approved', 'claim_approved_foodbell'] }, $or: [{ subject: { $regex: old } }, { body: { $regex: old } }] },
    [{ $set: { subject: reworded('subject'), body: reworded('body'), updatedAt: '$$NOW' } }],
  );
  return result.modifiedCount;
}
