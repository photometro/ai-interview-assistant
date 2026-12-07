import type { QuestionType } from './api';

export type ImportDraftQuestion = { question: string; answer: string; category: string; type: QuestionType; sourceExcerpt: string; tags: string[] };
export type ParsedDocument = { title: string; questions: ImportDraftQuestion[]; warnings: string[]; unrecognized: string[] };
const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
const typeOf = (question: string): QuestionType => /经历|最难|职业发展|近几年|提升运维/.test(question) ? 'experience' : /用户|情绪|沟通|情景|投诉|急躁|入职/.test(question) ? 'scenario' : 'knowledge';
const categoryName = (text: string) => text.replace(/^[一二三四五六七八九十]+[\s、.]+/, '').replace(/\s*\d+题\s*$/, '').replace(/\s*\d+至\d+题\s*$/, '').trim() || '未分类';
const isChoiceContent = (value: string) => [...value.matchAll(/(?:^|[\s\u3000])([A-H])[.)、．)）:：](?=\s)/gu)].length >= 2 || /^\s*[A-H][.)、．)）:：]\s+\S/u.test(value);
const optionHeaderLabel = (value: string): string | null => {
  const normalized = value.toLowerCase().replace(/[\s_*`]/gu, '');
  const match = normalized.match(/^(?:选项)?([a-h])(?:选项|项)?$/u)
    ?? normalized.match(/^(?:option|choice)([a-h])$/u)
    ?? normalized.match(/^([a-h])(?:option|choice)$/u);
  return match?.[1]?.toUpperCase() ?? null;
};

function appendQuestionText(question: ImportDraftQuestion, text: string) {
  question.question = `${question.question}\n${text}`.trim();
  question.sourceExcerpt = `${question.sourceExcerpt}\n${text}`.trim();
}

function draft(questionRaw: string, answer: string, category: string): ImportDraftQuestion | null {
  const q = clean(questionRaw).replace(/^\s*(?:(?:第\s*)?\d{1,3}\s*[.)、．）:：]|[（(【]\s*\d{1,3}\s*[)）】])\s*/u, '');
  if (!q || q.length < 4) return null;
  return { question: q, answer: clean(answer), category, type: typeOf(q), sourceExcerpt: clean(`${questionRaw} ${answer}`), tags: [] };
}

function fromHtml(html: string): ParsedDocument {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const blocks = [...parsed.body.querySelectorAll('h1,h2,h3,h4,p,li,tr')];
  let title = '导入的面试题'; let category = '未分类'; let titleFound = false;
  let answerSection = false;
  let activeAnswerCategory: string | null = null;
  let pending: ImportDraftQuestion | null = null;
  const questions: ImportDraftQuestion[] = []; const unrecognized: string[] = [];
  const answerKeys = new Map<string, Set<string>>();
  const keyId = (scope: string | null, number: number) => `${scope ?? '*'}\u0000${number}`;
  const recordAnswers = (entries: Array<{ number: number; answer: string }>, scope = activeAnswerCategory) => {
    for (const entry of entries) {
      const key = keyId(scope, entry.number);
      const answers = answerKeys.get(key) ?? new Set<string>();
      answers.add(entry.answer);
      answerKeys.set(key, answers);
    }
  };
  const pushPending = () => { if (pending) { questions.push(pending); pending = null; } };
  for (const element of blocks) {
    const text = clean(element.textContent ?? ''); if (!text) continue;
    if (/^H[1-4]$/.test(element.tagName)) {
      pushPending();
      if (element.tagName === 'H1' && !titleFound) { title = text.slice(0, 120); titleFound = true; continue; }
      const answerPayload = answerSectionPayload(text);
      const answerCategory = answerSectionCategory(text);
      if (answerPayload !== null || answerCategory) {
        answerSection = true;
        activeAnswerCategory = answerCategory;
        recordAnswers(parseAnswerKeyEntries(answerPayload ?? text.match(/[：:]\s*(.*)$/u)?.[1] ?? ''));
        continue;
      }
      answerSection = false;
      activeAnswerCategory = null;
      if (isNonQuestionSection(text)) continue;
      category = markdownCategory(text) ?? categoryName(text);
      continue;
    }
    if (answerSection) {
      const entries = parseAnswerKeyEntries(text);
      if (entries.length) recordAnswers(entries);
      else if (element.tagName !== 'TR') unrecognized.push(text);
      continue;
    }
    if (element.tagName === 'TR') {
      const cells = [...element.querySelectorAll('th,td')];
      if (cells.length >= 2) {
        const table = element.closest('table');
        const rows = table ? [...table.querySelectorAll('tr')] : [];
        const headerRow = rows.find((row) => row.querySelector('th')) ?? rows[0];
        const headers = headerRow
          ? [...headerRow.querySelectorAll('th,td')].map((cell) => clean(cell.textContent ?? '').toLowerCase())
          : [];
        const headerLike = headers.length === cells.length && headers.some((value) => /题目|题干|问题|题号|序号|答案|正确选项|标准选项|参考选项|分类|类别|question|prompt|answer|category|选项|option|choice/u.test(value));
        if (headerLike) {
          const numberIndex = headers.findIndex((value) => /题号|序号|question\s*no/u.test(value));
          const questionIndex = numberIndex >= 0 ? -1 : headers.findIndex((value) => /题目|题干|问题|prompt|question/u.test(value));
          const answerIndex = headers.findIndex((value) => /答案|正确选项|标准选项|参考选项|answer/u.test(value));
          const categoryIndex = headers.findIndex((value) => /分类|类别|category/u.test(value));
          const choiceColumns = headers.map((value, index) => ({ label: optionHeaderLabel(value), index })).filter((entry): entry is { label: string; index: number } => Boolean(entry.label));
          if (headerRow === element) continue;
          if (questionIndex < 0 && numberIndex >= 0 && answerIndex >= 0) {
            const questionNumber = Number(clean(cells[numberIndex].textContent ?? '').match(/\d{1,3}/u)?.[0]);
            const answerText = clean(cells[answerIndex].textContent ?? '');
            const answer = answerText.match(/^(?:(?:参考|标准|正确)?答案\s*[：:]\s*)?([A-H])(?:$|[\s,，、;；.)、．])/iu)?.[1]?.toUpperCase();
            if (questionNumber && answer) recordAnswers([{ number: questionNumber, answer }]);
            else unrecognized.push(headers.map((_, index) => clean(cells[index].textContent ?? '')).join(' | '));
            continue;
          }
          if (questionIndex >= 0) {
            const questionText = clean(cells[questionIndex].textContent ?? '');
            const answer = answerIndex >= 0 ? clean(cells[answerIndex].textContent ?? '') : '';
            const optionText = choiceColumns.map(({ label, index }) => {
              const value = clean(cells[index].textContent ?? '');
              return value ? `${label}. ${value}` : '';
            }).filter(Boolean).join('\n');
            const rowCategory = categoryIndex >= 0 ? clean(cells[categoryIndex].textContent ?? '') || category : category;
            const item = draft(questionText, answer, rowCategory);
            if (item) {
              pushPending();
              if (optionText) { item.question = `${item.question}\n${optionText}`; item.sourceExcerpt = `${item.question}${item.answer ? `\n参考答案：${item.answer}` : ''}`; }
              questions.push(item);
            } else unrecognized.push(questionText);
            continue;
          }
        }
        const q = clean(cells[0].textContent ?? ''); const a = clean(cells[1].textContent ?? '');
        if (/题目|问题/u.test(q) && /答案|回答/u.test(a)) continue;
        const optionText = cells.slice(1).map((cell) => clean(cell.textContent ?? '')).filter(isChoiceContent).join('\n');
        const item = draft(q, optionText ? '' : a, category); if (item) { pushPending(); if (optionText) { item.question = `${item.question}\n${optionText}`; item.sourceExcerpt = item.question; } questions.push(item); }
        continue;
      }
    }
    if (element.tagName !== 'P' && element.tagName !== 'LI') continue;
    if (!titleFound) { title = text.slice(0, 100); titleFound = true; }
    const strong = element.querySelector('strong,b');
    const strongText = clean(strong?.textContent ?? '');
    if (strong && /^(?:(?:第\s*)?\d{1,3}\s*[.)、．）:：]|[（(【]\s*\d{1,3}\s*[)）】])/u.test(strongText)) {
      pushPending();
      const clone = element.cloneNode(true) as HTMLElement; clone.querySelector('strong,b')?.remove();
      const tail = clean(clone.textContent ?? '');
      const item = draft(strongText, isChoiceContent(tail) ? '' : tail, category);
      if (item && isChoiceContent(tail)) { item.question = `${item.question}\n${tail}`; item.sourceExcerpt = item.question; }
      if (item) pending = item; else unrecognized.push(text);
      continue;
    }
    const numbered = text.match(/^\s*(?:(?:第\s*)?\d{1,3}\s*[.)、．）:：]|[（(【]\s*\d{1,3}\s*[)）】])\s*\S.+$/u);
    const questionMark = Math.max(text.indexOf('？'), text.indexOf('?'));
    if (numbered) {
      pushPending();
      const head = questionMark >= 0 ? text.slice(0, questionMark + 1) : text;
      const answer = questionMark >= 0 ? text.slice(questionMark + 1) : '';
      const item = draft(head, isChoiceContent(answer) ? '' : answer, category);
      if (item && isChoiceContent(answer)) { item.question = `${item.question}\n${answer.trim()}`; item.sourceExcerpt = item.question; }
      if (item) pending = item; else unrecognized.push(text); continue;
    }
    const inlineAnswer = text.match(/^(?:正确|参考|标准)?答案\s*[：:]\s*(.+)$/u);
    if (pending && inlineAnswer) {
      const entries = parseAnswerKeyEntries(inlineAnswer[1]);
      const pendingNumber = Number(pending.sourceExcerpt.match(/^\s*(?:第\s*)?(\d{1,3})\s*[.)、．）:：]|[（(【]\s*(\d{1,3})\s*[)）】]/u)?.slice(1).find(Boolean) ?? 0);
      if (entries.length > 1 || (entries.length === 1 && entries[0].number !== pendingNumber)) {
        pushPending();
        answerSection = true;
        activeAnswerCategory = null;
        recordAnswers(entries);
      } else {
        pending.answer = entries.length === 1 ? entries[0].answer : clean(inlineAnswer[1]);
        pending.sourceExcerpt = `${pending.sourceExcerpt}\n参考答案：${pending.answer}`;
      }
    }
    else if (answerSectionPayload(text) !== null || answerSectionCategory(text)) {
      pushPending();
      answerSection = true;
      activeAnswerCategory = answerSectionCategory(text);
      recordAnswers(parseAnswerKeyEntries(answerSectionPayload(text) ?? text.match(/[：:]\s*(.*)$/u)?.[1] ?? ''));
    }
    else if (pending && isChoiceContent(text)) appendQuestionText(pending, text);
    else if (element.tagName === 'LI' && /[？?]/u.test(text)) { pushPending(); pending = draft(text, '', category); }
    else if (pending && !pending.answer) { pending.answer = text; pending.sourceExcerpt = `${pending.sourceExcerpt}\n${text}`; }
    else if (!/^桌面运维实习面试题与参考答案$/.test(text) && !/^(根据题目图片|通用排查框架：|先掌握网络基础|参考资料：)/.test(text)) unrecognized.push(text);
  }
  pushPending();
  const warnings: string[] = [];
  const questionNumbers = new Map<string, number>();
  for (const question of questions) {
    const number = question.sourceExcerpt.match(/^\s*(?:第\s*)?(\d{1,3})\s*[.)、．]/u)?.[1];
    if (!number) continue;
    const key = keyId(question.category, Number(number));
    questionNumbers.set(key, (questionNumbers.get(key) ?? 0) + 1);
  }
  const ambiguousAnswers: string[] = [];
  for (const question of questions) {
    const number = question.sourceExcerpt.match(/^\s*(?:第\s*)?(\d{1,3})\s*[.)、．]/u)?.[1];
    if (!number) continue;
    const scopedKey = keyId(question.category, Number(number));
    const globalKey = keyId(null, Number(number));
    const scoped = answerKeys.get(scopedKey);
    const answers = scoped ?? answerKeys.get(globalKey);
    if (!answers?.size) continue;
    const numberCount = scoped ? questionNumbers.get(scopedKey) : questionNumbers.get(globalKey);
    if (question.answer || answers.size !== 1 || numberCount !== 1) {
      if (answers.size !== 1 || numberCount !== 1) ambiguousAnswers.push(`${question.category}·第${number}题`);
      continue;
    }
    question.answer = `参考答案：${[...answers][0]}`;
    question.sourceExcerpt = `${question.sourceExcerpt}\n${question.answer}`;
  }
  if (!questions.length) warnings.push('没有自动识别到题目，请检查文档格式或粘贴文本。');
  if (ambiguousAnswers.length) warnings.push(`答案区有题号无法唯一对应，未自动套用：${[...new Set(ambiguousAnswers)].join('、')}。`);
  if (unrecognized.length) warnings.push(`有 ${unrecognized.length} 段内容未识别为题目；确认前可逐段检查。`);
  return { title, questions, warnings, unrecognized };
}

type MarkdownQuestion = ImportDraftQuestion & { number: number };

function markdownQuestionStart(line: string) {
  const match = line.trim().match(/^\*{0,2}\s*(?:(?:第\s*)?(\d{1,3})\s*[.)、．）:：]|[（(【]\s*(\d{1,3})\s*[)）】]|Q\s*(\d{1,3})\s*[.:：、)])\s*\*{0,2}\s*(.*?)\s*$/iu);
  if (!match) return null;
  const stem = match[4].trim();
  const number = Number(match[1] ?? match[2] ?? match[3]);
  return stem ? { number, stem } : null;
}

function markdownChoiceParts(line: string): string[] {
  const marker = /(^|[\t \u3000]+)\*{0,2}([A-H])[.)、．)）:：]\*{0,2}[\t \u3000]*/gu;
  const matches = [...line.matchAll(marker)];
  if (matches.length < 2) return [line];
  return matches.map((match, index) => {
    const markerEnd = (match.index ?? 0) + match[0].length;
    const nextStart = index + 1 < matches.length ? matches[index + 1].index ?? line.length : line.length;
    return `${match[2]}. ${line.slice(markerEnd, nextStart).trim()}`;
  });
}

function markdownCategory(heading: string): string | null {
  const part = heading.match(/^第[一二三四五六七八九十\d]+部分\s*[:：.、]?\s*(.+)$/u);
  const numbered = heading.match(/^[（(]?[一二三四五六七八九十\d]+[、.)）.．]\s*(.+)$/u);
  const value = part?.[1] ?? numbered?.[1];
  if (!value) return null;
  return value.replace(/[（(]\s*\d+\s*[—–－~～-]\s*\d+\s*题\s*[）)]/gu, '').trim() || '未分类';
}

function normalizeAnswerHeading(value: string): string {
  return value.replace(/^第[一二三四五六七八九十\d]+部分\s*[:：.、-]?\s*/u, '').replace(/^[（(]?[一二三四五六七八九十\d]+[、.)）.．]\s*/u, '').trim();
}

function answerSectionPayload(value: string): string | null {
  const normalized = normalizeAnswerHeading(value);
  const match = normalized.match(/^(?:(?:参考|标准|正确)?答案(?:区|表|(?:(?:与|及)?解析))?|answer\s*key|answers?)(?:\s*[：:]\s*(.*))?$/iu);
  return match ? match[1] ?? '' : null;
}

function answerSectionCategory(value: string): string | null {
  if (answerSectionPayload(value) !== null) return null;
  const normalized = normalizeAnswerHeading(value);
  if (/^(?:第\s*)?\d{1,3}\s*[-~～—–]\s*\d{1,3}\s*(?:题\s*)?(?:答案\s*)?[：:]/iu.test(normalized)) return null;
  const match = normalized.match(/^(.+?)(?:参考|标准|正确)?答案(?:区|表|(?:(?:与|及)?解析))?(?:\s*[：:]\s*(.*))?$/iu);
  return match ? categoryName(match[1]) : null;
}

function isNonQuestionSection(heading: string): boolean {
  const normalized = normalizeAnswerHeading(heading);
  return /^(?:答题区|摸底评分|结果解释|作答说明|考试说明|考生须知)(?:\s|$)/u.test(normalized);
}

function parseAnswerKeyEntries(line: string): Array<{ number: number; answer: string }> {
  const range = line.match(/(?:第\s*)?(\d{1,3})\s*[-~～—–]\s*(\d{1,3})\s*(?:题\s*)?(?:答案\s*)?[：:]\s*([A-H](?:[\s,，、]*[A-H])+)(?![A-Z])/iu);
  if (range) {
    const from = Number(range[1]);
    const to = Number(range[2]);
    const letters = range[3].match(/[A-H]/giu) ?? [];
    if (to >= from && to - from < 200 && letters.length === to - from + 1) {
      return letters.map((answer, index) => ({ number: from + index, answer: answer.toUpperCase() }));
    }
  }

  const normalized = line.replace(/[|｜`]/gu, ' ');
  const entries: Array<{ number: number; answer: string }> = [];
  const marker = /(?:^|[\s,，、;；])\s*[（(]?\s*(\d{1,3})\s*[）)]?\s*(?:题\s*)?[.)、．:：]?\s*([A-H])(?=$|[\s,，、;；])/giu;
  for (const match of normalized.matchAll(marker)) entries.push({ number: Number(match[1]), answer: match[2].toUpperCase() });
  return entries;
}

