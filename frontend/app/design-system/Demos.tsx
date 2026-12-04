'use client';

import { useState } from 'react';
import { Tabs, Toggle } from '@/components/ui';
import ThemeSwitch from '@/components/ThemeSwitch';

/** The interactive pieces of the style guide (they hold state, so they render in the browser). */
export function ToggleDemo() {
  const [on, setOn] = useState(true);
  return <Toggle checked={on} onChange={setOn} label="New offers from takeaways I follow" hint="Toggle: a switch with a label and a hint." />;
}

export function TabsDemo() {
  const [tab, setTab] = useState<'live' | 'scheduled' | 'ended'>('live');
  return (
    <Tabs
      tabs={[
        { value: 'live', label: 'Live' },
        { value: 'scheduled', label: 'Scheduled' },
        { value: 'ended', label: 'Ended' },
      ]}
      active={tab}
      onChange={setTab}
      counts={{ live: 3, scheduled: 1 }}
    />
  );
}

export function ThemeDemo() {
  return <ThemeSwitch />;
}
