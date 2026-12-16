import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import { ArrayMaxSize, IsArray, IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { Model, Types } from 'mongoose';
import slugify from 'slugify';
import { escapeRegex } from '../businesses/businesses.service';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { Capability, RequireCapability } from '../common/permissions';
import { AuditService } from '../scraper/audit/audit.service';
import { BlogPost, BlogPostDocument, BlogPostSchema } from '../schemas/blog.schema';

// An uploaded image (/api/files/public/...) or a full https URL
const IMAGE_URL = /^(\/api\/files\/public\/\S+|https:\/\/\S+|)$/;
const PAGE_SIZE = 12;

class BlogPostDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(160) title?: string;
  @IsOptional() @IsString() @MaxLength(120) slug?: string;
  @IsOptional() @IsString() @MaxLength(400) excerpt?: string;
  @IsOptional() @IsString() @MaxLength(50000) body?: string;
  @IsOptional() @IsString() @Matches(IMAGE_URL, { message: 'Upload the cover image again' }) coverUrl?: string;
  @IsOptional() @IsString() @MaxLength(160) coverAlt?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(6) @IsString({ each: true }) @MaxLength(40, { each: true }) tags?: string[];
  @IsOptional() @IsIn(['draft', 'published']) status?: string;
  // A future date schedules the post; null clears it (publishing then dates it now)
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsDateString({}, { message: 'Choose a valid publish date' }) publishedAt?: string | null;
  @IsOptional() @IsString() @MaxLength(70) seoTitle?: string;
  @IsOptional() @IsString() @MaxLength(170) seoDescription?: string;
}

const PUBLIC_FIELDS = 'slug title excerpt coverUrl coverAlt tags publishedAt authorName seoTitle seoDescription updatedAt';
// Published and due: scheduled posts stay hidden until their date
const live = () => ({ status: 'published', publishedAt: { $lte: new Date() } });

@Injectable()
export class BlogService {
  constructor(
    @InjectModel(BlogPost.name) private readonly posts: Model<BlogPostDocument>,
    private readonly audit: AuditService,
  ) {}

  async publicList(query: { tag?: string; page?: string }) {
    const filter: Record<string, unknown> = live();
    if (query.tag) filter.tags = query.tag;
    const page = Math.max(1, parseInt(query.page ?? '1', 10) || 1);
    const [items, total, tags] = await Promise.all([
      this.posts.find(filter).select(PUBLIC_FIELDS).sort({ publishedAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
      this.posts.countDocuments(filter),
      this.posts.distinct('tags', live()),
    ]);
    return { items, total, page, pages: Math.ceil(total / PAGE_SIZE), tags: (tags as string[]).sort() };
  }

  /** Every live post, newest first, for the sitemap and the RSS feed (the paged list stops at 12). */
  publicAll() {
    return this.posts.find(live()).select(PUBLIC_FIELDS).sort({ publishedAt: -1 }).limit(5000).lean();
  }

  /** A live post with up to 3 related ones, or `{ redirect }` when the address is one the post had before a rename. */
  async publicPost(slug: string) {
    const key = slug.toLowerCase();
    const post = await this.posts.findOne({ slug: key, ...live() }).select(`${PUBLIC_FIELDS} body`).lean();
    if (!post) {
      const renamed = await this.posts.findOne({ previousSlugs: key, ...live() }).select('slug').lean();
      if (renamed) return { redirect: renamed.slug };
      throw new NotFoundException('Post not found');
    }
    // Posts sharing a tag first, then the newest others, so every post links on to more reading
    const sameTag = post.tags.length
      ? await this.posts.find({ _id: { $ne: post._id }, tags: { $in: post.tags }, ...live() }).select(PUBLIC_FIELDS).sort({ publishedAt: -1 }).limit(3).lean()
      : [];
    const others =
      sameTag.length < 3
        ? await this.posts
            .find({ _id: { $nin: [post._id, ...sameTag.map((p) => p._id)] }, ...live() })
            .select(PUBLIC_FIELDS)
            .sort({ publishedAt: -1 })
            .limit(3 - sameTag.length)
            .lean()
        : [];
    return { post, related: [...sameTag, ...others] };
  }

  async adminList(query: { q?: string; status?: string }) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.q) filter.title = new RegExp(escapeRegex(query.q), 'i');
    return this.posts.find(filter).sort({ updatedAt: -1 }).limit(300).lean();
  }

  async adminGet(id: string) {
    const post = Types.ObjectId.isValid(id) ? await this.posts.findById(id).lean() : null;
    if (!post) throw new NotFoundException('Post not found');
    return post;
  }

  private slugFor(input: string) {
    return slugify(input, { lower: true, strict: true }).slice(0, 100);
  }

