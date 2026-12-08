import type { UserProfile } from './profile';
import type { HomeTheme } from './homeTheme';
import type { A2UILearningBlock, A2UISelectionTask, LearningSurfaceDefinition } from './a2ui';

export type { A2UIBlock, A2UIComponent, A2UILearningBlock, A2UISelectionTask, A2UISurface, LearningSurfaceDefinition } from './a2ui';

export type Mastery = 'new' | 'weak' | 'fuzzy' | 'known';
export type QuestionType = 'knowledge' | 'scenario' | 'experience' | 'other';
export type Category = { id: string; title: string; sortOrder: number; questionCount: number; knownCount: number };
export type LearningPresentation =
  | { mode: 'sequence'; rationale: string; items: Array<{ title: string; body: string; reason?: string; signal?: string }> }
  | { mode: 'relationships'; rationale: string; focus: string; nodes: Array<{ title: string; body: string }>; relationships: Array<{ from: number; to: number; label: string; reason?: string }>; takeaway: string }
  | { mode: 'coach'; rationale: string; prompt: string; hint: string; takeaway: string }
  | { mode: 'example'; rationale: string; scenario: string; reasoning: string; takeaway: string }
  | { mode: 'contrast'; rationale: string; leftLabel: string; leftBody: string; rightLabel: string; rightBody: string }
  | { mode: 'checklist'; rationale: string; items: string[] }
  | { mode: 'insight'; rationale: string; body: string }
  | { mode: 'composition'; rationale: string; blocks: A2UILearningBlock[]; inferenceNote?: string; selectionTask?: A2UISelectionTask };
export type LearningRecallCheck = { prompt: string; hint: string; successSignal: string };
export type LearningPackage = {
  version: 1;
  source: 'ai';
  generatedAt: string;
  reviewed: boolean;
  requiresReview: boolean;
  purpose: string;
  explanation: string;
  answerStructure: string;
  keyPoints: string[];
  keyPointDetails?: string[];
  keyPointReasons?: string[];
  keyPointChecks?: string[];
  presentation?: LearningPresentation;
  recallCheck?: LearningRecallCheck | null;
  memoryCue?: string;
  followUps?: Array<{ question: string; interviewerIntent: string; answerGuide: string }>;
  quiz: null | {
    prompt: string;
    options: Array<{ id: string; text: string; correct: boolean; rationale: string }>;
    explanation: string;
  };
  variant: null | { question: string; focus: string; answerGuide: string };
  suggestedAnswer: string;
};
export type LearningTutorMessage = { role: 'user' | 'assistant'; content: string; surface?: LearningSurfaceDefinition; surfaceOrigin?: 'ai' | 'local-fallback' };
export type LearningPreparationStatus = 'queued' | 'processing' | 'ready' | 'failed';
export type LearningPreparation = { questionId: string; status: LearningPreparationStatus; package: LearningPackage | null; error: string };
export type Question = {
  id: string; bookId: string; categoryId: string | null; category: string | null; question: string; answer: string;
  type: QuestionType; sourceExcerpt: string; tags: string[]; isFavorite: boolean; status: Mastery; attempts: number; nextReviewAt?: string | null; note?: string;
  learningPackage?: LearningPackage | null;
  learningPreparationStatus?: LearningPreparationStatus | null;
  learningPreparationError?: string | null;
  preparedLearningPackage?: LearningPackage | null;
};
export type Book = { id: string; title: string; source_name?: string; sourceName?: string; description?: string; questionCount: number; categoryCount: number; practicedCount: number; dueCount?: number; practiceGroupSize?: LearningPlan['practiceGroupSize']; initialPreparationGroups?: LearningPlan['initialPreparationGroups'] };
export type BookDetail = { book: Book; categories: Category[]; questions: Question[] };
export type Dashboard = { books: Book[]; selectedBook: Book | null; categories: Category[]; stats: { practicedThisWeek: number; practicedToday: number; practicedTotal: number; dueForReview: number; streak: number; xp: number; questionCount: number }; practiceDays: string[]; recent: Array<{ createdAt: string; mastery: Mastery; question: string }> };
export type InterviewCitation = { url: string; title: string; startIndex: number; endIndex: number }; export type InterviewMessage = { id: string; role: 'assistant' | 'user'; content: string; questionId: string | null; turnKind: string; clientTurnId?: string | null; citations: InterviewCitation[] };
export type InterviewReport = { summary: string; strengths: string[]; nextFocus: string[]; questions: Array<{ questionId: string; covered: string[]; additions: string[]; structure: string; caution: string[] }> };
export type InterviewPhase = 'introduction' | 'interview' | 'candidate_questions' | 'completed';
export type InterviewSession = { id: string; role: string; bookId: string; status: 'active' | 'completed'; phase: InterviewPhase; questionCount: number; maxFollowups: number; questionIds: string[]; currentIndex: number; followups: number; fileId?: string | null; fileName?: string | null; messages: InterviewMessage[]; report: InterviewReport | null };
export type AppPreferences = { homeTheme: HomeTheme; hasStoredHomeTheme: boolean };
export type LearningPlan = { practiceGroupSize: 3 | 5 | 8 | 10; initialPreparationGroups: 0 | 1 | 2 | 3 };
export type AIImportQuestion = { question: string; answer: string; category: string; type: QuestionType; sourceExcerpt: string; tags: string[] };
export type AIImportResult = { questions: AIImportQuestion[]; warnings: string[]; analyzedParts: number; extractedCount: number; acceptedCount: number };
export type AIImportAnswerSuggestion = { questionIndex: number; answer: string; basis: 'source' | 'general' | 'experience-outline'; evidenceExcerpt: string; caution: string };
export type AIImportReviewFinding = { questionIndex: number; relatedQuestionIndices: number[]; issue: 'ambiguous' | 'incomplete' | 'answer-conflict' | 'possible-duplicate' | 'category-mismatch'; summary: string; suggestion: string; evidenceExcerpt: string };
export type AIUsage = { period: 'month' | 'all'; requests: number; inputTokens: number; outputTokens: number; cacheHitTokens: number; cacheMissTokens: number; ocrPages: number; asrSeconds: number; ttsCharacters: number; estimatedCostUsd: number; unpricedRequests: number; updatedAt: string };
export type AIAccountBalance = { isAvailable: boolean; balanceCny: string | null; updatedAt: string };

