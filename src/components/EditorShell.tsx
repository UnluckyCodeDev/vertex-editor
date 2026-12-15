import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MediaAsset, MediaType, TimelineClip, VideoProject } from '../types/project';
import { loadMediaFile, saveMediaFile } from '../storage/opfs';
import { exportRawProjectBundle } from '../storage/bundle';
import { createNextTrack, DEFAULT_CLIP_TRANSFORM, DEFAULT_PIXELS_PER_SEC, getAspectRatioDimensions, getClipStageRect, getTrackIdAtClientY, moveClipOnTimeline, pxToSec, secToPx, getTimecodeLabelStepSec, formatRulerTickLabel } from '../timeline/timelineUtils';
import { DEFAULT_TEXT_OVERLAY_STYLE, drawTextOverlayOnCanvas } from '../effects/textOverlay';
import type { OverlayPosition } from '../effects/textOverlay';
import { computeEffectiveClipOpacity, DEFAULT_TRANSITION_CONFIG } from '../effects/transitions';
import type { TransitionType } from '../effects/transitions';
import { createDefaultEnvelopes, extractWaveformPeaks } from '../timeline/envelopeUtils';
import { Icon } from './Icons';

interface EditorShellProps {
    project: VideoProject;
    onUpdateProject: (updated: VideoProject) => Promise<void>;
    onCloseToDashboard: () => void;
    onGoToExport: () => void;
}

type GizmoHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

interface HistorySnapshot {
    clips: TimelineClip[];
}

const TRACK_HEADER_WIDTH = 180;

function detectMediaType(mime: string): MediaType {
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    return 'image';
}

