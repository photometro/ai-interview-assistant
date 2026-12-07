import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

type SampleQuestion = { id: string; question: string; answer: string; category: string; type: string; sourceExcerpt: string; tags: string[] };
type Sample = { title: string; sourceName: string; originalTitle: string; categories: string[]; questions: SampleQuestion[] };

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dataDir = process.env.INTERVIEW_DATA_DIR ? path.resolve(process.env.INTERVIEW_DATA_DIR) : path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'interview-practice.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, source_name TEXT, source_fingerprint TEXT, description TEXT DEFAULT '',
    practice_group_size INTEGER NOT NULL DEFAULT 5, initial_preparation_groups INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    title TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE(book_id, title)
  );
  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    question TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT 'knowledge',
    learning_package_json TEXT NOT NULL DEFAULT 'null',
    source_excerpt TEXT NOT NULL DEFAULT '', tags_json TEXT NOT NULL DEFAULT '[]',
    is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS question_progress (
    question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'new', attempts INTEGER NOT NULL DEFAULT 0,
    last_review_at TEXT, next_review_at TEXT, note TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS learning_preparations (
    question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('queued','processing','ready','failed')),
    package_json TEXT NOT NULL DEFAULT 'null', error TEXT NOT NULL DEFAULT '', attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS practice_answers (
    id TEXT PRIMARY KEY, question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    answer TEXT NOT NULL DEFAULT '', mastery TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS interview_sessions (
    id TEXT PRIMARY KEY, role TEXT NOT NULL, book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'active', phase TEXT NOT NULL DEFAULT 'interview', question_count INTEGER NOT NULL,
    max_followups INTEGER NOT NULL, question_ids_json TEXT NOT NULL,
    current_index INTEGER NOT NULL DEFAULT 0, followups INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS interview_messages (
    id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL,
    question_id TEXT REFERENCES questions(id) ON DELETE SET NULL, turn_kind TEXT NOT NULL DEFAULT 'message',
    client_turn_id TEXT UNIQUE, citations_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL,
    UNIQUE(session_id, seq)
  );
  CREATE TABLE IF NOT EXISTS interview_reports (
    session_id TEXT PRIMARY KEY REFERENCES interview_sessions(id) ON DELETE CASCADE,
    content_json TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS learner_profile (
    id INTEGER PRIMARY KEY CHECK(id=1), xp INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL DEFAULT '学习者', avatar TEXT NOT NULL DEFAULT '/images/profile-avatar.svg'
  );
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ai_usage (
    id TEXT PRIMARY KEY, provider TEXT NOT NULL DEFAULT 'deepseek', feature TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '', meter TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_hit_tokens INTEGER NOT NULL DEFAULT 0, cache_miss_tokens INTEGER NOT NULL DEFAULT 0,
    units REAL NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT '',
    estimated_cost_usd REAL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_questions_book ON questions(book_id, category_id);
  CREATE INDEX IF NOT EXISTS idx_progress_review ON question_progress(status, next_review_at);
  CREATE INDEX IF NOT EXISTS idx_messages_session ON interview_messages(session_id, seq);
  CREATE INDEX IF NOT EXISTS idx_ai_usage_created_at ON ai_usage(created_at);
`);

try { db.exec('ALTER TABLE books ADD COLUMN source_fingerprint TEXT'); } catch {}
try { db.exec('ALTER TABLE books ADD COLUMN practice_group_size INTEGER NOT NULL DEFAULT 5'); } catch {}
try { db.exec('ALTER TABLE books ADD COLUMN initial_preparation_groups INTEGER NOT NULL DEFAULT 1'); } catch {}
try { db.exec("ALTER TABLE questions ADD COLUMN learning_package_json TEXT NOT NULL DEFAULT 'null'"); } catch {}
try { db.exec('ALTER TABLE interview_sessions ADD COLUMN file_id TEXT'); } catch {}
try { db.exec('ALTER TABLE interview_sessions ADD COLUMN file_name TEXT'); } catch {}
try { db.exec("ALTER TABLE interview_sessions ADD COLUMN phase TEXT NOT NULL DEFAULT 'interview'"); } catch {}
try { db.exec("ALTER TABLE interview_messages ADD COLUMN citations_json TEXT NOT NULL DEFAULT '[]'"); } catch {}
try { db.exec("ALTER TABLE learner_profile ADD COLUMN name TEXT NOT NULL DEFAULT '学习者'"); } catch {}
try { db.exec("ALTER TABLE learner_profile ADD COLUMN avatar TEXT NOT NULL DEFAULT '/images/profile-avatar.svg'"); } catch {}
db.prepare("UPDATE learning_preparations SET status='queued',updated_at=? WHERE status='processing'").run(new Date().toISOString());
db.prepare("INSERT OR IGNORE INTO learner_profile (id,xp,name,avatar) VALUES (1,0,'学习者','/images/profile-avatar.svg')").run();

function seedSample() {
  const count = (db.prepare('SELECT COUNT(*) AS count FROM books').get() as { count: number }).count;
  if (count > 0) return;
  const file = path.join(root, 'examples', 'desktop-ops-interview.sample.json');
  if (!fs.existsSync(file)) return;
  const sample = JSON.parse(fs.readFileSync(file, 'utf8')) as Sample;
  const now = new Date().toISOString();
  const bookId = randomUUID();
  const create = db.transaction(() => {
    db.prepare('INSERT INTO books (id,title,source_name,description,created_at,updated_at) VALUES (?,?,?,?,?,?)')
      .run(bookId, sample.title, sample.sourceName, '根据你之前整理的桌面运维实习面试题建立的本地练习题库。', now, now);
    const categoryIds = new Map<string, string>();
    sample.categories.forEach((title, index) => {
      const id = randomUUID(); categoryIds.set(title, id);
      db.prepare('INSERT INTO categories (id,book_id,title,sort_order) VALUES (?,?,?,?)').run(id, bookId, title, index);
    });
    const insert = db.prepare(`INSERT INTO questions (id,book_id,category_id,question,answer,type,source_excerpt,tags_json,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`);
    for (const item of sample.questions) {
      insert.run(randomUUID(), bookId, categoryIds.get(item.category) ?? null, item.question, item.answer, item.type,
        item.sourceExcerpt, JSON.stringify(item.tags ?? []), now, now);
    }
  });
  create();
}
seedSample();

export { db, root, dataDir };
