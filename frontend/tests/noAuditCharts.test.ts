import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FEATURES_DIR = path.resolve(__dirname, '..', 'src', 'features');

const FORBIDDEN_AUDIT_CHART_TOKENS: readonly string[] = [
  'recharts',
  'BarChart',
  'PieChart',
  'LineChart',
  'AreaChart',
  'ResponsiveContainer',
  'ChartCard',
  'PendingChartPlaceholder',
  'useChartTheme',
  'getAnalytics',
  'BackendAuditAnalyticsDto',
];

describe('Strict Page-Wise Graph Placement (§12)', () => {
  it('AuditLogsPage.tsx contains zero graph/chart imports, components, or analytics calls', () => {
    const filePath = path.join(FEATURES_DIR, 'audit', 'AuditLogsPage.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    const hits = FORBIDDEN_AUDIT_CHART_TOKENS.filter((token) => content.includes(token));
    assert.deepEqual(
      hits,
      [],
      `AuditLogsPage.tsx must not contain chart/graph code, found: [${hits.join(', ')}]`,
    );

    // Ensure core read-only audit management controls remain present
    assert.ok(content.includes('getSummary'), 'AuditLogsPage should retain KPI summary call');
    assert.ok(content.includes('listAuditLogs'), 'AuditLogsPage should retain live log listing');
    assert.ok(content.includes('exportCsv'), 'AuditLogsPage should retain CSV export');
    assert.ok(content.includes('actorLoginId'), 'AuditLogsPage should retain actor/loginId filter');
    assert.ok(content.includes('actorRole'), 'AuditLogsPage should retain role filter');
    assert.ok(content.includes('moduleFilter'), 'AuditLogsPage should retain module filter');
    assert.ok(content.includes('DetailDrawer'), 'AuditLogsPage should retain event detail drawer');
  });

  it('pending operational pages contain zero premature chart components until their APIs exist', () => {
    const pages = [
      path.join('attendance', 'AttendancePage.tsx'),
      path.join('pacs-bank', 'PacsBankPage.tsx'),
      path.join('uploads', 'UploadsPage.tsx'),
      path.join('users', 'UsersPage.tsx'),
      path.join('complaints', 'ComplaintsPage.tsx'),
      path.join('solutions', 'SolutionsPage.tsx'),
      path.join('files', 'FilesPage.tsx'),
    ];
    for (const rel of pages) {
      const content = fs.readFileSync(path.join(FEATURES_DIR, rel), 'utf8');
      assert.equal(
        /recharts|ChartCard|PendingChartPlaceholder/.test(content),
        false,
        `${rel} must not render charts while backend data API is pending or workflow does not require charts`,
      );
    }
  });
});
