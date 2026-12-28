import type { Id } from '@/domain/types';

/** One record as the server has it. */
export interface RemoteRow {
  kind: string;
  id: string;
  data: Record<string, unknown>;
  updated_at: number;
  rev: number | null;
  unsure: boolean;
  deleted_at: number | null;
  /** The server's clock. */
  synced_at: string;
}
export type OutgoingRow = Omit<RemoteRow, 'synced_at'>;

/** What the server took. */
export interface Accepted {
  kind: string;
  id: string;
}

/** Everything the app asks of the server, so tests can stand in for it. */
export interface Remote {
  accountId: string;
  /** Adds what the server doesn't have yet and leaves the rest alone. */
  insertMissing(rows: readonly OutgoingRow[]): Promise<Accepted[]>;
  /** Newer versions replace older ones. What wasn't newer isn't in the answer. */
  push(rows: readonly OutgoingRow[]): Promise<Accepted[]>;
  /** From this moment on, oldest first. */
  pull(kinds: readonly string[], since: string | null, limit: number): Promise<RemoteRow[]>;
  counts(): Promise<Record<string, number>>;
  uploadPhoto(id: Id, full: ArrayBuffer, thumb: ArrayBuffer): Promise<void>;
  downloadPhoto(id: Id): Promise<{ full: ArrayBuffer; thumb: ArrayBuffer }>;
  deletePhoto(id: Id): Promise<void>;
}

export type SyncTrouble = 'offline' | 'paused' | 'signedOut' | 'other';

/** Something went wrong that the user can read. Nothing on the phone changed because of it. */
export class SyncError extends Error {
  readonly trouble: SyncTrouble;
  constructor(trouble: SyncTrouble, message: string) {
    super(message);
    this.trouble = trouble;
  }
}
