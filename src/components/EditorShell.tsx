import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MediaAsset, MediaType, TimelineClip, VideoProject } from '../types/project';
import { loadMediaFile, saveMediaFile } from '../storage/opfs';
import { exportRawProjectBundle } from '../storage/bundle';
import {
    createNextTrack,
    DEFAULT_CLIP_TRANSFORM,
    DEFAULT_PIXELS_PER_SEC,
    getAspectRatioDimensions,
    getClipStageRect,
    getTrackIdAtClientY,
    pxToSec,
    secToPx,
    getTimecodeLabelStepSec,
    formatRulerTimecode,
} from '../timeline/timelineUtils';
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

const TRACK_HEADER_WIDTH = 204;
const TOOLBAR_HEIGHT = 38;
const RULER_HEIGHT = 30;
const AUTO_FIT_TRACKS = 4;
const MAX_AUTO_FIT_TRACKS = 8;
//const ABSOLUTE_MIN_TRACKS = 1;
const ROW_HEIGHT_SMALL = 30;
const ROW_HEIGHT_MEDIUM = 60;
const ROW_HEIGHT_LARGE = 96;
const DEFAULT_TRACK_HEIGHT = ROW_HEIGHT_MEDIUM;
const SNAP_STEP = 0.25;

type TrackSizeVariant = 'small' | 'medium' | 'large';

function getRowHeightPx(size: TrackSizeVariant = 'medium'): number {
    if (size === 'small') return ROW_HEIGHT_SMALL;
    if (size === 'large') return ROW_HEIGHT_LARGE;
    return ROW_HEIGHT_MEDIUM;
}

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

function buildWaveformPath(peaks: number[], samples = 140): string {
    if (!peaks.length) return '';
    const avg = peaks.reduce((a, b) => a + b, 0) / Math.max(1, peaks.length);
    let maxDev = 0;
    for (const p of peaks) {
        const d = Math.abs(p - avg);
        if (d > maxDev) maxDev = d;
    }
    const flat = maxDev < 0.015;
    const vals: number[] = [];

    for (let i = 0; i < samples; i++) {
        const pos = (i / Math.max(1, samples - 1)) * (peaks.length - 1);
        const lo = Math.floor(pos);
        const hi = Math.min(peaks.length - 1, Math.ceil(pos));
        const frac = pos - lo;
        const raw = peaks[lo] * (1 - frac) + peaks[hi] * frac;

        let amp: number;
        if (flat || avg <= 0.001) {
            const slow = 0.42 + 0.22 * Math.sin(i * 0.09) + 0.08 * Math.cos(i * 0.31);
            const fast = 0.16 * Math.abs(Math.sin(i * 1.7 + 0.5));
            amp = Math.min(0.78, Math.max(0.12, slow + fast));
        } else {
            const dev = Math.abs(raw - avg);
            const shaped = Math.pow(Math.min(1, dev / maxDev), 0.6);
            amp = 0.12 + shaped * 0.62;
        }
        vals.push(amp);
    }

    const top = vals
        .map((v, i) => `${((i / (samples - 1)) * 100).toFixed(2)},${(50 - v * 42).toFixed(2)}`)
        .join(' ');
    const bottom = vals
        .slice()
        .reverse()
        .map((v, revIdx) => {
            const i = samples - 1 - revIdx;
            return `${((i / (samples - 1)) * 100).toFixed(2)},${(50 + v * 42).toFixed(2)}`;
        })
        .join(' ');
    return `M ${top} L ${bottom} Z`;
}

