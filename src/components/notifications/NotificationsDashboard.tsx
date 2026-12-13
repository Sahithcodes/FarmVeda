import React from 'react';
import { AlertsList } from './AlertsList';
import { NotificationPreferences } from './NotificationPreferences';
import { PushSubscriptionManager } from './PushSubscriptionManager';
import { FieldReportDownloader } from './FieldReportDownloader';

export const NotificationsDashboard: React.FC<{ farmId?: string; fieldId?: string }> = ({ farmId, fieldId }) => {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#2E8B57]/20 flex items-center justify-center text-[#64D995] font-bold">🔔</span>
            Alerts &amp; Notifications
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] mt-0.5">
            Multi-channel alert delivery — web push (Android Chrome), SMS via Twilio, and email via SendGrid — driven by per-field thresholds and ML inference.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <PushSubscriptionManager />
          {farmId && fieldId && <AlertsList farmId={farmId} fieldId={fieldId} />}
        </div>
        <div className="space-y-6">
          <NotificationPreferences />
          {farmId && fieldId && <FieldReportDownloader farmId={farmId} fieldId={fieldId} />}
        </div>
      </div>
    </div>
  );
};
