'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Input, Tooltip } from '@heroui/react';
import {
  Check,
  Crosshair,
  Mic,
  Settings2,
  Square,
  UploadCloud,
  X,
} from 'lucide-react';
import { useToast } from './ToastContext';

const STORAGE_KEY = 'filtr_ai_listening_upload_url';
const DEFAULT_UPLOAD_URL =
  'https://script.google.com/macros/s/AKfycbxXjg6POvBPOO4wyN3t-o_V79B4tvWhgKlZTUQjI81oHakLjFEc-IFck6h5GCRs_ZPiEg/exec';
const CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB resumable chunks
const TOGGLE_EVENT = 'filtr:toggle-ai-feedback';

interface ClickRipple {
  id: number;
  x: number;
  y: number;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return 'video/webm';
}

function describeDomElement(target: EventTarget | null): string {
  if (!(target instanceof Element)) return 'Page';
  if (target.closest('[data-feedback-hud="true"]')) return '';

  const explicit =
    target.getAttribute('data-feedback-label') ||
    target.getAttribute('aria-label') ||
    target.getAttribute('title');
  if (explicit && explicit.trim()) {
    return explicit.trim().slice(0, 42);
  }

  const interactive = target.closest('button, a, input, select, textarea, [role="button"]');
  const el = interactive || target;

  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  if (text && text.length <= 38) {
    return `${el.tagName.toLowerCase()} · "${text}"`;
  }
  if (text) {
    return `${el.tagName.toLowerCase()} · "${text.slice(0, 32)}…"`;
  }

  const idPart = el.id ? `#${el.id}` : '';
  return `${el.tagName.toLowerCase()}${idPart}`;
}

function triggerLocalDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}

async function uploadBlobToDrive(
  blob: Blob,
  fileName: string,
  mimeType: string,
  webhookUrl: string,
  onProgress: (pct: number) => void
): Promise<void> {
  // Use text/plain to avoid CORS preflight OPTIONS on Google Apps Script Web Apps
  const initRes = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'createDriveUploadSession',
      fileName,
      mimeType,
      deviceName: 'FILTR Web Admin',
    }),
  });

  if (!initRes.ok) {
    throw new Error(`Upload init failed (HTTP ${initRes.status})`);
  }

  const initJson = (await initRes.json()) as {
    result?: string;
    uploadUrl?: string;
    message?: string;
  };

  if (initJson.result !== 'success' || !initJson.uploadUrl) {
    throw new Error(initJson.message || 'Drive uploadUrl missing from Apps Script response');
  }

  const uploadUrl = initJson.uploadUrl;
  const totalSize = blob.size;
  if (totalSize === 0) {
    throw new Error('Recorded video is empty');
  }

  let start = 0;
  while (start < totalSize) {
    const end = Math.min(start + CHUNK_SIZE_BYTES - 1, totalSize - 1);
    const chunk = blob.slice(start, end + 1, mimeType);
    const isFinalChunk = end === totalSize - 1;

    const chunkRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      },
      body: chunk,
    });

    const ok = isFinalChunk
      ? chunkRes.status === 200 || chunkRes.status === 201
      : chunkRes.status === 308 || chunkRes.status === 200 || chunkRes.status === 201;

    if (!ok) {
      throw new Error(`Chunk ${start}-${end} failed (HTTP ${chunkRes.status})`);
    }

    onProgress(Math.round(((end + 1) / totalSize) * 100));
    start = end + 1;
  }
}

