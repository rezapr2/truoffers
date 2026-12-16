import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type BlogPostDocument = HydratedDocument<BlogPost>;

/**
 * Blog posts written in the admin panel (Content → Blog). The body is plain text with a little markup (headings,
 * lists, quotes, **bold** and [links](/offers)), rendered as text by frontend/components/BlogBody.tsx.
 */
@Schema({ timestamps: true, collection: 'blogposts' })
export class BlogPost {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  slug: string;

  @Prop({ required: true, trim: true })
  title: string;

  // The summary on the blog index and in search results
  @Prop({ default: '' })
  excerpt: string;

  @Prop({ default: '' })
  body: string;

  @Prop()
  coverUrl?: string;

  // Describes the cover for screen readers and image search
  @Prop()
  coverAlt?: string;

  // Addresses the post had before it was renamed; they redirect to the current one so links and rankings carry over
  @Prop({ type: [String], default: [], index: true })
  previousSlugs: string[];

  // e.g. "City guides", "For owners"
  @Prop({ type: [String], default: [] })
  tags: string[];

  // draft | published
  @Prop({ default: 'draft', index: true })
  status: string;

  // A published post with a date in the future is scheduled: it stays hidden until then
  @Prop({ type: Date, index: true })
  publishedAt?: Date;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  authorId?: Types.ObjectId;

  @Prop()
  authorName?: string;

  @Prop()
  seoTitle?: string;

  @Prop()
  seoDescription?: string;
}

export const BlogPostSchema = SchemaFactory.createForClass(BlogPost);
BlogPostSchema.index({ status: 1, publishedAt: -1 });
