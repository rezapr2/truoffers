import { Body, Controller, Get, Headers, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { IsBoolean, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { Capability, RequireCapability } from '../common/permissions';
import { StorageService } from '../platform/storage.service';
import { AddonFilesService } from './addon-files.service';
import { ContentOrdersService, RESULT_BYTES } from './content-orders.service';

class DeliverDto {
  // The owner reads this
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

class ApproveContentDto {
  @IsMongoId() fileId: string;
  @IsBoolean() social: boolean;
}

class ChangesDto {
  @IsMongoId() fileId: string;
  @IsString() @MaxLength(1000) text: string;
}

class SocialDto {
  @IsBoolean() allowed: boolean;
}

/** One post or video order: the owner checks the finished file here. */
@Controller('addon-orders')
export class ContentOrdersController {
  constructor(private readonly content: ContentOrdersService) {}

  @Post(':id/approve')
  approve(@Param('id') id: string, @Body() dto: ApproveContentDto, @CurrentUser() user: AuthUser) {
    return this.content.approve(id, dto, user);
  }

  @Post(':id/changes')
  changes(@Param('id') id: string, @Body() dto: ChangesDto, @CurrentUser() user: AuthUser) {
    return this.content.requestChanges(id, dto, user);
  }

  @Post(':id/social')
  social(@Param('id') id: string, @Body() dto: SocialDto, @CurrentUser() user: AuthUser) {
    return this.content.setSocialUse(id, dto.allowed, user);
  }
}

@Controller('admin/addons/orders')
export class AdminContentController {
  constructor(private readonly content: ContentOrdersService) {}

  // Written to a temporary file: videos are too big to hold in memory
  @RequireCapability(Capability.BUSINESS_EDIT)
  @Post(':id/file')
  @UseInterceptors(FileInterceptor('file', { dest: path.join(tmpdir(), 'truoffers-finished-files'), limits: { fileSize: RESULT_BYTES } }))
  async deliver(@Param('id') id: string, @Body() dto: DeliverDto, @UploadedFile() file: { path: string } | undefined, @CurrentUser() user: AuthUser) {
    try {
      return await this.content.deliver(id, file, dto.note, user);
    } finally {
      if (file) await rm(file.path, { force: true });
    }
  }
}

/** The files themselves, by a signed link. A video is asked for in many small parts, so requests aren't limited. */
@SkipThrottle()
@Controller('addon-files')
export class AddonFilesController {
  constructor(
    private readonly files: AddonFilesService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get(':id')
  async file(
    @Param('id') id: string,
    @Query('until') until: string,
    @Query('s') signature: string,
    @Query('download') download: string | undefined,
    @Headers('range') range: string | undefined,
    @Res() res: Response,
  ) {
    const { view, opened } = await this.files.openLink(id, until, signature, range);
    if (download) res.attachment(view.name);
    res.setHeader('Content-Type', view.mime);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if ('path' in opened) {
      // Answers Range requests itself
      res.sendFile(opened.path, { root: this.storage.root, cacheControl: false }, (err) => {
        if (!err || res.headersSent) return;
        for (const header of ['Content-Disposition', 'Cache-Control']) res.removeHeader(header);
        res.status(404).type('json').send({ statusCode: 404, message: 'File not found' });
      });
      return;
    }
    res.status(opened.status).set(opened.headers);
    // The visitor closing the page, or jumping ahead in a video, ends it early
    await pipeline(opened.body, res).catch(() => undefined);
  }
}
