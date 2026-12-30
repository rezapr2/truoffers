'use client';

import { memo, useCallback, useState } from 'react';
import { TrashIcon } from '@/components/icons';
import { btn, Field, inputClass } from '@/components/ui';
import { plural } from '@/lib/format';
import { parseMenu } from '@/lib/menu-text';
import { dishRow, type DishRow } from './page-draft';

// As the API's ArrayMaxSize for a draft's menu
const MAX_DISHES = 500;
const cell = `${inputClass} px-3! py-2! text-sm!`;

type Change = (key: number, change: Partial<DishRow> | null) => void;

// On its own, so typing in one dish doesn't draw the other hundred again
const Dish = memo(function Dish({ dish, onChange }: { dish: DishRow; onChange: Change }) {
  const box = (field: 'section' | 'name' | 'description', label: string, maxLength: number, className: string) => (
    <input aria-label={label} placeholder={label} list={field === 'section' ? 'setup-sections' : undefined} maxLength={maxLength} className={`${cell} ${className}`} value={dish[field]} onChange={(e) => onChange(dish.key, { [field]: e.target.value })} />
  );
  return (
    <li className="grid grid-cols-[1fr_6rem_auto] @xl:grid-cols-[7rem_1fr_1fr_5rem_auto] gap-2 items-center @max-xl:border-b @max-xl:border-line @max-xl:pb-3">
      {box('section', 'Section', 60, '@max-xl:col-span-3')}
      {box('name', 'Dish', 120, '@max-xl:col-span-3')}
      {box('description', 'Description', 400, '')}
      <input aria-label="Price in pounds" placeholder="£" type="number" inputMode="decimal" min={0} step={0.01} className={cell} value={dish.price} onChange={(e) => onChange(dish.key, { price: e.target.value })} />
      <button type="button" aria-label={`Remove ${dish.name || 'this dish'}`} className="w-8 h-8 flex items-center justify-center text-muted hover:text-danger cursor-pointer" onClick={() => onChange(dish.key, null)}>
        <TrashIcon className="w-4 h-4" />
      </button>
    </li>
  );
});

/** The dishes to add, typed one by one or pasted as a list. */
export default function Dishes({ dishes, onChange }: { dishes: DishRow[]; onChange: (update: (dishes: DishRow[]) => DishRow[]) => void }) {
  const [text, setText] = useState<string | null>(null);
  const found = text ? parseMenu(text) : [];
  const room = MAX_DISHES - dishes.length;
  const change = useCallback<Change>((key, values) => onChange((all) => (values ? all.map((d) => (d.key === key ? { ...d, ...values } : d)) : all.filter((d) => d.key !== key))), [onChange]);
  return (
    <div className="@container flex flex-col gap-3">
      <datalist id="setup-sections">
        {[...new Set(dishes.map((d) => d.section).filter(Boolean))].map((section) => (
          <option key={section} value={section} />
        ))}
      </datalist>
      {dishes.length > 0 && (
        <ul className="flex flex-col gap-2 @max-xl:gap-3">
          {dishes.map((dish) => (
            <Dish key={dish.key} dish={dish} onChange={change} />
          ))}
        </ul>
      )}
      {text === null ? (
        <div className="flex gap-3 flex-wrap">
          <button type="button" className={btn.secondary} disabled={room < 1} onClick={() => onChange((all) => [...all, dishRow({ section: all.at(-1)?.section })])}>
            Add a dish
          </button>
          <button type="button" className={btn.secondary} disabled={room < 1} onClick={() => setText('')}>
            Paste a list
          </button>
        </div>
      ) : (
        <div className="bg-surface rounded-2xl p-4 flex flex-col gap-4">
          <Field label="One dish on each line, with its price at the end" hint="Put the description after a dash. A line without a price starts a new section.">
            <textarea autoFocus className={`${inputClass} min-h-44 bg-card`} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Pizzas\nMargherita - tomato and mozzarella 8.50\nPepperoni 9.50'} />
          </Field>
          {found.length > room && <p className="text-[12.5px] font-bold text-danger">There is room for {plural(room, 'more dish', 'more dishes')}.</p>}
          <div className="flex gap-3">
            <button
              type="button"
              className={btn.primary}
              disabled={!found.length || found.length > room}
              onClick={() => {
                onChange((all) => [...all, ...found.map(dishRow)]);
                setText(null);
              }}
            >
              {found.length ? `Add ${plural(found.length, 'dish', 'dishes')}` : 'Add them'}
            </button>
            <button type="button" className={btn.secondary} onClick={() => setText(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
