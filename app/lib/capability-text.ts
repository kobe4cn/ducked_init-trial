// app/lib/capability-text.ts —— 权限说明的界面文字（ADR-0060）：能力名、角色名与「仅{roles}可以{action}」整句的拼法。
// 首页的权限清单与 root ErrorBoundary 的 403 拒绝原因共用一套，两处的句子（中文逐字、英文同词条）保持一致；
// 这里只 import type 引 access.ts 的 Permission（先例 lineage.ts），不把服务端代码带进前端包
import type { Permission } from '~/.server/access';
import { builtinName, ENUM_LABELS } from './builtin-names';
import type { T } from './i18n';
import { ROLE_LABELS, ROLES, type Role } from './roles';

/** 能力名：中文与 access.ts 的 PERMISSIONS 逐字一致，这里写成字面量 t('…') 才能与词典对账（英文归 #1064 的 access.ts 不动） */
const capabilityLabels = (t: T): Record<Permission, string> => ({
  'sources:read': t('查看数据源与映射'),
  'sources:write': t('登记与修改数据源、映射'),
  'definitions:read': t('查看指标、标签与模板定义'),
  'definitions:draft': t('起草指标、标签与模板定义'),
  'definitions:write': t('修改与删除指标、标签定义'),
  publish: t('发布映射与定义'),
  sandbox: t('使用个人沙箱'),
  'results:read': t('查看结果层'),
  'members:manage': t('邀请成员、修改角色与移除成员'),
  'api_keys:manage': t('管理外部系统 API Key'),
  'model_provider:manage': t('配置模型服务'),
  'audit:read': t('查看审计日志'),
  'pii:reveal': t('申请解密敏感信息'),
});

export const capabilityLabel = (t: T, permission: Permission): string => capabilityLabels(t)[permission];

/** 角色的展示名（builtin 名单里的角色名按语言翻，名单外的原样） */
export const roleLabelOf = (t: T, role: Role): string => builtinName(t, ROLE_LABELS[role], ENUM_LABELS);

/** 嵌进句子里时的能力名：英文标签首字母小写；中文以汉字开头，toLowerCase 不改变输出 */
export const inSentence = (label: string): string => label.charAt(0).toLowerCase() + label.slice(1);

/** 拒绝原因整句：首页权限清单与 403 出错页共用。中文下与 access.ts 的 deniedReason 逐字一致（t('、') 在中文下就是「、」） */
export const deniedText = (t: T, roles: Role[], permission: Permission): string =>
  t('仅{roles}可以{action}', {
    roles: roles.map(r => roleLabelOf(t, r)).join(t('、')),
    action: inSentence(capabilityLabel(t, permission)),
  });

/** 403 出错页用：permission / roles 来自 error.data，核对都在已知名单里才拼整句；对不上返回 null，由调用方回退到 message */
export function deniedTextFromData(t: T, permission: unknown, roles: unknown): string | null {
  const isPermission = (p: unknown): p is Permission => typeof p === 'string' && Object.hasOwn(capabilityLabels(t), p);
  if (!isPermission(permission)) return null;
  if (!Array.isArray(roles) || roles.length === 0) return null;
  const known: Role[] = [];
  for (const r of roles) {
    const role = ROLES.find(x => x === r);
    if (!role) return null;
    known.push(role);
  }
  return deniedText(t, known, permission);
}
