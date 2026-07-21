# M4: Design Project 中心化 — 详细开发方案

> 目标: 让需求不再游离,强制归属 design_project;同时将 requester 从登录角色解耦为项目级业务干系人。
> 风险等级: 高。涉及权限模型+状态机+数据迁移+前端。**不与其他重构并行。**
> 前置: M2/M3 已完成后端;S1 已完成;前端冻结约束需放开(至少放开"提需表单加字段"部分)。
> 修订原则: 先保证数据约束闭环,再改权限语义;不允许出现 `NOT NULL` 与 `ON DELETE SET NULL`、解绑置空等互相冲突的状态。

---

## 一、现状基线

### 数据层

```sql
-- requirements 表已有列(可空):
design_project_id UUID REFERENCES design_projects(id) ON DELETE SET NULL
-- 当前本地快照: 全部需求均为 NULL(active 54, soft-deleted 31)

-- 已有表:
business_stakeholders (id, name, department, external_ref, tags, metadata)
project_stakeholders  (project_id FK, stakeholder_id FK, relation_type, notes)
-- relation_type: 'business_owner' | 'product_owner' | 'reviewer'

-- 已有后端路由:
POST /api/design-projects/:id/requirements  -- 批量 UPDATE design_project_id(仅设计侧可用)
```

### 权限层

```typescript
// types/index.ts
type UserRole = 'admin' | 'requester' | 'designer' | 'design_leader';

// requirementWorkflow.ts — 核心守卫
isRequesterOwner(req, user)         → user.role === 'requester' && req.requester_id === user.userId
canManageDesignAssignment(req, user) → admin || design_leader || isRequesterOwner
canWorkOnRequirementDocuments(req, user) → admin || design_leader || isRequesterOwner || isAssignedDesigner
canDeleteRequirement(req, user)     → admin || isRequesterOwner
canStartRequirementClarification    → admin || isRequesterOwner
```

`roleTargetStatus` 中 requester 可达:
`['clarifying', 'clarified', 'pending_review', 'full_doc_ready', 'completed', 'cancelled']`

### 路由层

- `GET /requirements` 中 `role === 'requester'` 强制 `WHERE requester_id = user.userId`
- 创建需求 `createRequirement` 直接把 `user.userId` 写入 `requester_id`

### 前端

- `SubmitRequirement.tsx`: 无 designProjectId 字段
- `MyRequirements.tsx`: `mine=true` 按 requester_id 过滤
- `RequirementDetail.tsx`: capabilities 驱动按钮显隐

---

## 二、分阶段实施计划

### Phase 0: 铺垫(零破坏,可立即做)

**目标:** createRequirement 接受可选 designProjectId;前端提需表单加项目选择;不强制、不改权限。

| # | 改动 | 文件 | 风险 |
|---|---|---|---|
| 0.1 | schema + input 加 `designProjectId?: UUID` | `routes/requirements.ts:118`, `requirementService.ts:20` | 零 |
| 0.2 | `createRequirement` INSERT 时写 `design_project_id` | `requirementService.ts:199` | 零 |
| 0.3 | 校验: designProjectId 非空时确认项目存在 | `requirementService.ts:173` 新增查询 | 低 |
| 0.4 | 前端提需表单加「所属项目」Select (可选) | `frontend/src/pages/SubmitRequirement.tsx` | 低 |
| 0.5 | `GET /requirements` 加 `?projectId=` 过滤参数 | `routes/requirements.ts:244` | 低 |
| 0.6 | 更新 `check-api.ts` 覆盖 designProjectId 创建 + 过滤 | `scripts/check-api.ts` | 低 |

**验收:** 新需求可挂项目;不挂项目仍可创建;`GET /requirements?projectId=xxx` 返回正确子集。

---

### Phase 1: 孤儿归集 + NOT NULL 约束

**目标:** 历史无项目需求迁移到默认项目;之后 design_project_id 不再可空。
**关键约束:** NOT NULL 不是只约束有效需求,而是整张 requirements 表;因此软删除需求也必须归集。

