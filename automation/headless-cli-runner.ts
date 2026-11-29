import { execFile } from 'node:child_process';

export interface AgentCliRunRequest {
  prompt: string;
  cwd: string;
  timeoutMs?: number;
}

export interface AgentCliRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface AgentCliRunner {
  run(request: AgentCliRunRequest): Promise<AgentCliRunResult>;
}

export interface HeadlessCliRunnerOptions {
  /** Agentic CLI binary to invoke (defaults to AGENT_CLI_BIN env var or "claude"). */
  bin?: string;
  /** Extra CLI flags placed before `-p <prompt>`. */
  extraArgs?: string[];
  /** Default execution timeout in milliseconds (defaults to 10 minutes). */
  defaultTimeoutMs?: number;
  /** Maximum stdout/stderr buffer in bytes (defaults to 10 MiB). */
  maxBufferBytes?: number;
  /** Optional environment overrides passed to the spawned CLI process. */
  env?: NodeJS.ProcessEnv;
}

const DEFAULT_CLI_BIN = 'claude';
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_MAX_BUFFER_BYTES = 10 * 1024 * 1024;

interface ExecFileError extends Error {
  code?: number | string;
  killed?: boolean;
  signal?: NodeJS.Signals | null;
}

export class HeadlessCliRunner implements AgentCliRunner {
  private readonly bin: string;
  private readonly extraArgs: string[];
  private readonly defaultTimeoutMs: number;
  private readonly maxBufferBytes: number;
  private readonly env?: NodeJS.ProcessEnv;

  constructor(options: HeadlessCliRunnerOptions = {}) {
    const configuredBin = options.bin ?? process.env.AGENT_CLI_BIN;
    this.bin = configuredBin && configuredBin.trim().length > 0 ? configuredBin.trim() : DEFAULT_CLI_BIN;
    this.extraArgs = options.extraArgs ?? [];
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxBufferBytes = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
    this.env = options.env;
  }

  run(request: AgentCliRunRequest): Promise<AgentCliRunResult> {
    const args = [...this.extraArgs, '-p', request.prompt];
    const timeout = request.timeoutMs ?? this.defaultTimeoutMs;

    return new Promise((resolve, reject) => {
      execFile(
        this.bin,
        args,
        {
          cwd: request.cwd,
          timeout,
          maxBuffer: this.maxBufferBytes,
          env: this.env ? { ...process.env, ...this.env } : process.env,
        },
        (error, stdout, stderr) => {
          const out = typeof stdout === 'string' ? stdout : String(stdout ?? '');
          const err = typeof stderr === 'string' ? stderr : String(stderr ?? '');

          if (!error) {
            resolve({ exitCode: 0, stdout: out, stderr: err });
            return;
          }

          const execError = error as ExecFileError;
          // If the process ran and exited with a numeric status code, return it cleanly.
          if (typeof execError.code === 'number') {
            resolve({ exitCode: execError.code, stdout: out, stderr: err });
            return;
          }

          const reason = execError.killed
            ? `timed out after ${timeout}ms`
            : execError.message;
          reject(
            new Error(
              `Failed to execute agentic CLI "${this.bin}": ${reason}`,
            ),
          );
        },
      );
    });
  }
}

export function createHeadlessCliRunner(
  options?: HeadlessCliRunnerOptions,
): AgentCliRunner {
  return new HeadlessCliRunner(options);
}
