import { assetUrl } from '@/lib/api';
import type { AddonFile } from '@/lib/addons';

/** A finished post or video, shown as it is. */
export default function AddonFilePreview({ file }: { file: AddonFile }) {
  const box = 'block max-h-[70vh] max-w-full mx-auto rounded-2xl bg-surface';
  return file.mime.startsWith('video/') ? (
    <video key={file._id} src={assetUrl(file.url)} controls playsInline preload="metadata" className={box} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={assetUrl(file.url)} alt="The finished post" className={box} />
  );
}
