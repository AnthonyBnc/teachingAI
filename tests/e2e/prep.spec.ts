import { expect, test, type Page } from "@playwright/test";
import { lesson, state, until } from "./helpers";

// "Soạn bài" from a lesson plan (Gemini's replies are stubbed), then the class it opens.

const data = {
  schema: 1, title: "Quang hợp", subject: "Sinh học", grade: "Lớp 11", minutes: 45,
  objectives: [{ id: "m1", text: "Nêu được khái niệm" }],
  activities: [
    { id: "a1", name: "Khởi động", type: "warm_up", minutes: 5, guessed: true, content: ["Vì sao lá xanh?"] },
    { id: "a2", name: "Củng cố", type: "wrap_up", minutes: 40, content: ["Tóm tắt"] },
  ],
  assessment: [], resources: [], warnings: ["Kế hoạch chưa ghi học liệu."],
};
const activity = (id: string, name: string, minutes: number, parts: object[]) => ({ id, name, type: "knowledge", minutes, objectiveIds: ["m1"], students: "Trả lời", expected: "Oxi", resources: [], parts });
const written = [
  activity("a1", "Khởi động", 5, [{ title: "Quang hợp", bullets: ["Khái niệm"], teach: ["Chào các em."], question: { prompt: "Quang hợp thải ra khí gì?", options: ["Nitơ", "Oxi", "Hiđro", "Heli"], answer: "Oxi", hint: "Đó là khí chúng ta hít vào để thở.", why: "Nước bị tách ra nên khí này thoát ra ngoài.", followUp: "Ban đêm cây có thải khí đó không?" }, transition: "Giờ mình ôn lại nhé." }]),
  activity("a2", "Củng cố", 40, [{ title: "Củng cố", bullets: ["Tóm tắt"], teach: ["Chúng ta đã học xong."] }]),
];

/** As on felixai.vn: a new lesson-prep session for a class, then its lesson plan and teaching script. */
async function newSession(page: Page) {
  await page.goto("/prep");
  await page.getByRole("button", { name: "Tạo phiên soạn bài mới" }).click();
  await page.getByLabel("Lớp học *").selectOption("Lớp 11");
  await page.getByRole("button", { name: "Bắt đầu soạn" }).click();
  await page.getByRole("button", { name: /^Kế hoạch bài dạy/ }).click();
}

