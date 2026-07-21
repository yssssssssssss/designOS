import React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Result, Spin } from 'antd';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { fetchMeeting } from '../features/meeting-copilot/api';
import MeetingCopilotWorkspace from '../features/meeting-copilot/components/MeetingCopilotWorkspace';

const MeetingWorkspace: React.FC = () => {
  const navigate = useNavigate();
  const { meetingId } = useParams<{ meetingId: string }>();

  const { data: meeting, isLoading, error } = useQuery({
    queryKey: ['meeting', meetingId],
    queryFn: () => fetchMeeting(meetingId!),
    enabled: Boolean(meetingId),
  });

  if (isLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Spin size="large" />
      </div>
    );
  }

  if (!meeting || error) {
    return (
      <Result
        status="404"
        title="会议不存在或无权访问"
        extra={(
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/meetings')}>
            返回会议
          </Button>
        )}
      />
    );
  }

  return (
    <div className="space-y-3">
      <Button
        type="text"
        icon={<ArrowLeftOutlined />}
        onClick={() => navigate('/meetings')}
        className="!px-2 !text-[var(--color-text-secondary)]"
      >
        返回会议
      </Button>
      <MeetingCopilotWorkspace
        projectId={meeting.project_id || undefined}
        requirementId={meeting.requirement_id || undefined}
        meetingId={meeting.id}
        meeting={meeting}
        permissions={{
          canEdit: true,
          canUseRealtimeAsr: true,
          canManageMemory: true,
        }}
      />
    </div>
  );
};

export default MeetingWorkspace;
