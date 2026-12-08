import { useMemo, useState } from 'react';
import { A2uiSurface, createComponentImplementation, type ReactCatalogComponent } from '@a2ui/react';
import { Catalog, MessageProcessor, type ActionPayload } from '@a2ui/web_core';
import { CommonSchemas } from '@a2ui/web_core/v1_0';
import { z } from 'zod3';
import { Check, ChevronRight, CircleHelp, Lightbulb, Sparkles } from 'lucide-react';
import type { A2UIBlock, A2UIComponent, A2UISurface } from './lib/api';
import { A2UI_LEARNING_CATALOG_ID, createA2UISurface, createOfflineLearningSurface } from './lib/a2ui';

export { createA2UISurface, createOfflineLearningSurface };

type CoachPrompt = (prompt: string) => void;
type PromptChoice = (prompt: string, label: string) => void;

function CoachBlock({ block, onCoachPrompt, disabled = false, busy = false }: { block: Extract<A2UIBlock, { type: 'coach' }>; onCoachPrompt?: CoachPrompt; disabled?: boolean; busy?: boolean }) {
  const [hintOpen, setHintOpen] = useState(false);
  return <article className="a2ui-block a2ui-block-coach">
    <div className="a2ui-block-heading"><Sparkles size={15}/><b>{block.title}</b></div>
    <p className="a2ui-coach-prompt">{block.prompt}</p>
    {onCoachPrompt && <button type="button" className="a2ui-coach-answer-trigger" onClick={() => onCoachPrompt(block.prompt)} disabled={disabled || busy}>{busy ? 'AI 正在回应…' : disabled ? 'AI 尚未启用' : '先写下你的判断'} <span>↓</span></button>}
    <button type="button" className="a2ui-coach-hint-toggle" onClick={() => setHintOpen((open) => !open)} aria-expanded={hintOpen}>
      {hintOpen ? '收起提示' : '卡住了？看一条提示'}
    </button>
    {hintOpen && <aside className="a2ui-coach-hint"><small>给自己一点线索</small><p>{block.hint}</p></aside>}
    {block.takeaway && <footer><b>想清后，试着说出</b><span>{block.takeaway}</span></footer>}
  </article>;
}

function InferenceNote({ note }: { note?: string }) {
  const value = note?.trim();
  return value ? <aside className="a2ui-inference-note" aria-label="AI 补充推论，建议核实">
    <small>AI 补充推论 · 建议核实</small>
    <p>{value}</p>
  </aside> : null;
}

