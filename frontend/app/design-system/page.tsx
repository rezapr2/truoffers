import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import * as Icons from '@/components/icons';
import CuisineArt from '@/components/CuisineArt';
import VerifiedBadge, { FoodbellTag } from '@/components/VerifiedBadge';
import { Alert, btn, Card, Field, inputClass, StatusPill } from '@/components/ui';
import { TabsDemo, ThemeDemo, ToggleDemo } from './Demos';

export const metadata: Metadata = {
  title: 'Design system',
  description: 'TruOffers colours, type, spacing and components, rendered from the code.',
  robots: { index: false, follow: false },
};

/*
 * The living style guide: every swatch, button and card below is the real token or component, so this page can't
 * drift from the product. Add a section here when you add a shared piece. Switch the theme (top right of the
 * section "Theme") to check a change in dark mode too.
 */

const COLOURS: { group: string; note: string; tokens: [string, string][] }[] = [
  {
    group: 'Brand',
    note: 'Deep green for bars and banners, brand green for primary buttons, sun yellow for the one call to action on green.',
    tokens: [
      ['brand-deep', 'Top bar, hero, footer, banners'],
      ['brand', 'Primary buttons (btn-soft)'],
      ['primary', 'Links, outlines, selected states'],
      ['sun', 'Call to action on green (btn-sun)'],
      ['sun-soft', 'Badges, owner banner'],
      ['leaf', 'Accents on green'],
      ['leaf-soft', 'Light text on green, mint fills'],
      ['tomato', 'Food accents, hearts'],
      ['tomato-strong', 'Tomato behind white text'],
    ],
  },
  {
    group: 'Neutrals',
    note: 'Surfaces stack card → surface → page. Text is ink, ink-soft for body, muted for secondary (all ≥ 4.5:1).',
    tokens: [
      ['card', 'Page and card background'],
      ['surface', 'Inputs, inner panels'],
      ['page', 'Chips, tracks'],
      ['line', 'Borders and dividers'],
      ['ink', 'Headings and main text'],
      ['ink-soft', 'Body copy'],
      ['muted', 'Secondary text'],
    ],
  },
  {
    group: 'Status',
    note: 'Verified green and danger red are for meaning only; never use primary for an error.',
    tokens: [
      ['verified', 'Verified, success, open now'],
      ['star', 'Ratings'],
      ['danger', 'Errors, destructive actions'],
      ['tint-blue', 'Icon circle (green tint)'],
      ['tint-peach', 'Icon circle (peach)'],
      ['tint-mint', 'Icon circle (mint)'],
    ],
  },
];

const TYPE: [string, string, string][] = [
  ['Display', 'font-display text-[40px] md:text-[64px] leading-[1.06] font-extrabold tracking-tight', 'Delicious deals'],
  ['Page title', 'font-display text-4xl font-extrabold tracking-tight', 'Takeaway directory'],
  ['Section', 'font-display text-2xl md:text-[30px] font-extrabold tracking-tight', 'How it works'],
  ['Card title', 'font-display text-lg font-extrabold', 'Your details'],
  ['Offer label', 'font-display text-[30px] leading-[1.05] font-extrabold text-brand-deep', '20% off'],
  ['Body', 'text-[15px] text-ink-soft leading-relaxed', 'Every live takeaway offer near you, in one search.'],
  ['Small', 'text-[13px] text-muted', 'Min order £15 · ends Sunday'],
  ['Eyebrow', 'text-[12px] font-extrabold uppercase tracking-[0.12em] text-primary', 'For business'],
];

const SPACING: [string, string][] = [
  ['1', '4px'],
  ['2', '8px'],
  ['3', '12px'],
  ['4', '16px'],
  ['5', '20px'],
  ['6', '24px'],
  ['8', '32px'],
  ['10', '40px'],
  ['16', '64px'],
];

const CUISINES = ['pizza', 'burger', 'curry', 'chicken', 'fish', 'kebab', 'noodles', 'pasta', 'dessert', 'dish'];

function Section({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="py-10 border-t border-line first:border-t-0">
      <h2 id={id} className="font-display text-2xl font-extrabold tracking-tight mb-1">
        {title}
      </h2>
      {note && <p className="text-[14px] text-muted mb-6 max-w-2xl">{note}</p>}
      {children}
    </section>
  );
}

