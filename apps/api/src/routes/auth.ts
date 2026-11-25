import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { mfaCookieName } from '../auth/config.js';
import { clearSessionCookie, clientInfo, setSessionCookie, unauthorized } from '../auth/guard.js';
import {
  beginTotpSetup,
  completeLoginChallenge,
  confirmTotpSetup,
  disableTotp,
  mfaStatus,
  regenerateRecoveryCodes,
} from '../auth/mfa.js';
import { logIn, recordAuthEvent, signUp } from '../auth/service.js';
import { publicUser, revokeAllSessions, revokeSession } from '../auth/sessions.js';
import { createGuest, pruneExpiredGuests } from '../demo/guests.js';
import { AppError } from '../errors.js';
import type { ServerDeps } from '../server.js';

const UserSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  kind: z.enum(['member', 'guest']),
  expiresAt: z.string().nullable(),
});

// Generous upper bound so hashing cost stays bounded; the policy enforces 128 after NFKC.
const PasswordInput = z.string().min(1).max(1024);
const EmailInput = z.string().trim().max(254);

const SignUpBody = z.object({
  // Same pattern as z.email(), checked after trimming. A .pipe() here gets mistyped by Vercel's build-time type check.
  email: EmailInput.regex(z.regexes.email, 'Invalid email address'),
  password: PasswordInput,
  displayName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((s) => !/\p{Cc}/u.test(s), 'Name contains control characters'),
});

const LogInBody = z.object({ email: EmailInput, password: PasswordInput });

const TotpCode = z
  .string()
  .trim()
  .regex(/^\d{3}\s?\d{3}$/, 'Enter the 6-digit code');
const RecoveryCode = z.string().trim().min(10).max(32);
// A TOTP code or a recovery code, for confirming sensitive changes.
const SecondFactor = z.string().trim().min(6).max(32);

const LoginChallengeBody = z.union([
  z.object({ code: TotpCode }),
  z.object({ recoveryCode: RecoveryCode }),
]);

const LoginResponse = z.union([
  z.object({ mfaRequired: z.literal(false), user: UserSchema }),
  z.object({ mfaRequired: z.literal(true) }),
]);

const MfaStatusSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  enabledAt: z.string().nullable(),
  recoveryCodesRemaining: z.number(),
});

