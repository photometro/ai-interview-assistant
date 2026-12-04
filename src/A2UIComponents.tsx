import { useState } from 'react';
import { Check, ChevronRight, CircleHelp, Lightbulb, Sparkles } from 'lucide-react';
import type { A2UIBlock, A2UIComponent, A2UISurface } from './lib/api';
import { createA2UISurface } from './lib/a2ui';

export { createA2UISurface };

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
        <div><small>场景</small><p>{block.scenario}</p></div><div><small>判断过程</small><p>{block.reasoning}</p></div>{block.takeaway && <footer><b>带回本题</b><span>{block.takeaway}</span></footer>}
      </article>;
    case 'contrast':
      return <section className="a2ui-block a2ui-block-contrast"><h3>{block.title}</h3><div className="a2ui-contrast-columns"><article><b>{block.leftLabel}</b><p>{block.leftBody}</p></article><article><b>{block.rightLabel}</b><p>{block.rightBody}</p></article></div></section>;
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
    case 'LearningContrast': return { type: 'contrast', title: component.title, leftLabel: component.leftLabel, leftBody: component.leftBody, rightLabel: component.rightLabel, rightBody: component.rightBody };
    case 'LearningChecklist': return { type: 'checklist', title: component.title, items: component.items };
    case 'LearningQuestion': return { type: 'question', title: component.title, body: component.body, intent: component.intent };
    case 'LearningPromptChoices': return { type: 'prompt-choices', title: component.title, body: component.body, choices: component.choices };
    case 'LearningRelationshipMap': return { type: 'relationship-map', title: component.title, focus: component.focus, nodes: component.nodes, links: component.links, takeaway: component.takeaway };
    case 'LearningCoach': return { type: 'coach', title: component.title, prompt: component.prompt, hint: component.hint, takeaway: component.takeaway };
  }
}

export function A2UISurfaceView({ surface, className = '', onCoachPrompt, onPromptChoice, coachDisabled = false, coachBusy = false }: { surface: A2UISurface; className?: string; onCoachPrompt?: CoachPrompt; onPromptChoice?: PromptChoice; coachDisabled?: boolean; coachBusy?: boolean }) {
  const components = surface.createSurface.components;
  const root = components.find((component) => component.id === 'root');
  const componentById = new Map(components.map((component) => [component.id, component]));
  if (!root || root.component !== 'LearningSurface') return null;
  return <section className={`a2ui-surface ${className}`} aria-label={root.title} data-a2ui-version={surface.version} data-a2ui-surface={surface.createSurface.surfaceId} data-a2ui-catalog={surface.createSurface.catalogId}>
    <h2>{root.title}</h2>
    {root.description && <p className="a2ui-surface-description">{root.description}</p>}
    <div className="a2ui-surface-blocks">{root.children.map((id) => {
      const component = componentById.get(id);
      if (!component || component.component === 'LearningSurface') return null;
      return <Block block={blockFromComponent(component)} key={id} onCoachPrompt={onCoachPrompt} onPromptChoice={onPromptChoice} coachDisabled={coachDisabled} coachBusy={coachBusy}/>;
    })}</div>
  </section>;
}