const request = async <T>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, { ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers } });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(value.error ?? `请求失败（${response.status}）`);
  return value as T;
};
async function asBase64(blob: Blob): Promise<string> { const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = ''; const size = 0x8000; for (let i = 0; i < bytes.length; i += size) binary += String.fromCharCode(...bytes.subarray(i, i + size)); return btoa(binary); }
export const api = {
  getDashboard: () => request<Dashboard>('/api/dashboard'),
  getBooks: () => request<Book[]>('/api/books'),
  setActiveBook: (bookId: string) => request<{ bookId: string }>('/api/books/active', { method: 'PUT', body: JSON.stringify({ bookId }) }),
  getBook: (id: string) => request<BookDetail>(`/api/books/${id}`),
  importBook: (data: unknown) => request<{ book: Book; questionCount: number; preparationQueued: number; duplicate?: boolean }>('/api/books/import', { method: 'POST', body: JSON.stringify(data) }),
  updateQuestion: (id: string, data: unknown) => request<{ ok: boolean }>(`/api/questions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  generateLearningPackage: (id: string) => request<LearningPackage>(`/api/ai/questions/${id}/learning-package`, { method: 'POST', body: '{}' }),
  queueLearningPreparations: (questionIds: string[]) => request<{ preparations: LearningPreparation[] }>('/api/ai/learning-preparations', { method: 'POST', body: JSON.stringify({ questionIds }) }),
  getLearningPreparations: (questionIds: string[]) => request<{ preparations: LearningPreparation[] }>(`/api/ai/learning-preparations?ids=${encodeURIComponent(questionIds.join(','))}`),
  askLearningTutor: (id: string, data: { messages: LearningTutorMessage[]; learningPackage?: LearningPackage }) => request<{ reply: string; surface: LearningSurfaceDefinition | null; surfaceOrigin?: 'ai' | 'local-fallback' }>(`/api/ai/questions/${id}/tutor`, { method: 'POST', body: JSON.stringify(data) }),
  saveLearningPackage: (id: string, learningPackage: LearningPackage) => request<LearningPackage>(`/api/questions/${id}/learning-package`, { method: 'PUT', body: JSON.stringify(learningPackage) }),
  addLearningVariant: (id: string) => request<{ id: string; alreadyExists: boolean }>(`/api/questions/${id}/learning-package/variant`, { method: 'POST', body: '{}' }),
  deleteLearningPackage: (id: string) => request<{ ok: boolean }>(`/api/questions/${id}/learning-package`, { method: 'DELETE' }),
  addQuestion: (data: unknown) => request<{ id: string }>('/api/questions', { method: 'POST', body: JSON.stringify(data) }),
  deleteQuestion: (id: string) => request<{ deleted: boolean }>(`/api/questions/${id}`, { method: 'DELETE' }),
  toggleFavorite: (id: string) => request<{ isFavorite: boolean }>(`/api/questions/${id}/favorite`, { method: 'PATCH' }),
  saveProgress: (data: unknown) => request<{ ok: boolean; nextReviewAt: string; xpAwarded: number; totalXp: number }>('/api/progress', { method: 'POST', body: JSON.stringify(data) }),
  getReview: (bookId?: string) => request<Question[]>(`/api/review${bookId ? `?bookId=${bookId}` : ''}`),
  getSettings: () => request<{ deepseekConfigured: boolean; model: string; baseUrl: string } & LearningPlan>('/api/settings'),
  saveLearningPlan: (plan: LearningPlan) => request<LearningPlan>('/api/settings/learning-plan', { method: 'PUT', body: JSON.stringify(plan) }),
  getAIUsage: (period: 'month' | 'all') => request<AIUsage>(`/api/ai/usage?period=${period}`),
  getAIAccountBalance: () => request<AIAccountBalance>('/api/ai/balance'),
  organizeImport: (fileName: string, text: string) => request<AIImportResult>('/api/ai/import/organize', { method: 'POST', body: JSON.stringify({ fileName, text }) }),
  suggestImportAnswers: (data: { fileName: string; direction: string; sourceText: string; questions: Array<{ questionIndex: number; question: string; category: string; type: QuestionType; sourceExcerpt: string }> }) => request<{ suggestions: AIImportAnswerSuggestion[]; omittedCount: number; warnings: string[] }>('/api/ai/import/answer-suggestions', { method: 'POST', body: JSON.stringify(data) }),
  reviewImportQuestions: (data: { fileName: string; direction: string; sourceText: string; questions: Array<{ questionIndex: number; question: string; answer: string; answerOrigin: 'provided' | 'missing' | 'ai-pending'; category: string; type: QuestionType; sourceExcerpt: string }>; allQuestionTitles: Array<{ questionIndex: number; question: string; category: string }> }) => request<{ findings: AIImportReviewFinding[]; reviewedCount: number; warnings: string[] }>('/api/ai/import/review', { method: 'POST', body: JSON.stringify(data) }),
  getPreferences: () => request<AppPreferences>('/api/preferences'),
  saveHomeTheme: (homeTheme: HomeTheme) => request<{ homeTheme: HomeTheme }>('/api/preferences/home-theme', { method: 'PUT', body: JSON.stringify({ homeTheme }) }),
  saveApiKey: (apiKey: string) => request<{ deepseekConfigured: boolean }>('/api/settings/api-key', { method: 'PUT', body: JSON.stringify({ apiKey }) }),
  getProfile: () => request<UserProfile>('/api/profile'),
  saveProfile: (profile: UserProfile) => request<UserProfile>('/api/profile', { method: 'PUT', body: JSON.stringify(profile) }),
  uploadInterviewFile: async (file: File, purpose: 'text_recognition'|'rich_layout_recognition' = 'text_recognition') => request<{fileId:string;fileName:string}>('/api/ai/files', { method:'POST', body:JSON.stringify({fileName:file.name,data:await asBase64(file),purpose}) }),
  ocrFile: async (file: File, purpose: 'text_recognition'|'rich_layout_recognition' = 'text_recognition') => request<{text:string;pageCount:number;pages:Array<{index:number;text:string;finishReason:string}>}>('/api/ai/ocr', { method:'POST', body:JSON.stringify({fileName:file.name,data:await asBase64(file),purpose}) }),
  transcribeAudio: async (blob: Blob) => request<{text:string;durationMs:number}>('/api/ai/asr', { method:'POST', body:JSON.stringify({audio:await asBase64(blob)}) }),
  synthesize: async (text: string, voiceId: 'stella'|'tide' = 'stella') => { const response=await fetch('/api/ai/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,voiceId})}); if(!response.ok){const value=await response.json().catch(()=>({}));throw new Error(value.error??'语音合成失败。');} return response.blob(); },
  analyzeAnswer: (data: unknown) => request<{ analysis: { covered: string[]; additions: string[]; structure: string; caution: string[] } }>('/api/ai/analyze', { method: 'POST', body: JSON.stringify(data) }),
  startInterview: (data: unknown) => request<InterviewSession>('/api/interviews', { method: 'POST', body: JSON.stringify(data) }),
  getInterview: (id: string) => request<InterviewSession>(`/api/interviews/${id}`),
  getActiveInterview: () => request<{ sessionId: string | null; session: InterviewSession | null }>('/api/interviews/active'),
  setActiveInterview: (sessionId: string | null) => request<{ sessionId: string | null }>('/api/interviews/active', { method: 'PUT', body: JSON.stringify({ sessionId }) }),
  finishInterview: (id: string) => request<InterviewSession>(`/api/interviews/${id}/finish`, { method: 'POST', body: '{}' }),
  getReport: (id: string) => request<InterviewReport>(`/api/interviews/${id}/report`, { method: 'POST', body: '{}' }),
  async streamAnswer(id: string, data: { answer: string; clientTurnId: string }, handlers: { status: (text: string) => void; delta: (text: string) => void; citations: (citations: InterviewCitation[]) => void; done: (session: InterviewSession) => void; error: (text: string) => void }) {
    const response = await fetch(`/api/interviews/${id}/answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (!response.ok || !response.body) { const value = await response.json().catch(() => ({})); throw new Error(value.error ?? '无法连接到面试服务。'); }
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
    let completed = false;
    let streamError = '';
    const dispatch = (block: string) => {
      const eventName = block.split(/\r?\n/).find(line => line.startsWith('event:'))?.slice(6).trim();
      const dataLine = block.split(/\r?\n/).find(line => line.startsWith('data:'))?.slice(5).trim();
      if (!dataLine) return;
      let payload: any;
      try { payload = JSON.parse(dataLine); } catch { return; }
      if (eventName === 'status') handlers.status(payload.message);
      if (eventName === 'delta') handlers.delta(payload.text);
      if (eventName === 'citations') handlers.citations(payload.citations ?? []);
      if (eventName === 'done') { completed = true; handlers.done(payload.session); }
      if (eventName === 'error') { streamError = String(payload.message ?? '面试官暂时无法回应。'); handlers.error(streamError); }
    };
    const consumeBlocks = () => {
      let boundary: RegExpExecArray | null;
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        dispatch(buffer.slice(0, boundary.index));
        buffer = buffer.slice(boundary.index + boundary[0].length);
      }
    };
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true });
      consumeBlocks();
    }
    buffer += decoder.decode();
    consumeBlocks();
    if (buffer.trim()) dispatch(buffer);
    if (streamError) return;
    if (!completed) throw new Error('面试连接意外中断，刚才的回答已保留，可重试。');
  },
  exportBackup: () => fetch('/api/backup').then(async r => { if (!r.ok) throw new Error('导出失败'); return r.blob(); }),
  restoreBackup: (backup: unknown, mode: 'merge'|'replace') => request<{ ok: boolean; bookCount: number }>('/api/backup/restore', { method:'POST', body: JSON.stringify({ ...(backup as object), mode }) })
};
