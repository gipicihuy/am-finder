/**
 * Deklarasi minimal untuk node:sqlite bawaan Node 22.
 * @types/node di repo ini belum memuat tipenya, jadi jangan tambah dependensi -
 * cukup deklarasikan bagian yang dipakai lib/jelajah-store.ts.
 */
declare module "node:sqlite" {
  export class StatementSync {
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  }

  export class DatabaseSync {
    constructor(location: string, options?: { open?: boolean; readOnly?: boolean; enableForeignKeyConstraints?: boolean });
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }

  export const constants: Record<string, number>;
  export function backup(sourceDb: string, destination: string): Promise<void>;
}
