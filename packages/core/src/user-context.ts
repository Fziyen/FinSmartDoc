/**
 * Who is asking. Retrieval filters on this inside SQL (design rule 4).
 * `principals` always includes `userId`; groups are added in phase 4.
 */
export interface UserContext {
  readonly userId: string;
  readonly principals: readonly string[];
}

export function userContextFor(userId: string, groups: readonly string[] = []): UserContext {
  return { userId, principals: [userId, ...groups.filter((g) => g !== userId)] };
}
