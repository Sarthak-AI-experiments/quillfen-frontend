/**
 * Text-lesson assessments — reads a quiz that an author typed into a normal
 * text lesson (numbered questions, lettered or bulleted options, and an answer
 * key) so the player can make it interactive instead of showing it as static
 * text. Pure functions over plain lines; the player turns the lesson HTML into
 * lines with `htmlToQuizLines`.
 *
 * Recognised:
 *   questions  "1. …", "1) …", "Q1: …", "Question 1 - …", or an un-numbered line ending in "?"
 *   options    "A) …", "a. …", "(B) …", "C - …", or list items under a question
 *              (lettered A, B, C… in order); "True / False" questions
 *   answers    "Answer: B", "Correct answer: (c) …", "Ans - True", an option
 *              marked "(correct)" / ✓, or an "Answer Key" section
 *              ("1. B", "Q2 - C", "1-B, 2-C, 3-A")
 *   extras     "Explanation: …" under a question
 * A body without at least one question that has options AND a known answer is
 * not a quiz — the lesson renders exactly as before.
 */

export type QuizLine = { text: string; listItem?: boolean };
export type TextQuizOption = { key: string; text: string };
export type TextQuizQuestion = {
  id: string;
  number: number;
  prompt: string;
  options: TextQuizOption[];
  /** option key, or null when the lesson gives no answer for it */
  answer: string | null;
  explanation?: string;
};
export type TextQuiz = { intro: string[]; questions: TextQuizQuestion[] };

const LETTERS = "ABCDEFGH";
const QUESTION_RE = /^(?:q(?:uestion)?\s*)?(\d{1,3})\s*[.):\-–—]\s*(.+)$/i;
const QUESTION_WORD_RE = /^q(?:uestion)?\s*(\d{1,3})\s*[.):\-–—]?\s*(.+)$/i;
const OPTION_RE = /^\(?([a-h])\s*[.)\]:]\s*(.+)$/i;
const OPTION_DASH_RE = /^([A-H])\s*[-–—]\s+(.+)$/;
const ANSWER_RE = /^(?:the\s+)?(?:correct\s+|right\s+)?(?:answer|ans)(?:\s*key)?\s*(?:is)?\s*[:\-–—=]\s*(.+)$/i;
const EXPLANATION_RE = /^(?:explanation|reason|rationale|why)\s*[:\-–—]\s*(.+)$/i;
// "Answer Key", "Correct Answers", "Answers (for facilitator):", "Solutions" — alone
// on a line, or followed by the pairs: "Answers: Q1-B, Q2-C, 3) A".
const KEY_HEADING_RE = /^(?:the\s+)?(?:correct\s+|right\s+)?(?:answer\s*key|answers|answer\s*sheet|solutions?|key)(?:\s*\([^)]*\))?\s*[:\-–—]?\s*(.*)$/i;
const CORRECT_MARK_RE = /\s*(?:\((?:correct|right)\)|\[(?:correct|right)\]|✓|✔|✅|☑)\s*$/i;
const TRUE_FALSE_RE = /^(?:true\s*(?:\/|or|,)\s*false|t\s*\/\s*f)\s*[.:]?$/i;
const KEY_PAIR_RE = /(?:q(?:uestion)?\s*)?(\d{1,3})\s*[.):\-–—=]?\s*\(?([a-h])\)?(?=$|[\s,;.)])/gi;

function clean(s: string): string {
  return s.replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

function norm(s: string): string {
  return clean(s).toLowerCase().replace(/[.;:!?]+$/, "");
}

/** Resolve an answer value ("B", "(b) Transformers", "True", option text) to an option key. */
function answerKey(value: string, options: TextQuizOption[]): string | null {
  const v = clean(value);
  const letter = v.match(/^\(?([a-h])\)?(?:$|[\s.):\-–—,])/i);
  if (letter) {
    const k = letter[1].toUpperCase();
    if (options.some((o) => o.key === k)) return k;
  }
  const byText = options.find((o) => norm(o.text) === norm(v) || norm(v).startsWith(norm(o.text) + " "));
  return byText ? byText.key : null;
}

function isKeyLine(text: string): boolean {
  // "1. B", "Q3 - c", "1-B, 2-C, 3-A", "1) B) Transformers"
  const pairs = [...text.matchAll(KEY_PAIR_RE)];
  if (!pairs.length) return false;
  const leftover = text.replace(KEY_PAIR_RE, "").replace(/[\s,;.]/g, "");
  return pairs.length > 1 || leftover.length === 0 || /^\(?[a-h]\)?\s*[.):\-–—]/i.test(text.replace(/^(?:q(?:uestion)?\s*)?\d{1,3}\s*[.):\-–—=]?\s*/i, ""));
}

