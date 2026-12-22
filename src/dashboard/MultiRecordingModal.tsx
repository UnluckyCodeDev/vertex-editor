import React, {
    useCallback,
    useEffect,
    useRef,
    useState,
} from 'react';

import type { RecordingKind } from './RecordingModal';

interface RecordedSource {
    kind: RecordingKind;
    file: File;
}

interface MultiRecordingModalProps {
    open: boolean;
    kinds: RecordingKind[];
    onClose: () => void;
    onRecorded: (files: RecordedSource[]) => void | Promise<void>;
}

type Status = 'idle' | 'requesting' | 'recording' | 'stopping';

function getMimeType(kind: RecordingKind): string | undefined {
    if (typeof MediaRecorder === 'undefined') return undefined;

    const candidates =
        kind === 'audio'
            ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
            : [
                'video/webm;codecs=vp9',
                'video/webm;codecs=vp8',
                'video/webm',
                'video/mp4',
            ];

    return candidates.find((type) =>
        MediaRecorder.isTypeSupported(type)
    );
}

function makeFileName(kind: RecordingKind, extension: string): string {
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

    return `Recording ${kind} ${date} ${time}.${extension}`;
}

function formatTimer(milliseconds: number): string {
    const total = Math.floor(milliseconds / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

    return hours > 0
        ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
        : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function getErrorMessage(error: unknown): string {
    if (
        error instanceof DOMException &&
        error.name === 'NotAllowedError'
    ) {
        return 'Capture permission was denied. Allow the requested devices and try again.';
    }

    if (
        error instanceof DOMException &&
        error.name === 'NotFoundError'
    ) {
        return 'A required microphone or camera could not be found.';
    }

    return error instanceof Error
        ? error.message
        : 'The selected recording sources could not be started.';
}

export const MultiRecordingModal: React.FC<
    MultiRecordingModalProps
> = ({
    open,
    kinds,
    onClose,
    onRecorded,
}) => {
        const [status, setStatus] = useState<Status>('idle');
        const [elapsedMs, setElapsedMs] = useState(0);
        const [error, setError] = useState<string | null>(null);

        const streamsRef = useRef<
            Partial<Record<RecordingKind, MediaStream>>
        >({});

        const recordersRef = useRef<
            Partial<Record<RecordingKind, MediaRecorder>>
        >({});

        const chunksRef = useRef<
            Partial<Record<RecordingKind, Blob[]>>
        >({});

        const videoRefs = useRef<
            Partial<Record<RecordingKind, HTMLVideoElement | null>>
        >({});

        const cancelledRef = useRef(false);
        const startedAtRef = useRef<number | null>(null);

        const stopTracks = useCallback(() => {
            Object.values(streamsRef.current).forEach((stream) => {
                stream?.getTracks().forEach((track) => track.stop());
            });

            streamsRef.current = {};
        }, []);

        const clearRecorders = useCallback(() => {
            Object.values(recordersRef.current).forEach((recorder) => {
                if (!recorder) return;

                recorder.ondataavailable = null;
                recorder.onerror = null;
                recorder.onstop = null;

                if (recorder.state !== 'inactive') {
                    try {
                        recorder.stop();
                    } catch {
                        // Tracks are also stopped independently.
                    }
                }
            });

            recordersRef.current = {};
            chunksRef.current = {};
        }, []);

        useEffect(() => {
            if (!open || status !== 'recording') return;

            const update = () => {
                if (startedAtRef.current !== null) {
                    setElapsedMs(Date.now() - startedAtRef.current);
                }
            };

            const interval = window.setInterval(update, 250);
            return () => window.clearInterval(interval);
        }, [open, status]);

        useEffect(() => {
            for (const kind of kinds) {
                const video = videoRefs.current[kind];
                const stream = streamsRef.current[kind];

                if (!video || !stream || kind === 'audio') continue;

                video.srcObject = stream;
                void video.play().catch(() => {
                    // Browser may delay muted video preview playback.
                });
            }
        }, [kinds, status]);

        useEffect(() => {
            return () => {
                cancelledRef.current = true;
                clearRecorders();
                stopTracks();
            };
        }, [clearRecorders, stopTracks]);

        const startRecording = async () => {
            if (status !== 'idle' || kinds.length === 0) return;

            setError(null);
            setElapsedMs(0);
            cancelledRef.current = false;
            setStatus('requesting');

            if (typeof MediaRecorder === 'undefined') {
                setError('This browser does not support MediaRecorder.');
                setStatus('idle');
                return;
            }

            if (!navigator.mediaDevices) {
                setError('Media capture is unavailable in this browser or security context.');
                setStatus('idle');
                return;
            }

            if (
                kinds.includes('screen') &&
                typeof navigator.mediaDevices.getDisplayMedia !== 'function'
            ) {
                setError('This browser does not support screen capture.');
                setStatus('idle');
                return;
            }

            try {
                // Start all permission requests from this user interaction.
                // Camera and screen captures intentionally exclude audio.
                const requests = kinds.map(async (kind) => {
                    let stream: MediaStream;

                    if (kind === 'screen') {
                        stream = await navigator.mediaDevices.getDisplayMedia({
                            video: true,
                            audio: false,
                        });
                    } else if (kind === 'camera') {
                        stream = await navigator.mediaDevices.getUserMedia({
                            video: true,
                            audio: false,
                        });
                    } else {
                        stream = await navigator.mediaDevices.getUserMedia({
                            audio: true,
                        });
                    }

                    return { kind, stream };
                });

                const results = await Promise.allSettled(requests);

                const failures = results.filter(
                    (result) => result.status === 'rejected'
                );

                if (failures.length > 0) {
                    results.forEach((result) => {
                        if (result.status === 'fulfilled') {
                            result.value.stream.getTracks().forEach((track) => track.stop());
                        }
                    });

                    throw failures[0].status === 'rejected'
                        ? failures[0].reason
                        : new Error('Unable to acquire recording streams.');
                }

                if (cancelledRef.current) {
                    results.forEach((result) => {
                        if (result.status === 'fulfilled') {
                            result.value.stream.getTracks().forEach((track) => track.stop());
                        }
                    });
                    return;
                }

                const captured = results.map((result) =>
                    result.status === 'fulfilled' ? result.value : null
                ).filter(
                    (value): value is { kind: RecordingKind; stream: MediaStream } =>
                        value !== null
                );

                for (const { kind, stream } of captured) {
                    streamsRef.current[kind] = stream;
                    chunksRef.current[kind] = [];

                    const mimeType = getMimeType(kind);

                    const recorder = mimeType
                        ? new MediaRecorder(stream, { mimeType })
                        : new MediaRecorder(stream);

                    recordersRef.current[kind] = recorder;

                    recorder.ondataavailable = (event: BlobEvent) => {
                        if (event.data.size > 0) {
                            chunksRef.current[kind]?.push(event.data);
                        }
                    };

                    recorder.onerror = () => {
                        setError(`The ${kind} recorder encountered an error.`);
                    };

                    recorder.start(250);
                }

                startedAtRef.current = Date.now();
                setStatus('recording');
            } catch (captureError) {
                stopTracks();
                clearRecorders();
                setError(getErrorMessage(captureError));
                setStatus('idle');
            }
        };

        const stopRecording = async () => {
            if (status !== 'recording') return;

            setStatus('stopping');

            const recorded: RecordedSource[] = [];

            try {
                // Request every recorder to stop before awaiting any of them.
                const blobs = await Promise.all(
                    kinds.map((kind) => {
                        const recorder = recordersRef.current[kind];

                        if (!recorder) {
                            return Promise.resolve<Blob | null>(null);
                        }

                        return new Promise<Blob>((resolve, reject) => {
                            const mimeType =
                                recorder.mimeType ||
                                getMimeType(kind) ||
                                (kind === 'audio' ? 'audio/webm' : 'video/webm');

                            recorder.onstop = () => {
                                resolve(
                                    new Blob(chunksRef.current[kind] ?? [], {
                                        type: mimeType,
                                    })
                                );
                            };

                            recorder.onerror = () => {
                                reject(new Error(`${kind} recording failed.`));
                            };

                            if (recorder.state === 'inactive') {
                                resolve(
                                    new Blob(chunksRef.current[kind] ?? [], {
                                        type: mimeType,
                                    })
                                );
                            } else {
                                recorder.stop();
                            }
                        });
                    })
                );

                for (let index = 0; index < kinds.length; index++) {
                    const kind = kinds[index];
                    const blob = blobs[index];

                    if (!blob || blob.size === 0) {
                        throw new Error(`${kind} recording produced an empty file.`);
                    }

                    const mimeType =
                        blob.type ||
                        (kind === 'audio' ? 'audio/webm' : 'video/webm');

                    const extension = mimeType.toLowerCase().includes('mp4')
                        ? 'mp4'
                        : 'webm';

                    recorded.push({
                        kind,
                        file: new File(
                            [blob],
                            makeFileName(kind, extension),
                            { type: mimeType }
                        ),
                    });
                }

                await onRecorded(recorded);
            } catch (stopError) {
                setError(getErrorMessage(stopError));
            } finally {
                clearRecorders();
                stopTracks();
                startedAtRef.current = null;
                setElapsedMs(0);
                setStatus('idle');

                if (!cancelledRef.current) {
                    onClose();
                }
            }
        };

        const cancelRecording = () => {
            cancelledRef.current = true;

            clearRecorders();

            try {
                stopTracks();
            } finally {
                startedAtRef.current = null;
                setElapsedMs(0);
                setStatus('idle');
                onClose();
            }
        };

        if (!open) return null;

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
                    aria-labelledby="multi-recording-title"
                    onClick={(event) => event.stopPropagation()}
                >
                    <h3 id="multi-recording-title" className="dashboard-confirm-title">
                        Simultaneous recording
                    </h3>

                    <p className="dashboard-confirm-body">
                        All selected sources start and stop together. Camera and screen
                        recordings contain video only; microphone audio is recorded
                        separately.
                    </p>

                    <div className="dashboard-recording-timer dashboard-mono">
                        {formatTimer(elapsedMs)}
                    </div>

                    <div className="dashboard-multi-recording-previews">
                        {kinds.map((kind) => (
                            <div key={kind} className="dashboard-multi-recording-preview">
                                <strong>{kind === 'audio'
                                    ? 'Microphone'
                                    : kind === 'camera'
                                        ? 'Camera'
                                        : 'Screen'}</strong>

                                {kind === 'audio' ? (
                                    <div className="dashboard-recording-audio-preview">
                                        Microphone capture
                                    </div>
                                ) : (
                                    <video
                                        ref={(element) => {
                                            videoRefs.current[kind] = element;
                                            if (element && streamsRef.current[kind]) {
                                                element.srcObject = streamsRef.current[kind] ?? null;
                                            }
                                        }}
                                        muted
                                        playsInline
                                        autoPlay
                                    />
                                )}
                            </div>
                        ))}
                    </div>

                    {error && (
                        <div className="dashboard-recording-error" role="alert">
                            {error}
                        </div>
                    )}

                    <div className="dashboard-recording-actions">
                        <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={cancelRecording}
                            disabled={status === 'stopping'}
                        >
                            Cancel
                        </button>

                        {status === 'idle' && (
                            <button
                                type="button"
                                className="btn-primary btn-sm"
                                onClick={() => void startRecording()}
                            >
                                Start all recordings
                            </button>
                        )}

                        {status === 'requesting' && (
                            <button type="button" className="btn-secondary btn-sm" disabled>
                                Requesting permissions...
                            </button>
                        )}

                        {status === 'recording' && (
                            <button
                                type="button"
                                className="btn-danger btn-sm"
                                onClick={() => void stopRecording()}
                            >
                                Stop all recordings
                            </button>
                        )}

                        {status === 'stopping' && (
                            <button type="button" className="btn-secondary btn-sm" disabled>
                                Saving...
                            </button>
                        )}
                    </div>
                </div>
            </div>
        );
    };