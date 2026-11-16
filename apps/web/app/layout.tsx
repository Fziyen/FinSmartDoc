import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'FinSmartDoc',
  description: 'Ask questions about your business documents, with citations.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased [font-feature-settings:'cv11']">
        {children}
      </body>
    </html>
  );
}
