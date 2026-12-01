import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, BookOpen, BookOpenCheck, CalendarCheck2, Check, ChevronDown, ChevronRight, CircleHelp, Heart, Layers3, Pencil, Plus, Search, Sparkles, Target, Trash2, UploadCloud, X, Coins, LoaderCircle } from 'lucide-react';
import { api, type AIUsage, type Book, type Dashboard, type Question } from './lib/api';
import { DEFAULT_PROFILE, type UserProfile } from './lib/profile';

type Props = { book: Book | null; stats: Dashboard['stats']; practiceDays: string[]; profile: UserProfile; onProfileChange: (profile: UserProfile) => Promise<UserProfile>; onLocalNavigationChange: (hasLocalBack: boolean) => void; onImport: () => void; onRefresh: () => void; onToast: (message: string) => void };
const quickFilters = ['全部', '未练习', '需巩固', '待回顾', '已掌握', '收藏'];

function makeAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    const cleanUp = () => URL.revokeObjectURL(objectUrl);
    image.onload = () => {
      const side = 192;
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const context = canvas.getContext('2d');
      if (!context) { cleanUp(); reject(new Error('无法处理这张图片。')); return; }
      const sourceSide = Math.min(image.naturalWidth, image.naturalHeight);
      const sx = (image.naturalWidth - sourceSide) / 2;
      const sy = (image.naturalHeight - sourceSide) / 2;
      context.drawImage(image, sx, sy, sourceSide, sourceSide, 0, 0, side, side);
      cleanUp();
      try { resolve(canvas.toDataURL('image/jpeg', 0.8)); }
      catch { reject(new Error('无法保存这张图片，请换一张试试。')); }
    };
    image.onerror = () => { cleanUp(); reject(new Error('图片读取失败，请换一张试试。')); };
    image.src = objectUrl;
  });
}

