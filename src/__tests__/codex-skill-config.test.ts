import { afterEach, describe, expect, it } from 'vitest';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildCodexSkillConfig,
  buildIsolatedCodexSkillConfig,
} from '../infra/codex/skill-config.js';

const tempRoots = new Set<string>();

function createTempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'takt-codex-skills-'));
  tempRoots.add(root);
  return root;
}

function createSkill(root: string, name: string): string {
  const skillDir = join(root, name);
  mkdirSync(skillDir, { recursive: true });
  const skillPath = join(skillDir, 'SKILL.md');
  writeFileSync(skillPath, `# ${name}\n`, 'utf-8');
  return realpathSync(skillPath);
}

function disabledPaths(config: ReturnType<typeof buildCodexSkillConfig>): string[] {
  const skills = config?.skills as { config?: Array<{ path: string; enabled: boolean }> } | undefined;
  return skills?.config?.map((entry) => entry.path) ?? [];
}

afterEach(() => {
  for (const root of tempRoots) {
    rmSync(root, { recursive: true, force: true });
  }
  tempRoots.clear();
});

describe('buildCodexSkillConfig', () => {
  it('inheriting both scopes does not search the file system and return override', () => {
    expect(buildCodexSkillConfig({
      cwd: '/path/that/does/not/exist',
      env: {},
      inheritance: { repo: true, user: true },
    })).toBeUndefined();
  });

  it('Disable REPO Killer from CWD to repository root', () => {
    const root = createTempRoot();
    mkdirSync(join(root, '.git'));
    const rootSkill = createSkill(join(root, '.agents', 'skills'), 'root-skill');
    const cwd = join(root, 'packages', 'app');
    mkdirSync(cwd, { recursive: true });
    const nestedSkill = createSkill(join(cwd, '.agents', 'skills'), 'nested-skill');
    const home = join(root, 'home');
    createSkill(join(home, '.agents', 'skills'), 'user-skill');

    const config = buildCodexSkillConfig({
      cwd,
      env: { HOME: home },
      inheritance: { repo: false, user: true },
    });

    expect(disabledPaths(config)).toEqual([nestedSkill, rootSkill].sort());
    expect(config).toEqual({
      skills: {
        config: [nestedSkill, rootSkill]
          .sort()
          .map((path) => ({ path, enabled: false })),
      },
    });
  });

  it('U.S.R.R.S.R.S.S.R.W.R.S.W.L.E.L.D. and CODEX_HMESkills disabled and SYSTEM Skill eliminated', () => {
    const root = createTempRoot();
    const cwd = join(root, 'work');
    const home = join(root, 'home');
    const codexHome = join(root, 'codex-home');
    mkdirSync(cwd, { recursive: true });
    const agentsSkill = createSkill(join(home, '.agents', 'skills'), 'agents-user');
    const legacySkill = createSkill(join(codexHome, 'skills'), 'legacy-user');
    createSkill(join(codexHome, 'skills', '.system'), 'system-skill');

    const config = buildCodexSkillConfig({
      cwd,
      env: { HOME: home, CODEX_HOME: codexHome },
      inheritance: { repo: true, user: false },
    });

    expect(disabledPaths(config)).toEqual([agentsSkill, legacySkill].sort());
  });

  it('.as treated as nonkill root even if it is a normal file', () => {
    const root = createTempRoot();
    mkdirSync(join(root, '.git'));
    writeFileSync(join(root, '.agents'), 'not a directory', 'utf-8');

    expect(buildCodexSkillConfig({
      cwd: root,
      env: { HOME: join(root, 'home') },
      inheritance: { repo: false, user: true },
    })).toBeUndefined();
  });

  it('The search depth is the same as the index depth', () => {
    const root = createTempRoot();
    mkdirSync(join(root, '.git'));
    const skillsRoot = join(root, '.agents', 'skills');
    const withinLimit = createSkill(
      join(skillsRoot, 'one', 'two', 'three', 'four', 'five'),
      'within-limit',
    );
    createSkill(
      join(skillsRoot, 'one', 'two', 'three', 'four', 'five', 'six'),
      'beyond-limit',
    );

    const config = buildCodexSkillConfig({
      cwd: root,
      env: { HOME: join(root, 'home') },
      inheritance: { repo: false, user: true },
    });

    expect(disabledPaths(config)).toEqual([withinLimit]);
  });

  it.skipIf(process.platform === 'win32')(
    'symlink normalize to the actual path and duplicate directory cycle Remove',
    () => {
      const root = createTempRoot();
      const cwd = join(root, 'work');
      mkdirSync(join(cwd, '.git'), { recursive: true });
      const skillsRoot = join(cwd, '.agents', 'skills');
      const skillPath = createSkill(skillsRoot, 'original');
      symlinkSync(join(skillsRoot, 'original'), join(skillsRoot, 'alias'));
      symlinkSync(skillsRoot, join(skillsRoot, 'cycle'));

      const config = buildCodexSkillConfig({
        cwd,
        env: { HOME: join(root, 'home') },
        inheritance: { repo: false, user: true },
      });

      expect(disabledPaths(config)).toEqual([skillPath]);
    },
  );

  it.skipIf(process.platform === 'win32')(
    'Not solved nested .git marker ignore top repository root Use',
    () => {
      const root = createTempRoot();
      mkdirSync(join(root, '.git'));
      const rootSkill = createSkill(join(root, '.agents', 'skills'), 'root-skill');
      const brokenRoot = join(root, 'broken');
      const cyclicRoot = join(root, 'cyclic');
      mkdirSync(join(brokenRoot, 'deep'), { recursive: true });
      mkdirSync(join(cyclicRoot, 'deep'), { recursive: true });
      symlinkSync('missing-target', join(brokenRoot, '.git'));
      symlinkSync('.git', join(cyclicRoot, '.git'));

      for (const cwd of [join(brokenRoot, 'deep'), join(cyclicRoot, 'deep')]) {
        const config = buildCodexSkillConfig({
          cwd,
          env: { HOME: join(root, 'home') },
          inheritance: { repo: false, user: true },
        });
        expect(disabledPaths(config)).toEqual([rootSkill]);
      }
    },
  );

  it.skipIf(process.platform === 'win32')(
    'hidden directory not scanning visible symlink from hidden Scanning the actual',
    () => {
      const root = createTempRoot();
      mkdirSync(join(root, '.git'));
      const skillsRoot = join(root, '.agents', 'skills');
      const hiddenSkill = createSkill(join(skillsRoot, '.hidden'), 'linked-skill');
      symlinkSync(join(skillsRoot, '.hidden'), join(skillsRoot, 'visible-link'));
      createSkill(join(skillsRoot, '.ignored'), 'ignored-skill');

      const config = buildCodexSkillConfig({
        cwd: root,
        env: { HOME: join(root, 'home') },
        inheritance: { repo: false, user: true },
      });

      expect(disabledPaths(config)).toEqual([hiddenSkill]);
    },
  );
});

