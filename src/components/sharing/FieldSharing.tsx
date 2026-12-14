import React, { useState, useEffect, useCallback } from 'react';
import { useLanguage } from '../../i18n/LanguageContext';
import { apiClient } from '../../services/apiClient';
import {
  UserPlus, User, ShieldCheck, Mail, Trash2, RefreshCw, ChevronRight,
} from 'lucide-react';

interface FieldShareItem {
  id: string;
  field_id: string;
  shared_with_user_id: string;
  shared_by_user_id: string;
  role: string;
  created_at: string;
}

interface ShareWithUser {
  id: string;
  full_name: string;
  email: string;
}

interface FieldSharingProps {
  fieldId: string;
}

export const FieldSharing: React.FC<FieldSharingProps> = ({ fieldId }) => {
  const { language } = useLanguage();
  const [shares, setShares] = useState<FieldShareItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [access, setAccess] = useState<{ field_id: string; access: string; role: string } | null>(null);

  // Share form state
  const [shareWithEmail, setShareWithEmail] = useState('');
  const [shareRole, setShareRole] = useState<'view' | 'manage'>('view');

  const loadShares = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [shareList, userAccess] = await Promise.all([
        apiClient.listFieldShares(fieldId),
        apiClient.checkFieldAccess(fieldId),
      ]);
      setShares(shareList);
      setAccess(userAccess);
    } catch (err: any) {
      setError(err?.message || 'Failed to load field shares.');
    } finally {
      setLoading(false);
    }
  }, [fieldId]);

  useEffect(() => { loadShares(); }, [loadShares]);

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.createFieldShare(fieldId, {
        shared_with_user_id: shareWithEmail.trim(),
        role: shareRole,
      });
      setShareWithEmail('');
      loadShares();
    } catch (err: any) {
      setError(err?.message || 'Failed to share field.');
    }
  };

  const handleRevoke = async (shareId: string) => {
    if (!window.confirm('Revoke this field share?')) return;
    try {
      await apiClient.deleteFieldShare(fieldId, shareId);
      loadShares();
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke share.');
    }
  };

  const roleLabel = (r: string) => r === 'manage' ? 'Manage' : 'View';
  const roleColor = (r: string) => r === 'manage' ? 'text-[#F4B740]' : 'text-[#64D995]';

  if (!access) {
    return (
      <div className="bg-[#17332A] rounded-3xl p-8 text-center border border-[#244D3F] shadow-xl">
        <RefreshCw className="w-8 h-8 text-[#64D995] animate-spin mb-3" />
        <p className="text-xs text-[#A9BDB1]">Loading field access…</p>
      </div>
    );
  }

  const isOwner = access.access === 'owner';
  const isManage = access.role === 'manage';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#F4F8F5] flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#64D995]" />
            <span>Field Sharing</span>
          </h2>
          <p className="text-xs sm:text-sm text-[#A9BDB1] font-medium mt-0.5">
            Share field access with family members or technicians
          </p>
        </div>
        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-[#10251F] ${access.access === 'owner' ? 'text-[#64D995] border-[#64D995]' : 'text-[#F4B740] border-[#F4B740]'}`}>
          {access.access.charAt(0).toUpperCase() + access.access.slice(1)} · {roleLabel(access.role)}
        </span>
      </div>

      {/* Access info */}
      <div className="bg-[#17332A] rounded-3xl p-5 border border-[#244D3F] shadow-xl">
        <div className="flex items-center gap-3 mb-4">
          <User className="w-5 h-5 text-[#64D995]" />
          <div>
            <div className="text-sm font-bold text-[#F4F8F5]">Your Access</div>
            <div className="text-[10px] text-[#A9BDB1]">
              {access.access === 'owner' ? 'You own this field' : `Shared with you — ${roleLabel(access.role)} access`}
            </div>
          </div>
        </div>
        {access.access === 'owner' && (
          <div className="text-xs text-[#A9BDB1]/70">
            <p className="mb-2">As the owner, you can share this field with others.</p>
            <p className="mb-0">
              <strong>View:</strong> Can see field data, moisture readings, and reports.{' '}
              <strong>Manage:</strong> Can edit field details, add sensors, and manage irrigation.
            </p>
          </div>
        )}
        {access.access === 'shared' && access.role === 'view' && (
          <div className="text-xs text-[#A9BDB1]/70">
            <p className="mb-0">You have view-only access to this field. Contact the owner to request manage access.</p>
          </div>
        )}
      </div>

      {/* Share with someone form (owner/manage only) */}
      {isOwner && (
        <div className="bg-[#17332A] rounded-3xl p-6 shadow-xl border border-[#244D3F] space-y-4">
          <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#64D995]" />
            <span>Share with someone</span>
          </h3>
          <form onSubmit={handleShare} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="text-[10px] text-[#A9BDB1] block mb-1">User ID or Email</label>
              <input
                value={shareWithEmail}
                onChange={(e) => setShareWithEmail(e.target.value)}
                placeholder="e.g. technician@farmveda.in"
                className="w-full px-3 py-2 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4F8F5] text-xs focus:border-[#64D995] outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] text-[#A9BDB1] block mb-1">Role</label>
              <select
                value={shareRole}
                onChange={(e) => setShareRole(e.target.value as 'view' | 'manage')}
                className="w-full px-3 py-2 rounded-xl bg-[#10251F] border border-[#244D3F] text-[#F4F8F5] text-xs focus:border-[#64D995] outline-none"
              >
                <option value="view">View</option>
                <option value="manage">Manage</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full py-2 rounded-xl text-sm font-bold text-white bg-[#2E8B57] hover:bg-[#1F6B41] transition-colors"
              >
                Share Field
              </button>
            </div>
          </form>
          {error && (
            <div className="p-3 rounded-xl bg-[#E45B5B]/20 border border-[#E45B5B]/40 text-[11px] text-[#E45B5B] font-medium">
              {error}
            </div>
          )}
        </div>
      )}

      {/* Current shares list */}
      <div className="bg-[#17332A] rounded-3xl p-6 shadow-xl border border-[#244D3F]">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-extrabold text-base text-[#F4F8F5] flex items-center gap-2">
            <User className="w-4 h-4 text-[#64D995]" />
            <span>Shared With</span>
          </h3>
          {isOwner && (
            <span className="text-[10px] text-[#A9BDB1] font-bold">{shares.length} share{shares.length !== 1 ? 's' : ''}</span>
          )}
        </div>

        {loading && (
          <div className="h-48 flex items-center justify-center text-sm text-[#A9BDB1]">
            <RefreshCw className="w-5 h-5 text-[#64D995] animate-spin mr-2" />
            Loading shares…
          </div>
        )}

        {!loading && shares.length === 0 && (
          <div className="bg-[#10251F] rounded-2xl p-8 text-center border border-[#244D3F]">
            {isOwner ? (
              <>
                <Mail className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
                <p className="text-sm text-[#A9BDB1]">No one has shared access to this field yet.</p>
              </>
            ) : (
              <>
                <ShieldCheck className="w-10 h-10 text-[#A9BDB1] mx-auto mb-3" />
                <p className="text-sm text-[#A9BDB1]">You are the only person with access to this field.</p>
              </>
            )}
          </div>
        )}

        {!loading && shares.length > 0 && (
          <div className="space-y-2">
            {shares.map((share) => (
              <div key={share.id} className="flex items-center justify-between bg-[#10251F]/50 rounded-xl p-3 border border-[#244D3F]/50">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-[#17332A] border border-[#244D3F] flex items-center justify-center text-[#64D995] font-bold text-xs">
                    {share.shared_with_user_id.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#F4F8F5] truncate">{share.shared_with_user_id}</div>
                    <div className="text-[10px] text-[#A9BDB1]">{roleLabel(share.role)} access</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${roleColor(share.role)} ${share.role === 'manage' ? 'bg-[#F4B740]/20' : 'bg-[#64D995]/20'}`}>
                    {roleLabel(share.role)}
                  </span>
                  {isOwner && (
                    <button
                      onClick={() => handleRevoke(share.id)}
                      className="p-1.5 rounded text-[#E45B5B] hover:bg-[#17332A] transition-colors" title="Revoke"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
