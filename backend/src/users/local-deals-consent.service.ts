import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DEFAULT_DEALS_PER_WEEK, dealsQuestion, FIRST_DEALS_WORDING } from '../common/local-deals';
import { AddonKey, AddonProduct, AddonProductDocument } from '../schemas/addon.schema';

/** The question about paid alerts, as it is asked now, and what someone who says yes has agreed to. */
@Injectable()
export class LocalDealsConsentService {
  constructor(@InjectModel(AddonProduct.name) private readonly products: Model<AddonProductDocument>) {}

  async question() {
    const alert = await this.products.findOne({ key: AddonKey.QUIET_DAY_ALERT }).select('perWeek').lean();
    return dealsQuestion(alert?.perWeek ?? DEFAULT_DEALS_PER_WEEK);
  }

  /**
   * The wording and weekly limit to keep for someone saying yes. `shown` is the text they had in front of them: when it
   * isn't what we ask now, they are asked again. A page from before the text was sent showed the first wording.
   */
  async agreed(shown: string | undefined): Promise<{ wording: string; perWeek: number }> {
    if (shown === undefined) return { wording: FIRST_DEALS_WORDING, perWeek: DEFAULT_DEALS_PER_WEEK };
    const { wording, perWeek } = await this.question();
    if (shown !== wording) {
      throw new BadRequestException({ message: 'This has changed since you opened the page. Read it again and choose.', code: 'wording_changed' });
    }
    return { wording, perWeek };
  }
}