export function parseTextQuiz(lines: QuizLine[]): TextQuiz | null {
  const intro: string[] = [];
  const questions: TextQuizQuestion[] = [];
  const keyByNumber = new Map<number, string>();
  let q: (TextQuizQuestion & { optionsStarted: boolean; pendingAnswer?: string }) | null = null;
  let inKey = false;

  const finish = () => {
    if (!q) return;
    if (!q.options.length && q.pendingAnswer && /^(true|false)$/i.test(norm(q.pendingAnswer))) {
      q.options = [{ key: "A", text: "True" }, { key: "B", text: "False" }];
    }
    if (q.pendingAnswer && !q.answer) q.answer = answerKey(q.pendingAnswer, q.options);
    if (q.options.length === 2 && q.options[0].text === "True" && q.options[1].text === "False") {
      q.prompt = q.prompt.replace(/\s*[(\[]?\s*(?:true\s*(?:\/|or)\s*false|t\s*\/\s*f)\s*[)\]]?\s*[.:?]?$/i, "") || q.prompt;
    }
    const { optionsStarted: _o, pendingAnswer: _p, ...done } = q;
    questions.push(done);
    q = null;
  };

  for (const raw of lines) {
    const text = clean(raw.text);
    if (!text) continue;

    const heading = text.match(KEY_HEADING_RE);
    if (heading && (!heading[1] || /\d/.test(heading[1]))) {
      finish();
      inKey = true;
      for (const m of heading[1].matchAll(KEY_PAIR_RE)) keyByNumber.set(Number(m[1]), m[2].toUpperCase());
      continue;
    }
    if (inKey) {
      for (const m of text.matchAll(KEY_PAIR_RE)) keyByNumber.set(Number(m[1]), m[2].toUpperCase());
      continue;
    }

    const ans = text.match(ANSWER_RE);
    if (ans && q) { q.pendingAnswer = ans[1]; continue; }
    const expl = text.match(EXPLANATION_RE);
    if (expl && q) { q.explanation = clean(expl[1]); continue; }

    const opt = text.match(OPTION_RE) || text.match(OPTION_DASH_RE);
    if (q && opt && (q.optionsStarted || opt[1].toUpperCase() === "A")) {
      let optText = clean(opt[2]);
      const key = opt[1].toUpperCase();
      if (CORRECT_MARK_RE.test(optText)) { optText = optText.replace(CORRECT_MARK_RE, ""); q.answer = key; }
      q.options.push({ key, text: optText });
      q.optionsStarted = true;
      continue;
    }
    if (q && TRUE_FALSE_RE.test(text) && !q.options.length) {
      q.options = [{ key: "A", text: "True" }, { key: "B", text: "False" }];
      q.optionsStarted = true;
      continue;
    }

    const qm = text.match(QUESTION_WORD_RE) || text.match(QUESTION_RE);
    if (qm && !(questions.length && isKeyLine(text) && !q)) {
      finish();
      q = { id: `tq${questions.length + 1}`, number: Number(qm[1]), prompt: clean(qm[2]),
            options: [], answer: null, optionsStarted: false };
      continue;
    }
    if (!qm && text.endsWith("?") && !raw.listItem && (!q || q.optionsStarted)) {
      finish();
      q = { id: `tq${questions.length + 1}`, number: questions.length + 1, prompt: text,
            options: [], answer: null, optionsStarted: false };
      continue;
    }

    if (q && raw.listItem && q.options.length < LETTERS.length && (!q.optionsStarted || !OPTION_RE.test(text))) {
      // Bulleted options: lettered by position.
      let optText = text;
      const key = LETTERS[q.options.length];
      if (CORRECT_MARK_RE.test(optText)) { optText = optText.replace(CORRECT_MARK_RE, ""); q.answer = key; }
      q.options.push({ key, text: optText });
      q.optionsStarted = true;
      continue;
    }
    if (q && !q.optionsStarted) { q.prompt = `${q.prompt} ${text}`; continue; }
    if (!q && !questions.length) intro.push(text);
    // Anything else after the questions (closing remarks) is dropped from the quiz view.
  }
  finish();

  for (const qq of questions) {
    if (!qq.answer && keyByNumber.has(qq.number)) {
      const k = keyByNumber.get(qq.number)!;
      if (qq.options.some((o) => o.key === k)) qq.answer = k;
    }
  }
  const usable = questions.filter((qq) => qq.options.length >= 2);
  if (!usable.some((qq) => qq.answer)) return null;
  return { intro, questions: usable };
}

/** Lesson HTML → lines: one per paragraph / heading / list item / <br>-separated line. */
export function htmlToQuizLines(html: string): QuizLine[] {
  if (typeof window === "undefined") return [];
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const out: QuizLine[] = [];
  const BLOCK = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|TR)$/;
  const walk = (el: Element) => {
    const kids = Array.from(el.children);
    const hasBlockKids = kids.some((k) => BLOCK.test(k.tagName) || k.tagName === "UL" || k.tagName === "OL" || k.tagName === "TABLE");
    if (BLOCK.test(el.tagName) && !hasBlockKids) {
      // Split on <br> so "A) …<br>B) …" becomes separate lines.
      const parts = el.innerHTML.split(/<br\s*\/?>/i).map((h) => {
        const d = doc.createElement("div"); d.innerHTML = h; return d.textContent || "";
      });
      for (const p of parts) out.push({ text: p, listItem: el.tagName === "LI" });
      return;
    }
    if (!hasBlockKids && el.textContent?.trim() && el !== doc.body.firstElementChild) {
      out.push({ text: el.textContent });
      return;
    }
    kids.forEach(walk);
  };
  walk(doc.body.firstElementChild as Element);
  return out;
}

export type TextQuizResult = {
  correct: number;
  incorrect: number;
  unanswered: number;
  total: number;
  pct: number;
  perQuestion: { id: string; chosen: string | null; answer: string | null; correct: boolean }[];
};

/** Score the learner's choices against the lesson's answer key. Questions the
 *  lesson gives no answer for are not scored; unanswered questions score 0. */
export function gradeTextQuiz(quiz: TextQuiz, chosen: Record<string, string | undefined>): TextQuizResult {
  const scored = quiz.questions.filter((q) => q.answer);
  let correct = 0, incorrect = 0, unanswered = 0;
  const perQuestion = quiz.questions.map((q) => {
    const c = chosen[q.id] ?? null;
    const ok = !!q.answer && c === q.answer;
    if (q.answer) {
      if (!c) unanswered += 1;
      else if (ok) correct += 1;
      else incorrect += 1;
    }
    return { id: q.id, chosen: c, answer: q.answer, correct: ok };
  });
  const total = scored.length;
  return { correct, incorrect, unanswered, total, pct: total ? Math.round((correct / total) * 100) : 0, perQuestion };
}
