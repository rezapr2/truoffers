'use client';

import { TrashIcon, UploadIcon } from '@/components/icons';
import LogoUpload from '@/components/LogoUpload';
import OpeningHoursFields from '@/components/OpeningHoursFields';
import { Alert, btn, Card, inputClass, SectionTitle } from '@/components/ui';
import type { AddonFile } from '@/lib/addons';
import { api, assetUrl, upload } from '@/lib/api';
import { plural } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import Dishes from './Dishes';
import type { PageForm, Work } from './page-draft';

const PICTURES = 'image/jpeg,image/png,image/webp';
type Place = 'gallery' | 'cover' | 'logo';
const PLACES: { place: Place; label: string }[] = [
  { place: 'gallery', label: 'Gallery' },
  { place: 'cover', label: 'Cover' },
  { place: 'logo', label: 'Logo' },
];

/** The page as the owner will see it: what is there now, with what we change. */
export default function PageFields({ work, setWork, form, setForm }: { work: Work; setWork: (update: (work: Work) => Work) => void; form: PageForm; setForm: (update: (form: PageForm) => PageForm) => void }) {
  const { order, business, plan, menu } = work;
  const action = useAction();
  const set = <K extends keyof PageForm>(key: K, value: PageForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const photos = work.files.filter((f) => f.kind === 'photo');
  const menus = work.files.filter((f) => f.kind === 'menu');
  const full = plan.maxPhotos >= 0 && form.photos.length >= plan.maxPhotos;

  const putIn = (place: Place, url: string) =>
    setForm((f) => (place === 'gallery' ? { ...f, photos: f.photos.includes(url) ? f.photos : [...f.photos, url] } : { ...f, [place === 'cover' ? 'coverUrl' : 'logoUrl']: url }));
  const own = (key: string, path: string, file: File, apply: (url: string) => void) => action.run(key, () => upload<{ url: string }>(path, file)).then((saved) => saved && apply(saved.url));
  // The owner's files are private: using one makes a copy the page can show
  const copy = async ({ _id, publicUrl }: AddonFile, apply: (url: string) => void) => {
    const url = publicUrl ?? (await action.run(_id, () => api<{ url: string }>(`/admin/addons/orders/${order._id}/setup/files`, { method: 'POST', body: JSON.stringify({ fileId: _id }) })))?.url;
    if (!url) return;
    if (!publicUrl) setWork((w) => ({ ...w, files: w.files.map((f) => (f._id === _id ? { ...f, publicUrl: url } : f)) }));
    apply(url);
  };
  const isIn = (place: Place, url: string | undefined) => !!url && (place === 'gallery' ? form.photos.includes(url) : url === (place === 'cover' ? form.coverUrl : form.logoUrl));

  return (
    <>
      <Card className="flex flex-col gap-5">
        <SectionTitle className="mb-0!">Photos</SectionTitle>
        {action.error && <Alert tone="danger">{action.error}</Alert>}
        {photos.length > 0 && (
          <div>
            <h3 className="text-sm font-extrabold mb-2">From the owner</h3>
            <ul className="grid grid-cols-2 sm:grid-cols-4 2xl:grid-cols-5 gap-3">
              {photos.map((photo) => (
                <li key={photo._id} className="min-w-0">
                  <a href={assetUrl(photo.url)} target="_blank" rel="noopener noreferrer" title={photo.name}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={assetUrl(photo.url)} alt={photo.name} className={`w-full aspect-square object-cover rounded-xl bg-surface ${action.busy === photo._id ? 'opacity-50' : ''}`} />
                  </a>
                  <div className="flex flex-wrap gap-x-3 mt-1.5 text-[12.5px]">
                    {PLACES.map(({ place, label }) => {
                      const on = isIn(place, photo.publicUrl);
                      return (
                        <button key={place} type="button" className={on ? 'font-bold text-verified' : btn.link} disabled={on || !!action.busy || (place === 'gallery' && full)} onClick={() => void copy(photo, (url) => putIn(place, url))}>
                          {on ? `✓ ${label}` : label}
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div>
          <h3 className="text-sm font-extrabold mb-2">Logo</h3>
          <LogoUpload name={business.name} value={form.logoUrl} onChange={(url) => set('logoUrl', url || (business.logoUrl ?? ''))} />
        </div>
        <div className="max-w-md">
          <h3 className="text-sm font-extrabold mb-2">Cover photo</h3>
          {form.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={assetUrl(form.coverUrl)} alt="The cover photo" className="w-full aspect-[8/3] object-cover rounded-2xl bg-surface mb-2" />
          )}
          <FileButton label={form.coverUrl ? 'Replace' : 'Upload'} accept={PICTURES} busy={action.busy === 'cover'} onPick={(file) => void own('cover', '/uploads/image', file, (url) => putIn('cover', url))} />
          <p className="text-[12.5px] text-muted mt-1.5">Wide, at least 1600×600. Without one, customers see the first photo.</p>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-3 mb-2">
            <h3 className="text-sm font-extrabold">Gallery</h3>
            <span className="text-[13px] text-muted">{plan.maxPhotos < 0 ? plural(form.photos.length, 'photo') : `${form.photos.length} of ${plan.maxPhotos} on the ${plan.name} plan`}</span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
            {form.photos.map((photo) => (
              <div key={photo} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={assetUrl(photo)} alt="" className="w-full aspect-square object-cover rounded-xl" />
                <button type="button" aria-label="Remove photo" onClick={() => set('photos', form.photos.filter((p) => p !== photo))} className="tap-overlay absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-card/90 flex items-center justify-center cursor-pointer">
                  <TrashIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {!full && (
              <label className={`aspect-square rounded-xl border-2 border-dashed border-line flex flex-col items-center justify-center gap-1 text-muted text-xs font-bold cursor-pointer hover:border-primary focus-within:border-primary ${action.busy === 'photo' ? 'opacity-50 pointer-events-none' : ''}`}>
                <UploadIcon className="w-5 h-5" />
                {action.busy === 'photo' ? 'Uploading…' : 'Add photo'}
                <FileInput accept={PICTURES} onPick={(file) => void own('photo', '/uploads/image', file, (url) => putIn('gallery', url))} />
              </label>
            )}
          </div>
        </div>
      </Card>

      <Card className="flex flex-col gap-4">
        <SectionTitle className="mb-0!">Menu</SectionTitle>
        {menu.foodbell && <Alert tone="warning">Their menu comes from their Foodbell site. Customers won’t see dishes added here while it does.</Alert>}
        <div className="flex items-center gap-x-5 gap-y-2 flex-wrap text-sm">
          {order.menuUrl && (
            <a href={order.menuUrl} target="_blank" rel="noopener noreferrer" className={btn.link}>
              Their menu online
            </a>
          )}
          {menus.map((file) => {
            const used = !!file.publicUrl && file.publicUrl === form.menuPdfUrl;
            return (
              <span key={file._id} className="flex items-center gap-3 min-w-0">
                <a href={assetUrl(file.url)} target="_blank" rel="noopener noreferrer" className={`${btn.link} truncate`}>
                  {file.name}
                </a>
                {file.mime === 'application/pdf' && (
                  <button type="button" className={btn.small} disabled={used || !!action.busy} onClick={() => void copy(file, (url) => set('menuPdfUrl', url))}>
                    {used ? '✓ On the page' : 'Put on the page'}
                  </button>
                )}
              </span>
            );
          })}
        </div>
        <div className="flex items-center gap-3 flex-wrap text-sm">
          <span className="font-extrabold">Menu PDF</span>
          {form.menuPdfUrl ? (
            <a href={assetUrl(form.menuPdfUrl)} target="_blank" rel="noopener noreferrer" className={btn.link}>
              Open it
            </a>
          ) : (
            <span className="text-muted">None</span>
          )}
          <FileButton label={form.menuPdfUrl ? 'Replace' : 'Upload'} accept="application/pdf" busy={action.busy === 'menu'} onPick={(file) => void own('menu', '/uploads/menu', file, (url) => set('menuPdfUrl', url))} />
        </div>
        <div>
          <h3 className="text-sm font-extrabold">Dishes to add</h3>
          <p className="text-[12.5px] text-muted mb-3">{menu.dishes ? `The page has ${plural(menu.dishes, 'dish', 'dishes')} already. These come after them.` : 'The page has none yet.'}</p>
          <Dishes dishes={form.dishes} onChange={(update) => setForm((f) => ({ ...f, dishes: update(f.dishes) }))} />
        </div>
      </Card>

      <Card className="flex flex-col gap-4">
        <SectionTitle className="mb-0!">Description</SectionTitle>
        <textarea aria-label="Description" rows={5} maxLength={1500} className={inputClass} value={form.description} onChange={(e) => set('description', e.target.value)} />
      </Card>

      <Card className="flex flex-col gap-4">
        <SectionTitle className="mb-0!">Opening hours</SectionTitle>
        <OpeningHoursFields hours={form.openingHours} note="Leave a day empty if you don’t know its hours." onChange={(hours) => set('openingHours', hours)} />
      </Card>
    </>
  );
}

function FileInput({ accept, onPick }: { accept: string; onPick: (file: File) => void }) {
  return (
    <input
      type="file"
      accept={accept}
      className="sr-only"
      onChange={(e) => {
        const file = e.target.files?.[0];
        // Cleared, so the same file can be picked again
        e.target.value = '';
        if (file) onPick(file);
      }}
    />
  );
}

const FileButton = ({ label, accept, busy, onPick }: { label: string; accept: string; busy: boolean; onPick: (file: File) => void }) => (
  <label className={`${btn.small} focus-within:ring-2 focus-within:ring-primary ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
    {busy ? 'Uploading…' : label}
    <FileInput accept={accept} onPick={onPick} />
  </label>
);
