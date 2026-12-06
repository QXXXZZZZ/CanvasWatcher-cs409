import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import ts from "typescript";

// AI Chat history in the drawer, and the Community page.
const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");
const moduleUrl = (source) =>
  `data:text/javascript;base64,${Buffer.from(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText,
  ).toString("base64")}`;

const time = await import(moduleUrl(read("app/messageTime.ts")));
const drawer = read("app/aiChatDrawer.tsx");
const aiApi = read("app/aiApi.ts");
const page = read("app/pages/community.tsx");
const api = read("app/communityApi.ts");
const shell = read("app/shell.tsx");
const router = read("app/router.tsx");
const css = read("app/app.css");

test("short times read as a time today, Yesterday, a date this year, and a full date before", () => {
  const now = new Date(2026, 11, 5, 15, 0);
  assert.match(time.shortTime(new Date(2026, 11, 5, 9, 7).toISOString(), now), /^9:07\sAM$/);
  assert.equal(time.shortTime(new Date(2026, 11, 4, 23, 0).toISOString(), now), "Yesterday");
  assert.equal(time.shortTime(new Date(2026, 9, 1, 12, 0).toISOString(), now), "Oct 1");
  assert.equal(time.shortTime(new Date(2025, 9, 1, 12, 0).toISOString(), now), "Oct 1, 2025");
  assert.equal(time.shortTime("not a date", now), "");
});

test("previews fit one line and runs group a sender's messages within 5 minutes", () => {
  assert.equal(time.preview("a\n\n  b"), "a b");
  assert.equal(time.preview("x".repeat(100), 10), `${"x".repeat(9)}…`);
  const at = (minutes, id = "a") => ({ author: { id }, created_at: new Date(Date.UTC(2026, 0, 1, 0, minutes)).toISOString() });
  assert.equal(time.startsRun(undefined, at(0)), true);
  assert.equal(time.startsRun(at(0), at(4)), false);
  assert.equal(time.startsRun(at(0), at(6)), true);
  assert.equal(time.startsRun(at(0), at(1, "b")), true);
});

