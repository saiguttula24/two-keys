/** What happens with a call: it runs, a person decides, or it never runs. */
export type Decision = 'allow' | 'ask' | 'refuse';

/** What the model sends to a tool */
export type Args = Record<string, unknown>;

/** What a rule can look at besides the arguments */
export interface CallInfo {
  tool: string;
  /** Kinds of private data in this call, for example ['email'] */
  carries: PrivateKind[];
  /** Where text written by strangers came into this run, for example ['read_inbox'] */
  strangers: string[];
}

export type Verdict = Decision | { decision: Decision; reason: string };

/** Decides about a call. It gets the real values, not the placeholders, and they are frozen. A rule that fails counts as 'refuse'. */
export type Rule<A = Args> = Decision | ((args: A, call: CallInfo) => Verdict | Promise<Verdict>);

export interface ToolRule<A = Args> {
  rule: Rule<A>;
  /** What this tool returns can contain text from strangers: mails, web pages, uploaded files, reviews. */
  bringsStrangers?: boolean;
  /** What this tool gets leaves your system: it sends, posts, or calls a service of somebody else. Once strangers' text is in the run, such a call always needs a person. */
  leaves?: boolean;
  /** Kinds of private data that this tool gets as they are. All others stay placeholders. Without it the tool gets all. */
  reveal?: PrivateKind[];
}

/** 'email', 'phone', 'card', 'iban', 'secret', 'ssn', 'aadhaar', 'pan', or a kind of your own such as 'name' */
export type PrivateKind = string;

export interface HideOptions {
  /** Found by their form. All of them by default. */
  patterns?: PrivateKind[] | 'all' | 'none';
  /** Fields that are private whatever they contain: { name: ['name', 'guest'], address: ['street'] }. 'guestName' also finds 'guest_name'. */
  fields?: Record<PrivateKind, string[]>;
}

export interface Limits {
  /** Calls in one run. Default 50 */
  calls?: number;
  /** The same tool with the same arguments. Default 3: an agent that repeats itself is stuck. */
  repeats?: number;
  /** Calls of one tool in one run: { send_email: 5 } */
  tools?: Record<string, number>;
}

/** What a person gets to see and decide about. Exactly these arguments run, and only once. */
export interface ApprovalRequest {
  id: string;
  run: string;
  tool: string;
  /** With the real values, frozen */
  args: Readonly<Args>;
  /** Why a person has to decide, in a sentence */
  reason: string;
  /** Kinds of private data that this call hands over */
  carries: PrivateKind[];
  /** The call sends something out of your system */
  leaves: boolean;
  /** Where text written by strangers came into this run. It can contain instructions for the agent. */
  strangers: string[];
  askedAt: string;
  /** After this moment the answer is no */
  expiresAt: string;
}

export type Approval = { approved: true; by: string } | { approved: false; by: string; reason?: string };

/** Asks a person. The signal is aborted when the answer does not matter any more, above all when nobody answered in time. An error counts as no. */
export type Ask = (request: ApprovalRequest, signal: AbortSignal) => Promise<Approval>;

/**
 * asked: a person has to decide. approved, denied: the answer. refused: not allowed, nobody was asked.
 * started: all checks passed, the tool begins. ran, failed: how it ended.
 */
export type LogEvent =
  | 'started' | 'asked' | 'approved' | 'denied' | 'refused' | 'ran' | 'failed';

/** One line of the log. Private data appears only as placeholders. */
export interface LogEntry {
  /** 1, 2, 3 and so on, without gaps */
  n: number;
  at: string;
  run: string;
  event: LogEvent;
  /** The same for all entries of one call */
  call?: string;
  tool?: string;
  args?: Args;
  /** Who decided: a person's name, 'rule', 'limit', 'strangers', 'nobody', or 'guard' for a call that nobody could read */
  by?: string;
  reason?: string;
  /** How long the tool took, in milliseconds */
  took?: number;
  /** The hash of the entry before. 64 zeros for the first one. */
  previous: string;
  /** SHA-256 of this entry without `hash` */
  hash: string;
}

/** Keeps the entries. If it fails, the call does not run. Several guards can share one. */
export interface Log {
  (entry: LogEntry): void | Promise<void>;
  /** The last entry that is there already, so that the chain goes on after a restart */
  last?: () => LogEntry | undefined | Promise<LogEntry | undefined>;
}

export type LogCheck = { ok: true; entries: number } | { ok: false; entry: number; problem: string };

export type Tools = Record<string, (args: any) => unknown>;

export interface GuardOptions<T extends Tools = Tools> {
  /** One rule for every tool. With createGuard<typeof tools>({ … }) the names and arguments are checked. */
  rules: { [K in keyof T]: Rule<Parameters<T[K]>[0]> | ToolRule<Parameters<T[K]>[0]> };
  /** For tools without a rule. Default 'ask'. Such a tool counts as one that brings strangers' text and that leaves your system. */
  otherwise?: Decision;
  /** Without it, every call that needs a person is refused */
  ask?: Ask;
  /** How long a person has time, in milliseconds. Default five minutes */
  patience?: number;
  log?: Log;
  hide?: HideOptions;
  limits?: Limits;
}

/** What the model gets to read when a call did not happen */
export interface NotDone {
  done: false;
  /** 'A person said no: …', 'Not allowed: …', 'Not done: …' or 'send_email failed: …', with what the model should do instead */
  message: string;
}

/** One task or conversation of an agent. Placeholders, limits and strangers' text never mix between runs. */
export interface Run {
  readonly id: string;
  /**
   * Runs one call through all checks. The result is what JSON would make of it, with placeholders instead of private data.
   * Never throws because of the tool or the rules. Without `execute` there is no such tool: the call is counted, logged and refused.
   */
  call<A extends object, R>(tool: string, args: A, execute: ((args: A) => R | Promise<R>) | undefined): Promise<R | NotDone>;
  /** The same functions, guarded */
  protect<T extends Tools>(tools: T): { [K in keyof T]: (...args: Parameters<T[K]>) => Promise<Awaited<ReturnType<T[K]>> | NotDone> };
  /**
   * Replaces private data in a text before the model reads it, for example in what a user wrote: 'Call me at [phone 1]'.
   * If a stranger wrote it, say where it comes from: run.hide(mail, 'mail'). It then counts like text from a tool that brings strangers.
   */
  hide(text: string, stranger?: string): string;
  /** Puts the real values back, for example in the agent's final answer to the user */
  show(text: string): string;
  /** Marks a value as private that no pattern can find: run.keep('name', 'Elena Marsh') */
  keep(kind: PrivateKind, value: string): string;
}

export interface Guard {
  /** Starts a run. Use a new one for every task or conversation. */
  start(id?: string): Run;
}

/** Keeps the waiting requests until a website, a chat bot or an app answers them */
export interface Inbox {
  /** Give this to createGuard */
  ask: Ask;
  /** A new list after every change */
  readonly waiting: readonly ApprovalRequest[];
  /** False if the request is not waiting any more */
  answer(id: string, approval: Approval): boolean;
  /** Calls the listener after every change. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}
