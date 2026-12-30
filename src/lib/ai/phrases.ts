// Instructor phrasing used by the simulated model. In simulated mode only the instructor's own
// framing is translated; slide and textbook content stays in the language of the source files.
// A connected LLM would translate everything.
import type { Language } from "@/lib/types";
import { lowerFirst } from "@/lib/utils";

type Dict = {
  welcome: (title: string, subtitle: string, book: string) => string;
  transition: (prev: string, title: string) => string;
  transitionQ: (title: string) => string;
  begin: (title: string) => string;
  ordinals: string[];
  nounLead: (ord: string, x: string) => string;
  agenda: (items: string[]) => string;
  textbookSays: (page: number) => string;
  slideNoteWarn: string;
  slideNoteImportant: string;
  slideNoteLink: string;
  example: string;
  examplePage: (page: number) => string;
  checkIntro: string;
  checkFallback: (statement: string) => string;
  summaryIntro: string;
  recap: (title: string) => string;
  closing: (title: string) => string;
  noFurther: string;
  furtherIntro: string;
  goodQuestion: string[];
  fromSlide: (n: number, text: string) => string;
  fromSlidePoint: (n: number, title: string, point: string) => string;
  notCovered: string;
  notCoveredSlide: (title: string) => string;
  resumeOffer: string;
  /** Said in turn, so the same words don't come back each time (see vary). */
  answerGood: string[];
  answerPartial: string;
  answerMiss: string[];
  /** Nobody answered the teacher's own question. */
  noAnswer: string[];
  answerNoRef: string;
  /** Check questions the teacher wrote: the hint after a wrong answer, then the right answer. */
  hint: (h: string) => string;
  tryAgain: string;
  correctAnswer: (a: string) => string;
  moving: (n: number) => string;
  noAnswersYet: string;
  /** Spoken when no answer could be produced. */
  sorry: string;
  /** Chat mode (Standard plan): small talk the companion handles without the textbook. */
  chatGreeting: (book: string) => string;
  chatThanks: string;
  chatWhoAmI: (book: string) => string;
  chatNotCovered: string;
  /** Lines the companion says when tapped. */
  pokes: string[];
  /** Said when the companion wakes up after dozing off. */
  wake: string;
  /** The study cat's own wording in chat (it talks as a friend, "mình/bạn", not as the teacher). */
  buddy: Buddy;
};

type Buddy = {
  goodQuestion: string[];
  answerGood: string;
  answerPartial: string;
  answerMiss: string;
  answerNoRef: string;
  sorry: string;
  /** "Summarize": what was just discussed, or the lesson when nothing was discussed yet. */
  summaryIntro: string;
  lessonSummaryIntro: string;
  points: string[];
  /** "Give an example". */
  exampleIntro: (page: number) => string;
  noExample: (page: number) => string;
  noExampleAtAll: string;
  /** "Explain simpler". */
  simplerIntro: string;
  remember: string;
  /** Joins a glossary term and its meaning ("Chlorophyll" + "is" + "the green pigment..."). */
  isWord: string;
  /** "Quiz me". */
  quizIntro: string;
  quizAgain: string;
  quizFallback: (point: string) => string;
  quizWhatIs: (term: string) => string;
  quizHint: string;
};

