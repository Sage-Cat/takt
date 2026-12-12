import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { installImmediateSigintExit } from '../app/cli/immediateSigintExit.js';

class FakeStdin extends EventEmitter {
  isTTY = true;
  isRaw = false;
  paused = false;
  setEncoding = vi.fn();

  setRawMode(mode: boolean): void {
    this.isRaw = mode;
  }

  resume(): void {
    this.paused = false;
  }

  pause(): void {
    this.paused = true;
    this.emit('pause');
  }
}

class FakeProcess extends EventEmitter {
  pid = 1234;
  stdin = new FakeStdin();
}

function install(commandName: string, runtime: FakeProcess): void {
  installImmediateSigintExit(
    commandName,
    runtime as unknown as Parameters<typeof installImmediateSigintExit>[1],
  );
}

describe('installImmediateSigintExit', () => {
  it('Run with raw mode Ctrl+C to SIGINT', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('run', runtime);

    expect(runtime.stdin.isRaw).toBe(true);
    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));

    expect(sigintListener).toHaveBeenCalledTimes(1);
  });

  it('At run, Kipy keyboard Protocol Ctrl+C is transferred to SIGINT', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('run', runtime);
    runtime.stdin.emit('data', Buffer.from('\x1b[99;5u', 'utf-8'));

    expect(sigintListener).toHaveBeenCalledTimes(1);
  });

  it('also detecting the Ctrl+C of split kitty', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('run', runtime);
    runtime.stdin.emit('data', Buffer.from('\x1b[99;', 'utf-8'));
    runtime.stdin.emit('data', Buffer.from('5u', 'utf-8'));

    expect(sigintListener).toHaveBeenCalledTimes(1);
  });

  it('Kitty keyboard protocol Ctrl+C release will not drift to SIGENT', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('run', runtime);
    runtime.stdin.emit('data', Buffer.from('\x1b[99;5:3u', 'utf-8'));

    expect(sigintListener).not.toHaveBeenCalled();
  });

  it('In the watch, the multiple Ctrl+C will flow directly to SIGINT', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('watch', runtime);

    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));
    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));

    expect(sigintListener).toHaveBeenCalledTimes(2);
  });

  it('Do not change encoding by sending Ctrl+C after multiple byte characters separated by border only once', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('run', runtime);
    const character = Buffer.from('Book', 'utf8');
    runtime.stdin.emit('data', character.subarray(0, 1));
    runtime.stdin.emit('data', character.subarray(1));
    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));

    expect(sigintListener).toHaveBeenCalledTimes(1);
    expect(runtime.stdin.setEncoding).not.toHaveBeenCalled();
  });

  it('Do nothing except run/ watch', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('list', runtime);

    expect(runtime.stdin.isRaw).toBe(false);
    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));

    expect(sigintListener).not.toHaveBeenCalled();
  });

  it('Revert raw mode enabled in front of you on exit', () => {
    const runtime = new FakeProcess();

    install('run', runtime);
    expect(runtime.stdin.isRaw).toBe(true);

    runtime.emit('exit');

    expect(runtime.stdin.isRaw).toBe(false);
    expect(runtime.stdin.paused).toBe(true);
  });

  it('Do not put it back at the end for already raw mode', () => {
    const runtime = new FakeProcess();
    runtime.stdin.isRaw = true;

    install('run', runtime);
    expect(runtime.stdin.isRaw).toBe(true);

    runtime.emit('exit');

    expect(runtime.stdin.isRaw).toBe(true);
  });

  it('Do not plant a squirrel if not TTY', () => {
    const runtime = new FakeProcess();
    runtime.stdin.isTTY = false;
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('run', runtime);
    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));

    expect(runtime.stdin.isRaw).toBe(false);
    expect(sigintListener).not.toHaveBeenCalled();
  });

  it('Clears data listener and raw mode with returned cleanup', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    const cleanup = installImmediateSigintExit(
      'watch',
      runtime as unknown as Parameters<typeof installImmediateSigintExit>[1],
    );
    expect(runtime.stdin.isRaw).toBe(true);

    cleanup();
    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));

    expect(sigintListener).not.toHaveBeenCalled();
    expect(runtime.stdin.isRaw).toBe(false);
    expect(runtime.stdin.paused).toBe(true);
  });

  it('Keep Ctrl+C monitoring even if shared strdin is caused while running', () => {
    const runtime = new FakeProcess();
    const sigintListener = vi.fn();
    runtime.on('SIGINT', sigintListener);

    install('run', runtime);
    runtime.stdin.pause();
    runtime.stdin.emit('data', Buffer.from('\u0003', 'utf-8'));

    expect(runtime.stdin.paused).toBe(false);
    expect(sigintListener).toHaveBeenCalledTimes(1);
  });

  it('It’s safe to call ”closeup” multiple times', () => {
    const runtime = new FakeProcess();
    const cleanup = installImmediateSigintExit(
      'watch',
      runtime as unknown as Parameters<typeof installImmediateSigintExit>[1],
    );

    cleanup();
    cleanup();

    expect(runtime.stdin.isRaw).toBe(false);
    expect(runtime.stdin.paused).toBe(true);
  });
});