function buildSmoothEnvelopePath(
    points: Array<{ timeRatio: number; value: number }>,
    maxValue: number
): string {
    if (!points.length) return '';
    const sorted = [...points].sort((a, b) => a.timeRatio - b.timeRatio);
    const toX = (t: number) => t * 100;
    const toY = (v: number) => {
        const ratio = Math.min(1, Math.max(0, v / maxValue));
        return 90 - ratio * 80;
    };
    if (sorted.length === 1) {
        const y = toY(sorted[0].value);
        return `M 0 ${y} L 100 ${y}`;
    }
    let d = `M ${toX(sorted[0].timeRatio).toFixed(2)} ${toY(sorted[0].value).toFixed(2)}`;
    for (let i = 0; i < sorted.length - 1; i++) {
        const p0 = sorted[Math.max(0, i - 1)];
        const p1 = sorted[i];
        const p2 = sorted[i + 1];
        const p3 = sorted[Math.min(sorted.length - 1, i + 2)];
        const x0 = toX(p0.timeRatio);
        const y0 = toY(p0.value);
        const x1 = toX(p1.timeRatio);
        const y1 = toY(p1.value);
        const x2 = toX(p2.timeRatio);
        const y2 = toY(p2.value);
        const x3 = toX(p3.timeRatio);
        const y3 = toY(p3.value);
        const cp1x = x1 + (x2 - x0) / 6;
        const cp1y = y1 + (y2 - y0) / 6;
        const cp2x = x2 - (x3 - x1) / 6;
        const cp2y = y2 - (y3 - y1) / 6;
        d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${x2.toFixed(2)} ${y2.toFixed(2)}`;
    }
    return d;
}

/** One-shot async duration probe for a media URL (video or audio). */
function probeMediaDuration(url: string, type: MediaType): Promise<number> {
    return new Promise<number>((resolve) => {
        if (type === 'image') {
            resolve(0);
            return;
        }
        const el = document.createElement(type === 'video' ? 'video' : 'audio');
        el.preload = 'metadata';
        el.src = url;
        el.onloadedmetadata = () => {
            const d = el.duration;
            resolve(Number.isFinite(d) && d > 0 ? d : 0);
        };
        el.onerror = () => resolve(0);
    });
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

    const [showAudioSound] = useState(true);
    const [showAudioLevel, setShowAudioLevel] = useState(false);
    const [showOpacityLevel, setShowOpacityLevel] = useState(false);

    // Track sizes (S/M/L) and open 3-dot menus, keyed by trackId
    const [trackSize, setTrackSize] = useState<Record<string, 'small' | 'medium' | 'large'>>({});
    const [openTrackMenuId, setOpenTrackMenuId] = useState<string | null>(null);
    const [addTrackMenuOpen, setAddTrackMenuOpen] = useState(false);
    const [trackMenuPos, setTrackMenuPos] = useState({ x: 0, y: 0 });
    const [addTrackMenuPos, setAddTrackMenuPos] = useState({ x: 0, y: 0 });
    const [editingTrackNameId, setEditingTrackNameId] = useState<string | null>(null);
    const [waveformMap, setWaveformMap] = useState<Record<string, number[]>>({});
    const [filmstripMap, setFilmstripMap] = useState<Record<string, string[]>>({});

    // Local live clips mirror so dragging/scrubbing never stutters
    const [liveClips, setLiveClips] = useState<TimelineClip[]>(project.clips);
    const liveClipsRef = useRef<TimelineClip[]>(project.clips);
    const projectRef = useRef<VideoProject>(project);
    projectRef.current = project;

    const [trackVolumeMap, setTrackVolumeMap] = useState<Record<string, number>>({});
    const playheadRef = useRef(0);
    if (!isPlaying) {
        playheadRef.current = playheadSec;
    }
    const playheadLineRef = useRef<HTMLDivElement | null>(null);
    const timecodeRef = useRef<HTMLSpanElement | null>(null);
    const drawCanvasAtTimeRef = useRef<((time: number, playing: boolean) => void) | null>(null);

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
    const headerScrollRef = useRef<HTMLDivElement | null>(null);
    const headerContentRef = useRef<HTMLDivElement | null>(null);
    const headerOffsetYRef = useRef(0);
    const trackRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

    // Timeline clip drag state
    const [draggingClipId, setDraggingClipId] = useState<string | null>(null);
    const [pixelsPerSec, setPixelsPerSec] = useState<number>(DEFAULT_PIXELS_PER_SEC);
    const pixelsPerSecRef = useRef(pixelsPerSec);
    pixelsPerSecRef.current = pixelsPerSec;
    const [binWidthPx, setBinWidthPx] = useState(380);
    const toolbarRef = useRef<HTMLDivElement | null>(null);
    const lanesContainerRef = useRef<HTMLDivElement | null>(null);
    const [measuredChrome, setMeasuredChrome] = useState({
        toolbar: TOOLBAR_HEIGHT,
        ruler: RULER_HEIGHT,
    });

    useLayoutEffect(() => {
        const updateChromeSizes = () => {
            const tbH = toolbarRef.current?.getBoundingClientRect().height;
            const rlH = rulerRef.current?.getBoundingClientRect().height;
            setMeasuredChrome((prev) => {
                const nextToolbar = tbH && tbH > 0 ? Math.round(tbH) : TOOLBAR_HEIGHT;
                const nextRuler = rlH && rlH > 0 ? Math.round(rlH) : RULER_HEIGHT;
                if (prev.toolbar === nextToolbar && prev.ruler === nextRuler) return prev;
                return { toolbar: nextToolbar, ruler: nextRuler };
            });
        };

        updateChromeSizes();
        if (typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(updateChromeSizes);
        if (toolbarRef.current) ro.observe(toolbarRef.current);
        if (rulerRef.current) ro.observe(rulerRef.current);
        return () => ro.disconnect();
    }, []);

    const chromeHeight = measuredChrome.toolbar + measuredChrome.ruler;

    const trackTotalHeight = useMemo(
        () =>
            project.tracks.reduce(
                (sum, t) => sum + getRowHeightPx(trackSize[t.id] ?? 'medium'),
                0
            ),
        [project.tracks, trackSize]
    );

    //const exactContentHeight = chromeHeight + trackTotalHeight;

    // Horizontal-scrollbar compensation: when lane content is wider than the
    // scroller, the horizontal scrollbar eats ~10px of vertical space and would
    // otherwise force a phantom vertical scrollbar at exact-fit height.
    const [hScrollComp, setHScrollComp] = useState(0);
    const hScrollCompRef = useRef(hScrollComp);
    hScrollCompRef.current = hScrollComp;

    const viewportCap = Math.round(window.innerHeight * 0.85);

    // Max the dock may ever be: fit the actual tracks (no reserved empty space),
    // capped at 8 medium rows + chrome + horizontal-scrollbar compensation.
    const timelineMaxHeight = Math.min(
        viewportCap,
        chromeHeight +
        Math.min(trackTotalHeight, MAX_AUTO_FIT_TRACKS * DEFAULT_TRACK_HEIGHT) +
        hScrollComp
    );
    const timelineMaxHeightRef = useRef(timelineMaxHeight);
    timelineMaxHeightRef.current = timelineMaxHeight;

    // Floor: chrome only when no tracks (no empty pit); otherwise chrome + one small row.
    const timelineFloorHeight =
        project.tracks.length === 0
            ? chromeHeight
            : chromeHeight + ROW_HEIGHT_SMALL;
    const timelineFloorHeightRef = useRef(timelineFloorHeight);
    timelineFloorHeightRef.current = timelineFloorHeight;

    const [timelineHeightPx, setTimelineHeightPx] = useState(() => {
        const chrome = TOOLBAR_HEIGHT + RULER_HEIGHT;
        const rows = project.tracks.reduce(
            (sum, t) => sum + getRowHeightPx(trackSize[t.id] ?? 'medium'),
            0
        );
        const floor = rows === 0 ? chrome : chrome + ROW_HEIGHT_SMALL;
        const cap = Math.min(
            Math.round(window.innerHeight * 0.85),
            chrome + MAX_AUTO_FIT_TRACKS * DEFAULT_TRACK_HEIGHT
        );
        return Math.max(floor, Math.min(cap, chrome + rows));
    });

    // Auto-fit rule:
    // - On ADD: grow the dock only until it can show up to AUTO_FIT_TRACKS (4)
    //   tracks. Adding further tracks beyond 4 must NOT resize the dock — they
    //   use the vertical scrollbar instead. If the dock is already taller than
    //   the 4-track ceiling (user manually enlarged it), keep it as-is.
    // - On DELETE: shrink the dock to fit the remaining content so no gap remains.
    // - On row-size change / horizontal-scrollbar compensation change with the
    //   same track count: fit up to the 4-track ceiling if the dock was at or
    //   below that ceiling; otherwise just clamp without forcing a resize.
    const prevTrackCountForDockRef = useRef(project.tracks.length);
    // True after the user manually drags the dock resizer; cleared on add/delete.
    const userDockOverrideRef = useRef(false);

    useEffect(() => {
        const prevCount = prevTrackCountForDockRef.current;
        prevTrackCountForDockRef.current = project.tracks.length;
        const count = project.tracks.length;

        if (count !== prevCount) {
            userDockOverrideRef.current = false;
        }

        const cap = timelineMaxHeightRef.current;
        const floor = timelineFloorHeightRef.current;
        const contentFit = chromeHeight + trackTotalHeight + hScrollCompRef.current;

        let firstRowsHeight = 0;
        const firstN = Math.min(count, AUTO_FIT_TRACKS);
        for (let i = 0; i < firstN; i++) {
            const t = project.tracks[i];
            if (!t) break;
            firstRowsHeight += getRowHeightPx(trackSize[t.id] ?? 'medium');
        }
        const autoFitCeiling = chromeHeight + firstRowsHeight + hScrollCompRef.current;

        setTimelineHeightPx((prev) => {
            let next = prev;

            if (count > prevCount) {
                next = Math.max(prev, Math.min(autoFitCeiling, contentFit));
            } else if (count < prevCount) {
                next = contentFit;
            } else {
                if (contentFit < prev) {
                    next = contentFit;
                } else if (!userDockOverrideRef.current && prev <= autoFitCeiling) {
                    next = Math.min(autoFitCeiling, contentFit);
                }
            }

            return Math.max(floor, Math.min(cap, next));
        });
    }, [
        project.tracks.length,
        trackTotalHeight,
        chromeHeight,
        hScrollComp,
        project.tracks,
        trackSize,
    ]);

    const totalDuration = useMemo(() => {
        const maxEnd = liveClips.reduce(
            (acc, c) => Math.max(acc, c.startSec + c.durationSec),
            0
        );
        return Math.max(30, Math.ceil(maxEnd + 10));
    }, [liveClips]);

    // Collapse empty space below the last track (never grows, respects 4-track ceiling + manual resize).
    useLayoutEffect(() => {
        const scrollEl = tracksScrollRef.current;
        const toolbarEl = toolbarRef.current;
        if (!scrollEl || !toolbarEl) return;

        const measureAndFit = () => {
            if (userDockOverrideRef.current) return;

            const toolbarH = Math.round(toolbarEl.getBoundingClientRect().height);
            const rowsH = trackTotalHeight;
            const rulerH = measuredChrome.ruler || RULER_HEIGHT;
            const overflowingX = scrollEl.scrollWidth > scrollEl.clientWidth + 1;
            const barH = overflowingX
                ? Math.max(
                    hScrollCompRef.current,
                    Math.round(scrollEl.offsetHeight - scrollEl.clientHeight)
                )
                : 0;

            let firstRowsH = 0;
            const firstN = Math.min(project.tracks.length, AUTO_FIT_TRACKS);
            for (let i = 0; i < firstN; i++) {
                const tr = project.tracks[i];
                if (!tr) break;
                firstRowsH += getRowHeightPx(trackSize[tr.id] ?? 'medium');
            }
            const ceiling = toolbarH + rulerH + firstRowsH + barH;
            const exact = toolbarH + rulerH + rowsH + barH;
            const target = Math.max(
                timelineFloorHeightRef.current,
                Math.min(timelineMaxHeightRef.current, Math.min(ceiling, exact))
            );

            setTimelineHeightPx((prev) => (prev > target + 1 ? target : prev));
        };

        measureAndFit();
        const raf = requestAnimationFrame(measureAndFit);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureAndFit) : null;
        ro?.observe(scrollEl);
        if (lanesContainerRef.current) ro?.observe(lanesContainerRef.current);
        return () => {
            cancelAnimationFrame(raf);
            ro?.disconnect();
        };
    }, [
        project.tracks.length,
        project.tracks,
        trackTotalHeight,
        trackSize,
        pixelsPerSec,
        totalDuration,
        hScrollComp,
        measuredChrome.ruler,
    ]);
    const [resizingPanel, setResizingPanel] = useState<'bin' | 'timeline' | null>(null);
    const editorLayoutRef = useRef<HTMLDivElement | null>(null);

    const resizeStartRef = useRef<{
        panel: 'bin' | 'timeline';
        startX: number;
        startY: number;
        startValue: number;
    } | null>(null);

    const openTrackMenuAt = useCallback((trackId: string, clientX: number, clientY: number) => {
        const menuW = 210;
        const menuH = 380;
        setTrackMenuPos({
            x: Math.max(8, Math.min(clientX, window.innerWidth - menuW - 8)),
            y: Math.max(8, Math.min(clientY, window.innerHeight - menuH - 8)),
        });
        setOpenTrackMenuId(trackId);
    }, []);

    const openAddTrackMenuAt = useCallback((clientX: number, clientY: number) => {
        const menuW = 160;
        const menuH = 130;
        setAddTrackMenuPos({
            x: Math.max(8, Math.min(clientX, window.innerWidth - menuW - 8)),
            y: Math.max(8, Math.min(clientY, window.innerHeight - menuH - 8)),
        });
    }, []);

    useEffect(() => {
        if (!resizingPanel) return;

        const onMouseMove = (e: MouseEvent) => {
            const origin = resizeStartRef.current;
            if (!origin) return;

            if (origin.panel === 'bin') {
                const deltaX = e.clientX - origin.startX;
                setBinWidthPx(Math.min(640, Math.max(260, origin.startValue + deltaX)));
            } else if (origin.panel === 'timeline') {
                const deltaY = e.clientY - origin.startY;
                const maxH = timelineMaxHeightRef.current;
                const minH = timelineFloorHeightRef.current;
                setTimelineHeightPx(
                    Math.min(maxH, Math.max(minH, origin.startValue - deltaY))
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

    // --- Task 7: trim drag state ---
    const [trimDrag, setTrimDrag] = useState<{
        clipId: string;
        side: 'left' | 'right';
        startClientX: number;
        initialStartSec: number;
        initialDurationSec: number;
        initialInPointSec: number;
        assetDurationSec: number | null;
    } | null>(null);

    // --- Task 8: bin drag state ---
    const [binDrag, setBinDrag] = useState<{
        assetId: string;
        startClientX: number;
        startClientY: number;
    } | null>(null);
    const [binDragPreview, setBinDragPreview] = useState<{ x: number; y: number } | null>(null);

    // --- Task 5: scrub throttle ---
    const [renderTick, setRenderTick] = useState(0);
    const lastRenderedTickRef = useRef(-1);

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

    const videoPreloadRequestedRef = useRef<Set<string>>(new Set());
    const audioPreloadRequestedRef = useRef<Set<string>>(new Set());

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

    // ============================================================
    // Hydrate OPFS media into Object URLs & extract thumbnails/durations
    // (Task 6: more filmstrip frames — up to 40 sampled across up to 60s)
    // ============================================================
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
                    if (!file) continue;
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

                                // Task 6: up to 40 frames sampled uniformly across min(dur, 60s)
                                const sampleSpan = Math.min(dur, 60);
                                const count = Math.min(40, Math.max(1, Math.ceil(sampleSpan)));
                                for (let i = 0; i < count; i++) {
                                    const t = count === 1 ? 0 : (sampleSpan * i) / count;
                                    sampleTimes.push(Number(t.toFixed(2)));
                                }
                                if (sampleTimes.length > 0) {
                                    probe.currentTime = sampleTimes[0];
                                } else {
                                    resolve();
                                }
                            };

                            let idx = 0;
                            probe.onseeked = () => {
                                try {
                                    const c = document.createElement('canvas');
                                    c.width = 96;
                                    c.height = 54;
                                    const g = c.getContext('2d');
                                    if (g) {
                                        g.drawImage(probe, 0, 0, c.width, c.height);
                                        const dataUrl = c.toDataURL('image/jpeg', 0.55);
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
                        await new Promise<void>((resolve) => {
                            const aud = document.createElement('audio');
                            aud.src = url;
                            aud.preload = 'metadata';
                            aud.onloadedmetadata = () => {
                                const d = aud.duration;
                                nextDurations[asset.id] = Number.isFinite(d) && d > 0 ? d : 0;
                                resolve();
                            };
                            aud.onerror = () => resolve();
                        });
                        if (file) {
                            try {
                                nextWaveforms[asset.id] = await extractWaveformPeaks(file, 72);
                            } catch {
                                nextWaveforms[asset.id] = [];
                            }
                        } else {
                            nextWaveforms[asset.id] = [];
                        }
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

    // Measure the horizontal scrollbar height (0 when the lanes fit horizontally)
    // so the auto-fit dock can compensate for it and avoid a phantom vertical bar.
    useEffect(() => {
        const el = tracksScrollRef.current;
        if (!el) return;
        const measure = () => {
            const bar = el.offsetHeight - el.clientHeight;
            const overflowingX = el.scrollWidth > el.clientWidth + 1;
            const comp = overflowingX ? Math.max(0, Math.round(bar)) : 0;
            setHScrollComp((prev) => (prev === comp ? prev : comp));
        };
        measure();
        const raf = requestAnimationFrame(measure);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
        ro?.observe(el);
        window.addEventListener('resize', measure);
        return () => {
            cancelAnimationFrame(raf);
            ro?.disconnect();
            window.removeEventListener('resize', measure);
        };
    }, [pixelsPerSec, totalDuration, timelineHeightPx, project.tracks.length, trackTotalHeight]);

    const selectedClip = useMemo(
        () => liveClips.find((c) => c.id === selectedClipId) ?? null,
        [liveClips, selectedClipId]
    );

    // ============================================================
    // Undo / Redo
    // ============================================================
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

    const togglePlay = useCallback(() => {
        setIsPlaying((p) => {
            if (p) {
                setPlayheadSec(Number(playheadRef.current.toFixed(3)));
            }
            return !p;
        });
    }, []);

    // Keyboard shortcuts
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
                return;
            }

            if (e.code === 'Space') {
                e.preventDefault();
                togglePlay();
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
            } else if (e.key === 'Escape') {
                setSelectedClipId(null);
                setOpenTrackMenuId(null);
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [selectedClipId, commitClips, handleUndo, handleRedo, togglePlay]);

    // ============================================================
    // Playhead scrubbing
    // ============================================================
    const updatePlayheadFromClientX = useCallback(
        (clientX: number) => {
            const scrollerEl = tracksScrollRef.current;
            const rect = scrollerEl?.getBoundingClientRect();
            const scrollLeft = scrollerEl?.scrollLeft ?? 0;
            const baseLeft = rect ? rect.left : TRACK_HEADER_WIDTH;
            const rawPx = clientX - baseLeft + scrollLeft;
            const nextSec = Math.min(
                totalDuration,
                Math.max(0, pxToSec(rawPx, pixelsPerSecRef.current))
            );
            playheadRef.current = Number(nextSec.toFixed(3));
            setPlayheadSec(playheadRef.current);
        },
        [totalDuration]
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

    // Task 5: 90ms throttle tick while scrubbing
    useEffect(() => {
        if (!isScrubbingPlayhead) return;
        // Force one immediate render at scrub start
        setRenderTick((t) => t + 1);
        const interval = setInterval(() => {
            setRenderTick((t) => t + 1);
        }, 90);
        return () => clearInterval(interval);
    }, [isScrubbingPlayhead]);

    // ============================================================
    // Task 2: Clip drag — 1:1 follow, snapped to 0.25s, clamped only >= 0
    // (Bypasses moveClipOnTimeline to avoid the observed left-drag clamp.)
    // ============================================================
    useEffect(() => {
        if (!draggingClipId) return;

        const onMouseMove = (e: MouseEvent) => {
            const origin = clipDragOriginRef.current;
            if (!origin) return;

            const deltaPx = e.clientX - origin.initialClientX;
            const deltaSec = pxToSec(deltaPx, pixelsPerSecRef.current);
            const rawStart = origin.initialStartSec + deltaSec;
            const snappedStart = Math.max(0, Math.round(rawStart / SNAP_STEP) * SNAP_STEP);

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

            const updated = liveClipsRef.current.map((c) =>
                c.id === origin.clipId
                    ? { ...c, startSec: snappedStart, trackId: targetTrackId }
                    : c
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

    // ============================================================
    // Task 7: Trim drag effect
    // ============================================================
    useEffect(() => {
        if (!trimDrag) return;

        const onMouseMove = (e: MouseEvent) => {
            const deltaPx = e.clientX - trimDrag.startClientX;
            const deltaSec = pxToSec(deltaPx, pixelsPerSecRef.current);

            const nextClips = liveClipsRef.current.map((c) => {
                if (c.id !== trimDrag.clipId) return c;
                const asset = projectRef.current.assets.find((a) => a.id === c.assetId);
                const isImage = asset?.type === 'image';

                if (trimDrag.side === 'left') {
                    let appliedDelta = deltaSec;

                    // Can't move start below 0
                    if (trimDrag.initialStartSec + appliedDelta < 0) {
                        appliedDelta = -trimDrag.initialStartSec;
                    }
                    // Can't reveal inPoint below 0
                    if (trimDrag.initialInPointSec + appliedDelta < 0) {
                        appliedDelta = -trimDrag.initialInPointSec;
                    }
                    // Duration must stay >= 0.25
                    if (trimDrag.initialDurationSec - appliedDelta < 0.25) {
                        appliedDelta = trimDrag.initialDurationSec - 0.25;
                    }

                    const nextStart = trimDrag.initialStartSec + appliedDelta;
                    const nextDuration = trimDrag.initialDurationSec - appliedDelta;
                    const nextInPoint = trimDrag.initialInPointSec + appliedDelta;

                    return {
                        ...c,
                        startSec: Number(nextStart.toFixed(3)),
                        durationSec: Number(nextDuration.toFixed(3)),
                        inPointSec: Number(nextInPoint.toFixed(3)),
                    };
                } else {
                    // Right edge
                    let appliedDelta = deltaSec;

                    if (trimDrag.initialDurationSec + appliedDelta < 0.25) {
                        appliedDelta = 0.25 - trimDrag.initialDurationSec;
                    }

                    if (!isImage && trimDrag.assetDurationSec !== null) {
                        const maxDur = trimDrag.assetDurationSec - trimDrag.initialInPointSec;
                        if (trimDrag.initialDurationSec + appliedDelta > maxDur) {
                            appliedDelta = maxDur - trimDrag.initialDurationSec;
                        }
                    }

                    const nextDuration = trimDrag.initialDurationSec + appliedDelta;
                    return {
                        ...c,
                        durationSec: Number(Math.max(0.25, nextDuration).toFixed(3)),
                    };
                }
            });

            liveClipsRef.current = nextClips;
            setLiveClips(nextClips);
        };

        const onMouseUp = () => {
            const beforeClips = gestureStartClipsRef.current;
            const afterClips = liveClipsRef.current;
            gestureStartClipsRef.current = null;
            setTrimDrag(null);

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
    }, [trimDrag, recordSnapshotAndSave]);

    const startTrim = (side: 'left' | 'right', clip: TimelineClip, clientX: number) => {
        gestureStartClipsRef.current = liveClipsRef.current;
        const asset = projectRef.current.assets.find((a) => a.id === clip.assetId);
        const assetDur =
            asset && asset.type !== 'image' ? mediaDurations[clip.assetId] ?? null : null;
        setTrimDrag({
            clipId: clip.id,
            side,
            startClientX: clientX,
            initialStartSec: clip.startSec,
            initialDurationSec: clip.durationSec,
            initialInPointSec: clip.inPointSec,
            assetDurationSec: assetDur,
        });
    };

    // ============================================================
    // Preview canvas gizmo drag & resize
    // ============================================================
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

    // ============================================================
    // Envelope drag (unchanged from Step 3A)
    // ============================================================
    const [envelopeDrag, setEnvelopeDrag] = useState<{
        clipId: string;
        mode: 'audio' | 'opacity';
        pointId: string | null;
        startClientY: number;
        initialPoints: Array<{ id: string; timeRatio: number; value: number }>;
        maxValue: number;
    } | null>(null);

    useEffect(() => {
        if (!envelopeDrag) return;

        const onMouseMove = (e: MouseEvent) => {
            const deltaY = e.clientY - envelopeDrag.startClientY;
            const deltaVal = (-deltaY / 44) * envelopeDrag.maxValue;

            const nextClips = liveClipsRef.current.map((c) => {
                if (c.id !== envelopeDrag.clipId) return c;
                const currentEnv = c.envelopes ?? createDefaultEnvelopes(c.volume, c.opacity);

                const updatedPoints = envelopeDrag.initialPoints.map((pt) => {
                    if (!envelopeDrag.pointId || pt.id !== envelopeDrag.pointId) return pt;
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

    // ============================================================
    // Stable playback clock: updates playheadRef + DOM without 60fps React state
    // ============================================================
    useEffect(() => {
        if (!isPlaying) return;

        let lastTime = performance.now();
        let rafId = 0;
        let uiAccum = 0;

        const tick = (now: number) => {
            const dt = Math.max(0, (now - lastTime) / 1000);
            lastTime = now;

            const currentTime = playheadRef.current;
            const currentProject = projectRef.current;
            const currentClips = liveClipsRef.current;

            const trackMap = new Map(
                currentProject.tracks.map((track) => [track.id, track])
            );

            const assetMap = new Map(
                currentProject.assets.map((asset) => [asset.id, asset])
            );

            const activeClips = currentClips
                .filter((clip) => {
                    const track = trackMap.get(clip.trackId);

                    return (
                        !track?.muted &&
                        currentTime >= clip.startSec &&
                        currentTime < clip.startSec + clip.durationSec
                    );
                })
                .sort((a, b) => a.startSec - b.startSec);

            // Prefer active video as the playback clock so the visible
            // footage determines the timeline position.
            const masterClip =
                activeClips.find((clip) => {
                    const asset = assetMap.get(clip.assetId);
                    return asset?.type === 'video';
                }) ??
                activeClips.find((clip) => {
                    const asset = assetMap.get(clip.assetId);
                    return asset?.type === 'audio';
                });

            let next = Math.min(
                totalDuration,
                currentTime + dt
            );

            if (masterClip) {
                const asset = assetMap.get(masterClip.assetId);

                const mediaElement =
                    asset?.type === 'video'
                        ? videoElsRef.current[masterClip.assetId]
                        : asset?.type === 'audio'
                            ? audioElsRef.current[masterClip.assetId]
                            : null;

                if (
                    mediaElement &&
                    !mediaElement.paused &&
                    !mediaElement.ended &&
                    mediaElement.readyState >= 2
                ) {
                    const mediaTimelineTime =
                        masterClip.startSec +
                        (mediaElement.currentTime - masterClip.inPointSec);

                    const clipEnd =
                        masterClip.startSec + masterClip.durationSec;

                    if (
                        Number.isFinite(mediaTimelineTime) &&
                        mediaElement.currentTime <
                            (mediaElement.duration || Infinity) &&
                        mediaTimelineTime < clipEnd
                    ) {
                        next = Math.max(
                            currentTime,
                            Math.min(
                                totalDuration,
                                clipEnd,
                                mediaTimelineTime
                            )
                        );
                    }
                }
            }

            playheadRef.current = next;

            if (playheadLineRef.current) {
                playheadLineRef.current.style.left =
                    `${secToPx(next, pixelsPerSecRef.current)}px`;
            }

            drawCanvasAtTimeRef.current?.(next, true);

            uiAccum += dt;

            if (uiAccum >= 0.12 || next >= totalDuration) {
                uiAccum = 0;

                setPlayheadSec(Number(next.toFixed(3)));

                if (timecodeRef.current) {
                    timecodeRef.current.textContent =
                        `${formatTime(next)} / ${formatTime(totalDuration)}`;
                }
            }

            if (next >= totalDuration) {
                setIsPlaying(false);
                return;
            }

            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);

        return () => cancelAnimationFrame(rafId);
    }, [isPlaying, totalDuration]);

    // ============================================================
    // Gizmo screen rect
    // ============================================================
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

    // ============================================================
    // Stable canvas render + media sync (playback-safe)
    // ============================================================
    const renderCanvasAtTime = useCallback(
        (timeSec: number, playing: boolean) => {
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

            const activeClipByAsset = new Map<string, TimelineClip>();
            for (const clip of liveClips) {
                if (timeSec >= clip.startSec && timeSec <= clip.startSec + clip.durationSec) {
                    const tr = trackMap.get(clip.trackId);
                    if (tr?.muted) continue;
                    if (!activeClipByAsset.has(clip.assetId)) {
                        activeClipByAsset.set(clip.assetId, clip);
                    }
                }
            }

            const nearbyAudioAssetIds = new Set<string>();

            for (const clip of liveClips) {
                const track = trackMap.get(clip.trackId);
                const asset = assetMap.get(clip.assetId);

                if (!track || track.muted || asset?.type !== 'audio') {
                    continue;
                }

                const clipEnd = clip.startSec + clip.durationSec;

                if (
                    clip.startSec <= timeSec + 10 &&
                    clipEnd >= timeSec - 10
                ) {
                    nearbyAudioAssetIds.add(asset.id);
                }
            }

            for (const asset of project.assets) {
                if (asset.type === 'video') {
                    const vid = videoElsRef.current[asset.id];
                    if (!vid) continue;
                    const clip = activeClipByAsset.get(asset.id);

                    const preloadKey = `${project.id}:${asset.id}`;

                    if (clip) {
                        vid.preload = 'auto';

                        if (
                            vid.readyState < 2 &&
                            !videoPreloadRequestedRef.current.has(preloadKey)
                        ) {
                            videoPreloadRequestedRef.current.add(preloadKey);
                            vid.load();
                        }
                    } else {
                        vid.preload = 'metadata';
                    }

                    if (playing) {
                        if (clip) {
                            const localTime = clip.inPointSec + (timeSec - clip.startSec);
                            if (vid.paused) {
                                if (Math.abs(vid.currentTime - localTime) > 0.05) {
                                    vid.currentTime = localTime;
                                }
                                void vid.play().catch(() => { });
                            } else if (Math.abs(vid.currentTime - localTime) > 0.35) {
                                vid.currentTime = localTime;
                            }
                        } else if (!vid.paused) {
                            vid.pause();
                        }
                    } else {
                        if (clip) {
                            const localTime = clip.inPointSec + (timeSec - clip.startSec);
                            if (Math.abs(vid.currentTime - localTime) > 0.06) {
                                vid.currentTime = localTime;
                            }
                        }
                        if (!vid.paused) vid.pause();
                    }
                } else if (asset.type === 'audio') {
                    const aud = audioElsRef.current[asset.id];
                    if (!aud) continue;
                    const clip = activeClipByAsset.get(asset.id);

                    const preloadKey = `${project.id}:${asset.id}`;
                    const shouldPreload =
                        nearbyAudioAssetIds.has(asset.id);

                    aud.preload = shouldPreload ? 'auto' : 'metadata';

                    if (
                        shouldPreload &&
                        aud.readyState < 2 &&
                        !audioPreloadRequestedRef.current.has(preloadKey)
                    ) {
                        audioPreloadRequestedRef.current.add(preloadKey);
                        aud.load();
                    }

                    if (playing) {
                        if (clip) {
                            const localTime = clip.inPointSec + (timeSec - clip.startSec);
                            const trackVol = trackVolumeMap[clip.trackId] ?? 1;
                            aud.volume = Math.min(1, Math.max(0, clip.volume * trackVol));
                            if (aud.paused) {
                                if (Math.abs(aud.currentTime - localTime) > 0.05) {
                                    aud.currentTime = localTime;
                                }
                                void aud.play().catch(() => { });
                            } else if (Math.abs(aud.currentTime - localTime) > 0.35) {
                                aud.currentTime = localTime;
                            }
                        } else if (!aud.paused) {
                            aud.pause();
                        }
                    } else {
                        if (clip) {
                            const localTime = clip.inPointSec + (timeSec - clip.startSec);
                            const trackVol = trackVolumeMap[clip.trackId] ?? 1;
                            aud.volume = Math.min(1, Math.max(0, clip.volume * trackVol));
                            if (Math.abs(aud.currentTime - localTime) > 0.06) {
                                aud.currentTime = localTime;
                            }
                        }
                        if (!aud.paused) aud.pause();
                    }
                }
            }

            let renderedAnyTimelineClip = false;

            for (const track of orderedTracks) {
                if (track.muted) continue;
                const trackClips = liveClips.filter(
                    (c) =>
                        c.trackId === track.id &&
                        timeSec >= c.startSec &&
                        timeSec <= c.startSec + c.durationSec
                );

                for (const clip of trackClips) {
                    const asset = assetMap.get(clip.assetId);
                    if (!asset) continue;
                    renderedAnyTimelineClip = true;

                    const transitionCfg = clip.transition ?? DEFAULT_TRANSITION_CONFIG;
                    const { opacity: effectiveOpacity, dipBlackAlpha } = computeEffectiveClipOpacity(
                        clip.opacity,
                        clip.startSec,
                        clip.durationSec,
                        timeSec,
                        transitionCfg
                    );

                    if (asset.type === 'video') {
                        const vid = videoElsRef.current[asset.id];
                        if (vid && vid.readyState >= 2) {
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
        },
        [
            liveClips,
            project.id,
            project.tracks,
            project.assets,
            previewAssetId,
            canvasDims,
            trackVolumeMap,
        ]
    );

    drawCanvasAtTimeRef.current = renderCanvasAtTime;

    useEffect(() => {
        if (isScrubbingPlayhead && renderTick === lastRenderedTickRef.current) {
            return;
        }
        lastRenderedTickRef.current = renderTick;
        renderCanvasAtTime(isPlaying ? playheadRef.current : playheadSec, isPlaying);
    }, [
        renderTick,
        playheadSec,
        isPlaying,
        isScrubbingPlayhead,
        liveClips,
        project.tracks,
        project.assets,
        previewAssetId,
        canvasDims,
        renderCanvasAtTime,
    ]);

    // ============================================================
    // Task 3: Resolve clip duration with one-shot async probe fallback
    // ============================================================
    const resolveClipDuration = useCallback(
        async (asset: MediaAsset): Promise<number> => {
            if (asset.type === 'image') return 5;

            const known = mediaDurations[asset.id];
            if (known !== undefined && Number.isFinite(known) && known > 0) {
                return Math.min(known, 6 * 3600);
            }

            const url = mediaUrls[asset.id];
            if (!url) return 8;

            const dur = await probeMediaDuration(url, asset.type);
            if (Number.isFinite(dur) && dur > 0) {
                setMediaDurations((prev) => ({ ...prev, [asset.id]: dur }));
                return Math.min(dur, 6 * 3600);
            }
            return 8;
        },
        [mediaDurations, mediaUrls]
    );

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

    // ============================================================
    // Task 3: handlePlaceAssetOnTimeline uses async duration resolution
    // ============================================================
    const handlePlaceAssetOnTimeline = async (asset: MediaAsset) => {
        const targetTrack =
            asset.type === 'audio'
                ? project.tracks.find((t) => t.kind === 'audio')
                : project.tracks.find((t) => t.kind === 'video') ?? project.tracks[0];

        if (!targetTrack) return;
        if (targetTrack.locked) return;

        const existingOnTrack = liveClipsRef.current.filter(
            (c) => c.trackId === targetTrack.id
        );
        const endOfTrack = existingOnTrack.reduce(
            (max, c) => Math.max(max, c.startSec + c.durationSec),
            0
        );

        const finalDur = await resolveClipDuration(asset);

        const newClip: TimelineClip = {
            id: crypto.randomUUID(),
            assetId: asset.id,
            trackId: targetTrack.id,
            startSec: Number(Math.max(playheadSec, endOfTrack).toFixed(2)),
            durationSec: Number(finalDur.toFixed(3)),
            inPointSec: 0,
            opacity: 1,
            volume: 1,
            label: asset.name.replace(/\.[^.]+$/, ''),
            transform: { ...DEFAULT_CLIP_TRANSFORM },
        };

        await commitClips([...liveClipsRef.current, newClip], true);
        setSelectedClipId(newClip.id);
    };

    // ============================================================
    // Task 8: handleDropAssetOnTrack (explicit track + startSec)
    // ============================================================
    const handleDropAssetOnTrack = useCallback(
        async (asset: MediaAsset, trackId: string, startSec: number) => {
            const track = projectRef.current.tracks.find((t) => t.id === trackId);
            if (!track || track.locked) return;

            const finalDur = await resolveClipDuration(asset);

            const newClip: TimelineClip = {
                id: crypto.randomUUID(),
                assetId: asset.id,
                trackId,
                startSec: Number(Math.max(0, startSec).toFixed(3)),
                durationSec: Number(finalDur.toFixed(3)),
                inPointSec: 0,
                opacity: 1,
                volume: 1,
                label: asset.name.replace(/\.[^.]+$/, ''),
                transform: { ...DEFAULT_CLIP_TRANSFORM },
            };

            await commitClips([...liveClipsRef.current, newClip], true);
            setSelectedClipId(newClip.id);
        },
        [resolveClipDuration, commitClips]
    );

    const handleDropAssetRef = useRef(handleDropAssetOnTrack);
    handleDropAssetRef.current = handleDropAssetOnTrack;

    // ============================================================
    // Task 8: Bin custom drag effect
    // ============================================================
    useEffect(() => {
        if (!binDrag) return;

        let dragging = false;

        const onMouseMove = (e: MouseEvent) => {
            const dx = e.clientX - binDrag.startClientX;
            const dy = e.clientY - binDrag.startClientY;
            if (!dragging && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
                dragging = true;
            }
            if (dragging) {
                setBinDragPreview({ x: e.clientX, y: e.clientY });
            }
        };

        const onMouseUp = async (e: MouseEvent) => {
            const wasDragging = dragging;
            setBinDrag(null);
            setBinDragPreview(null);

            if (!wasDragging) return;

            const lanesScroll = tracksScrollRef.current;
            if (!lanesScroll) return;
            const scrollRect = lanesScroll.getBoundingClientRect();

            if (
                e.clientX < scrollRect.left ||
                e.clientX > scrollRect.right ||
                e.clientY < scrollRect.top ||
                e.clientY > scrollRect.bottom
            ) {
                return;
            }

            // Find target track from y position
            let targetTrackId: string | null = null;
            for (const track of projectRef.current.tracks) {
                const el = trackRowRefs.current[track.id];
                if (!el) continue;
                const r = el.getBoundingClientRect();
                if (e.clientY >= r.top && e.clientY <= r.bottom) {
                    targetTrackId = track.id;
                    break;
                }
            }
            if (!targetTrackId) return;

            const track = projectRef.current.tracks.find((t) => t.id === targetTrackId);
            if (!track || track.locked) return;

            const asset = projectRef.current.assets.find((a) => a.id === binDrag.assetId);
            if (!asset) return;

            const rawX = e.clientX - scrollRect.left + lanesScroll.scrollLeft;
            const rawSec = pxToSec(rawX, pixelsPerSecRef.current);
            const snappedSec = Math.max(0, Math.round(rawSec / SNAP_STEP) * SNAP_STEP);

            await handleDropAssetRef.current(asset, targetTrackId, snappedSec);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [binDrag]);

    // ============================================================
    // Clip operations
    // ============================================================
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

    // Close menus if you click anywhere else
    useEffect(() => {
        if (!openTrackMenuId && !addTrackMenuOpen) return;
        const onDown = () => {
            setOpenTrackMenuId(null);
            setAddTrackMenuOpen(false);
        };
        window.addEventListener('mousedown', onDown);
        return () => window.removeEventListener('mousedown', onDown);
    }, [openTrackMenuId, addTrackMenuOpen]);

    const handleToggleTrackFlag = async (
        trackId: string,
        field: 'muted' | 'locked'
    ) => {
        const nextTracks = project.tracks.map((t) =>
            t.id === trackId ? { ...t, [field]: !t[field] } : t
        );
        await onUpdateProject({ ...project, tracks: nextTracks });
    };

    const handleAddTrack = async (kind: 'video' | 'audio' | 'overlay' = 'video') => {
        const base = createNextTrack(project.tracks);
        const existingOfKind = project.tracks.filter((t) => t.kind === kind).length;
        const defaultName =
            kind === 'audio'
                ? `Audio ${existingOfKind + 1}`
                : kind === 'overlay'
                    ? `Overlays ${existingOfKind + 1}`
                    : `Video ${existingOfKind + 1}`;
        const nextTracks = [
            ...project.tracks,
            { ...base, kind, name: defaultName, muted: false, locked: false },
        ];
        await onUpdateProject({ ...project, tracks: nextTracks });
        setAddTrackMenuOpen(false);
    };

    const handleMoveTrack = async (trackId: string, direction: -1 | 1) => {
        const tracks = project.tracks;
        const idx = tracks.findIndex((t) => t.id === trackId);
        if (idx < 0) return;
        const target = idx + direction;
        if (target < 0 || target >= tracks.length) return;
        const next = [...tracks];
        const [moved] = next.splice(idx, 1);
        next.splice(target, 0, moved);
        await onUpdateProject({ ...project, tracks: next });
    };

    const handleRenameTrack = async (trackId: string, name: string) => {
        const trimmed = name.trim();
        if (!trimmed) {
            setEditingTrackNameId(null);
            return;
        }
        const next = project.tracks.map((t) =>
            t.id === trackId ? { ...t, name: trimmed } : t
        );
        await onUpdateProject({ ...project, tracks: next });
        setEditingTrackNameId(null);
    };

    const handleDeleteTrack = async (trackId: string) => {
        const nextTracks = project.tracks.filter((t) => t.id !== trackId);
        const nextClips = liveClipsRef.current.filter((c) => c.trackId !== trackId);
        await onUpdateProject({ ...project, tracks: nextTracks, clips: nextClips });
        liveClipsRef.current = nextClips;
        setLiveClips(nextClips);
        setOpenTrackMenuId(null);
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

    // ============================================================
    // Render
    // ============================================================
    return (
        <div
            ref={editorLayoutRef}
            className="editor-layout"
            style={{
                gridTemplateRows: `50px 1fr 2px ${timelineHeightPx}px`,
                '--timeline-toolbar-h': `${measuredChrome.toolbar}px`,
                '--timeline-ruler-h': `${measuredChrome.ruler}px`,
            } as React.CSSProperties}
        >
            {/* Hidden media elements */}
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
                                playsInline
                                preload="metadata"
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
                                preload="metadata"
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

            {/* Bin drag preview (Task 8) */}
            {binDrag && binDragPreview && (() => {
                const asset = project.assets.find((a) => a.id === binDrag.assetId);
                const thumb = asset
                    ? asset.type === 'image'
                        ? mediaUrls[asset.id]
                        : videoThumbs[asset.id]
                    : undefined;
                return (
                    <div
                        className="bin-drag-preview"
                        style={{ left: binDragPreview.x + 12, top: binDragPreview.y + 12 }}
                    >
                        {thumb ? (
                            <img src={thumb} alt="" draggable={false} />
                        ) : (
                            <div style={{ width: 80, height: 45, background: '#3a3f4a' }} />
                        )}
                    </div>
                );
            })()}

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

            <div
                className="editor-workspace"
                style={{ gridTemplateColumns: `${binWidthPx}px 2px 1fr` }}
            >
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
                                        draggable={false}
                                        onDragStart={(e) => e.preventDefault()}
                                        onMouseDown={(e) => {
                                            if (e.button !== 0) return;
                                            setBinDrag({
                                                assetId: a.id,
                                                startClientX: e.clientX,
                                                startClientY: e.clientY,
                                            });
                                        }}
                                        onClick={() => {
                                            setIsPlaying(false);
                                            setPreviewAssetId(a.id);
                                        }}
                                    >
                                        <div className="bin-tile-thumb">
                                            {thumbSrc ? (
                                                <img src={thumbSrc} alt={a.name} draggable={false} />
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
                                    setSelectedClipId(activeClip ? activeClip.id : null);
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
                    userDockOverrideRef.current = true;
                    setResizingPanel('timeline');
                }}
            />

            <footer
                className="timeline-dock"
                style={{ height: `${timelineHeightPx}px` }}
            >
                <div ref={toolbarRef} className="timeline-toolbar">
                    <div className="timeline-toolbar-left">
                        <div className="add-track-wrap">
                            <button
                                type="button"
                                className="btn-secondary btn-sm"
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (addTrackMenuOpen) {
                                        setAddTrackMenuOpen(false);
                                        return;
                                    }
                                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                    openAddTrackMenuAt(rect.left, rect.bottom + 4);
                                    setAddTrackMenuOpen(true);
                                }}
                            >
                                <Icon name="plus" size={14} /> Track{' '}
                                <span className={`add-track-caret ${addTrackMenuOpen ? 'open' : ''}`}>
                                    <Icon name="chevron-down" size={12} />
                                </span>
                            </button>
                            {addTrackMenuOpen && createPortal(
                                <div
                                    className="track-context-menu add-track-menu"
                                    style={{ left: addTrackMenuPos.x, top: addTrackMenuPos.y }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <button
                                        type="button"
                                        onClick={() => void handleAddTrack('video')}
                                    >
                                        <Icon name="play" size={14} /> Video track
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleAddTrack('audio')}
                                    >
                                        <Icon name="volume" size={14} /> Audio track
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => void handleAddTrack('overlay')}
                                    >
                                        <Icon name="sliders" size={14} /> Overlay track
                                    </button>
                                </div>,
                                document.body
                            )}
                        </div>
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
                            onClick={togglePlay}
                        >
                            <Icon name={isPlaying ? 'pause' : 'play'} size={14} />{' '}
                            {isPlaying ? 'Pause' : 'Play'}
                        </button>
                        <span className="timecode" ref={timecodeRef}>
                            {formatTime(isPlaying ? playheadRef.current : playheadSec)} / {formatTime(totalDuration)}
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

                {(() => {
                    const laneContentWidthPx = secToPx(totalDuration, pixelsPerSec);
                    return (
                        <div
                            className="timeline-body"
                            style={{ ['--lane-content-w' as any]: `${laneContentWidthPx}px` }}
                        >
                            <div
                                className="timeline-headers-col"
                                style={{ width: `${TRACK_HEADER_WIDTH}px`, flex: `0 0 ${TRACK_HEADER_WIDTH}px` }}
                            >
                                <div className="ruler-corner" />
                                <div
                                    className="track-headers-scroll"
                                    ref={headerScrollRef}
                                    onWheel={(e) => {
                                        if (tracksScrollRef.current) {
                                            tracksScrollRef.current.scrollTop += e.deltaY;
                                            tracksScrollRef.current.scrollLeft += e.deltaX;
                                        }
                                    }}
                                >
                                    <div
                                        className="track-headers-content"
                                        ref={headerContentRef}
                                        style={{
                                            transform: `translateY(${-headerOffsetYRef.current}px)`,
                                            willChange: 'transform',
                                        }}
                                    >
                                        {project.tracks.map((track) => {
                                            const size = trackSize[track.id] ?? 'medium';
                                            const isMenuOpen = openTrackMenuId === track.id;
                                            const isEditingName = editingTrackNameId === track.id;
                                            const rowH = `${getRowHeightPx(size)}px`;

                                            return (
                                                <div
                                                    key={track.id}
                                                    className="track-header"
                                                    data-kind={track.kind}
                                                    data-size={size}
                                                    style={{ '--row-h': rowH } as React.CSSProperties}
                                                    onContextMenu={(e) => {
                                                        e.preventDefault();
                                                        openTrackMenuAt(track.id, e.clientX, e.clientY);
                                                    }}
                                                >
                                                    {isEditingName ? (
                                                        <input
                                                            type="text"
                                                            className="track-name-input"
                                                            defaultValue={track.name}
                                                            autoFocus
                                                            onBlur={(e) =>
                                                                void handleRenameTrack(track.id, e.target.value)
                                                            }
                                                            onKeyDown={(e) => {
                                                                if (e.key === 'Enter') {
                                                                    void handleRenameTrack(
                                                                        track.id,
                                                                        (e.target as HTMLInputElement).value
                                                                    );
                                                                } else if (e.key === 'Escape') {
                                                                    setEditingTrackNameId(null);
                                                                }
                                                            }}
                                                        />
                                                    ) : (
                                                        <span
                                                            className="track-name"
                                                            title={track.name}
                                                            onDoubleClick={() =>
                                                                setEditingTrackNameId(track.id)
                                                            }
                                                        >
                                                            {track.name}
                                                        </span>
                                                    )}

                                                    <div className="track-actions">
                                                        <input
                                                            type="number"
                                                            className="track-volume-input"
                                                            title="Track volume (%)"
                                                            min={0}
                                                            max={100}
                                                            step={1}
                                                            value={Math.round(
                                                                (track.muted ? 0 : trackVolumeMap[track.id] ?? 1) * 100
                                                            )}
                                                            onMouseDown={(e) => e.stopPropagation()}
                                                            onChange={(e) => {
                                                                const raw = e.target.value;
                                                                if (raw === '') return;
                                                                const pct = Math.min(
                                                                    100,
                                                                    Math.max(0, Math.round(Number(raw) || 0))
                                                                );
                                                                setTrackVolumeMap((prev) => ({
                                                                    ...prev,
                                                                    [track.id]: pct / 100,
                                                                }));
                                                                if (pct === 0 && !track.muted) {
                                                                    void handleToggleTrackFlag(track.id, 'muted');
                                                                } else if (pct > 0 && track.muted) {
                                                                    void handleToggleTrackFlag(track.id, 'muted');
                                                                }
                                                            }}
                                                        />
                                                        {size === 'small' && (
                                                            <button
                                                                type="button"
                                                                className={`track-icon-btn ${track.muted ? 'active-flag' : ''}`}
                                                                title={track.muted ? 'Unmute' : 'Mute'}
                                                                aria-label={track.muted ? 'Unmute track' : 'Mute track'}
                                                                onClick={() => void handleToggleTrackFlag(track.id, 'muted')}
                                                            >
                                                                <Icon
                                                                    name={track.muted ? 'volume-mute' : 'volume'}
                                                                    size={14}
                                                                />
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            className="track-icon-btn track-menu-btn"
                                                            title="Track options"
                                                            onMouseDown={(e) => e.stopPropagation()}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                if (isMenuOpen) {
                                                                    setOpenTrackMenuId(null);
                                                                } else {
                                                                    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                                                    openTrackMenuAt(track.id, rect.left, rect.bottom + 4);
                                                                }
                                                            }}
                                                        >
                                                            <Icon name="more-vertical" size={14} />
                                                        </button>
                                                    </div>

                                                    {size !== 'small' && (
                                                        <div className="track-volume-row">
                                                            <button
                                                                type="button"
                                                                className={`track-volume-btn ${track.muted ? 'active-flag' : ''}`}
                                                                title={track.muted ? 'Unmute' : 'Mute'}
                                                                aria-label={track.muted ? 'Unmute track' : 'Mute track'}
                                                                onClick={() => void handleToggleTrackFlag(track.id, 'muted')}
                                                            >
                                                                <Icon
                                                                    name={track.muted ? 'volume-mute' : 'volume'}
                                                                    size={14}
                                                                />
                                                            </button>
                                                            <input
                                                                type="range"
                                                                min="0"
                                                                max="1"
                                                                step="0.01"
                                                                value={track.muted ? 0 : trackVolumeMap[track.id] ?? 1}
                                                                aria-label={`${track.name} volume`}
                                                                onChange={(e) => {
                                                                    const v = Number(e.target.value);
                                                                    setTrackVolumeMap((prev) => ({ ...prev, [track.id]: v }));
                                                                    if ((v === 0) !== track.muted) {
                                                                        void handleToggleTrackFlag(track.id, 'muted');
                                                                    }
                                                                }}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            <div
                                className="timeline-lanes-scroll"
                                ref={tracksScrollRef}
                                onMouseDown={(e) => {
                                    const t = e.target as HTMLElement;
                                    if (t === e.currentTarget || t.classList.contains('track-lane')) {
                                        setSelectedClipId(null);
                                    }
                                }}
                                onScroll={(e) => {
                                    const y = e.currentTarget.scrollTop;
                                    headerOffsetYRef.current = y;
                                    if (headerContentRef.current) {
                                        headerContentRef.current.style.transform = `translateY(${-y}px)`;
                                    }
                                }}
                            >
                                <div
                                    ref={rulerRef}
                                    className="timeline-ruler"
                                    style={{ width: '100%', minWidth: `${laneContentWidthPx}px` }}
                                    onMouseDown={(e) => {
                                        if (e.button !== 0) return;
                                        setIsPlaying(false);
                                        updatePlayheadFromClientX(e.clientX);
                                        setIsScrubbingPlayhead(true);
                                    }}
                                >
                                    <div className="ruler-ticks-area">
                                        {(() => {
                                            const majorStep = getTimecodeLabelStepSec(pixelsPerSec);
                                            const subStep = majorStep / 10;
                                            const ticks: React.ReactNode[] = [];
                                            const totalSteps = Math.floor((totalDuration + 1e-6) / subStep);
                                            for (let i = 0; i <= totalSteps; i++) {
                                                const t = Number((i * subStep).toFixed(3));
                                                const isMajor = i % 10 === 0;
                                                const isMid = i % 5 === 0 && !isMajor;
                                                ticks.push(
                                                    <div
                                                        key={i}
                                                        className={`ruler-tick ${isMajor ? 'major' : isMid ? 'mid' : 'minor'}`}
                                                        style={{ left: `${secToPx(t, pixelsPerSec)}px` }}
                                                    >
                                                        {isMajor && <span>{formatRulerTimecode(t)}</span>}
                                                    </div>
                                                );
                                            }
                                            return ticks;
                                        })()}
                                    </div>
                                    <div
                                        ref={playheadLineRef}
                                        className="playhead-line"
                                        style={{ left: `${secToPx(playheadSec, pixelsPerSec)}px` }}
                                    >
                                        <span className="playhead-knob" />
                                    </div>
                                </div>

                                <div
                                    ref={lanesContainerRef}
                                    className="timeline-lanes"
                                    style={{
                                        width: '100%',
                                        minWidth: `${laneContentWidthPx}px`,
                                    } as React.CSSProperties}
                                >
                                    {project.tracks.map((track) => {
                                        const trackClips = liveClips.filter((c) => c.trackId === track.id);
                                        const rowSize = trackSize[track.id] ?? 'medium';
                                        const rowH = `${getRowHeightPx(rowSize)}px`;
                                        return (
                                            <div
                                                key={track.id}
                                                ref={(el) => {
                                                    trackRowRefs.current[track.id] = el;
                                                }}
                                                className="timeline-track-row"
                                                data-size={rowSize}
                                                style={{
                                                    width: '100%',
                                                    minWidth: `${laneContentWidthPx}px`,
                                                    '--row-h': rowH,
                                                } as React.CSSProperties}
                                            >
                                                <div
                                                    className="track-lane"
                                                    style={{ width: '100%', minWidth: `${laneContentWidthPx}px` }}
                                                >
                                                    {trackClips.map((clip) => {
                                                        const asset = project.assets.find((a) => a.id === clip.assetId);
                                                        const frames =
                                                            asset?.type === 'video'
                                                                ? filmstripMap[asset.id] ?? []
                                                                : [];
                                                        const rawPeaks =
                                                            showAudioSound && asset ? waveformMap[asset.id] ?? [] : [];
                                                        const peaks =
                                                            rawPeaks.length > 0
                                                                ? rawPeaks
                                                                : asset?.type === 'audio'
                                                                    ? [0.35, 0.55, 0.42, 0.75, 0.48, 0.65, 0.38, 0.58, 0.44, 0.7]
                                                                    : [];
                                                        const isAudioOnly = asset?.type === 'audio';

                                                        const activeEnvMode: 'audio' | 'opacity' | null = showAudioLevel
                                                            ? 'audio'
                                                            : showOpacityLevel
                                                                ? 'opacity'
                                                                : null;

                                                        const maxEnvValue = activeEnvMode === 'audio' ? 1.5 : 1;
                                                        const env =
                                                            clip.envelopes ??
                                                            createDefaultEnvelopes(clip.volume, clip.opacity);
                                                        const points =
                                                            activeEnvMode === 'audio'
                                                                ? [...env.audioPoints].sort(
                                                                    (a, b) => a.timeRatio - b.timeRatio
                                                                )
                                                                : activeEnvMode === 'opacity'
                                                                    ? [...env.opacityPoints].sort(
                                                                        (a, b) => a.timeRatio - b.timeRatio
                                                                    )
                                                                    : [];

                                                        const toSvgY = (val: number) => {
                                                            const ratio = Math.min(1, Math.max(0, val / maxEnvValue));
                                                            return 90 - ratio * 80;
                                                        };

                                                        const fromSvgClientY = (clientY: number, rect: DOMRect) => {
                                                            const normY = Math.min(
                                                                1,
                                                                Math.max(
                                                                    0,
                                                                    (clientY - rect.top) / Math.max(1, rect.height)
                                                                )
                                                            );
                                                            const valueRatio = Math.min(
                                                                1,
                                                                Math.max(0, (0.9 - normY) / 0.8)
                                                            );
                                                            return Number((valueRatio * maxEnvValue).toFixed(2));
                                                        };

                                                        const rowHeightPx = getRowHeightPx(rowSize);
                                                        const clipWidthPx = Math.max(
                                                            36,
                                                            secToPx(clip.durationSec, pixelsPerSec)
                                                        );
                                                        const filmstripHeightPx =
                                                            rowSize === 'large'
                                                                ? (rowHeightPx - 8) * 0.5
                                                                : rowSize === 'small'
                                                                    ? 0
                                                                    : (rowHeightPx - 8) * 0.55;
                                                        const tileW = Math.max(
                                                            32,
                                                            Math.round(filmstripHeightPx * (16 / 9))
                                                        );
                                                        const tileCount = Math.max(
                                                            1,
                                                            Math.ceil(clipWidthPx / Math.max(1, tileW))
                                                        );
                                                        const filmstripTiles: Array<{ key: string; src: string }> = [];
                                                        if (rowSize !== 'small') {
                                                            if (asset?.type === 'video' && frames.length > 0) {
                                                                for (let ti = 0; ti < tileCount; ti++) {
                                                                    const idx =
                                                                        tileCount === 1
                                                                            ? 0
                                                                            : Math.min(
                                                                                frames.length - 1,
                                                                                Math.floor(
                                                                                    (ti / (tileCount - 1)) *
                                                                                    (frames.length - 1)
                                                                                )
                                                                            );
                                                                    filmstripTiles.push({
                                                                        key: `${clip.id}-f-${ti}`,
                                                                        src: frames[idx],
                                                                    });
                                                                }
                                                            } else if (asset?.type === 'image' && mediaUrls[asset.id]) {
                                                                for (let ti = 0; ti < tileCount; ti++) {
                                                                    filmstripTiles.push({
                                                                        key: `${clip.id}-img-${ti}`,
                                                                        src: mediaUrls[asset.id],
                                                                    });
                                                                }
                                                            }
                                                        }

                                                        const labelText = clip.label || asset?.name || 'Clip';
                                                        const approxLabelWidth = Math.max(
                                                            70,
                                                            labelText.length * 7.5 + 24
                                                        );
                                                        const labelRepeatCount = Math.max(
                                                            1,
                                                            Math.min(
                                                                60,
                                                                Math.ceil(clipWidthPx / approxLabelWidth) + 1
                                                            )
                                                        );

                                                        return (
                                                            <div
                                                                key={clip.id}
                                                                className={`timeline-clip ${clip.id === selectedClipId ? 'selected' : ''
                                                                    }`}
                                                                data-audio-only={isAudioOnly ? 'true' : 'false'}
                                                                style={{
                                                                    left: `${secToPx(clip.startSec, pixelsPerSec)}px`,
                                                                    width: `${Math.max(
                                                                        36,
                                                                        secToPx(clip.durationSec, pixelsPerSec)
                                                                    )}px`,
                                                                }}
                                                                onClick={() => setSelectedClipId(clip.id)}
                                                                onMouseDown={(e) => {
                                                                    if (track.locked || e.button !== 0) return;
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
                                                                {/* Filmstrip (video / image) */}
                                                                {filmstripTiles.length > 0 && (
                                                                    <div className="clip-filmstrip">
                                                                        {filmstripTiles.map((tile) => (
                                                                            <img
                                                                                key={tile.key}
                                                                                src={tile.src}
                                                                                alt=""
                                                                                draggable={false}
                                                                                style={{
                                                                                    width: `${tileW}px`,
                                                                                    height: '100%',
                                                                                }}
                                                                            />
                                                                        ))}
                                                                    </div>
                                                                )}

                                                                {/* Waveform (audio / video with audio) */}
                                                                {peaks.length > 0 && (
                                                                    <div className="clip-waveform">
                                                                        <svg
                                                                            className="clip-waveform-svg"
                                                                            viewBox="0 0 100 100"
                                                                            preserveAspectRatio="none"
                                                                            aria-hidden
                                                                        >
                                                                            <path d={buildWaveformPath(peaks)} />
                                                                        </svg>
                                                                    </div>
                                                                )}

                                                                {/* Label */}
                                                                <div className="clip-label-strip">
                                                                    {Array.from({ length: labelRepeatCount }).map((_, idx) => (
                                                                        <span
                                                                            key={`${clip.id}-lbl-${idx}`}
                                                                            className="clip-label-repeat"
                                                                        >
                                                                            {labelText}
                                                                        </span>
                                                                    ))}
                                                                </div>

                                                                {/* Smooth envelope (WeVideo style) */}
                                                                {activeEnvMode && (
                                                                    <svg
                                                                        className="clip-envelope-svg"
                                                                        viewBox="0 0 100 100"
                                                                        preserveAspectRatio="none"
                                                                    >
                                                                        <path
                                                                            className="env-curve"
                                                                            d={buildSmoothEnvelopePath(points, maxEnvValue)}
                                                                            stroke={activeEnvMode === 'audio' ? '#38bdf8' : '#22c55e'}
                                                                        />
                                                                        <path
                                                                            className="env-hit-line"
                                                                            d={buildSmoothEnvelopePath(points, maxEnvValue)}
                                                                            onClick={(e) => {
                                                                                if (track.locked) return;
                                                                                e.stopPropagation();
                                                                                const svg = e.currentTarget.ownerSVGElement;
                                                                                if (!svg) return;
                                                                                const rect = svg.getBoundingClientRect();
                                                                                const timeRatio = Number(
                                                                                    Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width))).toFixed(3)
                                                                                );
                                                                                const val = fromSvgClientY(e.clientY, rect);
                                                                                const newPoint = {
                                                                                    id: `${activeEnvMode[0]}-${crypto.randomUUID().slice(0, 6)}`,
                                                                                    timeRatio,
                                                                                    value: val,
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
                                                                        />
                                                                        {points.map((pt) => (
                                                                            <g key={pt.id}>
                                                                                <circle
                                                                                    className="env-dot-hit"
                                                                                    cx={(pt.timeRatio * 100).toFixed(2)}
                                                                                    cy={toSvgY(pt.value).toFixed(2)}
                                                                                    r="11"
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
                                                                                    onDoubleClick={(e) => {
                                                                                        if (track.locked) return;
                                                                                        e.stopPropagation();
                                                                                        if (points.length <= 2) return;
                                                                                        const beforeClips = liveClipsRef.current;
                                                                                        const afterClips = beforeClips.map((c) => {
                                                                                            if (c.id !== clip.id) return c;
                                                                                            const baseEnv = c.envelopes ?? createDefaultEnvelopes(c.volume, c.opacity);
                                                                                            const nextPts =
                                                                                                activeEnvMode === 'audio'
                                                                                                    ? baseEnv.audioPoints.filter((p) => p.id !== pt.id)
                                                                                                    : baseEnv.opacityPoints.filter((p) => p.id !== pt.id);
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
                                                                                />
                                                                                <circle
                                                                                    className="env-dot"
                                                                                    cx={(pt.timeRatio * 100).toFixed(2)}
                                                                                    cy={toSvgY(pt.value).toFixed(2)}
                                                                                    r="4.5"
                                                                                    fill="#ffffff"
                                                                                    stroke={activeEnvMode === 'audio' ? '#38bdf8' : '#22c55e'}
                                                                                    strokeWidth="2.5"
                                                                                    vectorEffect="non-scaling-stroke"
                                                                                />
                                                                            </g>
                                                                        ))}
                                                                    </svg>
                                                                )}

                                                                {/* Task 7: trim handles */}
                                                                <div
                                                                    className="clip-trim-handle clip-trim-left"
                                                                    onMouseDown={(e) => {
                                                                        if (track.locked || e.button !== 0) return;
                                                                        e.stopPropagation();
                                                                        startTrim('left', clip, e.clientX);
                                                                    }}
                                                                />
                                                                <div
                                                                    className="clip-trim-handle clip-trim-right"
                                                                    onMouseDown={(e) => {
                                                                        if (track.locked || e.button !== 0) return;
                                                                        e.stopPropagation();
                                                                        startTrim('right', clip, e.clientX);
                                                                    }}
                                                                />
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {openTrackMenuId && (() => {
                    const track = project.tracks.find((t) => t.id === openTrackMenuId);
                    if (!track) return null;
                    const trackIndex = project.tracks.findIndex((t) => t.id === track.id);
                    const size = trackSize[track.id] ?? 'medium';

                    return createPortal(
                        <div
                            className="track-menu track-context-menu"
                            style={{ left: trackMenuPos.x, top: trackMenuPos.y }}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <button
                                type="button"
                                disabled={trackIndex === 0}
                                onClick={() => {
                                    void handleMoveTrack(track.id, -1);
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                Move up
                            </button>
                            <button
                                type="button"
                                disabled={trackIndex === project.tracks.length - 1}
                                onClick={() => {
                                    void handleMoveTrack(track.id, 1);
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                Move down
                            </button>
                            <div className="track-menu-sep" />
                            <button
                                type="button"
                                onClick={() => {
                                    void handleToggleTrackFlag(track.id, 'locked');
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                <Icon name={track.locked ? 'unlock' : 'lock'} size={14} />
                                {track.locked ? 'Unlock track' : 'Lock track'}
                            </button>
                            <div className="track-menu-sep" />
                            <div className="track-menu-label">Audio &amp; opacity</div>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowAudioLevel((v) => !v);
                                    setShowOpacityLevel(false);
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                {showAudioLevel ? '✓ ' : ''}Show audio level
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setShowOpacityLevel((v) => !v);
                                    setShowAudioLevel(false);
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                {showOpacityLevel ? '✓ ' : ''}Show opacity level
                            </button>
                            <div className="track-menu-sep" />
                            <div className="track-menu-label">Change track height</div>
                            <button
                                type="button"
                                onClick={() => {
                                    setTrackSize((s) => ({ ...s, [track.id]: 'small' }));
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                {size === 'small' ? '✓ ' : ''}Small
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setTrackSize((s) => ({ ...s, [track.id]: 'medium' }));
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                {size === 'medium' ? '✓ ' : ''}Medium
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setTrackSize((s) => ({ ...s, [track.id]: 'large' }));
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                {size === 'large' ? '✓ ' : ''}Large
                            </button>
                            <div className="track-menu-sep" />
                            <button
                                type="button"
                                onClick={() => {
                                    setEditingTrackNameId(track.id);
                                    setOpenTrackMenuId(null);
                                }}
                            >
                                Rename
                            </button>
                            <button
                                type="button"
                                className="danger"
                                onClick={() => void handleDeleteTrack(track.id)}
                            >
                                Delete track
                            </button>
                        </div>,
                        document.body
                    );
                })()}
            </footer>
        </div>
    );
};