import { t } from '../i18n';
import type { ToolCore } from './client';
import { RelayRequestError } from './errors';
import {
  parseAssignment,
  parseAssignments,
  parseBot,
  parseBots,
  parseDaily,
  parseReplies,
  parseReply,
  parseRun,
  type AssignmentHistory,
  type AssignmentReply,
  type AssignmentRun,
  type Bot,
  type BotAssignment,
  type BotSpec,
  type DailyAnswer,
  type DailyRule,
} from './tools';

type Tools = Pick<ToolCore, 'tool'>;

/** `bot_create`: only the name, instructions and folder go. */
export async function createBot(relay: Tools, bot: BotSpec): Promise<Bot> {
  const answer = await relay.tool('bot_create', { bot: { name: bot.name, instructions: bot.instructions, cwd: bot.cwd } });
  const created = parseBot(answer.bot);
  if (!created) throw new RelayRequestError(t('native.relay.invalid_bot'), 'host');
  return created;
}

export async function listBots(relay: Tools): Promise<Bot[]> {
  return parseBots(await relay.tool('bot_list', {}));
}

export async function deleteBot(relay: Tools, botId: string): Promise<void> {
  await relay.tool('bot_delete', { botId });
}

/** Queue work for a bot; a retry passes the same `submissionId` and gets the original back (a fresh one by default). */
export async function submitAssignment(relay: Pick<ToolCore, 'tool' | 'freshId'>, botId: string, text: string, submissionId: string = relay.freshId('submission')): Promise<BotAssignment> {
  const answer = await relay.tool('bot_assignment_submit', { botId, submissionId, text });
  const assignment = parseAssignment(answer.assignment);
  if (!assignment) throw new RelayRequestError(t('native.relay.invalid_assignment'), 'host');
  return assignment;
}

export async function listAssignments(relay: Tools, botId: string): Promise<AssignmentHistory> {
  return parseAssignments(await relay.tool('bot_assignment_list', { botId }));
}

export async function assignmentRun(relay: Tools, botId: string, assignmentId: string, start: boolean): Promise<AssignmentRun> {
  const answer = await relay.tool(start ? 'bot_assignment_start' : 'bot_assignment_status', { botId, assignmentId });
  const run = answer.botId === botId && answer.assignmentId === assignmentId ? parseRun(answer) : null;
  if (!run) throw new RelayRequestError(t('native.relay.invalid_run'), 'host');
  return run;
}

/** `bot_assignment_reply_append`; a retry passes the same `replyId` (a fresh one by default). */
export async function appendReply(
  relay: Pick<ToolCore, 'tool' | 'freshId'>,
  botId: string,
  assignmentId: string,
  text: string,
  replyId: string = relay.freshId('reply'),
): Promise<AssignmentReply> {
  const answer = await relay.tool('bot_assignment_reply_append', { botId, assignmentId, replyId, text });
  const reply = parseReply(answer.reply);
  if (!reply) throw new RelayRequestError(t('native.relay.invalid_reply'), 'host');
  return reply;
}

export async function listReplies(relay: Tools, botId: string, assignmentId: string): Promise<AssignmentReply[]> {
  return parseReplies(await relay.tool('bot_assignment_reply_list', { botId, assignmentId }));
}

export async function getDaily(relay: Tools, botId: string): Promise<DailyAnswer> {
  return parseDaily(await relay.tool('bot_activation_daily_get', { botId }));
}

export async function setDaily(relay: Tools, botId: string, daily: DailyRule | null): Promise<DailyAnswer> {
  return parseDaily(await relay.tool('bot_activation_daily_set', { botId, daily }));
}