const en: Dict = {
  welcome: (t, s, b) => `Welcome, everyone. I'm your AI instructor for today's lesson on ${t}${s ? `: ${s.toLowerCase()}` : ""}. I'll teach from the slides and use our textbook, ${b}, to fill in the details.`,
  transition: (p, t) => `We've just covered ${p}. Let's build on that and look at ${t}.`,
  transitionQ: (t) => `Now let's answer the question: ${t}`,
  begin: (t) => `Let's begin with ${t}.`,
  ordinals: ["First,", "Next,", "Then,", "Also,", "Finally,"],
  nounLead: (o, x) => `${o} let's consider ${lowerFirst(x)}.`,
  agenda: (items) => `Here's our plan: ${items.join(", ")}.`,
  textbookSays: (p) => `The textbook explains this on page ${p}:`,
  slideNoteWarn: "One thing to watch out for:",
  slideNoteImportant: "It's important to understand that",
  slideNoteLink: "Notice the link between",
  example: "Here's an example to make this concrete.",
  examplePage: (p) => `The textbook gives this one on page ${p}:`,
  checkIntro: "Let's check your understanding.",
  checkFallback: (b) => `Can anyone explain, in your own words, how ${b.replace(/[.]$/, "")}?`,
  summaryIntro: "Let's wrap up with a summary of what we've learned.",
  recap: (t) => `Before we move on, a quick recap of ${t.toLowerCase()}:`,
  closing: (t) => `That brings us to the end of today's lesson on ${t.toLowerCase()}. Try the review questions at the end of the chapter, and well done, everyone.`,
  noFurther: "Our textbook doesn't go into more detail on this slide than what we've already covered, so I'll leave it there rather than add unsupported claims.",
  furtherIntro: "Let me go a little deeper on this.",
  goodQuestion: ["Good question.", "Great question.", "That's a useful question."],
  fromSlide: (n, t) => `On slide ${n} we saw that ${t}`,
  fromSlidePoint: (n, title, pt) => `This connects to slide ${n}, ${title}, where we covered ${pt}`,
  notCovered: "That goes beyond what our textbook and slides cover, so I can't give you a sourced answer. It's a good one to look up or discuss with your coordinator.",
  notCoveredSlide: (t) => `What I can say is how it relates to our current slide, ${t}.`,
  resumeOffer: "Shall we continue with the lesson?",
  answerGood: ["That's right. Well done.", "Yes, you've got it.", "Correct.", "Right, that's the one.", "Yes, good thinking."],
  answerPartial: "You're on the right track. Let me complete the picture.",
  answerMiss: ["Not quite. Let's look at it again.", "Close, but not that one.", "Hmm, not this time.", "I can see why you'd say that, but no."],
  noAnswer: ["Let's work it out together.", "That one takes some thought.", "OK, here it is."],
  answerNoRef: "Thanks for your answer.",
  hint: (h) => `Here's a hint: ${h}`,
  tryAgain: "Have another try.",
  correctAnswer: (a) => `The answer is ${a}.`,
  moving: (n) => `Moving on to slide ${n}.`,
  noAnswersYet: "No responses yet, so let's keep going.",
  sorry: "Sorry, I couldn't put an answer together just now. Could you ask that again?",
  buddy: {
    goodQuestion: ["Good question!", "Ooh, nice one.", "Great question!"],
    answerGood: "Yes, that's right! Nice work!",
    answerPartial: "You're on the right track! Here's the full picture.",
    answerMiss: "Not quite, but that's okay. Let's look at it together.",
    answerNoRef: "Thanks for your answer!",
    sorry: "Sorry, I couldn't answer that just now. Could you ask me again?",
    summaryIntro: "Here's a quick summary of what we just talked about.",
    lessonSummaryIntro: "Here are the main ideas of the lesson.",
    points: ["First:", "Second:", "Third:"],
    exampleIntro: (p) => `Here's an example from page ${p} of the textbook:`,
    noExample: (p) => `The textbook doesn't give an example for this exact point, but here's something related from page ${p}:`,
    noExampleAtAll: "The textbook doesn't give an example for this, and I don't want to make one up.",
    simplerIntro: "Let me put it more simply.",
    remember: "The key word to remember:",
    isWord: "is",
    quizIntro: "Quiz time!",
    quizAgain: "Let's see if you remember:",
    quizWhatIs: (t) => `What is ${t}?`,
    quizFallback: (b) => `Can you explain in your own words: ${b.replace(/[.?]$/, "")}?`,
    quizHint: "Type your answer and I'll check it against the textbook.",
  },
  chatGreeting: (b) => `Hi! I'm your AI study buddy. Ask me anything about ${b}, and I'll explain it from the textbook.`,
  chatThanks: "You're welcome! Ask me anything else whenever you like.",
  chatWhoAmI: (b) => `I'm an AI study cat. I've read ${b} cover to cover, so I can explain ideas, quiz you, or help with review questions.`,
  chatNotCovered: "Hmm, that isn't in our textbook, so I'd rather not guess. Try asking me about something from the lesson!",
  pokes: ["Hey, that tickles!", "Hehe! Do you have a question for me?", "I'm awake, I'm awake!", "Careful, my glasses!", "Ready when you are!"],
  wake: "Oh! I must have dozed off. What would you like to learn?",
};

