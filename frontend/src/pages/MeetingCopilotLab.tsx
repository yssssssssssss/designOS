import React, { useState } from 'react';
import { Drawer, message } from 'antd';
import { useMutation } from '@tanstack/react-query';
import { createMeeting, createMeetingGoal } from '../features/meeting-copilot/api';
import MeetingCopilotWorkspace from '../features/meeting-copilot/components/MeetingCopilotWorkspace';
import MeetingGoalPanel, { MeetingGoalFormValues } from '../features/meeting-copilot/components/MeetingGoalPanel';
import { Meeting, MeetingGoal } from '../features/meeting-copilot/types';

function toLines(value?: string) {
  return (value || '')
    .split(/\n|,|，/)
    .map((item) => item.trim())
    .filter(Boolean);
}

const MeetingCopilotLab: React.FC = () => {
  const [goal, setGoal] = useState<MeetingGoal | null>(null);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [setupOpen, setSetupOpen] = useState(true);

  const createMeetingMutation = useMutation({
    mutationFn: async (values: MeetingGoalFormValues) => {
      const createdGoal = await createMeetingGoal({
        projectId: values.projectId,
        title: values.title,
        objective: values.objective,
        expectedOutputs: toLines(values.expectedOutputsText),
        constraints: toLines(values.constraintsText),
        openQuestions: [],
        successCriteria: toLines(values.successCriteriaText),
      });
      const createdMeeting = await createMeeting({ goalId: createdGoal.id, title: values.title });
      return { createdGoal, createdMeeting };
    },
    onSuccess: ({ createdGoal, createdMeeting }) => {
      setGoal(createdGoal);
      setMeeting(createdMeeting);
      setSetupOpen(false);
      message.success('会议已创建');
    },
    onError: (err: any) => {
      message.error(err.response?.data?.error || '创建会议失败');
    },
  });

  return (
    <>
      <MeetingCopilotWorkspace
        projectId={meeting?.project_id || goal?.project_id || undefined}
        requirementId={meeting?.requirement_id || goal?.requirement_id || undefined}
        meetingId={meeting?.id}
        meeting={meeting}
        goal={goal}
        permissions={{
          canEdit: true,
          canUseRealtimeAsr: true,
          canManageMemory: true,
        }}
        onOpenSettings={() => setSetupOpen(true)}
        onReset={() => window.location.reload()}
      />

      <Drawer
        title="会议设置"
        width={460}
        open={setupOpen}
        onClose={() => setSetupOpen(false)}
      >
        <MeetingGoalPanel
          loading={createMeetingMutation.isPending}
          disabled={Boolean(meeting)}
          onSubmit={(values) => createMeetingMutation.mutate(values)}
        />
      </Drawer>
    </>
  );
};

export default MeetingCopilotLab;
