import { Suspense, lazy, useCallback, useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, BookOpenCheck, Home, LoaderCircle, Settings, Sparkles, X } from 'lucide-react';
import { api, type Dashboard } from './lib/api';
import { HomePage } from './HomePage';
import { LEGACY_HOME_THEME_STORAGE_KEY, isHomeTheme, type HomeTheme } from './lib/homeTheme';
import { deriveDynamicColorTheme } from './lib/dynamicColorTheme';
import { DEFAULT_PROFILE, type UserProfile } from './lib/profile';

const ImportPage = lazy(() => import('./ImportPage').then(({ ImportPage: page }) => ({ default: page })));
const LibraryPage = lazy(() => import('./LibraryPage').then(({ LibraryPage: page }) => ({ default: page })));
const PracticePage = lazy(() => import('./PracticePage').then(({ PracticePage: page }) => ({ default: page })));
const InterviewPage = lazy(() => import('./InterviewPage').then(({ InterviewPage: page }) => ({ default: page })));
const SettingsPage = lazy(() => import('./SettingsPage').then(({ SettingsPage: page }) => ({ default: page })));

function sampleHomeThemeAppearance(theme: HomeTheme) {
  const sampler = document.createElement('div');
  sampler.className = `app-shell app-home home-theme-${theme}`;
  Object.assign(sampler.style, {
    position: 'fixed',
    top: '0',
    left: '-200vw',
    width: '100vw',
    height: '100dvh',
    visibility: 'hidden',
    pointerEvents: 'none',
  });
  const scene = document.createElement('div');
  scene.className = 'home-scene';
  sampler.append(scene);
  document.body.append(sampler);
  try {
    const { backgroundImage, backgroundColor } = window.getComputedStyle(scene);
    return deriveDynamicColorTheme(backgroundImage, backgroundColor);
  } finally {
    sampler.remove();
  }
}

