import Link from 'next/link';
import { type Inline, parseBody, SITE_URL } from '@/lib/blog';

const linkClass = 'font-bold text-primary underline underline-offset-2 hover:text-primary-dark';

function Text({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        if (p.kind === 'bold') return <strong key={i} className="font-bold text-ink">{p.text}</strong>;
        if (p.kind === 'text') return p.text;
        const href = p.href.startsWith(SITE_URL) ? p.href.slice(SITE_URL.length) || '/' : p.href;
        // Pages on this site go through the router; other sites open in a new tab
        if (href.startsWith('/') || href.startsWith('#')) {
          return (
            <Link key={i} href={href} className={linkClass}>
              {p.text}
            </Link>
          );
        }
        return (
          <a key={i} href={href} className={linkClass} {...(href.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}>
            {p.text}
          </a>
        );
      })}
    </>
  );
}

/** A blog post's body (markup in lib/blog.ts), rendered as text only, never as HTML. */
export default function BlogBody({ body }: { body: string }) {
  return (
    <div className="flex flex-col gap-4 text-[16.5px] leading-[1.75] text-ink-soft">
      {parseBody(body).map((block, i) => {
        switch (block.kind) {
          case 'h2':
            return (
              <h2 key={i} id={block.id} className="font-display text-2xl font-extrabold text-ink mt-6 scroll-mt-24">
                {block.text}
              </h2>
            );
          case 'h3':
            return (
              <h3 key={i} id={block.id} className="font-display text-lg font-extrabold text-ink mt-3 scroll-mt-24">
                {block.text}
              </h3>
            );
          case 'ul':
          case 'ol': {
            const List = block.kind;
            return (
              <List key={i} className={`${block.kind === 'ul' ? 'list-disc' : 'list-decimal'} pl-6 flex flex-col gap-1.5`}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Text parts={item} />
                  </li>
                ))}
              </List>
            );
          }
          case 'quote':
            return (
              <blockquote key={i} className="border-l-4 border-primary pl-5 py-1 text-lg font-semibold text-ink whitespace-pre-line">
                <Text parts={block.content} />
              </blockquote>
            );
          default:
            return (
              <p key={i} className="whitespace-pre-line">
                <Text parts={block.content} />
              </p>
            );
        }
      })}
    </div>
  );
}
