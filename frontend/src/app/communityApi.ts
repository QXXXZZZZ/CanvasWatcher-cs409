// Community: course groups matched from synced Canvas courses, and direct messages between classmates.
// Preview accounts never reach the real groups; for them every hook runs on the demo in previewCommunity.
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, request } from "./api";
import { demoFor, onDemoChange, type DemoCommunity } from "./previewCommunity";
import { useMe } from "./queries";

export interface GroupSummary {
  key: string;
  course_code: string;
  name: string;
  term: string | null;
  member_count: number;
  unread: number;
  last_message: { body: string; author: string; created_at: string } | null;
}

export interface DirectSummary {
  user: { id: string; username: string };
  unread: number;
  last_message: { body: string; mine: boolean; created_at: string };
}

export interface CommunityOverview {
  /** False after the student left the course groups. */
  visible: boolean;
  /** False for preview accounts from the server; the demo they see instead says true. */
  available: boolean;
  groups: GroupSummary[];
  direct: DirectSummary[];
  /** Preview accounts only: the courses the demo makes groups of. */
  preview_groups?: { key: string; course_code: string; name: string; term: string | null }[];
  /** Set on the preview's demo: the classmates are made up. */
  demo?: boolean;
}

export interface CommunityMessage {
  id: number;
  author: { id: string; username: string };
  body: string;
  mine: boolean;
  created_at: string;
}

export interface GroupThread {
  group: { key: string; course_code: string; name: string; term: string | null };
  members: { id: string; username: string; me: boolean }[];
  messages: CommunityMessage[];
  has_more: boolean;
  /** The demo only: a made-up classmate who is answering. */
  typing?: string | null;
}

export interface DirectThread {
  user: { id: string; username: string };
  can_send: boolean;
  messages: CommunityMessage[];
  has_more: boolean;
  typing?: string | null;
}

export type ThreadRef = { kind: "group"; key: string } | { kind: "direct"; userId: string };

const overviewKey = ["community"] as const;
const threadKey = (ref: ThreadRef) => ["community", ref.kind, ref.kind === "group" ? ref.key : ref.userId] as const;
const threadPath = (ref: ThreadRef) =>
  ref.kind === "group" ? `/api/community/groups/${encodeURIComponent(ref.key)}` : `/api/community/direct/${encodeURIComponent(ref.userId)}`;

/** The signed-in preview account's id, or null for everyone else. */
function usePreviewId(): string | null {
  const me = useMe().data;
  return me?.preview_expires_at ? me.id : null;
}

const demo = (userId: string): Promise<DemoCommunity> =>
  demoFor(userId, async () => (await request<CommunityOverview>("/api/community")).preview_groups ?? []);
const demoNotFound = (ref: ThreadRef) =>
  ref.kind === "group"
    ? new ApiError(404, "GROUP_NOT_FOUND", "You are not in that course group.")
    : new ApiError(404, "USER_NOT_FOUND", "That student could not be found.");

/** Groups and conversations; checked every 20 seconds while the page is visible. */
export function useCommunity(refetchInterval: number | false = 20_000) {
  const client = useQueryClient();
  const previewId = usePreviewId();
  // A demo classmate answering shows at once instead of at the next check.
  useEffect(() => (previewId ? onDemoChange(() => void client.invalidateQueries({ queryKey: ["community"] })) : undefined), [client, previewId]);
  return useQuery({
    queryKey: overviewKey,
    queryFn: async (): Promise<CommunityOverview> => (previewId ? (await demo(previewId)).overview() : request<CommunityOverview>("/api/community")),
    refetchInterval,
  });
}

/** Unread messages across groups and conversations, for the navigation badge. */
export function unreadTotal(overview: CommunityOverview | undefined): number {
  if (!overview) return 0;
  return [...overview.groups, ...overview.direct].reduce((sum, row) => sum + row.unread, 0);
}

/** One open thread; new messages are checked every 5 seconds. Opening it marks it read. */
export function useThread(ref: ThreadRef | null) {
  const client = useQueryClient();
  const previewId = usePreviewId();
  return useQuery({
    queryKey: ref ? threadKey(ref) : ["community", "none"],
    queryFn: async () => {
      let thread: GroupThread | DirectThread;
      if (previewId) {
        const found = (await demo(previewId)).thread(ref as ThreadRef);
        if (!found) throw demoNotFound(ref as ThreadRef);
        thread = found;
      } else {
        thread = await request<GroupThread | DirectThread>(threadPath(ref as ThreadRef));
      }
      // Reading it changed the unread counts.
      void client.invalidateQueries({ queryKey: overviewKey, exact: true });
      return thread;
    },
    enabled: ref !== null,
    refetchInterval: 5_000,
    retry: false,
  });
}

export function useSendMessage(ref: ThreadRef | null) {
  const client = useQueryClient();
  const previewId = usePreviewId();
  return useMutation({
    mutationFn: async (body: string) => {
      if (!previewId) return request<CommunityMessage>(`${threadPath(ref as ThreadRef)}/messages`, { method: "POST", body: { body } });
      const sent = (await demo(previewId)).send(ref as ThreadRef, body);
      if (!sent) throw new ApiError(409, "COMMUNITY_HIDDEN", "Join the course groups again to send messages.");
      return sent;
    },
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: threadKey(ref as ThreadRef) }), client.invalidateQueries({ queryKey: overviewKey, exact: true })]),
  });
}

export function useDeleteGroupMessage(groupKey: string) {
  const client = useQueryClient();
  const previewId = usePreviewId();
  return useMutation({
    mutationFn: async (id: number) => {
      if (!previewId) return request<void>(`/api/community/groups/${encodeURIComponent(groupKey)}/messages/${id}`, { method: "DELETE" });
      if (!(await demo(previewId)).remove(groupKey, id)) throw new ApiError(404, "MESSAGE_NOT_FOUND", "That message could not be found.");
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["community"] }),
  });
}

/** Joins or leaves the course groups. */
export function useCommunityVisibility() {
  const client = useQueryClient();
  const previewId = usePreviewId();
  return useMutation({
    mutationFn: async (visible: boolean) => {
      if (!previewId) return request<{ visible: boolean }>("/api/community/settings", { method: "PUT", body: { visible } });
      (await demo(previewId)).setVisible(visible);
      return { visible };
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["community"] }),
  });
}
