import { Controller, Get, Query } from '@nestjs/common';
import { SearchService, SearchSort } from './search.service';
import { Public } from '../common/decorators';

@Controller('search')
export class SearchController {
  constructor(private readonly service: SearchService) {}

  /** Suggestions while typing in the search box: postcodes, towns and takeaways. */
  @Public()
  @Get('suggest')
  suggest(@Query('q') q?: string) {
    return this.service.suggest(q ?? '');
  }

  /** "Leeds LS6": the place for a postcode or a position, for the location pill in the header. */
  @Public()
  @Get('locate')
  locate(@Query('postcode') postcode?: string, @Query('lat') lat?: string, @Query('lng') lng?: string) {
    return this.service.locate({ postcode, lat: lat ? parseFloat(lat) : undefined, lng: lng ? parseFloat(lng) : undefined });
  }

  @Public()
  @Get('offers')
  searchOffers(
    @Query('postcode') postcode?: string,
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
    @Query('category') category?: string,
    @Query('radiusKm') radiusKm?: string,
    @Query('discountType') discountType?: string,
    @Query('delivery') delivery?: string,
    @Query('collection') collection?: string,
    @Query('verifiedOnly') verifiedOnly?: string,
    @Query('limit') limit?: string,
    @Query('sort') sort?: string,
  ) {
    return this.service.searchOffers({
      sort: sort as SearchSort | undefined,
      postcode,
      lat: lat ? parseFloat(lat) : undefined,
      lng: lng ? parseFloat(lng) : undefined,
      category,
      radiusKm: radiusKm ? parseFloat(radiusKm) : undefined,
      discountType,
      delivery: delivery === 'true',
      collection: collection === 'true',
      verifiedOnly: verifiedOnly === 'true',
      limit: limit ? parseInt(limit, 10) : undefined,
    });
  }
}