function Block({ block, onCoachPrompt, onPromptChoice, coachDisabled, coachBusy }: { block: A2UIBlock; onCoachPrompt?: CoachPrompt; onPromptChoice?: PromptChoice; coachDisabled?: boolean; coachBusy?: boolean }) {
  switch (block.type) {
    case 'callout':
      return <article className={`a2ui-block a2ui-block-callout tone-${block.tone ?? 'insight'}`}>
        <div className="a2ui-block-heading"><Lightbulb size={15}/><b>{block.title}</b></div><p>{block.body}</p>
      </article>;
    case 'steps':
      return <section className="a2ui-block a2ui-block-steps"><h3>{block.title}</h3><ol>{block.items.map((item, index) => <li key={`${index}-${item.title}`}>
        <span>{String(index + 1).padStart(2, '0')}</span><div><b>{item.title}</b><p>{item.body}</p>{item.reason && <p className="a2ui-step-reason"><small>为什么</small>{item.reason}</p>}{item.signal && <small><Check size={12}/>{item.signal}</small>}</div>
      </li>)}</ol></section>;
    case 'example':
      return <article className="a2ui-block a2ui-block-example"><div className="a2ui-block-heading"><Sparkles size={15}/><b>{block.title}</b></div>
        <div className="a2ui-example-scene"><small>场景</small><p>{block.scenario}</p></div><div className="a2ui-example-reasoning"><small>判断过程</small><p>{block.reasoning}</p></div>{block.takeaway && <footer><b>带回本题</b><span>{block.takeaway}</span></footer>}
      </article>;
    case 'decision-tree':
      return <section className="a2ui-block a2ui-block-decision-tree">
        <div className="a2ui-block-heading"><Lightbulb size={15}/><b>{block.title}</b></div>
        <div className="a2ui-decision-root"><small>先看这个判断</small><p>{block.decision}</p></div>
        <ol>{block.branches.map((branch, index) => <li key={`${index}-${branch.condition}`}>
          <span className="a2ui-decision-index">{String(index + 1).padStart(2, '0')}</span>
          <div className="a2ui-decision-condition"><small>如果</small><b>{branch.condition}</b></div>
          <span className="a2ui-decision-arrow" aria-hidden="true">→</span>
          <div className="a2ui-decision-action"><small>那么</small><p>{branch.action}</p>{branch.reason && <p className="a2ui-decision-reason">{branch.reason}</p>}</div>
        </li>)}</ol>
        <footer><b>判断要点</b><span>{block.takeaway}</span></footer>
      </section>;
    case 'contrast':
      return <section className="a2ui-block a2ui-block-contrast"><h3>{block.title}</h3><div className="a2ui-contrast-columns"><article><b>{block.leftLabel}</b><p>{block.leftBody}</p></article><article><b>{block.rightLabel}</b><p>{block.rightBody}</p></article></div></section>;
    case 'comparison-matrix':
      return <section className="a2ui-block a2ui-block-comparison-matrix"><h3>{block.title}</h3><div className="a2ui-comparison-options">{block.options.map((option, optionIndex) => <article className="a2ui-comparison-option" key={`${optionIndex}-${option.label}`}>
        <h4>{option.label}</h4><dl>{block.criteria.map((criterion, criterionIndex) => <div key={`${criterionIndex}-${criterion}`}><dt>{criterion}</dt><dd>{option.values[criterionIndex]}</dd></div>)}</dl>
      </article>)}</div></section>;
    case 'checklist':
      return <section className="a2ui-block a2ui-block-checklist"><h3>{block.title}</h3><ul>{block.items.map((item, index) => <li key={`${index}-${item}`}><Check size={14}/><span>{item}</span></li>)}</ul></section>;
    case 'question':
      return <article className="a2ui-block a2ui-block-question"><div className="a2ui-block-heading"><CircleHelp size={15}/><b>{block.title}</b></div><p>{block.body}</p>{block.intent && <small>这道追问想确认：{block.intent}</small>}{onCoachPrompt && <button type="button" className="a2ui-question-answer-trigger" onClick={() => onCoachPrompt(block.body)} disabled={coachDisabled || coachBusy}>{coachBusy ? 'AI 正在回应…' : coachDisabled ? 'AI 尚未启用' : '回答这道检验题'} <span aria-hidden="true">↓</span></button>}</article>;
    case 'prompt-choices':
      return <article className="a2ui-block a2ui-block-prompt-choices">
        <div className="a2ui-block-heading"><b>{block.title}</b></div>
        <p>{block.body}</p>
        <div className="a2ui-prompt-choice-list" role="group" aria-label={block.title}>
          {block.choices.map((choice, index) => <button type="button" key={`${index}-${choice.label}`} onClick={() => onPromptChoice?.(choice.prompt, choice.label)} disabled={!onPromptChoice || coachDisabled || coachBusy}>
            <span>{choice.label}</span><ChevronRight size={14}/>
          </button>)}
        </div>
        {coachBusy && <small className="a2ui-prompt-choice-status" role="status">AI 正在结合本题组织回答…</small>}
        {coachDisabled && <small className="a2ui-prompt-choice-status">配置 AI 后可继续追问</small>}
      </article>;
    case 'relationship-map':
      return <section className="a2ui-block a2ui-block-relationship-map">
        <div className="a2ui-block-heading"><Lightbulb size={15}/><b>{block.title}</b></div>
        <div className="a2ui-map-focus"><small>先抓住这个判断</small><p>{block.focus}</p></div>
        <div className="a2ui-relation-nodes" aria-label="关系中的概念">{block.nodes.map((node, index) => <article className="a2ui-relation-node" key={`${index}-${node.title}`}>
          <b>{node.title}</b><p>{node.body}</p>
        </article>)}</div>
        <div className="a2ui-relation-edges" aria-label="这些概念之间的关系">{block.links.map((link, index) => {
          const from = block.nodes[link.from]?.title ?? '相关条件';
          const to = block.nodes[link.to]?.title ?? '判断结果';
          return <div className="a2ui-relation-edge" key={`${index}-${link.from}-${link.to}`}>
            <div className="a2ui-relation-edge-flow"><b>{from}</b><span aria-hidden="true">→</span><b>{to}</b></div>
            <small>{link.label}</small>{link.reason && <p>{link.reason}</p>}
          </div>;
        })}</div>
        <footer><b>看清关系后</b><span>{block.takeaway}</span></footer>
      </section>;
    case 'coach':
      return <CoachBlock block={block} onCoachPrompt={onCoachPrompt} disabled={coachDisabled} busy={coachBusy}/>;
  }
}

