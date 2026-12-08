import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Check, FileText, LoaderCircle, Plus, Trash2, UploadCloud, Layers3, Sparkles } from 'lucide-react';
import { api, type AIImportAnswerSuggestion, type AIImportQuestion, type AIImportReviewFinding, type LearningPlan, type QuestionType } from './lib/api';
import { inferImportQuestionType, parseDocument, type ParsedDocument } from './lib/importDocument';
import { AI_SUGGESTED_ANSWER_REVIEW_TAG, applyAISuggestedAnswer, filterImportBatchScopeWarnings, filterImportedQuestions, inferImportCategoryFromSource, isQuestionCoveredByContext, normalizeImportText } from './lib/importQuality';

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
const importQuestionTextKey = (question: { question: string }) => {
  const withoutOptions = question.question.normalize('NFKC').replace(/\r\n?/gu, '\n').split('\n')
    .filter(line => !/^\s*[A-H][.)、．)）:：]\s*/iu.test(line)).join(' ');
  return normalizeImportText(withoutOptions).replace(/^(?:(?:第\s*)?\d{1,4}\s*[.)、．）:：]|[（(【]\s*\d{1,4}\s*[)）】])\s*/u, '');
};
const importQuestionKey = (question: { question: string; category: string }) => `${importQuestionTextKey(question)}\u0000${normalizeImportText(question.category)}`;
const comparableImportAnswer = (answer: string) => answer.normalize('NFKC')
  .replace(/^(?:(?:参考|标准|正确)?答案\s*[：:]\s*)/u, '')
  .replace(/[\s，。！？；：,.!?;:()[\]{}（）【】]/gu, '').toLocaleLowerCase();

type Props = { onDone: (bookId: string, preparationQueued: number, duplicate?: boolean, plan?: LearningPlan) => void; onCancel: () => void; configured: boolean };

function reviewIssuesForQuestion(question: string, questions: string[], currentIndex: number): string[] {
  const issues: string[] = [];
  const labels = [...question.matchAll(/(?:^|[\s\u3000])([A-H])[.)、．)）:：](?=\s)/gmu)].map((match) => match[1]);
  if (labels.length >= 2) {
    const unique = new Set(labels);
    const repeated = [...new Set(labels.filter((label, index) => labels.indexOf(label) !== index))];
    const maxLabel = Math.max(...labels.map((label) => label.charCodeAt(0)));
    const missing = Array.from({ length: maxLabel - 64 }, (_, index) => String.fromCharCode(65 + index)).filter((label) => !unique.has(label));
    if (repeated.length) issues.push(`选项标号重复：${repeated.join('、')}`);
    if (missing.length) issues.push(`选项标号中断：缺少 ${missing.join('、')}`);
  }
  const normalized = question.replace(/^\s*\d{1,3}[.)、．]\s*/u, '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase();
  if (normalized && questions.some((other, index) => index !== currentIndex && other.replace(/^\s*\d{1,3}[.)、．]\s*/u, '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase() === normalized)) {
    issues.push('与另一道题内容完全相同');
  }
  return issues;
}

const reviewIssueLabels: Record<AIImportReviewFinding['issue'], string> = {
  ambiguous: '题意可能有歧义',
  incomplete: '题干可能不完整',
  'answer-conflict': '答案可能与原文冲突',
  'possible-duplicate': '可能与其他题目重复',
  'category-mismatch': '分类可能不匹配',
};