| # | 改动 | 文件 | 风险 |
|---|---|---|---|
| 1.1 | Migration: 创建"默认项目" | `migrations/031_m4_default_project.sql` | 低 |
| 1.2 | Migration: `UPDATE requirements SET design_project_id = 默认项目 WHERE design_project_id IS NULL`，覆盖有效和软删除行 | 同上 | 中 |
| 1.3 | Migration: 将 requirements → design_projects 外键从 `ON DELETE SET NULL` 改为 `ON DELETE RESTRICT` | 同上 | 中 |
| 1.4 | Migration: `ALTER TABLE requirements ALTER COLUMN design_project_id SET NOT NULL` | 同上 | 中 |
| 1.5 | `createRequirement` 的 designProjectId 从可选改必填;无值时报 400 | `requirementService.ts`, `routes/requirements.ts` | 中 |
| 1.6 | 前端提需表单「所属项目」改为必填 | `SubmitRequirement.tsx` | 低 |
| 1.7 | 修改项目-需求解绑接口: 禁止 `SET design_project_id = NULL`;改为移动到默认项目或要求传入目标项目 | `routes/designProjects.ts` | 中 |
| 1.8 | 前端 `MyRequirements` 按项目分组展示 | `MyRequirements.tsx` | 低 |
| 1.9 | 更新 check-workflow / check-api 适配必填和解绑行为 | scripts | 低 |

**验收:** 全表无 `design_project_id IS NULL`;`requirements.design_project_id IS NOT NULL` 约束生效;提需不选项目报 400;删除/解绑项目不会产生 NULL 需求。

---

### Phase 2: stakeholder 用户映射 + requester 权限扩展为"需求提出者"语义

**目标:** 先建立登录用户与 business_stakeholder 的可选映射,再把权限判定从"user.role === requester && requester_id === userId"扩展为"用户是该需求的提出者(requester_id)或该需求所属项目的业务/产品 stakeholder"。这一步**不删除 requester 角色**,只是扩展判定逻辑,让设计侧也能"代提需求"且业务方享有提出者权限。
**关键约束:** 没有 `linked_user_id` 就无法从登录用户反查 stakeholder;因此用户映射必须是 Phase 2 前置,不能推迟到 Phase 3。

| # | 改动 | 文件 | 风险 |
|---|---|---|---|
| 2.1 | Migration: `business_stakeholders.linked_user_id UUID REFERENCES users(id)` + 唯一/普通索引策略 | `migrations/032_m4_stakeholder_user_link.sql` | 中 |
| 2.2 | 项目 stakeholder 查询返回 linked user 信息,支持后台维护映射 | `routes/designProjects.ts` | 中 |
| 2.3 | 新增 `isRequirementOriginator(req, user, userStakeholderProjectIds)` | `requirementWorkflow.ts` | 中 |
| 2.4 | 实现: `requester_id === userId` OR `linked_user_id = userId` 且用户在 req.design_project_id 的 stakeholder 且 relation_type ∈ ['business_owner', 'product_owner']` | route helper + workflow | 中 |
| 2.5 | 替换 `canWorkOnRequirementDocuments` / `canManageDesignAssignment` / `canDelete` / `canStartClarify` 为新 originator 判定 | `requirementWorkflow.ts` | **高** |
| 2.6 | 详情/日历/删除等访问入口改造: `getRequirementForAccess` 也必须识别 stakeholder originator | `utils/access.ts`, `routes/requirements.ts` | **高** |
| 2.7 | 路由列表查询: `role === 'requester'` 的 WHERE 改为 `requester_id = userId OR 用户 linked stakeholder 所属项目` | `routes/requirements.ts` | 中 |
| 2.8 | capabilities 输出改造: route handler 一次性加载用户 stakeholder 项目列表并传入纯函数 | `routes/requirements.ts`, `requirementService.ts` | **高** |
| 2.9 | 更新 check-workflow / check-api 覆盖新判定(stakeholder 代理权限场景) | scripts | 中 |

**设计决策:**

```typescript
// requirementWorkflow.ts 新增
export type RequirementWorkflowRow = {
  ...
  design_project_id: string;  // Phase 1 后必有值
};

