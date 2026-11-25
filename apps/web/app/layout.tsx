import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import { cookies, headers } from 'next/headers';
import type { ReactNode } from 'react';
import { LOCALE_COOKIE, negotiateLocale } from '../lib/i18n/config';
import { I18nProvider } from './components/i18n';
import './globals.css';

// Self-hosted by Next at build time: no request to Google from the browser, so the
// strict CSP ('self' only) still holds.
const sans = IBM_Plex_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-sans',
  display: 'swap',
});
const mono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'FinSmartDoc',
  description: 'Ask questions about your business documents, with citations.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The saved choice, else the browser's preferred languages, else English.
  const locale = negotiateLocale(
    (await cookies()).get(LOCALE_COOKIE)?.value,
    (await headers()).get('accept-language'),
  );
  return (
    <html lang={locale} className={`h-full ${sans.variable} ${mono.variable}`}>
      <body className="h-full bg-canvas font-sans text-fg antialiased">
        <I18nProvider initial={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
