'use client';

import { use } from 'react';
import { Alert, btn, Spinner } from '@/components/ui';
import { assetUrl } from '@/lib/api';
import { SITE_URL } from '@/lib/blog';
import { useApi } from '@/lib/hooks';
import { AdminPage, RequireCapability } from '../../../_components/admin-ui';
import type { Work } from '../../setup/[id]/page-draft';

/** In hundredths of the sheet's width: bigger for a short name, and never so big that its longest word is cut in two. */
function nameSize(name: string): number {
  const longest = Math.max(...name.split(/\s+/).map((word) => word.length));
  return Math.min(name.length <= 14 ? 11 : name.length <= 26 ? 8.5 : name.length <= 45 ? 6.5 : 5, 120 / longest);
}

/**
 * The A4 poster for the shop's window or counter. Everything is sized by the sheet's width (cqw), so what is on the screen
 * is what is printed, and its colours don't follow the dark theme. The green stops short of the edge: most printers can't
 * print right up to it.
 */
function Sheet({ name, slug }: { name: string; slug: string }) {
  return (
    <div className="@container w-full max-w-[210mm] print:w-[210mm] print:max-w-none">
      <div className="aspect-[210/297] print:aspect-auto print:h-[296mm] bg-[#fff] text-white p-[4.5cqw] shadow-canvas print:shadow-none [print-color-adjust:exact] font-display">
        <div className="h-full rounded-[5cqw] bg-[#10462f] flex flex-col items-center justify-between text-center px-[6cqw] py-[6cqw] overflow-hidden">
          <div className="flex flex-col gap-[2.5cqw] w-full">
            <div className="font-extrabold leading-[1.08] tracking-tight wrap-anywhere text-balance" style={{ fontSize: `${nameSize(name)}cqw` }}>
              {name}
            </div>
            <div className="font-extrabold text-sun text-[5.6cqw] leading-tight">Scan to see our offers</div>
          </div>
          <div className="bg-[#fff] rounded-[4cqw] p-[2.5cqw] w-[56cqw]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={assetUrl(`/api/qr/business/${slug}.png?src=poster&size=1024`)} alt={`QR code for ${name} on TruOffers`} className="block w-full aspect-square" />
          </div>
          <div className="flex flex-col items-center gap-[3cqw] w-full">
            <div className="text-[2.9cqw] leading-snug">
              <div>Open your phone’s camera and point it at the code.</div>
              <div className="wrap-anywhere">
                Or go to <span className="font-extrabold">{`${SITE_URL.replace(/^https?:\/\/(www\.)?/, '')}/takeaway/${slug}`}</span>
              </div>
            </div>
            <div className="flex items-center gap-[1.6cqw] font-extrabold tracking-tight text-[4.6cqw]">
              <svg viewBox="0 0 32 32" aria-hidden="true" className="w-[6cqw] h-[6cqw] text-sun">
                <rect width="32" height="32" rx="10" fill="currentColor" />
                <circle cx="11" cy="11" r="3" fill="#10462F" />
                <circle cx="21" cy="21" r="3" fill="#10462F" />
                <path d="M21 9 11 23" stroke="#10462F" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
              <span>
                Tru<span className="text-sun">Offers</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Poster({ id }: { id: string }) {
  const { data, error } = useApi<Work>(`/admin/addons/orders/${id}/setup`);
  if (error) {
    return (
      <AdminPage title="QR poster">
        <Alert tone="danger">{error}</Alert>
      </AdminPage>
    );
  }
  if (!data) return <Spinner />;
  const { name, slug } = data.business;
  return (
    <div className="px-5 md:px-10 py-8 print:p-0">
      <style>{'@page { size: A4 portrait; margin: 0 } @media print { html, body, .bg-backdrop, .bg-card { background: #fff !important } }'}</style>
      <div className="print:hidden max-w-[210mm] flex items-start justify-between gap-4 flex-wrap mb-6">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">QR poster</h1>
          <p className="text-sm text-muted mt-1.5">Print it on A4 with no margins, in colour.</p>
        </div>
        <button type="button" className={btn.primary} onClick={() => window.print()}>
          Print
        </button>
      </div>
      <Sheet name={name} slug={slug} />
    </div>
  );
}

export default function PosterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <RequireCapability capability="business.edit">
      <Poster id={id} />
    </RequireCapability>
  );
}
