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
  answerGood: string;
  answerPartial: string;
  answerMiss: string;
  answerNoRef: string;
  moving: (n: number) => string;
  noAnswersYet: string;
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
  answerGood: "That's right. Well done.",
  answerPartial: "You're on the right track. Let me complete the picture.",
  answerMiss: "Not quite. Let's look at it again.",
  answerNoRef: "Thanks for your answer.",
  moving: (n) => `Moving on to slide ${n}.`,
  noAnswersYet: "No responses yet, so let's keep going.",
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
  answerGood: "Correcto. ¡Muy bien!",
  answerPartial: "Vas por buen camino. Completemos la idea.",
  answerMiss: "No exactamente. Veámoslo de nuevo.",
  answerNoRef: "Gracias por tu respuesta.",
  moving: (n) => `Pasamos a la diapositiva ${n}.`,
  noAnswersYet: "Aún no hay respuestas, así que sigamos.",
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
  answerGood: "C'est exact. Bravo !",
  answerPartial: "Vous êtes sur la bonne voie. Complétons l'idée.",
  answerMiss: "Pas tout à fait. Revoyons cela.",
  answerNoRef: "Merci pour votre réponse.",
  moving: (n) => `Passons à la diapositive ${n}.`,
  noAnswersYet: "Pas encore de réponses, continuons.",
};

export const PHRASES: Record<Language, Dict> = { en, es, fr };

export const LANGUAGE_LABELS: Record<Language, { label: string; bcp47: string }> = {
  en: { label: "English", bcp47: "en" },
  es: { label: "Español", bcp47: "es" },
  fr: { label: "Français", bcp47: "fr" },
};
