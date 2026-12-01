import type { QuestionType } from './api';

export type ImportDraftQuestion = { question: string; answer: string; category: string; type: QuestionType; sourceExcerpt: string; tags: string[] };
export type ParsedDocument = { title: string; questions: ImportDraftQuestion[]; warnings: string[]; unrecognized: string[] };
const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
const typeOf = (question: string): QuestionType => /经历|最难|职业发展|近几年|提升运维/.test(question) ? 'experience' : /用户|情绪|沟通|情景|投诉|急躁|入职/.test(question) ? 'scenario' : 'knowledge';
const categoryName = (text: string) => text.replace(/^[一二三四五六七八九十]+[\s、.]+/, '').replace(/\s*\d+题\s*$/, '').replace(/\s*\d+至\d+题\s*$/, '').trim() || '未分类';

function draft(questionRaw: string, answer: string, category: string): ImportDraftQuestion | null {
  const q = clean(questionRaw).replace(/^\s*\d{1,3}[.)、]\s*/, '');
  if (!q || q.length < 4) return null;
  return { question: q, answer: clean(answer), category, type: typeOf(q), sourceExcerpt: clean(`${questionRaw} ${answer}`), tags: [] };
}

function fromHtml(html: string): ParsedDocument {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const blocks = [...parsed.body.querySelectorAll('h1,h2,h3,h4,p,tr')];
  let title = '导入的面试题'; let category = '未分类'; let titleFound = false;
  let pending: ImportDraftQuestion | null = null;
  const questions: ImportDraftQuestion[] = []; const unrecognized: string[] = [];
  const pushPending = () => { if (pending) { questions.push(pending); pending = null; } };
  for (const element of blocks) {
    const text = clean(element.textContent ?? ''); if (!text) continue;
    if (/^H[1-4]$/.test(element.tagName)) { pushPending(); category = categoryName(text); continue; }
    if (element.tagName === 'TR') {
      const cells = [...element.querySelectorAll('th,td')];
      if (cells.length >= 2) {
        const q = clean(cells[0].textContent ?? ''); const a = clean(cells[1].textContent ?? '');
        if (/题目|问题/.test(q) && /答案|回答/.test(a)) continue;
        const item = draft(q, a, category); if (item) { pushPending(); questions.push(item); }
        continue;
      }
    }
    if (element.tagName !== 'P') continue;
    if (!titleFound) { title = text.slice(0, 100); titleFound = true; }
    const strong = element.querySelector('strong,b');
    const strongText = clean(strong?.textContent ?? '');
    if (strong && /^\d{1,3}[.)、]/.test(strongText)) {
      pushPending();
      const clone = element.cloneNode(true) as HTMLElement; clone.querySelector('strong,b')?.remove();
      const item = draft(strongText, clone.textContent ?? '', category);
      if (item) pending = item; else unrecognized.push(text);
      continue;
    }
    const numbered = text.match(/^\s*\d{1,3}[.)、]\s*\S.+$/u);
    const questionMark = Math.max(text.indexOf('？'), text.indexOf('?'));
    if (numbered && questionMark >= 0) {
      pushPending(); const head = text.slice(0, questionMark + 1); const answer = text.slice(questionMark + 1);
      const item = draft(head, answer, category); if (item) pending = item; else unrecognized.push(text); continue;
    }
    if (pending && !pending.answer) { pending.answer = text; pending.sourceExcerpt = clean(`${pending.sourceExcerpt} ${text}`); }
    else if (!/^桌面运维实习面试题与参考答案$/.test(text) && !/^(根据题目图片|通用排查框架：|先掌握网络基础|参考资料：)/.test(text)) unrecognized.push(text);
  }
  pushPending();
  const warnings: string[] = [];
  if (!questions.length) warnings.push('没有自动识别到题目，请检查文档格式或粘贴文本。');
  if (questions.some(q => !q.answer)) warnings.push('有些题目没有识别到参考答案，可以在预览中补充。');
  if (unrecognized.length) warnings.push(`有 ${unrecognized.length} 段内容未识别为题目；确认前可逐段检查。`);
  return { title, questions, warnings, unrecognized };
}