export const authRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  const { db } = deps;
  const auth = { db, config: deps.config.auth, now: deps.now };
  const limits = deps.config.rateLimits;

  app.post(
    '/auth/signup',
    {
      bodyLimit: 8 * 1024,
      config: { public: true, rateLimit: limits.signup },
      schema: { body: SignUpBody, response: { 201: z.object({ user: UserSchema }) } },
    },
    async (request, reply) => {
      const signedIn = await signUp(auth, request.body, clientInfo(request));
      // Replaces any current session (for example a guest's); the guest expires on its own.
      if (request.auth) await revokeSession(db, request.auth.id);
      setSessionCookie(reply, auth.config, signedIn.token, signedIn.expiresAt);
      return reply.status(201).send({ user: publicUser(signedIn.user) });
    },
  );

  app.post(
    '/auth/login',
    {
      bodyLimit: 8 * 1024,
      config: { public: true, rateLimit: limits.login },
      schema: { body: LogInBody, response: { 200: LoginResponse } },
    },
    async (request, reply) => {
      // Never reuse a session across sign-ins (session fixation); end any current one.
      if (request.auth) {
        await revokeSession(db, request.auth.id);
        clearSessionCookie(reply, auth.config);
      }
      const result = await logIn(auth, request.body, clientInfo(request));
      if (result.kind === 'mfa') {
        reply.setCookie(mfaCookieName(auth.config), result.token, {
          httpOnly: true,
          secure: auth.config.cookieSecure,
          sameSite: 'strict',
          path: '/',
          expires: result.expiresAt,
        });
        return { mfaRequired: true as const };
      }
      setSessionCookie(reply, auth.config, result.token, result.expiresAt);
      return { mfaRequired: false as const, user: publicUser(result.user) };
    },
  );

  app.post(
    '/auth/login/2fa',
    {
      bodyLimit: 4 * 1024,
      config: { public: true, rateLimit: limits.login },
      schema: { body: LoginChallengeBody, response: { 200: z.object({ user: UserSchema }) } },
    },
    async (request, reply) => {
      const cookieName = mfaCookieName(auth.config);
      const token = request.cookies[cookieName] ?? null;
      try {
        const signedIn = await completeLoginChallenge(
          auth,
          token,
          'code' in request.body
            ? { code: request.body.code }
            : { recoveryCode: request.body.recoveryCode },
          clientInfo(request),
        );
        reply.clearCookie(cookieName, { path: '/', secure: auth.config.cookieSecure });
        setSessionCookie(reply, auth.config, signedIn.token, signedIn.expiresAt);
        return { user: publicUser(signedIn.user) };
      } catch (err) {
        if (err instanceof AppError && err.code === 'mfa_challenge_expired') {
          reply.clearCookie(cookieName, { path: '/', secure: auth.config.cookieSecure });
        }
        throw err;
      }
    },
  );

  // --- 2FA settings (signed-in members) ---

  app.get('/auth/2fa', { schema: { response: { 200: MfaStatusSchema } } }, async (request) =>
    mfaStatus(auth, requireMember(request).id),
  );

  app.post(
    '/auth/2fa/setup',
    {
      bodyLimit: 4 * 1024,
      config: { rateLimit: limits.login },
      schema: {
        body: z.object({ password: PasswordInput }),
        response: {
          200: z.object({ secret: z.string(), otpauthUri: z.string(), qrDataUrl: z.string() }),
        },
      },
    },
    async (request) =>
      beginTotpSetup(auth, requireMember(request).id, request.body.password, clientInfo(request)),
  );

  app.post(
    '/auth/2fa/enable',
    {
      bodyLimit: 4 * 1024,
      config: { rateLimit: limits.login },
      schema: {
        body: z.object({ code: TotpCode }),
        response: { 200: z.object({ recoveryCodes: z.array(z.string()) }) },
      },
    },
    async (request) => ({
      recoveryCodes: await confirmTotpSetup(
        auth,
        requireMember(request).id,
        request.body.code,
        clientInfo(request),
      ),
    }),
  );

  app.post(
    '/auth/2fa/disable',
    {
      bodyLimit: 4 * 1024,
      config: { rateLimit: limits.login },
      schema: { body: z.object({ password: PasswordInput, code: SecondFactor }) },
    },
    async (request, reply) => {
      await disableTotp(auth, requireMember(request).id, request.body, clientInfo(request));
      return reply.status(204).send();
    },
  );

  app.post(
    '/auth/2fa/recovery-codes',
    {
      bodyLimit: 4 * 1024,
      config: { rateLimit: limits.login },
      schema: {
        body: z.object({ password: PasswordInput, code: SecondFactor }),
        response: { 200: z.object({ recoveryCodes: z.array(z.string()) }) },
      },
    },
    async (request) => ({
      recoveryCodes: await regenerateRecoveryCodes(
        auth,
        requireMember(request).id,
        request.body,
        clientInfo(request),
      ),
    }),
  );

  app.post(
    '/auth/guest',
    {
      config: { public: true, rateLimit: limits.guest },
      schema: { response: { 201: z.object({ user: UserSchema }) } },
    },
    async (request, reply) => {
      if (request.auth) await revokeSession(db, request.auth.id);
      const guest = await createGuest({ ...auth, limits: deps.config.demo }, clientInfo(request));
      setSessionCookie(reply, auth.config, guest.token, guest.expiresAt);
      // Serverless has only a daily cron, but guests are promised deletion after their
      // time limit: new guests sweep out expired ones in the background.
      deps.runInBackground?.(
        pruneExpiredGuests({ db, storage: deps.storage, now: deps.now }).catch((err: unknown) => {
          request.log.error({ err }, 'guest pruning failed');
        }),
      );
      return reply.status(201).send({
        user: {
          id: guest.userId,
          email: '',
          displayName: 'Guest',
          kind: 'guest' as const,
          expiresAt: guest.expiresAt.toISOString(),
        },
      });
    },
  );

  app.post('/auth/logout', { config: { public: true } }, async (request, reply) => {
    if (request.auth) {
      await revokeSession(db, request.auth.id);
      await recordAuthEvent(db, 'logout', clientInfo(request), { userId: request.auth.user.id });
    }
    // Always clear the cookie, even if the session had already expired.
    clearSessionCookie(reply, auth.config);
    return reply.status(204).send();
  });

  app.post('/auth/logout-all', async (request, reply) => {
    if (!request.auth) throw unauthorized();
    await revokeAllSessions(db, request.auth.user.id);
    await recordAuthEvent(db, 'logout_all', clientInfo(request), {
      userId: request.auth.user.id,
    });
    clearSessionCookie(reply, auth.config);
    return reply.status(204).send();
  });

  app.get(
    '/auth/me',
    {
      schema: {
        response: {
          200: z.object({
            user: UserSchema,
            session: z.object({ expiresAt: z.iso.datetime(), idleExpiresAt: z.iso.datetime() }),
          }),
        },
      },
    },
    (request) => {
      if (!request.auth) throw unauthorized();
      return {
        user: publicUser(request.auth.user),
        session: {
          expiresAt: request.auth.expiresAt.toISOString(),
          idleExpiresAt: request.auth.idleExpiresAt.toISOString(),
        },
      };
    },
  );

  return Promise.resolve();
};

/** Account settings need a real account: guests (demo) cannot enable 2FA. */
function requireMember(request: FastifyRequest) {
  if (!request.auth) throw unauthorized();
  if (request.auth.user.kind === 'guest')
    throw new AppError(403, 'members_only', 'Create an account to use this.');
  return request.auth.user;
}