function blockFromComponent(component: Exclude<A2UIComponent, { component: 'LearningSurface' }>): A2UIBlock {
  switch (component.component) {
    case 'LearningCallout': return { type: 'callout', title: component.title, body: component.body, tone: component.tone };
    case 'LearningSteps': return { type: 'steps', title: component.title, items: component.items };
    case 'LearningExample': return { type: 'example', title: component.title, scenario: component.scenario, reasoning: component.reasoning, takeaway: component.takeaway };
    case 'LearningDecisionTree': return { type: 'decision-tree', title: component.title, decision: component.decision, branches: component.branches, takeaway: component.takeaway };
    case 'LearningContrast': return { type: 'contrast', title: component.title, leftLabel: component.leftLabel, leftBody: component.leftBody, rightLabel: component.rightLabel, rightBody: component.rightBody };
    case 'LearningComparisonMatrix': return { type: 'comparison-matrix', title: component.title, criteria: component.criteria, options: component.options };
    case 'LearningChecklist': return { type: 'checklist', title: component.title, items: component.items };
    case 'LearningQuestion': return { type: 'question', title: component.title, body: component.body, intent: component.intent };
    case 'LearningPromptChoices': return { type: 'prompt-choices', title: component.title, body: component.body, choices: component.choices };
    case 'LearningRelationshipMap': return { type: 'relationship-map', title: component.title, focus: component.focus, nodes: component.nodes, links: component.links, takeaway: component.takeaway };
    case 'LearningCoach': return { type: 'coach', title: component.title, prompt: component.prompt, hint: component.hint, takeaway: component.takeaway };
  }
}

const dynamicText = CommonSchemas.DynamicString;
const stepSchema = z.object({ title: dynamicText, body: dynamicText, reason: dynamicText.optional(), signal: dynamicText.optional() });
const nodeSchema = z.object({ title: dynamicText, body: dynamicText });
const linkSchema = z.object({ from: z.number().int(), to: z.number().int(), label: dynamicText, reason: dynamicText.optional() });
const actionSchema = CommonSchemas.Action.optional();