// 新判定函数(纯函数,stakeholder 关系由外部传入避免 async)
export function isRequirementOriginator(
  requirement: RequirementWorkflowRow,
  user: JWTPayload,
  userStakeholderProjectIds: string[]  // 用户作为 business_owner/product_owner 的项目列表
): boolean {
  // 1. 直接是该需求的 requester_id
  if (requirement.requester_id === user.userId) return true;
  // 2. 用户在该需求所属项目中是 business_owner/product_owner
  if (requirement.design_project_id && userStakeholderProjectIds.includes(requirement.design_project_id)) {
    return true;
  }
  return false;
}
```

**为何用传入而非 async 查 DB:** 状态机守卫是纯函数(无副作用),调用方(route handler)提前查一次用户的 stakeholder 关系并传入。保持 workflow 层可单测。

**验收:** requester 自提需求一切行为不变;linked stakeholder 登录后能看到所属项目需求并操作(澄清/验收);stakeholder 不在项目中的需求无权限;详情页、日历、删除、评论、状态流转入口权限一致。

---

### Phase 3: requester → stakeholder 画像解耦

**目标:** 让"提需的业务方"作为 business_stakeholder 数据对象独立存在,不再依赖有 requester 角色的登录账号。

| # | 改动 | 文件 | 风险 |
|---|---|---|---|
| 3.1 | requirements 表新增 `originator_stakeholder_id UUID REFERENCES business_stakeholders(id)` | migration | 低 |
| 3.2 | 创建需求时: 若指定 stakeholderId,写入该列;否则自动查找/创建当前用户对应的 stakeholder 记录 | `requirementService.ts` | 中 |
| 3.3 | 前端提需表单: 增加「代表业务方」选择(从项目 stakeholder 列表选择,默认为自己) | `SubmitRequirement.tsx` | 中 |
| 3.4 | 列表/详情展示: 「需求方」显示 stakeholder.name 而非 user.display_name | `routes/requirements.ts`, frontend | 中 |
| 3.5 | 权限判定使用 `originator_stakeholder_id` 优先表达业务方身份,`requester_id` 保留为创建人/操作人 | `requirementWorkflow.ts`, `utils/access.ts` | 中 |
| 3.6 | 验收: 一个 designer 可代"张三(业务方)"提需求;张三登录后能看到这条需求;需求方画像(stakeholder)独立于登录账号 |

**前置条件:** Phase 2 已完成 `business_stakeholders.linked_user_id` 映射。Phase 3 不再处理用户映射,只处理"业务方画像"成为需求事实字段。

**验收后可选:** 稳定运行一个迭代后评估是否下线 requester 登录角色(降为 stakeholder 专用登录入口)。

---

## 三、数据库迁移汇总

```sql
-- migrations/031_m4_default_project.sql (Phase 1)
-- 1. 创建默认项目
INSERT INTO design_projects (id, name, description, stage, status, created_at, updated_at)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  '默认项目(待归集)',
  '历史需求自动归集',
  'before_design',
  'active',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT (id) DO NOTHING;

-- 2. 孤儿归集: 必须覆盖有效和软删除行,否则 SET NOT NULL 会失败
UPDATE requirements
SET design_project_id = '00000000-0000-0000-0000-000000000001',
    updated_at = CURRENT_TIMESTAMP
WHERE design_project_id IS NULL;

-- 3. 外键语义调整: NOT NULL 不能继续搭配 ON DELETE SET NULL
ALTER TABLE requirements
  DROP CONSTRAINT IF EXISTS requirements_design_project_id_fkey;

ALTER TABLE requirements
  ADD CONSTRAINT requirements_design_project_id_fkey
  FOREIGN KEY (design_project_id) REFERENCES design_projects(id) ON DELETE RESTRICT;

-- 4. NOT NULL 约束
ALTER TABLE requirements ALTER COLUMN design_project_id SET NOT NULL;

-- migrations/032_m4_stakeholder_user_link.sql (Phase 2)
ALTER TABLE business_stakeholders ADD COLUMN linked_user_id UUID REFERENCES users(id);
CREATE INDEX idx_stakeholders_linked_user ON business_stakeholders(linked_user_id);

