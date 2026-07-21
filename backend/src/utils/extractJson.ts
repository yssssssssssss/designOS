/**
 * 从 LLM 文本输出中抠出 JSON 对象串。合并 meetings/memory 两处既有实现的语义:
 * 优先剥 ```json``` 代码块,其次整体即对象,再退化为首尾花括号切片,最后抛错。
 * structuredCompletion 依赖它;现有两处私有拷贝暂不动(避免功能开发中顺带重构)。
 */
export function extractJsonObject(content: string): string {
  const trimmed = content.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed;
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  throw new Error('No JSON object found in LLM output');
}
