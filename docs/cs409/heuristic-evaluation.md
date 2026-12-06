# Design decisions and heuristic evaluation

This page covers the CS 409 final project requirements for design and heuristic evaluation: what we evaluated,
what the evaluators told us, what we changed because of it, and the design decisions behind the interface.

Try it: open <https://qxxxzzzz.com/cs409> and choose **Preview** on the sign-in page. No account or Canvas
access is needed. **Feature tour** in the preview banner lists every part of the app with something to try.

## Heuristic evaluation

### How it was run

- **When:** Part B, November 17, during the online class meeting on Zoom.
- **What:** our digital prototype of the key interactions. We shared it with other teams and gave them mouse
  control.
- **Who:** two other teams evaluated it against Nielsen's 10 usability heuristics and gave us notes.
  Presentation: Nicholas Yepez. Slides: Hriday Kharpude.
- **Recorded:** the notes below are everything the evaluators gave us. They gave no severity ratings, so this
  page doesn't invent any.

### Findings and decisions

| # | Found by | Finding | Heuristic (our mapping) | Decision |
| --- | --- | --- | --- | --- |
| 1 | Group 1 | The colors did not tell things apart well enough. | H1 Visibility of system status; H8 Aesthetic and minimalist design | Fixed in the redrawn interface |
| 2 | Group 2 | Add AI Chat history: past conversations could not be found again. | H3 User control and freedom; H6 Recognition rather than recall | Fixed in v0.9.0 |
| 3 | Group 2 | Add a way to talk with classmates. | Feature request rather than a heuristic violation; it serves the "students of the same course" use case | Built as Community in v0.9.0; made testable in the preview in v0.9.1 |

### Revisions

**1. Color (finding 1).** The prototype's colors were replaced when we built the coded interface.

- Each meaning has its own color token in `frontend/src/app/app.css`:
  - accent for actions and the current page;
  - danger for overdue and destructive actions;
  - warning for things due soon or needing attention;
  - success for done and connected.
- Both light and dark mode define the full set.
- All text and status colors reach at least WCAG AA contrast (4.5:1) against the card surface:

  | Token | Light mode | Dark mode |
  | --- | --- | --- |
  | Text | 16.7:1 | 14.4:1 |
  | Muted text | 6.3:1 | 7.2:1 |
  | Accent | 5.5:1 | 9.2:1 |
  | Danger | 6.6:1 | 7.6:1 |
  | Warning | 6.3:1 | 9.9:1 |
  | Success | 5.5:1 | 9.4:1 |

- Color is never the only signal: a status always comes with words, such as an "Overdue" or "Overdue by 2 days"
  badge, a section heading, or an unread count.

**2. AI Chat history (finding 2)**, v0.9.0 (`d2aadeb`).

- A **History** button in the AI Chat drawer lists past conversations, newest first, titled by their first
  question.
- Choosing one reopens it so you can continue.
- Each conversation can be deleted, after a confirmation.
- **New chat** no longer makes earlier conversations unreachable.

**3. Community (finding 3)**, v0.9.0 (`d2aadeb`) and v0.9.1 (`e99a661`).

- **Groups:** a new Community page puts students into one group per Canvas course, matched by the course code
  and term Canvas gives their synced courses. Courses a student added by hand are never matched, so groups
  contain only real classmates.
- **Messages:** each group has a member list and a group chat; **Message** next to a classmate opens a private
  conversation.
- **Leaving:** **Leave course groups** hides a student from every group and from new messages.
- **Unread:** unread messages show on the Community link.
- **Preview demo (v0.9.1):**
  - The preview can't join real groups, so it shows a demo instead: the preview's own courses become groups of
    made-up classmates.
  - Classmates "type" and answer a few seconds after you write, so evaluators can try every interaction without
    reaching real students.
  - The same release added the **Feature tour** page and fixed the group list running under the open
    conversation.

### How to check the revisions

In a fresh preview at <https://qxxxzzzz.com/cs409>:

1. **Color:** look at Today and Changes in light and dark mode (the system setting); overdue, due soon and done
   items each have their own color and a label.
2. **AI Chat history:** open AI Chat (the ✦ button, or **Open AI Chat** on the Feature tour), ask something,
   start a **New chat**, then open **History** and reopen the first conversation.
3. **Community:** open Community, post in a course group and wait for a reply, open the member list and message
   a classmate, then leave and rejoin the groups.

## Design decisions

- **Today comes first.** Students open the app to know what to do now, so the first screen is a plan for the
  free time left after classes and busy events. What is due soon, today's schedule and new changes come below
  it. Each planned task says why it is there.
- **Changes show before and after.** A moved deadline or a replaced file shows the old and the new value, so
  nobody has to compare Canvas pages from memory (H6). Important changes come first; everything else is one
  click away.
- **One layout from phone to wide screen.**
  - Desktop has a sidebar.
  - Phones get a bottom tab bar, with Settings in the top bar.
  - Calendar, Timeline and Today rearrange instead of shrinking.
  - Every page is checked at phone, tablet, desktop and wide widths, in light and dark mode.
- **Nothing irreversible happens silently (H3, H5).**
  - Deleting, disconnecting, ending a preview and leaving the course groups ask first.
  - AI Chat asks before it changes a task, a course or the calendar.
  - Reading from Canvas, course websites and Gradescope is always read-only.
- **Status is always visible (H1).**
  - The sidebar shows each source's health and the last sync.
  - Long operations show progress.
  - Errors say what happened and what to do next (H9).
- **A preview instead of sample screenshots.**
  - Evaluators and graders can use the real app with a copy of a real student's courses, with personal details
    removed, and without a Canvas account.
  - Anything that would reach Canvas is greyed out and says why.
  - **Reset** puts the data back.
- **User authentication:**
  - Accounts with usernames and passwords; passwords are hashed with argon2.
  - Server-side sessions in httpOnly cookies, with CSRF protection.
  - Sign-in attempts are rate-limited.
  - Each account sees only its own data.
