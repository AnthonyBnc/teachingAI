// Gemini's ready-made voices, used for lessons in English. The API has no list to load, so the names are kept here.

export const GEMINI_VOICES: { name: string; style: string; gender: "Nữ" | "Nam" }[] = [
  { name: "Sulafat", style: "ấm áp", gender: "Nữ" },
  { name: "Vindemiatrix", style: "dịu dàng", gender: "Nữ" },
  { name: "Achernar", style: "mềm mại", gender: "Nữ" },
  { name: "Erinome", style: "rõ ràng", gender: "Nữ" },
  { name: "Despina", style: "êm", gender: "Nữ" },
  { name: "Aoede", style: "nhẹ nhàng", gender: "Nữ" },
  { name: "Callirrhoe", style: "thoải mái", gender: "Nữ" },
  { name: "Leda", style: "trẻ trung", gender: "Nữ" },
  { name: "Zephyr", style: "tươi sáng", gender: "Nữ" },
  { name: "Autonoe", style: "tươi sáng", gender: "Nữ" },
  { name: "Laomedeia", style: "vui tươi", gender: "Nữ" },
  { name: "Kore", style: "chắc chắn", gender: "Nữ" },
  { name: "Pulcherrima", style: "dứt khoát", gender: "Nữ" },
  { name: "Gacrux", style: "chín chắn", gender: "Nữ" },
  { name: "Achird", style: "thân thiện", gender: "Nam" },
  { name: "Charon", style: "truyền đạt", gender: "Nam" },
  { name: "Rasalgethi", style: "truyền đạt", gender: "Nam" },
  { name: "Sadaltager", style: "hiểu biết", gender: "Nam" },
  { name: "Iapetus", style: "rõ ràng", gender: "Nam" },
  { name: "Schedar", style: "đều đặn", gender: "Nam" },
  { name: "Algieba", style: "êm", gender: "Nam" },
  { name: "Umbriel", style: "thoải mái", gender: "Nam" },
  { name: "Zubenelgenubi", style: "gần gũi", gender: "Nam" },
  { name: "Puck", style: "vui tươi", gender: "Nam" },
  { name: "Sadachbia", style: "sôi nổi", gender: "Nam" },
  { name: "Fenrir", style: "hào hứng", gender: "Nam" },
  { name: "Orus", style: "chắc chắn", gender: "Nam" },
  { name: "Alnilam", style: "chắc chắn", gender: "Nam" },
  { name: "Enceladus", style: "thì thầm", gender: "Nam" },
  { name: "Algenib", style: "trầm khàn", gender: "Nam" },
];

/** How a Gemini voice is written in a lesson's record, next to TTSForFree's tokens. */
const PREFIX = "gemini:";
export const geminiVoice = (name: string) => PREFIX + name;
export const isGeminiVoice = (voice: string) => voice.startsWith(PREFIX);
export const geminiName = (voice: string) => voice.slice(PREFIX.length);
export const DEFAULT_VOICE = geminiVoice(GEMINI_VOICES[0].name);

/** Letters only Vietnamese uses: the voices are English and would misread the text. */
export const looksVietnamese = (text: string) => (text.match(/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi)?.length ?? 0) > text.length * 0.05;

export const SAMPLE = "Hello everyone! Today we are going to explore a new lesson together.";

/** Longest text read in one go: about five minutes. Long readings drift away from the chosen voice. */
export const MAX_CHARS = 4000;