  async create(dto: BlogPostDto, author: AuthUser) {
    if (!dto.title) throw new BadRequestException('Give the post a title');
    const slug = this.slugFor(dto.slug || dto.title);
    if (!slug) throw new BadRequestException('Choose a web address for the post');
    if (await this.posts.exists({ slug })) throw new ConflictException('A post with that address already exists');
    const fields = this.fields(dto);
    if (dto.status === 'published' && !fields.publishedAt) fields.publishedAt = new Date();
    await this.releaseOldSlug(slug);
    const post = await this.posts.create({
      ...fields,
      slug,
      authorId: new Types.ObjectId(author.userId),
      authorName: author.name,
    });
    await this.audit.record({ action: 'blog.post_created', targetType: 'BlogPost', targetId: post._id, after: { title: post.title, slug, status: post.status } });
    return post;
  }

  async update(id: string, dto: BlogPostDto) {
    const post = Types.ObjectId.isValid(id) ? await this.posts.findById(id) : null;
    if (!post) throw new NotFoundException('Post not found');
    const before = { title: post.title, slug: post.slug, status: post.status };
    if (dto.slug !== undefined) {
      const slug = this.slugFor(dto.slug || dto.title || post.title);
      if (slug !== post.slug) {
        if (await this.posts.exists({ slug })) throw new ConflictException('A post with that address already exists');
        // A post that has been public keeps its old address as a redirect
        if (post.publishedAt) post.previousSlugs = [...new Set([...post.previousSlugs, post.slug])].filter((s) => s !== slug);
        await this.releaseOldSlug(slug, post._id);
        post.slug = slug;
      }
    }
    post.set(this.fields(dto));
    // Publishing for the first time dates the post; unpublishing keeps the date for when it comes back.
    if (post.status === 'published' && !post.publishedAt) post.publishedAt = new Date();
    await post.save();
    await this.audit.record({ action: 'blog.post_updated', targetType: 'BlogPost', targetId: post._id, before, after: { title: post.title, slug: post.slug, status: post.status } });
    return post;
  }

  async remove(id: string) {
    const post = Types.ObjectId.isValid(id) ? await this.posts.findByIdAndDelete(id) : null;
    if (!post) throw new NotFoundException('Post not found');
    await this.audit.record({ action: 'blog.post_deleted', targetType: 'BlogPost', targetId: id, before: { title: post.title, slug: post.slug } });
    return { deleted: true };
  }

  /** A post taking an address another post used to have: the live post wins, so the old redirect goes. */
  private async releaseOldSlug(slug: string, except?: Types.ObjectId) {
    await this.posts.updateMany({ previousSlugs: slug, ...(except ? { _id: { $ne: except } } : {}) }, { $pull: { previousSlugs: slug } });
  }

  private fields(dto: BlogPostDto) {
    const { slug: _slug, publishedAt, ...rest } = dto;
    const fields = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Record<string, unknown>;
    if (fields.tags) fields.tags = [...new Set((fields.tags as string[]).map((t) => t.trim()).filter(Boolean))];
    if (fields.coverUrl === '') fields.coverUrl = undefined;
    if (fields.coverAlt !== undefined) fields.coverAlt = (fields.coverAlt as string).trim() || undefined;
    if (publishedAt !== undefined) fields.publishedAt = publishedAt === null ? undefined : new Date(publishedAt);
    return fields;
  }
}

@Controller('blog')
export class BlogController {
  constructor(private readonly blog: BlogService) {}

  @Public()
  @Get()
  list(@Query('tag') tag?: string, @Query('page') page?: string) {
    return this.blog.publicList({ tag, page });
  }

  // Two segments, so no post address (one segment) can shadow it
  @Public()
  @Get('feed/all')
  all() {
    return this.blog.publicAll();
  }

  @Public()
  @Get(':slug')
  post(@Param('slug') slug: string) {
    return this.blog.publicPost(slug);
  }
}

@Controller('admin/blog')
@RequireCapability(Capability.CONTENT_MANAGE)
export class AdminBlogController {
  constructor(private readonly blog: BlogService) {}

  @Get()
  list(@Query('q') q?: string, @Query('status') status?: string) {
    return this.blog.adminList({ q, status });
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.blog.adminGet(id);
  }

  @Post()
  create(@Body() dto: BlogPostDto, @CurrentUser() user: AuthUser) {
    return this.blog.create(dto, user);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: BlogPostDto) {
    return this.blog.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.blog.remove(id);
  }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: BlogPost.name, schema: BlogPostSchema }])],
  controllers: [BlogController, AdminBlogController],
  providers: [BlogService],
})
export class BlogModule {}