const StackApi = { name: 'LearningStack', schema: z.object({ children: CommonSchemas.ChildList, inferenceNote: dynamicText.optional() }) };
const CalloutApi = { name: 'LearningCallout', schema: z.object({ title: dynamicText, body: dynamicText, tone: z.enum(['insight', 'caution', 'practice']).optional() }) };
const StepsApi = { name: 'LearningSteps', schema: z.object({ title: dynamicText, items: z.array(stepSchema) }) };
const ExampleApi = { name: 'LearningExample', schema: z.object({ title: dynamicText, scenario: dynamicText, reasoning: dynamicText, takeaway: dynamicText.optional() }) };
const DecisionTreeApi = { name: 'LearningDecisionTree', schema: z.object({ title: dynamicText, decision: dynamicText, branches: z.array(z.object({ condition: dynamicText, action: dynamicText, reason: dynamicText.optional() })).min(2).max(4), takeaway: dynamicText }) };
const ContrastApi = { name: 'LearningContrast', schema: z.object({ title: dynamicText, leftLabel: dynamicText, leftBody: dynamicText, rightLabel: dynamicText, rightBody: dynamicText }) };
const ComparisonMatrixApi = { name: 'LearningComparisonMatrix', schema: z.object({ title: dynamicText, criteria: z.array(dynamicText).min(2).max(3), options: z.array(z.object({ label: dynamicText, values: z.array(dynamicText).min(2).max(3) })).min(3).max(8) }).superRefine((matrix, context) => {
  matrix.options.forEach((option, optionIndex) => {
    if (option.values.length !== matrix.criteria.length) context.addIssue({ code: 'custom', path: ['options', optionIndex, 'values'], message: '每个方案必须为所有比较维度提供对应内容。' });
  });
}) };
const ChecklistApi = { name: 'LearningChecklist', schema: z.object({ title: dynamicText, items: z.array(dynamicText) }) };
const QuestionApi = { name: 'LearningQuestion', schema: z.object({ title: dynamicText, body: dynamicText, intent: dynamicText.optional(), action: actionSchema }) };
const ChoiceApi = { name: 'LearningPromptChoices', schema: z.object({
  title: dynamicText,
  body: dynamicText,
  choices: z.array(z.object({ label: dynamicText, prompt: dynamicText, action: actionSchema })),
}) };
const RelationshipMapApi = { name: 'LearningRelationshipMap', schema: z.object({
  title: dynamicText,
  focus: dynamicText,
  nodes: z.array(nodeSchema),
  links: z.array(linkSchema),
  takeaway: dynamicText,
}) };
const CoachApi = { name: 'LearningCoach', schema: z.object({ title: dynamicText, prompt: dynamicText, hint: dynamicText, takeaway: dynamicText.optional(), action: actionSchema }) };

