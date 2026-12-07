import { ArrowRight, CalendarDays } from 'lucide-react';
import type { Dashboard } from './lib/api';

type Props = { data: Dashboard; onNavigate: (page: string) => void };

export function HomePage({ data, onNavigate }: Props) {
  const book = data.selectedBook;
  const questionCount = book?.questionCount ?? data.categories.reduce((total, category) => total + category.questionCount, 0);
  const dailyGoal = book?.practiceGroupSize ?? 5;
  const practicedToday = Math.min(data.stats.practicedToday, dailyGoal);

  return <div className="home-experience">
    <section className="home-scene" aria-label="今日练习入口">
      <div className="home-landscape" aria-hidden="true" />
      <div className="home-scene-content">
        <div className="home-checkin-card" aria-label={`今日已完成 ${practicedToday} / ${dailyGoal} 道练习`}>
          <div className="home-checkin-icon"><CalendarDays size={22}/></div>
          <span className="home-checkin-label">今日练习</span>
          <div className="home-checkin-count"><b>{practicedToday}</b><span>/ {dailyGoal}</span></div>
          <span className="home-checkin-date">已完成 {practicedToday} 道练习</span>
        </div>

        <div className="home-entry-grid" aria-label="练习入口">
          <button className="home-entry-card home-entry-learn" onClick={() => onNavigate(book ? 'practice' : 'import')}>
            <span className="home-entry-caption">LEARN <i>·</i> 今日题库</span>
            <strong>{book ? '开始练习' : '导入题库'}</strong>
            <span className="home-entry-count">{book ? `${questionCount} 道题` : '选择 Word 或其他资料'}</span>
            <span className="home-entry-arrow" aria-hidden="true"><ArrowRight size={18}/></span>
          </button>
          <button className="home-entry-card home-entry-review" onClick={() => onNavigate('review')}>
            <span className="home-entry-caption">REVIEW <i>·</i> 到期复习</span>
            <strong>待复习</strong>
            <span className="home-entry-count">{book ? (book.dueCount ?? data.stats.dueForReview) : data.stats.dueForReview} 道题等你回忆</span>
            <span className="home-entry-arrow" aria-hidden="true"><ArrowRight size={18}/></span>
          </button>
          <button className="home-entry-card home-entry-interview" onClick={() => onNavigate('interview')}>
            <span className="home-entry-caption">VOICE <i>·</i> AI 对话</span>
            <strong>模拟面试</strong>
            <span className="home-entry-count">实时语音</span>
            <span className="home-entry-arrow" aria-hidden="true"><ArrowRight size={18}/></span>
          </button>
        </div>
      </div>
    </section>
  </div>;
}
