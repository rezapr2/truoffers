'use client';

import { useState, type ReactNode } from 'react';
import { btn, Modal } from '@/components/ui';
import { TakeawayPicker } from '../promotions/Boosts';

export interface TestTakeaway {
  _id: string;
  name: string;
  verificationLevel?: number;
}

/** The takeaways that can order an add-on while it is off sale. `unverified`: it doesn't have to be verified first. */
export default function TestTakeaways({ value, onChange, unverified, children }: { value: TestTakeaway[]; onChange: (value: TestTakeaway[]) => void; unverified?: boolean; children: ReactNode }) {
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <div className="text-sm font-extrabold">Test takeaways</div>
      <p className="text-[12.5px] text-muted mt-0.5 mb-2">{children}</p>
      <div className="flex flex-wrap gap-2">
        {value.map((b) => (
          <button key={b._id} type="button" className={btn.small} aria-label={`Remove ${b.name}`} onClick={() => onChange(value.filter((t) => t._id !== b._id))}>
            {b.name} ✕
          </button>
        ))}
        <button type="button" className={btn.small} onClick={() => setAdding(true)}>
          + Add a takeaway
        </button>
      </div>
      {!unverified && value.some((b) => (b.verificationLevel ?? 2) < 2) && <p className="text-[12.5px] font-bold text-danger mt-2">A test takeaway has to be verified too.</p>}
      <Modal open={adding} onClose={() => setAdding(false)} title="Add a test takeaway">
        <TakeawayPicker
          onPick={(b) => {
            if (!value.some((t) => t._id === b._id)) onChange([...value, { _id: b._id, name: b.name }]);
            setAdding(false);
          }}
        />
      </Modal>
    </div>
  );
}
