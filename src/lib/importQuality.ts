export type ImportQuestionCandidate = {
  question: string;
  answer: string;
  category: string;
  type: 'knowledge' | 'scenario' | 'experience' | 'other';
  sourceExcerpt: string;
  tags: string[];
};

export type ImportQualityReport = {
  dropped: number;
  duplicates: number;
  answerConflicts: number;
  answersCleared: number;
  warnings: string[];
};

export const AI_SUGGESTED_ANSWER_REVIEW_TAG = 'ai-suggested-answer-pending-review';

export function applyAISuggestedAnswer<T extends { answer: string; tags: string[]; sourceExcerpt: string }>(question: T, suggestion: string): T {
  const answer = suggestion.trim();
  if (!answer || question.answer.trim()) return question;
  return { ...question, answer, tags: [...new Set([...question.tags, AI_SUGGESTED_ANSWER_REVIEW_TAG])] };
}

export function normalizeImportText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;|&#160;/giu, ' ')
    .replace(/[\u200b-\u200d\ufeff]/gu, '')
    .replace(/[*_`~]/gu, '')
    .replace(/[\t\r\n\u3000 ]+/gu, ' ')
    .trim()
    .toLocaleLowerCase();
}

function normalizeQuestion(value: string): string {
  return normalizeImportText(value)
    .replace(/^(?:(?:第\s*)?\d{1,4}\s*[.)、．）:：]|[（(【]\s*\d{1,4}\s*[)）】])\s*/u, '')
    .replace(/[，。！？；：,.!?;:()[\]{}（）【】\s]/gu, '');
}

export function importQuestionTextKey(value: string): string {
  const withoutOptions = value.normalize('NFKC').replace(/\r\n?/gu, '\n').split('\n')
    .filter(line => !/^\s*[A-H][.)、．)）:：]\s*/iu.test(line)).join(' ');
  return normalizeImportText(withoutOptions).replace(/^(?:(?:第\s*)?\d{1,4}\s*[.)、．）:：]|[（(【]\s*\d{1,4}\s*[)）】])\s*/u, '');
}

export function isQuestionCoveredByContext(candidate: { question: string }, existing: { question: string; sourceExcerpt: string }): boolean {
  const stem = normalizeQuestion(candidate.question
    .replace(/(?:^|\n)\s*[A-H][.)、．)）:：]\s*[^\n]*/giu, ' '));
  if (stem.length < 18) return false;
  const contexts = [existing.question, existing.sourceExcerpt]
    .map((value) => normalizeQuestion(value.replace(/(?:^|\n)\s*[A-H][.)、．)）:：]\s*[^\n]*/giu, ' ')))
    .filter(Boolean);
  return contexts.some((context) => context.includes(stem));
}

export function matchExistingImportQuestion<T extends Pick<ImportQuestionCandidate, 'question' | 'category' | 'sourceExcerpt'>>(
  candidate: Pick<ImportQuestionCandidate, 'question' | 'category'>,
  existing: readonly T[],
): { match: T | null; ambiguous: boolean; categoryMismatch: boolean } {
  const candidateKey = importQuestionTextKey(candidate.question);
  const exactMatches = existing.filter(item => importQuestionTextKey(item.question) === candidateKey);
  const sameCategory = (item: T) => categoryKey(item.category) === categoryKey(candidate.category);
  const sameCategoryExact = exactMatches.filter(sameCategory);

  if (sameCategoryExact.length === 1) return { match: sameCategoryExact[0], ambiguous: false, categoryMismatch: false };
  if (sameCategoryExact.length > 1 || exactMatches.length > 1) return { match: null, ambiguous: true, categoryMismatch: false };
  if (exactMatches.length === 1) return { match: exactMatches[0], ambiguous: false, categoryMismatch: true };

  const sameCategoryContextual = existing.filter(item => sameCategory(item) && isQuestionCoveredByContext(candidate, item));
  if (sameCategoryContextual.length === 1) return { match: sameCategoryContextual[0], ambiguous: false, categoryMismatch: false };
  if (sameCategoryContextual.length > 1) return { match: null, ambiguous: true, categoryMismatch: false };

  const contextualMatches = existing.filter(item => isQuestionCoveredByContext(candidate, item));
  if (contextualMatches.length === 1) return { match: contextualMatches[0], ambiguous: false, categoryMismatch: !sameCategory(contextualMatches[0]) };
  if (contextualMatches.length > 1) return { match: null, ambiguous: true, categoryMismatch: false };
  return { match: null, ambiguous: false, categoryMismatch: false };
}

export function filterImportBatchScopeWarnings(warnings: readonly string[]): string[] {
  const batchScopeNoise = /(?:本次|当前批次).{0,24}(?:仅|只).{0,48}(?:题|条).{0,64}(?:其余|后续|未处理|未覆盖|未输入)|(?:其余|后续).{0,32}(?:未在本次输入范围|未处理|未覆盖|不在本次范围)/u;
  return [...new Set(warnings.map((warning) => warning.trim()).filter((warning) => warning && !batchScopeNoise.test(warning)))];
}

export type ImportReviewFinding = {
  questionIndex: number;
  relatedQuestionIndices: number[];
  issue: 'ambiguous' | 'incomplete' | 'answer-conflict' | 'possible-duplicate' | 'category-mismatch';
  summary: string;
  suggestion: string;
  evidenceExcerpt: string;
};

const reviewFocusPatterns: Array<{ focus: string; pattern: RegExp }> = [
  { focus: 'definition', pattern: /(?:是什么|何谓|定义|概念|含义|指的是|what\s+is|define\b)/iu },
  { focus: 'essence', pattern: /本质(?:的)?(?:特征|属性|要求)?|根本(?:特征|属性)/u },
  { focus: 'advantage', pattern: /(?:最大|主要|核心)?(?:优势|优点)|benefit|advantage/iu },
  { focus: 'function', pattern: /(?:主要|基本|核心)?(?:功能|作用|用途)|function|purpose/iu },
  { focus: 'goal', pattern: /(?:主要|最终)?(?:目的|目标)|goal|objective/iu },
  { focus: 'feature', pattern: /(?:主要|基本|典型)?(?:特点|特征|属性)|characteristic|feature/iu },
  { focus: 'cause', pattern: /(?:原因|成因|为什么|为何|导致)|cause|reason|why\b/iu },
  { focus: 'effect', pattern: /(?:影响|后果|结果)|effect|impact|consequence/iu },
  { focus: 'comparison', pattern: /(?:区别|差异|不同|比较|对比)|difference|compare/iu },
  { focus: 'process', pattern: /(?:流程|步骤|过程|顺序)|process|steps?/iu },
  { focus: 'condition', pattern: /(?:条件|要求|前提)|condition|requirement/iu },
  { focus: 'principle', pattern: /(?:原则|标准|依据)|principle|criterion/iu },
  { focus: 'scope', pattern: /(?:范围|边界|适用场景)|scope|boundary/iu },
];

function importQuestionFocus(question: string): string | null {
  const stem = question.normalize('NFKC')
    .replace(/(?:^|\n)\s*[A-H][.)、．)）:：]\s*[^\n]*/giu, ' ')
    .replace(/^\s*(?:(?:第\s*)?\d{1,4}\s*[.)、．）:：]|[（(【]\s*\d{1,4}\s*[)）】])\s*/u, ' ');
  for (const entry of reviewFocusPatterns) if (entry.pattern.test(stem)) return entry.focus;
  return null;
}

function isSelfRetractedReviewFinding(finding: ImportReviewFinding): boolean {
  const text = `${finding.summary} ${finding.suggestion}`;
  return /(?:无需|不必|不用)(?:修订|修改|处理)|无需特别核对|无实质问题|不构成(?:题意)?歧义|经复核.{0,16}(?:无问题|无需)|本题(?:本身)?(?:没有|不存在|无)实质问题/u.test(text);
}

/**
 * Keep AI review output focused on actionable findings. This is deliberately
 * conservative: different question intents must not be called duplicates just
 * because their expected option or short answer happens to be the same.
 */
export function filterImportReviewFindings<T extends ImportReviewFinding>(
  findings: readonly T[],
  questionTitles: ReadonlyMap<number, string>,
): { findings: T[]; omitted: number } {
  let omitted = 0;
  const kept = findings.filter((finding) => {
    let reject = isSelfRetractedReviewFinding(finding);
    if (!reject && finding.issue === 'possible-duplicate') {
      const left = questionTitles.get(finding.questionIndex);
      const related = finding.relatedQuestionIndices.map((index) => questionTitles.get(index)).filter((value): value is string => Boolean(value));
      const leftFocus = left ? importQuestionFocus(left) : null;
      const relatedFoci = related.map(importQuestionFocus).filter((value): value is string => Boolean(value));
      if (leftFocus && relatedFoci.length && relatedFoci.every((focus) => focus !== leftFocus)) reject = true;
    }
    if (reject) omitted += 1;
    return !reject;
  });
  return { findings: kept, omitted };
}

function isNonQuestionContent(value: string): boolean {
  const normalized = value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  return /^(?:题目|题干|问题|答案|参考答案|标准答案|正确答案|答案解析|解析|目录|答题说明|考试说明|评分标准|考生须知|注意事项|总分|考试时间)(?:\s|[:：]|$)/iu.test(normalized)
    || /^第[一二三四五六七八九十\d]+(?:部分|章|节)(?:\s|[:：.、]|$)/u.test(normalized);
}

function categoryKey(value: string): string {
  return normalizeImportText(value || '未分类').replace(/[，。！？；：,.!?;:()[\]{}（）【】\s]/gu, '');
}

export function inferImportCategoryFromSource(question: { category: string; question: string; sourceExcerpt: string }, sourceText: string): string {
  const rawCategory = question.category.trim();
  const genericCategory = /^(?:knowledge|scenario|experience|other|未分类|综合)$/iu.test(rawCategory)
    || rawCategory.length <= 1
    || rawCategory.length > 48
    || /[\r\n|]/u.test(rawCategory)
    || /^[A-H][.)、．)）:：]\s*/iu.test(rawCategory)
    || /^(?:参考|标准|正确)?答案\s*[：:]/u.test(rawCategory);
  if (!genericCategory) return question.category.trim() || '未分类';

  // The question text is the most reliable anchor. AI excerpts may include
  // preceding context (including the previous section heading), so using the
  // excerpt's first character can assign a question to the wrong subject.
  const questionText = question.question.trim();
  let anchor: number | undefined = questionText ? sourceText.indexOf(questionText) : -1;
  if (anchor < 0 && question.sourceExcerpt.trim()) {
    const excerpt = question.sourceExcerpt.trim();
    const excerptAnchor = sourceText.indexOf(excerpt);
    if (excerptAnchor >= 0) {
      const questionOffset = excerpt.indexOf(questionText);
      anchor = excerptAnchor + Math.max(0, questionOffset);
    }
  }
  if (anchor < 0) anchor = undefined;
  if (anchor === undefined) {
    const target = normalizeQuestion(question.question.replace(/(?:^|\n)\s*[A-H][.)、．)）:：]\s*[^\n]*/giu, ' '));
    if (target.length >= 12) {
      const sourceLines = sourceText.split(/\r?\n/u);
      let offset = 0;
      for (let index = 0; index < sourceLines.length; index++) {
        const block = normalizeQuestion(sourceLines.slice(index, index + 4).join(' '));
        if (block.includes(target)) {
          anchor = offset;
          break;
        }
        offset += sourceLines[index].length + 1;
      }
    }
  }
  if (anchor === undefined) return /^(?:[A-H][.)、．)）:：]|(?:参考|标准|正确)?答案\s*[：:])/iu.test(rawCategory) ? '未分类' : question.category.trim() || '未分类';

  const lines = sourceText.slice(0, anchor).split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index--) {
    if (/^```/u.test(lines[index])) continue;
    const heading = lines[index].replace(/^#{1,6}\s*/u, '').replace(/[*_`~]/gu, '').trim()
      .replace(/^第[一二三四五六七八九十\d]+部分\s*/u, '')
      .replace(/\s*[（(]\s*\d+\s*[—–-]\s*\d+\s*题?\s*[）)]\s*$/u, '')
      .trim();
    if (!heading || heading.length > 48 || heading.includes('|') || /[,\t<>]/u.test(heading)) continue;
    if (/^(?:(?:(?:参考|标准|正确)?答案(?:区|表)?|题目|题干|分类|类别|目录|说明|资料说明|材料说明|本章目标|学习目标|前言|考试说明|评分标准|注意事项|答题说明)(?:\s|[：:]|$)|answer\s*key(?:\s|:|$))/iu.test(heading)) continue;
    if (/[。！？?；;：:]$/u.test(heading) || /^\d{1,3}[.)、．]/u.test(heading)) continue;
    if (/^[A-H][.)、．)）:：]\s+\S/iu.test(heading)) continue;
    if (/(?:摸底卷|试卷|复习资料)$/u.test(heading)) continue;
    return heading.replace(/^[一二三四五六七八九十]+[、.)．]\s*/u, '').replace(/\s*\d+至\d+题\s*$/u, '').trim() || question.category;
  }
  return question.category.trim() || '未分类';
}

