// test/http/i18n-source-errors.test.ts —— 数据源配置与上传报错的双语（ADR-0060）：英文界面下 /sources 登记与上传预览的报错是英文，中文界面仍是原句
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNSAFE_decodeViaTurboStream } from 'react-router';
import { closeDb } from '../../app/.server/db/client';
import { memberOf, newTenant } from '../pipeline/fixtures';
import { loginAs, resetDb, startApp, type Client, type TestApp } from './harness';

let app: TestApp;
beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app?.close(); await closeDb(); });
beforeEach(async () => { await resetDb(); app.outbox.length = 0; });
afterEach(() => { vi.unstubAllEnvs(); });

const upload = (browser: Client, options: string | undefined, file: File, intent: 'register' | 'preview' = 'register') => {
  const body = new FormData();
  for (const [k, v] of Object.entries({ intent, kind: 'upload', name: '活动报名', table: 'signups', ...(options && { options }) })) body.set(k, v);
  body.set('file', file);
  return browser.request('/sources', { method: 'POST', body });
};

const alertError = (html: string) => {
  const m = html.match(/<div data-slot="alert-description"[^>]*>([\s\S]*?)<\/div>/);
  expect(m, '响应里没有报错 AlertDescription').not.toBeNull();
  return m![1].replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').trim();
};

const csv = () => new File(['id\n1\n'], 'a.csv');
const cases = [
  { what: '读取选项不是合法的 JSON', options: '{oops', file: csv, zh: '读取选项不是合法的 JSON', en: 'not valid JSON' },
  { what: '分隔符不是单个字符', options: '{"signups":{"delim":";;"}}', file: csv, zh: '分隔符必须是单个字符', en: 'delimiter must be a single character' },
  { what: '读取选项不是对象', options: '["x"]', file: csv, zh: '读取选项必须是 { "表名": { … } } 形式的对象', en: '{ "table"' },
  { what: '文件不是 UTF-8', options: undefined, file: () => new File([new Uint8Array([0x81])], 'a.csv'), zh: '不是 UTF-8', en: 'not UTF-8 or GBK' },
] as const;

describe('数据源上传报错按界面语言显示', () => {
  it.each(cases)('英文界面下$what的报错是英文、不含汉字；同样输入中文界面仍是原句', async ({ options, file, zh, en }) => {
    const tenantId = await newTenant('acme');
    await memberOf(tenantId, 'de@acme.com', 'data_engineer');
    const browser = await loginAs(app, 'de@acme.com');
    vi.stubEnv('CRM_ENABLE_EN_LOCALE', '1');

    const zhRes = await upload(browser, options, file());
    expect(zhRes.status).toBe(400);
    expect(alertError(await zhRes.text())).toContain(zh);

    browser.store('crm_locale=en; Path=/');
    const enRes = await upload(browser, options, file());
    expect(enRes.status).toBe(400);
    const text = alertError(await enRes.text());
    expect(text).toContain(en);
    expect(text).not.toMatch(/[一-鿿]/);
  });

  it('英文界面下上传预览的报错也是英文；中文界面仍是原句', async () => {
    const tenantId = await newTenant('acme');
    await memberOf(tenantId, 'de@acme.com', 'data_engineer');
    const browser = await loginAs(app, 'de@acme.com');
    vi.stubEnv('CRM_ENABLE_EN_LOCALE', '1');

    // 预览的报错走 fetcher 数据（.data 接口），不渲染进整页 HTML
    const preview = async () => {
      const body = new FormData();
      for (const [k, v] of Object.entries({ intent: 'preview', kind: 'upload', name: '活动报名', table: 'signups', options: '{oops' })) body.set(k, v);
      body.set('file', csv());
      const res = await browser.request('/sources.data', { method: 'POST', body });
      const { value } = await UNSAFE_decodeViaTurboStream(res.body!, globalThis);
      return { status: res.status, error: (value as { data?: { previewError?: string } }).data?.previewError ?? '' };
    };

    const zh = await preview();
    expect(zh.status).toBe(400);
    expect(zh.error).toContain('读取选项不是合法的 JSON');

    browser.store('crm_locale=en; Path=/');
    const en = await preview();
    expect(en.status).toBe(400);
    expect(en.error).toContain('not valid JSON');
    expect(en.error).not.toMatch(/[一-鿿]/);
  });
});
