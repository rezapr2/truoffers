import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Create a free account',
  description: 'Follow your favourite takeaways and get notified the moment they post a new offer.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
