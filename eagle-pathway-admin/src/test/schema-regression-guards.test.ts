// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const REPO_ROOT = join(__dirname, '..', '..', '..');
const MIGRATIONS_DIR = join(REPO_ROOT, 'eagle-pathway-mobile', 'supabase', 'migrations');

function readAllMigrations(): Array<{ name: string; sql: string }> {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  return files.map((name) => ({
    name,
    sql: readFileSync(join(MIGRATIONS_DIR, name), 'utf8'),
  }));
}

describe('Schema, RLS & Enum Regression Guards', () => {
  const migrations = readAllMigrations();

  it('latest users_select_policy must never reference public.tutors directly (prevents 42P17 recursion)', () => {
    const withUsersSelectPolicy = migrations.filter((m) =>
      /CREATE POLICY\s+"users_select_policy"/i.test(m.sql)
    );
    expect(withUsersSelectPolicy.length).toBeGreaterThan(0);

    const latest = withUsersSelectPolicy[withUsersSelectPolicy.length - 1];
    const match = latest.sql.match(
      /CREATE POLICY\s+"users_select_policy"[\s\S]*?USING\s*\(([\s\S]*?)\)\s*;/i
    );
    expect(match, `Could not parse users_select_policy in ${latest.name}`).not.toBeNull();
    const usingBody = match![1];

    expect(
      usingBody,
      `${latest.name} users_select_policy references public.tutors directly, which causes 42P17 infinite recursion on tutor profile updates`
    ).not.toMatch(/\bFROM\s+public\.tutors\b/i);
  });

  it('no migration from 20261222+ may create an unguarded public.is_admin(p_user_id ...) overload (prevents 42725)', () => {
    const recent = migrations.filter((m) => m.name >= '20261222');
    for (const m of recent) {
      const hasDirectOneArgReplace =
        /^CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.is_admin\s*\(\s*p_user_id\s+UUID/m.test(
          m.sql
        );
      expect(
        hasDirectOneArgReplace,
        `${m.name} directly defines public.is_admin(p_user_id UUID ...), which collides with 0-arg public.is_admin() in live DB`
      ).toBe(false);
    }
  });

  it('admin_get_overview_analytics must cast enum status columns to ::text when comparing string literals (prevents 22P02)', () => {
    const withOverviewRpc = migrations.filter((m) =>
      /CREATE OR REPLACE FUNCTION public\.admin_get_overview_analytics/i.test(m.sql)
    );
    expect(withOverviewRpc.length).toBeGreaterThan(0);

    const latest = withOverviewRpc[withOverviewRpc.length - 1];
    const fnMatch = latest.sql.match(
      /CREATE OR REPLACE FUNCTION public\.admin_get_overview_analytics[\s\S]*?\$\$;/i
    );
    expect(fnMatch).not.toBeNull();
    const fnBody = fnMatch![0];

    expect(fnBody).not.toMatch(/\bWHERE\s+status\s+IN\s*\(/i);
    expect(fnBody).not.toMatch(/\bWHERE\s+[pd]\.status\s*=\s*'pending'/i);
  });

  it('Admin users action route must not filter users.role by "archived" (not in user_role enum)', () => {
    const routePath = join(
      REPO_ROOT,
      'eagle-pathway-admin',
      'src',
      'app',
      'api',
      'admin',
      'users',
      'action',
      'route.ts'
    );
    const code = readFileSync(routePath, 'utf8');

    expect(code).not.toMatch(/\.neq\(\s*['"]role['"]\s*,\s*['"]archived['"]\s*\)/);
    expect(code).not.toMatch(/\.eq\(\s*['"]role['"]\s*,\s*['"]archived['"]\s*\)/);
    expect(code).not.toMatch(/(?<![a-z_])role\.eq\.archived/);
  });
});