export function ImportPage({ onDone, onCancel, configured }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<ParsedDocument | null>(null);
  const [fileName, setFileName] = useState('');
  const [reviewDirection, setReviewDirection] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aiOrganizing, setAiOrganizing] = useState(false);
  const [aiAction, setAiAction] = useState<'organize' | 'answers' | 'review' | null>(null);
  const [aiNote, setAiNote] = useState('');
  const [answerSuggestions, setAnswerSuggestions] = useState<Record<string, AIImportAnswerSuggestion>>({});
  const [appliedSuggestions, setAppliedSuggestions] = useState<Record<string, boolean>>({});
  const [qualityFindings, setQualityFindings] = useState<Record<string, AIImportReviewFinding[]>>({});
  const [paste, setPaste] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false); const [richLayout,setRichLayout]=useState(false);
  const [learningPlan, setLearningPlan] = useState<LearningPlan>({ practiceGroupSize: 5, initialPreparationGroups: 1 });
  const [planLoading, setPlanLoading] = useState(true);
  useEffect(() => { let alive = true; void api.getSettings().then(settings => alive && setLearningPlan({ practiceGroupSize: settings.practiceGroupSize, initialPreparationGroups: settings.initialPreparationGroups })).catch(() => undefined).finally(() => alive && setPlanLoading(false)); return () => { alive = false; }; }, []);
  const parseFile = async (file: File) => {
    setError(''); setAiNote(''); setBusy(true);
    try {
      if (file.size > MAX_IMPORT_FILE_BYTES) throw new Error('文件超过 10 MB。请压缩图片或拆分资料后再导入。');
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const needsOcr = ['doc', 'pdf', 'ppt', 'pptx', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tiff'].includes(ext);
      if (needsOcr && !configured) throw new Error('这个格式需要 OCR 才能读取。可以先在 Word/WPS 中另存为 .docx，或复制可选文字后粘贴导入。');
      let result: ParsedDocument;
      if (needsOcr) {
        const ocr = await api.ocrFile(file, richLayout ? 'rich_layout_recognition' : 'text_recognition');
        const cleanedOcr = ocr.text.replace(/<｜[^｜]*｜>/g, ' ').replace(/\[\[\s*\d{1,4}\s*,\s*\d{1,4}\s*,\s*\d{1,4}\s*,\s*\d{1,4}\s*\]\]/g, ' ').replace(/[ \t]+/g, ' ');
        result = await parseDocument(new File([cleanedOcr], file.name.replace(/\.[^.]+$/, '.txt'), { type: 'text/plain' }));
        result.warnings.unshift(`OCR 已读取 ${ocr.pageCount} 页，请逐题检查识别结果。`);
        if (ocr.pages.some(page => page.finishReason === 'length')) result.warnings.push('部分页面达到输出长度上限，识别原文已保留；可拆分资料后重新识别。');
      } else {
        result = await parseDocument(file);
      }
      setFileName(file.name);
      setReviewDirection('');
      setAnswerSuggestions({}); setAppliedSuggestions({}); setQualityFindings({});
      setDraft(result);
      if (!result.questions.length) setError(result.warnings[0] ?? '暂未整理出可导入题目；可以检查原文，或在下方手动添加。');
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取文件失败。');
    } finally {
      setBusy(false);
    }
  };
  const organizeWithAI = async () => {
    if (!draft?.rawText?.trim() || aiOrganizing) return;
    setError(''); setAiNote(''); setAiOrganizing(true); setAiAction('organize');
    const existingKeys = new Set(draft.questions.map(importQuestionTextKey));
    try {
      const result = await api.organizeImport(fileName || '导入资料', draft.rawText);
      const aiQuestions = filterImportedQuestions(result.questions as AIImportQuestion[]).questions;
      const currentByText = new Map<string, (typeof draft.questions)[number][]>();
      for (const current of draft.questions) {
        const key = importQuestionTextKey(current);
        currentByText.set(key, [...(currentByText.get(key) ?? []), current]);
      }
      const answerUpdates = new Map<string, (typeof draft.questions)[number]>();
      const additions: AIImportQuestion[] = [];
      let filledAnswers = 0;
      let answerDisagreements = 0;
      let ambiguousMatches = 0;
      for (const rawQuestion of aiQuestions) {
        const question = {
          ...rawQuestion,
          category: inferImportCategoryFromSource(rawQuestion, draft.rawText ?? ''),
          // AI extraction is useful for finding omissions, but question type is
          // a small, user-editable label. Re-check it from the stem so a model
          // cannot turn a generic knowledge prompt into a scenario by context drift.
          type: inferImportQuestionType(rawQuestion.question),
        };
        const matches = currentByText.get(importQuestionTextKey(question)) ?? [];
        const sameCategory = (item: typeof draft.questions[number]) => normalizeImportText(item.category) === normalizeImportText(question.category);
        const exactMatches = matches.filter(sameCategory);
        const exactCurrent = exactMatches.length === 1 ? exactMatches[0] : undefined;
        const contextualMatches = exactCurrent ? [] : draft.questions.filter(item => sameCategory(item) && isQuestionCoveredByContext(question, item));
        const current = exactCurrent ?? (contextualMatches.length === 1 ? contextualMatches[0] : undefined);
        if (!current) {
          if (contextualMatches.length > 1) ambiguousMatches += 1;
          else if (!exactMatches.length) additions.push(question);
        } else if (!current.answer.trim() && question.answer.trim()) {
          answerUpdates.set(importQuestionTextKey(current), { ...current, answer: question.answer, sourceExcerpt: question.sourceExcerpt || current.sourceExcerpt });
          filledAnswers += 1;
        } else if (current.answer.trim() && question.answer.trim() && comparableImportAnswer(current.answer) !== comparableImportAnswer(question.answer)) {
          answerDisagreements += 1;
        }
      }
      const updatedLocal = draft.questions.map(question => answerUpdates.get(importQuestionTextKey(question)) ?? question);
      const merged = filterImportedQuestions([...updatedLocal, ...additions]);
      const added = merged.questions.filter(question => !existingKeys.has(importQuestionTextKey(question))).length;
      const aiWarnings = [...result.warnings];
      if (filledAnswers) aiWarnings.push(`AI 从原文补全了 ${filledAnswers} 道题的参考答案。`);
      if (answerDisagreements) aiWarnings.push(`${answerDisagreements} 道题的 AI 答案与本机结果不一致；保留本机答案，请对照原文核对。`);
      if (ambiguousMatches) aiWarnings.push(`${ambiguousMatches} 道 AI 候选题可能对应多张现有题卡，已跳过，避免误合并或重复添加。`);
      setDraft({
        ...draft,
        questions: merged.questions,
        warnings: [...new Set([...draft.warnings, ...aiWarnings, ...merged.report.warnings])],
        quality: merged.report,
      });
      setAnswerSuggestions({}); setAppliedSuggestions({}); setQualityFindings({});
      setAiNote(`AI 检查完成：从 ${result.extractedCount} 条候选中确认 ${result.acceptedCount} 条有原文依据的题目，补入 ${added} 道本机未识别的题目${filledAnswers ? `，从原文补全 ${filledAnswers} 份参考答案` : ''}。原有题目和答案优先保留；答案仍需对照原文核验。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'AI 整理失败；本机识别结果未更改，可以直接继续编辑或导入。');
      setAiNote('AI 整理未完成，本机识别结果已保留。');
    } finally {
      setAiOrganizing(false); setAiAction(null);
    }
  };
  const suggestMissingAnswers = async () => {
    if (!draft?.rawText?.trim() || aiOrganizing) return;
    const pending = draft.questions.map((question, questionIndex) => ({ question, questionIndex })).filter(({ question }) => !question.answer.trim());
    if (!pending.length) return;
    setError(''); setAiNote(''); setAiOrganizing(true); setAiAction('answers');
    const suggestions: Record<string, AIImportAnswerSuggestion> = {};
    const warnings: string[] = [];
    let failed = '';
    const batches = Array.from({ length: Math.ceil(pending.length / 20) }, (_, index) => pending.slice(index * 20, (index + 1) * 20));
    try {
      for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
        setAiNote(`正在生成第 ${batchIndex + 1}/${batches.length} 批答案草稿；只会处理空答案题目。`);
        const batch = batches[batchIndex];
        try {
          const result = await api.suggestImportAnswers({
            fileName: fileName || '导入资料', direction: reviewDirection, sourceText: draft.rawText,
            questions: batch.map(({ question, questionIndex }) => ({ questionIndex, question: question.question, category: question.category, type: question.type, sourceExcerpt: question.sourceExcerpt })),
          });
          warnings.push(...result.warnings);
          for (const suggestion of result.suggestions) {
            const entry = batch.find(item => item.questionIndex === suggestion.questionIndex);
            if (entry) suggestions[importQuestionKey(entry.question)] = suggestion;
          }
        } catch (e) {
          failed = e instanceof Error ? e.message : 'AI 答案建议暂时不可用。';
          break;
        }
      }
      setAnswerSuggestions(current => ({ ...current, ...suggestions }));
      const suggested = Object.keys(suggestions).length;
      const note = `AI 为 ${suggested}/${pending.length} 道空答案题目生成了草稿；建议只有填入后才会进入本次导入，且会标记为待核验。`;
      const visibleWarnings = filterImportBatchScopeWarnings(warnings);
      setAiNote(visibleWarnings.length ? `${note} ${visibleWarnings.join(' ')}` : note);
      if (failed) setError(failed);
    } finally {
      setAiOrganizing(false); setAiAction(null);
    }
  };
  const reviewQuestionsWithAI = async () => {
    if (!draft?.rawText?.trim() || aiOrganizing || !draft.questions.length) return;
    setError(''); setAiNote(''); setAiOrganizing(true); setAiAction('review');
    const findingsByKey: Record<string, AIImportReviewFinding[]> = {};
    const warnings: string[] = [];
    let failed = '';
    const batches = Array.from({ length: Math.ceil(draft.questions.length / 30) }, (_, index) => draft.questions.slice(index * 30, (index + 1) * 30).map((question, offset) => ({ question, questionIndex: index * 30 + offset })));
    const allQuestionTitles = draft.questions.slice(0, 500).map((question, questionIndex) => ({ questionIndex, question: question.question, category: question.category }));
    try {
      for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
        setAiNote(`正在检查第 ${batchIndex + 1}/${batches.length} 批题目；AI 只会提出核对建议，不会自动改题。`);
        const batch = batches[batchIndex];
        try {
          const result = await api.reviewImportQuestions({
            fileName: fileName || '导入资料', direction: reviewDirection, sourceText: draft.rawText,
            questions: batch.map(({ question, questionIndex }) => ({ questionIndex, question: question.question, answer: question.answer, answerOrigin: question.tags.includes(AI_SUGGESTED_ANSWER_REVIEW_TAG) ? 'ai-pending' as const : question.answer.trim() ? 'provided' as const : 'missing' as const, category: question.category, type: question.type, sourceExcerpt: question.sourceExcerpt })),
            allQuestionTitles,
          });
          warnings.push(...result.warnings);
          for (const finding of result.findings) {
            const entry = batch.find(item => item.questionIndex === finding.questionIndex);
            if (entry) findingsByKey[importQuestionKey(entry.question)] = [...(findingsByKey[importQuestionKey(entry.question)] ?? []), finding];
          }
        } catch (e) {
          failed = e instanceof Error ? e.message : 'AI 题目体检暂时不可用。';
          break;
        }
      }
      setQualityFindings(findingsByKey);
      const count = Object.values(findingsByKey).reduce((sum, items) => sum + items.length, 0);
      const note = count ? `AI 体检完成，发现 ${count} 条供你核对的建议；题目和答案都没有被修改。` : 'AI 体检完成，当前没有发现需要特别核对的问题。';
      const visibleWarnings = filterImportBatchScopeWarnings(warnings);
      setAiNote(visibleWarnings.length ? `${note} ${visibleWarnings.join(' ')}` : note);
      if (failed) setError(failed);
    } finally {
      setAiOrganizing(false); setAiAction(null);
    }
  };
  const acceptAnswerSuggestion = (index: number) => {
    if (!draft) return;
    const question = draft.questions[index];
    if (!question) return;
    const key = importQuestionKey(question);
    const suggestion = answerSuggestions[key];
    if (!suggestion) return;
    const nextQuestion = applyAISuggestedAnswer(question, suggestion.answer);
    if (nextQuestion === question) return;
    setAppliedSuggestions(items => ({ ...items, [key]: true }));
    setDraft({ ...draft, questions: draft.questions.map((item, itemIndex) => itemIndex === index ? nextQuestion : item) });
  };
  const update = (index: number, field: 'question' | 'answer' | 'category' | 'type', value: string) => setDraft(current => current && ({ ...current, questions: current.questions.map((q, i) => {
    if (i !== index) return q;
    return { ...q, [field]: field === 'type' ? value as QuestionType : value };
  }) }));
  const remove = (index: number) => { setAnswerSuggestions({}); setAppliedSuggestions({}); setQualityFindings({}); setDraft(current => current && ({ ...current, questions: current.questions.filter((_, i) => i !== index) })); };
  const save = async () => {
    if (!draft?.questions.length) return;
    setBusy(true); setError('');
    try { const result = await api.importBook({ title: draft.title || '我的面试题', sourceName: fileName || '粘贴文本', description: reviewDirection.trim(), practiceGroupSize: learningPlan.practiceGroupSize, initialPreparationGroups: learningPlan.initialPreparationGroups, questions: draft.questions }); onDone(result.book.id, result.preparationQueued, result.duplicate, { practiceGroupSize: result.book.practiceGroupSize ?? learningPlan.practiceGroupSize, initialPreparationGroups: result.book.initialPreparationGroups ?? learningPlan.initialPreparationGroups }); }
    catch (e) { setError(e instanceof Error ? e.message : '导入失败，请重试。'); }
    finally { setBusy(false); }
  };
  const pasteText = async () => { const file = new File([paste], '粘贴的题目.txt', { type: 'text/plain' }); await parseFile(file); setPasteOpen(false); };
  const appendQuestion = () => { setAnswerSuggestions({}); setAppliedSuggestions({}); setQualityFindings({}); setDraft(current => current && ({ ...current, questions: [...current.questions, { question: '', answer: '', category: '未分类', type: 'knowledge', sourceExcerpt: '', tags: [] }] })); };
  const prewarmCount = draft ? Math.min(draft.questions.length, learningPlan.practiceGroupSize * learningPlan.initialPreparationGroups) : 0;
  const missingAnswerCount = draft?.questions.filter((question) => !question.answer.trim()).length ?? 0;
  const categoryCounts = draft ? [...draft.questions.reduce((counts, question) => counts.set(question.category || '未分类', (counts.get(question.category || '未分类') ?? 0) + 1), new Map<string, number>())] : [];
  const questionTexts = draft?.questions.map((question) => question.question) ?? [];
  const questionReviewItems = draft ? draft.questions.map((question, index) => ({ index, issues: reviewIssuesForQuestion(question.question, questionTexts, index) })).filter((item) => item.issues.length > 0) : [];
  return <div className="page-stack import-page">
    <button className="back-link" onClick={onCancel}><ArrowLeft size={16}/> 返回题库</button>
    <input ref={inputRef} type="file" accept=".docx,.doc,.pdf,.ppt,.pptx,.txt,.md,.csv,.tsv,.html,.htm,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff" hidden disabled={busy || aiOrganizing} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void parseFile(file); }}/>
    <div className="page-title"><span className="title-icon"><UploadCloud size={21}/></span><div><div className="eyebrow">整理成个人题卡</div><h1>导入面试题</h1><p>每次导入都会单独成为一本题库，之后可切换不同复习方向。</p></div></div>
    {!draft && <>
      <div className="surface-card import-guide"><div className="import-guide-icon"><FileText size={22}/></div><div><b>支持多种常见格式</b><p>DOCX 本机解析；DOC、PDF、PPT、扫描件和图片走 DeepSeek OCR；另支持 TXT、Markdown、CSV、TSV、HTML 与粘贴文本。</p></div></div>
        <button className="dropzone" disabled={busy} onClick={() => inputRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !busy) void parseFile(f); }}><span className="upload-art"><UploadCloud size={26}/></span><b>拖入文件，或点击选择</b><small>单个文件最多 10 MB · 选择 OCR 格式文件后会发送至 DeepSeek</small>{busy && <span className="inline-loading"><LoaderCircle size={16} className="spin"/> 正在解析文档…</span>}</button>
      <div className="compat-note"><AlertCircle size={16}/><span>扫描件、PDF、旧版 .doc、PPT 和图片会调用 DeepSeek OCR；需配置 API Key，识别结果需逐题核对且可能产生费用。Word 图片型文档可开启图文混排识别。</span></div>
        <div className="ocr-option"><label><input type="checkbox" disabled={!configured} checked={richLayout} onChange={e=>setRichLayout(e.target.checked)}/> 文档含图表或截图，连同版面一起识别</label><small>OCR 按页计费；选择 OCR 文件后会发送到 DeepSeek。{!configured&&<span>未配置 API Key，OCR 暂不可用；DOCX、TXT、Markdown、CSV、TSV 和粘贴文本仍可本机处理。</span>}</small></div><div className="paste-divider"><span/>或<span/></div><button className="button button-secondary paste-button" onClick={() => setPasteOpen(true)}><Plus size={16}/> 直接粘贴题目文本</button>
      {error && <div className="error-banner"><AlertCircle size={16}/>{error}</div>}
      <div className="format-grid"><div><b>Word / PDF / 图片</b><span>DOCX 本机解析，DOC/PDF/PPT/图片走 OCR</span></div><div><b>.txt / .md</b><span>适合简洁的题目列表</span></div><div><b>粘贴文本</b><span>快速添加少量问题</span></div></div>
    </>}
    {draft && <>
      <div className="import-summary"><span className="file-pill"><FileText size={15}/>{fileName}</span><span className="detected-count">识别到 <b>{draft.questions.length}</b> 道可用题</span>{draft.quality && (draft.quality.dropped > 0 || draft.quality.duplicates > 0) && <small className="import-quality-count">已过滤无效 {draft.quality.dropped} 条 · 合并重复 {draft.quality.duplicates} 条</small>}<button className="text-button" onClick={() => inputRef.current?.click()} disabled={busy || aiOrganizing}>换个文件</button></div>
      {configured && draft.rawText && <section className="surface-card import-ai-assist" aria-label="AI 导入整理">
        <div className="import-ai-assist-copy"><span className="import-ai-assist-icon"><Sparkles size={17}/></span><div><b>AI 导入助手</b><p>本机解析先生成预览。点击任一操作后，会把整份原文和相关题目发送给 DeepSeek；结果只作为建议展示，未经你确认不会改题或写入题库。</p>{aiNote && <small role="status">{aiNote}</small>}</div></div>
        <div className="import-ai-assist-tools">
          <button type="button" className="button button-secondary button-small" onClick={() => void organizeWithAI()} disabled={busy || aiOrganizing || !draft.questions.length && !draft.rawText.trim()}>{aiOrganizing && aiAction === 'organize' ? <><LoaderCircle size={15} className="spin"/> 正在核对…</> : <><Sparkles size={15}/> 检查漏题与答案出处</>}</button>
          <button type="button" className="button button-secondary button-small" onClick={() => void suggestMissingAnswers()} disabled={busy || aiOrganizing || !missingAnswerCount}>{aiOrganizing && aiAction === 'answers' ? <><LoaderCircle size={15} className="spin"/> 正在补答案…</> : <><Sparkles size={15}/> 为 {missingAnswerCount} 道空答案生成建议</>}</button>
          <button type="button" className="button button-secondary button-small" onClick={() => void reviewQuestionsWithAI()} disabled={busy || aiOrganizing || !draft.questions.length}>{aiOrganizing && aiAction === 'review' ? <><LoaderCircle size={15} className="spin"/> 正在体检…</> : <><AlertCircle size={15}/> 题目质量体检</>}</button>
        </div>
      </section>}
      {!configured && draft.rawText && <div className="import-ai-assist import-ai-assist-offline"><div className="import-ai-assist-copy"><span className="import-ai-assist-icon"><FileText size={17}/></span><div><b>本机整理模式</b><p>本机可检查重复题、异常选项和缺失内容，也可预览、编辑并导入。配置 DeepSeek 后，还能检查漏题、生成待核验答案草稿和审查题目质量。</p></div></div></div>}
      <div className="import-preview-meta">
        <div className="import-category-summary" aria-label="分类题目数量"><b>分类分布</b>{categoryCounts.map(([category, count]) => <span key={category}>{category}<strong>{count}</strong></span>)}</div>
        {missingAnswerCount > 0 && <p className="import-answer-notice"><AlertCircle size={15}/><span><b>{missingAnswerCount}</b> 道题没有官方参考答案。仍可导入和练习；AI 给出的建议答案会标明“待核验”。</span></p>}
        {questionReviewItems.length > 0 && <div className="import-issue-jump"><b>需要核对 {questionReviewItems.length} 题</b>{questionReviewItems.slice(0, 8).map(({ index, issues }) => <button type="button" key={index} onClick={() => document.getElementById(`import-question-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>第 {index + 1} 题 · {issues[0]}</button>)}{questionReviewItems.length > 8 && <small>另有 {questionReviewItems.length - 8} 题，请在预览列表中查看。</small>}</div>}
      </div>
      <div className="surface-card import-title-field"><label htmlFor="book-title">资料名称</label><input id="book-title" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="例如：前端开发复习资料" maxLength={120} disabled={aiOrganizing || busy}/></div>
      <div className="surface-card import-title-field import-direction-field"><label htmlFor="review-direction">复习方向 <small>选填</small></label><input id="review-direction" value={reviewDirection} onChange={e => setReviewDirection(e.target.value)} placeholder="例如：React、浏览器原理与性能优化" maxLength={500} disabled={aiOrganizing || busy}/><p>切换资料时会显示这条方向，帮助你区分不同题库。</p></div>
      <section className="surface-card import-learning-plan" aria-labelledby="import-learning-plan-title">
        <div className="import-learning-plan-heading"><span className="import-learning-plan-icon"><Layers3 size={19}/></span><div><h2 id="import-learning-plan-title">练习节奏与 AI 预热</h2><p>导入时一起确定分组方式和 AI 练习包的准备进度。</p></div></div>
        <div className="learning-plan-controls import-learning-plan-controls">
          <label><span><b>每组练习题数</b><small>每完成一组，就自动准备下一组</small></span><select value={learningPlan.practiceGroupSize} onChange={event => setLearningPlan(plan => ({ ...plan, practiceGroupSize: Number(event.target.value) as LearningPlan['practiceGroupSize'] }))} disabled={planLoading || busy}><option value={3}>3 题 / 组</option><option value={5}>5 题 / 组</option><option value={8}>8 题 / 组</option><option value={10}>10 题 / 组</option></select></label>
          <label><span><b>导入后预热几组</b><small>AI 提前生成讲解、练习与追问</small></span><select value={learningPlan.initialPreparationGroups} onChange={event => setLearningPlan(plan => ({ ...plan, initialPreparationGroups: Number(event.target.value) as LearningPlan['initialPreparationGroups'] }))} disabled={planLoading || busy}><option value={0}>暂不预热</option><option value={1}>1 组</option><option value={2}>2 组</option><option value={3}>3 组</option></select></label>
        </div>
        <div className="import-learning-plan-summary"><Sparkles size={15}/><span>{configured ? <>导入后预热 <b>{prewarmCount}</b> 道题（{learningPlan.practiceGroupSize} 题/组 × {learningPlan.initialPreparationGroups} 组，按题目总数封顶）</> : <>配置 AI 后预热 <b>{prewarmCount}</b> 道题（当前不会发起 AI 请求）</>}</span></div>
        <p className="import-learning-plan-note">AI 练习包生成后可直接开始练习；资料未提供官方答案的题目，会将 AI 建议标为“待核验”。{!configured && <span> 尚未配置 API Key，题库仍可正常导入；练习时会使用本地资料，配置后可再生成 AI 理解内容。</span>}</p>
      </section>
      {draft.warnings.length > 0 && <div className="warning-banner"><AlertCircle size={17}/><div>{draft.warnings.map(w => <p key={w}>{w}</p>)}</div></div>}
      {draft.unrecognized.length > 0 && <details className="import-unrecognized"><summary>查看未识别原文（{draft.unrecognized.length} 段）</summary><ul>{draft.unrecognized.slice(0, 20).map((text, index) => <li key={`${index}-${text}`}>{text}</li>)}</ul>{draft.unrecognized.length > 20 && <small>另有 {draft.unrecognized.length - 20} 段未展开；原文不会被自动丢弃。</small>}</details>}
      <div className="preview-heading"><div><h2>识别预览</h2><p>逐题检查并修正分类、题目和答案。</p></div><button className="button button-secondary button-small" onClick={appendQuestion} disabled={busy || aiOrganizing}><Plus size={15}/> 添加题目</button></div>
      <div className="preview-list">{draft.questions.map((q, i) => {
        const issues = reviewIssuesForQuestion(q.question, questionTexts, i);
        const key = importQuestionKey(q);
        const suggestion = answerSuggestions[key];
        const findings = qualityFindings[key] ?? [];
        const aiAnswerPendingReview = q.tags.includes(AI_SUGGESTED_ANSWER_REVIEW_TAG);
        const basisLabel = suggestion?.basis === 'source' ? '原文支持 · 待核验' : suggestion?.basis === 'experience-outline' ? '真实经历提纲' : '通用建议 · 待核验';
        return <article id={`import-question-${i}`} className="preview-card" key={i}>
          <div className="preview-card-head"><span className="question-number">{String(i + 1).padStart(2, '0')}</span><input aria-label={`第${i+1}题分类`} value={q.category} onChange={e => update(i, 'category', e.target.value)} placeholder="分类" disabled={aiOrganizing || busy}/><select className="preview-card-type" aria-label={`第${i+1}题类型`} value={q.type} onChange={e => update(i, 'type', e.target.value)} disabled={aiOrganizing || busy}><option value="knowledge">知识题</option><option value="scenario">情景题</option><option value="experience">经历题</option><option value="other">其他</option></select><button className="icon-button danger" title="移除题目" onClick={() => remove(i)} disabled={aiOrganizing || busy}><Trash2 size={16}/></button></div>
          {issues.length > 0 && <p className="import-question-issue"><AlertCircle size={14}/>{issues.join('；')}。请对照原文检查，系统不会自动删改。</p>}
          {findings.map((finding, findingIndex) => <aside className="import-quality-finding" key={`${finding.issue}-${findingIndex}`}><b>{reviewIssueLabels[finding.issue]}</b><p>{finding.summary}</p>{finding.relatedQuestionIndices.length > 0 && <small>相关题号：{finding.relatedQuestionIndices.map(index => index + 1).join('、')}</small>}{finding.evidenceExcerpt && <blockquote>原文依据：{finding.evidenceExcerpt}</blockquote>}<small>可核对：{finding.suggestion}</small></aside>)}
          <label>题目<textarea value={q.question} onChange={e => update(i, 'question', e.target.value)} rows={2} placeholder="输入面试题" disabled={aiOrganizing || busy}/></label>
          {suggestion && <aside className="import-ai-suggestion"><div className="import-ai-suggestion-heading"><Sparkles size={15}/><b>AI 答案草稿</b><span>{basisLabel}</span></div><p>{suggestion.answer}</p>{suggestion.basis === 'source' && suggestion.evidenceExcerpt && <blockquote>原文依据：{suggestion.evidenceExcerpt}</blockquote>}{suggestion.caution && <small>{suggestion.caution}</small>}<button type="button" className="button button-secondary button-small" onClick={() => acceptAnswerSuggestion(i)} disabled={aiAnswerPendingReview || Boolean(q.answer.trim()) || busy || aiOrganizing}>{appliedSuggestions[key] ? '已填入待核验草稿' : aiAnswerPendingReview ? '已标记待核验' : q.answer.trim() ? '已有答案，未覆盖' : '填入答案草稿'}</button></aside>}
          <label>{aiAnswerPendingReview ? '参考答案（AI 建议 · 待核验）' : '参考答案（可选）'}<textarea value={q.answer} onChange={e => update(i, 'answer', e.target.value)} rows={3} placeholder="无官方答案可留空；可选用 AI 建议草稿，并在导入后核验" disabled={aiOrganizing || busy}/></label>
          {aiAnswerPendingReview && <small className="import-ai-draft-note">此答案由 AI 生成，已作为待核验草稿标记；不会被当作原资料答案。</small>}
        </article>;
      })}</div>
      {draft.questions.length === 0 && <div className="empty-state">题目列表为空。点击“添加题目”手动录入。</div>}
      {error && <div className="error-banner"><AlertCircle size={16}/>{error}</div>}
      <div className="import-actions"><button className="button button-secondary" onClick={onCancel} disabled={busy || aiOrganizing}>取消</button><button className="button button-primary" onClick={() => void save()} disabled={busy || aiOrganizing || !draft.questions.length || draft.questions.some(q => !q.question.trim())}>{busy || aiOrganizing ? <LoaderCircle size={17} className="spin"/> : <Check size={17}/>} 导入 {draft.questions.length} 道题 <ArrowRight size={16}/></button></div>
    </>}
    {pasteOpen && <div className="modal-backdrop" role="presentation" onClick={() => setPasteOpen(false)}><div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="paste-title" onClick={e => e.stopPropagation()}><div className="modal-head"><div><div className="eyebrow">快速添加</div><h2 id="paste-title">粘贴题目内容</h2></div><button className="icon-button" onClick={() => setPasteOpen(false)}>×</button></div><p className="muted">可粘贴带编号的题目或问答内容，解析后可逐项修改。</p><textarea className="paste-area" value={paste} onChange={e => setPaste(e.target.value)} rows={10} placeholder={'一、网络基础\n1. 什么是 DHCP？\n2. 如何排查无法上网？'} autoFocus/><div className="modal-actions"><button className="button button-secondary" onClick={() => setPasteOpen(false)}>取消</button><button className="button button-primary" onClick={() => void pasteText()} disabled={!paste.trim()}>解析文本 <ArrowRight size={16}/></button></div></div></div>}
  </div>;
}
