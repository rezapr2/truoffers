import { HttpException, HttpStatus } from '@nestjs/common';

/** The code given to an error page that didn't come from Foodbell's API: a wrong address, or a proxy in front of it. */
export const NOT_FROM_API = 'NOT_FROM_API';

/** All an owner is told when a sync fails, whatever the cause. The cause is in the log and on the admin's page. */
export const SYNC_UNFINISHED = 'The last sync didn’t finish. We’ll try again shortly, or use Sync now.';

function ownerMessage(foodbellStatus: number): string {
  if (foodbellStatus === 401 || foodbellStatus === 403) return 'Foodbell did not accept the request from TruOffers. This is a setup problem between the two services, not something you did. Please contact us.';
  if (foodbellStatus === 409) return 'Foodbell could not do this because of the store’s current connection. Check Site settings → TruOffers in your Foodbell dashboard: the store may already be connected to a listing.';
  if (foodbellStatus === 429) return 'Foodbell is getting too many requests right now. Please wait a few minutes and try again.';
  if (foodbellStatus >= 500) return 'Foodbell had a problem on its side. Please try again in a few minutes, and contact us if it keeps happening.';
  return 'We got an unexpected answer from Foodbell. Please try again in a few minutes, and contact us if it keeps happening.';
}

/**
 * Foodbell answered, but not with what we asked for. The owner gets a message they can act on; what Foodbell said
 * is in `reason`, for the log and admins. Foodbell's status is never passed on as ours: a 401 would sign the owner out.
 */
export class FoodbellError extends HttpException {
  constructor(
    readonly foodbellStatus: number,
    readonly foodbellCode: string | undefined,
    readonly reason: string,
  ) {
    super(ownerMessage(foodbellStatus), foodbellStatus === 409 ? HttpStatus.CONFLICT : HttpStatus.SERVICE_UNAVAILABLE);
  }
}
