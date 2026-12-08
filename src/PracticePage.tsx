import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, ChevronRight, ChevronUp, EyeOff, Heart, Lightbulb, LoaderCircle, RotateCcw, Send, Sparkles, Volume2 } from 'lucide-react';
import { api, type A2UIBlock, type A2UISurface, type LearningPackage, type LearningPresentation, type LearningTutorMessage, type Question } from './lib/api';
import { A2UISurfaceView, createA2UISurface, createOfflineLearningSurface } from './A2UIComponents';
import { resolveLearningPresentation, resolveLearningSurfacePlan } from './lib/learningPresentation';
import { AI_SUGGESTED_ANSWER_REVIEW_TAG } from './lib/importQuality';

type Props = { bookId?: string; categoryId?: string; reviewMode?: boolean; configured: boolean; onBack: () => void; onToast: (message: string) => void; onDone: () => void };
type Phase = 'learn' | 'recognize' | 'answer';
type AnswerAnalysis = { covered: string[]; additions: string[]; structure: string; caution: string[] };
type TutorThreadMessage = LearningTutorMessage & { modelContent?: string };
type TutorThreadTurn = { question: TutorThreadMessage | null; answer: TutorThreadMessage | null };

function tutorSurfaceKind(surface: A2UISurface | null): string {
  if (!surface) return '结构化解释';
  const component = surface.components.find((item) => item.component !== 'LearningSurface')?.component;
  const labels: Record<string, string> = {
    LearningCallout: '核心原理',
    LearningSteps: '步骤推演',
    LearningExample: '场景示例',
    LearningDecisionTree: '条件分支',
    LearningContrast: '边界对照',
    LearningChecklist: '判断清单',
    LearningRelationshipMap: '关系图解',
    LearningCoach: '主动思考',
    LearningQuestion: '概念追问',
    LearningPromptChoices: '继续探索',
  };
  return component ? labels[component] ?? '结构化解释' : '结构化解释';
}