/** Stubs the AI and walks to the written script. */
async function toScript(page: Page, pro: boolean, script = written) {
  const asked: { task: string; data?: typeof data }[] = [];
  await page.route("**/api/lesson", (r) => {
    const body = r.request().postDataJSON();
    asked.push(body);
    const replies: Record<string, object> = {
      analyze: { data },
      script: { activities: script, drafted: [] },
      check: { issues: [{ level: "warn", activityId: "a2", text: "Phần củng cố hơi dài." }] },
      revise: { summary: "Rút gọn lời giảng", activity: { ...body.activity, parts: [{ title: "Củng cố nhanh", bullets: ["Tóm tắt"], teach: ["Ngắn gọn."] }] } },
    };
    return r.fulfill({ json: replies[body.task] });
  });
  await newSession(page);
  if (pro) {
    await page.getByText("Tùy chỉnh nâng cao").click();
    await page.getByRole("button", { name: "Gói nâng cấp" }).click();
  }
  await page.getByRole("button", { name: /Dùng kế hoạch mẫu: Quang hợp/ }).click();
  await page.getByRole("button", { name: "Soạn bài dạy với AI" }).click();
  await expect(page.getByText("Kế hoạch chưa ghi học liệu.")).toBeVisible();
  await expect(page.getByText("5 phút là AI đề xuất")).toBeVisible();
  return asked;
}
const confirmContent = (page: Page) => page.getByRole("button", { name: "Xác nhận, viết kịch bản" }).click();
async function approveAndTeach(page: Page) {
  await expect(page.getByRole("button", { name: "Lên lớp với cô giáo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Duyệt kịch bản" }).click();
  await page.getByRole("button", { name: "Lên lớp với cô giáo" }).click();
}

test("a lesson from a plan: the boxes keep what is typed, and the class asks, hints and marks", async ({ page }) => {
  await toScript(page, true);
  await confirmContent(page);

  // Spaces and new lines survive typing; empty lines go when the box loses focus.
  const boxes = page.locator("form textarea");
  await boxes.first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("\nHai từ mới \n");
  await expect(boxes.first()).toHaveValue("Khái niệm\nHai từ mới \n");
  await boxes.last().click(); // the answer choices
  await expect(boxes.first()).toHaveValue("Khái niệm\nHai từ mới");
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" nhẹ");
  await expect(boxes.last()).toHaveValue("Nitơ\nOxi\nHiđro\nHeli nhẹ");

  await approveAndTeach(page);
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await lesson(page, "setVoice", "__simulated__");
  await lesson(page, "setRate", 2);
  await lesson(page, "setCenterTab", "slides");
  await lesson(page, "startLesson");

  await until(page, `s.phase === "wait"`);
  let s = await state(page);
  expect(s.deck.slides[0].bullets).toEqual(["Khái niệm", "Hai từ mới"]);
  expect(s.feed.filter((f) => f.kind === "check").map((f) => f.text)).toEqual(["Quang hợp thải ra khí gì? A. Nitơ; B. Oxi; C. Hiđro; D. Heli nhẹ"]);

  await lesson(page, "askQuestion", "A");
  await until(page, `s.openCheck?.hinted && !s.answering`);
  s = await state(page);
  const hint = s.feed.filter((f) => f.kind === "answer").at(-1)!.text;
  expect(hint).toContain("khí chúng ta hít vào để thở");
  expect(hint).not.toContain("Oxi");
  expect(hint.split("hít vào để thở").length, "the hint is said once").toBe(2);

  await lesson(page, "askQuestion", "Em chọn B ạ");
  await until(page, `s.feed.filter((f) => f.kind === "answer").length === 2 && !s.answering`);
  s = await state(page);
  const praise = s.feed.filter((f) => f.kind === "answer").at(-1)!.text;
  expect(praise).toContain("Đúng rồi");
  expect(praise).toContain("Nước bị tách ra");
  // The follow-up question stays open for an answer.
  expect(praise).toContain("Ban đêm cây có thải khí đó không?");
  expect(s.openCheck?.text).toBe("Ban đêm cây có thải khí đó không?");
  // The next slide opens with the line that leads to it.
  await lesson(page, "resume");
  await until(page, `s.slideIndex === 1 && s.explanations[1]?.complete`);
  expect((await state(page)).explanations[1].segments[0].text).toBe("Giờ mình ôn lại nhé.");
});

test("a basic-plan lesson: students answer the teacher's question, but can't interrupt with their own", async ({ page }) => {
  await toScript(page, false);
  await confirmContent(page);
  await approveAndTeach(page);
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await lesson(page, "setVoice", "__simulated__");
  await lesson(page, "setRate", 2);
  await lesson(page, "setCenterTab", "slides");
  await lesson(page, "startLesson");
  await until(page, `s.phase === "wait"`);

  await lesson(page, "askQuestion", "Vì sao lá cây có màu xanh?");
  await until(page, `s.feed.some((f) => f.kind === "system" && f.text.startsWith("Gói cơ bản"))`);
  expect((await state(page)).feed.filter((f) => f.kind === "answer")).toHaveLength(0);

  // No hint in this plan: a wrong answer gets the right one straight away.
  await lesson(page, "askQuestion", "câu D");
  await until(page, `s.feed.some((f) => f.kind === "answer") && !s.answering`);
  const s = await state(page);
  expect(s.feed.find((f) => f.kind === "answer")!.text).toContain("Đáp án đúng là B. Oxi");
  expect(s.openCheck).toBeNull();
});

