import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Browser, db, resetDatabase, signUp } from "./helpers.js";

beforeEach(resetDatabase);
afterAll(() => db.$disconnect());

type CourseFields = { code: string; term?: string | null; source?: "CANVAS" | "WEBSITE"; archived?: boolean; name?: string };

async function userId(browser: Browser): Promise<string> {
  const me = await browser.send("get", "/api/users/me");
  expect(me.status).toBe(200);
  return me.body.id as string;
}

let nextCourse = 1;
async function addCourse(id: string, { code, term = "Fall 2026", source = "CANVAS", archived = false, name }: CourseFields) {
  nextCourse += 1;
  await db.course.create({
    data: {
      userId: id,
      canvasId: source === "CANVAS" ? String(nextCourse) : `website:${nextCourse}`,
      source,
      courseCode: code,
      name: name ?? `${code}: Course`,
      termName: term,
      htmlUrl: "https://canvas.example.edu/courses/1",
      lastSeenAt: new Date(),
      archivedAt: archived ? new Date() : null,
    },
  });
}

/** Ada, Bob and Cy, signed in on their own browsers. */
async function students() {
  const ada = await signUp();
  const bob = await signUp({ username: "bob", email: "bob@example.com" });
  const cy = await signUp({ username: "cyrus", email: "cyrus@example.com" });
  return { ada, bob, cy, ids: { ada: await userId(ada), bob: await userId(bob), cy: await userId(cy) } };
}

