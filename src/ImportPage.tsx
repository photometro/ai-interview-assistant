import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Check, FileText, LoaderCircle, Plus, Trash2, UploadCloud, Layers3, Sparkles } from 'lucide-react';
import { api, type LearningPlan } from './lib/api';
import { parseDocument, type ParsedDocument } from './lib/importDocument';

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

export function ImportPage({ onDone, onCancel, configured }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<ParsedDocument | null>(null);
  const [fileName, setFileName] = useState('');
  const [reviewDirection, setReviewDirection] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paste, setPaste] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false); const [richLayout,setRichLayout]=useState(false);
  const [learningPlan, setLearningPlan] = useState<LearningPlan>({ practiceGroupSize: 5, initialPreparationGroups: 1 });
  const [planLoading, setPlanLoading] = useState(true);
  useEffect(() => { let alive = true; void api.getSettings().then(settings => alive && setLearningPlan({ practiceGroupSize: settings.practiceGroupSize, initialPreparationGroups: settings.initialPreparationGroups })).catch(() => undefined).finally(() => alive && setPlanLoading(false)); return () => { alive = false; }; }, []);
  const parseFile = async (file: File) => {
    setError(''); setBusy(true);
    try { const ext=file.name.split('.').pop()?.toLowerCase()??'';const needsOcr=['doc','pdf','ppt','pptx','png','jpg','jpeg','webp','gif','bmp','tiff'].includes(ext);if(needsOcr&&!configured)throw new Error('该格式需要 DeepSeek OCR。先配置 API Key，或在 Word/WPS 中另存为 .docx。');let result:ParsedDocument;if(needsOcr){const ocr=await api.ocrFile(file,richLayout?'rich_layout_recognition':'text_recognition');const cleanedOcr=ocr.text.replace(/<｜[^｜]*｜>/g,' ').replace(/\[\[\s*\d{1,4}\s*,\s*\d{1,4}\s*,\s*\d{1,4}\s*,\s*\d{1,4}\s*\]\]/g,' ').replace(/[ \t]+/g,' ');result=await parseDocument(new File([cleanedOcr],file.name.replace(/\.[^.]+$/,'.txt'),{type:'text/plain'}));result.warnings.unshift(`OCR 已读取 ${ocr.pageCount} 页，请逐题检查识别结果。`);if(ocr.pages.some(p=>p.finishReason==='length'))result.warnings.push('部分页面达到输出长度上限，可能存在截断；请对照原文件补全。');}else result=await parseDocument(file);setFileName(file.name);setReviewDirection('');setDraft(result);if(!result.questions.length)setError(result.warnings[0]??'没有自动识别到题目，请检查格式或手动添加。'); }
    catch (e) { setError(e instanceof Error ? e.message : '读取文件失败。'); }
    finally { setBusy(false); }
  };
  const update = (index: number, field: 'question' | 'answer' | 'category', value: string) => setDraft(current => current && ({ ...current, questions: current.questions.map((q, i) => {
    if (i !== index) return q;
    const next = { ...q, [field]: value };
    if (field === 'question' || field === 'answer') {
      const question = field === 'question' ? value : q.question;
      const answer = field === 'answer' ? value : q.answer;
      next.sourceExcerpt = [question, answer.trim() ? `参考答案：${answer}` : ''].filter(Boolean).join('\n');
    }
    return next;
  }) }));
  const remove = (index: number) => setDraft(current => current && ({ ...current, questions: current.questions.filter((_, i) => i !== index) }));
  const save = async () => {
    if (!draft?.questions.length) return;
    setBusy(true); setError('');
    try { const result = await api.importBook({ title: draft.title || '我的面试题', sourceName: fileName || '粘贴文本', description: reviewDirection.trim(), practiceGroupSize: learningPlan.practiceGroupSize, initialPreparationGroups: learningPlan.initialPreparationGroups, questions: draft.questions }); onDone(result.book.id, result.preparationQueued, result.duplicate, { practiceGroupSize: result.book.practiceGroupSize ?? learningPlan.practiceGroupSize, initialPreparationGroups: result.book.initialPreparationGroups ?? learningPlan.initialPreparationGroups }); }
    catch (e) { setError(e instanceof Error ? e.message : '导入失败，请重试。'); }
    finally { setBusy(false); }
  };
  const pasteText = async () => { const file = new File([paste], '粘贴的题目.txt', { type: 'text/plain' }); await parseFile(file); setPasteOpen(false); };
  const appendQuestion = () => setDraft(current => current && ({ ...current, questions: [...current.questions, { question: '', answer: '', category: '未分类', type: 'knowledge', sourceExcerpt: '', tags: [] }] }));
  const prewarmCount = draft ? Math.min(draft.questions.length, learningPlan.practiceGroupSize * learningPlan.initialPreparationGroups) : 0;
  const missingAnswerCount = draft?.questions.filter((question) => !question.answer.trim()).length ?? 0;
  const categoryCounts = draft ? [...draft.questions.reduce((counts, question) => counts.set(question.category || '未分类', (counts.get(question.category || '未分类') ?? 0) + 1), new Map<string, number>())] : [];
  const questionTexts = draft?.questions.map((question) => question.question) ?? [];
  const questionReviewItems = draft ? draft.questions.map((question, index) => ({ index, issues: reviewIssuesForQuestion(question.question, questionTexts, index) })).filter((item) => item.issues.length > 0) : [];
  return <div className="page-stack import-page">
    <button className="back-link" onClick={onCancel}><ArrowLeft size={16}/> 返回题库</button>
    <input ref={inputRef} type="file" accept=".docx,.doc,.pdf,.ppt,.pptx,.txt,.md,.csv,.tsv,.html,.htm,.png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff" hidden disabled={busy} onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (file) void parseFile(file); }}/>
    <div className="page-title"><span className="title-icon"><UploadCloud size={21}/></span><div><div className="eyebrow">整理成个人题卡</div><h1>导入面试题</h1><p>每次导入都会单独成为一本题库，之后可切换不同复习方向。</p></div></div>
    {!draft && <>
      <div className="surface-card import-guide"><div className="import-guide-icon"><FileText size={22}/></div><div><b>支持多种常见格式</b><p>DOCX 本机解析；DOC、PDF、PPT、扫描件和图片走 DeepSeek OCR；另支持 TXT、Markdown、CSV、TSV、HTML 与粘贴文本。</p></div></div>
      <button className="dropzone" disabled={busy} onClick={() => inputRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f && !busy) void parseFile(f); }}><span className="upload-art"><UploadCloud size={26}/></span><b>拖入文件，或点击选择</b><small>建议小于 8 MB · OCR 文件会发送至 DeepSeek</small>{busy && <span className="inline-loading"><LoaderCircle size={16} className="spin"/> 正在解析文档…</span>}</button>
      <div className="compat-note"><AlertCircle size={16}/><span>扫描件、PDF、旧版 .doc、PPT 和图片会调用 DeepSeek OCR；需配置 API Key，识别结果需逐题核对且可能产生费用。Word 图片型文档可开启图文混排识别。</span></div>
      <div className="ocr-option"><label><input type="checkbox" checked={richLayout} onChange={e=>setRichLayout(e.target.checked)}/> 文档含图表或截图，连同版面一起识别</label><small>OCR 按页计费；文件会发送到 DeepSeek 处理。{!configured&&<span>未配置 API Key，请返回首页进入设置。</span>}</small></div><div className="paste-divider"><span/>或<span/></div><button className="button button-secondary paste-button" onClick={() => setPasteOpen(true)}><Plus size={16}/> 直接粘贴题目文本</button>
      {error && <div className="error-banner"><AlertCircle size={16}/>{error}</div>}
      <div className="format-grid"><div><b>Word / PDF / 图片</b><span>DOCX 本机解析，DOC/PDF/PPT/图片走 OCR</span></div><div><b>.txt / .md</b><span>适合简洁的题目列表</span></div><div><b>粘贴文本</b><span>快速添加少量问题</span></div></div>
    </>}
    {draft && <>
      <div className="import-summary"><span className="file-pill"><FileText size={15}/>{fileName}</span><span className="detected-count">识别到 <b>{draft.questions.length}</b> 道题</span><button className="text-button" onClick={() => inputRef.current?.click()} disabled={busy}>换个文件</button></div>
      <div className="import-preview-meta">
        <div className="import-category-summary" aria-label="分类题目数量"><b>分类分布</b>{categoryCounts.map(([category, count]) => <span key={category}>{category}<strong>{count}</strong></span>)}</div>
        {missingAnswerCount > 0 && <p className="import-answer-notice"><AlertCircle size={15}/><span><b>{missingAnswerCount}</b> 道题没有官方参考答案。仍可导入和练习；AI 给出的建议答案会标明“待核验”。</span></p>}
        {questionReviewItems.length > 0 && <div className="import-issue-jump"><b>需要核对 {questionReviewItems.length} 题</b>{questionReviewItems.slice(0, 8).map(({ index, issues }) => <button type="button" key={index} onClick={() => document.getElementById(`import-question-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>第 {index + 1} 题 · {issues[0]}</button>)}{questionReviewItems.length > 8 && <small>另有 {questionReviewItems.length - 8} 题，请在预览列表中查看。</small>}</div>}
      </div>
      <div className="surface-card import-title-field"><label htmlFor="book-title">资料名称</label><input id="book-title" value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="例如：前端开发复习资料" maxLength={120}/></div>
      <div className="surface-card import-title-field import-direction-field"><label htmlFor="review-direction">复习方向 <small>选填</small></label><input id="review-direction" value={reviewDirection} onChange={e => setReviewDirection(e.target.value)} placeholder="例如：React、浏览器原理与性能优化" maxLength={500}/><p>切换资料时会显示这条方向，帮助你区分不同题库。</p></div>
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
      <div className="preview-heading"><div><h2>识别预览</h2><p>逐题检查并修正分类、题目和答案。</p></div><button className="button button-secondary button-small" onClick={appendQuestion}><Plus size={15}/> 添加题目</button></div>
      <div className="preview-list">{draft.questions.map((q, i) => { const issues = reviewIssuesForQuestion(q.question, questionTexts, i); return <article id={`import-question-${i}`} className="preview-card" key={i}><div className="preview-card-head"><span className="question-number">{String(i + 1).padStart(2, '0')}</span><input aria-label={`第${i+1}题分类`} value={q.category} onChange={e => update(i, 'category', e.target.value)} placeholder="分类"/><button className="icon-button danger" title="移除题目" onClick={() => remove(i)}><Trash2 size={16}/></button></div>{issues.length > 0 && <p className="import-question-issue"><AlertCircle size={14}/>{issues.join('；')}。请对照原文检查，系统不会自动删改。</p>}<label>题目<textarea value={q.question} onChange={e => update(i, 'question', e.target.value)} rows={2} placeholder="输入面试题"/></label><label>参考答案（可选）<textarea value={q.answer} onChange={e => update(i, 'answer', e.target.value)} rows={3} placeholder="无官方答案可留空；之后生成的 AI 建议会标记待核验"/></label></article>; })}</div>
      {draft.questions.length === 0 && <div className="empty-state">题目列表为空。点击“添加题目”手动录入。</div>}
      {error && <div className="error-banner"><AlertCircle size={16}/>{error}</div>}
      <div className="import-actions"><button className="button button-secondary" onClick={onCancel}>取消</button><button className="button button-primary" onClick={() => void save()} disabled={busy || !draft.questions.length || draft.questions.some(q => !q.question.trim())}>{busy ? <LoaderCircle size={17} className="spin"/> : <Check size={17}/>} 导入 {draft.questions.length} 道题 <ArrowRight size={16}/></button></div>
    </>}
    {pasteOpen && <div className="modal-backdrop" role="presentation" onClick={() => setPasteOpen(false)}><div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="paste-title" onClick={e => e.stopPropagation()}><div className="modal-head"><div><div className="eyebrow">快速添加</div><h2 id="paste-title">粘贴题目内容</h2></div><button className="icon-button" onClick={() => setPasteOpen(false)}>×</button></div><p className="muted">可粘贴带编号的题目或问答内容，解析后可逐项修改。</p><textarea className="paste-area" value={paste} onChange={e => setPaste(e.target.value)} rows={10} placeholder={'一、网络基础\n1. 什么是 DHCP？\n2. 如何排查无法上网？'} autoFocus/><div className="modal-actions"><button className="button button-secondary" onClick={() => setPasteOpen(false)}>取消</button><button className="button button-primary" onClick={() => void pasteText()} disabled={!paste.trim()}>解析文本 <ArrowRight size={16}/></button></div></div></div>}
  </div>;
}
