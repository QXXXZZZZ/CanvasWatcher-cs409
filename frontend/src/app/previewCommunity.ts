// The Community demo for preview accounts. A preview never joins a real course group, so the page runs on
// this instead: the preview's own Canvas courses become groups of made-up classmates, with a few messages
// already there. What the visitor sends stays in this browser, and a classmate answers a few seconds later.
// No imports (types aside), so the tests can load it.
import type { CommunityMessage, CommunityOverview, DirectThread, GroupThread, ThreadRef } from "./communityApi";

export interface DemoGroupSeed {
  key: string;
  course_code: string;
  name: string;
  term: string | null;
}

interface Person {
  id: string;
  username: string;
}

interface StoredMessage {
  id: number;
  authorId: string;
  body: string;
  createdAt: string;
}

interface StoredGroup extends DemoGroupSeed {
  memberIds: string[];
  messages: StoredMessage[];
  lastRead: number;
}

interface StoredDirect {
  userId: string;
  messages: StoredMessage[];
  lastRead: number;
}

export interface DemoState {
  visible: boolean;
  nextId: number;
  groups: StoredGroup[];
  direct: StoredDirect[];
}

export const ME: Person = { id: "00000000-0000-4000-8000-000000000000", username: "preview_student" };

/** Made-up classmates. Ids are UUIDs so their direct-message links look like real ones. */
export const CLASSMATES: readonly Person[] = [
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0001", username: "maya_l" },
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0002", username: "jordan.k" },
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0003", username: "sam_p" },
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0004", username: "priya_r" },
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0005", username: "leo_w" },
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0006", username: "ana_m" },
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0007", username: "chris_t" },
  { id: "7d6c1c3e-0a51-4c55-9b39-0f1a6f0c0008", username: "noor_h" },
];

const GROUP_REPLIES = [
  "Good question, I was wondering the same thing.",
  "I can share my notes after class if that helps.",
  "Count me in!",
  "I think that was in the last lecture; the slides should have it.",
  "Thanks for posting this!",
  "Same here. Maybe ask at office hours?",
];
const DIRECT_REPLIES = [
  "Sounds good! Does tomorrow afternoon work?",
  "Sure, I'll bring my notes.",
  "Great, see you then!",
  "Thanks! Let me know what you find.",
];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MEMBERS_PER_GROUP = 4;

const person = (id: string): Person => (id === ME.id ? ME : (CLASSMATES.find((c) => c.id === id) ?? { id, username: "classmate" }));

/** The starting point: every group with four classmates, the first two with unread messages, and one direct message. */
export function seedDemo(groups: DemoGroupSeed[], now: number = Date.now()): DemoState {
  let nextId = 1;
  const message = (authorId: string, ago: number, body: string): StoredMessage => ({
    id: nextId++,
    authorId,
    body,
    createdAt: new Date(now - ago).toISOString(),
  });
  const stored = groups.map((group, index): StoredGroup => {
    const memberIds = Array.from({ length: MEMBERS_PER_GROUP }, (_, j) => CLASSMATES[(index * 3 + j) % CLASSMATES.length].id);
    const [a, b, c, d] = memberIds;
    const messages = [
      message(a, 26 * HOUR, `Hi all! Starting this chat for ${group.course_code}. Ask about anything from lecture here.`),
      message(b, 25 * HOUR, "Thanks for setting this up!"),
    ];
    if (index < 2) {
      messages.push(message(c, 3 * HOUR, `Has anyone started the next ${group.course_code} assignment? The second part is taking me a while.`));
      messages.push(message(d, 40 * MINUTE, "Not yet, I'm starting tonight. Happy to compare answers after."));
    }
    // The first group has two unread messages, the second one, the rest none.
    const unread = index === 0 ? 2 : index === 1 ? 1 : 0;
    return { ...group, memberIds, messages, lastRead: messages[messages.length - 1 - unread].id };
  });
  const direct: StoredDirect[] = [];
  if (stored[0]) {
    const from = stored[0].memberIds[1];
    direct.push({
      userId: from,
      messages: [message(from, 2 * HOUR, `Hey! Want to study together for ${stored[0].course_code} this week?`)],
      lastRead: 0,
    });
  }
  return { visible: true, nextId, groups: stored, direct };
}