-- migrations/033_m4_originator_stakeholder.sql (Phase 3)
ALTER TABLE requirements ADD COLUMN originator_stakeholder_id UUID REFERENCES business_stakeholders(id);
CREATE INDEX idx_requirements_originator_stakeholder ON requirements(originator_stakeholder_id);
```

---

## 四、测试策略

| Phase | 测试重点 | 方式 |
|---|---|---|
| 0 | designProjectId 可选创建、projectId 过滤、不传 projectId 行为不变 | check-api.ts 扩展 |
| 1 | 全表无 NULL 行(含软删除);必填报 400;解绑不置空;外键 RESTRICT 生效;列表按项目过滤 | check-api.ts + migration 验证 SQL |
| 2 | requester 自提权限不变;linked stakeholder 代理权限;非 stakeholder 403;详情/access/capabilities 一致 | check-workflow.ts + check-api.ts 大幅扩展 |
| 3 | 代提需求展示 stakeholder 名称;originator_stakeholder_id 事实字段;画像独立性 | check-api.ts + 新 check-stakeholder.ts |

---

## 五、风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| Phase 2 改状态机守卫,影响所有角色的所有操作 | 高 | 新增函数不删旧函数,旧函数标 deprecated;逐个替换+逐个测试 |
| NOT NULL 迁移因软删除行仍为 NULL 失败 | 高 | Phase 1 迁移必须更新所有 NULL 行,不要只更新 active 行 |
| NOT NULL 与 `ON DELETE SET NULL` 外键冲突 | 高 | Phase 1 同步改外键为 `ON DELETE RESTRICT`,项目删除改为归档/禁删 |
| 解绑接口继续 `SET design_project_id = NULL` | 高 | Phase 1 同步改接口: 移动到默认项目或要求目标项目 |
| NOT NULL 迁移在生产环境锁表 | 中 | requirements 表行数可控(MVP 阶段);若行数大,分步做(先回填 → 验证 → 短事务 SET NOT NULL) |
| requester 角色下线后现有账号无法登录 | 高 | Phase 3 不下线角色,仅解耦画像;下线是"稳定后评估",不在本方案范围 |
| 前端提需表单强制选项目,用户不知道选哪个 | 中 | 提供"快速创建项目"按钮或默认"未分类项目" |
| stakeholder 无法从登录用户反查 | 高 | `linked_user_id` 提前到 Phase 2,不放到 Phase 3 |
| stakeholder 查询频繁(每次权限判定多一次 DB 查询) | 低 | 在 route handler 入口一次性加载用户的 stakeholder 关系,传入纯函数;不在循环中查 |
| 只改 capabilities 不改 access util,导致详情页仍 403 | 高 | `utils/access.ts` 纳入 Phase 2 核心范围,所有入口统一 originator 判定 |

---

## 六、实施顺序与依赖

```
Phase 0 (零风险铺垫,可立即做)
   ↓ 验收通过
Phase 1 (数据迁移 + 外键/解绑闭环,需 DBA 确认 + 前端配合)
   ↓ 验收通过,所有需求有项目归属
Phase 2 (linked_user_id + 权限重构,最高风险,单独排期 1-2 周)
   ↓ 验收通过,stakeholder 代理权限生效
Phase 3 (originator_stakeholder_id 画像解耦,可选,依赖 Phase 2 稳定后)
```

Phase 0→1 可连续做(约 2-3 天);Phase 2 需要完整的回归测试(约 1 周);Phase 3 是可选收尾。

---

## 七、与其他模块的交互

- **M2 来源追踪:** Phase 1 后 `requirement.design_project_id` 必有值 → 所有 best-effort 溯源函数的 `projectId` 不再为 null,来源可按项目聚合。
- **M3 人审 Inbox:** reviewInboxService 的 projectId 过滤更精准(当前部分候选 projectId 为 null)。
- **会议 Copilot:** 会议已关联 design_project;Phase 1 后需求也关联,会议→需求→项目三者打通。
- **项目工作台:** `GET /design-projects/:id` 详情已能查关联需求;Phase 1 后数据完整。
