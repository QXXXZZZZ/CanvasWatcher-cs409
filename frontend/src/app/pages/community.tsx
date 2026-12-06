// Community: a group for each synced Canvas course, shared with the other students who have the same
// course, and direct messages between classmates. Courses a student added by hand never match.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { isApiError } from "../api";
import {
  useCommunity,
  useCommunityVisibility,
  useDeleteGroupMessage,
  useSendMessage,
  useThread,
  type CommunityMessage,
  type CommunityOverview,
  type DirectThread,
  type GroupThread,
  type ThreadRef,
} from "../communityApi";
import { plural } from "../format";
import { ChevronLeftIcon, PeopleIcon, TrashIcon } from "../icons";
import { preview, shortTime, startsRun } from "../messageTime";
import { Alert, Badge, EmptyState, PageHeader, QueryError, SkeletonList, Spinner } from "../ui";

const MAX_CHARS = 2000;

function refFrom(params: URLSearchParams): ThreadRef | null {
  const group = params.get("group");
  if (group && /^[0-9a-f]{32}$/.test(group)) return { kind: "group", key: group };
  const user = params.get("dm");
  if (user && /^[0-9a-f-]{36}$/i.test(user)) return { kind: "direct", userId: user };
  return null;
}

function UnreadBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span className="nav-badge community-unread">
      {count > 99 ? "99+" : count}
      <span className="visually-hidden"> unread</span>
    </span>
  );
}

