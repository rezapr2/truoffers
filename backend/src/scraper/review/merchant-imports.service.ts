import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { hasBusinessAccess } from '../../common/business-access';
import { Role } from '../../common/enums';
import { CandidateStatus, OfferRevisionStatus, RESOLVED_BRANCH_STATUSES } from '../../common/scraper.enums';
import { Business, BusinessDocument } from '../../schemas/business.schema';
import {
  ExtractedOfferCandidate,
  ExtractedOfferCandidateDocument,
} from '../../schemas/extracted-offer-candidate.schema';
import { OfferRevision, OfferRevisionDocument } from '../../schemas/offer-revision.schema';
import { Offer, OfferDocument } from '../../schemas/offer.schema';
import { ScrapedWebsite, ScrapedWebsiteDocument } from '../../schemas/scraped-website.schema';
import { changedRevisionFields, revisionValuesOf, revisionValuesOfExtraction } from '../lifecycle/offer-mapping';

// What a business sees of an offer found on its own website: the offer and where it was found, never scoring internals.
const MERCHANT_PROJECTION =
  'domain branchPaths title shortDescription terms offerType discountPercentage discountAmount originalPrice promotionalPrice freeItem promoCode minimumOrder requiredSpend collectionEligible deliveryEligible newCustomersOnly applicableProducts eligibleWeekdays dailyStartTime dailyEndTime startDate endDate sources lastCheckedAt status approvedOfferRefs createdAt';

@Injectable()
export class MerchantImportsService {
  constructor(
    @InjectModel(ExtractedOfferCandidate.name) private readonly candidates: Model<ExtractedOfferCandidateDocument>,
    @InjectModel(ScrapedWebsite.name) private readonly sites: Model<ScrapedWebsiteDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(Offer.name) private readonly offers: Model<OfferDocument>,
    @InjectModel(OfferRevision.name) private readonly revisions: Model<OfferRevisionDocument>,
  ) {}

  /** Changes the robot found on the business's website, against what each offer says here now. */
  async suggestionsFor(businessId: string, user: { userId: string; role: Role }) {
    const business = await this.assertCanManage(businessId, user);
    const revisions = await this.revisions
      .find({ businessRef: business._id, status: OfferRevisionStatus.PENDING })
      .select('offerRef domain proposed sources.url lastDetectedAt')
      .sort({ lastDetectedAt: -1 })
      .limit(100)
      .lean();
    const offers = await this.offers.find({ _id: { $in: revisions.map((r) => r.offerRef) }, businessId: business._id }).lean();
    return revisions.flatMap((revision) => {
      const offer = offers.find((o) => String(o._id) === String(revision.offerRef));
      if (!offer) return [];
      // Against the offer as it is now: its owner may have changed it since the change was found
      const current = revisionValuesOf(offer);
      const suggested = revisionValuesOfExtraction({ ...revision.proposed, sources: [], evidence: {} });
      const changedFields = changedRevisionFields(current, suggested);
      if (!changedFields.length) return [];
      return [{ _id: revision._id, offerId: offer._id, title: offer.title, domain: revision.domain, url: revision.sources[0]?.url, foundAt: revision.lastDetectedAt, changedFields, current, suggested }];
    });
  }

  // Candidates an admin sent to this business for confirmation and the business hasn't answered yet.
  async pendingFor(businessId: string, user: { userId: string; role: Role }) {
    const business = await this.assertCanManage(businessId, user);
    const sites = await this.sites
      .find({ businesses: { $elemMatch: { businessRef: business._id, matchStatus: { $in: RESOLVED_BRANCH_STATUSES } } } })
      .select('_id businesses.branchPath businesses.businessRef businesses.matchStatus')
      .lean();
    if (sites.length === 0) return [];

    const clauses = sites.map((site) => ({
      scrapedWebsiteRef: site._id,
      branchPaths: {
        $in: site.businesses
          .filter((b) => String(b.businessRef) === String(business._id) && RESOLVED_BRANCH_STATUSES.includes(b.matchStatus))
          .map((b) => b.branchPath),
      },
    }));
    const candidates = await this.candidates
      .find({ status: CandidateStatus.AWAITING_MERCHANT_CONFIRMATION, $or: clauses })
      .select(MERCHANT_PROJECTION)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    // A multi-branch candidate stays open until every branch answers; hide it from branches that already have.
    const answered = new Set(
      (
        await this.offers
          .find({ _id: { $in: candidates.flatMap((c) => c.approvedOfferRefs) }, businessId: business._id })
          .select('candidateRef')
          .lean()
      ).map((o) => String(o.candidateRef)),
    );
    return candidates
      .filter((c) => !answered.has(String(c._id)))
      .map(({ approvedOfferRefs: _refs, ...candidate }) => candidate);
  }

  private async assertCanManage(businessId: string, user: { userId: string; role: Role }) {
    const business = Types.ObjectId.isValid(businessId) ? await this.businesses.findById(businessId).select('_id ownerId members').lean() : null;
    if (!business) throw new NotFoundException('Business not found');
    if (!hasBusinessAccess(business, user, 'staff')) {
      throw new ForbiddenException('You do not manage this business');
    }
    return business;
  }
}