export function PracticePage({ bookId, categoryId, reviewMode, configured, onBack, onToast, onDone }: Props) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [remainingQuestions, setRemainingQuestions] = useState<Question[]>([]);
  const [nextGroup, setNextGroup] = useState<Question[]>([]);
  const [nextGroupPreparing, setNextGroupPreparing] = useState(false);
  const [practiceGroupSize, setPracticeGroupSize] = useState(5);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>('learn');
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [analysis, setAnalysis] = useState<AnswerAnalysis | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [packageBusy, setPackageBusy] = useState(false);
  const [packageDrafts, setPackageDrafts] = useState<Record<string, LearningPackage>>({});
  const [packageErrors, setPackageErrors] = useState<Record<string, string>>({});
  const [, setPackageDismissed] = useState<Record<string, boolean>>({});
  const [packageGenerationFor, setPackageGenerationFor] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const [loading, setLoading] = useState(true);
  const [favorite, setFavorite] = useState(false);
  const [answerVerificationBusy, setAnswerVerificationBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState('');
  const [choiceChecked, setChoiceChecked] = useState(false);
  const [recognitionConfidence, setRecognitionConfidence] = useState<'ready' | 'uncertain' | ''>('');
  const [followUpAnswers, setFollowUpAnswers] = useState<Record<number, string>>({});
  const [followUpAnalyses, setFollowUpAnalyses] = useState<Record<number, AnswerAnalysis>>({});
  const [followUpBusy, setFollowUpBusy] = useState<number | null>(null);
  const [tutorMessagesByQuestion, setTutorMessagesByQuestion] = useState<Record<string, TutorThreadMessage[]>>({});
  const [tutorInput, setTutorInput] = useState('');
  const [activeCoachPromptsByQuestion, setActiveCoachPromptsByQuestion] = useState<Record<string, string>>({});
  const [inlineCoachQuestions, setInlineCoachQuestions] = useState<Record<string, boolean>>({});
  const [tutorBusyQuestions, setTutorBusyQuestions] = useState<Record<string, boolean>>({});
  const [tutorErrors, setTutorErrors] = useState<Record<string, string>>({});
  const [expansionOpen, setExpansionOpen] = useState(false);
  const [variantAdded, setVariantAdded] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const expansionPanelRef = useRef<HTMLDivElement | null>(null);
  const tutorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const learnCoachTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const currentQuestionIdRef = useRef<string | null>(null);
  const groupCompletionRef = useRef(false);
  const pendingNextGroupIdsRef = useRef<string[]>([]);

  useEffect(() => {
    const textarea = tutorTextareaRef.current;
    if (!textarea || !expansionOpen) return;
    const maxHeight = 144;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [tutorInput, activeCoachPromptsByQuestion, expansionOpen]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setPackageDrafts({});
    setPackageErrors({});
    setPackageDismissed({});
    const load = reviewMode
      ? Promise.all([api.getReview(bookId), bookId ? api.getBook(bookId) : Promise.resolve(null)]).then(([list, book]) => ({ list, groupSize: book?.book.practiceGroupSize ?? 5 }))
      : bookId
        ? api.getBook(bookId).then((book) => ({ list: categoryId ? book.questions.filter((question) => question.categoryId === categoryId) : book.questions, groupSize: book.book.practiceGroupSize ?? 5 }))
        : Promise.resolve({ list: [] as Question[], groupSize: 5 });
    load.then(({ list, groupSize }) => {
      if (!alive) return;
      const randomized = reviewMode ? list as Question[] : [...list as Question[]].sort(() => Math.random() - 0.5);
      const readyOrQueued = randomized.filter((question) => !reviewMode && Boolean(question.learningPackage || question.preparedLearningPackage || question.learningPreparationStatus === 'queued' || question.learningPreparationStatus === 'processing' || question.learningPreparationStatus === 'failed'));
      const preparedIds = new Set(readyOrQueued.map((question) => question.id));
      const ordered = [...readyOrQueued, ...randomized.filter((question) => !preparedIds.has(question.id))];
      const selected = ordered.slice(0, groupSize);
      setPracticeGroupSize(groupSize);
      setRemainingQuestions(ordered.slice(groupSize));
      setNextGroup([]);
      pendingNextGroupIdsRef.current = [];
      groupCompletionRef.current = false;
      const idsToQueue = !reviewMode ? selected.filter((question) => !question.learningPackage && !question.preparedLearningPackage && question.learningPreparationStatus !== 'failed').map((question) => question.id) : [];
      const queueIds = new Set(idsToQueue);
      setQuestions(selected.map((question) => queueIds.has(question.id) ? { ...question, learningPreparationStatus: 'queued', learningPreparationError: null } : question));
      if (idsToQueue.length) {
        void api.queueLearningPreparations(idsToQueue).then(({ preparations }) => {
          if (!alive) return;
          const byId = new Map(preparations.map((preparation) => [preparation.questionId, preparation]));
          setQuestions((items) => items.map((question) => {
            const preparation = byId.get(question.id);
            return preparation ? { ...question, learningPackage: preparation.package ?? question.learningPackage, learningPreparationStatus: preparation.status, learningPreparationError: preparation.error, preparedLearningPackage: preparation.status === 'ready' ? null : preparation.package } : question;
          }));
        }).catch((error) => {
          if (!alive) return;
          const message = error instanceof Error ? error.message : '后台预生成暂不可用。';
          setQuestions((items) => items.map((question) => queueIds.has(question.id) ? { ...question, learningPreparationStatus: 'failed', learningPreparationError: message } : question));
          setPackageErrors((items) => Object.fromEntries([...Object.entries(items), ...idsToQueue.map((questionId) => [questionId, message])]));
        });
      }
      setIndex(0);
      setPhase('learn');
      setFinished(false);
    }).catch((error) => onToast(error.message)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [bookId, categoryId, reviewMode]);

  const current = questions[index];
  currentQuestionIdRef.current = current?.id ?? null;
  const verifyCurrentSuggestedAnswer = async () => {
    if (!current || !current.tags.includes(AI_SUGGESTED_ANSWER_REVIEW_TAG) || answerVerificationBusy) return;
    const tags = current.tags.filter((tag) => tag !== AI_SUGGESTED_ANSWER_REVIEW_TAG);
    setAnswerVerificationBusy(true);
    try {
      await api.updateQuestion(current.id, { question: current.question, answer: current.answer, tags });
      setQuestions((items) => items.map((question) => question.id === current.id ? { ...question, tags } : question));
      onToast('已记录为你核验过的答案。');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '保存核验状态失败，请重试。');
    } finally {
      setAnswerVerificationBusy(false);
    }
  };
  const preparationPollIds = useMemo(() => questions.filter((question) => !question.learningPackage && (question.learningPreparationStatus === 'queued' || question.learningPreparationStatus === 'processing')).map((question) => question.id).join(','), [questions]);
  useEffect(() => {
    if (!preparationPollIds || !configured || reviewMode) return;
    let alive = true;
    const questionIds = preparationPollIds.split(',');
    const refreshPreparations = async () => {
      try {
        const { preparations } = await api.getLearningPreparations(questionIds);
        if (!alive) return;
        const byId = new Map(preparations.map((preparation) => [preparation.questionId, preparation]));
        setQuestions((items) => items.map((question) => {
          const preparation = byId.get(question.id);
          return preparation ? { ...question, learningPackage: preparation.package ?? question.learningPackage, learningPreparationStatus: preparation.status, learningPreparationError: preparation.error, preparedLearningPackage: preparation.status === 'ready' ? null : preparation.package } : question;
        }));
        setPackageErrors((items) => {
          const next = { ...items };
          for (const preparation of preparations) {
            if (preparation.status === 'failed') next[preparation.questionId] = preparation.error || 'AI 后台预生成失败，请重试。';
            else if (preparation.status === 'ready') delete next[preparation.questionId];
          }
          return next;
        });
      } catch { /* Keep the last status; the next poll can recover from a temporary local API error. */ }
    };
    void refreshPreparations();
    const timer = window.setInterval(() => void refreshPreparations(), 2500);
    return () => { alive = false; window.clearInterval(timer); };
  }, [preparationPollIds, configured, reviewMode]);
  useEffect(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setReading(false);
    setAnswer('');
    setRevealed(false);
    setAnalysis(null);
    setSelectedChoice('');
    setChoiceChecked(false);
    setRecognitionConfidence('');
    setFollowUpAnswers({});
    setFollowUpAnalyses({});
    setFollowUpBusy(null);
    setTutorInput('');
    setExpansionOpen(false);
    setVariantAdded(false);
    setFavorite(current?.isFavorite ?? false);
  }, [current?.id]);

  useEffect(() => {
    if (!expansionOpen) return;
    const frame = window.requestAnimationFrame(() => expansionPanelRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' }));
    return () => window.cancelAnimationFrame(frame);
  }, [expansionOpen, phase, current?.id]);

  const currentPackageDraft = current ? packageDrafts[current.id] ?? null : null;
  const activePackage = currentPackageDraft ?? current?.learningPackage ?? current?.preparedLearningPackage ?? null;
  const currentPackageError = current && !activePackage ? packageErrors[current.id] ?? current.learningPreparationError ?? null : null;
  const packageGenerating = Boolean(current && packageBusy && packageGenerationFor === current.id);
  const preparationStatus = current?.learningPreparationStatus ?? null;
  const nextGroupPendingCount = nextGroup.filter((question) => !question.learningPackage && !question.preparedLearningPackage && (question.learningPreparationStatus === 'queued' || question.learningPreparationStatus === 'processing')).length;
  const nextGroupFailedCount = nextGroup.filter((question) => !question.learningPackage && !question.preparedLearningPackage && question.learningPreparationStatus === 'failed').length;
  const currentTutorMessages = current ? tutorMessagesByQuestion[current.id] ?? [] : [];
  const tutorTurns = currentTutorMessages.reduce<TutorThreadTurn[]>((turns, message) => {
    if (message.role === 'user') turns.push({ question: message, answer: null });
    else {
      const latestTurn = turns[turns.length - 1];
      if (latestTurn && !latestTurn.answer) latestTurn.answer = message;
      else turns.push({ question: null, answer: message });
    }
    return turns;
  }, []);
  const currentTutorBusy = current ? Boolean(tutorBusyQuestions[current.id]) : false;
  const currentTutorError = current ? tutorErrors[current.id] ?? null : null;
  const activeCoachPrompt = current ? activeCoachPromptsByQuestion[current.id] ?? '' : '';
  const inlineCoachInteraction = current ? Boolean(inlineCoachQuestions[current.id]) : false;
  const latestTutorAssistantMessage = [...currentTutorMessages].reverse().find((message) => message.role === 'assistant') ?? null;
  const presentation: LearningPresentation = resolveLearningPresentation(activePackage, current);
  const learningSurfacePlan = resolveLearningSurfacePlan(activePackage, current);
  const a2uiLearningSurface = createA2UISurface('本题理解', learningSurfacePlan.blocks, `${current?.id ?? 'question'}-learning`, learningSurfacePlan.rationale, learningSurfacePlan.inferenceNote);
  const a2uiTutorStartSurface = createA2UISurface('继续探索本题', [{
    type: 'prompt-choices',
    title: '选择一种方式继续理解',
    body: '',
    choices: [
      { label: '换个简单说法', prompt: '请用不超过 160 字、少术语的方式解释本题，帮我抓住关键判断为什么成立。沿用资料里的步骤数量，不要把现有步骤拆成新的编号；不要逐项复述理解卡，也不要扩写成清单。' },
      { label: '看一个实际例子', prompt: '请基于本题已有资料，构造一个具体但不引入无依据事实的例子，逐步说明它如何体现本题的关键判断。' },
      { label: '讲清判断边界', prompt: '请结合本题说明关键判断成立的条件、边界和不适用情况，优先用对照方式展示；资料没有给出的单位流程或规则要标为待核实，不要向我提问或测验。' },
    ],
  }], `${current?.id ?? 'question'}-tutor-start`);
  const referenceAnswer = current?.answer || activePackage?.suggestedAnswer || '';
  const currentAnswerIsUnverifiedAI = Boolean(current?.tags.includes(AI_SUGGESTED_ANSWER_REVIEW_TAG));
  const hasDistinctMemoryCue = Boolean(activePackage?.memoryCue && !(presentation.mode === 'relationships' && presentation.takeaway.trim() === activePackage.memoryCue.trim()));
  const offlineLearningSurface = createOfflineLearningSurface({ id: current?.id, question: current?.question, answer: current?.answer, sourceExcerpt: current?.sourceExcerpt });
  const answerSelfCheck = current?.type === 'experience'
    ? ['讲的是自己真实参与的经历', '行动、判断和结果之间有关联']
    : current?.type === 'scenario'
      ? ['先回应题目中的核心情况', '关键判断有资料或证据支撑', '说明如何确认结果']
      : ['先解释本题的核心概念或结论', '补充适用条件、边界或例子', '说明判断依据或验证方式'];
  const a2uiAnswerSurface = createA2UISurface('组织回答的支架', [
      { type: 'callout', title: '建议表达路线', body: activePackage?.answerStructure || (current?.type === 'experience' ? '交代真实背景与目标，再说明你做出的行动和判断，最后补充结果与复盘。' : '先说清核心观点，再结合题目补充依据、适用边界或验证方式。'), tone: 'practice' },
      { type: 'checklist', title: '说完后自查', items: answerSelfCheck },
    ], `${current?.id ?? 'question'}-answer-scaffold`);
  const a2uiFeedbackBlocks: A2UIBlock[] = analysis ? [
    ...(analysis.covered.length ? [{ type: 'checklist' as const, title: '回答里已经覆盖', items: analysis.covered }] : []),
    ...(analysis.additions.length ? [{ type: 'callout' as const, title: '下一步最值得补充', body: analysis.additions.join('；'), tone: 'practice' as const }] : []),
    ...(analysis.structure ? [{ type: 'callout' as const, title: '表达建议', body: analysis.structure, tone: 'insight' as const }] : []),
    ...(analysis.caution.length ? [{ type: 'callout' as const, title: '需要核实', body: analysis.caution.join('；'), tone: 'caution' as const }] : []),
  ] : [];
  const a2uiFeedbackSurface: A2UISurface | null = analysis ? createA2UISurface('这次回答的 AI 反馈', a2uiFeedbackBlocks.length ? a2uiFeedbackBlocks : [{ type: 'callout', title: '继续练习', body: '这次回答没有识别到明确的覆盖点；试着补充具体动作、判断依据或结果。', tone: 'practice' }], `${current?.id ?? 'question'}-answer-feedback`) : null;
  const learningPointContext = (activePackage?.keyPoints ?? []).map((point, index) => {
    const lines = [`${index + 1}. ${point}`];
    const detail = activePackage?.keyPointDetails?.[index];
    const reason = activePackage?.keyPointReasons?.[index];
    const check = activePackage?.keyPointChecks?.[index];
    if (detail) lines.push(`怎么做：${detail}`);
    if (reason) lines.push(`为什么：${reason}`);
    if (check) lines.push(`核对信号：${check}`);
    return lines.join('；');
  }).join('\n');
  const selectedOption = activePackage?.quiz?.options.find((option) => option.id === selectedChoice);
  const recognitionReady = activePackage?.quiz ? Boolean(selectedChoice && choiceChecked) : Boolean(recognitionConfidence);

  const speak = async () => {
    if (!current) return;
    if (reading && audioRef.current) {
      audioRef.current.pause(); audioRef.current = null; setReading(false); return;
    }
    try {
      setReading(true);
      const blob = await api.synthesize(current.question);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url); audioRef.current = audio;
      const release = () => { URL.revokeObjectURL(url); audioRef.current = null; setReading(false); };
      audio.onended = release; audio.onerror = release; await audio.play();
    } catch (error) { setReading(false); onToast(error instanceof Error ? error.message : '语音合成失败'); }
  };

  const askCoach = async () => {
    if (!current || !answer.trim()) { onToast('先写下你的回答，再请 AI 教练分析。'); return; }
    if (!configured) { onToast('配置 DeepSeek 后即可获得回答点评。'); return; }
    setAiBusy(true);
    try {
      const reference = [referenceAnswer ? `题库参考答案：${referenceAnswer}` : '', activePackage?.purpose ? `面试官想验证：${activePackage.purpose}` : '', activePackage?.answerStructure ? `建议回答路线：${activePackage.answerStructure}` : '', learningPointContext].filter(Boolean).join('\n');
      const result = await api.analyzeAnswer({ question: current.question, answer, reference });
      setAnalysis(result.analysis);
    } catch (error) { onToast(error instanceof Error ? error.message : 'AI 分析失败'); }
    finally { setAiBusy(false); }
  };

  const generatePackage = async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!current) return;
    if (!configured) { onToast('请返回首页右上角设置，配置 DeepSeek API Key 后再生成 AI 练习内容。'); return; }
    const questionId = current.id;
    setPackageErrors((errors) => { const next = { ...errors }; delete next[questionId]; return next; });
    setPackageDismissed((items) => { const next = { ...items }; delete next[questionId]; return next; });
    setPackageGenerationFor(questionId);
    setFollowUpAnswers({});
    setFollowUpAnalyses({});
    setPackageBusy(true);
    try {
      const generated = await api.generateLearningPackage(questionId);
      setQuestions((items) => items.map((question) => question.id === questionId ? { ...question, learningPackage: generated, preparedLearningPackage: null, learningPreparationStatus: 'ready', learningPreparationError: null } : question));
      setPackageDrafts((drafts) => { const next = { ...drafts }; delete next[questionId]; return next; });
      if (!silent) onToast('AI 练习包已自动保存，可直接用于本题；内容标记为 AI 生成，未经人工核验。');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI 生成失败，请检查接口后重试。';
      setPackageErrors((errors) => ({ ...errors, [questionId]: message }));
      if (!silent) onToast(`AI 生成失败：${message}`);
    }
    finally {
      setPackageBusy(false);
      setPackageGenerationFor(null);
    }
  };

  const askTutor = async (prompt = tutorInput, displayContent = prompt, retryInput = prompt): Promise<boolean> => {
    const content = prompt.trim();
    if (!current || !content || tutorBusyQuestions[current.id]) return false;
    if (!configured) { onToast('配置 DeepSeek 后即可在理解阶段向 AI 学习教练追问。'); return false; }
    const questionId = current.id;
    const visibleContent = displayContent.trim() || content;
    const userMessage: TutorThreadMessage = { role: 'user', content: visibleContent, modelContent: content };
    const nextMessages: TutorThreadMessage[] = [...(tutorMessagesByQuestion[questionId] ?? []), userMessage].slice(-8);
    const apiMessages: LearningTutorMessage[] = nextMessages.map(({ role, content: messageContent, modelContent }) => ({ role, content: modelContent ?? messageContent }));
    setTutorBusyQuestions((items) => ({ ...items, [questionId]: true }));
    setTutorErrors((errors) => { const next = { ...errors }; delete next[questionId]; return next; });
    setTutorMessagesByQuestion((messages) => ({ ...messages, [questionId]: nextMessages }));
    if (currentQuestionIdRef.current === questionId) setTutorInput('');
    try {
      const result = await api.askLearningTutor(questionId, { messages: apiMessages, learningPackage: activePackage ?? undefined });
      const assistantMessage: TutorThreadMessage = { role: 'assistant', content: result.reply, ...(result.surface ? { surface: result.surface } : {}), ...(result.surfaceOrigin ? { surfaceOrigin: result.surfaceOrigin } : {}) };
      setTutorMessagesByQuestion((messages) => ({ ...messages, [questionId]: [...nextMessages, assistantMessage].slice(-20) }));
      if (currentQuestionIdRef.current === questionId) setTutorInput('');
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI 学习教练暂时无法回复，请稍后重试。';
      setTutorErrors((errors) => ({ ...errors, [questionId]: message }));
      if (currentQuestionIdRef.current === questionId) setTutorInput((value) => value.trim() ? value : retryInput);
      return false;
    } finally {
      setTutorBusyQuestions((items) => { const next = { ...items }; delete next[questionId]; return next; });
    }
  };

  const selectLearningCoachPrompt = (prompt: string) => {
    if (!current) return;
    setActiveCoachPromptsByQuestion((items) => ({ ...items, [current.id]: prompt }));
    setInlineCoachQuestions((items) => ({ ...items, [current.id]: true }));
    setExpansionOpen(false);
    window.setTimeout(() => learnCoachTextareaRef.current?.focus(), 120);
  };

  const selectExpansionCoachPrompt = (prompt: string) => {
    if (!current) return;
    setActiveCoachPromptsByQuestion((items) => ({ ...items, [current.id]: prompt }));
    setTutorInput('');
    setExpansionOpen(true);
    window.setTimeout(() => tutorTextareaRef.current?.focus(), 160);
  };

  const chooseTutorPrompt = (prompt: string, label: string) => {
    setExpansionOpen(true);
    void askTutor(prompt, label);
  };

  const submitCoachAnswer = async (attempt: string, prompt: string) => {
    if (!current) return;
    const message = `本题：${current.question.slice(0, 180)}\n教练问题：${prompt.slice(0, 160)}\n我的尝试：${attempt.slice(0, 820)}\n请先指出我理解正确的部分，再给一个帮助我自己修正的提示；不要直接替我写完整答案。`;
    const sent = await askTutor(message.slice(0, 1390), `我的理解：${attempt.trim()}`, attempt.trim());
    if (sent && currentQuestionIdRef.current === current.id) setActiveCoachPromptsByQuestion((items) => { const next = { ...items }; delete next[current.id]; return next; });
  };

  const savePackageDraft = async () => {
    if (!current || !currentPackageDraft) return null;
    setPackageBusy(true);
    try {
      const saved = await api.saveLearningPackage(current.id, currentPackageDraft);
      setQuestions((items) => items.map((item) => item.id === current.id ? { ...item, learningPackage: saved, preparedLearningPackage: null, learningPreparationStatus: null, learningPreparationError: null } : item));
      setPackageDrafts((drafts) => {
        const next = { ...drafts };
        delete next[current.id];
        return next;
      });
      onToast('本题 AI 理解卡片已保存，下次练习可直接复用。');
      return saved;
    } catch (error) { onToast(error instanceof Error ? error.message : '保存 AI 练习内容失败'); return null; }
    finally { setPackageBusy(false); }
  };

  const addVariant = async () => {
    if (!current || !activePackage?.variant) return;
    setPackageBusy(true);
    try {
      const result = await api.addLearningVariant(current.id);
      setVariantAdded(true);
      onDone();
      onToast(result.alreadyExists ? '这道变式题已经在题库中。' : 'AI 变式题已加入题库。');
    } catch (error) { onToast(error instanceof Error ? error.message : '加入题库失败'); }
    finally { setPackageBusy(false); }
  };

  const completeGroup = () => {
    setFinished(true);
    onDone();
    if (reviewMode || groupCompletionRef.current) return;
    groupCompletionRef.current = true;
    const batch = remainingQuestions.slice(0, practiceGroupSize);
    if (!batch.length) return;
    const batchIds = batch.map(question => question.id);
    const idsToQueue = batch.filter((question) => !question.learningPackage && !question.preparedLearningPackage && question.learningPreparationStatus !== 'failed').map((question) => question.id);
    pendingNextGroupIdsRef.current = batchIds;
    setRemainingQuestions(items => items.slice(batch.length));
    setNextGroup(batch.map(question => question.learningPackage || question.preparedLearningPackage || question.learningPreparationStatus === 'failed' ? question : { ...question, learningPreparationStatus: 'queued', learningPreparationError: null }));
    setNextGroupPreparing(idsToQueue.length > 0);
    if (!idsToQueue.length) return;
    void api.queueLearningPreparations(idsToQueue).then(({ preparations }) => {
      if (pendingNextGroupIdsRef.current.join(',') !== batchIds.join(',')) return;
      const byId = new Map(preparations.map(preparation => [preparation.questionId, preparation]));
      setNextGroup(items => items.map(question => {
        const preparation = byId.get(question.id);
        return preparation ? { ...question, learningPackage: preparation.package ?? question.learningPackage, learningPreparationStatus: preparation.status, learningPreparationError: preparation.error, preparedLearningPackage: preparation.status === 'ready' ? null : preparation.package } : question;
      }));
      setPackageErrors(items => {
        const next = { ...items };
        for (const preparation of preparations) {
          if (preparation.status === 'failed') next[preparation.questionId] = preparation.error || 'AI 后台预生成失败，请重试。';
          else delete next[preparation.questionId];
        }
        return next;
      });
    }).catch(error => {
      if (pendingNextGroupIdsRef.current.join(',') !== batchIds.join(',')) return;
      const message = error instanceof Error ? error.message : '后台预生成暂不可用。';
      setNextGroup(items => items.map(question => idsToQueue.includes(question.id) ? { ...question, learningPreparationStatus: 'failed', learningPreparationError: message } : question));
    }).finally(() => {
      if (pendingNextGroupIdsRef.current.join(',') === batchIds.join(',')) setNextGroupPreparing(false);
    });
  };

  const rate = async (mastery: 'weak' | 'fuzzy' | 'known') => {
    if (!current) return;
    setSaving(true);
    try {
      const result = await api.saveProgress({ questionId: current.id, answer, mastery });
      if (index + 1 >= questions.length) completeGroup();
      else setIndex(index + 1);
      onToast('+' + result.xpAwarded + ' XP · ' + (mastery === 'known' ? '已记录掌握状态' : '已加入复习计划'));
    } catch (error) { onToast(error instanceof Error ? error.message : '保存练习失败'); }
    finally { setSaving(false); }
  };

  const next = () => {
    if (index + 1 < questions.length) setIndex(index + 1);
    else completeGroup();
  };
  const toggleFavorite = async () => {
    if (!current) return;
    try { const result = await api.toggleFavorite(current.id); setFavorite(result.isFavorite); }
    catch (error) { onToast(error instanceof Error ? error.message : '收藏失败'); }
  };
  const askFollowUpCoach = async (followUpIndex: number, followUp: NonNullable<LearningPackage['followUps']>[number]) => {
    if (!current) return;
    const questionId = current.id;
    const followUpAnswer = followUpAnswers[followUpIndex] ?? '';
    if (!followUpAnswer.trim()) { onToast('先试着回答这条追问，再请 AI 点评。'); return; }
    if (!configured) { onToast('配置 DeepSeek 后即可获得追问点评。'); return; }
    setFollowUpBusy(followUpIndex);
    try {
      const reference = [`追问回答锚点：${followUp.answerGuide}`, activePackage?.answerStructure ? `原题回答路线：${activePackage.answerStructure}` : '', learningPointContext].filter(Boolean).join('\n');
      const result = await api.analyzeAnswer({ question: `原题：${current.question}\n面试官追问：${followUp.question}`, answer: followUpAnswer, reference });
      if (currentQuestionIdRef.current !== questionId) return;
      setFollowUpAnalyses((items) => ({ ...items, [followUpIndex]: result.analysis }));
    } catch (error) { if (currentQuestionIdRef.current === questionId) onToast(error instanceof Error ? error.message : 'AI 追问点评失败'); }
    finally { if (currentQuestionIdRef.current === questionId) setFollowUpBusy(null); }
  };
  const clearQuestionStep = () => {
    setAnswer(''); setRevealed(false); setAnalysis(null);
    setSelectedChoice(''); setChoiceChecked(false); setRecognitionConfidence(''); setVariantAdded(false);
  };
  const continueNextGroup = () => {
    if (!nextGroup.length || nextGroupPreparing) return;
    pendingNextGroupIdsRef.current = [];
    groupCompletionRef.current = false;
    setQuestions(nextGroup);
    setNextGroup([]);
    setNextGroupPreparing(false);
    setIndex(0);
    setPhase('learn');
    clearQuestionStep();
    setFinished(false);
  };
  const advancePhaseQuestion = (nextPhase: Phase) => {
    clearQuestionStep();
    if (index + 1 < questions.length) setIndex(index + 1);
    else { setIndex(0); setPhase(nextPhase); }
  };

  if (loading) return <div className="practice-experience"><div className="practice-loading"><LoaderCircle className="spin" size={20}/> 正在准备这一题…</div></div>;

  if (!questions.length || finished) return <div className={`practice-experience ${!questions.length && reviewMode ? 'review-empty-experience' : ''}`}>
    <div className={`practice-finish ${!questions.length && reviewMode ? 'review-empty-finish' : ''}`}>
      <div className="finish-mark"><Sparkles size={23}/></div>
      <span className="finish-eyebrow">{reviewMode ? '复习完成' : '这一组练完了'}</span>
      <h1>{questions.length ? nextGroup.length ? '这一组完成了。' : '今天的练习，已经记下。' : '暂时没有到期的题。'}</h1>
      <p>{questions.length ? nextGroup.length ? `已完成 ${questions.length} 道题。${!configured && nextGroupPendingCount ? `下一组有 ${nextGroup.length} 道；AI 尚未配置，你仍可用本地资料继续练习。` : nextGroupFailedCount ? `下一组有 ${nextGroup.length} 道，其中 ${nextGroupFailedCount} 道 AI 生成失败；仍可继续练习，也可逐题手动重试。` : nextGroupPendingCount ? `下一组有 ${nextGroup.length} 道，AI 正在后台准备 ${nextGroupPendingCount} 道；你可以等待，也可以继续。` : `下一组 ${nextGroup.length} 道已准备好。`}` : `你完成了 ${questions.length} 道题。可以返回首页，之后再继续。` : reviewMode ? '先回到练习场，挑一个主题继续熟悉。' : '导入一份自己的面试资料，开始做第一组练习。'}</p>
      {questions.length > 0 && <div className="finish-reward"><Sparkles size={17}/><b>本组练习能量 +{questions.length * 5} XP</b></div>}
      <div className="finish-actions"><button className="practice-text-action" onClick={onBack}>返回首页</button>{nextGroup.length > 0 && <button className="practice-text-action practice-continue-group" onClick={continueNextGroup} disabled={nextGroupPreparing}>{nextGroupPreparing ? <><LoaderCircle size={15} className="spin"/> 正在准备下一组</> : <>继续下一组 · {nextGroup.length} 题 <RotateCcw size={15}/></>}</button>}</div>
    </div>
  </div>;

  return <div className={`practice-experience practice-experience-${phase} a2ui-practice`}>
    <div className="practice-frame">
      <header className="practice-toolbar">
        <button className="practice-back" onClick={onBack} aria-label="结束练习"><ArrowLeft size={19}/><span>结束</span></button>
        <div className="practice-round" aria-label={(reviewMode ? '错题复习，' : '') + '第 ' + (index + 1) + ' 题，共 ' + questions.length + ' 题'}>
          {reviewMode && <span>错题复习</span>}
          <b>{String(index + 1).padStart(2, '0')}<i>/</i>{String(questions.length).padStart(2, '0')}</b>
        </div>
        <div className="practice-utilities">
          <button onClick={() => void speak()} aria-label={reading ? '停止朗读' : '朗读问题'} title={reading ? '停止朗读' : '朗读问题'}><Volume2 size={18}/></button>
          <button onClick={() => void toggleFavorite()} className={favorite ? 'is-favorite' : ''} aria-label={favorite ? '取消收藏' : '收藏问题'} title={favorite ? '取消收藏' : '收藏问题'}><Heart size={18} fill={favorite ? 'currentColor' : 'none'}/></button>
        </div>
      </header>

      <main className={`practice-content practice-phase-${phase}`}>
        <section className="practice-question" aria-labelledby="practice-question">
          <span className="practice-question-category">{current.category || '面试问题'}{current.type === 'experience' ? ' · 经历题' : current.type === 'scenario' ? ' · 情景题' : ''}</span>
          <h1 id="practice-question">{current.question}</h1>
        </section>


        {phase === 'learn' && <section className="practice-stage-body practice-learning-body" aria-label="理解题目">
          {activePackage
            ? <>
              {activePackage.requiresReview && <p className="practice-ai-verification-note" role="note"><AlertCircle size={15}/>原资料没有官方答案；以下 AI 讲解与建议结论请结合可信资料核对。</p>}
              <A2UISurfaceView surface={a2uiLearningSurface} className="practice-learning-surface" hideHeader onCoachPrompt={configured ? selectLearningCoachPrompt : undefined} coachDisabled={!configured} coachBusy={currentTutorBusy}/>
            </>
            : !configured
              ? <>
                <A2UISurfaceView surface={offlineLearningSurface} className="practice-learning-surface"/>
              </>
            : <>
              <article className={`practice-learning-pending${currentPackageError ? ' is-error' : ''}`} role={currentPackageError ? 'alert' : 'status'} aria-live="polite">
              <span className="practice-learning-pending-mark">{currentPackageError ? <AlertCircle size={19}/> : packageGenerating || preparationStatus === 'processing' ? <LoaderCircle size={19} className="spin"/> : <Sparkles size={19}/>}</span>
              <div className="practice-learning-pending-copy">
                <small>{currentPackageError ? '本题学习内容' : 'AI 理解卡'}</small>
                <strong>{currentPackageError ? '暂时没有生成理解过程' : packageGenerating || preparationStatus === 'processing' ? 'AI 正在构建本题的理解过程' : preparationStatus === 'queued' ? '本题已排队，等待 AI 开始分析' : configured ? '本题的 AI 理解过程尚未生成' : '启用 AI 后生成本题的理解过程'}</strong>
                <p>{currentPackageError
                  ? currentPackageError
                  : packageGenerating || preparationStatus === 'processing'
                    ? 'AI 会先判断题型和理解难点，再选择场景、对照、关系、清单或步骤等合适组件。'
                    : preparationStatus === 'queued'
                      ? '任务还在队列中，AI 尚未开始生成。生成完成后，这里才会出现按本题特点选择的理解组件。'
                      : configured
                        ? '当前题目还没有可用的 AI 理解内容，可使用下方按钮重新生成，也可以先按本地提示继续自测。'
                        : '这道题目前只有题库资料；配置 AI 服务后，系统才能生成适合本题的理解过程。'}</p>
                {currentPackageError && configured && <button type="button" className="practice-learning-retry" onClick={() => void generatePackage()} disabled={packageBusy} title="此操作会再次调用 AI，并可能产生 API 用量">{packageBusy ? '正在重试…' : '重新生成理解过程'}</button>}
                {!activePackage && configured && !currentPackageError && !packageGenerating && preparationStatus !== 'queued' && preparationStatus !== 'processing' && <button type="button" className="practice-learning-retry" onClick={() => void generatePackage()} disabled={packageBusy} title="此操作会调用 AI，并可能产生 API 用量">{packageBusy ? '正在生成…' : '生成理解过程'}</button>}
              </div>
              </article>
              <A2UISurfaceView surface={offlineLearningSurface} className="practice-learning-surface practice-learning-fallback-surface"/>
            </>}
          {inlineCoachInteraction && activeCoachPrompt && <form className="practice-inline-coach-form" onSubmit={(event) => { event.preventDefault(); void submitCoachAnswer(tutorInput, activeCoachPrompt); }}>
            <label htmlFor="practice-coach-answer">先用自己的话回应教练问题</label>
            <textarea id="practice-coach-answer" ref={learnCoachTextareaRef} value={tutorInput} onChange={(event) => setTutorInput(event.target.value)} rows={3} placeholder="写下你的判断或真实经历，先不看参考答案。"/>
            <button type="submit" disabled={!configured || !tutorInput.trim() || currentTutorBusy}>{currentTutorBusy ? <><LoaderCircle size={15} className="spin"/> AI 正在反馈</> : <><Send size={14}/> 让 AI 帮我检查理解</>}</button>
          </form>}
          {inlineCoachInteraction && currentTutorError && <p className="practice-inline-coach-error" role="alert">{currentTutorError}</p>}
          {inlineCoachInteraction && !activeCoachPrompt && latestTutorAssistantMessage && <article className="practice-inline-coach-reply"><span>AI 教练反馈</span><p>{latestTutorAssistantMessage.content}</p>{latestTutorAssistantMessage.surface && <A2UISurfaceView surface={latestTutorAssistantMessage.surface} hideHeader onCoachPrompt={selectLearningCoachPrompt} onPromptChoice={chooseTutorPrompt} coachDisabled={!configured} coachBusy={currentTutorBusy}/>}</article>}
          {currentPackageDraft && <div className="practice-package-review" role="region" aria-label="AI 练习包草稿">
            <div><b><Sparkles size={15}/> AI 练习内容待核对</b><p>本轮可以先用；确认答案和事实后保存，之后练习可直接复用。</p></div>
            <div className="practice-package-actions"><button type="button" className="practice-package-save" onClick={() => void savePackageDraft()} disabled={packageBusy}>{packageBusy ? '保存中…' : '核对并保存'}</button><button type="button" className="practice-package-discard" onClick={() => { if (current) { setPackageDrafts((drafts) => { const next = { ...drafts }; delete next[current.id]; return next; }); setPackageDismissed((items) => ({ ...items, [current.id]: true })); } }} disabled={packageBusy}>丢弃草稿</button></div>
          </div>}
          {!configured && <p className="practice-offline-note" role="status">本地模式 · 题库资料与后续自查仍可使用；AI 理解与追问未启用。</p>}
        </section>}

        {phase === 'recognize' && <section className="practice-stage-body" aria-label="检验理解">
          <div className="practice-stage-heading"><h2>{activePackage?.quiz?.prompt ?? '不看参考答案，你能解释本题的关键判断吗？'}</h2><p>{activePackage?.quiz ? '选一个最合适的答案，查看解析；完成选择后进入自己的回答。' : '先在心里回答 AI 提出的问题，再诚实选择当前把握。选择后才能进入口述。'}</p></div>
          {activePackage?.requiresReview && <p className="practice-ai-verification-note" role="note"><AlertCircle size={15}/>原资料没有官方答案；AI 自测题的判分与解析仅供参考。</p>}
          {activePackage?.quiz ? <div className="practice-choice-list" role="radiogroup" aria-label={activePackage.quiz.prompt}>
            {activePackage.quiz.options.map((option) => {
              const selected = selectedChoice === option.id;
              const status = choiceChecked ? option.correct ? 'is-correct' : selected ? 'is-wrong' : '' : '';
              return <button type="button" role="radio" aria-checked={selected} key={option.id} className={`practice-choice-option ${selected ? 'is-selected' : ''} ${status}`} onClick={() => { setSelectedChoice(option.id); setChoiceChecked(true); }}>
                <span className="practice-choice-letter">{option.id}</span><span className="practice-choice-copy">{option.text}{choiceChecked && <small>{option.rationale}</small>}</span>{choiceChecked && option.correct && <CheckCircle2 size={18} className="practice-choice-mark"/>}
              </button>;
            })}
            {choiceChecked && selectedOption && <p className={`practice-choice-result ${selectedOption.correct ? 'is-correct' : 'is-wrong'}`} role="status" aria-live="polite"><strong>{selectedOption.correct ? `答对了，你选的是 ${selectedOption.id}。` : `答错了，你选的是 ${selectedOption.id}，正确答案是 ${activePackage.quiz.options.find((option) => option.correct)?.id ?? '未标明'}。`}</strong><span>{activePackage.quiz.explanation}</span></p>}
          </div> : <div className="practice-recall-check">
            <article className="practice-recall-prompt"><span>主动回想</span><p>{activePackage?.recallCheck?.prompt ?? (presentation.mode === 'coach' ? presentation.prompt : '不看资料，用一句话说出本题最核心的判断，并说明依据。')}</p></article>
            <div className="practice-recall-options" role="group" aria-label="选择当前理解程度">
              <button type="button" className={recognitionConfidence === 'ready' ? 'is-selected' : ''} aria-pressed={recognitionConfidence === 'ready'} onClick={() => setRecognitionConfidence('ready')}><strong>我能讲清楚</strong><small>进入口述，把理解说出来</small></button>
              <button type="button" className={recognitionConfidence === 'uncertain' ? 'is-selected' : ''} aria-pressed={recognitionConfidence === 'uncertain'} onClick={() => setRecognitionConfidence('uncertain')}><strong>我还不确定</strong><small>先看一条提示，再继续练习</small></button>
            </div>
            {recognitionConfidence === 'uncertain' && <aside className="practice-recall-hint"><b>给你一条提示</b><p>{activePackage?.recallCheck?.hint || (presentation.mode === 'coach' ? presentation.hint : '回到上方的理解卡，留意其中的核心依据或适用条件。')}</p></aside>}
            {recognitionConfidence === 'ready' && <A2UISurfaceView surface={createA2UISurface('自查反馈', [{ type: 'callout', title: '可以进入口述', body: activePackage?.recallCheck?.successSignal || '试着不看参考答案，用自己的话把核心判断和依据讲清楚。', tone: 'practice' }], `${current.id}-recall-check`)}/>}
          </div>}
          {activePackage?.quiz && choiceChecked && selectedOption && <A2UISurfaceView surface={createA2UISurface('选择后的即时反馈', [{ type: 'callout', title: selectedOption.correct ? '判断正确' : '对照一下判断依据', body: `${selectedOption.rationale} ${activePackage.quiz.explanation}`.trim(), tone: selectedOption.correct ? 'insight' : 'caution' }], `${current.id}-quiz-feedback`)}/>}
        </section>}

        {phase === 'answer' && <section className="practice-stage-body practice-answer-body" aria-label="用自己的话回答">
          <div className="practice-stage-heading"><h2>用自己的话回答</h2><p>{activePackage?.answerStructure ?? `先写下自己的回答，再看参考思路。本组共 ${questions.length} 题，完成后结束这一轮练习。`}</p></div>
          {currentAnswerIsUnverifiedAI ? <p className="practice-ai-verification-note" role="note"><AlertCircle size={15}/>题库中的参考答案由 AI 补充，尚未人工核验；请先对照原资料或可靠来源。</p> : activePackage?.requiresReview && <p className="practice-ai-verification-note" role="note"><AlertCircle size={15}/>原资料没有官方答案；展示的 AI 建议答案是学习线索，请勿当作标准答案。</p>}
          <A2UISurfaceView surface={a2uiAnswerSurface} className="a2ui-answer-surface"/>
          <section className="answer-writing-panel" aria-label="输入你的面试回答">
            <div className="answer-writing-head"><span>你的回答</span><span className="answer-length">{answer.length} 字</span></div>
            <textarea value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder={current.type === 'experience' ? '用你自己的真实经历回答，可以按 STAR 组织……' : '用自己的话说清结论、步骤和理由……'} rows={8} aria-label="用自己的话回答面试问题"/>
            <div className="answer-writing-footer"><span>{current.type === 'experience' ? '请结合自己的真实经历' : '不用照搬参考答案'}</span><span>建议 30–90 秒</span></div>
          </section>
          {revealed && <section className="practice-reference" aria-label="参考思路">
            <div className="practice-reference-heading"><span className="reference-kicker"><Sparkles size={15}/> {currentAnswerIsUnverifiedAI ? 'AI 答案草稿 · 待核验' : current.answer ? '对照原题参考思路' : activePackage?.suggestedAnswer ? '对照 AI 建议思路' : '参考思路'}</span><button onClick={() => setRevealed(false)} aria-label="收起参考思路"><EyeOff size={16}/></button></div>
            <p>{referenceAnswer || '这道题还没有参考答案。可以把自己的总结补充到题库中。'}</p>
            {currentAnswerIsUnverifiedAI && <div className="practice-ai-caveat"><small>这条 AI 草稿没有被当作原文答案。核对后，你可以确认它已通过人工检查。</small><button type="button" className="text-button" onClick={() => void verifyCurrentSuggestedAnswer()} disabled={answerVerificationBusy}>{answerVerificationBusy ? '正在保存…' : '我已核对并确认这条答案'}</button></div>}
            {!current.answer && activePackage?.suggestedAnswer && <small className="practice-ai-caveat">AI 建议答案仅供核对，技术细节请结合可靠资料确认。</small>}
            {activePackage?.keyPoints?.length ? <ul>{activePackage.keyPoints.map((point, pointIndex) => <li key={pointIndex}>
              <strong>{point}</strong>
              {activePackage.keyPointDetails?.[pointIndex] && <small><b>怎么做</b>{activePackage.keyPointDetails[pointIndex]}</small>}
              {activePackage.keyPointReasons?.[pointIndex] && <small><b>为什么</b>{activePackage.keyPointReasons[pointIndex]}</small>}
              {activePackage.keyPointChecks?.[pointIndex] && <small><b>核对信号</b>{activePackage.keyPointChecks[pointIndex]}</small>}
            </li>)}</ul> : null}
          </section>}
          {analysis && a2uiFeedbackSurface && <A2UISurfaceView surface={a2uiFeedbackSurface} className="a2ui-feedback-surface"/>}
          {revealed && activePackage && (activePackage.purpose || hasDistinctMemoryCue || activePackage.followUps?.length || activePackage.variant) && <section className="practice-answer-extension" aria-label="回答后的面试练习">
            {(activePackage.purpose || hasDistinctMemoryCue) && <div className="practice-answer-context">
              {activePackage.purpose && <p><b>面试官在听什么</b><span>{activePackage.purpose}</span></p>}
              {hasDistinctMemoryCue && activePackage.memoryCue && <p><b>记忆锚点</b><span>{activePackage.memoryCue}</span></p>}
            </div>}
            {(activePackage.followUps?.length || activePackage.variant) && <section className="practice-main-followups" aria-label="继续练习">
              <div className="practice-main-section-heading"><h2>继续练习</h2><span>选择一题继续练习</span></div>
              {activePackage.followUps?.length ? <div className="practice-followup-list">{activePackage.followUps.map((followUp, followUpIndex) => {
                const followUpAnalysis = followUpAnalyses[followUpIndex];
                return <details className="practice-followup-card practice-main-followup-card" key={followUpIndex + '-' + followUp.question}>
                  <summary><span>面试追问 {followUpIndex + 1}</span><strong>{followUp.question}</strong><small>开始练习</small></summary>
                  <div className="practice-followup-practice">
                    <p className="practice-followup-intent"><small>面试官想确认</small>{followUp.interviewerIntent}</p>
                    <label><span>试着现场回答</span><textarea rows={3} value={followUpAnswers[followUpIndex] ?? ''} onChange={(event) => setFollowUpAnswers((items) => ({ ...items, [followUpIndex]: event.target.value }))} placeholder="先按自己的经验和判断回答，不用看参考锚点。"/></label>
                    {configured ? <button type="button" className="practice-followup-submit" onClick={() => void askFollowUpCoach(followUpIndex, followUp)} disabled={followUpBusy !== null || !followUpAnswers[followUpIndex]?.trim()}>{followUpBusy === followUpIndex ? <><LoaderCircle size={14} className="spin"/> 正在分析</> : <><Sparkles size={14}/> AI 点评这次回答</>}</button> : <p className="practice-followup-offline">AI 未启用。写完后展开“答完后查看回答锚点”自查。</p>}
                    {followUpAnalysis && <div className="practice-followup-feedback" role="status" aria-live="polite"><b>这次回答的反馈</b><div><span>已经覆盖</span><p>{followUpAnalysis.covered?.length ? followUpAnalysis.covered.join('；') : '还没有明确覆盖关键点，可以补充具体依据。'}</p></div><div><span>下一步补充</span><p>{followUpAnalysis.additions?.length ? followUpAnalysis.additions.join('；') : followUpAnalysis.structure || '保持表达简洁，并说明判断依据。'}</p></div>{followUpAnalysis.caution?.length > 0 && <small>需要核实：{followUpAnalysis.caution.join('；')}</small>}</div>}
                    <details className="practice-followup-guide"><summary>答完后查看回答锚点</summary><p>{followUp.answerGuide}</p></details>
                  </div>
                </details>;
              })}</div> : null}
              {activePackage.variant && <article className="practice-main-variant"><div><span>换个场景练习</span><p>{activePackage.variant.question}</p><small>练习重点：{activePackage.variant.focus}</small></div><button type="button" onClick={() => void addVariant()} disabled={packageBusy || variantAdded || Boolean(currentPackageDraft)}>{currentPackageDraft ? '先保存练习包' : packageBusy ? '正在加入…' : variantAdded ? '已加入题库' : '加入我的题库'}</button></article>}
            </section>}
          </section>}
        </section>}
        {currentPackageError && phase !== 'learn' && <div className="practice-package-error" role="alert">
          <div><b><AlertCircle size={15}/> AI 生成失败</b><p>{currentPackageError}</p></div>
          <button type="button" onClick={() => void generatePackage()} disabled={packageBusy || !configured} title="此操作会再次调用 AI，并可能产生 API 用量">{packageBusy ? '正在重试…' : '重试生成'}</button>
        </div>}

        {phase === 'learn' && current && configured && <section id="practice-expansion-shell" className={`practice-expansion-shell ${expansionOpen ? 'is-expanded' : ''}`} aria-label="本题 AI 补充讲解">
          <button type="button" className="practice-expansion-trigger" onClick={() => setExpansionOpen((open) => !open)} aria-controls="practice-expansion-shell" aria-expanded={expansionOpen}>
            <span className="practice-expansion-mark">{currentTutorBusy ? <LoaderCircle size={17} className="spin"/> : <Sparkles size={17}/>}</span>
               <span className="practice-expansion-copy"><strong>AI 补充讲解</strong></span>
             <span className="practice-expansion-open">{expansionOpen ? '收起' : '展开'} {expansionOpen ? <ChevronUp size={17}/> : <ChevronRight size={17}/>}</span>
          </button>
          {expansionOpen && <div ref={expansionPanelRef} className="practice-expansion-inline">
            <div className="practice-expansion-scroll">
            {tutorTurns.length > 0 && <section className="practice-ai-tutor-thread" aria-label="与 AI 的对话记录" aria-live="polite">
              <h3 className="practice-ai-tutor-thread-heading">对话记录</h3>
              {tutorTurns.map((turn, turnIndex) => {
                const assistant = turn.answer;
                const messageSurface = assistant
                  ? assistant.surface ?? createA2UISurface('AI 的解释', [{ type: 'callout', title: '核心说明', body: assistant.content, tone: 'insight' }], `${current.id}-tutor-reply-${turnIndex}`)
                  : null;
                const surfaceKind = tutorSurfaceKind(messageSurface);
                const isLatestTurn = turnIndex === tutorTurns.length - 1;
                return <article className="practice-ai-tutor-turn" key={`${turnIndex}-${turn.question?.content ?? ''}-${assistant?.content ?? ''}`}>
                  <span className="practice-ai-tutor-turn-index" aria-label={`第 ${turnIndex + 1} 轮`}>{String(turnIndex + 1).padStart(2, '0')}</span>
                  <div className="practice-ai-tutor-turn-content">
                    {turn.question && <div className="practice-ai-tutor-turn-question"><b>你问</b><p>{turn.question.content}</p></div>}
                    {assistant && messageSurface && (isLatestTurn
                      ? <div className="practice-ai-tutor-turn-answer"><div className="practice-ai-tutor-answer-kind"><span><Sparkles size={12}/>{assistant.surfaceOrigin === 'local-fallback' ? '资料兜底' : 'AI 选用'}</span><b>{surfaceKind}</b></div><A2UISurfaceView surface={messageSurface} className="a2ui-expansion-surface" hideHeader onCoachPrompt={selectExpansionCoachPrompt} onPromptChoice={chooseTutorPrompt} coachDisabled={!configured} coachBusy={currentTutorBusy}/></div>
                      : <details className="practice-ai-tutor-previous-surface" open><summary><span className="practice-ai-tutor-answer-kind"><span><Sparkles size={12}/>{assistant.surfaceOrigin === 'local-fallback' ? '资料兜底' : 'AI 选用'}</span><b>{surfaceKind}</b></span><small/></summary><A2UISurfaceView surface={messageSurface} className="a2ui-expansion-surface" hideHeader coachDisabled/></details>)}
                    {!assistant && currentTutorBusy && isLatestTurn && <div className="practice-ai-tutor-turn-pending" role="status"><Sparkles size={14}/><span>AI 正在结合本题资料组织回答…</span></div>}
                  </div>
                </article>;
              })}
            </section>}
            <A2UISurfaceView surface={a2uiTutorStartSurface} className="a2ui-expansion-surface a2ui-expansion-start" hideHeader onPromptChoice={chooseTutorPrompt} coachDisabled={!configured} coachBusy={currentTutorBusy}/>
            {currentTutorError && <p className="practice-ai-tutor-error" role="alert">{currentTutorError} 可保留问题后重试。</p>}
            </div>
            {configured && <form className={`practice-ai-tutor-form practice-expansion-composer ${activeCoachPrompt ? 'is-answering' : ''}`} onSubmit={(event) => { event.preventDefault(); if (activeCoachPrompt) submitCoachAnswer(tutorInput, activeCoachPrompt); else void askTutor(); }}>
              <label className="practice-expansion-composer-label" htmlFor="practice-ai-question">{activeCoachPrompt ? '回答 AI 教练问题' : '向 AI 学习教练提问'}</label>
              <div className="practice-expansion-composer-row">
                <textarea ref={tutorTextareaRef} id="practice-ai-question" value={tutorInput} onChange={(event) => setTutorInput(event.target.value)} maxLength={1400} rows={1} placeholder={activeCoachPrompt ? '写下你对上方问题的判断…' : '写下你的疑问，AI 会结合本题继续解释…'} aria-label={activeCoachPrompt ? '回答 AI 教练问题' : '向 AI 学习教练提问'} disabled={currentTutorBusy}/>
                <button type="submit" aria-label={activeCoachPrompt ? '提交回答' : '发送问题'} disabled={!tutorInput.trim() || currentTutorBusy}>{currentTutorBusy ? <LoaderCircle size={16} className="spin"/> : <Send size={15}/>}<span>{currentTutorBusy ? '思考中' : activeCoachPrompt ? '提交回答' : '提问'}</span></button>
              </div>
            </form>}
          </div>}
        </section>}
      </main>

      <footer className={`practice-dock practice-dock-${phase} ${revealed ? 'reference-is-open' : ''}`}>
        {phase === 'learn' && <button type="button" className="practice-primary-next" onClick={() => advancePhaseQuestion('recognize')}>{index + 1 < questions.length ? '下一题' : '完成理解，开始自查'} <span>→</span></button>}
        {phase === 'recognize' && activePackage?.quiz && <div className="practice-phase-actions">
          <button type="button" className="practice-primary-next" onClick={() => advancePhaseQuestion('answer')} disabled={!recognitionReady}>{!recognitionReady ? '先选择一个答案' : index + 1 < questions.length ? '完成选择，继续' : '完成选择，开始回答'} <span>→</span></button>
        </div>}
        {phase === 'recognize' && !activePackage?.quiz && <div className="practice-phase-actions"><button type="button" className="practice-primary-next" onClick={() => advancePhaseQuestion('answer')} disabled={!recognitionReady}>{!recognitionReady ? '先选择当前把握' : index + 1 < questions.length ? '完成自查，继续' : '完成自查，开始回答'} <span>→</span></button></div>}
        {phase === 'answer' && !revealed && <div className="practice-response-actions">
          <button type="button" className="practice-skip-step" onClick={next}>跳过此题</button>
          <button type="button" className="practice-ai-review" onClick={() => void askCoach()} disabled={aiBusy || !answer.trim() || !configured} title={!configured ? '可从顶部设置中配置 DeepSeek' : undefined}>{aiBusy ? <LoaderCircle size={16} className="spin"/> : <Lightbulb size={16}/>} {aiBusy ? '分析中' : configured ? 'AI 点评' : 'AI 未配置'}</button>
          <button type="button" className="practice-primary-next" onClick={() => setRevealed(true)} disabled={!answer.trim()} title={!answer.trim() ? '先用自己的话写下回答' : undefined}>对照参考思路 <span>→</span></button>
        </div>}
        {phase === 'answer' && revealed && <><div className="practice-rating-title"><b>这题回答得怎么样？</b><span>按自己的表达判断</span></div><div className="practice-rating-options">
          <button disabled={saving} className="rating-retry" onClick={() => void rate('weak')}><span>还说不清</span><small>明天再练</small></button>
          <button disabled={saving} className="rating-familiar" onClick={() => void rate('fuzzy')}><span>还要想想</span><small>3 天后复习</small></button>
          <button disabled={saving} className="rating-known" onClick={() => void rate('known')}><span>表达清楚</span><small>7 天后复习</small></button>
        </div></>}
      </footer>
    </div>
  </div>;
}