function hasMultipleChoiceLayout(text: string): boolean {
  const questionCount = text.split(/\r?\n/).filter((line) => markdownQuestionStart(line)).length;
  const optionPunctuation = '[.)、．)）:：]';
  const inlineOptions = new RegExp(`(?:^|[\\t \\u3000])\\*{0,2}A${optionPunctuation}\\*{0,2}[\\t \\u3000]*.+[\\t \\u3000]+\\*{0,2}B${optionPunctuation}`, 'mu').test(text);
  const separateOptions = new RegExp(`(?:^|\\n)\\s*\\*{0,2}A${optionPunctuation}\\*{0,2}\\s*.+\\n\\s*\\*{0,2}B${optionPunctuation}`, 'mu').test(text);
  return questionCount >= 1 && (inlineOptions || separateOptions);
}

function fromMarkdownChoices(text: string, fileName: string): ParsedDocument {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let title = fileName.replace(/\.[^.]+$/, '').trim() || '导入的面试题';
  let titleFromHeading = false;
  let category = '未分类';
  let ignoringSection = false;
  let answerSection = false;
  let activeAnswerCategory: string | null = null;
  let questionSection = true;
  let current: { number: number; category: string; lines: string[]; answer: string; inCodeFence: boolean; sharedContext: string } | null = null;
  let readingRange: { from: number; to: number } | null = null;
  let readingContext: string[] = [];
  const parsed: MarkdownQuestion[] = [];
  const unrecognized: string[] = [];
  const answerKeys = new Map<string, Set<string>>();
  const answerKeyId = (categoryName: string | null, number: number) => `${categoryName ?? '*'}\u0000${number}`;
  const recordAnswerKeys = (entries: Array<{ number: number; answer: string }>, answerCategory: string | null = activeAnswerCategory) => {
    for (const entry of entries) {
      const key = answerKeyId(answerCategory, entry.number);
      const answers = answerKeys.get(key) ?? new Set<string>();
      answers.add(entry.answer);
      answerKeys.set(key, answers);
    }
  };

  const pushCurrent = () => {
    if (!current) return;
    const body = current.lines.join('\n').replace(/[\t ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const question = [current.sharedContext ? `阅读材料：\n${current.sharedContext}` : '', `${current.number}. ${body}`].filter(Boolean).join('\n\n');
    parsed.push({
      number: current.number,
      question,
      answer: current.answer,
      category: current.category,
      type: typeOf(body),
      sourceExcerpt: current.answer ? `${question}\n参考答案：${current.answer}` : question,
      tags: [],
    });
    if (readingRange && current.number >= readingRange.from && current.number <= readingRange.to) {
      if (current.number >= readingRange.to) {
        readingRange = null;
        readingContext = [];
      }
    }
    current = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      if (current) current.lines.push('');
      continue;
    }

    if (current && /^```/.test(trimmed)) {
      current.lines.push(trimmed);
      current.inCodeFence = !current.inCodeFence;
      continue;
    }
    if (current?.inCodeFence) {
      current.lines.push(line);
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/u);
    if (headingMatch) {
      pushCurrent();
      const heading = headingMatch[1].replace(/\s+#+\s*$/u, '').trim();
      const headingLevel = trimmed.match(/^#+/u)?.[0].length ?? 1;
      const answerPayload = answerSectionPayload(heading);
      const answerCategory = answerSectionCategory(heading);
      if (answerPayload !== null || answerCategory) {
        answerSection = true;
        activeAnswerCategory = answerCategory;
        ignoringSection = false;
        questionSection = false;
        readingRange = null;
        readingContext = [];
        recordAnswerKeys(parseAnswerKeyEntries(answerPayload ?? heading.match(/[：:]\s*(.*)$/u)?.[1] ?? ''));
        continue;
      }
      if (isNonQuestionSection(heading)) {
        answerSection = false;
        ignoringSection = true;
        questionSection = false;
        readingRange = null;
        readingContext = [];
        continue;
      }
      const nextCategory = markdownCategory(heading);
      if (nextCategory) {
        category = nextCategory;
        answerSection = false;
        activeAnswerCategory = null;
        ignoringSection = false;
        questionSection = true;
        readingRange = null;
        readingContext = [];
      } else if (headingLevel === 1 && !titleFromHeading) {
        title = heading;
        titleFromHeading = true;
      } else if (headingLevel >= 2) {
        category = categoryName(heading);
        answerSection = false;
        activeAnswerCategory = null;
        ignoringSection = false;
        questionSection = true;
        readingRange = null;
        readingContext = [];
      }
      continue;
    }
    if (/^---+$/.test(trimmed)) continue;
    if (ignoringSection) continue;

    const inlineAnswer = trimmed.match(/^(?:参考答案|标准答案|正确答案|答案)\s*[：:]\s*(.+)$/iu);
    if (current && inlineAnswer) {
      const entries = parseAnswerKeyEntries(inlineAnswer[1]);
      if (entries.length > 1 || (entries.length === 1 && entries[0].number !== current.number)) {
        pushCurrent();
        answerSection = true;
        activeAnswerCategory = null;
        recordAnswerKeys(entries);
      } else {
        current.answer = entries.length === 1 ? entries[0].answer : clean(inlineAnswer[1]);
      }
      continue;
    }

    const answerPayload = answerSectionPayload(trimmed);
    const answerCategory = answerSectionCategory(trimmed);
    const answerRangeLine = /^(?:第\s*)?\d{1,3}\s*[-~～—–]\s*\d{1,3}\s*(?:题\s*)?(?:答案\s*)?[：:]/iu.test(trimmed);
    if (answerPayload !== null || answerCategory || answerRangeLine) {
      pushCurrent();
      answerSection = true;
      activeAnswerCategory = answerCategory;
      ignoringSection = false;
      questionSection = false;
      readingRange = null;
      readingContext = [];
      recordAnswerKeys(answerRangeLine ? parseAnswerKeyEntries(trimmed) : parseAnswerKeyEntries(answerPayload ?? trimmed.match(/[：:]\s*(.*)$/u)?.[1] ?? ''));
      continue;
    }
    if (answerSection) {
      const entries = parseAnswerKeyEntries(trimmed);
      if (entries.length) recordAnswerKeys(entries);
      else if (!/^[\s\-—–|｜]+$/u.test(trimmed)) unrecognized.push(trimmed);
      continue;
    }

    if (!current) {
      if (isNonQuestionSection(trimmed)) {
        ignoringSection = true;
        questionSection = false;
        continue;
      }
      const plainCategory = markdownCategory(trimmed);
      if (plainCategory && !markdownQuestionStart(trimmed)) {
        category = plainCategory;
        answerSection = false;
        activeAnswerCategory = null;
        ignoringSection = false;
        questionSection = true;
        readingRange = null;
        readingContext = [];
        continue;
      }
    }

    const start = markdownQuestionStart(trimmed);
    if (start && questionSection) {
      pushCurrent();
      const contextMatches = readingRange && start.number >= readingRange.from && start.number <= readingRange.to;
      const sharedContext = contextMatches ? readingContext.join('\n').trim() : '';
      current = {
        number: start.number,
        category,
        lines: markdownChoiceParts(start.stem),
        answer: '',
        inCodeFence: false,
        sharedContext,
      };
      continue;
    }

    const readingNotice = trimmed.match(/阅读.*?第\s*(\d{1,3})\s*[—–－~～-]\s*(\d{1,3})\s*题/u);
    if (readingNotice && questionSection) {
      pushCurrent();
      readingRange = { from: Number(readingNotice[1]), to: Number(readingNotice[2]) };
      readingContext = [trimmed];
      continue;
    }

    if (current) {
      current.lines.push(...markdownChoiceParts(line));
      continue;
    }

    if (readingRange) {
      readingContext.push(trimmed);
    } else if (/^\d{1,3}[.)、．]/u.test(trimmed)) {
      unrecognized.push(trimmed);
    }
  }
  pushCurrent();

  const questionNumbers = new Map<string, number>();
  for (const question of parsed) {
    const key = answerKeyId(question.category, question.number);
    questionNumbers.set(key, (questionNumbers.get(key) ?? 0) + 1);
  }
  const ambiguousAnswerNumbers: number[] = [];
  for (const question of parsed) {
    const scopedKey = answerKeyId(question.category, question.number);
    const globalKey = answerKeyId(null, question.number);
    const scopedAnswers = answerKeys.get(scopedKey);
    const answers = scopedAnswers ?? answerKeys.get(globalKey);
    const numberCount = scopedAnswers ? questionNumbers.get(scopedKey) : questionNumbers.get(globalKey);
    if (!answers?.size) continue;
    if (question.answer) {
      const explicitAnswer = question.answer.match(/(?:^|[：:\s])([A-H])(?=$|[\s,，、;；.)、．])/iu)?.[1]?.toUpperCase();
      if (answers.size !== 1 || (explicitAnswer && !answers.has(explicitAnswer))) ambiguousAnswerNumbers.push(question.number);
      continue;
    }
    if (answers.size !== 1 || numberCount !== 1) {
      ambiguousAnswerNumbers.push(question.number);
      continue;
    }
    question.answer = `参考答案：${[...answers][0]}`;
    question.sourceExcerpt = `${question.sourceExcerpt}\n${question.answer}`;
  }

  const warnings: string[] = [];
  if (!parsed.length) warnings.push('没有自动识别到题目，请检查文档格式或粘贴文本。');
  if (ambiguousAnswerNumbers.length) warnings.push(`答案区的题号 ${[...new Set(ambiguousAnswerNumbers)].join('、')} 对应多道题或有冲突，未自动套用答案，请手动核对。`);
  if (unrecognized.length) warnings.push(`有 ${unrecognized.length} 段编号内容未能识别为题目，请检查文档。`);

  return {
    title,
    questions: parsed.map(({ number: _number, ...question }) => question),
    warnings,
    unrecognized,
  };
}

function fromDelimited(text: string, delimiter: string, title: string): ParsedDocument {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/\r\n?/g, '\n');
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"' && quoted && source[index + 1] === '"') {
      cell += '"';
      index++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n' && !quoted) {
      row.push(cell.trim());
      if (row.some((value) => value)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  if (row.some((value) => value)) rows.push(row);

  const headers = (rows[0] ?? []).map((value) => value.toLowerCase().replace(/[\s_*`]/gu, ''));
  const questionColumn = headers.findIndex((value) => /题目|题干|题目内容|问题|面试题|question|prompt/u.test(value));
  const answerColumn = headers.findIndex((value) => /答案|正确选项|标准选项|参考选项|参考答案|回答|answer/u.test(value));
  const categoryColumn = headers.findIndex((value) => /分类|类别|category/u.test(value));
  const choiceColumns = headers.map((value, index) => ({ label: optionHeaderLabel(value), index })).filter((entry): entry is { label: string; index: number } => Boolean(entry.label));
  const hasHeader = questionColumn >= 0 || answerColumn >= 0;
  const startAt = hasHeader ? 1 : 0;
  const qIndex = hasHeader ? Math.max(questionColumn, 0) : 0;
  const aIndex = hasHeader ? answerColumn : 1;
  const cIndex = categoryColumn;
  const questions = rows.slice(startAt).map((values) => {
    const item = draft(values[qIndex] ?? '', aIndex >= 0 ? values[aIndex] ?? '' : '', cIndex >= 0 ? values[cIndex] || '未分类' : '未分类');
    if (!item) return null;
    const options = choiceColumns.map(({ label, index }) => {
      const value = values[index]?.trim();
      return value ? `${label}. ${value}` : '';
    }).filter(Boolean);
    if (options.length) {
      item.question = `${item.question}\n${options.join('\n')}`;
      item.sourceExcerpt = `${item.question}${item.answer ? `\n参考答案：${item.answer}` : ''}`;
    }
    return item;
  }).filter(Boolean) as ImportDraftQuestion[];
  const warnings: string[] = [];
  if (!questions.length) warnings.push('没有识别到表格题目。请确认第一列为题目，或在预览中手动添加。');
  const unrecognized = rows.slice(startAt).filter((values) => !(values[qIndex] ?? '').trim()).map((values) => values.join(delimiter));
  if (unrecognized.length) warnings.push('有 ' + unrecognized.length + ' 行没有题目内容，请检查原表格。');
  return {
    title: title.replace(/\.[^.]+$/, '') || '导入的面试题',
    questions,
    warnings,
    unrecognized,
  };
}