test("a question in the middle of a slide: she waits its time, tells the answer if nobody does, then goes on", async ({ page }) => {
  const [first, last] = structuredClone(written) as any[];
  first.parts[0].teach = ["Chào các em.", "Cây cũng thở. [pause 2]", "[question]", "Bong bóng trên lá rong là khí đó."];
  first.parts[0].question.wait = 3;
  await toScript(page, true, [first, last]);
  await confirmContent(page);
  // The button puts a cue on a line of its own, and the question has only one place.
  const teach = page.locator('[data-field="teach"]');
  await expect(teach).toHaveValue(/thở\. \[pause 2\]\n\[question\]\nBong/);
  await teach.click();
  await page.keyboard.press("Control+Home");
  await page.getByRole("button", { name: "+ Chỗ dừng" }).click();
  await expect(teach).toHaveValue(/^Chào các em\.\n\[pause\]\nCây/);
  await page.getByRole("button", { name: "+ Hỏi ở đây" }).click();
  expect((await teach.inputValue()).match(/\[question\]/g)).toHaveLength(1);
  await teach.fill("Chào các em.\nCây cũng thở. [pause 2]\n[question]\nBong bóng trên lá rong là khí đó.");
  await expect(page.locator('[data-field="wait"]')).toHaveValue("3");

  await approveAndTeach(page);
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  await lesson(page, "setVoice", "__simulated__");
  await lesson(page, "setRate", 2);
  await lesson(page, "setCenterTab", "slides");
  await lesson(page, "startLesson");
  await until(page, `s.narration.holding && s.narration.seg === 1`);
  await until(page, `s.phase === "wait"`);
  let s = await state(page);
  expect(s.waitTotal).toBe(3);
  expect(s.explanations[0].segments.map((x: { text: string }) => x.text).join(" ")).not.toContain("[");
  await until(page, `s.narration.texts.some((t) => t.includes("Đáp án đúng là B. Oxi"))`);
  await until(page, `s.narration.texts[0] === "Bong bóng trên lá rong là khí đó."`);
  s = await state(page);
  expect(s.slideIndex).toBe(0);
  expect(s.openCheck).toBeNull();
});

test("the confirmed content is what the script is written from; edits, AI changes and restores are versions", async ({ page }) => {
  const asked = await toScript(page, true);
  await page.getByLabel("Tên bài").fill("Quang hợp ở lá");
  await page.getByLabel("Phút", { exact: true }).first().fill("7");
  await confirmContent(page);
  await expect(page.getByText("Phần củng cố hơi dài.")).toBeVisible();
  expect(asked.find((a) => a.task === "script")!.data).toMatchObject({ title: "Quang hợp ở lá", activities: [{ minutes: 7 }, { minutes: 40 }] });

  // A slide without anything to say can't be approved.
  const teach = page.locator("form textarea").nth(1);
  await teach.fill("");
  await expect(page.getByRole("button", { name: "Duyệt kịch bản" })).toBeDisabled();
  await teach.fill("Chào cả lớp.");
  await page.getByRole("button", { name: "Lưu kịch bản" }).click();
  await expect(page.getByText("Các phiên bản (2)")).toBeVisible();

  // The AI changes one activity only.
  await page.getByRole("button", { name: /^Củng cố/ }).click();
  await page.getByLabel("Nhờ AI sửa hoạt động này").fill("Giảng ngắn lại");
  await page.getByRole("button", { name: "AI sửa", exact: true }).click();
  await expect(page.getByRole("button", { name: "Củng cố nhanh" })).toBeVisible();
  await page.getByRole("button", { name: "Duyệt kịch bản" }).click();
  await expect(page.getByText("Đã duyệt phiên bản 3")).toBeVisible();

  // Going back to an older version is a new one, to be approved again.
  await page.getByText("Các phiên bản (3)").click();
  await page.getByRole("button", { name: "Khôi phục" }).last().click();
  await expect(page.getByText("Các phiên bản (4)")).toBeVisible();
  await expect(teach).toHaveValue("Chào các em.");
  await expect(page.getByLabel("Câu chuyển ý, cô nói khi slide sau hiện ra")).toHaveValue("Giờ mình ôn lại nhé.");
  await expect(page.getByRole("button", { name: "Duyệt kịch bản" })).toBeEnabled();

  // The lesson is still in its session after a reload ("Đã tạo"), and goes with the session.
  await page.reload();
  await page.getByRole("tab", { name: "Đã tạo" }).click();
  await page.getByRole("button", { name: "Mở", exact: true }).click();
  await expect(page.getByText("Các phiên bản (4)")).toBeVisible();
  await page.getByRole("button", { name: "Soạn bài với FelixAI" }).click();
  page.on("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: /^Xóa phiên/ }).click();
  await expect(page.getByText("Tìm thấy 0 phiên")).toBeVisible();
});

test("without AI, the plan's own headings give a draft that can be approved; an earlier lesson is kept", async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("prep-lessons-moved")) return;
    localStorage.setItem("generated-lesson:last", "cu.lesson");
    localStorage.setItem("generated-lesson:cu.lesson", JSON.stringify({ name: "cu.lesson", title: "Bài cũ", subject: "", grade: "", objectives: ["Một"], tier: "standard", plan: "Kế hoạch cũ", slides: [{ title: "Slide cũ", bullets: [], teach: ["Xin chào."] }], createdAt: 1, by: "ai" }));
  });
  await page.route("**/api/lesson", (r) => r.fulfill({ status: 503, json: { error: "not configured" } }));
  // The earlier lesson gets a session of its own.
  await page.goto("/prep");
  await page.getByRole("button", { name: /^Bài cũ/ }).click();
  await page.getByRole("tab", { name: "Đã tạo" }).click();
  await page.getByRole("button", { name: "Mở", exact: true }).click();
  await expect(page.getByRole("button", { name: "Slide cũ" })).toBeVisible();
  await newSession(page);
  await page.getByRole("button", { name: /Dùng kế hoạch mẫu: Quang hợp/ }).click();
  await page.getByRole("button", { name: "Soạn bài dạy với AI" }).click();
  await expect(page.getByText(/thiếu GEMINI_API_KEY/)).toBeVisible();
  await confirmContent(page);
  await expect(page.getByText(/bản nháp dựng từ các hoạt động/)).toBeVisible();
  await page.getByRole("button", { name: "Duyệt kịch bản" }).click();
  await expect(page.getByRole("button", { name: "Lên lớp với cô giáo" })).toBeEnabled();
});

