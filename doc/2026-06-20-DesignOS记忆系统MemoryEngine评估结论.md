# DesignOS 记忆系统 MemoryEngine 评估结论

> 日期：2026-06-20

## 结论

当前阶段不引入 Mem0、Zep 或 LangGraph memory 作为事实源。DesignOS 数据库继续作为唯一事实源，外部 memory engine 后续只能作为检索、摘要、聚类、冲突检测等智能增强 adapter。

## 统一候选表

暂不新增统一 `memory_candidates` 表。

原因：

- 当前已有 `tool_memory_candidates` 和 `meeting_memory_update_candidates`，生命周期清晰。
- 统一候选中心已经通过 `/api/design-projects/:id/memories` 聚合 DTO 实现，能满足管理页治理。
- 现在迁移会引入批量数据搬迁、来源回填和回滚复杂度，收益不足。

后续触发条件：

- 对话、文档、团队候选都需要同一套编辑、确认、忽略、权限和审计逻辑。
- 候选来源超过 4 类，聚合 SQL 明显失控。
- 需要跨来源批量合并、去重、冲突检测。

迁移原则：

- 新表先双写，再灰度读新表。
- 保留旧表只读窗口。
- 验证候选数量、状态、来源链接一致后再切换。
- 回滚时停止新表读写，回到旧表聚合 API。

## 外部 Memory Engine

暂不接入外部服务。

原因：

- 项目规则要求 AI 输出和长期记忆必须用户确认，外部系统不能绕过治理。
- 当前最缺的是确认、追溯、引用日志、团队候选和复盘闭环，不是更复杂的向量系统。
- 引入外部服务会增加部署、权限、数据同步和隐私风险。

当前实现：

- `MemoryEngine` 接口已定义。
- 第一版 `PostgreSQLMemoryEngine` 已实现。
- 检索使用 PostgreSQL 关键词匹配、类型重要性和时间新鲜度排序。
- `memory_embeddings` 表已预留，不强依赖 pgvector。
- AI 对话、工具运行、会议总结通过统一入口检索并写入引用日志。

后续可接入方向：

- Mem0：可作为个人偏好聚类和长期偏好摘要增强。
- Zep：可作为会话时间线和对话摘要增强。
- LangGraph memory：可作为 agent 工作流状态记忆增强。

边界：

- 外部 adapter 只能返回建议、召回结果或候选。
- 正式记忆仍必须落入 DesignOS 的 `user_memories`、`project_memories`、`team_memories`。
- 写入正式记忆仍必须经过 DesignOS 用户确认和审计事件。
