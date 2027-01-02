import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { loadEnv } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import { createDatabaseManager } from '../database/mongoose.js';
import { createPasswordHasher } from '../modules/auth/crypto/password.js';
import {
  assertBootstrapAllowed,
  bootstrapInitialCentralAdmin,
  validateBootstrapAdminInput,
} from '../modules/rbac/services/bootstrapAdmin.service.js';
import { AppError } from '../shared/errors.js';

/**
 * Strips terminal ANSI escape sequences (arrow keys, bracketed paste wrappers)
 * from raw hidden-input chunks without altering ordinary printable password characters.
 */
export function stripTerminalEscapeSequences(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
}

/**
 * Formats CLI errors safely with field-level validation details.
 * Never prints password values, hashes, peppers, or connection strings.
 */
export function formatBootstrapCliError(err: unknown): string {
  if (err instanceof AppError) {
    if (err.details.length > 0) {
      const detailLines = err.details.map(
        (d) => `  - ${d.path ?? d.field ?? 'input'}: ${d.message}`,
      );
      return `${err.message}:\n${detailLines.join('\n')}`;
    }
    return err.message;
  }
  return err instanceof Error ? err.message : 'Initial admin bootstrap failed';
}

function promptVisible(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      resolve(answer.trim());
    });
  });
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;

    if (!stdin.isTTY) {
      reject(new Error('Interactive TTY is required for hidden password input.'));
      return;
    }

    stdout.write(question);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';

    const cleanup = (): void => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (chunk: string): void => {
      const cleaned = stripTerminalEscapeSequences(chunk);
      for (const ch of cleaned) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          stdout.write('\n');
          cleanup();
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          stdout.write('\n');
          cleanup();
          reject(new Error('Aborted by user.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
          continue;
        }
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const envFilePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env');
  dotenv.config({ path: envFilePath });

  // Reject any accidental CLI arguments (especially passwords passed on argv)
  if (process.argv.length > 2) {
    throw new Error('This script does not accept CLI arguments. Run interactively with no flags.');
  }

  assertBootstrapAllowed(process.env);

  const env = loadEnv();
  const logger = createLogger(env);
  const passwordHasher = createPasswordHasher(env);
  const db = createDatabaseManager({ env, logger });

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let fullName = '';
  let loginId = '';
  let emailRaw = '';
  let password = '';
  let confirmPassword = '';

  try {
    fullName = await promptVisible(rl, 'Initial Admin Full Name (min 2 chars): ');
    loginId = await promptVisible(
      rl,
      'Initial Admin Login ID (3-64 chars, e.g. admin or admin@pacs): ',
    );
    emailRaw = await promptVisible(rl, 'Initial Admin Email (optional, press Enter to skip): ');
  } finally {
    rl.close();
  }

  password = await promptHidden('Initial Admin Password (hidden, 10-128 chars): ');
  confirmPassword = await promptHidden('Confirm Initial Admin Password (hidden): ');

  const rawInput = {
    fullName,
    loginId,
    ...(emailRaw.length > 0 ? { email: emailRaw } : {}),
    password,
    confirmPassword,
  };

  // Fail fast with field-level details BEFORE opening a MongoDB connection
  validateBootstrapAdminInput(rawInput, passwordHasher);

  await db.connect();
  try {
    const conn = db.getConnection();
    if (conn === null) {
      throw new Error('MongoDB connection could not be established.');
    }

    const result = await bootstrapInitialCentralAdmin(
      {
        connection: conn,
        passwordHasher,
        logger,
        envFlags: process.env,
      },
      rawInput,
    );

    process.stdout.write(
      `Initial CENTRAL_ADMIN created: loginId=${result.user.loginId} role=${result.user.roleCode} scope=${result.user.scope.type} permissionsSeeded=${result.permissionsSeeded} auditEventId=${result.auditEventId}\n`,
    );
  } finally {
    // Clear local references
    password = '';
    confirmPassword = '';
    await db.disconnect();
  }
}

function isMainEntrypoint(): boolean {
  const entryPath = process.argv[1];
  if (entryPath === undefined || entryPath.length === 0) {
    return false;
  }
  const currentFile = path.resolve(fileURLToPath(import.meta.url));
  const invokedFile = path.resolve(entryPath);
  if (process.platform === 'win32') {
    return currentFile.toLowerCase() === invokedFile.toLowerCase();
  }
  return currentFile === invokedFile;
}

if (isMainEntrypoint()) {
  void main().catch((err: unknown) => {
    process.stderr.write(`Error: ${formatBootstrapCliError(err)}\n`);
    process.exitCode = 1;
  });
}