const stackImplementation = createComponentImplementation(StackApi, ({ props, buildChild }) => (
  <div className="a2ui-surface-blocks">
    {Array.isArray(props.children) ? props.children.map((child) => buildChild(typeof child === 'string' ? child : child.id)) : null}
    <InferenceNote note={props.inferenceNote}/>
  </div>
));
const calloutImplementation = createComponentImplementation(CalloutApi, ({ props }) => <Block block={{ type: 'callout', title: props.title ?? '', body: props.body ?? '', tone: props.tone }} />);
const stepsImplementation = createComponentImplementation(StepsApi, ({ props }) => <Block block={{ type: 'steps', title: props.title ?? '', items: props.items.map((item) => ({ title: item.title ?? '', body: item.body ?? '', ...(item.reason ? { reason: item.reason } : {}), ...(item.signal ? { signal: item.signal } : {}) })) }} />);
const exampleImplementation = createComponentImplementation(ExampleApi, ({ props }) => <Block block={{ type: 'example', title: props.title ?? '', scenario: props.scenario ?? '', reasoning: props.reasoning ?? '', ...(props.takeaway ? { takeaway: props.takeaway } : {}) }} />);
const decisionTreeImplementation = createComponentImplementation(DecisionTreeApi, ({ props }) => <Block block={{ type: 'decision-tree', title: props.title ?? '', decision: props.decision ?? '', branches: props.branches.map((branch) => ({ condition: branch.condition ?? '', action: branch.action ?? '', ...(branch.reason ? { reason: branch.reason } : {}) })), takeaway: props.takeaway ?? '' }} />);
const contrastImplementation = createComponentImplementation(ContrastApi, ({ props }) => <Block block={{ type: 'contrast', title: props.title ?? '', leftLabel: props.leftLabel ?? '', leftBody: props.leftBody ?? '', rightLabel: props.rightLabel ?? '', rightBody: props.rightBody ?? '' }} />);
const comparisonMatrixImplementation = createComponentImplementation(ComparisonMatrixApi, ({ props }) => <Block block={{ type: 'comparison-matrix', title: props.title ?? '', criteria: props.criteria.map((criterion) => criterion ?? ''), options: props.options.map((option) => ({ label: option.label ?? '', values: option.values.map((value) => value ?? '') })) }} />);
const checklistImplementation = createComponentImplementation(ChecklistApi, ({ props }) => <Block block={{ type: 'checklist', title: props.title ?? '', items: props.items.map((item) => item ?? '') }} />);
const questionImplementation = createComponentImplementation(QuestionApi, ({ props }) => <Block block={{ type: 'question', title: props.title ?? '', body: props.body ?? '', ...(props.intent ? { intent: props.intent } : {}) }} onCoachPrompt={() => { void props.action?.(); }} />);
const choiceImplementation = createComponentImplementation(ChoiceApi, ({ props }) => (
  <article className="a2ui-block a2ui-block-prompt-choices">
    <div className="a2ui-block-heading"><b>{props.title}</b></div>
    {props.body && <p>{props.body}</p>}
    <div className="a2ui-prompt-choice-list" role="group" aria-label={props.title}>
      {props.choices.map((choice, index) => <button type="button" key={`${index}-${choice.label}`} onClick={() => { void choice.action?.(); }} disabled={!choice.action}>
        <span>{choice.label}</span><ChevronRight size={14}/>
      </button>)}
    </div>
  </article>
));
const relationshipMapImplementation = createComponentImplementation(RelationshipMapApi, ({ props }) => (
  <Block block={{ type: 'relationship-map', title: props.title ?? '', focus: props.focus ?? '', nodes: props.nodes.map((node) => ({ title: node.title ?? '', body: node.body ?? '' })), links: props.links.map((link) => ({ from: link.from, to: link.to, label: link.label ?? '', ...(link.reason ? { reason: link.reason } : {}) })), takeaway: props.takeaway ?? '' }} />
));
const coachImplementation = createComponentImplementation(CoachApi, ({ props }) => (
  <Block block={{ type: 'coach', title: props.title ?? '', prompt: props.prompt ?? '', hint: props.hint ?? '', ...(props.takeaway ? { takeaway: props.takeaway } : {}) }} onCoachPrompt={() => { void props.action?.(); }} coachDisabled={!props.action}/>
));

const learningCatalog = new Catalog<ReactCatalogComponent>(
  A2UI_LEARNING_CATALOG_ID,
  '1.0',
  [stackImplementation, calloutImplementation, stepsImplementation, exampleImplementation, decisionTreeImplementation, contrastImplementation, comparisonMatrixImplementation, checklistImplementation, questionImplementation, choiceImplementation, relationshipMapImplementation, coachImplementation],
  [],
  { instructions: '受限的面试学习组件目录。只渲染文本与已审核的组件，不接受 HTML、CSS 或脚本。理解阶段只显示解释组件。' },
);

function actionEvent(name: string, context: Record<string, string>) {
  return { event: { name, context } };
}

