// Status texts the orchestrator shows in the UI (activity line, preparation steps, interaction
// feed), in the interface language. What the instructor SAYS lives in ai/phrases.ts instead,
// in the teaching language.
import type { Difficulty, UiLanguage } from "@/lib/types";

const LEVEL_VI: Record<Difficulty, string> = { beginner: "cơ bản", intermediate: "trung bình", advanced: "nâng cao" };

const en = {
  waitingMaterials: "Waiting for lesson materials",
  ready: "Ready",
  readyToTeach: "Ready to teach. Press Start Lesson.",
  readyToChat: "Ready to chat",
  preparing: (n: number) => `Preparing slide ${n}`,
  explaining: (n: number) => `Explaining slide ${n}`,
  waitingResponses: "Waiting for student responses",
  deciding: "Deciding what to do next",
  complete: "Lesson complete",
  prepAnalyse: "Analysing slide",
  prepRetrieve: "Retrieving textbook passages",
  prepGenerate: "Generating explanation",
  slideSummary: (title: string, n: number, notes: boolean) => `"${title}" with ${n} points${notes ? " and speaker notes" : ""}`,
  searchingIndex: "Searching the textbook index",
  passagesFrom: (count: number, pages: number[]) => `${count} passages from page${pages.length > 1 ? "s" : ""} ${pages.join(", ")}`,
  noPassages: "No matching passages; slide content only",
  reusing: "Reusing the explanation generated earlier",
  teacherScript: "Using the script written in Lesson prep",
  preparedAhead: "Prepared while the previous slide was playing",
  finishingAhead: "Finishing the explanation started during the previous slide",
  rewritingFor: (what: string) => `Rewriting for ${what}`,
  streaming: "Streaming",
  segmentsDone: (n: number, ahead: boolean) => `${n} teaching segments${ahead ? ", prepared in advance" : ""}`,
  level: (d: Difficulty) => `${d} level`,
  langAtLevel: (lang: string, level: string) => `${lang} at ${level}`,
  currentSettings: "the current settings",
  recapUnsure: (n: number) => `Student responses on slide ${n} suggest some uncertainty, so the instructor is adding a recap before moving on.`,
  recapBeginner: (n: number) => `Beginner level: adding a short recap of slide ${n}.`,
  recapping: "Recapping before moving on",
  movedOnAnswered: (n: number) => `Questions on slide ${n} have been answered, so the lesson moves on to slide ${n + 1}.`,
  movedOnNone: (n: number) => `No open questions on slide ${n}, so the lesson moves on to slide ${n + 1}.`,
  closingLesson: "Closing the lesson",
  lessonComplete: "Lesson complete. All slides covered.",
  somethingWrong: (msg: string) => `Something went wrong: ${msg}`,
  settingsChanged: (n: number) => `The teaching settings changed since slide ${n} was explained, so the instructor is explaining it again with the new settings.`,
  repeatingFromStart: "Repeating the explanation from the beginning",
  repeatingSlide: "Repeating the explanation for this slide",
  searchingMore: "Searching the textbook for more detail",
  explainingFurther: "Explaining further using the textbook",
  needMaterials: "The instructor can answer once the learning materials have finished processing.",
  lookingUp: "Student question received. Looking it up",
  checkingAnswer: "Checking the student's answer",
  givingFeedback: "Giving feedback on the student's answer",
  answering: "Answering the student's question",
  thinking: "Thinking about your question",
  replying: "Replying",
  waitingFollowUp: "Waiting for follow-up questions before resuming",
  readyForMore: "Ready for more questions",
  noRecognition: "This browser can't recognise speech. Use Chrome, Edge or Safari, or type the question.",
  listening: "Listening to a student's question",
  switchedGemini: (label: string) => `Coordinator switched the instructor to ${label}. Applies from the next response.`,
  switchedSimulated: "Coordinator switched to the simulated instructor (no LLM). Applies from the next response.",
  piperVoiceName: (name: string): string => `NghiTTS · ${name}`,
  recordedVoice: "Recorded for this lesson",
  recordingFailed: (reason: string): string => `The voice recorded for this slide can't be played (${reason}). Another voice reads it.`,
  cloudFailed: (reason: string): string => `The AI voice can't be used right now (${reason}), so the browser's voice reads instead.`,
  ttsFailed: (reason: string) => `The VieNeu voice server is not answering (${reason}). Continuing with the browser voice.`,
  geminiUnusable: (reason: string) =>
    `Gemini can't be used (${reason}). The simulated instructor handled this response and will continue the lesson. Fix the server configuration and reload, or re-select Gemini in the header to retry.`,
  geminiMidStream: (_reason: string): string => "Gemini stopped mid-answer, so this answer may be incomplete.",
  /** Short, non-technical notes for a failed Gemini response (the full reason is kept in the header). */
  geminiUnavailable: (reason: string): string => {
    switch (aiFailureKind(reason)) {
      case "busy":
        return "Gemini is overloaded right now, so the simulated instructor answered for now.";
      case "slow":
        return "Gemini took too long to answer, so the simulated instructor answered for now.";
      case "quota":
        return "Gemini's usage limit was reached, so the simulated instructor answered for now.";
      case "empty":
        return "Gemini returned an empty reply, so the simulated instructor answered for now.";
      default:
        return "Gemini couldn't answer this time, so the simulated instructor answered for now.";
    }
  },
  choosePdf: "Please choose a PDF file.",
  choosePptx: "Please choose a .pptx file.",
  openingDocument: "Opening document",
  processingMaterials: "Processing lesson materials",
  extractingPage: (done: number, total: number) => `Extracting text from page ${done} of ${total}`,
  noSelectableText: "No selectable text found. Scanned PDFs need OCR, which this demo does not include.",
  chunking: "Chunking pages into passages",
  buildingIndex: "Building keyword index",
  passagesIndexed: (n: number) => `${n} passages indexed`,
  cantReadPdf: (msg: string) => `Could not read this PDF${msg ? ` (${msg})` : ""}`,
  readingDeck: "Reading presentation",
  extractingSlides: "Extracting slide text and speaker notes",
  parsedSlide: (done: number, total: number) => `Parsed slide ${done} of ${total}`,
  deckSummary: (n: number, notes: number) => `${n} slides, ${notes} with speaker notes`,
  cantReadDeck: "Could not read this presentation.",
  noDeckOutline: (n: number) => `No slides: ${n} topics taken from the textbook`,
  deckRemoved: "Slides removed. The teacher teaches from the textbook and writes on the chalkboard.",
  lessonStarted: (n: number) => `Lesson started by coordinator on slide ${n}.`,
  pausedByCoordinator: "Paused by coordinator. Narration position saved.",
  resumingLesson: "Resuming the lesson where we left off",
  lessonStopped: "Lesson stopped. Press Start Lesson to continue from this slide.",
  lessonStoppedFeed: "Lesson stopped by coordinator.",
  movedTo: (n: number) => `Coordinator moved the lesson to slide ${n}.`,
  slideSelected: (n: number) => `Slide ${n} selected. Press Start Lesson to teach from here.`,
  languageSet: (label: string) => `Teaching language set to ${label}.`,
  appliesNext: "Applies from the next explanation.",
  appliesNextRevisit: "Applies from the next explanation; slides already explained are explained again when revisited or repeated.",
  simulatedLanguage: " In simulated mode only the instructor's own phrasing is translated; slide and textbook text stay in their original language.",
  modelLanguage: (model: string, label: string) => ` ${model} teaches fully in ${label}.`,
  noMatchingVoice: " No matching browser voice was found, so the current voice is kept.",
  difficultySet: (d: Difficulty) => `Difficulty set to ${d}.`,
  noFurtherQuestions: "No further questions, so the instructor resumed the lesson.",
  demoStarted: "Guided demo started. The student in this demo is scripted; the instructor's responses are generated live.",
  demoStarting: "Starting the lesson on slide 4",
  demoTyping: "A student is typing a question",
  demoPausing: "Instructor pauses the lesson to answer",
  planStandard: "Standard plan: chat with the AI study cat.",
  planPro: "Pro plan: the AI teacher teaches in the 3D classroom.",
};