export async function parseDocument(file: File): Promise<ParsedDocument> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'html' || ext === 'htm') return fromHtml(await file.text());
  if (ext === 'csv' || ext === 'tsv') return fromDelimited(await file.text(), ext === 'csv' ? ',' : "\t", file.name);
  if (ext === 'txt' || ext === 'md') {
    const text = await file.text();
    if (hasMultipleChoiceLayout(text)) return fromMarkdownChoices(text, file.name);
    const blocks = text.split(/\n(?=\s*(?:#{1,3}\s+|\d{1,3}[.)、]))|\n\s*\n/g).map(clean).filter(Boolean);
    const html = blocks.map(block => /^#{1,3}\s+/.test(block) ? `<h1>${block.replace(/^#{1,3}\s+/, '')}</h1>` : `<p>${block.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</p>`).join('');
    const parsed = fromHtml(html);
    if (/^\s*\d{1,3}[.)、]/.test(parsed.title)) {
      parsed.title = file.name.replace(/\.[^.]+$/, '').trim() || parsed.title;
    }
    if (!parsed.questions.length) {
      const questions = text.split(/\r?\n/).map(clean).filter(line => line.length > 4 && /[？?]$/.test(line)).map(q => draft(q, '', '未分类')).filter(Boolean) as ImportDraftQuestion[];
      parsed.questions = questions;
    }
    return parsed;
  }
  if (ext !== 'docx') throw new Error('此格式暂不支持本机解析。请改用 .docx、.txt、.md、.csv 或 .tsv；扫描件及其他 Office 格式可用 OCR。');
  const buffer = await file.arrayBuffer();
  const mammoth = await import('mammoth');
  const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const parsed = fromHtml(result.value);
  if (result.messages.length) parsed.warnings.push('文档中有部分样式未能转换，建议检查识别结果。');
  return parsed;
}
