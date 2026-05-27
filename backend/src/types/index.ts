// 用户角色
export type UserRole = 'admin' | 'requester' | 'designer' | 'design_leader';

// 需求状态
export type RequirementStatus =
  | 'draft'
  | 'clarifying'
  | 'clarified'
  | 'pending_review'
  | 'review_rejected'
  | 'full_doc_ready'
  | 'designing'
  | 'design_review'
  | 'design_rejected'
  | 'pending_acceptance'
  | 'completed'
  | 'cancelled';

// 变更类型
export type ChangeType = 'scope' | 'design' | 'deadline' | 'priority' | 'other';

// 聊天会话类型
export type ChatSessionType = 'clarification' | 'design_review' | 'general';

// 用户
export interface User {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  tags: string[];
  avatarUrl?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// 需求
export interface Requirement {
  id: string;
  title: string;
  description?: string;
  status: RequirementStatus;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  requesterId: string;
  designLeaderId?: string;
  designerId?: string;
  clarificationData: Record<string, any>;
  analysisDocument: Record<string, any>;
  fullCycleDocument: Record<string, any>;
  designPreviewUrl?: string;
  designLink?: string;
  createdAt: Date;
  updatedAt: Date;
  deadline?: Date;
  completedAt?: Date;
}

// 需求变更
export interface RequirementChange {
  id: string;
  requirementId: string;
  changeType: ChangeType;
  title: string;
  description: string;
  proposedBy: string;
  status: 'pending' | 'approved' | 'rejected';
  mergedAt?: Date;
  createdAt: Date;
}

// 聊天会话
export interface ChatSession {
  id: string;
  requirementId?: string;
  userId: string;
  sessionType: ChatSessionType;
  title?: string;
  status: 'active' | 'closed';
  createdAt: Date;
  updatedAt: Date;
}

// 聊天消息
export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  metadata?: Record<string, any>;
  createdAt: Date;
}

// 活动日志
export interface ActivityLog {
  id: string;
  requirementId: string;
  actorId: string;
  action: string;
  oldStatus?: RequirementStatus;
  newStatus?: RequirementStatus;
  details?: Record<string, any>;
  createdAt: Date;
}

// 评论
export interface Comment {
  id: string;
  requirementId: string;
  authorId: string;
  parentId?: string;
  content: string;
  annotationData?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

// 通知
export interface Notification {
  id: string;
  userId: string;
  type: string;
  title: string;
  content?: string;
  requirementId?: string;
  isRead: boolean;
  createdAt: Date;
}

// AI配置
export interface AIModelConfig {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl?: string;
  maxTokens?: number;
  temperature?: number;
}

// JWT Payload
export interface JWTPayload {
  userId: string;
  username: string;
  role: UserRole;
}

// 通用API响应
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}