export default function DesignSystemPage() {
  const iconEntries = Object.entries(Icons).filter(([name]) => name.endsWith('Icon')) as [string, (p: { className?: string }) => ReactNode][];

  return (
    <div className="mx-auto max-w-6xl px-5 md:px-10 py-14">
      <p className="text-[12px] font-extrabold uppercase tracking-[0.12em] text-primary mb-2">TruOffers</p>
      <h1 className="font-display text-4xl md:text-5xl font-extrabold tracking-tight mb-3">Design system</h1>
      <p className="text-[15px] text-ink-soft max-w-2xl leading-relaxed">
        The colours, type, spacing and components every page is built from. Everything here is rendered from the code
        (tokens in <code className="text-[13px] bg-surface px-1.5 py-0.5 rounded">app/globals.css</code>, pieces in{' '}
        <code className="text-[13px] bg-surface px-1.5 py-0.5 rounded">components/ui.tsx</code>), so it is always current.
        Use these instead of new hex colours or one-off buttons.
      </p>

      <Section id="ds-theme" title="Theme" note="Light, dark, or match the device. Check new work in both.">
        <ThemeDemo />
      </Section>

      <Section id="ds-colour" title="Colour" note="Use the token name in Tailwind classes: bg-brand-deep, text-muted, border-line.">
        <div className="flex flex-col gap-8">
          {COLOURS.map((c) => (
            <div key={c.group}>
              <h3 className="font-extrabold mb-1">{c.group}</h3>
              <p className="text-[13px] text-muted mb-3">{c.note}</p>
              <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {c.tokens.map(([token, use]) => (
                  <li key={token} className="bg-card border border-line rounded-2xl overflow-hidden">
                    <div className="h-16 border-b border-line" style={{ background: `var(--color-${token})` }} />
                    <div className="p-3">
                      <div className="text-[13px] font-extrabold">{token}</div>
                      <div className="text-[12px] text-muted leading-snug">{use}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section id="ds-type" title="Type" note="Poppins throughout. The weight scale is one step light: font-semibold is 400, font-bold 500, font-extrabold 600.">
        <dl className="flex flex-col gap-5">
          {TYPE.map(([name, cls, sample]) => (
            <div key={name} className="grid md:grid-cols-[180px_1fr] gap-1 md:gap-6 items-baseline">
              <dt className="text-[13px] font-bold text-muted">
                {name}
                <code className="block text-[11px] font-normal text-muted break-words">{cls}</code>
              </dt>
              <dd className={cls}>{sample}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="ds-space" title="Spacing and shape" note="The Tailwind 4px scale. Cards are rounded-3xl, inputs rounded-xl, buttons and chips fully round.">
        <div className="flex flex-col gap-2 mb-8">
          {SPACING.map(([step, px]) => (
            <div key={step} className="flex items-center gap-4 text-[13px]">
              <span className="w-12 font-bold">{step}</span>
              <span className="w-12 text-muted">{px}</span>
              <span className="h-3 rounded-full bg-primary" style={{ width: px }} />
            </div>
          ))}
        </div>
        <div className="flex gap-4 flex-wrap">
          {['rounded-xl', 'rounded-2xl', 'rounded-3xl', 'rounded-full'].map((r) => (
            <div key={r} className={`w-28 h-20 bg-surface border border-line ${r} flex items-center justify-center text-[12px] font-bold text-muted`}>
              {r}
            </div>
          ))}
        </div>
      </Section>

      <Section id="ds-buttons" title="Buttons" note="One primary action per view. Tap targets are at least 44px tall on phones. Import from components/ui (btn.*).">
        <div className="flex flex-wrap gap-3 items-center mb-6">
          <button type="button" className={btn.primary}>Primary</button>
          <button type="button" className={btn.secondary}>Secondary</button>
          <button type="button" className={btn.good}>Confirm</button>
          <button type="button" className={btn.danger}>Delete</button>
          <button type="button" className={btn.small}>Small</button>
          <button type="button" className={btn.smallPrimary}>Small primary</button>
          <button type="button" className={btn.link}>Text link</button>
          <button type="button" className={btn.primary} disabled>Disabled</button>
        </div>
        <div className="bg-brand-deep hero-pattern rounded-3xl p-6 flex flex-wrap gap-3 items-center">
          <span className="text-[13px] font-bold text-leaf-soft/85 mr-2">On green:</span>
          <button type="button" className="btn-sun text-[13px] font-extrabold px-6 py-3.5 rounded-full">Create a free account</button>
          <button type="button" className="border-[1.5px] border-white/40 text-white text-[13px] font-extrabold px-6 py-3.5 rounded-full hover:bg-white hover:text-brand-deep transition-colors">
            Browse takeaways
          </button>
        </div>
      </Section>

      <Section id="ds-chips" title="Chips, badges and status" note="Chips filter (aria-pressed); badges label; status pills report state.">
        <div className="flex flex-wrap gap-2 mb-5">
          <button type="button" aria-pressed="true" className="inline-flex items-center gap-2 min-h-10 px-4 rounded-full border border-primary bg-tint-blue text-primary text-sm font-bold">
            <CuisineArt slug="pizza" className="w-5 h-5" /> Pizza
          </button>
          <button type="button" aria-pressed="false" className="inline-flex items-center gap-2 min-h-10 px-4 rounded-full border border-line bg-card text-sm font-bold hover:border-primary">
            <CuisineArt slug="curry" className="w-5 h-5" /> Indian
          </button>
          <button type="button" aria-pressed="false" className="inline-flex items-center gap-2 min-h-10 px-4 rounded-full border border-line bg-card text-sm font-bold hover:border-primary">
            <Icons.CheckIcon className="w-4 h-4" /> Verified only
          </button>
        </div>
        <div className="flex flex-wrap gap-3 items-center mb-5">
          <VerifiedBadge level={2} />
          <VerifiedBadge level={0} />
          <FoodbellTag show />
          <span className="bg-sun text-[#43310A] text-[11px] font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-full">Most popular</span>
          <span className="bg-tomato-strong text-white text-[11px] font-extrabold px-2.5 py-1 rounded-full">Ends tonight</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {['active', 'pending', 'scheduled', 'paused', 'rejected', 'expired'].map((s) => (
            <StatusPill key={s} status={s} />
          ))}
        </div>
      </Section>

      <Section id="ds-cards" title="Cards" note="bg-card, border-line, rounded-3xl, p-6. Lift on hover with shadow-lg only when the whole card is clickable.">
        <div className="grid md:grid-cols-3 gap-4">
          <Card>
            <h3 className="font-display text-lg font-extrabold mb-1">Card</h3>
            <p className="text-sm text-muted">The default container for a group of content.</p>
          </Card>
          <div className="bg-card border border-line rounded-3xl p-3 hover:shadow-lg transition-shadow">
            <div className="h-24 rounded-2xl bg-sun-soft food-pattern relative overflow-hidden">
              <CuisineArt slug="burger" className="absolute right-4 top-1/2 -translate-y-1/2 w-16 h-16 -rotate-12" />
            </div>
            <div className="px-2 pt-3 pb-1">
              <div className="font-display text-[30px] leading-[1.05] font-extrabold text-brand-deep">Buy 1 Get 1 Free</div>
              <div className="text-[13px] text-muted">Offer card: picture, label, who and when.</div>
            </div>
          </div>
          <div className="bg-surface rounded-3xl p-6">
            <h3 className="font-extrabold mb-1">Inner panel</h3>
            <p className="text-sm text-muted">bg-surface, no border: grouped settings or a promo inside a card.</p>
          </div>
        </div>
      </Section>

      <Section id="ds-forms" title="Form fields" note="Every input has a visible label (Field). Hints sit under the field; errors replace the hint, in danger red.">
        <div className="grid md:grid-cols-2 gap-6 max-w-3xl">
          <Field label="Postcode" hint="Shows offers near you first.">
            <input className={inputClass} placeholder="M14 5TQ" />
          </Field>
          <Field label="Email" error="Enter a valid email address" required>
            <input className={inputClass} defaultValue="name@" aria-invalid="true" />
          </Field>
          <Field label="Cuisine">
            <select className={inputClass} defaultValue="pizza">
              <option value="pizza">Pizza</option>
              <option value="indian">Indian</option>
            </select>
          </Field>
          <div className="flex items-end">
            <ToggleDemo />
          </div>
        </div>
        <div className="mt-6">
          <TabsDemo />
        </div>
      </Section>

      <Section id="ds-feedback" title="Feedback" note="Alerts for page-level messages; toasts (bottom, auto-hide) for a finished action.">
        <div className="flex flex-col gap-3 max-w-2xl">
          <Alert tone="info">Info: something worth knowing.</Alert>
          <Alert tone="success">Success: your offer is live.</Alert>
          <Alert tone="warning">Warning: your plan renews tomorrow.</Alert>
          <Alert tone="danger">Error: we couldn’t save that.</Alert>
        </div>
      </Section>

      <Section id="ds-icons" title="Icons" note="One outline set (components/icons.tsx), 24px grid, 1.6 stroke, currentColor. Icon-only buttons need an aria-label. Never emoji.">
        <ul className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-3">
          {iconEntries.map(([name, Icon]) => (
            <li key={name} className="flex flex-col items-center gap-2 bg-surface rounded-2xl py-4 px-2">
              <Icon className="w-6 h-6" />
              <span className="text-[10.5px] text-muted text-center break-all">{name.replace(/Icon$/, '')}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="ds-cuisine" title="Cuisine illustrations" note="components/CuisineArt.tsx, matched by keywords in the cuisine's slug or name; anything else gets the covered dish.">
        <ul className="grid grid-cols-3 sm:grid-cols-5 gap-3">
          {CUISINES.map((c) => (
            <li key={c} className="flex flex-col items-center gap-2 bg-leaf-soft rounded-2xl py-5">
              <CuisineArt slug={c} className="w-14 h-14" />
              <span className="text-[12px] font-bold text-ink-soft">{c}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="ds-motion" title="Motion and accessibility" note="Rules every new piece follows.">
        <ul className="list-disc pl-5 text-[14.5px] text-ink-soft leading-relaxed space-y-1.5 max-w-3xl">
          <li>Text contrast at least 4.5:1 (WCAG 2.2 AA) in light and dark. Use the tokens; they are checked.</li>
          <li>Every control is reachable and usable by keyboard, with the visible focus ring (yellow on green).</li>
          <li>Tap targets at least 44px tall on phones; a small pill can extend its hit area with a ::before.</li>
          <li>Motion is short (≤ 250ms) and has a purpose: a press, a state change, a page change. “Reduce motion” turns it off.</li>
          <li>Images: uploads go through lib/images.ts (srcset, AVIF/WebP); below the fold they lazy-load.</li>
        </ul>
      </Section>
    </div>
  );
}
