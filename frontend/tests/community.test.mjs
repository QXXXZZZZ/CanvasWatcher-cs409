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
