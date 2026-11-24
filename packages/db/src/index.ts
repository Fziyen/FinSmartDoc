export * from './client.js';
export * from './custom-types.js';
export * from './schema.js';
// Re-export query builders so every package uses this package's drizzle-orm
// instance (multiple installed copies make SQL objects type-incompatible).
export {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  lt,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
