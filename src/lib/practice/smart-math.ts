// An original exercise from Smart Math 1, Unit 1 "Numbers from 0 to 10", Lesson 1 "Numbers from 0
// to 5" (pages 6-9): number words zero to five, counting objects, and the cars in "Explore and Grow".
import type { PracticeQuestion } from "./bank";

export const SMART_MATH_1_U1L1_CONTEXT = `Smart Math 1 - Unit 1: Numbers from 0 to 10 - Lesson 1: Numbers from 0 to 5.
Số và chữ tiếng Anh: 0 zero (không), 1 one (một), 2 two (hai), 3 three (ba), 4 four (bốn), 5 five (năm).
Mẫu câu: "What number is it?" - "It's number ...". "There are ...".
Bài tập: nối chữ với số; khoanh đúng số con vật trong mỗi hàng (One, Five, Two, Four); nối tranh với số và chữ: 3 chai nước cam, 1 cái ba lô, 4 quyển sách, 5 cây kẹo mút.
Explore and Grow: đếm ô tô theo màu - 2 xe đỏ, 1 xe vàng, 4 xe hồng, 1 xe tím (và 2 xe xám).
Apply: lập bảng dự báo thời tiết cho 7 ngày bằng 5 nhãn nắng, 5 nhãn mưa, 5 nhãn gió, rồi đếm số nhãn mỗi loại.`;

export const SMART_MATH_1_U1L1: PracticeQuestion[] = [
  { id: "sm1", prompt: "Số 0 trong tiếng Anh là gì?", options: ["zero", "one", "two", "three"], answer: "zero", explain: "0 đọc là zero (không)." },
  { id: "sm2", prompt: "\"three\" là số mấy?", options: ["2", "3", "4", "5"], answer: "3", explain: "three là số 3 (ba)." },
  { id: "sm3", prompt: "Số 5 đọc bằng tiếng Anh là gì?", options: ["four", "two", "five", "one"], answer: "five", explain: "5 đọc là five (năm)." },
  { id: "sm4", prompt: "\"hai\" trong tiếng Anh là gì?", options: ["one", "two", "three", "zero"], answer: "two", explain: "hai là two, số 2." },
  { id: "sm5", prompt: "\"four\" là số mấy?", options: ["4", "1", "5", "3"], answer: "4", explain: "four là số 4 (bốn)." },
  { id: "sm6", prompt: "Trong tranh có 3 chai nước cam. Chọn chữ đúng với số 3.", options: ["one", "four", "three", "five"], answer: "three", explain: "3 chai nước cam: three." },
  { id: "sm7", prompt: "Có 5 cây kẹo mút. Chọn chữ đúng.", options: ["five", "four", "two", "zero"], answer: "five", explain: "5 cây kẹo mút: five." },
  { id: "sm8", prompt: "Có 1 cái ba lô. Số nào đúng?", options: ["4", "3", "1", "5"], answer: "1", explain: "1 cái ba lô: one, số 1." },
  { id: "sm9", prompt: "Ở phần Explore and Grow có bao nhiêu xe ô tô màu hồng?", options: ["2", "3", "4", "5"], answer: "4", explain: "Hàng trên có 3 xe hồng, hàng dưới có 1 xe hồng: tất cả 4 xe, four." },
  { id: "sm10", prompt: "Có bao nhiêu xe ô tô màu vàng? Trả lời bằng tiếng Anh.", options: ["one", "two", "zero", "three"], answer: "one", explain: "Chỉ có 1 xe vàng: one." },
];
