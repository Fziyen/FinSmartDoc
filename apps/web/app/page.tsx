import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { APP_HOME } from '../lib/auth-redirect';
import { LOCALE_COOKIE, messages, negotiateLocale, type Messages } from '../lib/i18n';
import { GuestButton } from './components/guest-button';
import { LanguagePicker } from './components/language-picker';
import { Wordmark } from './components/logo';

/** Same cookie names the proxy checks: presence only, the API decides validity. */
const SESSION_COOKIES = ['__Host-fsd_session', 'fsd_session'];

async function landingContext(): Promise<{ t: Messages; signedIn: boolean }> {
  const jar = await cookies();
  const locale = negotiateLocale(
    jar.get(LOCALE_COOKIE)?.value,
    (await headers()).get('accept-language'),
  );
  return { t: messages[locale], signedIn: SESSION_COOKIES.some((name) => jar.has(name)) };
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await landingContext();
  return { title: t.landing.metaTitle, description: t.landing.metaDescription };
}

const container = 'mx-auto w-full max-w-6xl px-4 sm:px-6';
const secondaryButton =
  'focus-ring inline-flex h-10 items-center rounded-md border border-line-strong bg-surface px-4 text-sm font-medium text-fg hover:bg-subtle';

/** Public landing page. The signed-in app lives at /app. */
export default async function LandingPage() {
  const { t, signedIn } = await landingContext();
  const l = t.landing;

  return (
    <div className="min-h-full bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className={`${container} flex h-14 items-center gap-6`}>
          <Wordmark className="text-[15px]" />
          <nav aria-label={t.nav.main} className="hidden gap-5 text-sm text-fg-muted md:flex">
            <a href="#how" className="focus-ring rounded hover:text-fg">
              {l.navHow}
            </a>
            <a href="#details" className="focus-ring rounded hover:text-fg">
              {l.navDetails}
            </a>
            <a href="#privacy" className="focus-ring rounded hover:text-fg">
              {l.navPrivacy}
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <LanguagePicker />
            {signedIn ? (
              <Link
                href={APP_HOME}
                className="focus-ring inline-flex h-8 items-center rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover"
              >
                {l.openApp}
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="focus-ring hidden rounded text-sm text-fg-muted hover:text-fg sm:inline"
                >
                  {l.signIn}
                </Link>
                <Link
                  href="/signup"
                  className="focus-ring inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-medium text-fg hover:bg-subtle"
                >
                  {l.createAccount}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section
          className={`${container} grid gap-12 py-14 sm:py-20 lg:grid-cols-[1fr_30rem] lg:items-center`}
        >
          <div>
            <h1 className="max-w-xl text-3xl font-semibold leading-tight tracking-[-0.02em] text-fg sm:text-[2.6rem]">
              {l.heroTitle}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-fg-muted sm:text-lg">
              {l.heroBody}
            </p>
            <div className="mt-8 flex flex-wrap items-start gap-3">
              {signedIn ? (
                <Link
                  href={APP_HOME}
                  className="focus-ring inline-flex h-10 items-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent hover:bg-accent-hover"
                >
                  {l.openApp}
                </Link>
              ) : (
                <>
                  <GuestButton />
                  <Link href="/signup" className={secondaryButton}>
                    {l.createAccount}
                  </Link>
                </>
              )}
            </div>
            {!signedIn && <p className="mt-3 text-sm text-fg-subtle">{l.demoNote}</p>}
          </div>

          <Preview l={l} t={t} />
        </section>

        <section id="how" className="scroll-mt-6 border-t border-line bg-surface">
          <div className={`${container} py-14 sm:py-16`}>
            <h2 className="text-xl font-semibold text-fg">{l.howTitle}</h2>
            <ol className="mt-8 grid gap-8 sm:grid-cols-3 sm:gap-10">
              {l.steps.map((step, i) => (
                <li key={step.title} className="border-t-2 border-accent pt-4">
                  <p className="text-sm font-medium tabular-nums text-accent">{i + 1}</p>
                  <h3 className="mt-1 text-base font-semibold text-fg">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-fg-muted">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="details" className="scroll-mt-6 border-t border-line">
          <div className={`${container} py-14 sm:py-16`}>
            <h2 className="text-xl font-semibold text-fg">{l.detailsTitle}</h2>
            <dl className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {l.details.map((d) => (
                <div key={d.term} className="border-t border-line pt-4">
                  <dt className="text-base font-semibold text-fg">{d.term}</dt>
                  <dd className="mt-2 text-sm leading-relaxed text-fg-muted">{d.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="privacy" className="scroll-mt-6 border-t border-line bg-surface">
          <div className={`${container} grid gap-10 py-14 sm:py-16 lg:grid-cols-[22rem_1fr]`}>
            <div>
              <h2 className="text-xl font-semibold text-fg">{l.privacyTitle}</h2>
              <p className="mt-3 text-sm leading-relaxed text-fg-muted">{l.privacyIntro}</p>
            </div>
            <div className="grid gap-8 sm:grid-cols-2">
              <PrivacyList title={l.privacyNeverTitle} items={l.privacyNever} />
              <PrivacyList title={l.privacyStoredTitle} items={l.privacyStored} />
              <p className="border-t border-line pt-4 text-sm leading-relaxed text-fg-muted sm:col-span-2">
                {l.privacyThirdParty}
              </p>
            </div>
          </div>
        </section>

        {!signedIn && (
          <section className={`${container} py-16`}>
            <div className="flex flex-col gap-6 rounded-xl border border-line bg-surface p-6 shadow-soft sm:p-8 md:flex-row md:items-center md:justify-between">
              <div className="max-w-xl">
                <h2 className="text-xl font-semibold text-fg">{l.closingTitle}</h2>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">{l.closingBody}</p>
              </div>
              <GuestButton className="shrink-0" />
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-line">
        <div
          className={`${container} flex flex-col gap-3 py-6 text-sm text-fg-subtle sm:flex-row sm:items-center sm:justify-between`}
        >
          <p>{l.footer}</p>
          <div className="flex gap-4">
            <Link href="/login" className="focus-ring rounded hover:text-fg">
              {l.signIn}
            </Link>
            <Link href="/signup" className="focus-ring rounded hover:text-fg">
              {l.createAccount}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function PrivacyList({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <div>
      <h3 className="text-base font-semibold text-fg">{title}</h3>
      <ul className="mt-3 space-y-2.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5 text-sm leading-relaxed text-fg-muted">
            <span
              className="mt-[0.55rem] h-1 w-1 shrink-0 rounded-full bg-accent"
              aria-hidden="true"
            />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A static picture of the product, built from the same styles as the app rather than
 * a screenshot, so it follows the theme and language. The excerpt is the real sample
 * agreement's text, which is in English.
 */
function Preview({ l, t }: { l: Messages['landing']; t: Messages }) {
  return (
    <figure aria-label={l.previewLabel} className="relative">
      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
        <div className="flex h-10 items-center border-b border-line px-4 text-sm font-medium text-fg">
          {t.chat.title}
        </div>
        <div className="space-y-4 p-4 pb-7">
          <div className="ml-8 rounded-lg bg-accent-soft px-3 py-2">
            <p className="mb-0.5 text-xs text-fg-subtle">{t.chat.you}</p>
            <p className="text-sm leading-relaxed text-fg">{l.previewQuestion}</p>
          </div>
          <div>
            <p className="mb-1 text-xs text-fg-subtle">{t.chat.answer}</p>
            <p className="text-sm leading-relaxed text-fg">
              {l.previewAnswerA}
              <sup className="mx-px text-[10px] font-semibold text-accent">1</sup>
              {l.previewAnswerB}
              <sup className="mx-px text-[10px] font-semibold text-accent">1</sup>.
            </p>
            <p className="mt-3 border-l-2 border-line pl-3 text-xs text-fg-muted">
              <span className="text-fg-subtle">1.</span> {l.previewSourceTitle},{' '}
              <span className="text-accent">{l.previewSourceLocation}</span>
            </p>
          </div>
        </div>
      </div>

      <div className="relative -mt-3 ml-6 overflow-hidden rounded-xl border border-line bg-surface shadow-soft sm:ml-12">
        <div className="flex h-9 items-center justify-between border-b border-line px-4 text-xs text-fg-subtle">
          <span className="truncate">{l.previewSourceTitle}</span>
          <span>{t.document.page(1)}</span>
        </div>
        <p className="p-4 text-[13px] leading-[1.7] text-fg-muted">
          {l.previewExcerptBefore}
          <mark className="bg-mark px-0.5 text-on-mark">{l.previewExcerptMark}</mark>
          {l.previewExcerptAfter}
        </p>
      </div>
    </figure>
  );
}
