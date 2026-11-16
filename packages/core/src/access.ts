import { documents, sql, type SQL } from '@finsmartdoc/db';

import type { UserContext } from './user-context.js';

/**
 * The single definition of "may this user read this document" (design rule 4).
 * Used inside SQL by the API's document queries and by retrieval, never as a
 * post-filter in application code.
 */
export function canReadDocument(user: UserContext): SQL {
  return sql`(${documents.ownerId} = ${user.userId} OR ${documents.aclPrincipals} && ${toTextArray(user.principals)})`;
}

/** Binds a JS string array as a Postgres text[] parameter. */
export function toTextArray(values: readonly string[]): SQL {
  return sql`${`{${values.map((v) => `"${v.replace(/(["\\])/g, '\\$1')}"`).join(',')}}`}::text[]`;
}

/** Binds a JS string array of UUIDs as a Postgres uuid[] parameter. */
export function toUuidArray(values: readonly string[]): SQL {
  return sql`${`{${values.join(',')}}`}::uuid[]`;
}
