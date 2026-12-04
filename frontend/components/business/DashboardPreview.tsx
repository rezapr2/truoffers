import { BadgeCheckIcon, ChartIcon, ClickIcon, EyeIcon, HeartIcon, OffersIcon, StarIcon } from '@/components/icons';

/** A browser-window frame around a miniature dashboard screen. */
function Frame({ path, children }: { path: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-line rounded-2xl shadow-[0_18px_40px_-24px_rgba(16,70,47,0.45)] overflow-hidden" aria-hidden="true">
      <div className="flex items-center gap-1.5 px-4 py-2.5 bg-surface border-b border-line">
        <span className="w-2.5 h-2.5 rounded-full bg-tomato-soft" />
        <span className="w-2.5 h-2.5 rounded-full bg-sun-soft" />
        <span className="w-2.5 h-2.5 rounded-full bg-leaf" />
        <span className="ml-3 flex-1 text-[11px] font-bold text-muted bg-card rounded-md px-2.5 py-1 truncate">truoffers.co.uk{path}</span>
      </div>
      <div className="p-5 text-ink select-none">{children}</div>
    </div>
  );
}

function OfferScreen() {
  const field = (label: string, value: string) => (
    <div>
      <div className="text-[10.5px] font-extrabold uppercase tracking-wide text-muted mb-1">{label}</div>
      <div className="text-[13px] font-bold bg-surface border border-line rounded-lg px-3 py-2">{value}</div>
    </div>
  );
  return (
    <Frame path="/dashboard/offers/new">
      <div className="flex items-center gap-2 mb-4">
        <OffersIcon className="w-4 h-4 text-primary" />
        <span className="font-display font-extrabold text-[15px]">Post an offer</span>
        <span className="ml-auto text-[10.5px] font-extrabold text-muted">Step 2 of 4</span>
      </div>
      <div className="flex flex-col gap-3">
        {field('Title', '2 large pizzas + garlic bread £19.99')}
        {field('How customers redeem', 'Order online on your website')}
        <div className="grid grid-cols-2 gap-3">
          {field('Runs', 'Fri – Sun')}
          {field('Hours', '5pm – 10pm')}
        </div>
      </div>
      <div className="mt-4 btn-soft text-center text-[13px] font-extrabold py-2.5 rounded-xl">Publish offer</div>
    </Frame>
  );
}

// A fixed, smooth "views" curve for the sample chart
const POINTS = [18, 22, 20, 31, 28, 36, 42, 39, 47, 55, 51, 63, 70, 66];
function Chart() {
  const w = 280;
  const h = 84;
  const max = 75;
  const pts = POINTS.map((v, i) => [(i / (POINTS.length - 1)) * w, h - (v / max) * h] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-24" preserveAspectRatio="none">
      <defs>
        <linearGradient id="preview-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--color-primary)" stopOpacity="0.28" />
          <stop offset="1" stopColor="var(--color-primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill="url(#preview-fill)" />
      <path d={line} fill="none" stroke="var(--color-primary)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function InsightsScreen() {
  const stats = [
    { Icon: EyeIcon, label: 'Views', value: '1,284', tint: 'bg-tint-blue' },
    { Icon: HeartIcon, label: 'Saves', value: '96', tint: 'bg-tint-peach' },
    { Icon: ClickIcon, label: 'Order clicks', value: '213', tint: 'bg-tint-mint' },
  ];
  return (
    <Frame path="/dashboard/insights">
      <div className="flex items-center gap-2 mb-4">
        <ChartIcon className="w-4 h-4 text-primary" />
        <span className="font-display font-extrabold text-[15px]">Insights</span>
        <span className="ml-auto text-[10.5px] font-extrabold text-muted">Last 14 days</span>
      </div>
      <div className="grid grid-cols-3 gap-2 mb-3">
        {stats.map(({ Icon, label, value, tint }) => (
          <div key={label} className="bg-surface rounded-xl p-2.5">
            <span className={`w-7 h-7 rounded-full ${tint} text-primary flex items-center justify-center mb-1.5`}>
              <Icon className="w-3.5 h-3.5" />
            </span>
            <div className="font-display font-extrabold text-[16px] leading-none">{value}</div>
            <div className="text-[10.5px] font-bold text-muted mt-1">{label}</div>
          </div>
        ))}
      </div>
      <Chart />
    </Frame>
  );
}

function ProfileScreen() {
  return (
    <Frame path="/takeaway/your-takeaway">
      <div className="flex items-center gap-3 mb-3">
        <span className="w-12 h-12 rounded-full bg-sun-soft text-brand-deep font-display font-extrabold text-lg flex items-center justify-center">Y</span>
        <div>
          <div className="font-display font-extrabold text-[15px]">Your Takeaway</div>
          <div className="flex items-center gap-1 text-[11.5px] font-extrabold text-verified">
            <BadgeCheckIcon className="w-3.5 h-3.5" /> TruOffers verified
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1 text-[12px] font-extrabold">
          <StarIcon className="w-3.5 h-3.5 text-star" /> 4.8
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {['20% off every Tuesday', 'Free chips over £15', 'Family meal deal £24.99'].map((t, i) => (
          <div key={t} className="flex items-center justify-between bg-surface rounded-xl px-3 py-2.5">
            <span className="text-[12.5px] font-bold">{t}</span>
            <span className={`text-[10.5px] font-extrabold px-2 py-0.5 rounded-full ${i === 0 ? 'bg-sun text-[#43310A]' : 'bg-tint-mint text-primary'}`}>{i === 0 ? 'Today' : 'Live'}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 bg-brand-deep text-white text-center text-[12.5px] font-extrabold py-2.5 rounded-xl">Order direct from Your Takeaway</div>
    </Frame>
  );
}

const SCREENS = [
  { title: 'Post offers in a minute', body: 'Four quick steps: the deal, how customers redeem it, and when it runs.', Screen: OfferScreen },
  { title: 'See what’s working', body: 'Views, saves and order clicks for every offer, day by day.', Screen: InsightsScreen },
  { title: 'A verified page that sends orders to you', body: 'Customers see your live offers and order direct, with no middleman.', Screen: ProfileScreen },
];

/** The business dashboard, drawn with sample data for the /business page. */
export default function DashboardPreview() {
  return (
    <div className="grid lg:grid-cols-3 gap-6">
      {SCREENS.map(({ title, body, Screen }) => (
        <figure key={title} className="flex flex-col gap-4">
          <Screen />
          <figcaption>
            <div className="font-extrabold text-[16px]">{title}</div>
            <p className="text-[14px] text-muted mt-0.5 leading-relaxed">{body}</p>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
