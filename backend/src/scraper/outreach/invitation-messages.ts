/**
 * Spec §14 wording, for an administrator to copy. Nothing here sends anything: these are strings the admin
 * pastes into their own email, WhatsApp or phone call, having checked PECR applies (see the admin page).
 */

export interface InvitationContext {
  businessName: string;
  claimUrl: string;
  offerTitle?: string;
  expiresAt: Date;
  // False while the listing is unpublished: nothing may say that customers can see it
  live?: boolean;
}

// The wording the spec asks for, used unchanged in every channel.
export const CLAIM_PITCH =
  'We found and listed your current offer on TruOffers so nearby customers can discover it and order directly from you. ' +
  'Claim your free business page to verify the offer, update the details and track website and telephone clicks. ' +
  'TruOffers does not take orders or charge commission.';

// For a listing that isn't on the site until the takeaway confirms it.
export const UNPUBLISHED_PITCH =
  'We found your current offer on your website and prepared a free TruOffers page, so nearby customers can discover it and order directly from you. ' +
  'The page is not public. Claim it to check the offer and update the details, and it goes live once we have verified that you run the business. ' +
  'TruOffers does not take orders or charge commission.';

const ukDate = (date: Date) => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

export interface InvitationMessages {
  email: { subject: string; body: string };
  whatsapp: string;
  phone: string;
}

export function invitationMessages({ businessName, claimUrl, offerTitle, expiresAt, live = true }: InvitationContext): InvitationMessages {
  const pitch = live ? CLAIM_PITCH : UNPUBLISHED_PITCH;
  const offer = offerTitle ? `“${offerTitle}”` : 'your current offer';
  return {
    email: {
      subject: live ? `${businessName}: your offer is listed on TruOffers` : `${businessName}: your free TruOffers page is ready to claim`,
      body: [
        `Hello ${businessName},`,
        '',
        pitch,
        '',
        `${live ? `We are showing ${offer} from your website.` : `The page has ${offer} from your website.`} Claim your page here:`,
        claimUrl,
        '',
        `This link is for ${businessName} and works until ${ukDate(expiresAt)}.`,
        live ? 'If you would rather we did not list your offers at all, reply to this email and we will remove them.' : 'If you would rather not be on TruOffers, reply to this email and we will remove the page.',
      ].join('\n'),
    },
    whatsapp: [
      `Hello ${businessName} — ${pitch}`,
      '',
      `Claim your page: ${claimUrl}`,
      `(The link works until ${ukDate(expiresAt)}. Tell us if you would rather not be listed.)`,
    ].join('\n'),
    phone: [
      `Calling ${businessName}, ask for the owner or manager.`,
      '',
      `1. "${pitch}"`,
      `2. We found ${offer} on your own website. ${live ? 'It is live now, and you can correct or remove it once you claim the page.' : 'Customers cannot see it yet, and you can correct or remove it once you claim the page.'}`,
      '3. Offer to send the claim link by text or email:',
      `   ${claimUrl}`,
      `4. The link works until ${ukDate(expiresAt)}.`,
      '5. If they would rather not be listed, tell them we will remove it today, and record an opt-out.',
    ].join('\n'),
  };
}
