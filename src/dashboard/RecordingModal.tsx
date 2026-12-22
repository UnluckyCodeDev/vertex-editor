import React, { useCallback, useEffect, useRef, useState } from 'react';

export type RecordingKind = 'audio' | 'screen' | 'camera';

type RecordingStatus = 'idle' | 'requesting' | 'recording' | 'stopping';

export interface RecordingModalProps {
  open: boolean;
  kind: RecordingKind;
  includeAudio?: boolean;
  onClose: () => void;
  onRecorded: (file: File) => void | Promise<void>;
}

function getPreferredMimeType(kind: RecordingKind): string | undefined {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function'
  ) {
    return undefined;
  }

  const candidates =
    kind === 'audio'
      ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
      : [
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm',
          'video/mp4',
        ];

  return candidates.find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
}

function getErrorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name?: unknown }).name;
    return typeof name === 'string' ? name : '';
  }

  return '';
}

function getCaptureErrorMessage(error: unknown): string {
  switch (getErrorName(error)) {
    case 'NotAllowedError':
      return 'Permission was denied. Allow access to the requested microphone, camera, or screen and try again.';
    case 'NotFoundError':
      return 'No compatible microphone or camera was found for this recording.';
    case 'NotReadableError':
      return 'The selected capture device could not be opened. It may be in use by another application.';
    case 'NotSupportedError':
      return 'This browser or device does not support the requested recording format.';
    case 'SecurityError':
      return 'The browser blocked media capture. Use a secure context such as HTTPS or localhost.';
    default:
      return error instanceof Error
        ? error.message
        : 'Media capture could not start. Check browser permissions and try again.';
  }
}

function makeRecordingFileName(extension: string): string {
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');

  const time = [
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');

  return `Recording ${date} ${time}.${extension}`;
}

function formatElapsedTime(milliseconds: number): string {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return [
      String(hours).padStart(2, '0'),
      String(minutes).padStart(2, '0'),
      String(seconds).padStart(2, '0'),
    ].join(':');
  }

  return [
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0'),
  ].join(':');
}

