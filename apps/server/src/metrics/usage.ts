import { and, eq, gte, sql, sum } from 'drizzle-orm';
import type { ProviderId } from '@vaani/shared';
import type { Env } from '../config/env.ts';
import type { Database } from '../db/client.ts';
import { usageLedger } from '../db/schema.ts';

export type UsageLimits = Pick<Env, 'USER_DAILY_MINUTES' | 'GLOBAL_DAILY_MINUTES' | 'GLOBAL_MONTHLY_MINUTES'>;
export type Usage = ReturnType<typeof createUsage>;

/**
 * Spend control. Personal limits keep one visitor from using up the day, but a guest can always come
 * back with a new cookie, so it is the site-wide limits that actually bound the bill.
 */
export function createUsage(db: Database, limits: UsageLimits) {
  const since = (interval: string) => gte(usageLedger.createdAt, sql`now() - ${interval}::interval`);
  const total = sum(usageLedger.audioMs).mapWith(Number);

  async function usedMs() {
    const [row] = await db
      .select({
        day: sql<string>`coalesce(sum(${usageLedger.audioMs}) filter (where ${since('1 day')}), 0)`,
        month: sql<string>`coalesce(sum(${usageLedger.audioMs}), 0)`,
      })
      .from(usageLedger)
      .where(since('30 days'));
    return { day: Number(row?.day ?? 0), month: Number(row?.month ?? 0) };
  }

  async function remainingGlobalMs() {
    const used = await usedMs();
    return Math.max(0, Math.min(limits.GLOBAL_DAILY_MINUTES - used.day, limits.GLOBAL_MONTHLY_MINUTES - used.month));
  }

  return {
    remainingGlobalMs,

    async dailyBudget() {
      return { usedMs: (await usedMs()).day, limitMs: limits.GLOBAL_DAILY_MINUTES };
    },

    async remainingForUser(userId: string) {
      const [row] = await db
        .select({ used: total })
        .from(usageLedger)
        .where(and(eq(usageLedger.userId, userId), since('1 day')));
      const personal = Math.max(0, limits.USER_DAILY_MINUTES - (row?.used ?? 0));
      return Math.min(personal, await remainingGlobalMs());
    },

    /** Adds to the recording's ledger entry, creating it the first time. */
    async record(entryId: number | null, usage: { userId: string; provider: ProviderId; audioMs: number }) {
      if (entryId !== null) {
        await db
          .update(usageLedger)
          .set({ audioMs: sql`${usageLedger.audioMs} + ${usage.audioMs}` })
          .where(eq(usageLedger.id, entryId));
        return entryId;
      }
      const [row] = await db.insert(usageLedger).values(usage).returning({ id: usageLedger.id });
      return row!.id;
    },
  };
}
