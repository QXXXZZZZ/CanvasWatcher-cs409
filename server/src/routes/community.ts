// Community page: course groups matched from synced Canvas courses, and direct messages.
import { Router } from "express";
import { z } from "zod";
import { currentAuth } from "../auth/middleware.js";
import { enforce } from "../auth/throttle.js";
import {
  MAX_BODY,
  THREAD_PAGE,
  directThreads,
  groupUnread,
  groupsOf,
  lastGroupMessages,
  membersOf,
  previewGroupsOf,
  shareGroup,
} from "../community/groups.js";
import type { Db } from "../db.js";
import type { User } from "../generated/prisma/client.js";
import { HttpError } from "../http/errors.js";
import { idParam, parseQuery } from "../http/params.js";
import { isPreview, previewUnavailable } from "../preview/accounts.js";

const MINUTE = 60_000;
/** Posting limits, per account and per network, across groups and direct messages. */
export const COMMUNITY_POSTS_PER_ACCOUNT = { limit: 30, windowMs: MINUTE };
export const COMMUNITY_POSTS_PER_NETWORK = { limit: 120, windowMs: MINUTE };

const messageBody = z
  .object({
    body: z.string({ error: "Write a message." }).trim().min(1, "Write a message.").max(MAX_BODY, `Use at most ${MAX_BODY.toLocaleString("en-US")} characters.`),
  })
  .strict();
const settingsBody = z.object({ visible: z.boolean({ error: "Send visible as true or false." }) }).strict();
const pageQuery = z.object({ before: z.coerce.number().int().positive().optional() });

const groupNotFound = () => new HttpError(404, "GROUP_NOT_FOUND", "You are not in that course group.");
const userNotFound = () => new HttpError(404, "USER_NOT_FOUND", "That student could not be found.");
const messageNotFound = () => new HttpError(404, "MESSAGE_NOT_FOUND", "That message could not be found.");
const hidden = () => new HttpError(409, "COMMUNITY_HIDDEN", "Join the course groups again to send messages.");

function ensureMember(user: User): void {
  if (isPreview(user)) throw previewUnavailable();
  if (user.communityHidden) throw hidden();
}