test("a teacher who already has a script starts from it: no rewriting, straight to the review", async ({ page }) => {
  const asked: string[] = [];
  await page.route("**/api/lesson", (r) => {
    const { task } = r.request().postDataJSON();
    asked.push(task);
    if (task === "check") return r.fulfill({ json: { issues: [] } });
    const said = ["Chào các em! Sáng nay trên lá cây có những giọt sương, các em có thấy không?", "Một câu AI tự thêm vào."];
    return r.fulfill({ json: { data: { ...data, title: "Nước", warnings: [], activities: [data.activities[0]] }, activities: [{ ...activity("a1", "Khởi động", 5, [{ title: "Khởi động", bullets: ["Sương"], teach: said }]) }] } });
  });
  await newSession(page);
  await page.getByRole("button", { name: /^Kịch bản dạy học/ }).click();
  await page.getByRole("button", { name: /Dùng kịch bản mẫu: Vòng/ }).click();
  await page.getByRole("button", { name: "Dựng bài từ kịch bản" }).click();

  // What the AI added and left out is listed until the teacher has seen it.
  await expect(page.getByText("khác bản gốc: “Một câu AI tự thêm vào.”")).toBeVisible();
  await expect(page.getByText(/chưa được đưa vào: “Mặt trời làm nóng nước/)).toBeVisible();
  await page.getByRole("button", { name: "Đã xem" }).click();
  await expect(page.getByText("điểm cần xem từ kịch bản gốc")).toHaveCount(0);

  // The title can change without the script being written again.
  await page.getByRole("button", { name: "Sửa thông tin, mục tiêu" }).click();
  await expect(page.getByText("Các hoạt động")).toHaveCount(0);
  await page.getByLabel("Tên bài").fill("Nước quanh ta");
  await page.getByRole("button", { name: "Lưu thông tin" }).click();
  await expect(page.getByRole("heading", { name: "Nước quanh ta" })).toBeVisible();
  await page.getByRole("button", { name: "Duyệt kịch bản" }).click();
  await page.getByRole("button", { name: "Lên lớp với cô giáo" }).click();
  await page.waitForFunction(() => (window as any).__lesson?.ready, null, { timeout: 60_000 });
  const s = await state(page);
  expect(s.deck.slides.map((x) => x.title)).toEqual(["Khởi động"]);
  expect(asked).toEqual(["import", "check"]);
});

