import { Sandbox } from "@vercel/sandbox";

/**
 * Persistent sandbox used by the admin agent for two things: computation
 * (aggregations over fetched store data) and memory (MEMORY.md). The sandbox is
 * identified by name, so any step or route can reattach to the same
 * environment; `persistent: true` restores the filesystem between sessions.
 *
 * Admin-only: import this module from admin code paths exclusively.
 */

export const SANDBOX_ROOT = "/vercel/sandbox";
export const SANDBOX_DATA_DIR = `${SANDBOX_ROOT}/data`;
export const SANDBOX_MEMORY_PATH = `${SANDBOX_ROOT}/memory/MEMORY.md`;

const DEFAULT_SANDBOX_NAME = "ship-shop-admin";
const DEFAULT_SANDBOX_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;

function sandboxName(): string {
  return process.env.ADMIN_SANDBOX_NAME || DEFAULT_SANDBOX_NAME;
}

function sandboxTimeoutMs(): number {
  const value = Number(process.env.ADMIN_SANDBOX_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_SANDBOX_TIMEOUT_MS;
}

/** Returns the named persistent sandbox, creating (or resuming) it as needed. */
export function getAdminSandbox(): Promise<Sandbox> {
  return Sandbox.getOrCreate({
    name: sandboxName(),
    persistent: true,
    timeout: sandboxTimeoutMs(),
    // Computation only: no egress, so fetched store data cannot leave the
    // sandbox even if a command is crafted from untrusted text.
    networkPolicy: "deny-all",
  });
}

const STALE_SANDBOX = /stopp|expired|not[_ ]found|snapshot|terminated/i;

/**
 * Runs `fn` against the admin sandbox. If the handle went stale (session
 * stopped or expired), reattaches once through `getOrCreate` and retries.
 */
async function withSandbox<T>(fn: (sandbox: Sandbox) => Promise<T>): Promise<T> {
  try {
    return await fn(await getAdminSandbox());
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!STALE_SANDBOX.test(message)) throw error;
    return fn(await getAdminSandbox());
  }
}

export type SandboxCommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
};

/**
 * Runs a shell command in the sandbox workspace (`/vercel/sandbox`). The
 * workspace folders are created on first use because a fresh image does not
 * ship them.
 */
export function runInSandbox(
  command: string,
  options: { timeoutMs?: number } = {},
): Promise<SandboxCommandResult> {
  const script = [
    `mkdir -p ${SANDBOX_DATA_DIR} ${SANDBOX_ROOT}/memory`,
    `cd ${SANDBOX_ROOT} || exit 1`,
    command,
  ].join("\n");

  return withSandbox(async (sandbox) => {
    const startedAt = Date.now();
    const result = await sandbox.runCommand({
      cmd: "bash",
      args: ["-lc", script],
      timeoutMs: options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
    });
    const [stdout, stderr] = await Promise.all([result.stdout(), result.stderr()]);
    return {
      exitCode: result.exitCode,
      stdout,
      stderr,
      durationMs: Date.now() - startedAt,
    };
  });
}

/** Writes a text file (absolute path); missing parent folders are created. */
export function writeSandboxFile(path: string, content: string): Promise<void> {
  return withSandbox((sandbox) => sandbox.writeFiles([{ path, content }]));
}

/** Reads a text file; returns null when it does not exist. */
export function readSandboxFile(path: string): Promise<string | null> {
  return withSandbox(async (sandbox) => {
    const buffer = await sandbox.readFileToBuffer({ path });
    return buffer ? buffer.toString("utf8") : null;
  });
}

export const MEMORY_CATEGORIES = [
  "preference",
  "correction",
  "business_context",
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

const MEMORY_HEADER = "# Admin agent memory\n\n";

/** Appends a dated bullet to MEMORY.md, creating the file when missing. */
export async function appendMemory(
  note: string,
  category: MemoryCategory,
): Promise<void> {
  const date = new Date().toISOString().slice(0, 10);
  const line = `- [${date}] (${category}) ${note.replace(/\s+/g, " ").trim()}\n`;
  // Append under a lock inside the sandbox: parallel saveMemory calls must not
  // overwrite each other. Text is passed via env, never interpolated in the script.
  const script = [
    'mkdir -p "$(dirname "$MEMORY_FILE")"',
    'exec 9>>"$MEMORY_FILE.lock"',
    "flock 9 2>/dev/null || true",
    '[ -s "$MEMORY_FILE" ] || printf "%s" "$MEMORY_HEADER" > "$MEMORY_FILE"',
    'printf "%s" "$MEMORY_LINE" >> "$MEMORY_FILE"',
  ].join("\n");
  await withSandbox(async (sandbox) => {
    const result = await sandbox.runCommand({
      cmd: "bash",
      args: ["-c", script],
      env: {
        MEMORY_FILE: SANDBOX_MEMORY_PATH,
        MEMORY_HEADER,
        MEMORY_LINE: line,
      },
      timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
    });
    if (result.exitCode !== 0) {
      throw new Error(`Memory append failed with exit code ${result.exitCode}`);
    }
  });
}