function toA2UI1Message(surface: A2UISurface, hasCoachHandler: boolean, hasChoiceHandler: boolean) {
  const root = surface.components.find((component) => component.id === 'root' && component.component === 'LearningSurface');
  if (!root || root.component !== 'LearningSurface') throw new Error('学习组件缺少有效根节点。');
  const byId = new Map(surface.components.map((component) => [component.id, component]));
  const components: Array<Record<string, unknown>> = [{ id: 'root', component: 'LearningStack', children: root.children, ...(root.inferenceNote ? { inferenceNote: root.inferenceNote } : {}) }];

  for (const id of root.children) {
    const component = byId.get(id);
    if (!component || component.component === 'LearningSurface') continue;
    const { id: componentId, component: componentName, ...properties } = component;
    const wireComponent: Record<string, unknown> = { id: componentId, component: componentName, ...properties };
    if (componentName === 'LearningQuestion' && hasCoachHandler) wireComponent.action = actionEvent('learningCoachPrompt', { prompt: component.body });
    if (componentName === 'LearningCoach' && hasCoachHandler) wireComponent.action = actionEvent('learningCoachPrompt', { prompt: component.prompt });
    if (componentName === 'LearningPromptChoices') {
      wireComponent.choices = component.choices.map((choice) => ({
        ...choice,
        ...(hasChoiceHandler ? { action: actionEvent('learningPromptChoice', { prompt: choice.prompt, label: choice.label }) } : {}),
      }));
    }
    components.push(wireComponent);
  }

  return {
    version: '1.0' as const,
    createSurface: {
      surfaceId: surface.surfaceId,
      catalogId: surface.catalogId,
      dataModel: {},
      components: JSON.parse(JSON.stringify(components)) as Array<Record<string, unknown>>,
    },
  };
}

function renderManualFallback(surface: A2UISurface, onCoachPrompt?: CoachPrompt, onPromptChoice?: PromptChoice, coachDisabled = false, coachBusy = false) {
  const root = surface.components.find((component) => component.id === 'root');
  if (!root || root.component !== 'LearningSurface') return <p role="alert">本题理解卡暂时无法显示。</p>;
  const byId = new Map(surface.components.map((component) => [component.id, component]));
  return <div className="a2ui-surface-blocks" data-a2ui-fallback="true">
    {root.children.map((id) => {
      const component = byId.get(id);
      return component && component.component !== 'LearningSurface'
        ? <Block key={id} block={blockFromComponent(component)} onCoachPrompt={onCoachPrompt} onPromptChoice={onPromptChoice} coachDisabled={coachDisabled} coachBusy={coachBusy}/>
        : null;
    })}
    <InferenceNote note={root.inferenceNote}/>
  </div>;
}

export function A2UISurfaceView({ surface, className = '', onCoachPrompt, onPromptChoice, coachDisabled = false, coachBusy = false, hideHeader = false }: { surface: A2UISurface; className?: string; onCoachPrompt?: CoachPrompt; onPromptChoice?: PromptChoice; coachDisabled?: boolean; coachBusy?: boolean; hideHeader?: boolean }) {
  const runtime = useMemo(() => {
    const processor = new MessageProcessor<ReactCatalogComponent>([learningCatalog], (action: ActionPayload) => {
      const context = action.context ?? {};
      if (action.name === 'learningCoachPrompt') onCoachPrompt?.(String(context.prompt ?? ''));
      if (action.name === 'learningPromptChoice') onPromptChoice?.(String(context.prompt ?? ''), String(context.label ?? ''));
    }, { version: '1.0', reportErrorsOnly: true });
    const errors = processor.processMessagesWithErrors([toA2UI1Message(surface, Boolean(onCoachPrompt), Boolean(onPromptChoice))]);
    const model = processor.model.surfacesMap.get(surface.surfaceId) ?? null;
    return { model: errors.length ? null : model, errors };
  }, [surface, onCoachPrompt, onPromptChoice]);

  return <section className={`a2ui-surface ${className}`} aria-label={surface.title} data-a2ui-version="1.0" data-a2ui-surface={surface.surfaceId} data-a2ui-catalog={surface.catalogId}>
    {!hideHeader && <>
      <h2>{surface.title}</h2>
      {surface.description && <p className="a2ui-surface-description">{surface.description}</p>}
    </>}
    {runtime.model
      ? <A2uiSurface key={surface.surfaceId} surface={runtime.model}/>
      : renderManualFallback(surface, onCoachPrompt, onPromptChoice, coachDisabled, coachBusy)}
  </section>;
}
