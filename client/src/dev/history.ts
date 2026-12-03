/**
 * Bounded command recall for the dev console. History survives only the open
 * page; it is never persisted (NFR-7).
 */

/** How many commands the console remembers. */
export const DEV_HISTORY_CAP = 100;

/**
 * A small cursor over the last entered commands. Consecutive duplicates are
 * collapsed so holding Enter on `state` does not flood the list; the draft the
 * tester was typing is restored after recalling to the newest entry.
 */
export class DevHistory {
  private readonly commands: string[] = [];
  private cursor = 0;
  private draft = '';

  /** Records a submitted command, trimming it and skipping empty input. */
  push(command: string): void {
    const trimmed = command.trim();
    if (trimmed.length === 0) {
      return;
    }

    if (this.commands[this.commands.length - 1] !== trimmed) {
      this.commands.push(trimmed);
      if (this.commands.length > DEV_HISTORY_CAP) {
        this.commands.shift();
      }
    }

    this.cursor = this.commands.length;
    this.draft = '';
  }

  /** Older entry, or null when already at the oldest. The first call saves the draft. */
  up(currentDraft: string): string | null {
    const [oldest] = this.commands;
    if (oldest === undefined) {
      return null;
    }
    if (this.cursor === this.commands.length) {
      this.draft = currentDraft;
    }
    if (this.cursor > 0) {
      this.cursor -= 1;
    }
    return this.commands[this.cursor] ?? oldest;
  }

  /** Newer entry, or the saved draft once past the newest, or null when empty. */
  down(): string | null {
    if (this.cursor >= this.commands.length) {
      return null;
    }
    this.cursor += 1;
    if (this.cursor === this.commands.length) {
      return this.draft;
    }
    return this.commands[this.cursor] ?? null;
  }

  /** Oldest first, for tests and diagnostics. */
  entries(): readonly string[] {
    return this.commands.slice();
  }
}