function formatTime(sec: number): string {
    const safe = Math.max(0, sec);
    const mins = Math.floor(safe / 60);
    const rem = safe % 60;
    return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

function formatBadgeDuration(sec?: number): string {
    if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
    const total = Math.round(sec);
    const mins = Math.floor(total / 60);
    const rem = total % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const EditorShell: React.FC<EditorShellProps> = ({
    project,
    onUpdateProject,
    onCloseToDashboard,
    onGoToExport,
}) => {
    const [title, setTitle] = useState(project.name);
    const [status, setStatus] = useState('Saved locally');
    const [playheadSec, setPlayheadSec] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
    const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);

    const [showAudioSound, setShowAudioSound] = useState(true);
    const [showAudioLevel, setShowAudioLevel] = useState(false);
    const [showOpacityLevel, setShowOpacityLevel] = useState(false);
    const [waveformMap, setWaveformMap] = useState<Record<string, number[]>>({});
    const [filmstripMap, setFilmstripMap] = useState<Record<string, string[]>>({});

    // Local live clips mirror so dragging/scrubbing never stutters
    const [liveClips, setLiveClips] = useState<TimelineClip[]>(project.clips);
    const liveClipsRef = useRef<TimelineClip[]>(project.clips);
    const projectRef = useRef<VideoProject>(project);
    projectRef.current = project;

    useEffect(() => {
        setLiveClips(project.clips);
        liveClipsRef.current = project.clips;
    }, [project.id, project.clips]);

    // Video poster thumbnails & durations keyed by assetId
    const [videoThumbs, setVideoThumbs] = useState<Record<string, string>>({});
    const [mediaDurations, setMediaDurations] = useState<Record<string, number>>({});

    // Centralized Undo / Redo stacks
    const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
    const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
    const gestureStartClipsRef = useRef<TimelineClip[] | null>(null);

    // Playhead scrubbing state
    const [isScrubbingPlayhead, setIsScrubbingPlayhead] = useState(false);
    const rulerRef = useRef<HTMLDivElement | null>(null);
    const tracksScrollRef = useRef<HTMLDivElement | null>(null);
    const trackRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

    // Timeline clip drag state
    const [draggingClipId, setDraggingClipId] = useState<string | null>(null);
    const [pixelsPerSec, setPixelsPerSec] = useState<number>(DEFAULT_PIXELS_PER_SEC);
    const [binWidthPx, setBinWidthPx] = useState(380);
    const [timelineHeightPx, setTimelineHeightPx] = useState(() =>
        Math.max(210, Math.round(window.innerHeight * 0.44))
    );
    const [resizingPanel, setResizingPanel] = useState<'bin' | 'timeline' | null>(null);
    const editorLayoutRef = useRef<HTMLDivElement | null>(null);

    const resizeStartRef = useRef<{
        panel: 'bin' | 'timeline';
        startX: number;
        startY: number;
        startValue: number;
    } | null>(null);

    useEffect(() => {
        if (!resizingPanel) return;

        const onMouseMove = (e: MouseEvent) => {
            const origin = resizeStartRef.current;
            if (!origin) return;

            if (origin.panel === 'bin') {
                const deltaX = e.clientX - origin.startX;
                setBinWidthPx(Math.min(640, Math.max(260, origin.startValue + deltaX)));
            } else if (origin.panel === 'timeline') {
                // Dragging up (-deltaY) makes timeline taller; dragging down (+deltaY) makes it shorter
                const deltaY = e.clientY - origin.startY;
                const maxH = Math.max(200, Math.round(window.innerHeight * 0.72));
                setTimelineHeightPx(
                    Math.min(maxH, Math.max(170, origin.startValue - deltaY))
                );
            }
        };

        const onMouseUp = () => {
            resizeStartRef.current = null;
            setResizingPanel(null);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [resizingPanel]);
    const clipDragOriginRef = useRef<{
        clipId: string;
        trackId: string;
        initialClientX: number;
        initialStartSec: number;
    } | null>(null);

    // Preview canvas gizmo drag state
    const [gizmoDrag, setGizmoDrag] = useState<{
        clipId: string;
        handle: GizmoHandle;
        startClientX: number;
        startClientY: number;
        origX: number;
        origY: number;
        origScale: number;
    } | null>(null);

    // Object URLs & HTML media elements cached per assetId
    const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
    const videoElsRef = useRef<Record<string, HTMLVideoElement>>({});
    const audioElsRef = useRef<Record<string, HTMLAudioElement>>({});
    const imgElsRef = useRef<Record<string, HTMLImageElement>>({});
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const stageBoxRef = useRef<HTMLDivElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const canvasDims = useMemo(
        () => getAspectRatioDimensions(project.aspectRatio),
        [project.aspectRatio]
    );

    useEffect(() => {
        setTitle(project.name);
    }, [project.id, project.name]);

    // Hydrate OPFS media into Object URLs & extract thumbnails/durations
    useEffect(() => {
        let cancelled = false;
        const createdUrls: string[] = [];

        (async () => {
            const nextMap: Record<string, string> = {};
            const nextThumbs: Record<string, string> = {};
            const nextDurations: Record<string, number> = {};
            const nextWaveforms: Record<string, number[]> = {};
            const nextFilmstrips: Record<string, string[]> = {};

            for (const asset of project.assets) {
                try {
                    const file = await loadMediaFile(project.id, asset.id);
                    const url = URL.createObjectURL(file);
                    createdUrls.push(url);
                    nextMap[asset.id] = url;

                    if (asset.type === 'video') {
                        const peaks = await extractWaveformPeaks(file, 72);
                        nextWaveforms[asset.id] = peaks;

                        await new Promise<void>((resolve) => {
                            const probe = document.createElement('video');
                            probe.src = url;
                            probe.muted = true;
                            probe.preload = 'metadata';
                            const frames: string[] = [];
                            const sampleTimes: number[] = [];

                            probe.onloadedmetadata = () => {
                                const dur = probe.duration || 0;
                                nextDurations[asset.id] = dur;
                                const count = 6;
                                for (let i = 0; i < count; i++) {
                                    sampleTimes.push(Number(((dur * i) / count + 0.1).toFixed(2)));
                                }
                                probe.currentTime = Math.min(0.5, Math.max(0, dur * 0.1));
                            };

                            let idx = 0;
                            probe.onseeked = () => {
                                try {
                                    const c = document.createElement('canvas');
                                    c.width = 120;
                                    c.height = 68;
                                    const g = c.getContext('2d');
                                    if (g) {
                                        g.drawImage(probe, 0, 0, c.width, c.height);
                                        const dataUrl = c.toDataURL('image/jpeg', 0.65);
                                        if (idx === 0) nextThumbs[asset.id] = dataUrl;
                                        frames.push(dataUrl);
                                    }
                                } catch {
                                    // Ignore frame capture errors
                                }
                                idx += 1;
                                if (idx < sampleTimes.length && sampleTimes[idx] < (probe.duration || 0)) {
                                    probe.currentTime = sampleTimes[idx];
                                } else {
                                    nextFilmstrips[asset.id] = frames;
                                    resolve();
                                }
                            };

                            probe.onerror = () => resolve();
                        });
                    } else if (asset.type === 'audio') {
                        nextWaveforms[asset.id] = await extractWaveformPeaks(file, 72);
                        await new Promise<void>((resolve) => {
                            const aud = document.createElement('audio');
                            aud.src = url;
                            aud.preload = 'metadata';
                            aud.onloadedmetadata = () => {
                                nextDurations[asset.id] = aud.duration || 0;
                                resolve();
                            };
                            aud.onerror = () => resolve();
                        });
                    }
                } catch {
                    // Ignore missing OPFS file
                }
            }

            if (!cancelled) {
                setMediaUrls(nextMap);
                setVideoThumbs((prev) => ({ ...prev, ...nextThumbs }));
                setMediaDurations((prev) => ({ ...prev, ...nextDurations }));
                setFilmstripMap((prev) => ({ ...prev, ...nextFilmstrips }));
                setWaveformMap((prev) => ({ ...prev, ...nextWaveforms }));
            } else {
                createdUrls.forEach((u) => URL.revokeObjectURL(u));
            }
        })();

        return () => {
            cancelled = true;
            createdUrls.forEach((u) => URL.revokeObjectURL(u));
        };
    }, [project.id, project.assets]);

    const totalDuration = useMemo(() => {
        const maxEnd = liveClips.reduce(
            (acc, c) => Math.max(acc, c.startSec + c.durationSec),
            0
        );
        return Math.max(30, Math.ceil(maxEnd + 10));
    }, [liveClips]);

    const selectedClip = useMemo(
        () => liveClips.find((c) => c.id === selectedClipId) ?? null,
        [liveClips, selectedClipId]
    );

    // Push a single undo snapshot when a discrete or completed gesture finishes
    const recordSnapshotAndSave = useCallback(
        async (beforeClips: TimelineClip[], afterClips: TimelineClip[]) => {
            const changed = JSON.stringify(beforeClips) !== JSON.stringify(afterClips);
            liveClipsRef.current = afterClips;
            setLiveClips(afterClips);

            if (changed) {
                setUndoStack((prev) => [...prev.slice(-49), { clips: beforeClips }]);
                setRedoStack([]);
            }

            setStatus('Saving...');
            await onUpdateProject({ ...projectRef.current, clips: afterClips });
            setStatus('Saved locally');
        },
        [onUpdateProject]
    );

    const commitClips = useCallback(
        async (nextClips: TimelineClip[], recordHistory = true) => {
            const prevClips = liveClipsRef.current;
            if (recordHistory) {
                await recordSnapshotAndSave(prevClips, nextClips);
            } else {
                liveClipsRef.current = nextClips;
                setLiveClips(nextClips);
                setStatus('Saving...');
                await onUpdateProject({ ...projectRef.current, clips: nextClips });
                setStatus('Saved locally');
            }
        },
        [onUpdateProject, recordSnapshotAndSave]
    );

    const handleUndo = useCallback(async () => {
        if (undoStack.length === 0) return;
        const previous = undoStack[undoStack.length - 1];
        const currentClips = liveClipsRef.current;

        setUndoStack((prev) => prev.slice(0, -1));
        setRedoStack((prev) => [{ clips: currentClips }, ...prev]);
        liveClipsRef.current = previous.clips;
        setLiveClips(previous.clips);
        setStatus('Undoing...');
        await onUpdateProject({ ...projectRef.current, clips: previous.clips });
        setStatus('Saved locally');
    }, [undoStack, onUpdateProject]);

    const handleRedo = useCallback(async () => {
        if (redoStack.length === 0) return;
        const next = redoStack[0];
        const currentClips = liveClipsRef.current;

        setRedoStack((prev) => prev.slice(1));
        setUndoStack((prev) => [...prev, { clips: currentClips }]);
        liveClipsRef.current = next.clips;
        setLiveClips(next.clips);
        setStatus('Redoing...');
        await onUpdateProject({ ...projectRef.current, clips: next.clips });
        setStatus('Saved locally');
    }, [redoStack, onUpdateProject]);

    // Keyboard shortcuts: Space, Delete/Backspace, Ctrl/Cmd+Z, Ctrl/Cmd+Y
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
                return;
            }

            if (e.code === 'Space') {
                e.preventDefault();
                setIsPlaying((p) => !p);
            } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedClipId) {
                e.preventDefault();
                const clip = liveClipsRef.current.find((c) => c.id === selectedClipId);
                const track = clip
                    ? projectRef.current.tracks.find((t) => t.id === clip.trackId)
                    : undefined;
                if (track?.locked) return;
                void commitClips(
                    liveClipsRef.current.filter((c) => c.id !== selectedClipId),
                    true
                );
                setSelectedClipId(null);
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) void handleRedo();
                else void handleUndo();
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                void handleRedo();
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedClipId, commitClips, handleUndo, handleRedo]);

    // Smooth playhead scrubbing via window mousemove / mouseup
    const updatePlayheadFromClientX = useCallback(
        (clientX: number) => {
            const rulerEl = rulerRef.current;
            const rect = rulerEl?.getBoundingClientRect();
            const scrollLeft = tracksScrollRef.current?.scrollLeft ?? 0;
            const baseLeft = rect ? rect.left + TRACK_HEADER_WIDTH : TRACK_HEADER_WIDTH;
            const rawPx = clientX - baseLeft + scrollLeft;
            const nextSec = Math.min(
                totalDuration,
                Math.max(0, pxToSec(rawPx, pixelsPerSec))
            );
            setPlayheadSec(Number(nextSec.toFixed(3)));
        },
        [totalDuration, pixelsPerSec]
    );

    useEffect(() => {
        if (!isScrubbingPlayhead) return;

        const onMouseMove = (e: MouseEvent) => {
            updatePlayheadFromClientX(e.clientX);
        };

        const onMouseUp = () => {
            setIsScrubbingPlayhead(false);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [isScrubbingPlayhead, updatePlayheadFromClientX]);

    // Smooth clip dragging (horizontal snap + vertical track switch)
    useEffect(() => {
        if (!draggingClipId) return;

        const onMouseMove = (e: MouseEvent) => {
            const origin = clipDragOriginRef.current;
            if (!origin) return;

            const deltaPx = e.clientX - origin.initialClientX;
            const nextStart = origin.initialStartSec + pxToSec(deltaPx, pixelsPerSec);

            const rowBounds = projectRef.current.tracks
                .map((t) => {
                    const el = trackRowRefs.current[t.id];
                    if (!el) return null;
                    const r = el.getBoundingClientRect();
                    return { trackId: t.id, top: r.top, bottom: r.bottom };
                })
                .filter((x): x is { trackId: string; top: number; bottom: number } => x !== null);

            const targetTrackId = getTrackIdAtClientY(
                projectRef.current.tracks,
                rowBounds,
                e.clientY,
                origin.trackId
            );

            const updated = moveClipOnTimeline(
                liveClipsRef.current,
                origin.clipId,
                nextStart,
                targetTrackId,
                0.25
            );
            liveClipsRef.current = updated;
            setLiveClips(updated);
        };

        const onMouseUp = () => {
            const beforeClips = gestureStartClipsRef.current;
            const afterClips = liveClipsRef.current;
            clipDragOriginRef.current = null;
            gestureStartClipsRef.current = null;
            setDraggingClipId(null);

            if (beforeClips) {
                void recordSnapshotAndSave(beforeClips, afterClips);
            }
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [draggingClipId, recordSnapshotAndSave]);

    // Preview canvas gizmo drag & resize (commits undo snapshot on mouseup)
    useEffect(() => {
        if (!gizmoDrag) return;

        const onMouseMove = (e: MouseEvent) => {
            const dx = e.clientX - gizmoDrag.startClientX;
            const dy = e.clientY - gizmoDrag.startClientY;
            const cRect = canvasRef.current?.getBoundingClientRect();
            const stageW = Math.max(200, cRect?.width || canvasDims.width);
            const stageH = Math.max(200, cRect?.height || canvasDims.height);

            const nextClips = liveClipsRef.current.map((clip) => {
                if (clip.id !== gizmoDrag.clipId) return clip;
                const currentTr = clip.transform ?? DEFAULT_CLIP_TRANSFORM;

                if (gizmoDrag.handle === 'move') {
                    const nextX = Math.min(0.95, Math.max(0.05, gizmoDrag.origX + dx / stageW));
                    const nextY = Math.min(0.95, Math.max(0.05, gizmoDrag.origY + dy / stageH));
                    return {
                        ...clip,
                        transform: {
                            ...currentTr,
                            x: Number(nextX.toFixed(3)),
                            y: Number(nextY.toFixed(3)),
                        },
                    };
                }

                const deltaMagnitude =
                    gizmoDrag.handle === 'nw' || gizmoDrag.handle === 'w'
                        ? -dx
                        : gizmoDrag.handle === 'n'
                            ? -dy
                            : gizmoDrag.handle === 'sw'
                                ? (dy - dx) * 0.5
                                : gizmoDrag.handle === 'ne'
                                    ? (dx - dy) * 0.5
                                    : Math.max(dx, dy);

                const nextScale = Math.min(
                    3,
                    Math.max(0.15, gizmoDrag.origScale + deltaMagnitude / 140)
                );

                return {
                    ...clip,
                    transform: {
                        ...currentTr,
                        scale: Number(nextScale.toFixed(2)),
                    },
                };
            });

            liveClipsRef.current = nextClips;
            setLiveClips(nextClips);
        };

        const onMouseUp = () => {
            const beforeClips = gestureStartClipsRef.current;
            const afterClips = liveClipsRef.current;
            gestureStartClipsRef.current = null;
            setGizmoDrag(null);

            if (beforeClips) {
                void recordSnapshotAndSave(beforeClips, afterClips);
            }
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [gizmoDrag, canvasDims, recordSnapshotAndSave]);

    const [envelopeDrag, setEnvelopeDrag] = useState<{
        clipId: string;
        mode: 'audio' | 'opacity';
        pointId: string | null; // null when dragging a segment between two points
        startClientY: number;
        initialPoints: Array<{ id: string; timeRatio: number; value: number }>;
        maxValue: number;
    } | null>(null);

    useEffect(() => {
        if (!envelopeDrag) return;

        const onMouseMove = (e: MouseEvent) => {
            const deltaY = e.clientY - envelopeDrag.startClientY;
            // Moving up (-deltaY) increases value; moving down (+deltaY) decreases value
            const deltaVal = (-deltaY / 44) * envelopeDrag.maxValue;

            const nextClips = liveClipsRef.current.map((c) => {
                if (c.id !== envelopeDrag.clipId) return c;
                const currentEnv = c.envelopes ?? createDefaultEnvelopes(c.volume, c.opacity);

                const updatedPoints = envelopeDrag.initialPoints.map((pt) => {
                    if (envelopeDrag.pointId && pt.id !== envelopeDrag.pointId) return pt;
                    const clamped = Math.min(
                        envelopeDrag.maxValue,
                        Math.max(0, pt.value + deltaVal)
                    );
                    return { ...pt, value: Number(clamped.toFixed(2)) };
                });

                return {
                    ...c,
                    envelopes:
                        envelopeDrag.mode === 'audio'
                            ? { ...currentEnv, audioPoints: updatedPoints }
                            : { ...currentEnv, opacityPoints: updatedPoints },
                };
            });

            liveClipsRef.current = nextClips;
            setLiveClips(nextClips);
        };

        const onMouseUp = () => {
            const beforeClips = gestureStartClipsRef.current;
            const afterClips = liveClipsRef.current;
            gestureStartClipsRef.current = null;
            setEnvelopeDrag(null);

            if (beforeClips) {
                void recordSnapshotAndSave(beforeClips, afterClips);
            }
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [envelopeDrag, recordSnapshotAndSave]);

    // Playback timer loop
    useEffect(() => {
        if (!isPlaying) return;
        let lastTime = performance.now();
        let rafId = 0;

        const tick = (now: number) => {
            const dt = (now - lastTime) / 1000;
            lastTime = now;
            setPlayheadSec((prev) => {
                const next = prev + dt;
                if (next >= totalDuration) {
                    setIsPlaying(false);
                    return totalDuration;
                }
                return next;
            });
            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [isPlaying, totalDuration]);

    // Compute screen-space overlay box for active gizmo handles on selectedClip
    const selectedGizmoScreenRect = useMemo(() => {
        if (!selectedClip || !canvasRef.current || !stageBoxRef.current) return null;
        const activeAtPlayhead =
            playheadSec >= selectedClip.startSec &&
            playheadSec <= selectedClip.startSec + selectedClip.durationSec;
        if (!activeAtPlayhead) return null;

        const asset = project.assets.find((a) => a.id === selectedClip.assetId);
        if (!asset || asset.type === 'audio') return null;

        let natW = canvasDims.width;
        let natH = canvasDims.height;
        if (asset.type === 'video') {
            const vid = videoElsRef.current[asset.id];
            if (vid?.videoWidth) {
                natW = vid.videoWidth;
                natH = vid.videoHeight;
            }
        } else if (asset.type === 'image') {
            const img = imgElsRef.current[asset.id];
            if (img?.naturalWidth) {
                natW = img.naturalWidth;
                natH = img.naturalHeight;
            }
        }

        const rect = getClipStageRect(
            selectedClip,
            natW,
            natH,
            canvasDims.width,
            canvasDims.height
        );

        const canvasEl = canvasRef.current;
        const boxEl = stageBoxRef.current;
        const cRect = canvasEl.getBoundingClientRect();
        const bRect = boxEl.getBoundingClientRect();

        const scaleX = cRect.width / canvasDims.width;
        const scaleY = cRect.height / canvasDims.height;

        return {
            left: cRect.left - bRect.left + rect.x * scaleX,
            top: cRect.top - bRect.top + rect.y * scaleY,
            width: rect.width * scaleX,
            height: rect.height * scaleY,
        };
    }, [selectedClip, playheadSec, project.assets, canvasDims, liveClips]);

    // Render active clips (or clicked bin item preview) onto canvas & sync audio
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const width = canvas.width;
        const height = canvas.height;
        ctx.fillStyle = '#070a0e';
        ctx.fillRect(0, 0, width, height);

        const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
        const assetMap = new Map(project.assets.map((a) => [a.id, a]));
        const orderedTracks = [...project.tracks].reverse();

        let renderedAnyTimelineClip = false;

        for (const track of orderedTracks) {
            if (track.muted) continue;
            const trackClips = liveClips.filter(
                (c) =>
                    c.trackId === track.id &&
                    playheadSec >= c.startSec &&
                    playheadSec <= c.startSec + c.durationSec
            );

            for (const clip of trackClips) {
                const asset = assetMap.get(clip.assetId);
                if (!asset) continue;
                renderedAnyTimelineClip = true;

                const localTime = clip.inPointSec + (playheadSec - clip.startSec);
                const transitionCfg = clip.transition ?? DEFAULT_TRANSITION_CONFIG;
                const { opacity: effectiveOpacity, dipBlackAlpha } = computeEffectiveClipOpacity(
                    clip.opacity,
                    clip.startSec,
                    clip.durationSec,
                    playheadSec,
                    transitionCfg
                );

                if (asset.type === 'video') {
                    const vid = videoElsRef.current[asset.id];
                    if (vid && vid.readyState >= 2) {
                        if (!isPlaying && Math.abs(vid.currentTime - localTime) > 0.08) {
                            vid.currentTime = localTime;
                        }
                        const rect = getClipStageRect(
                            clip,
                            vid.videoWidth || width,
                            vid.videoHeight || height,
                            width,
                            height
                        );
                        ctx.save();
                        ctx.globalAlpha = effectiveOpacity;
                        ctx.drawImage(vid, rect.x, rect.y, rect.width, rect.height);
                        ctx.restore();
                    }
                } else if (asset.type === 'image') {
                    const img = imgElsRef.current[asset.id];
                    if (img && img.complete) {
                        const rect = getClipStageRect(
                            clip,
                            img.naturalWidth || width,
                            img.naturalHeight || height,
                            width,
                            height
                        );
                        ctx.save();
                        ctx.globalAlpha = effectiveOpacity;
                        ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height);
                        ctx.restore();
                    }
                }

                if (dipBlackAlpha > 0) {
                    ctx.save();
                    ctx.globalAlpha = dipBlackAlpha;
                    ctx.fillStyle = '#000000';
                    ctx.fillRect(0, 0, width, height);
                    ctx.restore();
                }

                if (clip.label) {
                    drawTextOverlayOnCanvas(
                        ctx,
                        clip.label,
                        width,
                        height,
                        effectiveOpacity,
                        clip.overlayStyle ?? DEFAULT_TEXT_OVERLAY_STYLE
                    );
                }
            }
        }

        if (!renderedAnyTimelineClip && previewAssetId) {
            const previewAsset = assetMap.get(previewAssetId);
            if (previewAsset?.type === 'image') {
                const img = imgElsRef.current[previewAsset.id];
                if (img?.complete) {
                    const fit = Math.min(
                        1,
                        width / Math.max(1, img.naturalWidth || width),
                        height / Math.max(1, img.naturalHeight || height)
                    );
                    const dw = (img.naturalWidth || width) * fit;
                    const dh = (img.naturalHeight || height) * fit;
                    ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
                }
            } else if (previewAsset?.type === 'video') {
                const vid = videoElsRef.current[previewAsset.id];
                if (vid && vid.readyState >= 2) {
                    const fit = Math.min(
                        1,
                        width / Math.max(1, vid.videoWidth || width),
                        height / Math.max(1, vid.videoHeight || height)
                    );
                    const dw = (vid.videoWidth || width) * fit;
                    const dh = (vid.videoHeight || height) * fit;
                    ctx.drawImage(vid, (width - dw) / 2, (height - dh) / 2, dw, dh);
                }
            }
        }

        for (const asset of project.assets) {
            if (asset.type !== 'audio') continue;
            const aud = audioElsRef.current[asset.id];
            if (!aud) continue;

            const activeAudioClip = liveClips.find((c) => {
                const tr = trackMap.get(c.trackId);
                return (
                    c.assetId === asset.id &&
                    !tr?.muted &&
                    playheadSec >= c.startSec &&
                    playheadSec <= c.startSec + c.durationSec
                );
            });

            if (activeAudioClip && isPlaying) {
                aud.volume = Math.min(1, Math.max(0, activeAudioClip.volume));
                if (
                    Math.abs(
                        aud.currentTime -
                        (activeAudioClip.inPointSec + (playheadSec - activeAudioClip.startSec))
                    ) > 0.15
                ) {
                    aud.currentTime =
                        activeAudioClip.inPointSec + (playheadSec - activeAudioClip.startSec);
                }
                if (aud.paused) void aud.play().catch(() => { });
            } else if (!aud.paused) {
                aud.pause();
            }
        }
    }, [
        playheadSec,
        isPlaying,
        liveClips,
        project.tracks,
        project.assets,
        previewAssetId,
        canvasDims,
    ]);

    const handleAddMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        setStatus('Storing media in OPFS...');

        const addedAssets: MediaAsset[] = [];
        for (const file of files) {
            const assetId = crypto.randomUUID();
            const opfsPath = await saveMediaFile(project.id, assetId, file);
            addedAssets.push({
                id: assetId,
                name: file.name,
                type: detectMediaType(file.type),
                mimeType: file.type || 'application/octet-stream',
                size: file.size,
                opfsPath,
                addedAt: Date.now(),
            });
        }

        const updated = {
            ...project,
            assets: [...project.assets, ...addedAssets],
        };
        await onUpdateProject(updated);
        if (addedAssets[0]) {
            setPreviewAssetId(addedAssets[0].id);
        }
        setStatus('Saved locally');
        e.target.value = '';
    };

    const handlePlaceAssetOnTimeline = async (asset: MediaAsset) => {
        const targetTrack =
            asset.type === 'audio'
                ? project.tracks.find((t) => t.kind === 'audio')
                : project.tracks.find((t) => t.kind === 'video') ?? project.tracks[0];

        if (!targetTrack) return;

        const existingOnTrack = liveClipsRef.current.filter(
            (c) => c.trackId === targetTrack.id
        );
        const endOfTrack = existingOnTrack.reduce(
            (max, c) => Math.max(max, c.startSec + c.durationSec),
            0
        );

        const measuredDur = mediaDurations[asset.id];
        const defaultDur =
            asset.type === 'image'
                ? 5
                : measuredDur && measuredDur > 0
                    ? Number(Math.min(30, measuredDur).toFixed(2))
                    : 8;

        const newClip: TimelineClip = {
            id: crypto.randomUUID(),
            assetId: asset.id,
            trackId: targetTrack.id,
            startSec: Number(Math.max(playheadSec, endOfTrack).toFixed(2)),
            durationSec: defaultDur,
            inPointSec: 0,
            opacity: 1,
            volume: 1,
            label: asset.name.replace(/\.[^.]+$/, ''),
            transform: { ...DEFAULT_CLIP_TRANSFORM },
        };

        await commitClips([...liveClipsRef.current, newClip], true);
        setSelectedClipId(newClip.id);
    };

    const handleSplitSelectedAtPlayhead = async () => {
        if (!selectedClip) return;
        const ownerTrack = project.tracks.find((t) => t.id === selectedClip.trackId);
        if (ownerTrack?.locked) {
            alert('This track is locked.');
            return;
        }

        const splitOffset = playheadSec - selectedClip.startSec;
        if (splitOffset <= 0.1 || splitOffset >= selectedClip.durationSec - 0.1) {
            alert('Move the playhead inside the selected clip to split it.');
            return;
        }

        const firstHalf: TimelineClip = {
            ...selectedClip,
            durationSec: Number(splitOffset.toFixed(2)),
        };

        const secondHalf: TimelineClip = {
            ...selectedClip,
            id: crypto.randomUUID(),
            startSec: Number((selectedClip.startSec + splitOffset).toFixed(2)),
            durationSec: Number((selectedClip.durationSec - splitOffset).toFixed(2)),
            inPointSec: Number((selectedClip.inPointSec + splitOffset).toFixed(2)),
        };

        const next = liveClipsRef.current.flatMap((c) =>
            c.id === selectedClip.id ? [firstHalf, secondHalf] : [c]
        );
        await commitClips(next, true);
        setSelectedClipId(secondHalf.id);
    };

    const handleDeleteSelectedClip = async () => {
        if (!selectedClip) return;
        const ownerTrack = project.tracks.find((t) => t.id === selectedClip.trackId);
        if (ownerTrack?.locked) {
            alert('This track is locked.');
            return;
        }
        await commitClips(
            liveClipsRef.current.filter((c) => c.id !== selectedClip.id),
            true
        );
        setSelectedClipId(null);
    };

    // Live update during slider drag without recording every micro-tick
    const previewSelectedClipPatch = (patch: Partial<TimelineClip>) => {
        if (!selectedClipId) return;
        const ownerTrack = project.tracks.find((t) => {
            const clip = liveClipsRef.current.find((c) => c.id === selectedClipId);
            return clip ? t.id === clip.trackId : false;
        });
        if (ownerTrack?.locked) return;

        if (!gestureStartClipsRef.current) {
            gestureStartClipsRef.current = liveClipsRef.current;
        }

        const next = liveClipsRef.current.map((c) =>
            c.id === selectedClipId ? { ...c, ...patch } : c
        );
        liveClipsRef.current = next;
        setLiveClips(next);
    };

    // Commit slider or discrete edit and push a single undo step
    const commitSelectedClipPatch = async (patch: Partial<TimelineClip>) => {
        if (!selectedClipId) return;
        const ownerTrack = project.tracks.find((t) => {
            const clip = liveClipsRef.current.find((c) => c.id === selectedClipId);
            return clip ? t.id === clip.trackId : false;
        });
        if (ownerTrack?.locked) return;

        const beforeClips = gestureStartClipsRef.current ?? liveClipsRef.current;
        const afterClips = liveClipsRef.current.map((c) =>
            c.id === selectedClipId ? { ...c, ...patch } : c
        );
        gestureStartClipsRef.current = null;
        await recordSnapshotAndSave(beforeClips, afterClips);
    };

    const handleToggleTrackFlag = async (
        trackId: string,
        field: 'muted' | 'locked'
    ) => {
        const nextTracks = project.tracks.map((t) =>
            t.id === trackId ? { ...t, [field]: !t[field] } : t
        );
        await onUpdateProject({ ...project, tracks: nextTracks });
    };

    const handleAddTrack = async () => {
        const nextTracks = [...project.tracks, createNextTrack(project.tracks)];
        await onUpdateProject({ ...project, tracks: nextTracks });
    };

    const startGizmoDrag = (e: React.MouseEvent, handle: GizmoHandle) => {
        if (!selectedClip) return;
        const ownerTrack = project.tracks.find((t) => t.id === selectedClip.trackId);
        if (ownerTrack?.locked) return;

        e.stopPropagation();
        gestureStartClipsRef.current = liveClipsRef.current;
        const tr = selectedClip.transform ?? DEFAULT_CLIP_TRANSFORM;
        setGizmoDrag({
            clipId: selectedClip.id,
            handle,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origX: tr.x,
            origY: tr.y,
            origScale: tr.scale,
        });
    };

    return (
        <div ref={editorLayoutRef}
            className="editor-layout"
            style={{ gridTemplateRows: `50px 1fr 2px ${timelineHeightPx}px` }}>
            {/* Hidden media elements used for canvas & audio sync */}
            <div style={{ display: 'none' }}>
                {project.assets.map((asset) => {
                    const url = mediaUrls[asset.id];
                    if (!url) return null;
                    if (asset.type === 'video') {
                        return (
                            <video
                                key={asset.id}
                                src={url}
                                muted
                                preload="auto"
                                ref={(el) => {
                                    if (el) videoElsRef.current[asset.id] = el;
                                }}
                            />
                        );
                    }
                    if (asset.type === 'audio') {
                        return (
                            <audio
                                key={asset.id}
                                src={url}
                                preload="auto"
                                ref={(el) => {
                                    if (el) audioElsRef.current[asset.id] = el;
                                }}
                            />
                        );
                    }
                    return (
                        <img
                            key={asset.id}
                            src={url}
                            alt={asset.name}
                            ref={(el) => {
                                if (el) imgElsRef.current[asset.id] = el;
                            }}
                        />
                    );
                })}
            </div>

            <header className="editor-topbar">
                <div className="topbar-left">
                    <button
                        className="btn-ghost"
                        onClick={() => {
                            setIsPlaying(false);
                            onCloseToDashboard();
                        }}
                    >
                        <Icon name="arrow-left" size={14} /> Dashboard
                    </button>
                    <input
                        className="project-title-input"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        onBlur={async () => {
                            if (title.trim() && title !== project.name) {
                                setStatus('Saving...');
                                await onUpdateProject({ ...project, name: title.trim() });
                                setStatus('Saved locally');
                            }
                        }}
                    />
                    <span className="save-badge">{status}</span>
                </div>

                <div className="topbar-right">
                    <select
                        aria-label="Aspect Ratio"
                        value={project.aspectRatio}
                        onChange={(e) => {
                            setStatus('Saving...');
                            void onUpdateProject({
                                ...project,
                                aspectRatio: e.target.value as VideoProject['aspectRatio'],
                            }).then(() => setStatus('Saved locally'));
                        }}
                    >
                        <option value="16:9">16:9 Landscape</option>
                        <option value="9:16">9:16 Vertical</option>
                        <option value="1:1">1:1 Square</option>
                        <option value="4:3">4:3 Classic</option>
                    </select>

                    <button
                        className="btn-secondary"
                        onClick={() => void exportRawProjectBundle(project)}
                    >
                        Download Raw (.vproj)
                    </button>
                    <button
                        className="btn-primary"
                        onClick={() => {
                            setIsPlaying(false);
                            onGoToExport();
                        }}
                    >
                        Export
                    </button>
                </div>
            </header>

            <div className="editor-workspace"
                style={{ gridTemplateColumns: `${binWidthPx}px 2px 1fr` }}>
                <aside className="project-bin">
                    <div className="bin-header">
                        <strong>Project Bin</strong>
                        <button
                            className="btn-primary btn-sm"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            + Add Media
                        </button>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="video/*,audio/*,image/*"
                            multiple
                            hidden
                            onChange={handleAddMedia}
                        />
                    </div>

                    <div className="asset-grid">
                        {project.assets.length === 0 ? (
                            <p className="muted" style={{ gridColumn: '1 / -1' }}>
                                Click + Add Media to import clips, images, or audio.
                            </p>
                        ) : (
                            project.assets.map((a) => {
                                const durLabel = formatBadgeDuration(mediaDurations[a.id]);
                                const thumbSrc =
                                    a.type === 'image' ? mediaUrls[a.id] : videoThumbs[a.id];
                                const isPreviewed = previewAssetId === a.id;

                                return (
                                    <div
                                        key={a.id}
                                        className={`bin-tile ${isPreviewed ? 'active-preview' : ''}`}
                                        onClick={() => {
                                            setIsPlaying(false);
                                            setPreviewAssetId(a.id);
                                        }}
                                    >
                                        <div className="bin-tile-thumb">
                                            {thumbSrc ? (
                                                <img src={thumbSrc} alt={a.name} />
                                            ) : (
                                                <div className="bin-tile-placeholder">
                                                    {a.type.toUpperCase()}
                                                </div>
                                            )}
                                            {durLabel && (
                                                <span className="bin-duration-badge">{durLabel}</span>
                                            )}
                                            <button
                                                type="button"
                                                className="bin-add-btn"
                                                title="Add to Timeline"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void handlePlaceAssetOnTimeline(a);
                                                }}
                                            >
                                                +
                                            </button>
                                        </div>
                                        <div className="bin-tile-name" title={a.name}>
                                            {a.name}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </aside>

                <div
                    className="panel-resizer-col"
                    title="Drag to resize Project Bin"
                    onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        resizeStartRef.current = {
                            panel: 'bin',
                            startX: e.clientX,
                            startY: e.clientY,
                            startValue: binWidthPx,
                        };
                        setResizingPanel('bin');
                    }}
                />

                <section className="preview-stage">
                    <div className="preview-wrapper">
                        <div ref={stageBoxRef} className="canvas-stage-box">
                            <canvas
                                ref={canvasRef}
                                width={canvasDims.width}
                                height={canvasDims.height}
                                style={{ aspectRatio: canvasDims.cssRatio }}
                                className="preview-canvas"
                                onClick={() => {
                                    const activeClip = liveClips.find(
                                        (c) =>
                                            playheadSec >= c.startSec &&
                                            playheadSec <= c.startSec + c.durationSec
                                    );
                                    if (activeClip) setSelectedClipId(activeClip.id);
                                }}
                            />

                            {selectedGizmoScreenRect && (
                                <div
                                    className="transform-gizmo-box"
                                    style={{
                                        left: `${selectedGizmoScreenRect.left}px`,
                                        top: `${selectedGizmoScreenRect.top}px`,
                                        width: `${selectedGizmoScreenRect.width}px`,
                                        height: `${selectedGizmoScreenRect.height}px`,
                                    }}
                                    onMouseDown={(e) => startGizmoDrag(e, 'move')}
                                >
                                    {(['nw', 'ne', 'sw', 'se', 'n', 's', 'e', 'w'] as GizmoHandle[]).map(
                                        (handle) => (
                                            <span
                                                key={handle}
                                                className={`gizmo-handle handle-${handle}`}
                                                onMouseDown={(e) => startGizmoDrag(e, handle)}
                                            />
                                        )
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="transport-bar" />
                    </div>

                    {selectedClip && (() => {
                        const activeClip = selectedClip;
                        const tr = activeClip.transition ?? DEFAULT_TRANSITION_CONFIG;
                        const clipTransform = activeClip.transform ?? DEFAULT_CLIP_TRANSFORM;
                        const overlay = activeClip.overlayStyle ?? DEFAULT_TEXT_OVERLAY_STYLE;

                        return (
                            <div className="inspector-panel">
                                <strong>Clip Inspector</strong>
                                <label>
                                    Caption / Label
                                    <input
                                        type="text"
                                        value={activeClip.label ?? ''}
                                        onFocus={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) => previewSelectedClipPatch({ label: e.target.value })}
                                        onBlur={(e) => {
                                            const value = e.target.value;
                                            void commitSelectedClipPatch({ label: value });
                                            gestureStartClipsRef.current = null;
                                        }}
                                    />
                                </label>

                                <label>
                                    Scale ({Math.round(clipTransform.scale * 100)}%)
                                    <input
                                        type="range"
                                        min="0.15"
                                        max="2.5"
                                        step="0.05"
                                        value={clipTransform.scale}
                                        onMouseDown={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) =>
                                            previewSelectedClipPatch({
                                                transform: {
                                                    ...clipTransform,
                                                    scale: Number(e.target.value),
                                                },
                                            })
                                        }
                                        onMouseUp={(e) =>
                                            void commitSelectedClipPatch({
                                                transform: {
                                                    ...clipTransform,
                                                    scale: Number((e.target as HTMLInputElement).value),
                                                },
                                            })
                                        }
                                    />
                                </label>

                                <label>
                                    Duration (sec)
                                    <input
                                        type="number"
                                        step="0.5"
                                        min="0.5"
                                        value={activeClip.durationSec}
                                        onFocus={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) =>
                                            previewSelectedClipPatch({
                                                durationSec: Math.max(0.5, Number(e.target.value) || 1),
                                            })
                                        }
                                        onBlur={(e) => {
                                            const value = Math.max(0.5, Number(e.target.value) || 1);
                                            void commitSelectedClipPatch({ durationSec: value });
                                            gestureStartClipsRef.current = null;
                                        }}
                                    />
                                </label>

                                <label>
                                    Opacity ({Math.round(activeClip.opacity * 100)}%)
                                    <input
                                        type="range"
                                        min="0"
                                        max="1"
                                        step="0.05"
                                        value={activeClip.opacity}
                                        onMouseDown={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) =>
                                            previewSelectedClipPatch({ opacity: Number(e.target.value) })
                                        }
                                        onMouseUp={(e) =>
                                            void commitSelectedClipPatch({
                                                opacity: Number((e.target as HTMLInputElement).value),
                                            })
                                        }
                                    />
                                </label>

                                <label>
                                    Volume ({Math.round(activeClip.volume * 100)}%)
                                    <input
                                        type="range"
                                        min="0"
                                        max="1"
                                        step="0.05"
                                        value={activeClip.volume}
                                        onMouseDown={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) =>
                                            previewSelectedClipPatch({ volume: Number(e.target.value) })
                                        }
                                        onMouseUp={(e) =>
                                            void commitSelectedClipPatch({
                                                volume: Number((e.target as HTMLInputElement).value),
                                            })
                                        }
                                    />
                                </label>

                                <label>
                                    Caption Position
                                    <select
                                        value={overlay.position}
                                        onChange={(e) =>
                                            void commitSelectedClipPatch({
                                                overlayStyle: {
                                                    ...overlay,
                                                    position: e.target.value as OverlayPosition,
                                                },
                                            })
                                        }
                                    >
                                        <option value="top">Top</option>
                                        <option value="center">Center</option>
                                        <option value="bottom">Bottom</option>
                                    </select>
                                </label>

                                <label>
                                    Text Color
                                    <input
                                        type="color"
                                        value={overlay.textColor}
                                        onMouseDown={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) => {
                                            const nextColor = e.target.value;
                                            const nextClips = liveClipsRef.current.map((c) =>
                                                c.id === activeClip.id
                                                    ? { ...c, overlayStyle: { ...overlay, textColor: nextColor } }
                                                    : c
                                            );
                                            liveClipsRef.current = nextClips;
                                            setLiveClips(nextClips);
                                        }}
                                        onBlur={(e) => {
                                            const value = e.target.value;
                                            void commitSelectedClipPatch({
                                                overlayStyle: { ...overlay, textColor: value },
                                            });
                                            gestureStartClipsRef.current = null;
                                        }}
                                    />
                                </label>

                                <label>
                                    Font Size ({Math.round(overlay.fontSizeScale * 100)}%)
                                    <input
                                        type="range"
                                        min="0.7"
                                        max="1.8"
                                        step="0.1"
                                        value={overlay.fontSizeScale}
                                        onMouseDown={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) =>
                                            previewSelectedClipPatch({
                                                overlayStyle: {
                                                    ...overlay,
                                                    fontSizeScale: Number(e.target.value),
                                                },
                                            })
                                        }
                                        onMouseUp={(e) =>
                                            void commitSelectedClipPatch({
                                                overlayStyle: {
                                                    ...overlay,
                                                    fontSizeScale: Number((e.target as HTMLInputElement).value),
                                                },
                                            })
                                        }
                                    />
                                </label>

                                <label style={{ flexDirection: 'row', alignItems: 'center', gap: '0.5rem' }}>
                                    <input
                                        type="checkbox"
                                        checked={overlay.showBackground}
                                        onChange={(e) =>
                                            void commitSelectedClipPatch({
                                                overlayStyle: { ...overlay, showBackground: e.target.checked },
                                            })
                                        }
                                    />
                                    Show Caption Box
                                </label>

                                <label>
                                    Transition Mode
                                    <select
                                        value={tr.transitionType}
                                        onChange={(e) =>
                                            void commitSelectedClipPatch({
                                                transition: {
                                                    ...tr,
                                                    transitionType: e.target.value as TransitionType,
                                                },
                                            })
                                        }
                                    >
                                        <option value="none">None</option>
                                        <option value="fade">Cross / Alpha Fade</option>
                                        <option value="dip-to-black">Dip to Black</option>
                                    </select>
                                </label>

                                <label>
                                    Fade In ({tr.fadeInSec.toFixed(1)}s)
                                    <input
                                        type="range"
                                        min="0"
                                        max="3"
                                        step="0.1"
                                        value={tr.fadeInSec}
                                        onMouseDown={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) =>
                                            previewSelectedClipPatch({
                                                transition: { ...tr, fadeInSec: Number(e.target.value) },
                                            })
                                        }
                                        onMouseUp={(e) =>
                                            void commitSelectedClipPatch({
                                                transition: {
                                                    ...tr,
                                                    fadeInSec: Number((e.target as HTMLInputElement).value),
                                                },
                                            })
                                        }
                                    />
                                </label>

                                <label>
                                    Fade Out ({tr.fadeOutSec.toFixed(1)}s)
                                    <input
                                        type="range"
                                        min="0"
                                        max="3"
                                        step="0.1"
                                        value={tr.fadeOutSec}
                                        onMouseDown={() => {
                                            gestureStartClipsRef.current = liveClipsRef.current;
                                        }}
                                        onChange={(e) =>
                                            previewSelectedClipPatch({
                                                transition: { ...tr, fadeOutSec: Number(e.target.value) },
                                            })
                                        }
                                        onMouseUp={(e) =>
                                            void commitSelectedClipPatch({
                                                transition: {
                                                    ...tr,
                                                    fadeOutSec: Number((e.target as HTMLInputElement).value),
                                                },
                                            })
                                        }
                                    />
                                </label>
                            </div>
                        );
                    })()}
                </section>
            </div>

            <div
                className="panel-resizer-row"
                title="Drag to resize Timeline height"
                onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    resizeStartRef.current = {
                        panel: 'timeline',
                        startX: e.clientX,
                        startY: e.clientY,
                        startValue: timelineHeightPx,
                    };
                    setResizingPanel('timeline');
                }}
            />

            <footer
                className="timeline-dock"
                style={{ height: `${timelineHeightPx}px` }}
            >
                <div className="timeline-toolbar">
                    <div className="timeline-toolbar-left">
                        <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => void handleAddTrack()}
                        >
                            <Icon name="plus" size={14} /> Track
                        </button>
                        <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={undoStack.length === 0}
                            onClick={() => void handleUndo()}
                        >
                            <Icon name="undo" size={14} /> Undo
                        </button>
                        <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={redoStack.length === 0}
                            onClick={() => void handleRedo()}
                        >
                            <Icon name="redo" size={14} /> Redo
                        </button>
                        <button
                            type="button"
                            className="btn-ghost btn-sm"
                            disabled={!selectedClip}
                            onClick={() => void handleSplitSelectedAtPlayhead()}
                        >
                            <Icon name="split" size={14} /> Split
                        </button>
                        <button
                            type="button"
                            className="btn-danger btn-sm"
                            disabled={!selectedClip}
                            onClick={() => void handleDeleteSelectedClip()}
                        >
                            <Icon name="trash" size={14} /> Delete
                        </button>
                    </div>

                    <div className="timeline-zoom-controls">
                        <button
                            className="btn-primary btn-sm"
                            onClick={() => setIsPlaying((p) => !p)}
                        >
                            <Icon name={isPlaying ? 'pause' : 'play'} size={14} />{' '}
                            {isPlaying ? 'Pause' : 'Play'}
                        </button>
                        <span className="timecode">
                            {formatTime(playheadSec)} / {formatTime(totalDuration)}
                        </span>
                        <button
                            type="button"
                            className="btn-ghost btn-xs"
                            title="Zoom Out"
                            onClick={() =>
                                setPixelsPerSec((z) => Math.max(15, Math.round(z / 1.4)))
                            }
                        >
                            <Icon name="zoom-out" size={14} />
                        </button>
                        <input
                            type="range"
                            aria-label="Timeline Zoom"
                            min={15}
                            max={1200}
                            step={5}
                            value={pixelsPerSec}
                            onChange={(e) => setPixelsPerSec(Number(e.target.value))}
                        />
                        <button
                            type="button"
                            className="btn-ghost btn-xs"
                            title="Zoom In (up to milliseconds)"
                            onClick={() =>
                                setPixelsPerSec((z) => Math.min(1200, Math.round(z * 1.4)))
                            }
                        >
                            <Icon name="zoom-in" size={14} />
                        </button>
                        <span className="zoom-readout">
                            {pixelsPerSec >= 600 ? 'ms' : `${pixelsPerSec}px/s`}
                        </span>
                    </div>
                </div>

                <div className="timeline-tracks-scroll" ref={tracksScrollRef}>
                    <div
                        ref={rulerRef}
                        className="timeline-ruler"
                        style={{ width: `${secToPx(totalDuration, pixelsPerSec) + TRACK_HEADER_WIDTH}px` }}
                        onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            setIsPlaying(false);
                            updatePlayheadFromClientX(e.clientX);
                            setIsScrubbingPlayhead(true);
                        }}
                    >
                        <div className="ruler-spacer" style={{ width: `${TRACK_HEADER_WIDTH}px` }} />
                        <div className="ruler-ticks-area">
                            {(() => {
                                const majorStep = getTimecodeLabelStepSec(pixelsPerSec);
                                const subStep = majorStep / 4;
                                const ticks: React.ReactNode[] = [];
                                const totalSteps = Math.floor((totalDuration + 1e-6) / subStep);
                                for (let i = 0; i <= totalSteps; i++) {
                                    const t = Number((i * subStep).toFixed(3));
                                    const isMajor = i % 4 === 0;
                                    ticks.push(
                                        <div
                                            key={i}
                                            className={`ruler-tick ${isMajor ? 'major' : 'minor'}`}
                                            style={{ left: `${secToPx(t, pixelsPerSec)}px` }}
                                        >
                                            {isMajor && <span>{formatRulerTickLabel(t)}</span>}
                                        </div>
                                    );
                                }
                                return ticks;
                            })()}
                        </div>
                        <div
                            className="playhead-line"
                            style={{
                                left: `${TRACK_HEADER_WIDTH + secToPx(playheadSec, pixelsPerSec)}px`,
                            }}
                        >
                            <span className="playhead-knob" />
                        </div>
                    </div>

                    {project.tracks.map((track) => {
                        const trackClips = liveClips.filter((c) => c.trackId === track.id);
                        return (
                            <div
                                key={track.id}
                                ref={(el) => {
                                    trackRowRefs.current[track.id] = el;
                                }}
                                className="timeline-track-row"
                                style={{ width: `${secToPx(totalDuration, pixelsPerSec) + TRACK_HEADER_WIDTH}px` }}
                            >
                                <div className="track-label" style={{ width: `${TRACK_HEADER_WIDTH}px` }}>
                                    <span>{track.name}</span>
                                    <div className="track-actions">
                                        <button
                                            type="button"
                                            className={`btn-ghost btn-xs ${track.muted ? 'active-flag' : ''}`}
                                            title="Mute Track"
                                            onClick={() => void handleToggleTrackFlag(track.id, 'muted')}
                                        >
                                            M
                                        </button>
                                        <button
                                            type="button"
                                            className={`btn-ghost btn-xs ${track.locked ? 'active-flag' : ''}`}
                                            title="Lock Track"
                                            onClick={() => void handleToggleTrackFlag(track.id, 'locked')}
                                        >
                                            L
                                        </button>
                                    </div>
                                </div>

                                <div className="track-lane">
                                    {trackClips.map((clip) => {
                                        const asset = project.assets.find((a) => a.id === clip.assetId);
                                        const frames = asset?.type === 'video' ? filmstripMap[asset.id] ?? [] : [];
                                        const peaks = showAudioSound && asset ? waveformMap[asset.id] ?? [] : [];

                                        const activeEnvMode: 'audio' | 'opacity' | null = showAudioLevel
                                            ? 'audio'
                                            : showOpacityLevel
                                                ? 'opacity'
                                                : null;

                                        const maxEnvValue = activeEnvMode === 'audio' ? 1.5 : 1;
                                        const env = clip.envelopes ?? createDefaultEnvelopes(clip.volume, clip.opacity);
                                        const points =
                                            activeEnvMode === 'audio'
                                                ? [...env.audioPoints].sort((a, b) => a.timeRatio - b.timeRatio)
                                                : activeEnvMode === 'opacity'
                                                    ? [...env.opacityPoints].sort((a, b) => a.timeRatio - b.timeRatio)
                                                    : [];

                                        const toSvgY = (val: number) => {
                                            const ratio = Math.min(1, Math.max(0, val / maxEnvValue));
                                            return 90 - ratio * 80; // keeps points inside [10..90] in 0..100 viewBox
                                        };

                                        const fromSvgClientY = (clientY: number, rect: DOMRect) => {
                                            const normY = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
                                            const valueRatio = Math.min(1, Math.max(0, (0.9 - normY) / 0.8));
                                            return Number((valueRatio * maxEnvValue).toFixed(2));
                                        };

                                        return (
                                            <div
                                                key={clip.id}
                                                className={`timeline-clip ${clip.id === selectedClipId ? 'selected' : ''
                                                    }`}
                                                style={{
                                                    left: `${secToPx(clip.startSec, pixelsPerSec)}px`,
                                                    width: `${Math.max(36, secToPx(clip.durationSec, pixelsPerSec))}px`,
                                                }}
                                                onClick={() => setSelectedClipId(clip.id)}
                                                onMouseDown={(e) => {
                                                    if (track.locked || e.button !== 0 || activeEnvMode) return;
                                                    e.stopPropagation();
                                                    setSelectedClipId(clip.id);
                                                    gestureStartClipsRef.current = liveClipsRef.current;
                                                    clipDragOriginRef.current = {
                                                        clipId: clip.id,
                                                        trackId: track.id,
                                                        initialClientX: e.clientX,
                                                        initialStartSec: clip.startSec,
                                                    };
                                                    setDraggingClipId(clip.id);
                                                }}
                                            >
                                                {/* 1. Filmstrip layer for video clips */}
                                                {frames.length > 0 && (
                                                    <div className="clip-filmstrip">
                                                        {frames.map((frameUrl, idx) => (
                                                            <img key={`${clip.id}-f-${idx}`} src={frameUrl} alt="" />
                                                        ))}
                                                    </div>
                                                )}

                                                {/* 2. Waveform layer when Audio Sound toggle is active */}
                                                {peaks.length > 0 && (
                                                    <div className="clip-waveform">
                                                        {peaks.map((amp, idx) => (
                                                            <span
                                                                key={`${clip.id}-w-${idx}`}
                                                                style={{ height: `${Math.max(12, Math.round(amp * 100))}%` }}
                                                            />
                                                        ))}
                                                    </div>
                                                )}

                                                <span className="clip-label-text">{clip.label || 'Clip'}</span>

                                                {/* 3. Interactive Audio / Opacity Envelope SVG & Nodes */}
                                                {activeEnvMode && (
                                                    <svg
                                                        className="clip-envelope-svg"
                                                        viewBox="0 0 100 100"
                                                        preserveAspectRatio="none"
                                                        onClick={(e) => {
                                                            if (track.locked) return;
                                                            e.stopPropagation();
                                                            const rect = e.currentTarget.getBoundingClientRect();
                                                            const timeRatio = Number(
                                                                Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width))).toFixed(3)
                                                            );
                                                            const clickedVal = fromSvgClientY(e.clientY, rect);

                                                            const newPoint = {
                                                                id: `${activeEnvMode[0]}-${crypto.randomUUID().slice(0, 6)}`,
                                                                timeRatio,
                                                                value: clickedVal,
                                                            };

                                                            const beforeClips = liveClipsRef.current;
                                                            const afterClips = beforeClips.map((c) => {
                                                                if (c.id !== clip.id) return c;
                                                                const baseEnv = c.envelopes ?? createDefaultEnvelopes(c.volume, c.opacity);
                                                                const nextPts =
                                                                    activeEnvMode === 'audio'
                                                                        ? [...baseEnv.audioPoints, newPoint]
                                                                        : [...baseEnv.opacityPoints, newPoint];
                                                                return {
                                                                    ...c,
                                                                    envelopes:
                                                                        activeEnvMode === 'audio'
                                                                            ? { ...baseEnv, audioPoints: nextPts }
                                                                            : { ...baseEnv, opacityPoints: nextPts },
                                                                };
                                                            });

                                                            void recordSnapshotAndSave(beforeClips, afterClips);
                                                        }}
                                                    >
                                                        {/* Polyline across control points */}
                                                        <polyline
                                                            fill="none"
                                                            stroke={activeEnvMode === 'audio' ? '#38bdf8' : '#facc15'}
                                                            strokeWidth="2.5"
                                                            vectorEffect="non-scaling-stroke"
                                                            points={points
                                                                .map((p) => `${(p.timeRatio * 100).toFixed(2)},${toSvgY(p.value).toFixed(2)}`)
                                                                .join(' ')}
                                                        />

                                                        {/* Clickable/draggable segments between adjacent points */}
                                                        {points.slice(0, -1).map((p1, idx) => {
                                                            const p2 = points[idx + 1];
                                                            return (
                                                                <line
                                                                    key={`seg-${p1.id}-${p2.id}`}
                                                                    x1={(p1.timeRatio * 100).toFixed(2)}
                                                                    y1={toSvgY(p1.value).toFixed(2)}
                                                                    x2={(p2.timeRatio * 100).toFixed(2)}
                                                                    y2={toSvgY(p2.value).toFixed(2)}
                                                                    stroke="transparent"
                                                                    strokeWidth="10"
                                                                    vectorEffect="non-scaling-stroke"
                                                                    style={{ cursor: track.locked ? 'default' : 'ns-resize' }}
                                                                    onMouseDown={(e) => {
                                                                        if (track.locked || e.button !== 0) return;
                                                                        e.stopPropagation();
                                                                        gestureStartClipsRef.current = liveClipsRef.current;
                                                                        setEnvelopeDrag({
                                                                            clipId: clip.id,
                                                                            mode: activeEnvMode,
                                                                            pointId: null,
                                                                            startClientY: e.clientY,
                                                                            initialPoints: points.map((pt) => ({ ...pt })),
                                                                            maxValue: maxEnvValue,
                                                                        });
                                                                    }}
                                                                />
                                                            );
                                                        })}

                                                        {/* Individual draggable keyframe nodes */}
                                                        {points.map((pt) => (
                                                            <circle
                                                                key={pt.id}
                                                                cx={(pt.timeRatio * 100).toFixed(2)}
                                                                cy={toSvgY(pt.value).toFixed(2)}
                                                                r="4"
                                                                fill="#ffffff"
                                                                stroke={activeEnvMode === 'audio' ? '#0284c7' : '#ca8a04'}
                                                                strokeWidth="2"
                                                                vectorEffect="non-scaling-stroke"
                                                                style={{ cursor: track.locked ? 'default' : 'ns-resize' }}
                                                                onMouseDown={(e) => {
                                                                    if (track.locked || e.button !== 0) return;
                                                                    e.stopPropagation();
                                                                    gestureStartClipsRef.current = liveClipsRef.current;
                                                                    setEnvelopeDrag({
                                                                        clipId: clip.id,
                                                                        mode: activeEnvMode,
                                                                        pointId: pt.id,
                                                                        startClientY: e.clientY,
                                                                        initialPoints: points.map((p) => ({ ...p })),
                                                                        maxValue: maxEnvValue,
                                                                    });
                                                                }}
                                                            />
                                                        ))}
                                                    </svg>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </footer>
        </div>
    );
};