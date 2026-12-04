import { ChevronDownIcon } from '@/components/icons';

export interface FaqItem {
  question: string;
  answer: React.ReactNode;
}

/** Questions that open in place (native details, so they work without JavaScript and are searchable with Ctrl+F). */
export default function Faq({ title = 'Questions', items, id = 'faq' }: { title?: string; items: FaqItem[]; id?: string }) {
  return (
    <section aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`} className="font-display text-2xl md:text-[30px] font-extrabold tracking-tight mb-6">
        {title}
      </h2>
      <div className="flex flex-col gap-3">
        {items.map((item) => (
          <details key={item.question} className="group bg-surface rounded-2xl open:bg-card open:border open:border-line">
            <summary className="flex items-center justify-between gap-4 px-6 py-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-extrabold text-[15.5px]">
              {item.question}
              <ChevronDownIcon className="w-5 h-5 flex-none text-muted transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-6 pb-5 -mt-1 text-[14.5px] text-ink-soft leading-relaxed">{item.answer}</div>
          </details>
        ))}
      </div>
    </section>
  );
}