const es: Dict = {
  ...en,
  welcome: (t, s, b) => `Bienvenidos a todos. Soy su instructor de IA para la lección de hoy sobre ${t}${s ? `: ${s.toLowerCase()}` : ""}. Enseñaré con las diapositivas y usaré nuestro libro de texto, ${b}, para los detalles.`,
  transition: (p, t) => `Acabamos de ver ${p}. Ahora veamos ${t}.`,
  transitionQ: (t) => `Ahora respondamos a la pregunta: ${t}`,
  begin: (t) => `Empecemos con ${t}.`,
  ordinals: ["Primero,", "Después,", "Luego,", "Además,", "Por último,"],
  nounLead: (o, x) => `${o} consideremos: ${lowerFirst(x)}.`,
  agenda: (items) => `Este es nuestro plan: ${items.join(", ")}.`,
  textbookSays: (p) => `El libro de texto lo explica en la página ${p}:`,
  slideNoteWarn: "Algo a tener en cuenta:",
  slideNoteImportant: "Es importante entender que",
  slideNoteLink: "Observen la relación entre",
  example: "Veamos un ejemplo concreto.",
  examplePage: (p) => `El libro de texto da este en la página ${p}:`,
  checkIntro: "Comprobemos lo que han entendido.",
  checkFallback: (b) => `¿Alguien puede explicar, con sus propias palabras, cómo ${b.replace(/[.]$/, "")}?`,
  summaryIntro: "Terminemos con un resumen de lo que hemos aprendido.",
  recap: (t) => `Antes de seguir, un breve resumen de ${t.toLowerCase()}:`,
  closing: (t) => `Con esto terminamos la lección de hoy sobre ${t.toLowerCase()}. Practiquen con las preguntas de repaso del capítulo. ¡Buen trabajo!`,
  noFurther: "El libro de texto no da más detalles sobre esta diapositiva, así que no añadiré afirmaciones sin respaldo.",
  furtherIntro: "Profundicemos un poco más.",
  goodQuestion: ["Buena pregunta.", "Excelente pregunta."],
  fromSlide: (n, t) => `En la diapositiva ${n} vimos que ${t}`,
  fromSlidePoint: (n, title, pt) => `Esto se relaciona con la diapositiva ${n}, ${title}, donde vimos: ${pt}`,
  notCovered: "Eso va más allá de lo que cubren el libro y las diapositivas, así que no puedo darte una respuesta con fuentes.",
  notCoveredSlide: (t) => `Lo que sí puedo decir es cómo se relaciona con la diapositiva actual, ${t}.`,
  resumeOffer: "¿Continuamos con la lección?",
  answerGood: ["Correcto. ¡Muy bien!", "Sí, eso es.", "Exacto.", "Bien pensado."],
  answerPartial: "Vas por buen camino. Completemos la idea.",
  answerMiss: ["No exactamente. Veámoslo de nuevo.", "Casi, pero no es esa.", "Esta vez no."],
  noAnswer: ["Vamos a verlo juntos.", "Esta hay que pensarla."],
  answerNoRef: "Gracias por tu respuesta.",
  hint: (h) => `Una pista: ${h}`,
  tryAgain: "Inténtalo otra vez.",
  correctAnswer: (a) => `La respuesta es ${a}.`,
  moving: (n) => `Pasamos a la diapositiva ${n}.`,
  noAnswersYet: "Aún no hay respuestas, así que sigamos.",  buddy: {
    goodQuestion: ["¡Buena pregunta!", "¡Qué buena pregunta!", "¡Me encanta esa pregunta!"],
    answerGood: "¡Sí, correcto! ¡Muy bien!",
    answerPartial: "¡Vas por buen camino! Te lo completo.",
    answerMiss: "No exactamente, pero no pasa nada. Veámoslo juntos.",
    answerNoRef: "¡Gracias por tu respuesta!",
    sorry: "Lo siento, ahora mismo no pude responder. ¿Me lo preguntas otra vez?",
    summaryIntro: "Te hago un resumen rápido de lo que acabamos de ver.",
    lessonSummaryIntro: "Estas son las ideas principales de la lección.",
    points: ["Primero:", "Segundo:", "Tercero:"],
    exampleIntro: (p) => `Aquí tienes un ejemplo de la página ${p} del libro:`,
    noExample: (p) => `El libro no da un ejemplo para este punto exacto, pero aquí hay algo relacionado de la página ${p}:`,
    noExampleAtAll: "El libro no da un ejemplo para esto, y no quiero inventarme uno.",
    simplerIntro: "Te lo explico más sencillo.",
    remember: "La palabra clave para recordar:",
    isWord: "es",
    quizIntro: "¡Hora del quiz!",
    quizAgain: "A ver si lo recuerdas:",
    quizWhatIs: (t) => `¿Qué es ${t}?`,
    quizFallback: (b) => `¿Puedes explicar con tus palabras: ${b.replace(/[.?]$/, "")}?`,
    quizHint: "Escribe tu respuesta y la compruebo con el libro.",
  },
};

