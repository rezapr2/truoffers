import type { OrderMessage } from '@/lib/addons';
import { dateTime } from '@/lib/format';

/** What our team and the owner wrote to each other about an order, oldest first. */
export default function OrderMessages({ messages, reader }: { messages: OrderMessage[]; reader: 'owner' | 'staff' }) {
  const name = { team: 'Our team', owner: reader === 'owner' ? 'You' : 'The owner' };
  return (
    <ul className="flex flex-col gap-3">
      {messages.map((m, i) => (
        <li key={i} className={`rounded-2xl px-4 py-3 text-sm ${m.from === 'team' ? 'bg-tint-blue' : 'bg-surface'}`}>
          <div className="text-[12px] text-muted mb-0.5">
            <span className="font-bold">{name[m.from]}</span> · {dateTime(m.at)}
          </div>
          <p className="whitespace-pre-wrap wrap-anywhere">{m.text}</p>
        </li>
      ))}
    </ul>
  );
}
