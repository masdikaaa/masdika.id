'use client';

import { useEffect, useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import {
  CheckCircle2,
  Fingerprint,
  Loader2,
  Plus,
  ScanFace,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

interface PasskeyItem {
  id: string;
  deviceName: string;
  transports: string[];
  lastUsedAt: string | null;
  createdAt: string;
}

export function detectBiometricCapabilityLabel(): {
  label: string;
  shortLabel: string;
  defaultDeviceName: string;
  preferFaceIcon: boolean;
} {
  if (typeof navigator === 'undefined') {
    return {
      label: 'Face ID / Biometric Login',
      shortLabel: 'Biometrics',
      defaultDeviceName: 'Biometric Device',
      preferFaceIcon: true,
    };
  }
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return {
      label: 'Face ID / Touch ID',
      shortLabel: 'Face ID / Touch ID',
      defaultDeviceName: /iPad/i.test(ua) ? 'iPad (Face ID / Touch ID)' : 'iPhone (Face ID / Touch ID)',
      preferFaceIcon: true,
    };
  }
  if (/Android/i.test(ua)) {
    return {
      label: 'Fingerprint / Face Unlock',
      shortLabel: 'Biometrics',
      defaultDeviceName: 'Android Biometric',
      preferFaceIcon: false,
    };
  }
  if (/Macintosh|Mac OS X/i.test(ua)) {
    return {
      label: 'Touch ID / Passkey',
      shortLabel: 'Touch ID',
      defaultDeviceName: 'Mac (Touch ID)',
      preferFaceIcon: false,
    };
  }
  if (/Windows/i.test(ua)) {
    return {
      label: 'Windows Hello (Face / Fingerprint)',
      shortLabel: 'Windows Hello',
      defaultDeviceName: 'Windows Hello PC',
      preferFaceIcon: true,
    };
  }
  return {
    label: 'Biometric / Passkey',
    shortLabel: 'Biometrics',
    defaultDeviceName: 'Biometric Device',
    preferFaceIcon: true,
  };
}

export async function checkBiometricSupport(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
  const isMobileAppleOrAndroid = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
  try {
    if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (available) return true;
    }
  } catch {
    // fallback below
  }
  // On iOS Safari / Chrome iOS / Android, PublicKeyCredential supports Passkeys/Face ID even when platform check returns false (e.g., iCloud Keychain prompt)
  return isMobileAppleOrAndroid && Boolean(window.isSecureContext);
}