const fr: Dict = {
  ...en,
  welcome: (t, s, b) => `Bienvenue à tous. Je suis votre instructeur IA pour la leçon d'aujourd'hui sur ${t}${s ? ` : ${s.toLowerCase()}` : ""}. J'enseignerai à partir des diapositives et j'utiliserai notre manuel, ${b}, pour les détails.`,
  transition: (p, t) => `Nous venons de voir ${p}. Passons maintenant à ${t}.`,
  transitionQ: (t) => `Répondons maintenant à la question : ${t}`,
  begin: (t) => `Commençons par ${t}.`,
  ordinals: ["D'abord,", "Ensuite,", "Puis,", "De plus,", "Enfin,"],
  nounLead: (o, x) => `${o} considérons : ${lowerFirst(x)}.`,
  agenda: (items) => `Voici notre plan : ${items.join(", ")}.`,
  textbookSays: (p) => `Le manuel l'explique à la page ${p} :`,
  slideNoteWarn: "Attention à ce point :",
  slideNoteImportant: "Il est important de comprendre que",
  slideNoteLink: "Remarquez le lien entre",
  example: "Voici un exemple concret.",
  examplePage: (p) => `Le manuel donne celui-ci à la page ${p} :`,
  checkIntro: "Vérifions votre compréhension.",
  checkFallback: (b) => `Quelqu'un peut-il expliquer, avec ses propres mots, comment ${b.replace(/[.]$/, "")} ?`,
  summaryIntro: "Terminons par un résumé de ce que nous avons appris.",
  recap: (t) => `Avant de continuer, un petit résumé de ${t.toLowerCase()} :`,
  closing: (t) => `Voilà qui termine la leçon d'aujourd'hui sur ${t.toLowerCase()}. Faites les questions de révision à la fin du chapitre. Bravo à tous !`,
  noFurther: "Le manuel ne donne pas plus de détails sur cette diapositive, je n'ajouterai donc pas d'affirmations non étayées.",
  furtherIntro: "Allons un peu plus loin.",
  goodQuestion: ["Bonne question.", "Excellente question."],
  fromSlide: (n, t) => `Sur la diapositive ${n}, nous avons vu que ${t}`,
  fromSlidePoint: (n, title, pt) => `Cela rejoint la diapositive ${n}, ${title}, où nous avons vu : ${pt}`,
  notCovered: "Cela dépasse ce que couvrent le manuel et les diapositives, je ne peux donc pas donner de réponse sourcée.",
  notCoveredSlide: (t) => `Je peux toutefois expliquer le lien avec la diapositive actuelle, ${t}.`,
  resumeOffer: "On reprend la leçon ?",
  answerGood: ["C'est exact. Bravo !", "Oui, c'est ça.", "Exactement.", "Bien raisonné."],
  answerPartial: "Vous êtes sur la bonne voie. Complétons l'idée.",
  answerMiss: ["Pas tout à fait. Revoyons cela.", "Presque, mais ce n'est pas ça.", "Pas cette fois."],
  noAnswer: ["Regardons cela ensemble.", "Celle-ci demande un peu de réflexion."],
  answerNoRef: "Merci pour votre réponse.",
  hint: (h) => `Un indice : ${h}`,
  tryAgain: "Essaie encore une fois.",
  correctAnswer: (a) => `La réponse est ${a}.`,
  moving: (n) => `Passons à la diapositive ${n}.`,
  noAnswersYet: "Pas encore de réponses, continuons.",  buddy: {
    goodQuestion: ["Bonne question !", "Excellente question !", "J'adore cette question !"],
    answerGood: "Oui, c'est ça ! Bravo !",
    answerPartial: "Tu es sur la bonne voie ! Je complète.",
    answerMiss: "Pas tout à fait, mais ce n'est pas grave. Regardons ensemble.",
    answerNoRef: "Merci pour ta réponse !",
    sorry: "Désolé, je n'ai pas pu répondre tout de suite. Tu peux me reposer la question ?",
    summaryIntro: "Voici un petit résumé de ce qu'on vient de voir.",
    lessonSummaryIntro: "Voici les idées principales de la leçon.",
    points: ["Premièrement :", "Deuxièmement :", "Troisièmement :"],
    exampleIntro: (p) => `Voici un exemple tiré de la page ${p} du manuel :`,
    noExample: (p) => `Le manuel ne donne pas d'exemple pour ce point précis, mais voici quelque chose de lié, page ${p} :`,
    noExampleAtAll: "Le manuel ne donne pas d'exemple pour cela, et je ne veux pas en inventer un.",
    simplerIntro: "Je te l'explique plus simplement.",
    remember: "Le mot clé à retenir :",
    isWord: "est",
    quizIntro: "C'est l'heure du quiz !",
    quizAgain: "Voyons si tu t'en souviens :",
    quizWhatIs: (t) => `Qu'est-ce que ${t} ?`,
    quizFallback: (b) => `Peux-tu expliquer avec tes mots : ${b.replace(/[.?]$/, "")} ?`,
    quizHint: "Écris ta réponse et je la vérifie avec le manuel.",
  },
};