export const RecordingModal: React.FC<RecordingModalProps> = ({
  open,
  kind,
  includeAudio = true,
  onClose,
  onRecorded,
}) => {
  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const stopCaptureTracks = useCallback(() => {
    const stream = streamRef.current;

    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
    }

    streamRef.current = null;
    setPreviewStream(null);
  }, []);

  useEffect(() => {
    if (status !== 'recording') return;

    const updateTimer = () => {
      const startedAt = startedAtRef.current;
      setElapsedMs(startedAt === null ? 0 : Date.now() - startedAt);
    };

    updateTimer();
    const intervalId = window.setInterval(updateTimer, 250);

    return () => window.clearInterval(intervalId);
  }, [status]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    video.srcObject = previewStream;

    if (previewStream) {
      void video.play().catch(() => {
        // The muted inline preview may be delayed by browser autoplay rules.
      });
    }

    return () => {
      if (video.srcObject === previewStream) {
        video.srcObject = null;
      }
    };
  }, [previewStream, kind, open]);

  // Closing the modal while requesting or recording is also a cleanup path.
  useEffect(() => {
    if (open) return;

    cancelledRef.current = true;

    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onerror = null;
      recorder.onstop = null;

      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // The stream tracks are still stopped below.
        }
      }
    }

    recorderRef.current = null;
    chunksRef.current = [];
    startedAtRef.current = null;
    stopCaptureTracks();
    setStatus('idle');
    setElapsedMs(0);
  }, [open, stopCaptureTracks]);

  // Final safety cleanup in case the tab or component is unmounted mid-capture.
  useEffect(() => {
    return () => {
      const recorder = recorderRef.current;

      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;

        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Continue to stop all tracks.
          }
        }
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const startRecording = useCallback(async () => {
    setError(null);
    setElapsedMs(0);
    cancelledRef.current = false;

    if (typeof MediaRecorder === 'undefined') {
      setError('This browser does not support MediaRecorder, so recording is unavailable.');
      return;
    }

    const mediaDevices = navigator.mediaDevices;

    if (!mediaDevices) {
      setError(
        'Media capture is unavailable. Use a supported browser in a secure context such as HTTPS or localhost.'
      );
      return;
    }

    if (kind === 'screen' && typeof mediaDevices.getDisplayMedia !== 'function') {
      setError('This browser does not support screen capture through getDisplayMedia.');
      return;
    }

    if (kind !== 'screen' && typeof mediaDevices.getUserMedia !== 'function') {
      setError('This browser does not support microphone or camera capture through getUserMedia.');
      return;
    }

    setStatus('requesting');

    let capturedStream: MediaStream | null = null;

    try {
      if (kind === 'screen') {
        capturedStream = await mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
      } else if (kind === 'audio') {
        capturedStream = await mediaDevices.getUserMedia({
          audio: true,
        });
      } else {
        capturedStream = await mediaDevices.getUserMedia({
          video: true,
          audio: includeAudio,
        });
      }

      // The user may have cancelled while the browser permission prompt was open.
      if (cancelledRef.current) {
        capturedStream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = capturedStream;
      setPreviewStream(capturedStream);

      const mimeType = getPreferredMimeType(kind);
      const recorder = mimeType
        ? new MediaRecorder(capturedStream, { mimeType })
        : new MediaRecorder(capturedStream);

      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        setError('The browser reported a recording error. Stop the recording and try again.');
      };

      recorder.onstop = async () => {
        let recordedFile: File | null = null;

        try {
          const finalMimeType =
            recorder.mimeType ||
            mimeType ||
            (kind === 'audio' ? 'audio/webm' : 'video/webm');

          const blob = new Blob(chunksRef.current, {
            type: finalMimeType,
          });

          if (blob.size > 0) {
            const extension = finalMimeType.toLowerCase().includes('mp4')
              ? 'mp4'
              : 'webm';

            recordedFile = new File(
              [blob],
              makeRecordingFileName(extension),
              { type: finalMimeType }
            );
          } else {
            setError('The browser returned an empty recording. Please try recording again.');
          }
        } catch (recordingError) {
          setError(getCaptureErrorMessage(recordingError));
        } finally {
          // Always release capture devices and close the modal after Stop.
          stopCaptureTracks();
          recorderRef.current = null;
          chunksRef.current = [];
          startedAtRef.current = null;
          setStatus('idle');
          setElapsedMs(0);
          onClose();
        }

        if (recordedFile) {
          try {
            await onRecorded(recordedFile);
          } catch (uploadError) {
            setError(
              uploadError instanceof Error
                ? uploadError.message
                : 'The recording was created but could not be uploaded.'
            );
          }
        }
      };

      if (kind === 'screen') {
        capturedStream.getVideoTracks()[0]?.addEventListener(
          'ended',
          () => {
            const activeRecorder = recorderRef.current;

            if (activeRecorder && activeRecorder.state !== 'inactive') {
              setStatus('stopping');

              try {
                activeRecorder.stop();
              } catch {
                stopCaptureTracks();
                recorderRef.current = null;
                setStatus('idle');
                onClose();
              }
            }
          },
          { once: true }
        );
      }

      recorder.start(250);
      startedAtRef.current = Date.now();
      setStatus('recording');
    } catch (captureError) {
      if (capturedStream && streamRef.current !== capturedStream) {
        capturedStream.getTracks().forEach((track) => track.stop());
      }

      stopCaptureTracks();
      recorderRef.current = null;
      chunksRef.current = [];
      startedAtRef.current = null;
      setStatus('idle');

      if (!cancelledRef.current) {
        setError(getCaptureErrorMessage(captureError));
      }
    }
  }, [kind, includeAudio, onClose, onRecorded, stopCaptureTracks]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;

    if (!recorder) {
      stopCaptureTracks();
      setStatus('idle');
      onClose();
      return;
    }

    if (recorder.state === 'inactive') return;

    setStatus('stopping');

    try {
      recorder.stop();
    } catch (stopError) {
      setError(getCaptureErrorMessage(stopError));

      try {
        stopCaptureTracks();
      } finally {
        recorderRef.current = null;
        chunksRef.current = [];
        startedAtRef.current = null;
        setStatus('idle');
        onClose();
      }
    }
  }, [onClose, stopCaptureTracks]);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;

    const recorder = recorderRef.current;

    if (recorder) {
      // Detach onstop so Cancel never produces an upload.
      recorder.ondataavailable = null;
      recorder.onerror = null;
      recorder.onstop = null;

      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // The tracks are stopped in the finally block.
        }
      }
    }

    recorderRef.current = null;
    chunksRef.current = [];

    try {
      stopCaptureTracks();
    } finally {
      startedAtRef.current = null;
      setStatus('idle');
      setElapsedMs(0);
      onClose();
    }
  }, [onClose, stopCaptureTracks]);

  if (!open) return null;

  const title =
    kind === 'audio'
      ? 'Record audio'
      : kind === 'screen'
        ? 'Record screen'
        : 'Record camera';

  const statusLabel =
    status === 'requesting'
      ? 'Requesting permission'
      : status === 'recording'
        ? 'Recording'
        : status === 'stopping'
          ? 'Saving recording'
          : 'Ready';

  return (
    <div
      className="dashboard-modal-backdrop"
      role="presentation"
      onClick={cancelRecording}
    >
      <div
        className="dashboard-modal dashboard-recording-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dashboard-recording-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dashboard-recording-header">
          <div>
            <h3
              id="dashboard-recording-title"
              className="dashboard-confirm-title"
            >
              {title}
            </h3>
            <p className="dashboard-confirm-body">
              Capture media and add the resulting file to Bulk Uploads.
            </p>
          </div>

          <div
            className={`dashboard-recording-status ${
              status === 'recording' ? 'is-recording' : ''
            }`}
            aria-live="polite"
          >
            <span
              className={`dashboard-recording-dot ${
                status === 'recording' ? 'is-recording' : ''
              }`}
              aria-hidden="true"
            />
            {statusLabel}
          </div>
        </div>

        <div className="dashboard-recording-timer dashboard-mono">
          {formatElapsedTime(elapsedMs)}
        </div>

        {kind !== 'audio' && (
          <video
            ref={videoRef}
            className="dashboard-recording-preview"
            muted
            playsInline
            autoPlay
          />
        )}

        <div
          className={`dashboard-recording-meter ${
            status === 'recording' ? 'is-recording' : ''
          }`}
          aria-label="Recording activity indicator"
        >
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>

        {error && (
          <div className="dashboard-recording-error" role="alert">
            {error}
          </div>
        )}

        <p className="dashboard-recording-note">
          {kind === 'screen'
            ? 'Choose a screen, window, or browser tab in the browser capture prompt. System audio availability depends on browser and operating system support.'
            : kind === 'camera'
              ? 'The browser will request camera and microphone permission.'
              : 'The browser will request microphone permission.'}
          {' '}Media capture generally requires HTTPS or localhost.
        </p>

        <div className="dashboard-recording-actions">
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={cancelRecording}
            disabled={status === 'stopping'}
          >
            Cancel
          </button>

          {status === 'idle' ? (
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => void startRecording()}
            >
              Start recording
            </button>
          ) : status === 'recording' ? (
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={stopRecording}
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled
            >
              {status === 'requesting' ? 'Requesting…' : 'Saving…'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};