export function filterImportedQuestions<T extends ImportQuestionCandidate>(candidates: readonly T[]) {
  const accepted: T[] = [];
  const indexes = new Map<string, number>();
  let dropped = 0;
  let duplicates = 0;
  let answerConflicts = 0;
  let answersCleared = 0;

  for (const candidate of candidates) {
    const question = String(candidate.question ?? '').replace(/\r\n?/gu, '\n').trim();
    const answer = String(candidate.answer ?? '').replace(/\r\n?/gu, '\n').trim();
    if (!question || question.length < 4 || question.length > 4000 || isNonQuestionContent(question)) {
      dropped += 1;
      continue;
    }

    const category = String(candidate.category ?? '').trim().slice(0, 120) || '未分类';
    const normalized = normalizeQuestion(question);
    if (!normalized) {
      dropped += 1;
      continue;
    }
    const key = `${categoryKey(category)}\u0000${normalized}`;
    const previousIndex = indexes.get(key);
    const tags = [...new Set((Array.isArray(candidate.tags) ? candidate.tags : [])
      .map((tag) => String(tag).trim().slice(0, 40))
      .filter(Boolean))].slice(0, 20);
    const safeAnswer = answer.length <= 12000 ? answer : '';
    if (answer && !safeAnswer) answersCleared += 1;
    const sourceExcerpt = String(candidate.sourceExcerpt ?? '').trim().slice(0, 16000) || [question, safeAnswer].filter(Boolean).join('\n');
    const normalizedCandidate = {
      ...candidate,
      question,
      answer: safeAnswer,
      category,
      type: ['knowledge', 'scenario', 'experience', 'other'].includes(candidate.type) ? candidate.type : 'knowledge',
      sourceExcerpt,
      tags,
    } as T;

    if (previousIndex === undefined) {
      indexes.set(key, accepted.length);
      accepted.push(normalizedCandidate);
      continue;
    }

    duplicates += 1;
    const previous = accepted[previousIndex];
    const oldAnswer = normalizeImportText(previous.answer);
    const newAnswer = normalizeImportText(normalizedCandidate.answer);
    if (oldAnswer && newAnswer && oldAnswer !== newAnswer) {
      previous.answer = '';
      answerConflicts += 1;
    } else if (!oldAnswer && newAnswer) {
      previous.answer = normalizedCandidate.answer;
    }
    if (normalizedCandidate.sourceExcerpt.length > previous.sourceExcerpt.length) previous.sourceExcerpt = normalizedCandidate.sourceExcerpt;
    previous.tags = [...new Set([...previous.tags, ...normalizedCandidate.tags])].slice(0, 20);
  }

  const warnings: string[] = [];
  if (dropped) warnings.push(`已过滤 ${dropped} 条空白、说明文字或超出长度限制的内容。`);
  if (duplicates) warnings.push(`已合并 ${duplicates} 条同分类重复题目。`);
  if (answerConflicts) warnings.push(`${answerConflicts} 道重复题目的答案相互冲突，答案已留空，请对照原文核对。`);
  if (answersCleared) warnings.push(`${answersCleared} 条答案超过长度限制，已清空并保留题目，请查看原文。`);
  return {
    questions: accepted,
    report: { dropped, duplicates, answerConflicts, answersCleared, warnings } satisfies ImportQualityReport,
  };
}

export function filterAiImportEvidence<T extends ImportQuestionCandidate & { answerEvidence?: string }>(candidates: readonly T[], sourceText: string) {
  const source = normalizeImportText(sourceText);
  let rejected = 0;
  let answersCleared = 0;
  const questions = candidates.flatMap((candidate) => {
    const quote = normalizeImportText(candidate.sourceExcerpt || candidate.question);
    if (!quote || !source.includes(quote)) {
      rejected += 1;
      return [];
    }
    let answer = candidate.answer;
    if (answer) {
      const answerQuote = normalizeImportText(candidate.answerEvidence || answer);
      if (!answerQuote || !source.includes(answerQuote) || !source.includes(normalizeImportText(answer))) {
        answer = '';
        answersCleared += 1;
      }
    }
    const { answerEvidence: _answerEvidence, ...question } = candidate;
    return [{ ...question, answer } as T];
  });
  return { questions, rejected, answersCleared };
}
