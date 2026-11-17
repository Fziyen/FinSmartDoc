import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'FinSmartDoc',
  description: 'Ask questions about your business documents, with citations.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full bg-ink-950 text-slate-200 antialiased">{children}</body>
    </html>
  );
}