function ThreadList({ overview, current, onOpen }: { overview: CommunityOverview; current: ThreadRef | null; onOpen: (ref: ThreadRef) => void }) {
  const isCurrent = (ref: ThreadRef) =>
    current?.kind === ref.kind && (ref.kind === "group" ? current.kind === "group" && current.key === ref.key : current.kind === "direct" && current.userId === ref.userId);
  return (
    <nav className="community-list" aria-label="Groups and conversations">
      <h2 className="community-list-heading">Course groups</h2>
      {!overview.visible ? (
        <p className="muted community-list-empty">You left the course groups. Join again below to see them.</p>
      ) : overview.groups.length === 0 ? (
        <p className="muted community-list-empty">
          No course groups yet. Groups come from your synced Canvas courses; courses you added yourself are not matched.
        </p>
      ) : (
        <ul>
          {overview.groups.map((group) => {
            const ref = { kind: "group" as const, key: group.key };
            return (
              <li key={group.key}>
                <button type="button" className="community-row" aria-current={isCurrent(ref) ? "page" : undefined} onClick={() => onOpen(ref)}>
                  <span className="community-row-top">
                    <span className="community-row-title">{group.course_code}</span>
                    <UnreadBadge count={group.unread} />
                  </span>
                  <span className="community-row-meta muted">
                    {group.term ? `${group.term} · ` : ""}
                    {plural(group.member_count, "member")}
                  </span>
                  <span className="community-row-preview muted">
                    {group.last_message ? `${group.last_message.author}: ${preview(group.last_message.body, 60)}` : "No messages yet"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <h2 className="community-list-heading">Direct messages</h2>
      {overview.direct.length === 0 ? (
        <p className="muted community-list-empty">Open a course group and choose Message next to a classmate to start one.</p>
      ) : (
        <ul>
          {overview.direct.map((thread) => {
            const ref = { kind: "direct" as const, userId: thread.user.id };
            return (
              <li key={thread.user.id}>
                <button type="button" className="community-row" aria-current={isCurrent(ref) ? "page" : undefined} onClick={() => onOpen(ref)}>
                  <span className="community-row-top">
                    <span className="community-row-title">{thread.user.username}</span>
                    <span className="community-row-time muted">{shortTime(thread.last_message.created_at)}</span>
                    <UnreadBadge count={thread.unread} />
                  </span>
                  <span className="community-row-preview muted">
                    {thread.last_message.mine ? "You: " : ""}
                    {preview(thread.last_message.body, 60)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

function Visibility({ visible }: { visible: boolean }) {
  const change = useCommunityVisibility();
  const toggle = () => {
    if (visible && !window.confirm("Leave all course groups? Classmates will no longer see you or be able to message you. Your past messages stay.")) return;
    change.mutate(!visible);
  };
  return (
    <div className="community-visibility">
      <p className="muted">
        {visible
          ? "Classmates in your synced Canvas courses can see your username and message you."
          : "You are hidden from course groups and can't receive new messages."}
      </p>
      <button type="button" className="button small secondary" onClick={toggle} disabled={change.isPending}>
        {change.isPending ? <Spinner size={14} /> : null}
        {visible ? "Leave course groups" : "Join course groups"}
      </button>
      {change.isError ? <p className="field-error">{change.error.message}</p> : null}
    </div>
  );
}

function MessageList({ messages, groupKey }: { messages: CommunityMessage[]; groupKey: string | null }) {
  const end = useRef<HTMLDivElement>(null);
  const remove = useDeleteGroupMessage(groupKey ?? "");
  const last = messages.at(-1)?.id;
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    end.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [last]);
  if (messages.length === 0) return <p className="muted community-thread-empty">No messages yet. Say hello!</p>;
  return (
    <ol className="community-messages" aria-label="Messages">
      {messages.map((message, index) => {
        const first = startsRun(messages[index - 1], message);
        return (
          <li key={message.id} className={`community-message${message.mine ? " mine" : ""}${first ? " first" : ""}`}>
            {first ? (
              <p className="community-message-head">
                <strong>{message.mine ? "You" : message.author.username}</strong>{" "}
                <time className="muted" dateTime={message.created_at} title={new Date(message.created_at).toLocaleString()}>
                  {shortTime(message.created_at)}
                </time>
              </p>
            ) : null}
            <div className="community-bubble">
              <p>{message.body}</p>
              {message.mine && groupKey ? (
                <button
                  type="button"
                  className="icon-button community-delete"
                  aria-label="Delete this message"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (window.confirm("Delete this message for everyone in the group?")) remove.mutate(message.id);
                  }}
                >
                  <TrashIcon size={14} />
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
      <div ref={end} />
    </ol>
  );
}

function Composer({ target, label, disabledReason }: { target: ThreadRef; label: string; disabledReason: string | null }) {
  const send = useSendMessage(target);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || send.isPending) return;
    send.mutate(body, {
      onSuccess: () => {
        setDraft("");
        input.current?.focus();
      },
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  };
  if (disabledReason) return <p className="community-compose-off muted">{disabledReason}</p>;
  const near = draft.length > MAX_CHARS - 200;
  return (
    <form className="community-compose" onSubmit={submit}>
      <label htmlFor="community-input" className="visually-hidden">
        {label}
      </label>
      <textarea
        id="community-input"
        ref={input}
        rows={2}
        value={draft}
        maxLength={MAX_CHARS}
        placeholder={label}
        aria-describedby="community-hint"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <button type="submit" className="button primary" disabled={send.isPending || !draft.trim()}>
        {send.isPending ? <Spinner size={14} /> : null}
        Send
      </button>
      <p className="community-hint muted" id="community-hint">
        Enter to send · Shift+Enter for a new line{near ? ` · ${MAX_CHARS - draft.length} characters left` : ""}
      </p>
      {send.isError ? <p className="field-error">{send.error.message} Your message is still here.</p> : null}
    </form>
  );
}

function Thread({ target, visible, onBack, onMessage }: { target: ThreadRef; visible: boolean; onBack: () => void; onMessage: (userId: string) => void }) {
  const thread = useThread(target);
  const [showMembers, setShowMembers] = useState(false);
  useEffect(() => setShowMembers(false), [target]);

  const back = (
    <button type="button" className="button small ghost community-back" onClick={onBack}>
      <ChevronLeftIcon size={16} /> All groups
    </button>
  );
  if (thread.isPending) return <div className="community-thread">{back}<SkeletonList rows={4} label="Loading messages" /></div>;
  if (thread.isError) {
    return (
      <div className="community-thread">
        {back}
        {isApiError(thread.error, 404) ? (
          <Alert tone="warning">{thread.error.message}</Alert>
        ) : (
          <QueryError error={thread.error} retry={() => thread.refetch()} />
        )}
      </div>
    );
  }
  const data = thread.data;
  const group = "group" in data ? (data as GroupThread) : null;
  const direct = group ? null : (data as DirectThread);
  const title = group ? group.group.course_code : (direct as DirectThread).user.username;
  const disabledReason = !visible
    ? "Join the course groups again to send messages."
    : direct && !direct.can_send
      ? `${direct.user.username} is not taking messages right now.`
      : null;

  return (
    <section className="community-thread" aria-labelledby="community-thread-title">
      {back}
      <header className="community-thread-header">
        <div>
          <h2 id="community-thread-title">{title}</h2>
          <p className="muted">
            {group ? (
              <>
                {group.group.name}
                {group.group.term ? ` · ${group.group.term}` : ""}
              </>
            ) : (
              "Direct message"
            )}
          </p>
        </div>
        {group ? (
          <button type="button" className="button small secondary" aria-expanded={showMembers} aria-controls="community-members" onClick={() => setShowMembers((v) => !v)}>
            <PeopleIcon size={16} /> {plural(group.members.length, "member")}
          </button>
        ) : null}
      </header>
      {group && showMembers ? (
        <ul className="community-members" id="community-members" aria-label="Members">
          {group.members.map((member) => (
            <li key={member.id}>
              <span>{member.username}</span>
              {member.me ? (
                <Badge>You</Badge>
              ) : (
                <button type="button" className="button small ghost" onClick={() => onMessage(member.id)} disabled={!visible}>
                  Message
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {data.has_more ? <p className="muted community-older">Showing the latest 100 messages.</p> : null}
      <div className="community-scroll" aria-live="polite">
        <MessageList messages={data.messages} groupKey={group ? group.group.key : null} />
        {data.typing ? <p className="muted community-typing">{data.typing} is typing…</p> : null}
      </div>
      <Composer target={target} label={group ? `Message ${group.group.course_code}` : `Message ${title}`} disabledReason={disabledReason} />
    </section>
  );
}

export function CommunityPage() {
  const [params, setParams] = useSearchParams();
  const current = refFrom(params);
  const overview = useCommunity();

  const open = (ref: ThreadRef | null) =>
    setParams(ref === null ? {} : ref.kind === "group" ? { group: ref.key } : { dm: ref.userId });

  const header = (
    <PageHeader
      title="Community"
      description="Chat with classmates. Everyone with the same Canvas course this term is grouped automatically; courses you added yourself are not shared."
    />
  );
  if (overview.isPending) return <div className="page">{header}<SkeletonList rows={4} label="Loading groups" /></div>;
  if (overview.isError) return <div className="page">{header}<QueryError error={overview.error} retry={() => overview.refetch()} /></div>;
  const data = overview.data;
  if (!data.available) {
    return (
      <div className="page">
        {header}
        <EmptyState icon={<PeopleIcon size={28} />} title="Not available in the preview">
          Course groups connect real students, so the preview account can't join them.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="page community-page">
      {header}
      {data.demo ? (
        <Alert tone="info" title="Example classmates">
          This preview shows how Community works. Its groups are your preview courses, the classmates and their messages are made up, and
          what you send stays in this browser. A classmate answers a few seconds after you write.
        </Alert>
      ) : null}
      <div className={`community-layout${current ? " has-thread" : ""}`}>
        <aside className="community-side">
          <ThreadList overview={data} current={current} onOpen={open} />
          <Visibility visible={data.visible} />
        </aside>
        {current ? (
          <Thread target={current} visible={data.visible} onBack={() => open(null)} onMessage={(userId) => open({ kind: "direct", userId })} />
        ) : (
          <div className="community-placeholder">
            <EmptyState icon={<PeopleIcon size={28} />} title="Pick a group or conversation">
              {data.groups.length ? (
                "Your course groups are on the left. New messages are checked every few seconds while this page is open."
              ) : (
                <>
                  Groups appear after your Canvas courses sync. <Link to="/courses">See your courses</Link>.
                </>
              )}
            </EmptyState>
          </div>
        )}
      </div>
    </div>
  );
}
