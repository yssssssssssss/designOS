import React, { useState, useRef, useEffect } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import { Card, Input, Button, List, Avatar, message } from 'antd';
import { SendOutlined, RobotOutlined, UserOutlined, PlusOutlined } from '@ant-design/icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import api from '../utils/api';

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at: string;
}

const AIChat: React.FC = () => {
  const { requirementId } = useParams<{ requirementId?: string }>();
  const [searchParams] = useSearchParams();
  const [input, setInput] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [awaitingResponseSessionId, setAwaitingResponseSessionId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const hasInitializedScrollRef = useRef(false);
  const queryClient = useQueryClient();
  const isAwaitingCurrentReply = awaitingResponseSessionId === sessionId;

  const { data: sessions } = useQuery({
    queryKey: ['chat-sessions', requirementId, 'clarification'],
    queryFn: async () => {
      const res = await api.get('/chat/sessions', {
        params: { requirementId, type: 'clarification' },
      });
      return res.data.data;
    },
    enabled: !!requirementId,
  });

  const createSessionMutation = useMutation({
    mutationFn: (data: any) => api.post('/chat/sessions', data),
    onSuccess: (res) => { setSessionId(res.data.data.id); queryClient.invalidateQueries({ queryKey: ['chat-sessions'] }); },
  });

  const sendMessageMutation = useMutation({
    mutationFn: ({ targetSessionId, content }: { targetSessionId: string; content: string }) =>
      api.post(`/chat/sessions/${targetSessionId}/messages`, { content }),
    onMutate: ({ targetSessionId }) => {
      setAwaitingResponseSessionId(targetSessionId);
      queryClient.invalidateQueries({ queryKey: ['chat-messages', targetSessionId] });
    },
    onSuccess: (_res, { targetSessionId }) => {
      queryClient.invalidateQueries({ queryKey: ['chat-messages', targetSessionId] });
      queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
    },
    onSettled: (_data, _error, variables) => {
      if (!variables) return;
      setAwaitingResponseSessionId((current) =>
        current === variables.targetSessionId ? null : current
      );
    },
    onError: () => { message.error('发送失败，请重试'); },
  });

  const { data: messages, isLoading: isMessagesLoading } = useQuery({
    queryKey: ['chat-messages', sessionId],
    queryFn: async () => { if (!sessionId) return []; const res = await api.get(`/chat/sessions/${sessionId}/messages`); return res.data.data; },
    enabled: !!sessionId,
    refetchInterval: isAwaitingCurrentReply ? 3000 : false,
  });

  useEffect(() => {
    hasInitializedScrollRef.current = false;
  }, [sessionId]);

  useEffect(() => {
    if (isMessagesLoading) return;
    const isInitialScroll = !hasInitializedScrollRef.current;
    hasInitializedScrollRef.current = true;
    messagesEndRef.current?.scrollIntoView({ behavior: isInitialScroll ? 'auto' : 'smooth' });
  }, [messages, isMessagesLoading]);
  useEffect(() => { const s = searchParams.get('session'); if (s) setSessionId(s); }, [searchParams]);

  const handleSend = () => {
    const content = input.trim();
    if (!content) return;
    if (!sessionId) { message.warning('请先选择或创建一个会话'); return; }
    sendMessageMutation.mutate({ targetSessionId: sessionId, content });
    setInput('');
  };

  const handleCreateSession = () => {
    if (!requirementId) return;
    createSessionMutation.mutate({
      requirementId,
      sessionType: 'clarification',
      title: '补充澄清',
    });
  };

  if (!requirementId) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="flex h-[calc(100vh-144px)] min-h-[560px] flex-col gap-3 animate-fade-in">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-semibold text-[var(--color-text)]">需求澄清</h2>
          <p className="mt-0.5 text-[13px] text-[var(--color-text-secondary)]">
            围绕当前需求补充目标、用户、场景和约束
          </p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row">
        {/* Sidebar */}
        <Card className="w-full md:w-60 flex-shrink-0 !rounded-2xl !border-[var(--color-border)] !shadow-card !bg-[var(--color-surface)]" bodyStyle={{ padding: 12 }}>
          <Button type="dashed" block icon={<PlusOutlined />}
            className="btn-ghost !mb-3 !h-9 !w-full !justify-center !text-[13px]"
            onClick={handleCreateSession} loading={createSessionMutation.isPending}>发起补充澄清</Button>
          <List size="small" className="max-h-40 md:max-h-none overflow-y-auto" dataSource={sessions || []}
            renderItem={(session: any) => (
              <List.Item className={`!rounded-lg !px-2.5 !py-2 cursor-pointer !border-0 ${
                sessionId === session.id ? '!bg-[var(--color-action)]' : 'hover:!bg-[var(--color-surface-muted)]'
              }`} onClick={() => setSessionId(session.id)}>
                <div className="min-w-0">
                  <div className={`font-medium text-[13px] truncate ${sessionId === session.id ? 'text-white' : 'text-[var(--color-text)]'}`}>
                    {session.title || '补充澄清'}
                  </div>
                  <div className={`text-[11px] ${sessionId === session.id ? 'text-white/65' : 'text-[var(--color-text-tertiary)]'}`}>
                    需求澄清
                  </div>
                </div>
              </List.Item>
            )}
          />
        </Card>

        {/* Chat Area */}
        <Card className="flex-1 flex flex-col !rounded-2xl !border-[var(--color-border)] !shadow-card !bg-[var(--color-surface)] min-w-0" bodyStyle={{ padding: 0, display: 'flex', flexDirection: 'column', height: '100%' }}>
        {!sessionId ? (
          <div className="flex-1 flex items-center justify-center text-[var(--color-text-tertiary)]">
            <div className="text-center">
              <RobotOutlined className="text-4xl text-[var(--color-text)] opacity-10 mb-3" />
              <p className="text-[13px]">选择一个澄清会话，或发起补充澄清</p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {isMessagesLoading && (
                <div className="flex items-center justify-center h-full text-[var(--color-text-tertiary)]">
                  <div className="text-center">
                    <div className="w-6 h-6 rounded-full border-2 border-[var(--color-text)] border-t-transparent animate-spin mx-auto mb-3" />
                    <p className="text-[13px]">正在加载问答…</p>
                  </div>
                </div>
              )}
              {!isMessagesLoading && messages?.length === 0 && (
                <div className="flex items-center justify-center h-full text-[var(--color-text-tertiary)]">
                  <div className="text-center">
                    <RobotOutlined className="text-3xl text-[var(--color-text)] opacity-10 mb-2" />
                    <p className="text-[13px]">暂未产生澄清记录，请发送一句需求补充开始对话</p>
                  </div>
                </div>
              )}
              {messages?.map((msg: Message) => (
                <div key={msg.id} className={`flex gap-2.5 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                  <Avatar icon={msg.role === 'user' ? <UserOutlined /> : <RobotOutlined />}
                    className={`flex-shrink-0 ${msg.role === 'assistant' ? '!bg-[var(--color-accent-muted)] !text-[var(--color-accent)]' : '!bg-[var(--color-surface-muted)] !text-[var(--color-text-secondary)]'}`}
                    size={32} style={{ fontSize: 13 }} />
                  <div className={`max-w-[min(75%,720px)] break-words px-4 py-3 rounded-2xl text-[13px] leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[var(--color-action)] text-[var(--color-action-contrast)] rounded-tr-sm'
                      : 'bg-[var(--color-surface-muted)] text-[var(--color-text)] rounded-tl-sm'
                  }`}>
                    {msg.role === 'assistant' ? (
                      <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown></div>
                    ) : (
                      <div>{msg.content}</div>
                    )}
                  </div>
                </div>
              ))}
              {isAwaitingCurrentReply && (
                <div className="flex gap-2.5">
                  <Avatar icon={<RobotOutlined />} className="!bg-[var(--color-accent-muted)] !text-[var(--color-accent)]" size={32} />
                  <div className="bg-[var(--color-surface-muted)] rounded-2xl rounded-tl-sm px-4 py-3">
                    <div className="flex gap-1">
                      <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-text-tertiary)] animate-bounce" style={{ animationDelay: '0ms' }} />
                      <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-text-tertiary)] animate-bounce" style={{ animationDelay: '150ms' }} />
                      <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-text-tertiary)] animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-3 border-t border-[var(--color-border)]">
              <div className="composer-shell flex gap-2 px-3 py-2">
                <Input.TextArea value={input} onChange={(e) => setInput(e.target.value)}
                  placeholder="输入消息…" autoSize={{ minRows: 1, maxRows: 4 }} bordered={false}
                  className="!bg-transparent !text-[13px]"
                  onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); handleSend(); } }} />
                <Button type="primary" shape="circle" icon={<SendOutlined />} onClick={handleSend}
                  loading={sendMessageMutation.isPending}
                  className="!w-8 !h-8 !flex !items-center !justify-center !bg-[var(--color-action)] !border-0 hover:!bg-[var(--color-action-hover)] flex-shrink-0" />
              </div>
            </div>
          </>
        )}
        </Card>
      </div>
    </div>
  );
};

export default AIChat;
