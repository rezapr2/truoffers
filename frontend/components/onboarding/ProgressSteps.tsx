import { ONBOARDING_STEPS, type OnboardingStep } from '@/lib/onboarding';
import { CheckIcon } from '../icons';

/** The four steps across the top: done ones ticked, the current one highlighted, and a bar that fills up. */
export default function ProgressSteps({ step }: { step: OnboardingStep }) {
  const current = step === 'done' ? ONBOARDING_STEPS.length : ONBOARDING_STEPS.findIndex((s) => s.key === step);
  const percent = Math.round(((step === 'done' ? current : current + 0.5) / ONBOARDING_STEPS.length) * 100);
  return (
    <nav aria-label="Sign-up progress" className="mb-8">
      <div className="flex items-center justify-between text-[13px] font-bold text-muted mb-2.5 md:hidden">
        <span>
          {step === 'done' ? 'All done' : `Step ${current + 1} of ${ONBOARDING_STEPS.length}`}
        </span>
        <span className="text-ink">{ONBOARDING_STEPS[Math.min(current, ONBOARDING_STEPS.length - 1)].label}</span>
      </div>
      <div className="h-2 rounded-full bg-surface overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="h-full bg-primary rounded-full transition-[width] duration-500" style={{ width: `${percent}%` }} />
      </div>
      <ol className="hidden md:grid grid-cols-4 gap-3 mt-3.5">
        {ONBOARDING_STEPS.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s.key} aria-current={active ? 'step' : undefined} className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center flex-none text-[13px] font-extrabold ${
                  done ? 'bg-primary text-white' : active ? 'bg-sun text-[#43310A]' : 'bg-surface text-muted'
                }`}
              >
                {done ? <CheckIcon className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <span className={`text-[13.5px] font-bold truncate ${active ? 'text-ink' : done ? 'text-ink-soft' : 'text-muted'}`}>{s.label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