export type Messages = typeof en;

const vi: Messages = {
  waitingMaterials: "Đang chờ học liệu",
  ready: "Sẵn sàng",
  readyToTeach: "Sẵn sàng giảng. Nhấn Bắt đầu bài học.",
  readyToChat: "Sẵn sàng trò chuyện",
  preparing: (n) => `Đang chuẩn bị slide ${n}`,
  explaining: (n) => `Đang giảng slide ${n}`,
  waitingResponses: "Đang chờ học sinh trả lời",
  deciding: "Đang quyết định bước tiếp theo",
  complete: "Đã xong bài học",
  prepAnalyse: "Phân tích slide",
  prepRetrieve: "Tìm đoạn trong sách",
  prepGenerate: "Soạn lời giảng",
  slideSummary: (title, n, notes) => `"${title}": ${n} ý${notes ? ", có ghi chú" : ""}`,
  searchingIndex: "Đang tìm trong chỉ mục sách",
  passagesFrom: (count, pages) => `${count} đoạn từ trang ${pages.join(", ")}`,
  noPassages: "Không có đoạn phù hợp; chỉ dùng nội dung slide",
  reusing: "Dùng lại lời giảng đã soạn",
  teacherScript: "Dùng lời giảng thầy cô soạn trong Soạn bài",
  preparedAhead: "Đã soạn sẵn trong lúc giảng slide trước",
  finishingAhead: "Đang soạn nốt phần bắt đầu từ slide trước",
  rewritingFor: (what) => `Soạn lại cho ${what}`,
  streaming: "Đang soạn",
  segmentsDone: (n, ahead) => `${n} đoạn giảng${ahead ? ", soạn trước" : ""}`,
  level: (d) => `trình độ ${LEVEL_VI[d]}`,
  langAtLevel: (lang, level) => `${lang}, ${level}`,
  currentSettings: "cài đặt hiện tại",
  recapUnsure: (n) => `Câu trả lời của học sinh ở slide ${n} cho thấy các em còn chưa chắc, nên giáo viên tóm tắt lại trước khi chuyển slide.`,
  recapBeginner: (n) => `Trình độ cơ bản: tóm tắt ngắn slide ${n}.`,
  recapping: "Tóm tắt trước khi chuyển slide",
  movedOnAnswered: (n) => `Các câu hỏi ở slide ${n} đã được trả lời, nên bài học chuyển sang slide ${n + 1}.`,
  movedOnNone: (n) => `Không còn câu hỏi ở slide ${n}, nên bài học chuyển sang slide ${n + 1}.`,
  closingLesson: "Đang kết thúc bài học",
  lessonComplete: "Đã xong bài học. Đã giảng hết các slide.",
  somethingWrong: (msg) => `Có lỗi xảy ra: ${msg}`,
  settingsChanged: (n) => `Cài đặt giảng dạy đã thay đổi kể từ khi giảng slide ${n}, nên giáo viên giảng lại theo cài đặt mới.`,
  repeatingFromStart: "Giảng lại từ đầu",
  repeatingSlide: "Giảng lại slide này",
  searchingMore: "Đang tìm thêm chi tiết trong sách",
  explainingFurther: "Đang giảng sâu hơn theo sách",
  needMaterials: "Giáo viên có thể trả lời khi học liệu đã xử lý xong.",
  lookingUp: "Đã nhận câu hỏi. Đang tra cứu",
  checkingAnswer: "Đang kiểm tra câu trả lời",
  givingFeedback: "Đang nhận xét câu trả lời",
  answering: "Đang trả lời câu hỏi",
  thinking: "Đang suy nghĩ",
  replying: "Đang trả lời",
  waitingFollowUp: "Chờ câu hỏi tiếp trước khi giảng tiếp",
  readyForMore: "Sẵn sàng nhận câu hỏi",
  noRecognition: "Trình duyệt này không nhận dạng được giọng nói. Hãy dùng Chrome, Edge hoặc Safari, hoặc gõ câu hỏi.",
  listening: "Đang nghe câu hỏi",
  switchedGemini: (label) => `Điều phối viên đã chuyển giáo viên sang ${label}. Áp dụng từ câu trả lời tiếp theo.`,
  switchedSimulated: "Điều phối viên đã chuyển sang giáo viên mô phỏng (không dùng LLM). Áp dụng từ câu trả lời tiếp theo.",
  piperVoiceName: (name) => `NghiTTS · ${name}`,
  recordedVoice: "Giọng đã tạo cho bài này",
  recordingFailed: (reason) => `Không phát được giọng đã tạo cho slide này (${reason}). Giọng khác sẽ đọc thay.`,
  cloudFailed: (reason) => `Giọng AI tạm không dùng được (${reason}), giọng trình duyệt sẽ đọc thay.`,
  ttsFailed: (reason: string) => `Máy chủ giọng VieNeu không phản hồi (${reason}). Tiếp tục bằng giọng trình duyệt.`,
  geminiUnusable: (reason) => `Không dùng được Gemini (${reason}). Giáo viên mô phỏng đã trả lời thay và sẽ tiếp tục bài học. Sửa cấu hình máy chủ rồi tải lại trang, hoặc chọn lại Gemini để thử lại.`,
  geminiMidStream: () => "Gemini dừng giữa chừng, câu trả lời này có thể chưa đầy đủ.",
  geminiUnavailable: (reason) => {
    switch (aiFailureKind(reason)) {
      case "busy":
        return "Gemini đang quá tải, giáo viên mô phỏng trả lời tạm.";
      case "slow":
        return "Gemini phản hồi quá chậm, giáo viên mô phỏng trả lời tạm.";
      case "quota":
        return "Gemini đã hết lượt dùng, giáo viên mô phỏng trả lời tạm.";
      case "empty":
        return "Gemini trả về câu trả lời rỗng, giáo viên mô phỏng trả lời tạm.";
      default:
        return "Gemini chưa trả lời được, giáo viên mô phỏng trả lời tạm.";
    }
  },
  choosePdf: "Vui lòng chọn tệp PDF.",
  choosePptx: "Vui lòng chọn tệp .pptx.",
  openingDocument: "Đang mở tài liệu",
  processingMaterials: "Đang xử lý học liệu",
  extractingPage: (done, total) => `Đang trích chữ trang ${done}/${total}`,
  noSelectableText: "Không tìm thấy chữ trong PDF. PDF scan cần OCR, bản demo này chưa hỗ trợ.",
  chunking: "Đang chia trang thành các đoạn",
  buildingIndex: "Đang tạo chỉ mục từ khóa",
  passagesIndexed: (n) => `Đã lập chỉ mục ${n} đoạn`,
  cantReadPdf: (msg) => `Không đọc được PDF này${msg ? ` (${msg})` : ""}`,
  readingDeck: "Đang đọc bài trình chiếu",
  extractingSlides: "Đang trích nội dung slide và ghi chú",
  parsedSlide: (done, total) => `Đã đọc slide ${done}/${total}`,
  deckSummary: (n, notes) => `${n} slide, ${notes} có ghi chú`,
  cantReadDeck: "Không đọc được bài trình chiếu này.",
  noDeckOutline: (n) => `Không có slide: ${n} chủ đề lấy từ sách`,
  deckRemoved: "Đã bỏ slide. Giáo viên giảng theo sách và viết lên bảng đen.",
  lessonStarted: (n) => `Điều phối viên bắt đầu bài học từ slide ${n}.`,
  pausedByCoordinator: "Điều phối viên đã tạm dừng. Đã lưu vị trí đang đọc.",
  resumingLesson: "Tiếp tục bài học từ chỗ đã dừng",
  lessonStopped: "Đã dừng bài học. Nhấn Bắt đầu bài học để tiếp tục từ slide này.",
  lessonStoppedFeed: "Điều phối viên đã dừng bài học.",
  movedTo: (n) => `Điều phối viên chuyển bài học sang slide ${n}.`,
  slideSelected: (n) => `Đã chọn slide ${n}. Nhấn Bắt đầu bài học để giảng từ đây.`,
  languageSet: (label) => `Ngôn ngữ giảng: ${label}.`,
  appliesNext: "Áp dụng từ lời giảng tiếp theo.",
  appliesNextRevisit: "Áp dụng từ lời giảng tiếp theo; các slide đã giảng sẽ được giảng lại khi quay lại hoặc nhấn Giảng lại.",
  simulatedLanguage: " Ở chế độ mô phỏng, chỉ lời dẫn của giáo viên được dịch; nội dung slide và sách giữ nguyên ngôn ngữ gốc.",
  modelLanguage: (model, label) => ` ${model} giảng hoàn toàn bằng ${label}.`,
  noMatchingVoice: " Không tìm thấy giọng đọc phù hợp trong trình duyệt, nên giữ giọng hiện tại.",
  difficultySet: (d) => `Trình độ: ${LEVEL_VI[d]}.`,
  noFurtherQuestions: "Không còn câu hỏi, giáo viên tiếp tục bài học.",
  demoStarted: "Bắt đầu demo có hướng dẫn. Học sinh trong demo là kịch bản; câu trả lời của giáo viên được tạo trực tiếp.",
  demoStarting: "Bắt đầu bài học từ slide 4",
  demoTyping: "Một học sinh đang gõ câu hỏi",
  demoPausing: "Giáo viên tạm dừng để trả lời",
  planStandard: "Gói Standard: trò chuyện với mèo AI.",
  planPro: "Gói Pro: giáo viên AI giảng bài trong lớp học 3D.",
};

export const MESSAGES: Record<UiLanguage, Messages> = { en, vi };

/** What kind of problem a Gemini failure reason describes (the server's messages are in English). */
export function aiFailureKind(reason: string): "busy" | "slow" | "quota" | "empty" | "other" {
  if (/empty reply/i.test(reason)) return "empty";
  if (/didn't start answering|took too long|stopped sending|timed? ?out|stalled/i.test(reason)) return "slow";
  if (/overloaded|high demand|unavailable|\b503\b/i.test(reason)) return "busy";
  if (/rate limit|quota|\b429\b|exhausted/i.test(reason)) return "quota";
  return "other";
}
