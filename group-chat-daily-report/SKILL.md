---
name: group-chat-daily-report
description: >
  群聊日报自动生成工具。支持定时总结指定群聊当日的聊天内容，
  生成格式化的 Markdown 日报，并自动上传到京东云OSS获取共享链接。
  当用户需要：自动汇总群聊内容、生成群聊日报、定时发送群聊总结、
  群消息归档到云存储、获取群聊分享链接时，优先使用本技能。
  触发词：群聊日报、自动总结群聊、群消息汇总、群聊定时归档、上传群聊记录。
---

# 群聊日报自动生成技能

## 功能概述

本技能实现以下自动化流程：

1. **指定群聊** → 2. **时间段消息总结** → 3. **Markdown 格式化** → 4. **上传京东云OSS** → 5. **返回分享链接**

## 使用前提

- 用户必须先将我（小龙人）邀请加入目标群聊
- 用户需提供群聊名称（用于搜索确认 groupId）
- 用户需确认是否需要定时执行（cron）

## 核心流程

### Step 1: 确认群聊信息

调用 `joyme_joychat` → `action=search_group` 搜索群聊。

- 唯一匹配：直接使用返回的 `id` 作为 `groupId`
- 多条匹配：展示列表让用户选择（显示 name + id）
- 无结果：提示用户确认群名是否正确

**禁止**：直接猜测或构造 groupId。

### Step 2: 总结群聊消息

调用 `joyme_joychat` → `action=message_summary`。

**参数：**

| 参数 | 类型 | 必填 | 值 |
|------|------|------|----|
| action | string | 是 | `message_summary` |
| groupId | string | 是 | 搜索确认后的群ID |
| startTime | string | 否 | 时间范围起点，如 `2026-06-04 00:00:00` |
| endTime | string | 否 | 时间范围终点，如 `2026-06-04 23:59:59` |
| unread | boolean | 否 | `false`（日报总结全部消息） |

**时间计算规则：**
- "今天" = 当天 00:00:00 至当前时间
- "昨天" = 昨天 00:00:00 至昨天 23:59:59
- 其他时间词见 `references/time-rules.md`

**限制**：`message_summary` 仅支持最近3天的消息。

### Step 3: 生成 Markdown 日报文件

将总结结果写入本地文件：

**文件路径规则：**
```
/Users/heyunshen/.joyclaw/workspace/summary/
└── 群聊日报_<群名称>_YYYY-MM-DD.md
```

**内容模板：** 见 `references/templates.md`

使用 `write` 工具写入文件。

### Step 4: 上传至京东云OSS

调用 `file_upload` 工具上传本地文件。

- filePath: 步骤3生成的绝对路径
- 返回结果包含可分享的 URL 链接

### Step 5: 通知用户

将京东云OSS返回的分享链接发送给用户，格式：

```
📋 <群名称> 日报（YYYY-MM-DD）已生成

🔗 分享链接：<京东云URL>

📄 备份路径：<本地绝对路径>
```

## 定时任务配置

如果用户要求定时自动执行（如每晚12点）：

**Cron 表达式：** `0 0 * * *`（每天 00:00 执行）

**cron 触发时给 AI 的指令：**
```
请为群"<群名>"生成昨日日报并上传京东云OSS：
1. 确认群信息并获取 groupId
2. 调用 message_summary 总结昨日消息
3. 按模板生成 Markdown 文件
4. 使用 file_upload 上传至京东云
5. 将分享链接发送给我
```

## 文件结构

```
group-chat-daily-report/
├── SKILL.md
└── references/
    ├── setup-guide.md    — 完整部署与配置指南
    ├── templates.md      — Markdown 日报模板与示例
    └── time-rules.md     — 时间范围计算速查表
```

## 边界与限制

- 仅支持总结最近3天的消息
- 密聊群不支持操作
- 上传京东云需要 JmeChat 认证（由系统自动处理）
- 必须先加入群聊才能获取消息
- 群聊邀请必须由群成员发起（我无法主动加入）