export function WebFeedbackRecorder() {
  const { pushToast } = useToast();

  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string>('Ready');
  const [ripples, setRipples] = useState<ClickRipple[]>([]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploadUrl, setUploadUrl] = useState('');
  const [draftUrl, setDraftUrl] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const discardOnStopRef = useRef(false);
  const isRecordingRef = useRef(false);
  const mimeTypeRef = useRef('video/webm');
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  useEffect(() => {
    try {
      const saved =
        localStorage.getItem(STORAGE_KEY) ||
        process.env.NEXT_PUBLIC_AI_LISTENING_UPLOAD_URL ||
        DEFAULT_UPLOAD_URL;
      setUploadUrl(saved);
      setDraftUrl(saved);
    } catch {
      const envUrl =
        process.env.NEXT_PUBLIC_AI_LISTENING_UPLOAD_URL || DEFAULT_UPLOAD_URL;
      setUploadUrl(envUrl);
      setDraftUrl(envUrl);
    }
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [settingsOpen]);

  const cleanupStreams = useCallback(() => {
    displayStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    displayStreamRef.current = null;
    micStreamRef.current = null;
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
  }, []);

  const finalizeRecording = useCallback(
    async (blob: Blob, mimeType: string) => {
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `filtr_web_feedback_${ts}.${ext}`;
      const baseMime = mimeType.split(';')[0] || 'video/webm';

      let targetUrl = uploadUrl.trim();
      try {
        const stored = localStorage.getItem(STORAGE_KEY)?.trim();
        if (stored) targetUrl = stored;
      } catch {
        // ignore storage access errors
      }
      if (!targetUrl) {
        targetUrl = (
          process.env.NEXT_PUBLIC_AI_LISTENING_UPLOAD_URL || DEFAULT_UPLOAD_URL
        ).trim();
      }

      if (!targetUrl) {
        triggerLocalDownload(blob, fileName);
        pushToast(`Saved locally (${fileName}). Set Drive Upload URL in AI Feedback settings to auto-upload.`, 'info');
        return;
      }

      setUploadPct(0);
      try {
        await uploadBlobToDrive(blob, fileName, baseMime, targetUrl, setUploadPct);
        pushToast(`AI Feedback uploaded to Google Drive (${fileName})`, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Drive upload failed';
        triggerLocalDownload(blob, fileName);
        pushToast(`Drive upload failed (${msg}) — saved locally as ${fileName}`, 'error');
      } finally {
        setUploadPct(null);
      }
    },
    [pushToast, uploadUrl]
  );

  const stopAndSave = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    discardOnStopRef.current = false;
    recorder.stop();
  }, []);

  const cancelRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      cleanupStreams();
      setIsRecording(false);
      return;
    }
    discardOnStopRef.current = true;
    recorder.stop();
  }, [cleanupStreams]);

  const startRecording = useCallback(async () => {
    if (isRecordingRef.current || uploadPct !== null) return;

    if (!navigator.mediaDevices?.getDisplayMedia) {
      pushToast('Screen recording is not supported in this browser.', 'error');
      return;
    }

    let displayStream: MediaStream | null = null;
    let micStream: MediaStream | null = null;

    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 24 },
        audio: true,
      });

      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        pushToast('Mic permission denied — recording screen audio only.', 'info');
      }

      const audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      let hasAudio = false;

      if (displayStream.getAudioTracks().length > 0) {
        const displayAudioSource = audioCtx.createMediaStreamSource(
          new MediaStream(displayStream.getAudioTracks())
        );
        displayAudioSource.connect(dest);
        hasAudio = true;
      }

      if (micStream && micStream.getAudioTracks().length > 0) {
        const micSource = audioCtx.createMediaStreamSource(micStream);
        micSource.connect(dest);
        hasAudio = true;
      }

      const tracks: MediaStreamTrack[] = [...displayStream.getVideoTracks()];
      if (hasAudio) {
        tracks.push(...dest.stream.getAudioTracks());
      }
      const combinedStream = new MediaStream(tracks);

      const mimeType = pickSupportedMimeType();
      mimeTypeRef.current = mimeType;
      const recorder = new MediaRecorder(combinedStream, { mimeType });

      displayStreamRef.current = displayStream;
      micStreamRef.current = micStream;
      audioContextRef.current = audioCtx;
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      discardOnStopRef.current = false;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = () => {
        const wasDiscarded = discardOnStopRef.current;
        const recordedChunks = chunksRef.current;
        chunksRef.current = [];
        mediaRecorderRef.current = null;
        cleanupStreams();
        setIsRecording(false);
        setElapsedSec(0);
        setRipples([]);

        if (wasDiscarded) {
          pushToast('AI Feedback recording discarded.', 'info');
          return;
        }

        const blob = new Blob(recordedChunks, { type: mimeTypeRef.current });
        if (blob.size > 0) {
          void finalizeRecording(blob, mimeTypeRef.current);
        }
      };

      // If user clicks browser's native "Stop sharing" bar, save cleanly
      const videoTrack = displayStream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            discardOnStopRef.current = false;
            mediaRecorderRef.current.stop();
          }
        };
      }

      recorder.start(1000);
      setElapsedSec(0);
      setHoveredLabel('Click or hover anywhere');
      setIsRecording(true);
      setSettingsOpen(false);
    } catch (err) {
      displayStream?.getTracks().forEach((t) => t.stop());
      micStream?.getTracks().forEach((t) => t.stop());
      cleanupStreams();
      const msg = err instanceof Error ? err.message : 'Screen capture cancelled';
      if (!msg.toLowerCase().includes('cancel') && !msg.toLowerCase().includes('permission')) {
        pushToast(`Could not start AI Feedback: ${msg}`, 'error');
      }
    }
  }, [cleanupStreams, finalizeRecording, pushToast, uploadPct]);

  const toggleRecording = useCallback(() => {
    if (isRecordingRef.current) {
      stopAndSave();
    } else {
      void startRecording();
    }
  }, [startRecording, stopAndSave]);

  // Custom event bridge so MobileAppSimulator's top-bar Mic button can toggle this recorder
  useEffect(() => {
    const handleCustomToggle = () => {
      toggleRecording();
    };
    window.addEventListener(TOGGLE_EVENT, handleCustomToggle);
    return () => window.removeEventListener(TOGGLE_EVENT, handleCustomToggle);
  }, [toggleRecording]);

  // Live timer while recording
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  // Global click ripples + COS Theta hovered/clicked DOM element tracking while recording
  useEffect(() => {
    if (!isRecording) return;

    const handlePointerMove = (e: PointerEvent) => {
      const label = describeDomElement(e.target);
      if (label) setHoveredLabel(label);
    };

    const handlePointerDown = (e: PointerEvent) => {
      const label = describeDomElement(e.target);
      if (label) setHoveredLabel(label);

      const rippleId = Date.now() + Math.floor(Math.random() * 10000);
      setRipples((prev) => [...prev.slice(-14), { id: rippleId, x: e.clientX, y: e.clientY }]);
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== rippleId));
      }, 850);
    };

    window.addEventListener('pointermove', handlePointerMove, { capture: true, passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove, { capture: true });
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true });
    };
  }, [isRecording]);

  const saveWebhookUrl = () => {
    const trimmed = draftUrl.trim();
    setUploadUrl(trimmed);
    try {
      if (trimmed) {
        localStorage.setItem(STORAGE_KEY, trimmed);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore
    }
    setSettingsOpen(false);
    pushToast(
      trimmed
        ? 'AI Feedback Drive upload URL saved.'
        : 'AI Feedback Drive URL cleared (will download locally).',
      'success'
    );
  };

  return (
    <div className="relative flex items-center gap-1" ref={popoverRef}>
      <Tooltip delay={300}>
        <Tooltip.Trigger>
          <Button
            size="sm"
            variant={isRecording ? 'danger' : 'outline'}
            isDisabled={uploadPct !== null}
            onPress={toggleRecording}
            aria-label={isRecording ? 'Stop AI Feedback recording' : 'Start AI Feedback recording'}
            className={
              isRecording
                ? 'border-danger/60 bg-danger/15 text-danger font-semibold animate-pulse'
                : ''
            }
          >
            {uploadPct !== null ? (
              <>
                <UploadCloud className="h-3.5 w-3.5 animate-bounce text-accent" />
                <span className="hidden sm:inline tabular-nums">Uploading {uploadPct}%</span>
              </>
            ) : isRecording ? (
              <>
                <span className="h-2 w-2 rounded-full bg-danger animate-ping" />
                <span className="tabular-nums">Rec {formatDuration(elapsedSec)} · Stop</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5 text-accent" />
                <span className="hidden sm:inline">AI Feedback</span>
              </>
            )}
          </Button>
        </Tooltip.Trigger>
        <Tooltip.Content>
          {isRecording
            ? 'Click to stop & save screen + voice feedback'
            : 'Record screen + voice walkthrough with click markers'}
        </Tooltip.Content>
      </Tooltip>

      {!isRecording && (
        <Tooltip delay={300}>
          <Tooltip.Trigger>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={() => {
                setDraftUrl(uploadUrl);
                setSettingsOpen((v) => !v);
              }}
              aria-label="Configure AI Feedback Drive upload URL"
            >
              <Settings2 className="h-3.5 w-3.5 text-muted" />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content>Configure Google Drive Upload URL</Tooltip.Content>
        </Tooltip>
      )}

      {settingsOpen && (
        <div className="absolute right-0 top-full mt-2 w-80 rounded-2xl border border-border bg-surface p-3.5 shadow-overlay z-50">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-foreground">
              AI Feedback Drive Upload URL
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-muted hover:text-foreground"
              aria-label="Close settings"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-muted mb-2.5 leading-relaxed">
            Apps Script <code className="font-mono">createDriveUploadSession</code> URL. Leave blank to download recordings locally.
          </p>
          <Input
            variant="secondary"
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder="https://script.google.com/macros/s/..."
            className="h-8 text-xs font-mono mb-2.5"
            fullWidth
          />
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" onPress={() => setSettingsOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onPress={saveWebhookUrl}>
              <Check className="h-3.5 w-3.5" />
              Save URL
            </Button>
          </div>
        </div>
      )}

      {isRecording &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="pointer-events-none fixed inset-0 z-[9999]"
            aria-hidden="false"
          >
            {/* Disappearing red/orange click/tap ripple markers */}
            {ripples.map((r) => (
              <div
                key={r.id}
                style={{ left: r.x, top: r.y }}
                className="fixed -translate-x-1/2 -translate-y-1/2 pointer-events-none"
              >
                <span className="block h-10 w-10 rounded-full border-2 border-orange-500 bg-red-500/20 animate-ping" />
                <span className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.9)]" />
              </div>
            ))}

            {/* Bottom floating COS Theta style HUD pill */}
            <div className="fixed bottom-5 left-1/2 -translate-x-1/2 pointer-events-auto" data-feedback-hud="true">
              <div className="flex flex-wrap items-center gap-2.5 rounded-full border border-orange-500/40 bg-zinc-950/92 px-3.5 py-2 text-xs text-zinc-100 shadow-2xl backdrop-blur-md">
                <span className="flex items-center gap-1.5 font-semibold text-red-400">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
                  <span className="tabular-nums font-mono">{formatDuration(elapsedSec)}</span>
                </span>

                <span className="h-3.5 w-px bg-zinc-700" />

                <span className="flex items-center gap-1.5 max-w-[220px] sm:max-w-[300px] truncate text-zinc-300">
                  <Crosshair className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                  <span className="truncate font-medium">{hoveredLabel}</span>
                </span>

                <span className="h-3.5 w-px bg-zinc-700" />

                <button
                  type="button"
                  onClick={stopAndSave}
                  className="inline-flex items-center gap-1.5 rounded-full bg-red-600 hover:bg-red-500 px-3 py-1 text-[11px] font-semibold text-white transition cursor-pointer"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop &amp; Save
                </button>

                <button
                  type="button"
                  onClick={cancelRecording}
                  className="inline-flex items-center gap-1 rounded-full border border-zinc-700 hover:bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition cursor-pointer"
                >
                  <X className="h-3 w-3" />
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
