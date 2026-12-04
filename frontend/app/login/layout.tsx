import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Log in or sign up',
  description: 'Sign in to follow takeaways, save offers and hear the moment a new deal goes live.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
