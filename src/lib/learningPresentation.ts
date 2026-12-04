import type { LearningPackage, LearningPresentation } from './api';

type JsonRecord = Record<string, unknown>;
type LearningQuestionContext = { question?: string; type?: string };
type LearningPoint = { title: string; concept: string; body: string; reason: string; signal: string };

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function compactText(value: string, limit: number): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > limit ? `${text.slice(0, limit - 1).trim()}…` : text;
}

function conceptLabel(title: string): string {
  const label = title.split(/(?:用于|负责|判断|定位|解析|映射|转换|解决|检查|确认|说明|连接|处理|支持|提供|决定|承担|验证)/, 1)[0]?.trim();
  return label || title;
}

function getLearningPoints(pack: LearningPackage | null | undefined): LearningPoint[] {
  return (pack?.keyPoints ?? []).flatMap((rawTitle, index) => {
    const title = readText(rawTitle);
    if (!title || /^(先总述|先概括|开头说明|整体说明|最后总结|总结本题)/.test(title)) return [];
    const body = readText(pack?.keyPointDetails?.[index]) || readText(pack?.keyPointReasons?.[index]) || title;
    return [{
      title,
      concept: conceptLabel(title),
      body,
      reason: readText(pack?.keyPointReasons?.[index]),
      signal: readText(pack?.keyPointChecks?.[index]),
    }];
  }).slice(0, 5);
}

function inferredRelationships(points: LearningPoint[]): NonNullable<Extract<LearningPresentation, { mode: 'relationships' }>['relationships']> {
  const links: Array<{ from: number; to: number; label: string; reason?: string }> = [];
  points.forEach((point, from) => {
    const evidence = [point.body, point.reason, point.signal].filter(Boolean).join(' ');
    points.forEach((target, to) => {
      if (from === to || target.concept.length < 2 || !evidence.toLocaleLowerCase().includes(target.concept.toLocaleLowerCase())) return;
      if (!/(判断|决定|交给|转发|解析|转换|映射|依赖|影响|结果|同网段|跨网)/.test(evidence)) return;
      const label = /解析|转换|映射/.test(evidence)
        ? `把名称解析到${target.concept}`
        : /交给|转发|跨网/.test(evidence)
          ? `判断后交给${target.concept}`
          : /决定|判断/.test(evidence)
            ? `判断结果会影响${target.concept}`
            : `与${target.concept}存在依赖`;
      links.push({ from, to, label: compactText(label, 36), reason: compactText(evidence, 120) });
    });
  });
  return links.filter((link, index) => !links.slice(0, index).some((earlier) => earlier.from === link.from && earlier.to === link.to)).slice(0, 5);
}

function inferFallbackPresentation(pack: LearningPackage | null | undefined, question: LearningQuestionContext = {}): LearningPresentation {
  if (!pack) return { mode: 'insight', rationale: '等待本题预分析，暂不预设理解形式。', body: '本题的 AI 理解卡尚未生成。' };

  const points = getLearningPoints(pack);
  const questionText = readText(question.question);
  const evidenceText = [questionText, pack.explanation, pack.answerStructure, ...points.flatMap((point) => [point.title, point.body, point.reason])].join(' ');

  if (question.type === 'experience') return {
    mode: 'coach',
    rationale: '经历题先提取真实行动，再组织表达。',
    prompt: '先不看参考答案，回想一次你亲自处理过的相关情境：当时发生了什么，你最先做了什么？',
    hint: '先写真实背景和你承担的部分，再回忆当时的判断依据。',
    takeaway: '说清自己的行动、理由和可验证的结果。',
  };

  if (points.length >= 2 && points.length <= 5) {
    const relationships = inferredRelationships(points);
    if (relationships.length) return {
      mode: 'relationships',
      rationale: '预分析内容中出现了概念之间的判断或依赖关系，按关系来理解更清楚。',
      focus: compactText(pack.explanation || pack.purpose || '先分清每个概念解决的问题，再看一个判断如何影响下一个动作。', 180),
      nodes: points.map(({ concept, body }) => ({ title: concept, body: compactText(body, 220) })),
      relationships,
      takeaway: compactText(pack.memoryCue || pack.answerStructure || pack.explanation, 180),
    };

    if (/(区别|对比|比较|差异|异同|vs)/i.test(questionText) && points.length === 2) return {
      mode: 'contrast',
      rationale: '这题的关键是划清两个对象的边界。',
      leftLabel: compactText(points[0].concept, 32),
      leftBody: compactText(points[0].body, 220),
      rightLabel: compactText(points[1].concept, 32),
      rightBody: compactText(points[1].body, 220),
    };

    if (/(流程|步骤|如何处理|怎么排查|先.*再.*最后)/.test(evidenceText) && /(然后|接着|最后|前一步|下一步|先.*再)/.test(evidenceText)) {
      return {
        mode: 'sequence',
        rationale: '题目资料明确给出了先后依赖，按步骤能保留这个顺序。',
        items: points.slice(0, 5).map((point) => ({ title: point.title, body: point.body, ...(point.reason ? { reason: point.reason } : {}), ...(point.signal ? { signal: point.signal } : {}) })),
      };
    }

    return {
      mode: 'checklist',
      rationale: '这些要点各自回答不同问题，先分清作用，再用自己的话串联。',
      items: points.map((point) => compactText(`${point.concept}：${point.body}`, 160)),
    };
  }

  return {
    mode: 'insight',
    rationale: '先抓住题目资料支持的核心解释。',
    body: pack.explanation || pack.keyPoints?.filter(Boolean).join('；') || pack.purpose || '本题暂时没有可展示的理解内容。',
  };
}

