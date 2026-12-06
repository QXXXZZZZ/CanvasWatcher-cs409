// Feature tour: every part of the app on one page, with what to try and a way in. Linked from the preview
// banner, so someone evaluating the app can reach each feature, but it works for any account.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { openAiChat } from "../aiChat";
import { BellIcon, BookIcon, CalendarIcon, FolderIcon, GearIcon, LockIcon, PeopleIcon, SunIcon } from "../icons";
import { useAiStatus, useIsPreview } from "../queries";
import { PageHeader } from "../ui";

interface Feature {
  id: string;
  title: string;
  icon: ReactNode;
  summary: string;
  tryThis: string[];
  /** What works differently in the preview. */
  previewNote?: string;
  links: { to: string; label: string }[];
}

const FEATURES: Feature[] = [
  {
    id: "today",
    title: "Today",
    icon: <SunIcon size={22} />,
    summary: "Your day at a glance: a study plan that fits due work around classes and busy events, what is due soon, today's schedule and new changes.",
    tryThis: ["Mark a task done and watch the plan update.", "Open a task to see its details and Canvas link."],
    links: [{ to: "/", label: "Open Today" }],
  },
  {
    id: "calendar",
    title: "Calendar",
    icon: <CalendarIcon size={22} />,
    summary: "Classes, events and due dates in one calendar. Busy events take time out of the Today plan.",
    tryThis: ["Switch between the day, week, month, timeline and workload views.", "Add an event, or import an .ics file in Settings."],
    links: [
      { to: "/calendar", label: "Open Calendar" },
      { to: "/settings#calendars", label: "Calendar imports" },
    ],
  },
  {
    id: "courses",
    title: "Courses",
    icon: <BookIcon size={22} />,
    summary: "Every course with its tasks, a timeline, its changes, files and syllabus.",
    tryThis: ["Open a course and add a personal task.", "Look through the course timeline."],
    previewNote: "The syllabus is read from Canvas, so it is greyed out.",
    links: [{ to: "/courses", label: "Open Courses" }],
  },
  {
    id: "changes",
    title: "Changes",
    icon: <BellIcon size={22} />,
    summary: "What changed in your courses: new files and announcements, grades, deadline moves. Important ones first, with AI summaries.",
    tryThis: ["Mark changes read.", "Switch between Important and Everything.", "Set up a change filter in Settings."],
    links: [
      { to: "/changes", label: "Open Changes" },
      { to: "/settings#change-filters", label: "Change filters" },
    ],
  },
  {
    id: "files",
    title: "Files",
    icon: <FolderIcon size={22} />,
    summary: "Files from all your courses in one searchable list.",
    tryThis: ["Search for a file by name.", "Show one course's files."],
    previewNote: "Downloads come straight from Canvas, so they are greyed out.",
    links: [{ to: "/files", label: "Open Files" }],
  },
  {
    id: "community",
    title: "Community",
    icon: <PeopleIcon size={22} />,
    summary: "A group for each synced Canvas course, shared with classmates in the same course, and direct messages. Courses you add yourself are not matched.",
    tryThis: ["Post in a course group.", "Open the member list and message a classmate.", "Leave the course groups and join again."],
    previewNote: "The classmates are made up and answer automatically; what you send stays in this browser.",
    links: [{ to: "/community", label: "Open Community" }],
  },
  {
    id: "settings",
    title: "Settings",
    icon: <GearIcon size={22} />,
    summary: "Your study plan hours, availability and commute, calendar imports, course websites, AI and change filters.",
    tryThis: ["Change your daily study goal.", "Mark when you are available to study."],
    previewNote: "Connecting Canvas and syncing need a real account.",
    links: [{ to: "/settings", label: "Open Settings" }],
  },
];

function FeatureCard({ feature, preview }: { feature: Feature; preview: boolean }) {
  const headingId = `tour-${feature.id}`;
  return (
    <section className="tour-card" aria-labelledby={headingId}>
      <div className="tour-card-head">
        <span className="tour-icon">{feature.icon}</span>
        <h2 id={headingId}>{feature.title}</h2>
      </div>
      <p>{feature.summary}</p>
      <p className="tour-try-label">Try this</p>
      <ul className="tour-try">
        {feature.tryThis.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {preview && feature.previewNote ? (
        <p className="tour-note muted">
          <LockIcon size={14} /> In the preview: {feature.previewNote}
        </p>
      ) : null}
      <div className="tour-links">
        {feature.links.map((link, index) => (
          <Link key={link.to} to={link.to} className={`button small ${index === 0 ? "primary" : "secondary"}`}>
            {link.label}
          </Link>
        ))}
      </div>
    </section>
  );
}

function AiChatCard({ preview }: { preview: boolean }) {
  const enabled = useAiStatus().data?.enabled ?? false;
  return (
    <section className="tour-card" aria-labelledby="tour-ai">
      <div className="tour-card-head">
        <span className="tour-icon" aria-hidden="true">
          ✦
        </span>
        <h2 id="tour-ai">AI Chat</h2>
      </div>
      <p>Ask about deadlines, courses and changes in plain words. Past chats are kept under History, where you can reopen or delete them.</p>
      <p className="tour-try-label">Try this</p>
      <ul className="tour-try">
        <li>Ask “What is due this week?”</li>
        <li>Open History and go back to an earlier chat.</li>
      </ul>
      {preview ? (
        <p className="tour-note muted">
          <LockIcon size={14} /> In the preview: AI Chat uses this server's AI connection and works on the preview's copy of the courses.
        </p>
      ) : null}
      <div className="tour-links">
        {enabled ? (
          <button type="button" className="button small primary" onClick={openAiChat}>
            Open AI Chat
          </button>
        ) : (
          <p className="muted tour-off">AI Chat isn't set up on this server.</p>
        )}
      </div>
    </section>
  );
}

export function TourPage() {
  const preview = useIsPreview();
  return (
    <div className="page">
      <PageHeader
        title="Feature tour"
        description={
          preview
            ? "Everything CanvasWatcher does, with something to try in each. The preview holds a real student's courses with personal details removed; anything you change is yours to undo with Reset."
            : "Everything CanvasWatcher does, with something to try in each."
        }
      />
      <div className="tour-grid">
        {FEATURES.slice(0, 6).map((feature) => (
          <FeatureCard key={feature.id} feature={feature} preview={preview} />
        ))}
        <AiChatCard preview={preview} />
        <FeatureCard feature={FEATURES[6]} preview={preview} />
      </div>
    </div>
  );
}
