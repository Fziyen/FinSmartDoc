import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { clearSessionCookie, clientInfo, setSessionCookie, unauthorized } from '../auth/guard.js';
import { logIn, recordAuthEvent, signUp } from '../auth/service.js';
import { revokeAllSessions, revokeSession } from '../auth/sessions.js';
import type { ServerDeps } from '../server.js';

const UserSchema = z.object({ id: z.uuid(), email: z.string(), displayName: z.string() });

// Generous upper bound so hashing cost stays bounded; the policy enforces 128 after NFKC.
const PasswordInput = z.string().min(1).max(1024);
const EmailInput = z.string().trim().max(254);

const SignUpBody = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password: PasswordInput,
  displayName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((s) => !/\p{Cc}/u.test(s), 'Name contains control characters'),
});

const LogInBody = z.object({ email: EmailInput, password: PasswordInput });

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
      setSessionCookie(reply, auth.config, signedIn.token, signedIn.expiresAt);
      return reply.status(201).send({ user: signedIn.user });
    },
  );

  app.post(
    '/auth/login',
    {
      bodyLimit: 8 * 1024,
      config: { public: true, rateLimit: limits.login },
      schema: { body: LogInBody, response: { 200: z.object({ user: UserSchema }) } },
    },
    async (request, reply) => {
      // Never reuse a session across sign-ins (session fixation); end any current one.
      if (request.auth) await revokeSession(db, request.auth.id);
      const signedIn = await logIn(auth, request.body, clientInfo(request));
      setSessionCookie(reply, auth.config, signedIn.token, signedIn.expiresAt);
      return { user: signedIn.user };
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
        user: request.auth.user,
        session: {
          expiresAt: request.auth.expiresAt.toISOString(),
          idleExpiresAt: request.auth.idleExpiresAt.toISOString(),
        },
      };
    },
  );

  return Promise.resolve();
};
