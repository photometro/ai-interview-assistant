import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, CheckCircle2, ChevronRight, EyeOff, Heart, Lightbulb, LoaderCircle, RotateCcw, Send, Sparkles, Volume2, X } from 'lucide-react';
import { api, type LearningPackage, type LearningTutorMessage, type Question, type QuestionType } from './lib/api';

type Props = { bookId?: string; categoryId?: string; reviewMode?: boolean; configured: boolean; onBack: () => void; onToast: (message: string) => void; onDone: () => void };
type Phase = 'learn' | 'recognize' | 'answer';
type AnswerAnalysis = { covered: string[]; additions: string[]; structure: string; caution: string[] };

function answerPoints(answer: string) {
  const seen = new Set<string>();
  return answer.split(/\r?\n|[。！？；;]+/).flatMap((sentence) => sentence.split(/[，,]+/)).map((part) => part.replace(/^\s*(?:[-*•]|\d+[.)、]|[一二三四五六七八九十]+[、.])\s*/, '').trim())
    .filter((part) => part.length >= 5 && !seen.has(part) && Boolean(seen.add(part))).slice(0, 7);
}
function purposeFor(type: QuestionType) {
  if (type === 'experience') return '讲清你亲自做了什么、为什么这样做，以及结果如何；不要把团队动作说成个人动作。';
  if (type === 'scenario') return '先确认影响和范围，再按顺序排查，最后说明反馈或升级方式。';
  if (type === 'knowledge') return '先给结论，再解释原理、处理步骤和验证方式。';
  return '先回答题目要解决什么，再按处理顺序说出判断依据。';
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
  const [reading, setReading] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState('');
  const [choiceChecked, setChoiceChecked] = useState(false);
  const [selfChecked, setSelfChecked] = useState<string[]>([]);
  const [recognitionNoKnownPoints, setRecognitionNoKnownPoints] = useState(false);
  const [followUpAnswers, setFollowUpAnswers] = useState<Record<number, string>>({});
  const [followUpAnalyses, setFollowUpAnalyses] = useState<Record<number, AnswerAnalysis>>({});
  const [followUpBusy, setFollowUpBusy] = useState<number | null>(null);
  const [tutorMessagesByQuestion, setTutorMessagesByQuestion] = useState<Record<string, LearningTutorMessage[]>>({});
  const [tutorInput, setTutorInput] = useState('');
  const [tutorBusyQuestions, setTutorBusyQuestions] = useState<Record<string, boolean>>({});
  const [tutorErrors, setTutorErrors] = useState<Record<string, string>>({});
  const [expansionOpen, setExpansionOpen] = useState(false);
  const [variantAdded, setVariantAdded] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const expansionDialogRef = useRef<HTMLDialogElement | null>(null);
  const currentQuestionIdRef = useRef<string | null>(null);
  const groupCompletionRef = useRef(false);
  const pendingNextGroupIdsRef = useRef<string[]>([]);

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
      const readyOrQueued = randomized.filter((question) => !reviewMode && !question.learningPackage && (question.preparedLearningPackage || question.learningPreparationStatus === 'queued' || question.learningPreparationStatus === 'processing'));
      const preparedIds = new Set(readyOrQueued.map((question) => question.id));
      const ordered = [...readyOrQueued, ...randomized.filter((question) => !preparedIds.has(question.id))];
      const selected = ordered.slice(0, groupSize);
      setPracticeGroupSize(groupSize);
      setRemainingQuestions(ordered.slice(groupSize));
      setNextGroup([]);
      pendingNextGroupIdsRef.current = [];
      groupCompletionRef.current = false;
      const idsToQueue = !reviewMode ? selected.filter((question) => !question.learningPackage && !question.preparedLearningPackage).map((question) => question.id) : [];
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
    setSelfChecked([]);
    setRecognitionNoKnownPoints(false);
    setFollowUpAnswers({});
    setFollowUpAnalyses({});
    setFollowUpBusy(null);
    setTutorInput('');
    setExpansionOpen(false);
    setVariantAdded(false);
    setFavorite(current?.isFavorite ?? false);
  }, [current?.id]);

  useEffect(() => {
    const dialog = expansionDialogRef.current;
    if (!dialog) return;
    if (expansionOpen && phase === 'learn') {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [expansionOpen, phase, current?.id]);

  const currentPackageDraft = current ? packageDrafts[current.id] ?? null : null;
  const currentPackageError = current ? packageErrors[current.id] ?? null : null;
  const activePackage = currentPackageDraft ?? current?.learningPackage ?? current?.preparedLearningPackage ?? null;
  const packageGenerating = Boolean(current && packageBusy && packageGenerationFor === current.id);
  const packagePreparing = Boolean(current && (current.learningPreparationStatus === 'queued' || current.learningPreparationStatus === 'processing'));
  const currentTutorMessages = current ? tutorMessagesByQuestion[current.id] ?? [] : [];
  const currentTutorBusy = current ? Boolean(tutorBusyQuestions[current.id]) : false;
  const currentTutorError = current ? tutorErrors[current.id] ?? null : null;
  const localPoints = useMemo(() => answerPoints(current?.answer ?? ''), [current?.answer]);
  const learningPoints = activePackage?.keyPoints?.length ? activePackage.keyPoints : localPoints;
  const hasStepEvidence = Boolean(activePackage?.keyPointReasons?.some(Boolean) || activePackage?.keyPointChecks?.some(Boolean));
  const recognitionPoints = learningPoints;
  const referenceAnswer = activePackage?.suggestedAnswer || current?.answer || '';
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
  const recognitionReady = activePackage?.quiz
    ? Boolean(selectedChoice && choiceChecked)
    : recognitionPoints.length > 0
      ? selfChecked.length > 0 || recognitionNoKnownPoints
      : recognitionNoKnownPoints;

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

  const askTutor = async (prompt = tutorInput) => {
    const content = prompt.trim();
    if (!current || !content || tutorBusyQuestions[current.id]) return;
    if (!configured) { onToast('配置 DeepSeek 后即可在理解阶段向 AI 学习教练追问。'); return; }
    const questionId = current.id;
    const userMessage: LearningTutorMessage = { role: 'user', content };
    const nextMessages: LearningTutorMessage[] = [...(tutorMessagesByQuestion[questionId] ?? []), userMessage].slice(-8);
    setTutorBusyQuestions((items) => ({ ...items, [questionId]: true }));
    setTutorErrors((errors) => { const next = { ...errors }; delete next[questionId]; return next; });
    try {
      const result = await api.askLearningTutor(questionId, { messages: nextMessages, learningPackage: activePackage ?? undefined });
      const assistantMessage: LearningTutorMessage = { role: 'assistant', content: result.reply };
      setTutorMessagesByQuestion((messages) => ({ ...messages, [questionId]: [...nextMessages, assistantMessage].slice(-20) }));
      if (currentQuestionIdRef.current === questionId) setTutorInput('');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI 学习教练暂时无法回复，请稍后重试。';
      setTutorErrors((errors) => ({ ...errors, [questionId]: message }));
      if (currentQuestionIdRef.current === questionId) setTutorInput((value) => value.trim() ? value : content);
    } finally {
      setTutorBusyQuestions((items) => { const next = { ...items }; delete next[questionId]; return next; });
    }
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
      onToast('本题 AI 拆解已保存，下次练习可直接复用。');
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
    const ids = batch.map(question => question.id);
    pendingNextGroupIdsRef.current = ids;
    setRemainingQuestions(items => items.slice(batch.length));
    setNextGroup(batch.map(question => question.learningPackage || question.preparedLearningPackage ? question : { ...question, learningPreparationStatus: 'queued', learningPreparationError: null }));
    setNextGroupPreparing(true);
    void api.queueLearningPreparations(ids).then(({ preparations }) => {
      if (pendingNextGroupIdsRef.current.join(',') !== ids.join(',')) return;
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
      if (pendingNextGroupIdsRef.current.join(',') !== ids.join(',')) return;
      const message = error instanceof Error ? error.message : '后台预生成暂不可用。';
      setNextGroup(items => items.map(question => ids.includes(question.id) ? { ...question, learningPreparationStatus: 'failed', learningPreparationError: message } : question));
    }).finally(() => {
      if (pendingNextGroupIdsRef.current.join(',') === ids.join(',')) setNextGroupPreparing(false);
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
  const toggleSelfCheck = (point: string) => {
    setRecognitionNoKnownPoints(false);
    setSelfChecked((items) => items.includes(point) ? items.filter((item) => item !== point) : [...items, point]);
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
    setSelectedChoice(''); setChoiceChecked(false); setSelfChecked([]); setRecognitionNoKnownPoints(false); setVariantAdded(false);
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
      <p>{questions.length ? nextGroup.length ? `已完成 ${questions.length} 道题。下一组有 ${nextGroup.length} 道，AI 练习包正在后台准备。` : `你完成了 ${questions.length} 道题。可以返回首页，之后再继续。` : reviewMode ? '先回到练习场，挑一个主题继续熟悉。' : '导入一份自己的面试资料，开始做第一组练习。'}</p>
      {questions.length > 0 && <div className="finish-reward"><Sparkles size={17}/><b>本组练习能量 +{questions.length * 5} XP</b></div>}
      <div className="finish-actions"><button className="practice-text-action" onClick={onBack}>返回首页</button>{nextGroup.length > 0 && <button className="practice-text-action practice-continue-group" onClick={continueNextGroup} disabled={nextGroupPreparing}>{nextGroupPreparing ? <><LoaderCircle size={15} className="spin"/> 正在准备下一组</> : <>继续下一组 · {nextGroup.length} 题 <RotateCcw size={15}/></>}</button>}</div>
    </div>
  </div>;

  return <div className={`practice-experience practice-experience-${phase}`}>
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


        {phase === 'learn' && <section className="practice-stage-body" aria-label="理解题目">
          <section className={`practice-learning-explanation ${activePackage?.explanation ? '' : 'is-provisional'}`} aria-label="本题的关键判断">
            <span>{activePackage?.explanation ? '本题关键判断' : '先建立判断方向'}</span>
            <p>{activePackage?.explanation || purposeFor(current.type)}</p>
            {!activePackage?.explanation && <small>{packageGenerating ? 'AI 正在结合题目与参考资料补充专属解释。' : packagePreparing ? current?.learningPreparationStatus === 'queued' ? 'AI 已在后台排队；你可以先继续，内容就绪后会自动出现。' : 'AI 正在后台整理本题；你可以先继续，内容就绪后会自动出现。' : currentPackageError ? 'AI 解释暂不可用，先按题库参考顺序学习。' : configured ? 'AI 会在后台补充本题的判断理由与核对信号。' : '当前为通用解题方向；也可以按题库参考顺序继续。'}</small>}
          </section>
          {learningPoints.length > 0 ? <section className="practice-keypoints" aria-label="处理顺序">
            <div className="practice-keypoints-heading"><div className="practice-keypoints-heading-copy"><span>处理顺序</span><small>{activePackage ? '按步骤看做法、原因和核对信号' : '先看题库中的原始顺序'}</small></div></div>
            <ol>{learningPoints.map((point, pointIndex) => {
              const detail = activePackage?.keyPointDetails?.[pointIndex];
              const reason = activePackage?.keyPointReasons?.[pointIndex];
              const check = activePackage?.keyPointChecks?.[pointIndex];
              return <li key={pointIndex + '-' + point}>
                <span className="practice-point-number">{pointIndex + 1}</span>
                <div className="practice-keypoint-copy">
                  <strong>{point}</strong>
                  {detail && <p className="practice-step-detail"><span>怎么做</span>{detail}</p>}
                  {reason && <p className="practice-step-reason"><span>为什么</span>{reason}</p>}
                  {check && <p className="practice-step-check"><span>核对信号</span>{check}</p>}
                </div>
              </li>;
            })}</ol>
            {activePackage && !hasStepEvidence && <p className="practice-learning-state">这份旧讲解还没有逐步理由和核对信号，可从 AI 拓展中重新整理。</p>}
            {!activePackage && <p className="practice-learning-state" role="status">{packageGenerating ? 'AI 正在为这些步骤补充具体做法、判断理由和完成信号；你可以先继续。' : packagePreparing ? current?.learningPreparationStatus === 'queued' ? '已加入后台队列；当前先按题库顺序学习，AI 内容完成后会自动补充。' : '正在后台生成本题的解释和练习内容；无需停在这里等待。' : currentPackageError ? 'AI 暂时无法补充步骤说明；当前顺序来自题库参考答案。' : configured ? 'AI 预分析完成后会自动出现在本题中；当前可按题库顺序继续。' : '当前顺序来自题库参考答案，可继续进入下一步练习。'}</p>}
          </section> : <div className="practice-no-choice"><p>这道题还没有参考答案，暂时无法提取具体考点。</p><span>{purposeFor(current.type)}</span></div>}
          <button type="button" className="practice-expansion-trigger" onClick={() => setExpansionOpen(true)} aria-haspopup="dialog" aria-expanded={expansionOpen}>
            <span className="practice-expansion-mark">{packageGenerating || packagePreparing ? <LoaderCircle size={17} className="spin"/> : <Sparkles size={17}/>}</span>
            <span className="practice-expansion-copy"><strong>AI 拓展</strong><small>{packageGenerating ? '正在结合本题整理解释' : packagePreparing ? current?.learningPreparationStatus === 'queued' ? '已排队预生成，内容就绪后可展开' : '正在后台预生成本题内容' : currentPackageError ? '解释生成失败，可在卡片中重试' : currentPackageDraft ? '本题 AI 预分析已就绪，待你核对' : activePackage ? '举例、追问，或检验自己的理解' : configured ? '例子、追问和练习内容已在后台准备' : '配置 AI 后可围绕本题继续追问'}</small></span>
            <span className="practice-expansion-open">打开卡片 <ChevronRight size={17}/></span>
          </button>
        </section>}

        {phase === 'recognize' && <section className="practice-stage-body" aria-label="选择练习">
          <div className="practice-stage-heading"><h2>{activePackage?.quiz?.prompt ?? '哪些关键步骤你已经能说清？'}</h2><p>{activePackage?.quiz ? '选一个最合适的答案，查看解析；完成选择后进入自己的回答。' : '勾选能讲清的要点，或标记还不清楚；完成自查后进入自己的回答。'}</p></div>
          {activePackage?.quiz ? <div className="practice-choice-list" role="radiogroup" aria-label={activePackage.quiz.prompt}>
            {activePackage.quiz.options.map((option) => {
              const selected = selectedChoice === option.id;
              const status = choiceChecked ? option.correct ? 'is-correct' : selected ? 'is-wrong' : '' : '';
              return <button type="button" role="radio" aria-checked={selected} key={option.id} className={`practice-choice-option ${selected ? 'is-selected' : ''} ${status}`} onClick={() => { setSelectedChoice(option.id); setChoiceChecked(true); }}>
                <span className="practice-choice-letter">{option.id}</span><span className="practice-choice-copy">{option.text}{choiceChecked && <small>{option.rationale}</small>}</span>{choiceChecked && option.correct && <CheckCircle2 size={18} className="practice-choice-mark"/>}
              </button>;
            })}
            {choiceChecked && selectedOption && <p className={`practice-choice-result ${selectedOption.correct ? 'is-correct' : 'is-wrong'}`} role="status" aria-live="polite"><strong>{selectedOption.correct ? `答对了，你选的是 ${selectedOption.id}。` : `答错了，你选的是 ${selectedOption.id}，正确答案是 ${activePackage.quiz.options.find((option) => option.correct)?.id ?? '未标明'}。`}</strong><span>{activePackage.quiz.explanation}</span></p>}
          </div> : recognitionPoints.length > 0 ? <div className="practice-selfcheck-list">
            {recognitionPoints.map((point) => <label className={`practice-selfcheck-option ${selfChecked.includes(point) ? 'is-checked' : ''}`} key={point}><input type="checkbox" checked={selfChecked.includes(point)} onChange={() => toggleSelfCheck(point)}/><span>{point}</span><Check size={16}/></label>)}
            <label className={`practice-selfcheck-uncertain ${recognitionNoKnownPoints ? 'is-checked' : ''}`}><input type="checkbox" checked={recognitionNoKnownPoints} onChange={(event) => { setRecognitionNoKnownPoints(event.target.checked); if (event.target.checked) setSelfChecked([]); }}/><span>这些步骤我目前还说不清</span><Check size={16}/></label>
            <p>{activePackage ? '至少勾选一条你目前能讲清的内容，或标记还说不清；完成自查后再继续。' : '至少勾选一条你目前能讲清的内容，或标记还说不清；这一步帮你确认复习起点。'}</p>
          </div> : <div className="practice-no-choice"><p>原题没有参考答案，暂时无法生成可靠的识别选项。</p><label className={`practice-selfcheck-uncertain ${recognitionNoKnownPoints ? 'is-checked' : ''}`}><input type="checkbox" checked={recognitionNoKnownPoints} onChange={(event) => setRecognitionNoKnownPoints(event.target.checked)}/><span>我已先独立想过这道题，准备进入作答</span><Check size={16}/></label></div>}
        </section>}

        {phase === 'answer' && <section className="practice-stage-body practice-answer-body" aria-label="用自己的话回答">
          <div className="practice-stage-heading"><h2>用自己的话回答</h2><p>{activePackage?.answerStructure ?? `先写下自己的回答，再看参考思路。本组共 ${questions.length} 题，完成后结束这一轮练习。`}</p></div>
          <section className="answer-writing-panel" aria-label="输入你的面试回答">
            <div className="answer-writing-head"><span>你的回答</span><span className="answer-length">{answer.length} 字</span></div>
            <textarea value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder={current.type === 'experience' ? '用你自己的真实经历回答，可以按 STAR 组织……' : '用自己的话说清结论、步骤和理由……'} rows={8} aria-label="用自己的话回答面试问题"/>
            <div className="answer-writing-footer"><span>{current.type === 'experience' ? '请结合自己的真实经历' : '不用照搬参考答案'}</span><span>建议 30–90 秒</span></div>
          </section>
          {revealed && <section className="practice-reference" aria-label="参考思路">
            <div className="practice-reference-heading"><span className="reference-kicker"><Sparkles size={15}/> {current.answer ? '对照原题参考思路' : activePackage?.suggestedAnswer ? '对照 AI 建议思路' : '参考思路'}</span><button onClick={() => setRevealed(false)} aria-label="收起参考思路"><EyeOff size={16}/></button></div>
            <p>{referenceAnswer || '这道题还没有参考答案。可以把自己的总结补充到题库中。'}</p>
            {!current.answer && activePackage?.suggestedAnswer && <small className="practice-ai-caveat">AI 建议答案仅供核对，技术细节请结合可靠资料确认。</small>}
            {activePackage?.keyPoints?.length ? <ul>{activePackage.keyPoints.map((point, pointIndex) => <li key={pointIndex}>
              <strong>{point}</strong>
              {activePackage.keyPointDetails?.[pointIndex] && <small><b>怎么做</b>{activePackage.keyPointDetails[pointIndex]}</small>}
              {activePackage.keyPointReasons?.[pointIndex] && <small><b>为什么</b>{activePackage.keyPointReasons[pointIndex]}</small>}
              {activePackage.keyPointChecks?.[pointIndex] && <small><b>核对信号</b>{activePackage.keyPointChecks[pointIndex]}</small>}
            </li>)}</ul> : null}
          </section>}
          {analysis && <section className="practice-feedback" aria-label="AI 教练反馈">
            <div className="practice-feedback-heading"><span><Sparkles size={16}/> AI 教练反馈</span><small>练习建议</small></div>
            <div className="feedback-pair"><div><b>你提到了</b>{analysis.covered?.length ? analysis.covered.map((item, itemIndex) => <p key={`covered-${itemIndex}`}>{item}</p>) : <p>补充具体步骤或例子，会更有说服力。</p>}</div><div><b>可以再补充</b>{analysis.additions?.length ? analysis.additions.map((item, itemIndex) => <p key={`addition-${itemIndex}`}>{item}</p>) : <p>{analysis.structure || '保持表达清楚、层次分明。'}</p>}</div></div>
            {analysis.caution?.map((item, itemIndex) => <p className="feedback-caution" key={`caution-${itemIndex}`}>留意：{item}</p>)}
          </section>}
        </section>}
        {currentPackageError && phase !== 'learn' && <div className="practice-package-error" role="alert">
          <div><b><AlertCircle size={15}/> AI 生成失败</b><p>{currentPackageError}</p></div>
          <button type="button" onClick={() => void generatePackage()} disabled={packageBusy || !configured}>{packageBusy ? '正在重试…' : '重试生成'}</button>
        </div>}
      </main>

      {current && <dialog ref={expansionDialogRef} className="practice-expansion-dialog" aria-labelledby="practice-expansion-title" onClose={() => setExpansionOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) expansionDialogRef.current?.close(); }}>
        <section className="practice-expansion-sheet">
          <header className="practice-expansion-header">
            <div className="practice-expansion-heading">
              <span className="practice-expansion-mark"><Sparkles size={17}/></span>
              <div><small>本题的 AI 学习卡片</small><h2 id="practice-expansion-title">继续理解这道题</h2></div>
            </div>
            <button type="button" className="practice-expansion-close" aria-label="关闭 AI 拓展" onClick={() => expansionDialogRef.current?.close()}><X size={19}/></button>
          </header>
          <div className="practice-expansion-context"><span>{current.category || '当前题目'}</span><p>{current.question}</p></div>
          {activePackage?.source === 'ai' && !activePackage.reviewed && <p className="practice-ai-generated-note"><Sparkles size={13}/> AI 生成 · 未经人工核验，关键事实请对照原资料确认。</p>}
          <div className="practice-expansion-scroll">
            {packageBusy && packageGenerationFor === current.id && <p className="practice-expansion-status" role="status"><LoaderCircle size={15} className="spin"/> AI 正在结合题目资料整理解释和练习内容…</p>}
            {packagePreparing && <p className="practice-expansion-status" role="status"><LoaderCircle size={15} className="spin"/> {current.learningPreparationStatus === 'queued' ? '已排入后台队列；生成完成后会自动显示。' : '正在后台准备本题讲解与练习内容。'}</p>}
            {currentPackageDraft && <div className="practice-package-review" role="region" aria-label="AI 练习包草稿">
              <div><b><Sparkles size={15}/> AI 拆解草稿 · 待核对</b><p>预分析已存入项目数据库，可先用于本轮学习；核对答案与技术事实后保存，即可在之后练习中复用。</p></div>
              <div className="practice-package-actions"><button type="button" className="practice-package-save" onClick={() => void savePackageDraft()} disabled={packageBusy}>{packageBusy ? '保存中…' : '核对并保存'}</button><button type="button" className="practice-package-discard" onClick={() => { if (current) { setPackageDrafts((drafts) => { const next = { ...drafts }; delete next[current.id]; return next; }); setPackageDismissed((items) => ({ ...items, [current.id]: true })); } }} disabled={packageBusy}>丢弃草稿</button></div>
            </div>}
            {currentPackageError && <div className="practice-package-error" role="alert">
              <div><b><AlertCircle size={15}/> AI 讲解暂不可用</b><p>{currentPackageError}</p></div>
              <button type="button" onClick={() => void generatePackage()} disabled={packageBusy || !configured}>{packageBusy ? '正在重试…' : '重试生成'}</button>
            </div>}
            {configured && activePackage && <div className="practice-ai-tutor-tools"><button type="button" onClick={() => void generatePackage()} disabled={packageBusy} title="重新生成本题讲解"><RotateCcw size={14}/><span>重新整理本题内容</span></button></div>}
            {currentTutorMessages.length > 0 ? <div className="practice-ai-tutor-thread" aria-live="polite">
              {currentTutorMessages.map((message, messageIndex) => <div className={'practice-ai-tutor-message is-' + message.role} key={messageIndex + '-' + message.content}>
                <span>{message.role === 'assistant' ? <Sparkles size={13}/> : '你'}</span><p>{message.content}</p>
              </div>)}
              {currentTutorBusy && <div className="practice-ai-tutor-message is-assistant is-pending"><span><Sparkles size={13}/></span><p><LoaderCircle size={13} className="spin"/> 正在结合本题资料整理回答…</p></div>}
            </div> : <div className="practice-expansion-intro"><b>让 AI 帮你把步骤想明白</b><p>可以问“为什么先做这一步”，也可以让 AI 用一个真实场景带你走一遍。</p></div>}
            {currentTutorError && <p className="practice-ai-tutor-error" role="alert">{currentTutorError} 可保留问题后重试。</p>}
            {configured && currentTutorMessages.length === 0 && <div className="practice-ai-tutor-prompts" aria-label="建议从这里开始">
              {['换种简单说法', '举一个实际例子', '为什么要按这个顺序？'].map((prompt) => <button type="button" key={prompt} onClick={() => void askTutor(prompt)} disabled={currentTutorBusy}>{prompt}</button>)}
            </div>}
            {(activePackage || current.answer) && <details className="practice-expansion-resources">
              <summary>追问、参考答案与其他练习</summary>
              <div className="practice-support-content">
                {activePackage?.memoryCue && <section className="practice-memory-cue"><span>记忆线索</span><strong>{activePackage.memoryCue}</strong></section>}
                {activePackage?.purpose && <section className="practice-learning-purpose"><span>面试官想验证</span><p>{activePackage.purpose}</p></section>}
                {activePackage?.answerStructure && <section className="practice-answer-structure"><span>组织成面试回答</span><p>{activePackage.answerStructure}</p></section>}
                {activePackage?.followUps?.length ? <section className="practice-followups" aria-label="面试官可能追问">
                  <div className="practice-followups-heading"><b>面试官可能继续追问</b><span>任选一题试着回答，AI 可以帮你复盘</span></div>
                  <div className="practice-followup-list">{activePackage.followUps.map((followUp, followUpIndex) => {
                    const followUpAnalysis = followUpAnalyses[followUpIndex];
                    return <details className="practice-followup-card" key={followUpIndex + '-' + followUp.question}>
                      <summary><span>追问 {followUpIndex + 1}</span><strong>{followUp.question}</strong></summary>
                      <div className="practice-followup-practice">
                        <p className="practice-followup-intent"><small>面试官想确认</small>{followUp.interviewerIntent}</p>
                        <label><span>试着现场回答</span><textarea rows={3} value={followUpAnswers[followUpIndex] ?? ''} onChange={(event) => setFollowUpAnswers((items) => ({ ...items, [followUpIndex]: event.target.value }))} placeholder="先按自己的经验和判断回答，不用看参考锚点。"/></label>
                        <button type="button" className="practice-followup-submit" onClick={() => void askFollowUpCoach(followUpIndex, followUp)} disabled={followUpBusy !== null || !followUpAnswers[followUpIndex]?.trim() || !configured}>{followUpBusy === followUpIndex ? <><LoaderCircle size={14} className="spin"/> 正在分析</> : <><Sparkles size={14}/> AI 点评这次回答</>}</button>
                        {followUpAnalysis && <div className="practice-followup-feedback" role="status" aria-live="polite"><b>这次回答的反馈</b><div><span>已经覆盖</span><p>{followUpAnalysis.covered?.length ? followUpAnalysis.covered.join('；') : '还没有明确覆盖关键点，可以补充具体依据。'}</p></div><div><span>下一步补充</span><p>{followUpAnalysis.additions?.length ? followUpAnalysis.additions.join('；') : followUpAnalysis.structure || '保持表达简洁，并说明判断依据。'}</p></div>{followUpAnalysis.caution?.length > 0 && <small>需要核实：{followUpAnalysis.caution.join('；')}</small>}</div>}
                        <details className="practice-followup-guide"><summary>答完后查看回答锚点</summary><p>{followUp.answerGuide}</p></details>
                      </div>
                    </details>;
                  })}</div>
                </section> : null}
                {current.answer && <details className="practice-source-details"><summary>对照原题参考答案</summary><p>{current.answer}</p></details>}
                {!current.answer && activePackage?.suggestedAnswer && <details className="practice-source-details"><summary>核对 AI 建议答案</summary><p>{activePackage.suggestedAnswer}</p><small className="practice-ai-caveat">这份建议需要先核对事实，再保存为题目参考答案。</small></details>}
                {activePackage?.variant && <details className="practice-variant-details"><summary><span className="practice-ai-tag"><Sparkles size={13}/> AI 情景练习</span><strong>换个场景检验思路</strong></summary><p>{activePackage.variant.question}</p><small>练习重点：{activePackage.variant.focus}</small><button type="button" onClick={() => void addVariant()} disabled={packageBusy || variantAdded || Boolean(currentPackageDraft)}>{currentPackageDraft ? '先保存到题库' : packageBusy ? '正在加入…' : variantAdded ? '已加入题库' : '加入我的题库'}</button></details>}
              </div>
            </details>}
          </div>
          <form className="practice-ai-tutor-form practice-expansion-composer" onSubmit={(event) => { event.preventDefault(); void askTutor(); }}>
            <textarea value={tutorInput} onChange={(event) => setTutorInput(event.target.value)} maxLength={1400} rows={2} placeholder={configured ? '问 AI：这一步为什么先做？能举个例子吗？' : '启用 AI 后可在这里针对本题追问'} aria-label="向 AI 学习教练提问" disabled={!configured || currentTutorBusy}/>
            <button type="submit" aria-label="发送问题" disabled={!configured || !tutorInput.trim() || currentTutorBusy}>{currentTutorBusy ? <LoaderCircle size={16} className="spin"/> : <Send size={15}/>}<span>{currentTutorBusy ? '思考中' : '提问'}</span></button>
            {!configured && <small>请先在首页设置中配置 AI，开启本题讲解与追问。</small>}
          </form>
        </section>
      </dialog>}

      <footer className={`practice-dock practice-dock-${phase} ${revealed ? 'reference-is-open' : ''}`}>
        {phase === 'learn' && <button type="button" className="practice-primary-next" onClick={() => advancePhaseQuestion('recognize')}>继续 <span>→</span></button>}
        {phase === 'recognize' && activePackage?.quiz && <div className="practice-phase-actions">
          <button type="button" className="practice-primary-next" onClick={() => advancePhaseQuestion('answer')} disabled={!recognitionReady}>{!recognitionReady ? '先选择一个答案' : index + 1 < questions.length ? '完成选择，继续' : '完成选择，开始回答'} <span>→</span></button>
        </div>}
        {phase === 'recognize' && !activePackage?.quiz && <div className="practice-phase-actions"><button type="button" className="practice-primary-next" onClick={() => advancePhaseQuestion('answer')} disabled={!recognitionReady}>{!recognitionReady ? '先完成自我判断' : index + 1 < questions.length ? '完成自查，继续' : '完成自查，开始回答'} <span>→</span></button></div>}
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
