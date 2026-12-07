import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MANIFEST_PATH = path.join(ROOT, 'src', 'manifest.json');
const PKG_PATH = path.join(ROOT, 'package.json');
const DIST_DIR = path.join(ROOT, 'dist');

// Matches compare-versions@5 SemVer parser used by BetterNCM/BetterNCM-Plugins
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([\da-z-]+(?:\.[\da-z-]+)*))?(?:\+([\da-z-]+(?:\.[\da-z-]+)*))?$/i;

function printHelp() {
  console.log(`
Usage:
  npm run release
  node scripts/release.mjs [version] [options]

Options:
  <version>              Explicit SemVer version (e.g. 1.0.0, 1.0.1, 1.1.0-beta.1)
  --bump <part>          Auto-increment version: patch | minor | major
  -m, --message <msg>    Custom git commit message (default: "release: v<version>")
  --no-install           Skip copying .plugin to c:\\betterncm\\plugins
  --no-tag               Skip creating git tag v<version>
  --no-push              Skip git push to origin (commit & tag locally only)
  --dry-run              Validate and preview steps without modifying files, committing, or pushing
  -h, --help             Show this help message
`.trim());
}

function parseArgs(argv) {
  const opts = {
    version: null,
    bump: null,
    message: null,
    install: true,
    tag: true,
    push: true,
    dryRun: false,
    help: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if (a === '--no-install') {
      opts.install = false;
    } else if (a === '--no-tag') {
      opts.tag = false;
    } else if (a === '--no-push') {
      opts.push = false;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    } else if (a === '--bump') {
      opts.bump = argv[++i] || '';
    } else if (a.startsWith('--bump=')) {
      opts.bump = a.slice('--bump='.length);
    } else if (a === '-m' || a === '--message') {
      opts.message = argv[++i] || '';
    } else if (a.startsWith('-')) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!opts.version) {
      opts.version = a;
    } else {
      throw new Error(`Unexpected extra argument: ${a}`);
    }
  }
  return opts;
}

