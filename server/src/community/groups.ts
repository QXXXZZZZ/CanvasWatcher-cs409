// Community: students of the same course are matched into a group automatically, from the course
// code and term Canvas gives their synced courses. Courses a student made themselves (a course website
// added without a Canvas course) never match, and neither do hidden courses, preview accounts or
// students who left the community. Direct messages go between students who share a group.
import type { Db } from "../db.js";
import { Prisma } from "../generated/prisma/client.js";

/** Messages shown when a thread is opened; older ones load with `before`. */
export const THREAD_PAGE = 100;
export const MAX_BODY = 2000;

export interface CommunityGroup {
  key: string;
  course_code: string;
  name: string;
  term: string | null;
}

export interface Member {
  id: string;
  username: string;
}

/**
 * Every course that takes part in matching, with its group key: an md5 of the Canvas course code and
 * term, lower-cased with runs of spaces folded, so the same course matches across students.
 */
const MATCHABLE_COURSES = Prisma.sql`
  SELECT c.id, c.user_id, c.course_code, c.name, c.term_name,
         md5(lower(regexp_replace(btrim(c.course_code), '\\s+', ' ', 'g')) || '|' ||
             lower(regexp_replace(btrim(coalesce(c.term_name, '')), '\\s+', ' ', 'g'))) AS key
  FROM courses c
  JOIN users u ON u.id = c.user_id
  WHERE c.source = 'CANVAS' AND c.archived_at IS NULL`;
const MATCHED_COURSES = Prisma.sql`${MATCHABLE_COURSES} AND NOT u.community_hidden AND u.demo_expires_at IS NULL`;

type GroupRow = { key: string; course_code: string; name: string; term_name: string | null };
const toGroups = (rows: GroupRow[]): CommunityGroup[] =>
  rows
    .map((row) => ({ key: row.key, course_code: row.course_code, name: row.name, term: row.term_name }))
    .sort((a, b) => a.course_code.localeCompare(b.course_code) || a.key.localeCompare(b.key));

/** The student's groups, one per matched course, in course code order. */
export async function groupsOf(db: Db, userId: string): Promise<CommunityGroup[]> {
  return toGroups(await db.$queryRaw<GroupRow[]>`
    WITH matched AS (${MATCHED_COURSES})
    SELECT DISTINCT ON (key) key, course_code, name, term_name FROM matched
    WHERE user_id = ${userId}::uuid
    ORDER BY key, id`);
}

/**
 * The groups a preview account's courses would join, by the same rule, for the Community demo. A preview
 * never joins a real group, so nobody else is in these.
 */
export async function previewGroupsOf(db: Db, userId: string): Promise<CommunityGroup[]> {
  return toGroups(await db.$queryRaw<GroupRow[]>`
    WITH matchable AS (${MATCHABLE_COURSES})
    SELECT DISTINCT ON (key) key, course_code, name, term_name FROM matchable
    WHERE user_id = ${userId}::uuid
    ORDER BY key, id`);
}

/** Members of the given groups, by group key, in username order. */
export async function membersOf(db: Db, keys: string[]): Promise<Map<string, Member[]>> {
  const result = new Map<string, Member[]>(keys.map((key) => [key, []]));
  if (keys.length === 0) return result;
  const rows = await db.$queryRaw<{ key: string; id: string; username: string }[]>`
    WITH matched AS (${MATCHED_COURSES})
    SELECT DISTINCT m.key, u.id, u.username FROM matched m JOIN users u ON u.id = m.user_id
    WHERE m.key = ANY(${keys}::text[])
    ORDER BY u.username`;
  for (const row of rows) result.get(row.key)?.push({ id: row.id, username: row.username });
  return result;
}

/** Whether two students share a group now. */
export async function shareGroup(db: Db, a: string, b: string): Promise<boolean> {
  const rows = await db.$queryRaw<{ shared: boolean }[]>`
    WITH matched AS (${MATCHED_COURSES})
    SELECT EXISTS (
      SELECT 1 FROM matched x JOIN matched y ON x.key = y.key
      WHERE x.user_id = ${a}::uuid AND y.user_id = ${b}::uuid
    ) AS shared`;
  return rows[0]?.shared ?? false;
}

/** Unread group messages (from others, after the student's read marker), by group key. */
export async function groupUnread(db: Db, userId: string, keys: string[]): Promise<Map<string, number>> {
  if (keys.length === 0) return new Map();
  const rows = await db.$queryRaw<{ group_key: string; count: number }[]>`
    SELECT m.group_key, count(*)::int AS count
    FROM community_messages m
    LEFT JOIN community_reads r ON r.group_key = m.group_key AND r.user_id = ${userId}::uuid
    WHERE m.group_key = ANY(${keys}::text[]) AND m.user_id <> ${userId}::uuid AND m.id > coalesce(r.last_read_id, 0)
    GROUP BY m.group_key`;
  return new Map(rows.map((row) => [row.group_key, row.count]));
}

/** The newest message of each group. */
export async function lastGroupMessages(db: Db, keys: string[]) {
  if (keys.length === 0) return new Map<string, { body: string; author: string; created_at: string }>();
  const rows = await db.$queryRaw<{ group_key: string; body: string; username: string; created_at: Date }[]>`
    SELECT DISTINCT ON (m.group_key) m.group_key, m.body, u.username, m.created_at
    FROM community_messages m JOIN users u ON u.id = m.user_id
    WHERE m.group_key = ANY(${keys}::text[])
    ORDER BY m.group_key, m.id DESC`;
  return new Map(rows.map((row) => [row.group_key, { body: row.body, author: row.username, created_at: row.created_at.toISOString() }]));
}

/** The student's direct-message threads, newest first, with the last message and unread count. */
export async function directThreads(db: Db, userId: string) {
  const last = await db.$queryRaw<{ other: string; body: string; sender_id: string; created_at: Date }[]>`
    SELECT DISTINCT ON (other) other, body, sender_id, created_at FROM (
      SELECT CASE WHEN sender_id = ${userId}::uuid THEN recipient_id ELSE sender_id END AS other, id, body, sender_id, created_at
      FROM direct_messages WHERE sender_id = ${userId}::uuid OR recipient_id = ${userId}::uuid
    ) d
    ORDER BY other, id DESC`;
  if (last.length === 0) return [];
  const others = last.map((row) => row.other);
  const [users, unread] = await Promise.all([
    db.user.findMany({ where: { id: { in: others } }, select: { id: true, username: true } }),
    db.directMessage.groupBy({ by: ["senderId"], where: { recipientId: userId, readAt: null, senderId: { in: others } }, _count: { _all: true } }),
  ]);
  const names = new Map(users.map((user) => [user.id, user.username]));
  const counts = new Map(unread.map((row) => [row.senderId, row._count._all]));
  return last
    .filter((row) => names.has(row.other))
    .sort((a, b) => b.created_at.getTime() - a.created_at.getTime())
    .map((row) => ({
      user: { id: row.other, username: names.get(row.other) as string },
      unread: counts.get(row.other) ?? 0,
      last_message: { body: row.body, mine: row.sender_id === userId, created_at: row.created_at.toISOString() },
    }));
}