describe("Community", () => {
  it("keeps preview accounts out of real groups and lists the courses their demo groups them into", async () => {
    const { ada, bob, ids } = await students();
    await addCourse(ids.ada, { code: "CS 409" });
    await addCourse(ids.bob, { code: "CS 409" });
    await addCourse(ids.bob, { code: "CS 225", source: "WEBSITE" });
    await addCourse(ids.bob, { code: "MATH 241", archived: true });
    // Bob becomes a preview account: preview accounts are the only ones with an expiry.
    await db.user.update({ where: { id: ids.bob }, data: { previewExpiresAt: new Date(Date.now() + 60 * 60_000) } });

    const preview = await bob.send("get", "/api/community");
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({ available: false, groups: [], direct: [] });
    expect(preview.body.preview_groups).toEqual([{ key: expect.stringMatching(/^[0-9a-f]{32}$/), course_code: "CS 409", name: "CS 409: Course", term: "Fall 2026" }]);
    const real = await ada.send("get", "/api/community");
    expect(real.body.preview_groups).toBeUndefined();
    expect(real.body.groups[0]).toMatchObject({ course_code: "CS 409", member_count: 1 });
    expect((await bob.send("post", `/api/community/groups/${real.body.groups[0].key}/messages`, { body: { body: "hi" } })).status).toBe(403);
  });

  it("matches Canvas courses by code and term, never courses a student made", async () => {
    const { ada, bob, cy, ids } = await students();
    await addCourse(ids.ada, { code: "CS 409" });
    // Spacing and case differ between Canvas instances' course codes; it is still the same course.
    await addCourse(ids.bob, { code: " cs  409 ", name: "Another title" });
    await addCourse(ids.ada, { code: "MATH 241", term: "Fall 2026" });
    await addCourse(ids.bob, { code: "MATH 241", term: "Spring 2026" });
    // A course website Cy added by hand, and a course Cy hid, do not match.
    await addCourse(ids.cy, { code: "CS 409", source: "WEBSITE" });
    await addCourse(ids.cy, { code: "MATH 241", archived: true });

    const list = await ada.send("get", "/api/community");
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ visible: true, available: true, direct: [] });
    expect(list.body.groups.map((group: { course_code: string; member_count: number }) => [group.course_code, group.member_count])).toEqual([
      ["CS 409", 2],
      ["MATH 241", 1],
    ]);
    const key = list.body.groups[0].key as string;
    expect(key).toMatch(/^[0-9a-f]{32}$/);

    const group = await bob.send("get", `/api/community/groups/${key}`);
    expect(group.status).toBe(200);
    expect(group.body.members).toEqual([
      { id: ids.ada, username: "ada", me: false },
      { id: ids.bob, username: "bob", me: true },
    ]);
    expect((await cy.send("get", "/api/community")).body.groups).toEqual([]);
    expect((await cy.send("get", `/api/community/groups/${key}`)).status).toBe(404);
    expect((await cy.send("post", `/api/community/groups/${key}/messages`, { body: { body: "hi" } })).status).toBe(404);
  });

  it("posts group messages with unread counts, and deletes only your own", async () => {
    const { ada, bob, ids } = await students();
    await addCourse(ids.ada, { code: "CS 409" });
    await addCourse(ids.bob, { code: "CS 409" });
    const key = (await ada.send("get", "/api/community")).body.groups[0].key as string;

    expect((await ada.send("post", `/api/community/groups/${key}/messages`, { body: { body: "   " } })).status).toBe(422);
    const posted = await ada.send("post", `/api/community/groups/${key}/messages`, { body: { body: "Anyone started MP 2?" } });
    expect(posted.status).toBe(201);
    expect(posted.body).toMatchObject({ body: "Anyone started MP 2?", mine: true, author: { username: "ada" } });

    const bobList = await bob.send("get", "/api/community");
    expect(bobList.body.groups[0]).toMatchObject({ unread: 1, last_message: { body: "Anyone started MP 2?", author: "ada" } });
    expect((await ada.send("get", "/api/community")).body.groups[0].unread).toBe(0);

    const thread = await bob.send("get", `/api/community/groups/${key}`);
    expect(thread.body.messages).toEqual([expect.objectContaining({ body: "Anyone started MP 2?", mine: false })]);
    expect((await bob.send("get", "/api/community")).body.groups[0].unread).toBe(0);

    expect((await bob.send("delete", `/api/community/groups/${key}/messages/${posted.body.id}`)).status).toBe(404);
    expect((await ada.send("delete", `/api/community/groups/${key}/messages/${posted.body.id}`)).status).toBe(204);
    expect((await bob.send("get", `/api/community/groups/${key}`)).body.messages).toEqual([]);
  });

  it("sends direct messages only to classmates, and leaving the groups hides you", async () => {
    const { ada, bob, cy, ids } = await students();
    await addCourse(ids.ada, { code: "CS 409" });
    await addCourse(ids.bob, { code: "CS 409" });
    await addCourse(ids.cy, { code: "ECE 391" });

    // Cy shares no group with Ada, so Ada cannot be found or messaged.
    expect((await cy.send("get", `/api/community/direct/${ids.ada}`)).status).toBe(404);
    expect((await cy.send("post", `/api/community/direct/${ids.ada}/messages`, { body: { body: "hey" } })).status).toBe(404);
    expect((await ada.send("get", `/api/community/direct/${ids.ada}`)).status).toBe(404);

    const empty = await ada.send("get", `/api/community/direct/${ids.bob}`);
    expect(empty.body).toMatchObject({ user: { id: ids.bob, username: "bob" }, can_send: true, messages: [] });
    expect((await ada.send("post", `/api/community/direct/${ids.bob}/messages`, { body: { body: "Study group?" } })).status).toBe(201);

    const bobList = await bob.send("get", "/api/community");
    expect(bobList.body.direct).toEqual([
      { user: { id: ids.ada, username: "ada" }, unread: 1, last_message: expect.objectContaining({ body: "Study group?", mine: false }) },
    ]);
    const thread = await bob.send("get", `/api/community/direct/${ids.ada}`);
    expect(thread.body.messages).toEqual([expect.objectContaining({ body: "Study group?", mine: false, author: { id: ids.ada, username: "ada" } })]);
    expect((await bob.send("get", "/api/community")).body.direct[0].unread).toBe(0);

    // Bob leaves: he is out of the group, and nobody can message him until he joins again.
    expect((await bob.send("put", "/api/community/settings", { body: { visible: false } })).status).toBe(200);
    const adaList = await ada.send("get", "/api/community");
    expect(adaList.body.groups[0].member_count).toBe(1);
    expect((await ada.send("post", `/api/community/direct/${ids.bob}/messages`, { body: { body: "Still there?" } })).status).toBe(409);
    expect((await bob.send("get", "/api/community")).body).toMatchObject({ visible: false, groups: [] });
    expect((await bob.send("post", `/api/community/direct/${ids.ada}/messages`, { body: { body: "x" } })).status).toBe(409);
    // The old conversation stays readable for both.
    expect((await ada.send("get", `/api/community/direct/${ids.bob}`)).body).toMatchObject({ can_send: false, messages: [expect.anything()] });

    await bob.send("put", "/api/community/settings", { body: { visible: true } });
    expect((await ada.send("post", `/api/community/direct/${ids.bob}/messages`, { body: { body: "Welcome back" } })).status).toBe(201);
  });
});
