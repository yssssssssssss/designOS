# DesignOS Oxygen 接入验证说明

## 当前接入范围

本次完成 Phase 0 + Phase 1：

- 后端新增 Oxygen Connector。
- 支持探测本机 Oxygen 子能力：
  - `oxygen-metasearch`
  - `o2-kb`
  - `oxygen-comment`
  - `oxygen-cli` / `o2`
- 新增 Connector API：
  - `GET /api/connectors/oxygen/status`
  - `POST /api/connectors/oxygen/metasearch/search`
- 新增项目工具命令：
  - `$oxygen.search`
  - `$oxygen`
  - `$product.search`
  - `$competitor.search`
  - `$商品搜索`
  - `$竞品搜索`
- 项目页输入框工具栏新增“商品搜索”入口。
- Oxygen 查询结果会写入 `tool_runs`。
- 搜索结果会生成 `tool_memory_candidates` 候选记忆，用户确认后才进入项目记忆。

## 本地状态验证

```bash
cd backend
npx ts-node -e "import { getOxygenStatus } from './src/services/oxygenConnector'; getOxygenStatus().then((s)=>console.log(JSON.stringify({ ready:s.ready, metasearchAvailable:s.metasearchAvailable, knowledgeBaseAvailable:s.knowledgeBaseAvailable, commentAvailable:s.commentAvailable, o2Available:s.o2Available, installedConnectors:s.installedConnectors }, null, 2)))"
```

期望输出类似：

```json
{
  "ready": true,
  "metasearchAvailable": true,
  "knowledgeBaseAvailable": true,
  "commentAvailable": true,
  "o2Available": false,
  "installedConnectors": [
    "oxygen-metasearch",
    "o2-kb",
    "oxygen-comment"
  ]
}
```

## 页面验证

1. 启动项目。
2. 进入 `/projects`。
3. 选择或新建一个项目。
4. 在项目 AI 作战室底部工具栏点击“商品搜索”。
5. 输入关键词，例如：

```text
$oxygen.search 儿童学习桌
```

6. 点击发送。
7. 预期：
   - 页面出现工具运行反馈。
   - 右侧“工具运行”计数增加。
   - 点击工具运行详情可以看到 Oxygen 查询结果。
   - 记忆管理中可以看到来自工具结果的候选记忆。

## 注意

- 当前不新增左侧 Oxygen 一级入口。
- 当前只读调用 Oxygen，不向 Oxygen 或内部系统写入数据。
- 完整 `o2` 主入口当前未检测到，后续再做完整 Oxygen 能力市场接入。
