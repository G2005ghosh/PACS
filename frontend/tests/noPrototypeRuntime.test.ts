import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(FRONTEND_DIR, 'src');
const DIST_DIR = path.join(FRONTEND_DIR, 'dist');
const DIST_ASSETS_DIR = path.join(DIST_DIR, 'assets');

const FORBIDDEN_PROTOTYPE_ARTIFACTS: readonly string[] = [
  'REVIEW-ONLY PROTOTYPE',
  'NOT LIVE GOVERNMENT DATA',
  'demoData',
  'demoAuth',
  'OPERATOR_PREVIEW',
  'logoutDemo',
  'expireSessionDemo',
  'loginDemo',
  'recordAuditDemo',
  'DemoDataBanner',
  'admin.demo',
  'Arjun Deshmukh',
  'bfms_pacs_demo_session',
  'bfms_pacs_prototype_lockouts',
  'req-demo-500',
  'PROTOTYPE_AUDIT_BANNER',
];

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function findForbiddenArtifacts(content: string): string[] {
  const hits: string[] = [];
  for (const token of FORBIDDEN_PROTOTYPE_ARTIFACTS) {
    if (content.includes(token)) {
      hits.push(token);
    }
  }
  return hits;
}

describe('No Prototype Mode or Demo Data in Production Runtime or Bundle', () => {
  it('removes legacy demo/prototype modules from frontend/src', () => {
    const removedPaths = [
      path.join(SRC_DIR, 'data', 'demoData.ts'),
      path.join(SRC_DIR, 'data', 'demoAuth.ts'),
    ];
    for (const filePath of removedPaths) {
      assert.equal(
        fs.existsSync(filePath),
        false,
        `Legacy prototype module must not exist in runtime source: ${path.relative(FRONTEND_DIR, filePath)}`,
      );
    }
  });

  it('contains zero forbidden prototype/demo artifacts or test-fixture imports in frontend/src/**, index.html, and package.json', () => {
    const filesToScan = [
      ...walkFiles(SRC_DIR),
      path.join(FRONTEND_DIR, 'index.html'),
      path.join(FRONTEND_DIR, 'package.json'),
    ];
    assert.ok(filesToScan.length > 0, 'Expected runtime files to scan');

    const violations: string[] = [];
    for (const filePath of filesToScan) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(FRONTEND_DIR, filePath);

      const hits = findForbiddenArtifacts(content);
      if (hits.length > 0) {
        violations.push(`${rel}: found [${hits.join(', ')}]`);
      }

      if (filePath.startsWith(SRC_DIR) && /tests\/fixtures/i.test(content)) {
        violations.push(`${rel}: imports isolated test fixtures`);
      }

      if (rel === 'package.json' && content.includes('bfms-pacs-ui-prototype')) {
        violations.push(`${rel}: still named bfms-pacs-ui-prototype`);
      }
    }

    assert.deepEqual(violations, [], `Prototype/demo artifacts found in runtime source:\n${violations.join('\n')}`);
  });

  it('scans built production bundle (frontend/dist/assets/*.js & dist/index.html) when present for zero prototype/demo artifacts', () => {
    if (!fs.existsSync(DIST_DIR)) {
      return;
    }

    const bundleFiles: string[] = [];
    const distHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(distHtml)) {
      bundleFiles.push(distHtml);
    }
    if (fs.existsSync(DIST_ASSETS_DIR)) {
      for (const filePath of walkFiles(DIST_ASSETS_DIR)) {
        if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
          bundleFiles.push(filePath);
        }
      }
    }

    assert.ok(bundleFiles.length > 0, 'Expected built bundle files in frontend/dist when dist exists');

    const violations: string[] = [];
    for (const filePath of bundleFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(FRONTEND_DIR, filePath);
      const hits = findForbiddenArtifacts(content);
      if (hits.length > 0) {
        violations.push(`${rel}: found [${hits.join(', ')}]`);
      }
    }

    assert.deepEqual(violations, [], `Prototype/demo artifacts leaked into production bundle:\n${violations.join('\n')}`);
  });
});