function fromDelimited(text: string, delimiter: string, title: string): ParsedDocument {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/\r\n?/g, '\n');
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"' && quoted && source[index + 1] === '"') {
      cell += '"';
      index++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n' && !quoted) {
      row.push(cell.trim());
      if (row.some((value) => value)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell.trim());
  if (row.some((value) => value)) rows.push(row);

  const headers = (rows[0] ?? []).map((value) => value.toLowerCase().replace(/\s/g, ''));
  const questionColumn = headers.findIndex((value) => /题目|问题|面试题|question/.test(value));
  const answerColumn = headers.findIndex((value) => /答案|参考答案|回答|answer/.test(value));
  const categoryColumn = headers.findIndex((value) => /分类|类别|category/.test(value));
  const hasHeader = questionColumn >= 0 || answerColumn >= 0;
  const startAt = hasHeader ? 1 : 0;
  const qIndex = hasHeader ? Math.max(questionColumn, 0) : 0;
  const aIndex = hasHeader ? answerColumn : 1;
  const cIndex = categoryColumn;
  const questions = rows.slice(startAt).map((values) => draft(
    values[qIndex] ?? '',
    aIndex >= 0 ? values[aIndex] ?? '' : '',
    cIndex >= 0 ? values[cIndex] || '未分类' : '未分类',
  )).filter(Boolean) as ImportDraftQuestion[];
  const warnings: string[] = [];
  if (!questions.length) warnings.push('没有识别到表格题目。请确认第一列为题目，或在预览中手动添加。');
  if (questions.some((question) => !question.answer)) warnings.push('有些题目没有参考答案，可以在预览中补充。');
  const unrecognized = rows.slice(startAt).filter((values) => !(values[qIndex] ?? '').trim()).map((values) => values.join(delimiter));
  if (unrecognized.length) warnings.push('有 ' + unrecognized.length + ' 行没有题目内容，请检查原表格。');
  return {
    title: title.replace(/\.[^.]+$/, '') || '导入的面试题',
    questions,
    warnings,
    unrecognized,
  };
}

export async function parseDocument(file: File): Promise<ParsedDocument> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'html' || ext === 'htm') return fromHtml(await file.text());
  if (ext === 'csv' || ext === 'tsv') return fromDelimited(await file.text(), ext === 'csv' ? ',' : "\t", file.name);
  if (ext === 'txt' || ext === 'md') {
    const text = await file.text();
    const blocks = text.split(/\n(?=\s*(?:#{1,3}\s+|\d{1,3}[.)、]))|\n\s*\n/g).map(clean).filter(Boolean);
    const html = blocks.map(block => /^#{1,3}\s+/.test(block) ? `<h1>${block.replace(/^#{1,3}\s+/, '')}</h1>` : `<p>${block.replace(/&/g,'&amp;').replace(/</g,'&lt;')}</p>`).join('');
    const parsed = fromHtml(html);
    if (/^\s*\d{1,3}[.)、]/.test(parsed.title)) {
      parsed.title = file.name.replace(/\.[^.]+$/, '').trim() || parsed.title;
    }
    if (!parsed.questions.length) {
      const questions = text.split(/\r?\n/).map(clean).filter(line => line.length > 4 && /[？?]$/.test(line)).map(q => draft(q, '', '未分类')).filter(Boolean) as ImportDraftQuestion[];
      parsed.questions = questions;
    }
    return parsed;
  }
  if (ext !== 'docx') throw new Error('此格式暂不支持本机解析。请改用 .docx、.txt、.md、.csv 或 .tsv；扫描件及其他 Office 格式可用 OCR。');
  const buffer = await file.arrayBuffer();
  const mammoth = await import('mammoth');
  const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const parsed = fromHtml(result.value);
  if (result.messages.length) parsed.warnings.push('文档中有部分样式未能转换，建议检查识别结果。');
  return parsed;
}