test("an issue leads to its box, which blinks for a moment", async ({ page }) => {
  await page.route("**/api/lesson", (r) => {
    const { task } = r.request().postDataJSON();
    const replies: Record<string, object> = {
      analyze: { data: { ...data, objectives: [...data.objectives, { id: "m2", text: "Tóm tắt và củng cố bài học" }] } },
      script: { activities: written, drafted: [] },
      check: { issues: [{ level: "error", activityId: "a1", part: 0, field: "answer", text: "Đáp án chưa đúng." }] },
    };
    return r.fulfill({ json: replies[task] });
  });
  await newSession(page);
  await page.getByText("Tùy chỉnh nâng cao").click();
  await page.getByRole("button", { name: "Gói nâng cấp" }).click();
  await page.getByRole("button", { name: /Dùng kế hoạch mẫu: Quang hợp/ }).click();
  await page.getByRole("button", { name: "Soạn bài dạy với AI" }).click();
  await confirmContent(page);

  const blinking = (el: Element) => el.getAnimations().length;
  // The objective nobody teaches: the closest activity opens, with that objective's box ready to tick.
  await page.getByRole("button", { name: /Đến chỗ cần sửa: Chưa hoạt động nào.*Tóm tắt/ }).click();
  await expect(page.getByText("Hoạt động: Củng cố")).toBeVisible();
  const goal = page.locator('[data-field="objective-m2"]');
  await expect(goal).toBeInViewport();
  expect(await goal.evaluate(blinking)).toBe(1);
  await expect(goal.getByRole("checkbox")).toBeFocused();
  await expect.poll(() => goal.evaluate(blinking), { timeout: 4000 }).toBe(0);
  await goal.getByRole("checkbox").check();
  await expect(page.getByText(/Chưa hoạt động nào/)).toHaveCount(0);

  // What the AI found, in the other activity's slide.
  await page.getByRole("button", { name: /Đến chỗ cần sửa: Đáp án chưa đúng/ }).click();
  const answer = page.locator('[data-field="answer"]');
  await expect(answer).toBeFocused();
  await expect(answer).toHaveValue("Oxi");
  expect(await answer.evaluate(blinking)).toBe(1);
});

test("a session's approved script goes to the class and its questions to the cat", async ({ page }) => {
  await toScript(page, false);
  await confirmContent(page);
  await page.getByRole("button", { name: "Duyệt kịch bản" }).click();
  await page.getByRole("tab", { name: "Loại học liệu" }).click();
  await page.getByRole("button", { name: /Luyện tập với mèo/ }).click();
  await expect(page.getByText("Quang hợp thải ra khí gì?")).toBeVisible();
  await page.getByRole("tab", { name: "Đã tạo" }).click();
  await expect(page.getByText(/^Luyện tập với mèo: /)).toBeVisible();
  await page.getByRole("tab", { name: "Kết quả" }).click();
  await page.getByRole("link", { name: "Mở gói cơ bản" }).click();
  await expect(page).toHaveURL(/\/practice\?plan=standard&set=/);
  await expect(page.getByText(/bài thầy cô giao/)).toBeVisible();
});

test("the cat practises an exercise picked from the library: FelixAI's, the originals, or the teacher's own", async ({ page }) => {
  await page.goto("/practice?plan=standard");
  await page.getByRole("button", { name: "Chọn từ kho bài tập" }).click();
  const library = page.getByRole("dialog", { name: "Kho bài tập" });
  await library.getByRole("button", { name: /^FelixAI soạn/ }).click();
  await expect(library.getByText(/Chưa kết nối kho felixai.vn/)).toBeVisible();
  await library.getByRole("button", { name: /^Học liệu gốc/ }).click();
  await library.getByRole("listitem").filter({ hasText: "Numbers from 0 to 5" }).getByRole("button", { name: "Luyện tập" }).click();
  await expect(library).toHaveCount(0);
  await expect(page.getByText(/Mình ôn bài “Smart Math 1/)).toBeVisible();
  await page.getByRole("button", { name: "Bắt đầu luyện tập" }).click();
  await expect(page.getByText("Số 0 trong tiếng Anh là gì?").first()).toBeVisible();
});