/** Normalize older or partial AI presentation payloads before rendering a typed A2UI component. */
export function resolveLearningPresentation(pack: LearningPackage | null | undefined, question: LearningQuestionContext = {}): LearningPresentation {
  const raw = asRecord(pack?.presentation);
  if (!raw) return inferFallbackPresentation(pack, question);

  const rationale = readText(raw.rationale) || '根据本题内容选择一种更清楚的解释方式。';
  switch (raw.mode) {
    case 'sequence': {
      const supplied = Array.isArray(raw.items) ? raw.items.map(asRecord).filter((item): item is JsonRecord => Boolean(item)) : [];
      const validItems = supplied.flatMap((item) => {
        const title = readText(item.title);
        const body = readText(item.body);
        if (!title || !body) return [];
        const reason = readText(item.reason);
        const signal = readText(item.signal);
        return [{ title, body, ...(reason ? { reason } : {}), ...(signal ? { signal } : {}) }];
      });
      if (validItems.length >= 2) return { mode: 'sequence', rationale, items: validItems.slice(0, 5) };

      // Legacy sequence packages may keep the step explanations in their supporting anchors.
      const points = getLearningPoints(pack);
      const items = points.map((point) => ({ title: point.title, body: point.body, ...(point.reason ? { reason: point.reason } : {}), ...(point.signal ? { signal: point.signal } : {}) }));
      return items.length >= 2 ? { mode: 'sequence', rationale, items } : inferFallbackPresentation(pack, question);
    }
    case 'relationships': {
      const sourceNodes = Array.isArray(raw.nodes) ? raw.nodes.map(asRecord).filter((node): node is JsonRecord => Boolean(node)) : [];
      const suppliedNodes = sourceNodes.flatMap((node) => {
        const title = readText(node.title);
        const body = readText(node.body);
        return title && body ? [{ title, body }] : [];
      });
      const points = getLearningPoints(pack);
      const nodes = suppliedNodes.length >= 2
        ? suppliedNodes.slice(0, 5)
        : points.map((point) => ({ title: point.concept, body: point.body }));
      const sourceLinks = Array.isArray(raw.relationships) ? raw.relationships.map(asRecord).filter((link): link is JsonRecord => Boolean(link)) : [];
      const relationships = sourceLinks.flatMap((link) => {
        const from = Number(link.from);
        const to = Number(link.to);
        const label = readText(link.label);
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= nodes.length || to < 0 || to >= nodes.length || from === to || !label) return [];
        const reason = readText(link.reason);
        return [{ from, to, label, ...(reason ? { reason } : {}) }];
      });
      const resolvedRelationships = relationships.length ? relationships : suppliedNodes.length < 2 ? inferredRelationships(points) : [];
      const focus = readText(raw.focus) || compactText(pack?.explanation || pack?.purpose || '', 180);
      const takeaway = readText(raw.takeaway) || compactText(pack?.memoryCue || pack?.answerStructure || pack?.explanation || '', 180);
      return nodes.length >= 2 && resolvedRelationships.length >= 1 && focus && takeaway
        ? { mode: 'relationships', rationale, focus, nodes, relationships: resolvedRelationships, takeaway }
        : inferFallbackPresentation(pack, question);
    }
    case 'coach': {
      const prompt = readText(raw.prompt);
      const hint = readText(raw.hint);
      const takeaway = readText(raw.takeaway);
      return prompt && hint && takeaway ? { mode: 'coach', rationale, prompt, hint, takeaway } : inferFallbackPresentation(pack, question);
    }
    case 'example': {
      const scenario = readText(raw.scenario);
      const reasoning = readText(raw.reasoning);
      const takeaway = readText(raw.takeaway);
      return scenario && reasoning && takeaway ? { mode: 'example', rationale, scenario, reasoning, takeaway } : inferFallbackPresentation(pack, question);
    }
    case 'contrast': {
      const leftLabel = readText(raw.leftLabel);
      const leftBody = readText(raw.leftBody);
      const rightLabel = readText(raw.rightLabel);
      const rightBody = readText(raw.rightBody);
      if (leftLabel && leftBody && rightLabel && rightBody) return { mode: 'contrast', rationale, leftLabel, leftBody, rightLabel, rightBody };
      const points = getLearningPoints(pack);
      return points.length === 2 && /(区别|对比|比较|差异|异同|vs)/i.test(question.question ?? '')
        ? { mode: 'contrast', rationale, leftLabel: compactText(points[0].concept, 32), leftBody: compactText(points[0].body, 220), rightLabel: compactText(points[1].concept, 32), rightBody: compactText(points[1].body, 220) }
        : inferFallbackPresentation(pack, question);
    }
    case 'checklist': {
      const items = Array.isArray(raw.items) ? raw.items.map(readText).filter(Boolean).slice(0, 5) : [];
      return items.length >= 2 ? { mode: 'checklist', rationale, items } : inferFallbackPresentation(pack, question);
    }
    case 'insight': {
      const body = readText(raw.body) || pack?.explanation || '';
      return body ? { mode: 'insight', rationale, body } : inferFallbackPresentation(pack, question);
    }
    default:
      return inferFallbackPresentation(pack, question);
  }
}