describe('buildIsolatedCodexSkillConfig', () => {
  it('Use only the specified scope kill as an unabled conf', () => {
    const root = createTempRoot();
    mkdirSync(join(root, '.git'));
    const repoSkill = createSkill(join(root, '.agents', 'skills'), 'repo-skill');
    const home = join(root, 'home');
    const userSkill = createSkill(join(home, '.agents', 'skills'), 'user-skill');

    const repoOnly = buildIsolatedCodexSkillConfig({
      cwd: root,
      env: { HOME: home },
      inheritance: { repo: true, user: false },
    });
    const both = buildIsolatedCodexSkillConfig({
      cwd: root,
      env: { HOME: home },
      inheritance: { repo: true, user: true },
    });

    expect(repoOnly).toEqual({
      skills: { config: [{ path: repoSkill, enabled: true }] },
    });
    expect(both).toEqual({
      skills: {
        config: [repoSkill, userSkill]
          .sort()
          .map((path) => ({ path, enabled: true })),
      },
    });
  });

  it('Do not search Ambient Skill if scope is not specified', () => {
    expect(buildIsolatedCodexSkillConfig({
      cwd: '/path/that/does/not/exist',
      env: {},
      inheritance: { repo: false, user: false },
    })).toBeUndefined();
  });
});