export default function App() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [page, setPage] = useState('home');
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [libraryDetail, setLibraryDetail] = useState(false);
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [toast, setToast] = useState('');
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [homeTheme, setHomeTheme] = useState<HomeTheme>('linen');
  const [appearance, setAppearance] = useState<{ theme: HomeTheme; colors: Record<string, string> }>();

  useEffect(() => {
    if (loading) return;
    let resizeTimer = 0;
    let sampleVersion = 0;

    const sample = () => {
      const version = ++sampleVersion;
      void sampleHomeThemeAppearance(homeTheme)
        .then((colors) => {
          if (version === sampleVersion) setAppearance({ theme: homeTheme, colors });
        })
        .catch(() => undefined);
    };

    const queueSample = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(sample, 120);
    };

    sample();
    window.addEventListener('resize', queueSample);
    return () => {
      sampleVersion++;
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', queueSample);
    };
  }, [homeTheme, loading]);

  const changeHomeTheme = async (theme: HomeTheme) => {
    try {
      const saved = await api.saveHomeTheme(theme);
      setHomeTheme(saved.homeTheme);
    } catch (error) {
      setToast(error instanceof Error ? `主题保存失败：${error.message}` : '主题保存失败，请重试。');
    }
  };

  const refresh = useCallback(async () => {
    const savedProfileRequest = api.getProfile().catch((error) => {
      setToast(error instanceof Error ? `个人资料暂时无法读取：${error.message}` : '个人资料暂时无法读取。');
      return DEFAULT_PROFILE;
    });
    const preferencesRequest = api.getPreferences().catch(() => null);
    const [data, settings, savedProfile, preferences] = await Promise.all([api.getDashboard(), api.getSettings(), savedProfileRequest, preferencesRequest]);
    setDashboard(data);
    setConfigured(settings.deepseekConfigured);
    setProfile(savedProfile);
    if (preferences) {
      let resolvedTheme = preferences.homeTheme;
      let canClearLegacy = true;
      if (!preferences.hasStoredHomeTheme) {
        let legacyTheme: string | null = null;
        try { legacyTheme = window.localStorage.getItem(LEGACY_HOME_THEME_STORAGE_KEY); } catch { canClearLegacy = false; }
        if (isHomeTheme(legacyTheme)) {
          resolvedTheme = legacyTheme;
          try {
            const saved = await api.saveHomeTheme(legacyTheme);
            resolvedTheme = saved.homeTheme;
          } catch {
            canClearLegacy = false;
            setToast('旧主题偏好尚未迁入项目数据库，将在下次启动时重试。');
          }
        }
      }
      if (canClearLegacy) {
        try { window.localStorage.removeItem(LEGACY_HOME_THEME_STORAGE_KEY); } catch {}
      }
      setHomeTheme(resolvedTheme);
    }
  }, []);

  useEffect(() => {
    void refresh().catch((error) => setToast(error instanceof Error ? error.message : '暂时无法连接本机服务。'))
      .finally(() => setLoading(false));
  }, [refresh]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const navigate = (destination: string) => {
    setLibraryDetail(false);
    if (destination.startsWith('practice:')) {
      setCategoryId(destination.slice('practice:'.length));
      setPage('practice');
    } else {
      setCategoryId(undefined);
      setPage(destination);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const updateProfile = async (nextProfile: UserProfile) => {
    const savedProfile = await api.saveProfile(nextProfile);
    setProfile(savedProfile);
    return savedProfile;
  };

  const selectBook = async (bookId: string): Promise<boolean> => {
    const target = dashboard?.books.find(book => book.id === bookId);
    if (!target) return false;
    if (target.id === dashboard?.selectedBook?.id) return true;
    try {
      await api.setActiveBook(bookId);
      await refresh();
      setToast(`已切换到「${target.title}」，这本资料的练习进度独立保留。`);
      return true;
    } catch (error) {
      setToast(error instanceof Error ? `切换练习资料失败：${error.message}` : '切换练习资料失败，请重试。');
      return false;
    }
  };

  const pageTitle = page === 'home' ? '今日练习' : page === 'practice' ? '练习' : page === 'library' ? '我的' : page === 'interview' ? '模拟面试' : page === 'review' ? '错题复习' : page === 'settings' ? '设置与备份' : '导入题库';
  const showAppHeader = page === 'home' || page === 'settings' || (page === 'library' && !libraryDetail);
  const shellStyle = appearance?.theme === homeTheme ? appearance.colors as CSSProperties : undefined;

  if (loading || !dashboard) return (
    <div className="app-loading">
      <span className="loading-mark"><BookOpenCheck size={21}/></span>
      <LoaderCircle className="spin" size={20}/>
      <p>正在打开今天的练习…</p>
    </div>
  );

  const content = page === 'home'
    ? <HomePage data={dashboard} onNavigate={navigate}/>
    : page === 'import'
      ? <ImportPage onDone={(_bookId, preparationQueued, duplicate, plan) => {
        void refresh();
        navigate('library');
        const groupSize = plan?.practiceGroupSize ?? 5;
        if (duplicate) setToast('这个题库已导入过，可以直接开始练习。');
        else if (preparationQueued && configured) setToast(`题库已导入，每组 ${groupSize} 题；首批 ${preparationQueued} 道 AI 练习包正在后台准备。`);
        else if (preparationQueued) setToast(`题库已导入，每组 ${groupSize} 题；首批 ${preparationQueued} 道预热任务已排队，配置 API Key 后自动开始。`);
        else setToast(`题库已导入，每组 ${groupSize} 题；开始练习后会自动准备当前组。`);
      }} onCancel={() => navigate('library')} configured={configured}/>
      : page === 'library'
        ? <LibraryPage book={dashboard.selectedBook} books={dashboard.books} stats={dashboard.stats} practiceDays={dashboard.practiceDays} profile={profile} onProfileChange={updateProfile} onSelectBook={selectBook} onLocalNavigationChange={setLibraryDetail} onImport={() => navigate('import')} onRefresh={() => void refresh()} onToast={setToast}/>
        : page === 'practice' || page === 'review'
          ? <PracticePage bookId={dashboard.selectedBook?.id} categoryId={categoryId} reviewMode={page === 'review'} configured={configured} onBack={() => navigate('home')} onDone={() => void refresh()} onToast={setToast}/>
          : page === 'interview'
            ? <InterviewPage books={dashboard.books} defaultBookId={dashboard.selectedBook?.id} configured={configured} onBack={() => navigate('home')} onToast={setToast}/>
            : <SettingsPage configured={configured} onConfigured={setConfigured} onToast={setToast} homeTheme={homeTheme} onHomeThemeChange={changeHomeTheme}/>;

  return (
    <div className={`app-shell home-theme-${homeTheme} ${page === 'practice' || page === 'review' ? 'practice-focus' : ''} ${page === 'home' ? 'app-home' : ''} ${page === 'library' ? 'app-library' : ''} ${page === 'import' ? 'app-import' : ''} ${page === 'interview' ? 'app-interview' : ''} ${page === 'settings' ? 'app-settings' : ''}`} style={shellStyle}>
      <a className="skip-link" href="#main-content">跳到主要内容</a>
      {showAppHeader && <header className="app-header">
        <div className="app-header-inner">
          <div className="header-start">
            {page === 'home' ? <button type="button" className="header-profile" aria-label="打开我的" title="打开我的" onClick={() => navigate('library')}>
              <span className="header-avatar">
                <img className={profile.avatar === DEFAULT_PROFILE.avatar ? 'is-default-avatar' : undefined} src={profile.avatar} alt=""/>
              </span>
            </button> : <button type="button" className="header-home" onClick={() => navigate('home')} aria-label="返回首页" title="返回首页">
              <Home className="header-home-desktop-icon" size={17}/><ArrowLeft className="header-home-mobile-icon" size={18}/>
              <span className="header-home-desktop-label">首页</span><span className="header-home-mobile-label">返回</span>
            </button>}
          </div>

          {page === 'home' && <div className="header-tools">
            <button className="header-settings" onClick={() => navigate('settings')} aria-label="设置与备份"><Settings size={17}/><span>设置</span></button>
          </div>}
        </div>
      </header>}

      <main id="main-content" className={`content-area ${page === 'home' ? 'home-canvas' : ''} ${page === 'practice' || page === 'review' || page === 'interview' ? 'wide-content' : ''}`} aria-label={pageTitle}>
        <Suspense fallback={<div className="app-loading app-route-loading" role="status"><LoaderCircle className="spin" size={20}/><p>正在载入页面…</p></div>}>
          {content}
        </Suspense>
      </main>



      {toast && <div className="toast-message" role="status"><Sparkles size={16}/><span>{toast}</span><button onClick={() => setToast('')} aria-label="关闭提示"><X size={15}/></button></div>}
    </div>
  );
}
