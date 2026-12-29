import Link from 'next/link';
import ContactForm from '@/components/ContactForm';
import PageHero from '@/components/PageHero';
import { Alert } from '@/components/ui';

export const metadata = {
  title: 'Contact us',
  description: 'Ask a question, report a problem with a listing, or get help with your business account.',
  alternates: { canonical: '/contact' },
};

type Param = string | string[] | undefined;
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://truoffers.co.uk';
const matching = (value: Param, pattern: RegExp) => (typeof value === 'string' && pattern.test(value) ? value : undefined);

/** The message for "Can't use this number? Contact us" on the claim page: the owner only has to say why. */
function claimMessage(takeaway: string, listing?: string) {
  if (!takeaway) return 'I run a takeaway on TruOffers and want to claim its listing, but I can’t use the phone number on it because:\n\n';
  if (!listing) return `Takeaway: ${takeaway} (not listed yet)\n\nI run this takeaway and want to add it, but I can’t use its phone number for the code because:\n\n`;
  return `Takeaway: ${takeaway}\nListing: ${SITE_URL}/takeaway/${listing}\n\nI run this takeaway and want to claim it, but I can’t use the phone number on the listing because:\n\n`;
}

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ topic?: Param; takeaway?: Param; business?: Param; listing?: Param }> }) {
  const { topic, takeaway, business, listing } = await searchParams;
  const claim = topic === 'claim';
  const claiming = claim && typeof takeaway === 'string' ? takeaway.trim().slice(0, 100) : '';
  return (
    <div>
      <PageHero title="Contact us" subtitle="Questions about an offer, a listing or your account. We usually reply within one working day." />
      <div className="mx-auto max-w-6xl px-5 md:px-10 py-10 grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-8">
        <section className="bg-card border border-line rounded-3xl p-7">
          <h2 className="font-display text-xl font-extrabold mb-5">Send us a message</h2>
          {claim && (
            <Alert className="mb-5">
              Tell us why you can’t use the number, and the right one if it’s wrong. We’ll reply by email and ask for proof that you run the takeaway, such as a business document.
            </Alert>
          )}
          <ContactForm
            businessId={claim ? matching(business, /^[a-f\d]{24}$/i) : undefined}
            initial={
              claim
                ? {
                    topic: 'claim',
                    subject: claiming ? `Claiming ${claiming}` : 'Claiming my takeaway',
                    message: claimMessage(claiming, matching(listing, /^[a-z\d-]{1,200}$/)),
                  }
                : undefined
            }
          />
        </section>
        <aside className="flex flex-col gap-4">
          {[
            ['Sales', 'Plans, promotions and supplier sponsorship', 'sales@truoffers.co.uk'],
            ['Partnerships', 'Foodbell integration, franchises and media', 'partners@truoffers.co.uk'],
          ].map(([title, desc, email]) => (
            <div key={email} className="bg-surface rounded-3xl p-6">
              <h2 className="font-display text-lg font-extrabold mb-1">{title}</h2>
              <p className="text-sm font-semibold text-muted mb-3">{desc}</p>
              <a href={`mailto:${email}`} className="text-primary font-bold">
                {email}
              </a>
            </div>
          ))}
          <div className="bg-surface rounded-3xl p-6 text-sm text-muted font-semibold">
            Own a takeaway listed here and want it removed? Use the <Link href="/removal-request" className="text-primary font-bold">removal request form</Link>.
          </div>
        </aside>
      </div>
    </div>
  );
}
