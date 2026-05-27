import React, { useState, useRef, useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Card, Input, Button, List, Avatar, message } from 'antd';
import { SendOutlined, RobotOutlined, UserOutlined } from '@ant-design/icons';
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

  // 从URL参数自动选中会话（如从"开始AI澄清"跳转过来）
  useEffect(() => {
    const sessionFromUrl = searchParams.get('session');
    if (sessionFromUrl) {
      setSessionId(sessionFromUrl);
    }
  }, [searchParams]);

  const { data: sessions } = useQuery({
    queryKey: ['chat-sessions'],
    queryFn: async () => {
      const res = await api.get('/chat/sessions');
      return res.data.data;
    },
  });

  const { data: messages } = useQuery({
    queryKey: ['chat-messages', sessionId],
    queryFn: async () => {
      if (!sessionId) return [];
      const res = await api.get(`/chat/sessions/${sessionId}/messages`);
      return res.data.data;
    },
    enabled: !!sessionId,
    refetchInterval: 3000,
  });

  const createSessionMutation = useMutation({
    mutationFn: (data: any) => api.post('/chat/sessions', data),
    onSuccess: (res) => {
      setSessionId(res.data.data.id);
      queryClient.invalidateQueries({ queryKey: ['chat-sessions'] });
    },
  });

  const sendMessageMutation = useMutation({
    mutationFn: (content: string) => api.post(`/chat/sessions/${sessionId}/messages`, { content }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['chat-messages', sessionId] });
    },
    onError: () => {
      message.error('发送失败，请重试');
    },
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = () => {
    if (!input.trim()) return;
    if (!sessionId) {
      message.warning('请先选择或创建一个会话');
      return;
    }
    sendMessageMutation.mutate(input);
    setInput('');
  };

  const handleCreateSession = (type: string) => {
    createSessionMutation.mutate({
      requirementId,
      sessionType: type,
      title: type === 'clarification' ? '需求澄清' : type === 'design_review' ? '设计审核' : '一般对话',
    });
  };

  return (
    <div className="flex gap-4 h-[calc(100vh-180px)]">
      <Card className="w-64 flex-shrink-0" title="会话列表">
        <Button
          type="dashed"
          block
          className="mb-4"
          onClick={() => handleCreateSession('clarification')}
          loading={createSessionMutation.isPending}
        >
          + 新建澄清会话
        </Button>
        <List
          size="small"
          dataSource={sessions || []}
          renderItem={(session: any) => (
            <List.Item
              className={`cursor-pointer hover:bg-gray-50 ${sessionId === session.id ? 'bg-blue-50' : ''}`}
              onClick={() => setSessionId(session.id)}
            >
              <div>
                <div className="font-medium">{session.title || '未命名会话'}</div>
                <div className="text-xs text-gray-400">
                  {session.session_type === 'clarification' ? '需求澄清' : session.session_type === 'design_review' ? '设计审核' : '一般对话'}
                </div>
              </div>
            </List.Item>
          )}
        />
      </Card>

      <Card className="flex-1 flex flex-col" title="AI对话">
        {!sessionId ? (
          <div className="flex-1 flex items-center justify-center text-gray-400">
            请从左侧选择一个会话或创建新会话
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto space-y-4 mb-4">
              {messages?.map((msg: Message) => (
                <div key={msg.id} className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                  <Avatar
                    icon={msg.role === 'user' ? <UserOutlined /> : <RobotOutlined />}
                    className={msg.role === 'assistant' ? 'bg-blue-500' : 'bg-green-500'}
                  />
                  <div className={`max-w-[70%] p-3 rounded-lg ${
                    msg.role === 'user' ? 'bg-green-100' : 'bg-gray-100'
                  }`}>
                    {msg.role === 'assistant' ? (
                      <div className="markdown-body">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    ) : (
                      <div>{msg.content}</div>
                    )}
                  </div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            <div className="flex gap-2">
              <Input.TextArea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="输入消息..."
                autoSize={{ minRows: 1, maxRows: 4 }}
                onPressEnter={(e) => {
                  if (!e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
              />
              <Button
                type="primary"
                icon={<SendOutlined />}
                onClick={handleSend}
                loading={sendMessageMutation.isPending}
              />
            </div>
          </>
        )}
      </Card>
    </div>
  );
};

export default AIChat;