const vi: Dict = {
  welcome: (t, s, b) => `Chào cả lớp. Cô là giáo viên AI của các em trong bài học hôm nay về ${t}${s ? `: ${lowerFirst(s)}` : ""}. Cô sẽ giảng theo slide và dùng sách giáo khoa ${b} để giải thích chi tiết.`,
  transition: (p, t) => `Chúng ta vừa tìm hiểu ${lowerFirst(p)}. Tiếp theo, hãy cùng xem ${lowerFirst(t)}.`,
  transitionQ: (t) => `Bây giờ chúng ta cùng trả lời câu hỏi: ${t}`,
  begin: (t) => `Chúng ta bắt đầu với ${lowerFirst(t)}.`,
  ordinals: ["Trước hết,", "Tiếp theo,", "Sau đó,", "Ngoài ra,", "Cuối cùng,"],
  nounLead: (o, x) => `${o} hãy xét ${lowerFirst(x)}.`,
  agenda: (items) => `Kế hoạch của chúng ta hôm nay: ${items.join(", ")}.`,
  textbookSays: (p) => `Sách giáo khoa giải thích điều này ở trang ${p}:`,
  slideNoteWarn: "Các em cần lưu ý một điều:",
  slideNoteImportant: "Điều quan trọng cần hiểu là",
  slideNoteLink: "Hãy chú ý mối liên hệ giữa",
  example: "Cô lấy một ví dụ cho dễ hình dung.",
  examplePage: (p) => `Sách giáo khoa đưa ra ví dụ này ở trang ${p}:`,
  checkIntro: "Cùng kiểm tra xem các em đã hiểu bài chưa nhé.",
  checkFallback: (b) => `Em nào có thể giải thích bằng lời của mình: ${b.replace(/[.]$/, "")}?`,
  summaryIntro: "Chúng ta cùng tóm tắt lại những gì đã học.",
  recap: (t) => `Trước khi chuyển sang phần tiếp theo, cô tóm tắt nhanh ${lowerFirst(t)}:`,
  closing: (t) => `Bài học hôm nay về ${lowerFirst(t)} đến đây là kết thúc. Các em hãy làm các câu hỏi ôn tập cuối chương nhé. Cả lớp học rất tốt!`,
  noFurther: "Sách giáo khoa không nói thêm gì về slide này ngoài những điều chúng ta đã học, nên cô sẽ dừng ở đây thay vì nói những điều không có căn cứ.",
  furtherIntro: "Cô sẽ giải thích sâu hơn một chút.",
  goodQuestion: ["Câu hỏi hay đấy.", "Câu hỏi rất hay.", "Em hỏi đúng chỗ quan trọng đấy."],
  fromSlide: (n, t) => `Ở slide ${n}, chúng ta đã thấy rằng ${lowerFirst(t)}`,
  fromSlidePoint: (n, title, pt) => `Điều này liên quan đến slide ${n}, ${title}, nơi chúng ta đã học: ${lowerFirst(pt)}`,
  notCovered: "Câu hỏi này vượt ra ngoài nội dung sách giáo khoa và slide của chúng ta, nên cô không thể trả lời có căn cứ được. Em có thể tìm hiểu thêm hoặc trao đổi với thầy cô phụ trách nhé.",
  notCoveredSlide: (t) => `Điều cô có thể nói là nó liên quan thế nào đến slide hiện tại, ${t}.`,
  resumeOffer: "Chúng ta tiếp tục bài học nhé?",
  answerGood: ["Đúng rồi. Em làm tốt lắm!", "Chính xác.", "Đúng vậy, em nghĩ kỹ đấy.", "Ừ, đúng đáp án này."],
  answerPartial: "Em đang đi đúng hướng. Cô bổ sung thêm cho đầy đủ nhé.",
  answerMiss: ["Chưa đúng lắm. Chúng ta cùng xem lại nhé.", "Gần đúng rồi, nhưng chưa phải.", "Lần này chưa đúng em ạ."],
  noAnswer: ["Chúng ta cùng xem đáp án nhé.", "Câu này cần nghĩ một chút."],
  answerNoRef: "Cảm ơn câu trả lời của em.",
  hint: (h) => `Cô gợi ý nhé: ${h}`,
  tryAgain: "Em thử trả lời lại nhé.",
  correctAnswer: (a) => `Đáp án đúng là ${a}.`,
  moving: (n) => `Chuyển sang slide ${n}.`,
  noAnswersYet: "Chưa có ai trả lời, chúng ta học tiếp nhé.",
  sorry: "Xin lỗi, cô chưa trả lời được ngay lúc này. Em hỏi lại giúp cô nhé?",
  buddy: {
    goodQuestion: ["Câu hỏi hay đó!", "Ồ, bạn hỏi hay ghê.", "Câu này hay nè!"],
    answerGood: "Chính xác! Bạn giỏi quá!",
    answerPartial: "Bạn đúng một phần rồi! Mình bổ sung thêm cho đủ nhé.",
    answerMiss: "Chưa đúng lắm, không sao đâu. Mình cùng xem lại nhé.",
    answerNoRef: "Cảm ơn bạn đã trả lời!",
    sorry: "Xin lỗi, mình chưa trả lời được ngay lúc này. Bạn hỏi lại mình nhé?",
    summaryIntro: "Mình tóm tắt nhanh những gì vừa nói nhé.",
    lessonSummaryIntro: "Đây là mấy ý chính của bài nè.",
    points: ["Ý thứ nhất:", "Ý thứ hai:", "Ý thứ ba:"],
    exampleIntro: (p) => `Ví dụ nè, sách giáo khoa có nhắc ở trang ${p}:`,
    noExample: (p) => `Sách không có ví dụ riêng cho ý này, nhưng có một điều liên quan ở trang ${p}:`,
    noExampleAtAll: "Sách giáo khoa không có ví dụ cho ý này, nên mình không muốn tự bịa ra.",
    simplerIntro: "Mình nói đơn giản hơn nhé.",
    remember: "Từ khoá cần nhớ:",
    isWord: "là",
    quizIntro: "Đố bạn nè!",
    quizAgain: "Thử xem bạn còn nhớ không nhé:",
    quizWhatIs: (t) => `${t} là gì?`,
    quizFallback: (b) => `Bạn thử giải thích bằng lời của mình: ${b.replace(/[.?]$/, "")}?`,
    quizHint: "Bạn gõ câu trả lời vào ô chat, mình sẽ đối chiếu với sách giáo khoa nhé.",
  },
  chatGreeting: (b) => `Chào bạn! Mình là mèo AI học cùng bạn đây. Bạn cứ hỏi mình bất cứ điều gì về ${b}, mình sẽ giải thích theo sách giáo khoa nhé.`,
  chatThanks: "Không có gì đâu! Bạn muốn hỏi thêm gì cứ nói với mình nhé.",
  chatWhoAmI: (b) => `Mình là mèo AI trợ giảng. Mình đã đọc hết ${b}, nên có thể giải thích bài, đố vui hay giúp bạn ôn tập.`,
  chatNotCovered: "Hmm, điều này không có trong sách giáo khoa của mình, nên mình không muốn đoán bừa. Bạn hỏi mình về nội dung bài học nhé!",
  pokes: ["Ối, nhột quá!", "Hihi! Bạn có câu hỏi gì cho mình không?", "Mình tỉnh rồi, tỉnh rồi!", "Cẩn thận kính của mình!", "Sẵn sàng rồi, hỏi đi nào!"],
  wake: "Ối! Mình ngủ gật mất. Bạn muốn học gì nào?",
};

export const PHRASES: Record<Language, Dict> = { vi, en, es, fr };

export const LANGUAGE_LABELS: Record<Language, { label: string; bcp47: string }> = {
  vi: { label: "Tiếng Việt", bcp47: "vi" },
  en: { label: "English", bcp47: "en" },
  es: { label: "Español", bcp47: "es" },
  fr: { label: "Français", bcp47: "fr" },
};

const turns = new WeakMap<string[], number>();
/** The next wording in turn, starting with the first. */
export function vary(words: string | string[]): string {
  if (typeof words === "string") return words;
  const n = turns.get(words) ?? 0;
  turns.set(words, n + 1);
  return words[n % words.length];
}
