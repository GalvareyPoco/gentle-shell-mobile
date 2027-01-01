import type { ModelInfo, Usage } from '../conversation/types';
import type { SessionAgent } from '../relay/protocol';
import { modelChange, type ChipKind, type NextModel } from './chips';
import type { ControlsState, SessionControls } from './controls';
import { ChangesSheet } from './sheets/ChangesSheet';
import { ContextSheet } from './sheets/ContextSheet';
import { EffortSheet } from './sheets/EffortSheet';
import { JobsSheet } from './sheets/JobsSheet';
import { ModelSheet } from './sheets/ModelSheet';
import { PermissionSheet } from './sheets/PermissionSheet';
import { ProfileSheet } from './sheets/ProfileSheet';
import { ReviewSheet } from './sheets/ReviewSheet';
import { SubagentsSheet } from './sheets/SubagentsSheet';
import { UsageSheet } from './sheets/UsageSheet';

export interface ControlSheetProps {
  kind: ChipKind;
  controls: SessionControls;
  state: ControlsState;
  agent: { model: ModelInfo | null; thinkingLevel: string | null };
  lastUsage?: Usage | null;
  next: NextModel;
  runsOn?: SessionAgent;
  onSignIn?(provider: string): void;
  onClose(): void;
}

export function ControlSheet({ kind, controls, state, agent, lastUsage = null, next, runsOn, onSignIn, onClose }: ControlSheetProps) {
  switch (kind) {
    case 'model':
      return <ModelSheet controls={controls} state={state} current={state.model ?? agent.model} change={modelChange(state, next)?.text ?? null} onSignIn={onSignIn} onClose={onClose} />;
    case 'effort':
      return <EffortSheet controls={controls} current={state.thinking ?? agent.thinkingLevel} onClose={onClose} />;
    case 'context':
      return state.stats.status === 'ok' ? <ContextSheet controls={controls} stats={state.stats.data} autoCompaction={state.autoCompaction} runsOn={runsOn} onClose={onClose} /> : null;
    case 'usage':
      return <UsageSheet usage={lastUsage} cost={state.stats.status === 'ok' ? state.stats.data.cost : null} onClose={onClose} />;
    case 'profile':
      return state.profiles.status === 'ok' ? (
        <ProfileSheet controls={controls} list={state.profiles.data} current={state.profile ?? state.profiles.data.active} onClose={onClose} />
      ) : null;
    case 'agents':
      return state.agents.status === 'ok' ? <SubagentsSheet controls={controls} agents={state.agents.data} onClose={onClose} /> : null;
    case 'jobs':
      return state.jobs.status === 'ok' ? <JobsSheet controls={controls} jobs={state.jobs.data} onClose={onClose} /> : null;
    case 'changes':
      return state.changes.status === 'ok' ? <ChangesSheet controls={controls} changes={state.changes.data} onClose={onClose} /> : null;
    case 'permission':
      return state.permission.status === 'ok' ? <PermissionSheet controls={controls} state={state.permission.data} onClose={onClose} /> : null;
    case 'review':
      return state.review.status === 'ok' ? <ReviewSheet controls={controls} mode={state.review.data} changing={state.reviewChanging} onClose={onClose} /> : null;
  }
}