export function BiometricPasskeysSection({ isDark }: { isDark: boolean }) {
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState<boolean | null>(null);
  const [deviceNameInput, setDeviceNameInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PasskeyItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [capability, setCapability] = useState(() => detectBiometricCapabilityLabel());

  const fetchPasskeys = async () => {
    try {
      const res = await fetch('/api/user/passkeys', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && Array.isArray(json.data)) {
        setPasskeys(json.data);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const cap = detectBiometricCapabilityLabel();
    setCapability(cap);
    setDeviceNameInput(cap.defaultDeviceName);
    fetchPasskeys();
    checkBiometricSupport().then(setBiometricSupported).catch(() => setBiometricSupported(false));
  }, []);

  const handleRegisterPasskey = async () => {
    if (!biometricSupported) {
      toast.error('Biometric authenticator (Face ID / Fingerprint) is not available on this device or browser.');
      return;
    }
    setRegistering(true);
    try {
      const optRes = await fetch('/api/user/passkeys', { method: 'POST' });
      const optJson = await optRes.json();
      if (!optRes.ok || !optJson.options) {
        throw new Error(optJson.error || 'Failed to initialize biometric registration');
      }

      const credential = await startRegistration({ optionsJSON: optJson.options });

      const verifyRes = await fetch('/api/user/passkeys', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          response: credential,
          deviceName: deviceNameInput.trim() || capability.defaultDeviceName,
        }),
      });
      const verifyJson = await verifyRes.json();
      if (!verifyRes.ok) {
        throw new Error(verifyJson.error || 'Biometric verification failed');
      }

      toast.success(`${capability.label} enabled for this device!`);
      if (verifyJson.data) {
        setPasskeys((prev) => [verifyJson.data, ...prev]);
      } else {
        fetchPasskeys();
      }
    } catch (err: any) {
      if (err?.name === 'NotAllowedError') {
        toast.info('Biometric registration was cancelled.');
      } else {
        toast.error(err?.message || 'Failed to register biometric passkey');
      }
    } finally {
      setRegistering(false);
    }
  };

  const handleDeletePasskey = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/user/passkeys?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to remove passkey');
      toast.success('Biometric device removed');
      setPasskeys((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to remove passkey');
    } finally {
      setDeleting(false);
    }
  };

  const Icon = capability.preferFaceIcon ? ScanFace : Fingerprint;

  return (
    <div
      className={cn(
        'rounded-2xl border p-6 space-y-5',
        isDark ? 'bg-[#09090b] border-white/[0.08]' : 'bg-white border-slate-200 shadow-2xs'
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className={cn('text-sm font-bold', isDark ? 'text-white' : 'text-slate-900')}>
                Biometric Login ({capability.shortLabel})
              </h3>
              {biometricSupported === true && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-400 border border-cyan-500/25">
                  <CheckCircle2 className="w-3 h-3" /> Device Supported
                </span>
              )}
              {biometricSupported === false && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-500/15 text-zinc-400 border border-zinc-500/25">
                  Not Detected on This Device
                </span>
              )}
            </div>
            <p className={cn('text-xs mt-1 leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-500')}>
              Sign in instantly without typing your password. Automatically uses Face ID, Touch ID, Fingerprint, or Windows Hello depending on what your device supports.
            </p>
          </div>
        </div>
      </div>

      {biometricSupported && (
        <div
          className={cn(
            'p-3.5 sm:p-4 rounded-xl border flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full min-w-0',
            isDark ? 'bg-[#09090b] border-white/[0.06]' : 'bg-slate-50 border-slate-200/80'
          )}
        >
          <input
            type="text"
            value={deviceNameInput}
            onChange={(e) => setDeviceNameInput(e.target.value)}
            placeholder="Device label (e.g. iPhone 15 Face ID)"
            maxLength={80}
            className={cn(
              'w-full sm:flex-1 min-w-0 h-10 min-h-[40px] rounded-xl px-3.5 text-xs border focus:outline-none focus:border-cyan-500 box-border',
              isDark
                ? 'bg-[#09090b] border-white/[0.08] text-white placeholder:text-zinc-500'
                : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400'
            )}
          />
          <button
            type="button"
            disabled={registering}
            onClick={handleRegisterPasskey}
            className="w-full sm:w-auto h-10 min-h-[40px] px-4 rounded-xl text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 shadow-sm"
          >
            {registering ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Plus className="w-4 h-4 shrink-0" />
            )}
            <span>{registering ? 'Verifying Biometrics...' : `Enable ${capability.shortLabel}`}</span>
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-zinc-400 py-2">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
          Loading registered biometric devices...
        </div>
      ) : passkeys.length === 0 ? (
        <div
          className={cn(
            'p-4 rounded-xl border border-dashed text-center text-xs',
            isDark ? 'border-white/10 text-zinc-500' : 'border-slate-200 text-slate-500'
          )}
        >
          No biometric devices registered yet. Register your phone or laptop above for 1-tap Face ID / Fingerprint login.
        </div>
      ) : (
        <div className="space-y-2">
          <div className={cn('text-[11px] font-bold uppercase tracking-wider', isDark ? 'text-zinc-500' : 'text-slate-400')}>
            Registered Devices ({passkeys.length})
          </div>
          {passkeys.map((pk) => (
            <div
              key={pk.id}
              className={cn(
                'flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border',
                isDark ? 'bg-[#09090b] border-white/[0.06]' : 'bg-slate-50/70 border-slate-200'
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className={cn('text-xs font-bold truncate flex items-center gap-1.5', isDark ? 'text-white' : 'text-slate-900')}>
                    <span className="truncate">{pk.deviceName}</span>
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    Added {new Date(pk.createdAt).toLocaleDateString()}
                    {pk.lastUsedAt ? ` • Last used ${new Date(pk.lastUsedAt).toLocaleDateString()}` : ''}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(pk)}
                className={cn(
                  'h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition-colors cursor-pointer shrink-0 w-full sm:w-auto',
                  isDark
                    ? 'border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20'
                    : 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                )}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleDeletePasskey}
        title="Remove Biometric Device?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.deviceName}" from biometric login? You will still be able to sign in with your email and password.`
            : ''
        }
        confirmText={deleting ? 'Removing...' : 'Remove Device'}
        variant="danger"
        isLoading={deleting}
      />
    </div>
  );
}
