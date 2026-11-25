import { customType } from 'drizzle-orm/pg-core';

/** Postgres text search configurations we use. Maps 1:1 to chunk languages. */
export const TS_CONFIGS = ['finnish', 'english', 'swedish', 'simple'] as const;
export type TsConfig = (typeof TS_CONFIGS)[number];

/**
 * `regconfig` column. Stored as a real regconfig (not text) so that
 * `to_tsvector(ts_config, content)` is IMMUTABLE and can back a generated column.
 */
export const regconfig = customType<{ data: TsConfig; driverData: string }>({
  dataType: () => 'regconfig',
  fromDriver: (value) => value as TsConfig,
});

/** `tsvector` column. Only ever written by Postgres (generated column). */
export const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});
