import React, { useState, useRef, useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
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
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();

  const { data: sessions } = useQuery({
    queryKey: ['chat-sessions'],
    queryFn: async () => { const res = await api.get('/chat/sessions'); return res.data.data; },
  });

  const { data: messages, isLoading: isMessagesLoading } = useQuery({
    queryKey: ['chat-messages', sessionId],
    queryFn: async () => { if (!sessionId) return []; const res = await api.get(`/chat/sessions/${sessionId}/messages`); return res.data.data; },
    enabled: !!sessionId,
    refetchInterval: 3000,
  });

  const createSessionMutation = useMutation({
    mutationFn: (data: any) => api.post('/chat/sessions', data),
    onSuccess: (res) => { setSessionId(res.data.data.id); queryClient.invalidateQueries({ queryKey: ['chat-sessions'] }); },
  });

  const sendMessageMutation = useMutation({
    mutationFn: (content: string) => api.post(`/chat/sessions/${sessionId}/messages`, { content }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['chat-messages', sessionId] }); },
    onError: () => { message.error('发送失败，请重试'); },
  });

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);
  useEffect(() => { const s = searchParams.get('session'); if (s) setSessionId(s); }, [searchParams]);

  const handleSend = () => {
    if (!input.trim()) return;
    if (!sessionId) { message.warning('请先选择或创建一个会话'); return; }
    sendMessageMutation.mutate(input);
    setInput('');
  };

  const handleCreateSession = (type: string) => {
    createSessionMutation.mutate({ requirementId, sessionType: type, title: type === 'clarification' ? '需求澄清' : type === 'design_review' ? '设计审核' : '一般对话' });
  };

  return (
    <div className="flex gap-3 h-[calc(100vh-144px)] animate-fade-in">
      {/* Sidebar */}
      <Card className="w-56 flex-shrink-0 !rounded-2xl !border-[rgba(0,0,0,0.04)] !shadow-card !bg-white" bodyStyle={{ padding: 12 }}>
        <Button type="dashed" block icon={<PlusOutlined />}
          className="!rounded-xl !mb-3 !h-9 !border-[#4c1d95]/25 !text-[#4c1d95] !text-[13px] !font-medium hover:!border-[#4c1d95] hover:!bg-[#4c1d95]/5"
          onClick={() => handleCreateSession('clarification')} loading={createSessionMutation.isPending}>新建澄清会话</Button>
        <List size="small" dataSource={sessions || []}
          renderItem={(session: any) => (
            <List.Item className={`!rounded-lg !px-2.5 !py-2 cursor-pointer transition-all duration-200 !border-0 ${
              sessionId === session.id ? '!bg-[#4c1d95]/8' : 'hover:!bg-[#f5f5f7]'
            }`} onClick={() => setSessionId(session.id)}>
              <div className="min-w-0">
                <div className={`font-medium text-[13px] truncate ${sessionId === session.id ? 'text-[#4c1d95]' : 'text-[#1d1d1f]'}`}>
                  {session.title || '未命名会话'}
                </div>
                <div className="text-[11px] text-[#aeaeb2]">
                  {session.session_type === 'clarification' ? '需求澄清' : session.session_type === 'design_review' ? '设计审核' : '一般对话'}
                </div>
              </div>
            </List.Item>
          )}
        />
      </Card>

      {/* Chat Area */}
      <Card className="flex-1 flex flex-col !rounded-2xl !border-[rgba(0,0,0,0.04)] !shadow-card !bg-white" bodyStyle={{ padding: 0, display: 'flex', flexDirection: 'column', height: '100%' }}>
        {!sessionId ? (
          <div className="flex-1 flex items-center justify-center text-[#aeaeb2]">
            <div className="text-center">
              <RobotOutlined className="text-4xl text-[#1d1d1f]/8 mb-3" />
              <p className="text-[13px]">请从左侧选择一个会话或创建新会话</p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {isMessagesLoading && (
                <div className="flex items-center justify-center h-full text-[#aeaeb2]">
                  <div className="text-center">
                    <div className="w-6 h-6 rounded-full border-2 border-[#4c1d95] border-t-transparent animate-spin mx-auto mb-3" />
                    <p className="text-[13px]">正在加载问答...</p>
                  </div>
                </div>
              )}
              {!isMessagesLoading && messages?.length === 0 && (
                <div className="flex items-center justify-center h-full text-[#aeaeb2]">
                  <div className="text-center">
                    <RobotOutlined className="text-3xl text-[#1d1d1f]/8 mb-2" />
                    <p className="text-[13px]">暂未生成问题，请发送一句需求补充开始对话</p>
                  </div>
                </div>
              )}
              {messages?.map((msg: Message) => (
                <div key={msg.id} className={`flex gap-2.5 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                  <Avatar icon={msg.role === 'user' ? <UserOutlined /> : <RobotOutlined />}
                    className={`flex-shrink-0 ${msg.role === 'assistant' ? '!bg-[#4c1d95] !text-white' : '!bg-[#f5f5f7] !text-[#6e6e73]'}`}
                    size={32} style={{ fontSize: 13 }} />
                  <div className={`max-w-[75%] px-4 py-3 rounded-2xl text-[13px] leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#1d1d1f] text-white rounded-tr-sm'
                      : 'bg-[#f5f5f7] text-[#1d1d1f] rounded-tl-sm'
                  }`}>
                    {msg.role === 'assistant' ? (
                      <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown></div>
                    ) : (
                      <div>{msg.content}</div>
                    )}
                  </div>
                </div>
              ))}
              {sendMessageMutation.isPending && (
                <div className="flex gap-2.5">
                  <Avatar icon={<RobotOutlined />} className="!bg-[#4c1d95] !text-white" size={32} />
                  <div className="bg-[#f5f5f7] rounded-2xl rounded-tl-sm px-4 py-3">
                    <div className="flex gap-1">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#4c1d95] animate-bounce" style={{ animationDelay: '0ms' }} />
                      <div className="w-1.5 h-1.5 rounded-full bg-[#4c1d95] animate-bounce" style={{ animationDelay: '150ms' }} />
                      <div className="w-1.5 h-1.5 rounded-full bg-[#4c1d95] animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="p-3 border-t border-[rgba(0,0,0,0.04)]">
              <div className="flex gap-2 bg-[#f5f5f7] rounded-xl px-3 py-1.5 border border-transparent focus-within:border-[#4c1d95]/25 focus-within:shadow-[0_0_0_3px_rgba(76,29,149,0.05)] transition-all">
                <Input.TextArea value={input} onChange={(e) => setInput(e.target.value)}
                  placeholder="输入消息..." autoSize={{ minRows: 1, maxRows: 4 }} bordered={false}
                  className="!bg-transparent !text-[13px]"
                  onPressEnter={(e) => { if (!e.shiftKey) { e.preventDefault(); handleSend(); } }} />
                <Button type="primary" shape="circle" icon={<SendOutlined />} onClick={handleSend}
                  loading={sendMessageMutation.isPending}
                  className="!w-8 !h-8 !flex !items-center !justify-center !bg-[#1d1d1f] !border-0 hover:!bg-[#333336] flex-shrink-0" />
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
};

export default AIChat;