export interface DemoOptions {
  /** Runs a callback later; tests pass their own clock. */
  schedule?: (callback: () => void, ms: number) => void;
  now?: () => number;
  /** Called after every change, with the new state to keep. */
  onChange?: (state: DemoState) => void;
}

export type DemoOverview = CommunityOverview & { demo: true };
export type DemoThread = (GroupThread | DirectThread) & { typing: string | null };

export function createDemoCommunity(state: DemoState, options: DemoOptions = {}) {
  const schedule = options.schedule ?? ((callback, ms) => void setTimeout(callback, ms));
  const now = options.now ?? Date.now;
  const typing = new Map<string, string>();
  let replies = 0;
  const changed = () => options.onChange?.(state);
  const threadId = (ref: ThreadRef) => (ref.kind === "group" ? `g:${ref.key}` : `d:${ref.userId}`);

  const toMessage = (message: StoredMessage): CommunityMessage => ({
    id: message.id,
    author: person(message.authorId),
    body: message.body,
    mine: message.authorId === ME.id,
    created_at: message.createdAt,
  });
  const unread = (messages: StoredMessage[], lastRead: number) => messages.filter((m) => m.authorId !== ME.id && m.id > lastRead).length;
  const findGroup = (key: string) => (state.visible ? state.groups.find((group) => group.key === key) : undefined);
  /** Classmates the visitor can write to: anyone in one of their groups, or someone they already talk to. */
  const reachable = (userId: string) =>
    state.direct.some((thread) => thread.userId === userId) || (state.visible && state.groups.some((group) => group.memberIds.includes(userId)));
  const add = (messages: StoredMessage[], authorId: string, body: string): StoredMessage => {
    const message = { id: state.nextId++, authorId, body, createdAt: new Date(now()).toISOString() };
    messages.push(message);
    return message;
  };

  /** A classmate starts typing, then answers. */
  const answer = (ref: ThreadRef) => {
    const id = threadId(ref);
    const group = ref.kind === "group" ? findGroup(ref.key) : undefined;
    const responder = ref.kind === "group" ? group?.memberIds[replies % MEMBERS_PER_GROUP] : ref.userId;
    if (!responder) return;
    const pool = ref.kind === "group" ? GROUP_REPLIES : DIRECT_REPLIES;
    const body = pool[replies % pool.length];
    replies += 1;
    schedule(() => {
      typing.set(id, person(responder).username);
      changed();
      schedule(() => {
        typing.delete(id);
        // Nobody answers after the visitor left the groups, or in a group that is gone.
        const messages = ref.kind === "group" ? findGroup(ref.key)?.messages : state.visible ? state.direct.find((t) => t.userId === ref.userId)?.messages : undefined;
        if (messages) add(messages, responder, body);
        changed();
      }, 1800);
    }, 700);
  };

  return {
    overview(): DemoOverview {
      const groups = state.visible
        ? state.groups.map((group) => {
            const last = group.messages.at(-1);
            return {
              key: group.key,
              course_code: group.course_code,
              name: group.name,
              term: group.term,
              member_count: group.memberIds.length + 1,
              unread: unread(group.messages, group.lastRead),
              last_message: last ? { body: last.body, author: person(last.authorId).username, created_at: last.createdAt } : null,
            };
          })
        : [];
      const direct = state.direct
        .filter((thread) => thread.messages.length > 0)
        .map((thread) => {
          const last = thread.messages[thread.messages.length - 1];
          return {
            user: person(thread.userId),
            unread: unread(thread.messages, thread.lastRead),
            last_message: { body: last.body, mine: last.authorId === ME.id, created_at: last.createdAt },
          };
        })
        .sort((a, b) => b.last_message.created_at.localeCompare(a.last_message.created_at));
      return { visible: state.visible, available: true, demo: true, groups, direct };
    },

    /** Opens a thread and marks it read; null when the visitor can't see it, like the server's 404. */
    thread(ref: ThreadRef): DemoThread | null {
      const typingName = typing.get(threadId(ref)) ?? null;
      if (ref.kind === "group") {
        const group = findGroup(ref.key);
        if (!group) return null;
        const last = group.messages.at(-1)?.id ?? 0;
        if (group.lastRead !== last) {
          group.lastRead = last;
          changed();
        }
        return {
          group: { key: group.key, course_code: group.course_code, name: group.name, term: group.term },
          members: [...group.memberIds.map(person), ME]
            .sort((a, b) => a.username.localeCompare(b.username))
            .map((member) => ({ ...member, me: member.id === ME.id })),
          messages: group.messages.map(toMessage),
          has_more: false,
          typing: typingName,
        };
      }
      if (!reachable(ref.userId)) return null;
      const thread = state.direct.find((t) => t.userId === ref.userId);
      const last = thread?.messages.at(-1)?.id ?? 0;
      if (thread && thread.lastRead !== last) {
        thread.lastRead = last;
        changed();
      }
      return { user: person(ref.userId), can_send: state.visible, messages: (thread?.messages ?? []).map(toMessage), has_more: false, typing: typingName };
    },

    /** Sends a message as the visitor; null when the thread can't take it. */
    send(ref: ThreadRef, text: string): CommunityMessage | null {
      const body = text.trim();
      if (!body || !state.visible) return null;
      let message: StoredMessage;
      if (ref.kind === "group") {
        const group = findGroup(ref.key);
        if (!group) return null;
        message = add(group.messages, ME.id, body);
        group.lastRead = message.id;
      } else {
        if (!reachable(ref.userId)) return null;
        let thread = state.direct.find((t) => t.userId === ref.userId);
        if (!thread) {
          thread = { userId: ref.userId, messages: [], lastRead: 0 };
          state.direct.push(thread);
        }
        message = add(thread.messages, ME.id, body);
        thread.lastRead = message.id;
      }
      changed();
      answer(ref);
      return toMessage(message);
    },

    /** Deletes one of the visitor's own group messages. */
    remove(key: string, id: number): boolean {
      const group = findGroup(key);
      const index = group?.messages.findIndex((m) => m.id === id && m.authorId === ME.id) ?? -1;
      if (!group || index < 0) return false;
      group.messages.splice(index, 1);
      changed();
      return true;
    },

    setVisible(visible: boolean): void {
      state.visible = visible;
      changed();
    },
  };
}

