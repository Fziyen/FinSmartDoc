/** Owner id of the shared sample library; not a real user, so nobody can delete it. */
export const DEMO_OWNER_ID = 'system:demo';
/** Every account, guest or member, has this principal, so it can read the samples. */
export const SAMPLES_PRINCIPAL = 'group:demo-samples';

export interface TierLimits {
  /** Cloud-model answers per UTC day. */
  cloudPerDay: number;
  /** Documents the account may hold at once (samples not included). */
  maxDocuments: number;
  maxUploadBytes: number;
  /** Uploads per UTC day, so delete-and-reupload cannot loop on embedding cost. */
  uploadsPerDay: number;
}

export interface DemoLimits {
  guest: TierLimits & {
    enabled: boolean;
    ttlMs: number;
    /** Guests alive at once, across everyone. */
    maxActive: number;
  };
  member: TierLimits;
  cloud: {
    /** Per client IP, across all accounts (guests are cheap to create). */
    perIpPerDay: number;
    /** Burst limit per account. */
    perUserPerMinute: number;
    /** Hard stops for the whole server: requests and tokens per UTC day. */
    globalPerDay: number;
    globalTokensPerDay: number;
    /** Retrieved chunks sent to the cloud model, which bounds input tokens per answer. */
    maxTopK: number;
  };
}
