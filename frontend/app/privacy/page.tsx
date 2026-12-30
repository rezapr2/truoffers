import Link from 'next/link';

export const metadata = {
  title: 'Privacy policy',
  description: 'What TruOffers collects when you use the website or the Android app, what it is used for, and how to turn alerts off or have your data deleted.',
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-5 md:px-10 py-14">
      <h1 className="font-display text-4xl font-extrabold tracking-tight mb-6">Privacy policy</h1>
      <div className="text-[15px] font-semibold text-ink-soft leading-relaxed space-y-4">
        <p>
          We collect the minimum data needed to run TruOffers: account details you provide, the
          postcodes you search, and anonymous usage events (offer views, clicks) that power business
          analytics.
        </p>
        <p>
          We never sell personal data. Aggregated, anonymised trends (e.g. “demand for pizza in M14”)
          may be shared with listed businesses and suppliers.
        </p>
        <p>
          What we keep in your browser, and your choice about analytics, is explained on our{' '}
          <Link href="/cookies" className="text-primary underline underline-offset-2">cookies page</Link>.
        </p>
        <p>
          <strong className="text-ink">Asking about Foodbell.</strong> When a takeaway&rsquo;s owner asks about a Foodbell ordering
          website in their dashboard, we send the takeaway, name and phone number they checked on the form, with their public listing
          details, to the Foodbell team so they can get in touch. Foodbell and TruOffers are run by the same team. Nothing is sent
          unless the owner asks and agrees.
        </p>
        <p>
          <strong className="text-ink">Alerts about deals near you.</strong> These are off unless you say yes, and saying yes
          is separate from following a takeaway. Takeaways pay us to send them, always marked &ldquo;Promoted&rdquo;, between
          11am and 9pm, and you never get more a week than the number you agreed to. To send them we keep your postcode
          district, a point near your postcode rounded to about 1 km, and when we last sent you one. As a record of your
          choice we keep when you said yes and the words you said yes to. A takeaway sees only totals: how many people its
          deal reached, how many opened it, and how many tapped to order or call, never who you are or where you live. Turn
          them off on your account page, or from any alert or email, and we delete that point.
        </p>
        <p>
          <strong className="text-ink">The Android app.</strong> If you turn on notifications, your phone gets a random
          identifier from Google&apos;s Firebase Cloud Messaging and the app gives it to us, so we can send you alerts.
          With it we keep the area you chose (its postcode district and a point rounded to about 1 km, never your exact
          position), how far you&apos;ll travel, the cuisines you picked and which alerts you want. If you&apos;re signed
          in, it&apos;s linked to your account so takeaways you follow can reach you. You get at most three &ldquo;new
          offers near you&rdquo; alerts a day, and none between 10pm and 9am. Turn alerts off in the app (Account,
          Notifications) or in your phone&apos;s settings and we delete that record. It&apos;s also deleted with your
          account, and automatically if the app isn&apos;t opened for 90 days.
        </p>
        <p>
          The app uses your approximate location only when you tap &ldquo;Use my current location&rdquo;. It sends the same
          anonymous usage events as the website, with no device or visit identifier. When you use an offer, it sends a
          random number that changes every time the app opens, so one visit counts once towards the offer&apos;s limit.
        </p>
        <p>
          You can request deletion of your account and data at any time via
          support@truoffers.co.uk, in line with UK GDPR.
        </p>
        <p className="text-muted">
          Placeholder policy for the MVP — replace with a reviewed policy before public launch.
        </p>
      </div>
    </div>
  );
}