export function LibraryPage({ book, stats, practiceDays, profile, onProfileChange, onLocalNavigationChange, onImport, onRefresh, onToast }: Props) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selected, setSelected] = useState('全部');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [categoryForNew, setCategoryForNew] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Question | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.name);
  const [aiUsage, setAIUsage] = useState<AIUsage | null>(null);
  const [aiUsagePeriod, setAIUsagePeriod] = useState<'month' | 'all'>('month');
  const [aiUsageLoading, setAIUsageLoading] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const reload = async () => {
    if (!book) { setQuestions([]); setCategories([]); return; }
    const data = await api.getBook(book.id);
    setQuestions(data.questions);
    setCategories(data.categories.map(category => category.title));
  };

  useEffect(() => {
    setActiveCategory(null);
    setSelected('全部');
    setSearch('');
    void reload().catch(error => onToast(error.message));
  }, [book?.id]);
  useEffect(() => { onLocalNavigationChange(activeCategory !== null); }, [activeCategory, onLocalNavigationChange]);
  useEffect(() => { setNameDraft(profile.name); }, [profile.name]);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'smooth' }); }, [activeCategory]);
  useEffect(() => { let alive = true; setAIUsageLoading(true); void api.getAIUsage(aiUsagePeriod).then(value => alive && setAIUsage(value)).catch(error => { if (alive) onToast(error instanceof Error ? error.message : 'AI 用量暂时无法读取。'); }).finally(() => alive && setAIUsageLoading(false)); return () => { alive = false; }; }, [aiUsagePeriod]);

  const counts = useMemo(() => ({
    total: questions.length,
    new: questions.filter(question => question.status === 'new').length,
    weak: questions.filter(question => question.status === 'weak' || question.status === 'fuzzy').length,
    known: questions.filter(question => question.status === 'known').length,
    favorites: questions.filter(question => question.isFavorite).length,
  }), [questions]);
  const practicedCount = counts.total - counts.new;
  const practicedPercent = counts.total ? Math.round((practicedCount / counts.total) * 100) : 0;

  const categoryNames = useMemo(() => {
    const names = [...categories];
    questions.forEach(question => {
      if (question.category && !names.includes(question.category)) names.push(question.category);
    });
    if (questions.some(question => !question.category) && !names.includes('未分类')) names.push('未分类');
    return names;
  }, [categories, questions]);

  const weekActivity = useMemo(() => {
    const today = new Date();
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      const key = dateKey(date);
      return { key, label: ['一', '二', '三', '四', '五', '六', '日'][index], date: date.getDate(), practiced: practiceDays.includes(key), today: key === dateKey(today) };
    });
  }, [practiceDays]);
  const questionsInCategory = activeCategory ? questions.filter(question => (question.category || '未分类') === activeCategory) : [];

  const filtered = useMemo(() => questions.filter(question => {
    const matchesCategory = activeCategory !== null && (question.category || '未分类') === activeCategory;
    const matchesFilter = selected === '全部'
      || (selected === '未练习' && question.status === 'new')
      || (selected === '需巩固' && (question.status === 'weak' || question.status === 'fuzzy'))
      || (selected === '待回顾' && question.status === 'fuzzy')
      || (selected === '已掌握' && question.status === 'known')
      || (selected === '收藏' && question.isFavorite)
      || (!quickFilters.includes(selected) && (question.category || '未分类') === selected);
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || question.question.toLowerCase().includes(term) || question.answer.toLowerCase().includes(term);
    return matchesCategory && matchesFilter && matchesSearch;
  }), [questions, activeCategory, selected, search]);

  const chooseFilter = (filter: string) => {
    setSelected(filter);
  };

  const save = async (item: Question | null, form: HTMLFormElement) => {
    const formData = new FormData(form);
    const payload = { question: String(formData.get('question') || '').trim(), answer: String(formData.get('answer') || ''), category: String(formData.get('category') || categoryForNew || '未分类'), type: item?.type ?? 'knowledge' };
    if (!payload.question) return;
    setBusy(true);
    try {
      if (item) await api.updateQuestion(item.id, payload);
      else if (book) await api.addQuestion({ bookId: book.id, ...payload });
      await reload(); onRefresh(); onToast(item ? '题目已保存' : '题目已添加'); setEditing(null); setAdding(false); setCategoryForNew('');
    } catch (error) { onToast(error instanceof Error ? error.message : '保存失败'); }
    finally { setBusy(false); }
  };

  const favorite = async (item: Question) => {
    try { await api.toggleFavorite(item.id); await reload(); }
    catch (error) { onToast(error instanceof Error ? error.message : '操作失败'); }
  };

  const remove = async (item: Question) => {
    if (!window.confirm('删除这道题？相关练习记录也会一并删除。')) return;
    try { await api.deleteQuestion(item.id); await reload(); onRefresh(); onToast('题目已删除'); }
    catch (error) { onToast(error instanceof Error ? error.message : '删除失败'); }
  };

  const saveProfileName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = nameDraft.trim().slice(0, 30);
    if (!name) { onToast('用户名不能为空。'); return; }
    try {
      const saved = await onProfileChange({ ...profile, name });
      setNameDraft(saved.name);
      setEditingName(false);
      onToast('用户名已保存到项目数据库。');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '用户名保存失败。');
    }
  };

  const chooseAvatar = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { onToast('请选择图片文件。'); return; }
    if (file.size > 12 * 1024 * 1024) { onToast('头像图片不能超过 12 MB。'); return; }
    try {
      const avatar = await makeAvatarDataUrl(file);
      await onProfileChange({ ...profile, avatar });
      onToast('头像已保存到项目数据库。');
    } catch (error) {
      onToast(error instanceof Error ? error.message : '头像保存失败。');
    }
  };

  return <div className={`page-stack library-page ${activeCategory ? 'is-category-detail' : ''}`}>
    <header className={`library-page-head ${activeCategory ? 'library-category-detail-head' : ''}`}>
      {activeCategory ? <>
        <button type="button" className="library-back-action" onClick={() => { setActiveCategory(null); setSelected('全部'); setSearch(''); }}><ArrowLeft size={16}/> 返回按分类浏览</button>
        <div className="library-detail-title"><span className="library-page-kicker">{book?.title ?? '我的'}</span><h1>{activeCategory}</h1><p>{questionsInCategory.length} 道题 · 在本分类中查找和整理</p></div>
        <button className="button button-secondary library-detail-add" onClick={() => { setCategoryForNew(activeCategory); setAdding(true); }}><Plus size={15}/> 新增题目</button>
      </> : <>
        <div className="library-profile-avatar-wrap">
          <button type="button" className="library-profile-avatar-action" onClick={() => avatarInputRef.current?.click()} aria-label="选择头像">
            <img className={`library-profile-image${profile.avatar === DEFAULT_PROFILE.avatar ? ' is-default-avatar' : ''}`} src={profile.avatar} alt="" />
            <span><Pencil size={12}/>更换</span>
          </button>
          <input ref={avatarInputRef} type="file" accept="image/*" hidden onChange={(event) => { void chooseAvatar(event.target.files?.[0]); event.target.value = ''; }}/>
        </div>
        <div className="library-profile-copy">
          {editingName ? <form className="library-profile-edit-form" onSubmit={saveProfileName}>
            <input aria-label="用户名" value={nameDraft} maxLength={30} onChange={(event) => setNameDraft(event.target.value)} autoFocus />
            <button type="submit" aria-label="保存用户名" title="保存"><Check size={14}/></button>
            <button type="button" aria-label="取消编辑用户名" title="取消" onClick={() => { setNameDraft(profile.name); setEditingName(false); }}><X size={14}/></button>
          </form> : <div className="library-profile-name-row"><span className="library-profile-name">{profile.name}</span><button type="button" aria-label="编辑用户名" title="编辑用户名" onClick={() => setEditingName(true)}><Pencil size={12}/></button></div>}
          <h1>MY SPACE</h1>
          <p>学习统计与题库分类，继续你的练习。</p>
        </div>
        <button className="library-import-action" onClick={onImport}><UploadCloud size={17}/><span>导入题库</span></button>
      </>}
    </header>

    {!book ? <div className="surface-card empty-library library-empty-card">
      <div className="empty-illustration"><BookOpen size={24}/></div>
      <h2>先建立你的第一个题库</h2>
      <p>导入 Word、文本或 Markdown，整理成自己的面试题本。</p>
      <button className="button button-primary" onClick={onImport}><Plus size={17}/> 导入面试题</button>
    </div> : activeCategory === null ? <>
      <section className="my-learning-overview" aria-labelledby="my-learning-title">
        <div className="my-learning-heading">
          <div><span className="my-learning-kicker">LEARNING OVERVIEW</span><h2 id="my-learning-title">学习统计</h2><p>{book.title}</p></div>
        </div>
        <div className="my-learning-progress">
          <div className="my-learning-progress-copy"><span>本题库练习进度</span><b>{practicedCount}<small> / {counts.total} 道</small></b></div>
          <div className="my-learning-progress-track" role="progressbar" aria-label="已练习题目比例" aria-valuemin={0} aria-valuemax={100} aria-valuenow={practicedPercent}><span style={{ width: `${practicedPercent}%` }}/></div>
        </div>
        <div className="my-learning-metrics">
          <article><span><CalendarCheck2 size={16}/> 今日答题</span><b>{stats.practicedToday}<small> 次</small></b></article>
          <article><span><BookOpenCheck size={16}/> 累计答题</span><b>{stats.practicedTotal}<small> 次</small></b></article>
          <article><span><Target size={16}/> 待复习</span><b>{stats.dueForReview}<small> 道</small></b></article>
          <article><span><CalendarCheck2 size={16}/> 本周答题</span><b>{stats.practicedThisWeek}<small> 次</small></b></article>
        </div>
        <div className="my-learning-week" aria-label="本周练习记录">
          <div className="my-learning-week-title"><span>本周练习</span><small>{practiceDays.length} 天有记录</small></div>
          <div className="my-learning-week-days">{weekActivity.map(day => <div className={`${day.practiced ? 'practiced' : ''} ${day.today ? 'today' : ''}`} key={day.key}><span>周{day.label}</span><b>{day.date}</b><i aria-hidden="true"/></div>)}</div>
        </div>
      </section>

      <section className="my-ai-usage" aria-labelledby="my-ai-usage-title">
        <div className="my-ai-usage-heading"><div><span className="my-ai-usage-kicker">AI USAGE</span><h2 id="my-ai-usage-title">AI 消耗与费用</h2><p>记录本机服务发起的 AI 请求与估算用量。</p></div><div className="my-ai-usage-period" role="group" aria-label="AI 用量统计范围"><button type="button" className={aiUsagePeriod === 'month' ? 'active' : ''} onClick={() => setAIUsagePeriod('month')}>本月</button><button type="button" className={aiUsagePeriod === 'all' ? 'active' : ''} onClick={() => setAIUsagePeriod('all')}>累计</button></div></div>
        {aiUsageLoading && !aiUsage ? <div className="my-ai-usage-loading"><LoaderCircle size={16} className="spin"/> 正在汇总本地用量…</div> : <>
          <div className="my-ai-usage-cost"><span><Coins size={17}/>估算金额</span><b>{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(aiUsage?.estimatedCostUsd ?? 0)}</b></div>
          <div className="my-ai-usage-metrics">
            <article><span>AI 请求</span><b>{aiUsage?.requests ?? 0}<small> 次</small></b></article>
            <article><span>模型 Token</span><b>{((aiUsage?.inputTokens ?? 0) + (aiUsage?.outputTokens ?? 0)).toLocaleString()}<small> 个</small></b></article>
            <article><span>资料识别</span><b>{Math.round(aiUsage?.ocrPages ?? 0).toLocaleString()}<small> 页</small></b></article>
            <article><span>语音识别</span><b>{Math.round(aiUsage?.asrSeconds ?? 0).toLocaleString()}<small> 秒</small></b></article>
            <article><span>语音朗读</span><b>{Math.round(aiUsage?.ttsCharacters ?? 0).toLocaleString()}<small> 字符</small></b></article>
          </div>
          <p className="my-ai-usage-note">金额根据本机记录的 Token、OCR 页数和语音用量估算；文件解析 {aiUsage?.unpricedRequests ?? 0} 次因服务商未返回页数，暂未计入金额。价格可能变动，最终账单以 DeepSeek 为准。</p>
        </>}
      </section>

      <section className="library-category-section" aria-labelledby="library-category-title">
        <div className="library-section-heading"><div><span>QUESTION COLLECTION</span><h2 id="library-category-title">按分类浏览</h2></div><small>{counts.total} 道题 · {categoryNames.length} 个分类</small></div>
        <div className="library-category-list">
          {categoryNames.length ? categoryNames.map((name, index) => {
            const count = questions.filter(question => (question.category || '未分类') === name).length;
            return <button className="library-category-row" key={name} onClick={() => { setActiveCategory(name); setSelected('全部'); setSearch(''); }}>
              <span className={'library-row-icon library-icon-tone-' + (index % 4)}>{index % 2 === 0 ? <Layers3 size={21}/> : <CircleHelp size={21}/>}</span>
              <span className="library-category-copy"><b>{name}</b><small>分类题目</small></span>
              <span className="library-row-value">{count} 道</span><ChevronRight size={21}/>
            </button>;
          }) : <div className="library-category-empty">题库里的题目还没有分类。</div>}
        </div>
      </section>
    </> : <section className="library-questions-section" id="library-questions" aria-labelledby="library-questions-title">
      <div className="library-section-heading"><div><span>CATEGORY QUESTIONS</span><h2 id="library-questions-title">题目清单</h2></div><small>{filtered.length} / {questionsInCategory.length} 道题</small></div>
      <div className="library-toolbar">
        <div className="filter-chips">{quickFilters.map(name => <button className={'filter-chip' + (selected === name ? ' active' : '')} key={name} onClick={() => chooseFilter(name)}>{name === '收藏' && <Heart size={13}/>} {name}</button>)}</div>
        <div className="library-tools"><label className="search-field"><Search size={16}/><input placeholder="搜索本分类题目" value={search} onChange={event => setSearch(event.target.value)}/><kbd>⌘ K</kbd></label></div>
      </div>
      <div className="question-list">{filtered.map((question, index) => <article className="question-card" key={question.id}>
        <div className="q-card-top"><span className="q-index">{String(index + 1).padStart(2, '0')}</span><span className="q-category">{question.category || '未分类'}</span>{question.learningPackage && <span className="learning-package-label"><Sparkles size={12}/> AI 练习包</span>}<span className={'mastery-label ' + question.status}>{question.status === 'known' ? '已掌握' : question.status === 'new' ? '待练习' : question.status === 'fuzzy' ? '待回顾' : '需巩固'}</span><div className="q-actions"><button className={'icon-button' + (question.isFavorite ? ' is-favorite' : '')} title={question.isFavorite ? '取消收藏' : '收藏'} onClick={() => void favorite(question)}><Heart size={16} fill={question.isFavorite ? 'currentColor' : 'none'}/></button><button className="icon-button" title="编辑题目" onClick={() => setEditing(question)}><Pencil size={15}/></button><button className="icon-button danger" title="删除题目" onClick={() => void remove(question)}><Trash2 size={15}/></button></div></div>
        <details className="q-details"><summary><span>{question.question}</span><ChevronDown size={17}/></summary><div className="q-answer"><div className="answer-label"><Sparkles size={14}/> 参考答案</div><p>{question.answer || '还没有填写参考答案。练习后可编辑补充。'}</p>{question.learningPackage && <p className="library-learning-note">已保存 AI 讲解与选择练习；可在练习流程中复用。</p>}</div></details>
      </article>)}{!filtered.length && <div className="surface-card empty-state"><CircleHelp size={24}/><b>{search || selected !== '全部' ? '没有找到匹配的题目' : '这个分类还没有题目'}</b><span>试试换个筛选条件，或新增一道题。</span><button type="button" className="button button-secondary" onClick={() => { setCategoryForNew(activeCategory); setAdding(true); }}><Plus size={15}/> 新增题目</button></div>}</div>
    </section>}

    {(editing || adding) && <div className="modal-backdrop" role="presentation" onClick={() => { setEditing(null); setAdding(false); setCategoryForNew(''); }}><form className="modal-card" onSubmit={event => { event.preventDefault(); void save(editing, event.currentTarget); }} onClick={event => event.stopPropagation()}><div className="modal-head"><div><div className="eyebrow">题卡编辑</div><h2>{editing ? '编辑题目' : '新增题目'}</h2></div><button type="button" className="icon-button" onClick={() => { setEditing(null); setAdding(false); setCategoryForNew(''); }}><X size={18}/></button></div><label>题目<textarea name="question" defaultValue={editing?.question} rows={3} required placeholder="写下一个面试问题"/></label><label>参考答案<textarea name="answer" defaultValue={editing?.answer} rows={5} placeholder="参考答案或要点（可选）"/></label><label>分类<input name="category" list="category-options" defaultValue={editing?.category || categoryForNew || categories[0] || '未分类'} placeholder="例如：网络基础"/><datalist id="category-options">{categories.map(category => <option key={category}>{category}</option>)}</datalist></label><div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => { setEditing(null); setAdding(false); setCategoryForNew(''); }}>取消</button><button className="button button-primary" disabled={busy}>{busy ? '保存中…' : '保存题目'}</button></div></form></div>}
  </div>;
}