function bumpSemver(currentVersion, part) {
  const m = String(currentVersion || '').match(SEMVER_RE);
  if (!m) {
    throw new Error(`Current version "${currentVersion}" is not valid SemVer; pass an explicit version instead.`);
  }
  let major = Number(m[1]);
  let minor = Number(m[2]);
  let patch = Number(m[3]);
  const hasPrerelease = Boolean(m[4]);

  if (part === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (part === 'minor') {
    minor += 1;
    patch = 0;
  } else if (part === 'patch') {
    // Promoting e.g. 1.0.0-pre-release -> 1.0.0 if prerelease exists on patch bump, else increment patch
    if (!hasPrerelease) patch += 1;
  } else {
    throw new Error(`Invalid --bump value "${part}". Expected patch, minor, or major.`);
  }
  return `${major}.${minor}.${patch}`;
}

function run(cmd, args, { capture = false, allowFail = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    shell: false
  });
  if (res.error) throw res.error;
  if (res.status !== 0 && !allowFail) {
    const stderr = res.stderr ? `\n${res.stderr.trim()}` : '';
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}${stderr}`);
  }
  return res;
}

function updateJsonVersion(filePath, nextVersion) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const data = JSON.parse(raw);
  if (data.version === nextVersion) return false;
  data.version = nextVersion;
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  return true;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.version && opts.bump) {
    throw new Error('Cannot combine an explicit <version> argument with --bump.');
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
  const currentVersion = manifest.version || pkg.version;

  let targetVersion = currentVersion;
  if (opts.version) {
    targetVersion = opts.version.replace(/^v/i, '');
  } else if (opts.bump) {
    targetVersion = bumpSemver(currentVersion, opts.bump);
  }

  if (!SEMVER_RE.test(targetVersion)) {
    throw new Error(`Invalid SemVer "${targetVersion}". BetterNCM-Plugins requires X.Y.Z or X.Y.Z-tag (no underscores).`);
  }

  const tagName = `v${targetVersion}`;
  const commitMsg = opts.message || `release: ${tagName}`;
  const slug = manifest.slug || 'md3e-glass-theme';

  console.log(`[release] Plugin: ${manifest.name} (${slug})`);
  console.log(`[release] Version: ${currentVersion} -> ${targetVersion}${opts.dryRun ? ' [DRY RUN]' : ''}`);

  if (opts.dryRun) {
    console.log('[release] Dry run checks passed.');
    console.log(`[release] Planned steps: sync versions -> build -> verify -> ${opts.install ? 'install -> ' : ''}git add/commit "${commitMsg}"${opts.tag ? ` -> tag ${tagName}` : ''}${opts.push ? ' -> push origin' : ''}`);
    return;
  }

  // 1. Sync version across manifest.json and package.json
  const mChanged = updateJsonVersion(MANIFEST_PATH, targetVersion);
  const pChanged = updateJsonVersion(PKG_PATH, targetVersion);
  if (mChanged || pChanged) {
    console.log(`[release] Synced version ${targetVersion} to src/manifest.json & package.json`);
  }

  // 2. Build & Verify (hard gate before touching git/plugin install)
  console.log('[release] Building bundle & .plugin archive...');
  run('node', ['scripts/build.mjs']);

  console.log('[release] Running verification suite...');
  run('node', ['scripts/verify.mjs']);

  // 3. Install locally if requested
  if (opts.install) {
    console.log('[release] Installing .plugin locally...');
    run('node', ['scripts/install.mjs']);
  }

  // 4. Confirm BetterNCM Plugin Store sync directory hygiene
  const ignoreFile = path.join(DIST_DIR, '.betterncm-ignore');
  if (!fs.existsSync(ignoreFile)) {
    throw new Error('dist/.betterncm-ignore missing after build.');
  }
  const checkIgnore = run('git', ['check-ignore', `dist/${slug}.plugin`], { capture: true, allowFail: true });
  if (checkIgnore.status !== 0) {
    throw new Error(`dist/${slug}.plugin must be ignored by .gitignore before committing.`);
  }

  // 5. Git commit, tag & push
  run('git', ['add', '-A']);
  const diffRes = run('git', ['diff', '--cached', '--quiet'], { allowFail: true });
  if (diffRes.status !== 0) {
    run('git', ['commit', '-m', commitMsg]);
  } else {
    console.log('[release] Working tree clean; nothing new to commit.');
  }

  const branchRes = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { capture: true });
  const branch = (branchRes.stdout || 'main').trim() || 'main';
  const headRes = run('git', ['rev-parse', '--short', 'HEAD'], { capture: true });
  const headSha = (headRes.stdout || '').trim();

  if (opts.tag) {
    const existingTag = run('git', ['tag', '-l', tagName], { capture: true });
    if (!(existingTag.stdout || '').trim()) {
      run('git', ['tag', '-a', tagName, '-m', `Release ${tagName}`]);
      console.log(`[release] Created annotated tag ${tagName}`);
    } else {
      console.log(`[release] Tag ${tagName} already exists (keeping existing tag).`);
    }
  }

  if (opts.push) {
    const remoteRes = run('git', ['remote', 'get-url', 'origin'], { capture: true, allowFail: true });
    if (remoteRes.status !== 0 || !(remoteRes.stdout || '').trim()) {
      throw new Error('Git remote "origin" is not configured.');
    }
    console.log(`[release] Pushing branch ${branch}${opts.tag ? ` + tag ${tagName}` : ''} to origin...`);
    run('git', ['push', 'origin', branch]);
    if (opts.tag) {
      run('git', ['push', 'origin', tagName]);
    }
  } else {
    console.log('[release] Skipped push (--no-push).');
  }

  const repoHttp = ((pkg.repository && pkg.repository.url) || '')
    .replace(/^git\+/, '')
    .replace(/\.git$/, '');

  console.log('\n[release] Done.');
  console.log(`  - Version : ${targetVersion} (${tagName})`);
  console.log(`  - Commit  : ${headSha} on ${branch}`);
  console.log(`  - Archive : ${path.join(DIST_DIR, `${slug}.plugin`)}`);
  if (repoHttp && opts.tag) {
    console.log(`  - Release : ${repoHttp}/releases/new?tag=${encodeURIComponent(tagName)}`);
  }
}

try {
  main();
} catch (err) {
  console.error(`[release] ERROR: ${err && err.message ? err.message : err}`);
  process.exit(1);
}