export type DemoCommunity = ReturnType<typeof createDemoCommunity>;

// One demo per preview account in this browser tab, kept in sessionStorage so a reload keeps the conversation.
const STORAGE_PREFIX = "cw.previewCommunity.";
const demos = new Map<string, Promise<DemoCommunity>>();
const listeners = new Set<() => void>();

function loadState(userId: string): DemoState | null {
  try {
    const saved = sessionStorage.getItem(STORAGE_PREFIX + userId);
    return saved ? (JSON.parse(saved) as DemoState) : null;
  } catch {
    return null;
  }
}

function saveState(userId: string, state: DemoState): void {
  try {
    sessionStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(state));
  } catch {
    // Storage full or off: the demo still works until the page is reloaded.
  }
}

/** The demo for this preview account, seeded from its matched courses the first time. */
export function demoFor(userId: string, loadGroups: () => Promise<DemoGroupSeed[]>): Promise<DemoCommunity> {
  let demo = demos.get(userId);
  if (!demo) {
    demo = (async () => {
      const state = loadState(userId) ?? seedDemo(await loadGroups());
      saveState(userId, state);
      return createDemoCommunity(state, {
        onChange: (next) => {
          saveState(userId, next);
          for (const listener of listeners) listener();
        },
      });
    })();
    demo.catch(() => demos.delete(userId));
    demos.set(userId, demo);
  }
  return demo;
}

/** Calls `listener` whenever a demo changes, such as when a classmate answers. Returns an unsubscribe function. */
export function onDemoChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Starts the demo over, for a preview reset. */
export function forgetDemos(): void {
  demos.clear();
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(key);
  } catch {
    // Nothing kept.
  }
}
