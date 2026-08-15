import { and, count, desc, eq, ilike, sql } from "drizzle-orm";
import { db } from "../db";
import { emailLog, type EmailKind, type EmailState } from "../db/schema";

const PER_PAGE = 50;

export type EmailLogRow = {
  id: string;
  kind: EmailKind;
  recipient: string;
  subject: string;
  state: EmailState;
  reason: string | null;
  createdAt: Date;
  settledAt: Date | null;
};

export type EmailLogFilter = {
  page?: number;
  state?: EmailState;
  kind?: EmailKind;
  /** A fragment of an address. The one question an admin arrives with is about one person. */
  recipient?: string;
};

export async function listEmailLog(
  filter: EmailLogFilter = {}
): Promise<{ items: EmailLogRow[]; total: number; page: number; pageCount: number }> {
  const page = Math.max(1, filter.page ?? 1);

  const conditions = [
    filter.state ? eq(emailLog.state, filter.state) : undefined,
    filter.kind ? eq(emailLog.kind, filter.kind) : undefined,
    filter.recipient ? ilike(emailLog.recipient, `%${filter.recipient}%`) : undefined
  ].filter(Boolean);

  const where = conditions.length ? and(...conditions) : undefined;

  const [items, [totals]] = await Promise.all([
    db
      .select()
      .from(emailLog)
      .where(where)
      .orderBy(desc(emailLog.createdAt))
      .limit(PER_PAGE)
      .offset((page - 1) * PER_PAGE),
    db.select({ value: count() }).from(emailLog).where(where)
  ]);

  const total = totals?.value ?? 0;

  return {
    items,
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PER_PAGE))
  };
}

export type EmailCounts = Record<EmailState, number> & { all: number };

/**
 * How many letters ended each way. It is what the filters above the log are labelled with:
 * a number beside "Blocked" is what tells an admin the switch is doing something.
 */
export async function countEmailsByState(): Promise<EmailCounts> {
  const rows = await db
    .select({ state: emailLog.state, value: count() })
    .from(emailLog)
    .groupBy(emailLog.state);

  const counts: EmailCounts = { all: 0, queued: 0, sent: 0, blocked: 0, failed: 0 };
  for (const row of rows) {
    counts[row.state] = row.value;
    counts.all += row.value;
  }
  return counts;
}

/** Letters of the last day, by kind — the shape of what this forum actually writes. */
export async function countEmailsByKind(): Promise<{ kind: EmailKind; value: number }[]> {
  return db
    .select({ kind: emailLog.kind, value: count() })
    .from(emailLog)
    .where(sql`${emailLog.createdAt} > now() - interval '24 hours'`)
    .groupBy(emailLog.kind)
    .orderBy(desc(count()));
}