test("the AI Chat drawer lists past chats to reopen or delete", () => {
  assert.match(aiApi, /"\/api\/ai\/chat\/conversations"/);
  assert.match(aiApi, /method: "DELETE"/);
  // A sent turn refreshes the history, so the conversation moves to the top.
  assert.match(aiApi, /onSuccess: \(\) => client\.invalidateQueries\(\{ queryKey: historyKey \}\)/);
  assert.match(drawer, /aria-pressed=\{showHistory\}/);
  assert.match(drawer, /aria-current=\{row\.id === currentId \? "true" : undefined\}/);
  assert.match(drawer, /window\.confirm\(`Delete/);
  assert.match(drawer, /No past chats yet\./);
  // Deleting the open conversation starts a new one; opening a past one remembers it for this browser.
  assert.match(drawer, /id === conversationId \? restart\(\)/);
  assert.match(drawer, /saveConversationId\(userId, id\)/);
});

test("Community is a page in the navigation with an unread badge", () => {
  assert.match(router, /path: "community", element: <CommunityPage \/>/);
  assert.match(shell, /to: "\/community", label: "Community", icon: PeopleIcon/);
  assert.match(shell, /to === "\/community" \? <NavBadge count=\{communityUnread\} \/>/);
  // Six tabs fit the phone tab bar.
  const tabbar = postcss.parse(css).nodes.find((node) => node.selector === ".tabbar ul");
  assert.ok(tabbar.nodes.some((decl) => decl.prop === "grid-auto-flow" && decl.value === "column"));
});

test("the Community page explains matching, lets students leave, and confirms deletes", () => {
  assert.match(page, /courses you added yourself are not shared/);
  assert.match(page, /Leave course groups/);
  assert.match(page, /window\.confirm\("Leave all course groups\?/);
  assert.match(page, /window\.confirm\("Delete this message for everyone in the group\?"\)/);
  assert.match(page, /Your message is still here\./);
  assert.match(page, /Not available in the preview/);
  assert.match(api, /refetchInterval: 5_000/);
  assert.match(api, /"\/api\/community\/settings"/);
  // Threads are linkable: ?group=<key> or ?dm=<user id>.
  assert.match(page, /params\.get\("group"\)/);
  assert.match(page, /params\.get\("dm"\)/);
});

const demoModule = await import(moduleUrl(read("app/previewCommunity.ts")));
const tour = read("app/pages/tour.tsx");
const groupsSeed = [
  { key: "a".repeat(32), course_code: "CS 409", name: "Software Engineering", term: "Fall 2026" },
  { key: "b".repeat(32), course_code: "MATH 241", name: "Calculus III", term: "Fall 2026" },
  { key: "c".repeat(32), course_code: "STAT 400", name: "Statistics", term: "Fall 2026" },
];

/** A demo on a manual clock: `run()` fires everything scheduled so far. */
function manualDemo() {
  const state = demoModule.seedDemo(groupsSeed, Date.UTC(2026, 11, 5, 15));
  let pending = [];
  let changes = 0;
  const demo = demoModule.createDemoCommunity(state, {
    schedule: (callback) => pending.push(callback),
    now: () => Date.UTC(2026, 11, 5, 15, 30),
    onChange: () => (changes += 1),
  });
  const run = () => {
    const due = pending;
    pending = [];
    due.forEach((callback) => callback());
  };
  return { demo, state, run, changes: () => changes };
}

test("the preview's Community demo groups its courses with made-up classmates and unread messages", () => {
  const { demo } = manualDemo();
  const overview = demo.overview();
  assert.equal(overview.demo, true);
  assert.equal(overview.available, true);
  assert.deepEqual(overview.groups.map((g) => [g.course_code, g.member_count, g.unread]), [
    ["CS 409", 5, 2],
    ["MATH 241", 5, 1],
    ["STAT 400", 5, 0],
  ]);
  assert.equal(overview.direct.length, 1);
  assert.equal(overview.direct[0].unread, 1);
  // Opening a thread marks it read, as on the server.
  const thread = demo.thread({ kind: "group", key: groupsSeed[0].key });
  assert.equal(thread.members.filter((m) => m.me).length, 1);
  assert.equal(demo.overview().groups[0].unread, 0);
  assert.equal(demo.thread({ kind: "group", key: "f".repeat(32) }), null);
});

test("a demo classmate types and then answers what the visitor sends", () => {
  const { demo, run } = manualDemo();
  const ref = { kind: "group", key: groupsSeed[1].key };
  const sent = demo.send(ref, "  Anyone want to review together?  ");
  assert.equal(sent.body, "Anyone want to review together?");
  assert.equal(sent.mine, true);
  run();
  assert.match(demo.thread(ref).typing, /^[a-z_.]+$/);
  run();
  const after = demo.thread(ref);
  assert.equal(after.typing, null);
  assert.equal(after.messages.at(-1).mine, false);
  assert.equal(after.messages.at(-2).body, "Anyone want to review together?");
  // A reply that arrives while another thread is open counts as unread.
  demo.send(ref, "Thanks!");
  run();
  run();
  assert.equal(demo.overview().groups[1].unread, 1);
});

test("the demo lets the visitor message a classmate, delete their own posts, and leave the groups", () => {
  const { demo, run } = manualDemo();
  const group = demo.thread({ kind: "group", key: groupsSeed[2].key });
  const classmate = group.members.find((m) => !m.me);
  const dm = { kind: "direct", userId: classmate.id };
  assert.deepEqual(demo.thread(dm).messages, []);
  demo.send(dm, "Hi!");
  run();
  run();
  assert.equal(demo.thread(dm).messages.length, 2);
  assert.equal(demo.overview().direct[0].user.id, classmate.id);
  assert.equal(demo.thread({ kind: "direct", userId: "11111111-1111-4111-8111-111111111111" }), null);

  const mine = demo.send({ kind: "group", key: groupsSeed[2].key }, "oops");
  assert.equal(demo.remove(groupsSeed[2].key, group.messages[0].id), false);
  assert.equal(demo.remove(groupsSeed[2].key, mine.id), true);

  demo.setVisible(false);
  assert.deepEqual(demo.overview().groups, []);
  assert.equal(demo.thread(dm).can_send, false);
  assert.equal(demo.send(dm, "still there?"), null);
});

test("preview accounts use the demo, never the real groups, and reset starts it over", () => {
  assert.match(api, /previewId \? \(await demo\(previewId\)\)\.overview\(\) : request<CommunityOverview>\("\/api\/community"\)/);
  assert.match(api, /onDemoChange\(/);
  assert.match(page, /title="Example classmates"/);
  assert.match(page, /is typing…/);
  assert.match(read("app/queries.ts"), /forgetDemos\(\);/);
});

test("the feature tour covers every page and AI Chat, and the preview banner links to it", () => {
  assert.match(router, /path: "tour", element: <TourPage \/>/);
  for (const to of ["/", "/calendar", "/courses", "/changes", "/files", "/community", "/settings"]) {
    assert.ok(tour.includes(`{ to: "${to}", label: "Open `), `tour links to ${to}`);
  }
  assert.match(tour, /onClick=\{openAiChat\}/);
  assert.match(read("app/preview.tsx"), /<Link to="\/tour" className="button small primary">/);
  assert.match(read("app/aiChat.tsx"), /window\.addEventListener\(OPEN_EVENT, open\)/);
});
