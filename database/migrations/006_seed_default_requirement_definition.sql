-- Seed the existing checklist file as the first reusable requirement definition.

INSERT INTO requirement_definitions (
  name,
  description,
  content,
  checklist_items,
  source_file_name,
  status
)
SELECT
  '设计需求澄清检查清单',
  '项目内置的电商设计需求澄清内容，来自 clarify-design-req/references/checklist.md。',
  $definition$# 设计需求澄清检查清单

本清单用于评估电商设计需求的完整度。AI 澄清环节将逐条对照，未满足项需要用户补充。

## 清单项

### 1. 一句话需求（one_liner）
- **说明**：用一句话概括需求，包含明确动作 + 对象 + 范围
- **示例**："为618大促会场设计3个核心楼层组件，提升用户停留时长"
- **必需**：是

### 2. 业务目标（business_goal）
- **说明**：本次设计的商业目标是什么，需附带可量化指标
- **示例**："拉新 - 新客转化率提升15%" / "转化 - 会场GMV环比提升20%"
- **必需**：是

### 3. 目标用户（target_user）
- **说明**：描述目标用户的身份和关键属性
- **示例**："25-35岁一二线城市女性，年均消费5000+，对促销活动敏感"
- **必需**：是

### 4. 核心场景（core_scenario）
- **说明**：用户从哪个入口进入，当时的诉求是什么
- **示例**："用户收到 push 通知进入会场，诉求是快速找到心仪商品的优惠信息"
- **必需**：是

### 5. 核心页面（core_pages）
- **说明**：需要设计的页面清单及各页面的主次关系
- **示例**："主会场（主）→ 品类分会场（次）→ 商品详情页（承接）"
- **必需**：是

### 6. 成功指标（success_metric）
- **说明**：1-3个可量化的指标及目标值
- **示例**："页面停留时长提升20%、点击率提升10%、转化率提升5%"
- **必需**：是

### 7. 约束条件（constraints）
- **说明**：必须复用的组件、品牌禁区、A/B测试约束、时间约束等
- **示例**："必须复用现有商品卡组件；品牌色不允许修改；需在5月20日前上线"
- **必需**：否（但强烈建议填写）

### 8. 风险点（risks）
- **说明**：至少识别1个具体风险
- **示例**："大促期间流量激增可能导致首屏加载超时，需准备降级方案"
- **必需**：否（但强烈建议填写）

### 9. 周期与类型（cycle_type）
- **说明**：项目是短期/长期，是否涉及A/B测试
- **示例**："短期项目（2周），上线后需进行A/B测试验证效果"
- **必需**：否

### 10. 待澄清问题（open_questions）
- **说明**：用户主动暴露的、尚未确定的不确定点
- **示例**："尚未确定是否支持跨境商品展示；动效方案需技术评估"
- **必需**：否
$definition$,
  $items$[
    {
      "id": "one_liner",
      "name": "一句话需求",
      "description": "用一句话概括需求，包含明确动作 + 对象 + 范围",
      "example": "\"为618大促会场设计3个核心楼层组件，提升用户停留时长\"",
      "required": true
    },
    {
      "id": "business_goal",
      "name": "业务目标",
      "description": "本次设计的商业目标是什么，需附带可量化指标",
      "example": "\"拉新 - 新客转化率提升15%\" / \"转化 - 会场GMV环比提升20%\"",
      "required": true
    },
    {
      "id": "target_user",
      "name": "目标用户",
      "description": "描述目标用户的身份和关键属性",
      "example": "\"25-35岁一二线城市女性，年均消费5000+，对促销活动敏感\"",
      "required": true
    },
    {
      "id": "core_scenario",
      "name": "核心场景",
      "description": "用户从哪个入口进入，当时的诉求是什么",
      "example": "\"用户收到 push 通知进入会场，诉求是快速找到心仪商品的优惠信息\"",
      "required": true
    },
    {
      "id": "core_pages",
      "name": "核心页面",
      "description": "需要设计的页面清单及各页面的主次关系",
      "example": "\"主会场（主）→ 品类分会场（次）→ 商品详情页（承接）\"",
      "required": true
    },
    {
      "id": "success_metric",
      "name": "成功指标",
      "description": "1-3个可量化的指标及目标值",
      "example": "\"页面停留时长提升20%、点击率提升10%、转化率提升5%\"",
      "required": true
    },
    {
      "id": "constraints",
      "name": "约束条件",
      "description": "必须复用的组件、品牌禁区、A/B测试约束、时间约束等",
      "example": "\"必须复用现有商品卡组件；品牌色不允许修改；需在5月20日前上线\"",
      "required": false
    },
    {
      "id": "risks",
      "name": "风险点",
      "description": "至少识别1个具体风险",
      "example": "\"大促期间流量激增可能导致首屏加载超时，需准备降级方案\"",
      "required": false
    },
    {
      "id": "cycle_type",
      "name": "周期与类型",
      "description": "项目是短期/长期，是否涉及A/B测试",
      "example": "\"短期项目（2周），上线后需进行A/B测试验证效果\"",
      "required": false
    },
    {
      "id": "open_questions",
      "name": "待澄清问题",
      "description": "用户主动暴露的、尚未确定的不确定点",
      "example": "\"尚未确定是否支持跨境商品展示；动效方案需技术评估\"",
      "required": false
    }
  ]$items$::jsonb,
  'clarify-design-req/references/checklist.md',
  'active'
WHERE NOT EXISTS (
  SELECT 1
  FROM requirement_definitions
  WHERE name = '设计需求澄清检查清单'
    AND source_file_name = 'clarify-design-req/references/checklist.md'
);
