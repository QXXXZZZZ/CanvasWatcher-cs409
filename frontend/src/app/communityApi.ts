// Community: course groups matched from synced Canvas courses, and direct messages between classmates.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "./api";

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
  /** False for preview accounts. */
  available: boolean;
  groups: GroupSummary[];
  direct: DirectSummary[];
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
}

export interface DirectThread {
  user: { id: string; username: string };
  can_send: boolean;
  messages: CommunityMessage[];
  has_more: boolean;
}

export type ThreadRef = { kind: "group"; key: string } | { kind: "direct"; userId: string };

const overviewKey = ["community"] as const;
const threadKey = (ref: ThreadRef) => ["community", ref.kind, ref.kind === "group" ? ref.key : ref.userId] as const;
const threadPath = (ref: ThreadRef) =>
  ref.kind === "group" ? `/api/community/groups/${encodeURIComponent(ref.key)}` : `/api/community/direct/${encodeURIComponent(ref.userId)}`;

/** Groups and conversations; checked every 20 seconds while the page is visible. */
export function useCommunity(refetchInterval: number | false = 20_000) {
  return useQuery({ queryKey: overviewKey, queryFn: () => request<CommunityOverview>("/api/community"), refetchInterval });
}

/** Unread messages across groups and conversations, for the navigation badge. */
export function unreadTotal(overview: CommunityOverview | undefined): number {
  if (!overview) return 0;
  return [...overview.groups, ...overview.direct].reduce((sum, row) => sum + row.unread, 0);
}

/** One open thread; new messages are checked every 5 seconds. Opening it marks it read. */
export function useThread(ref: ThreadRef | null) {
  const client = useQueryClient();
  return useQuery({
    queryKey: ref ? threadKey(ref) : ["community", "none"],
    queryFn: async () => {
      const thread = await request<GroupThread | DirectThread>(threadPath(ref as ThreadRef));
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
  return useMutation({
    mutationFn: (body: string) => request<CommunityMessage>(`${threadPath(ref as ThreadRef)}/messages`, { method: "POST", body: { body } }),
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: threadKey(ref as ThreadRef) }), client.invalidateQueries({ queryKey: overviewKey, exact: true })]),
  });
}

export function useDeleteGroupMessage(groupKey: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => request<void>(`/api/community/groups/${encodeURIComponent(groupKey)}/messages/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["community"] }),
  });
}

/** Joins or leaves the course groups. */
export function useCommunityVisibility() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (visible: boolean) => request<{ visible: boolean }>("/api/community/settings", { method: "PUT", body: { visible } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["community"] }),
  });
}
