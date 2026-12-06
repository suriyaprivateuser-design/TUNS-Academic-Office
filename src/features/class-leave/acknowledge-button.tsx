'use client';

import { CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { acknowledgeAction } from './actions';

export function AcknowledgeButton({ requestId, name }: { requestId: string; name: string }) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      size="sm"
      loading={pending}
      onClick={async () => {
        setPending(true);
        const result = await acknowledgeAction(requestId);
        setPending(false);
        if (result.ok) toast.success('บันทึกการรับทราบแล้ว');
        else toast.error(result.error.message);
      }}
    >
      {pending ? null : <CheckCheck className="size-4" strokeWidth={1.75} aria-hidden />}
      รับทราบ
      <span className="sr-only"> {name}</span>
    </Button>
  );
}