export function communityRouter(db: Db): Router {
  const router = Router();

  const throttle = (userId: string, ip: string | undefined) =>
    enforce(
      db,
      [
        { key: `community:${userId}`, ...COMMUNITY_POSTS_PER_ACCOUNT },
        { key: `community-net:${ip}`, ...COMMUNITY_POSTS_PER_NETWORK },
      ],
      "You're sending messages very quickly. Wait a minute and try again.",
    );

  /** The student's groups and direct-message threads, with unread counts. */
  router.get("/", async (_req, res) => {
    const { user } = currentAuth(res.locals);
    const preview = isPreview(user);
    const [groups, direct] = await Promise.all([preview || user.communityHidden ? [] : groupsOf(db, user.id), preview ? [] : directThreads(db, user.id)]);
    const keys = groups.map((group) => group.key);
    const [members, unread, last] = await Promise.all([membersOf(db, keys), groupUnread(db, user.id, keys), lastGroupMessages(db, keys)]);
    res.json({
      visible: !user.communityHidden,
      available: !preview,
      groups: groups.map((group) => ({
        ...group,
        member_count: members.get(group.key)?.length ?? 0,
        unread: unread.get(group.key) ?? 0,
        last_message: last.get(group.key) ?? null,
      })),
      direct,
      // The courses the Community demo groups a preview account into; it runs in the browser.
      ...(preview ? { preview_groups: await previewGroupsOf(db, user.id) } : {}),
    });
  });

  /** Joining or leaving the course groups. Leaving hides the student from every group and member list. */
  router.put("/settings", async (req, res) => {
    const { user } = currentAuth(res.locals);
    if (isPreview(user)) throw previewUnavailable();
    const body = settingsBody.parse(req.body ?? {});
    await db.user.update({ where: { id: user.id }, data: { communityHidden: !body.visible } });
    res.json({ visible: body.visible });
  });

  const findGroup = async (userId: string, key: string) => {
    if (!/^[0-9a-f]{32}$/.test(key)) throw groupNotFound();
    const group = (await groupsOf(db, userId)).find((row) => row.key === key);
    if (!group) throw groupNotFound();
    return group;
  };

  /** One group: its members and messages, oldest first. Opening the newest page marks it read. */
  router.get("/groups/:key", async (req, res) => {
    const { user } = currentAuth(res.locals);
    ensureMember(user);
    const group = await findGroup(user.id, req.params.key);
    const { before } = parseQuery(pageQuery, req.query);
    const [members, rows] = await Promise.all([
      membersOf(db, [group.key]),
      db.communityMessage.findMany({
        where: { groupKey: group.key, ...(before ? { id: { lt: before } } : {}) },
        orderBy: { id: "desc" },
        take: THREAD_PAGE + 1,
        include: { user: { select: { id: true, username: true } } },
      }),
    ]);
    const page = rows.slice(0, THREAD_PAGE);
    const newest = page[0]?.id;
    if (!before && newest) {
      await db.communityRead.upsert({
        where: { userId_groupKey: { userId: user.id, groupKey: group.key } },
        create: { userId: user.id, groupKey: group.key, lastReadId: newest },
        update: { lastReadId: newest },
      });
    }
    res.json({
      group,
      members: (members.get(group.key) ?? []).map((member) => ({ ...member, me: member.id === user.id })),
      messages: page.reverse().map((row) => ({
        id: row.id,
        author: row.user,
        body: row.body,
        mine: row.userId === user.id,
        created_at: row.createdAt.toISOString(),
      })),
      has_more: rows.length > THREAD_PAGE,
    });
  });

  router.post("/groups/:key/messages", async (req, res) => {
    const { user } = currentAuth(res.locals);
    ensureMember(user);
    const group = await findGroup(user.id, req.params.key);
    const body = messageBody.parse(req.body ?? {});
    await throttle(user.id, req.ip);
    const row = await db.communityMessage.create({ data: { groupKey: group.key, userId: user.id, body: body.body } });
    // Your own message is read.
    await db.communityRead.upsert({
      where: { userId_groupKey: { userId: user.id, groupKey: group.key } },
      create: { userId: user.id, groupKey: group.key, lastReadId: row.id },
      update: { lastReadId: row.id },
    });
    res.status(201).json({ id: row.id, author: { id: user.id, username: user.username }, body: row.body, mine: true, created_at: row.createdAt.toISOString() });
  });

  /** Deletes one of the student's own group messages. */
  router.delete("/groups/:key/messages/:id", async (req, res) => {
    const { user } = currentAuth(res.locals);
    if (isPreview(user)) throw previewUnavailable();
    const id = idParam(req.params.id, messageNotFound());
    const { count } = await db.communityMessage.deleteMany({ where: { id, userId: user.id, groupKey: req.params.key } });
    if (!count) throw messageNotFound();
    res.status(204).end();
  });

  const findPeer = async (me: User, id: string) => {
    const parsed = z.uuid().safeParse(id);
    if (!parsed.success || parsed.data === me.id) throw userNotFound();
    const peer = await db.user.findUnique({ where: { id: parsed.data }, select: { id: true, username: true, communityHidden: true, previewExpiresAt: true } });
    if (!peer || peer.previewExpiresAt) throw userNotFound();
    return peer;
  };

  /** A direct-message thread, oldest first. Opening it marks the peer's messages read. */
  router.get("/direct/:userId", async (req, res) => {
    const { user } = currentAuth(res.locals);
    if (isPreview(user)) throw previewUnavailable();
    const peer = await findPeer(user, req.params.userId);
    const { before } = parseQuery(pageQuery, req.query);
    const between = {
      OR: [
        { senderId: user.id, recipientId: peer.id },
        { senderId: peer.id, recipientId: user.id },
      ],
    };
    const [rows, shared] = await Promise.all([
      db.directMessage.findMany({ where: { ...between, ...(before ? { id: { lt: before } } : {}) }, orderBy: { id: "desc" }, take: THREAD_PAGE + 1 }),
      shareGroup(db, user.id, peer.id),
    ]);
    // Someone you never shared a group or a message with is not someone you can look up.
    if (rows.length === 0 && !before && !shared) throw userNotFound();
    if (!before) await db.directMessage.updateMany({ where: { senderId: peer.id, recipientId: user.id, readAt: null }, data: { readAt: new Date() } });
    const page = rows.slice(0, THREAD_PAGE);
    res.json({
      user: { id: peer.id, username: peer.username },
      can_send: !user.communityHidden && !peer.communityHidden && (shared || rows.length > 0),
      messages: page.reverse().map((row) => ({
        id: row.id,
        author: row.senderId === user.id ? { id: user.id, username: user.username } : { id: peer.id, username: peer.username },
        body: row.body,
        mine: row.senderId === user.id,
        created_at: row.createdAt.toISOString(),
      })),
      has_more: rows.length > THREAD_PAGE,
    });
  });

  /** Sends a direct message to a student who shares a group with you, or who you already talk to. */
  router.post("/direct/:userId/messages", async (req, res) => {
    const { user } = currentAuth(res.locals);
    ensureMember(user);
    const peer = await findPeer(user, req.params.userId);
    const body = messageBody.parse(req.body ?? {});
    const talked = await db.directMessage.findFirst({
      where: {
        OR: [
          { senderId: user.id, recipientId: peer.id },
          { senderId: peer.id, recipientId: user.id },
        ],
      },
      select: { id: true },
    });
    if (!talked && !(await shareGroup(db, user.id, peer.id))) throw userNotFound();
    if (peer.communityHidden) throw new HttpError(409, "PEER_HIDDEN", `${peer.username} is not taking messages right now.`);
    await throttle(user.id, req.ip);
    const row = await db.directMessage.create({ data: { senderId: user.id, recipientId: peer.id, body: body.body } });
    res.status(201).json({ id: row.id, author: { id: user.id, username: user.username }, body: row.body, mine: true, created_at: row.createdAt.toISOString() });
  });

  return router;
}
