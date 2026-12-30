import type { VideoProject } from '../types/project';
import {
    deleteMediaFile,
    loadMediaFile,
    saveMediaFile,
} from '../storage/opfs';
import {
    DEFAULT_TEXT_OVERLAY_STYLE,
    drawTextOverlayOnCanvas,
} from '../effects/textOverlay';
import {
    computeEffectiveClipOpacity,
    DEFAULT_TRANSITION_CONFIG,
} from '../effects/transitions';
import {
    EXPORTS_OPFS_PROJECT_ID,
    loadExportHistory,
    recordExportEntry,
} from './exportHistory';
import { getClipStageRect } from '../timeline/timelineUtils';

export interface ExportProgress {
    phase: 'preparing' | 'rendering' | 'finalizing' | 'done';
    percent: number;
    message: string;
}

export function resolveExportDimensions(project: VideoProject): {
    width: number;
    height: number;
    isUpscaled: boolean;
} {
    const { width, height, upscalePreset } = project.exportPreferences;

    switch (upscalePreset) {
        case '1920x1440':
            return { width: 1920, height: 1440, isUpscaled: true };
        case '2k':
            return { width: 2560, height: 1440, isUpscaled: true };
        case '4k':
            return { width: 3840, height: 2160, isUpscaled: true };
        case 'none':
        default:
            return { width, height, isUpscaled: false };
    }
}

function pickSupportedMimeType(preferredFormat: 'mp4' | 'webm'): {
    mimeType: string;
    extension: 'mp4' | 'webm';
} {
    const candidates =
        preferredFormat === 'mp4'
            ? [
                { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' as const },
                { mimeType: 'video/mp4', extension: 'mp4' as const },
                { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' as const },
                { mimeType: 'video/webm', extension: 'webm' as const },
            ]
            : [
                { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' as const },
                { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' as const },
                { mimeType: 'video/webm', extension: 'webm' as const },
                { mimeType: 'video/mp4', extension: 'mp4' as const },
            ];

    for (const c of candidates) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
            return c;
        }
    }
    return { mimeType: 'video/webm', extension: 'webm' };
}

function waitForEvent(target: EventTarget, eventName: string): Promise<void> {
    return new Promise((resolve) => {
        const handler = () => {
            target.removeEventListener(eventName, handler);
            resolve();
        };
        target.addEventListener(eventName, handler);
    });
}

export async function renderAndDownloadProject(
    project: VideoProject,
    onProgress: (p: ExportProgress) => void,
    signal?: AbortSignal
): Promise<void> {
    onProgress({ phase: 'preparing', percent: 2, message: 'Loading media assets...' });

    const totalDurationSec = project.clips.reduce(
        (max, clip) => Math.max(max, clip.startSec + clip.durationSec),
        0
    );

    if (totalDurationSec <= 0) {
        throw new Error('Add at least one clip to the timeline before exporting.');
    }

    const { width, height, isUpscaled } = resolveExportDimensions(project);
    const fps = Math.max(1, Math.min(60, project.exportPreferences.fps || 30));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
        throw new Error('Could not create 2D export canvas context.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Load media elements from OPFS
    const urlsToRevoke: string[] = [];
    const videoMap = new Map<string, HTMLVideoElement>();
    const audioMap = new Map<string, HTMLAudioElement>();
    const imageMap = new Map<string, HTMLImageElement>();

    const usedAssetIds = new Set(project.clips.map((c) => c.assetId));

    for (const asset of project.assets) {
        if (!usedAssetIds.has(asset.id)) continue;
        const file = await loadMediaFile(project.id, asset.id);
        if (!file) continue;
        const url = URL.createObjectURL(file);
        urlsToRevoke.push(url);

        if (asset.type === 'video') {
            const vid = document.createElement('video');
            vid.src = url;
            vid.muted = true;
            vid.preload = 'auto';
            await waitForEvent(vid, 'loadedmetadata');
            videoMap.set(asset.id, vid);
        } else if (asset.type === 'audio') {
            const aud = document.createElement('audio');
            aud.src = url;
            aud.preload = 'auto';
            await waitForEvent(aud, 'loadedmetadata');
            audioMap.set(asset.id, aud);
        } else if (asset.type === 'image') {
            const img = new Image();
            img.src = url;
            await waitForEvent(img, 'load');
            imageMap.set(asset.id, img);
        }
    }

    // Set up Web Audio mixing for audio assets
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const audioCtx = new AudioCtx();
    const audioDest = audioCtx.createMediaStreamDestination();
    const gainMap = new Map<string, GainNode>();

    for (const [assetId, aud] of audioMap.entries()) {
        const source = audioCtx.createMediaElementSource(aud);
        const gain = audioCtx.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(audioDest);
        gainMap.set(assetId, gain);
    }

    const manualStream = canvas.captureStream(0);

    const manualVideoTrack = manualStream.getVideoTracks()[0] as
        CanvasCaptureMediaStreamTrack | undefined;

    const supportsManualFrameCapture =
        typeof manualVideoTrack?.requestFrame === 'function';

    let videoStream: MediaStream;

    if (supportsManualFrameCapture) {
        videoStream = manualStream;
    } else {
        // Browser compatibility fallback.
        manualStream.getTracks().forEach((track) => track.stop());
        videoStream = canvas.captureStream(fps);
    }

    const videoTrack = videoStream.getVideoTracks()[0] as
        CanvasCaptureMediaStreamTrack | undefined;

    const combinedTracks = [
        ...videoStream.getVideoTracks(),
        ...(audioMap.size > 0
            ? audioDest.stream.getAudioTracks()
            : []),
    ];
    const combinedStream = new MediaStream(combinedTracks);

    const chosen = pickSupportedMimeType(project.exportPreferences.format);
    const recorder = new MediaRecorder(combinedStream, {
        mimeType: chosen.mimeType,
        videoBitsPerSecond: isUpscaled ? 14_000_000 : 8_000_000,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const recordingDone = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: chosen.mimeType }));
        recorder.onerror = () => reject(new Error('MediaRecorder encountered an error during export.'));
    });

    if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
    }

    recorder.start(250);
    onProgress({
        phase: 'rendering',
        percent: 5,
        message: `Rendering ${width}×${height} @ ${fps} FPS...`,
    });

    const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
    const assetMap = new Map(project.assets.map((a) => [a.id, a]));
    const orderedTracks = [...project.tracks].reverse();

    const frameDurationSec = 1 / fps;
    const totalFrames = Math.ceil(totalDurationSec * fps);

    let coverUrl: string | undefined;

    // if (frame === 0) {
    //     try {
    //         const thumbnailCanvas = document.createElement('canvas');
    //         thumbnailCanvas.width = 320;
    //         thumbnailCanvas.height = 180;

    //         const thumbnailContext = thumbnailCanvas.getContext('2d');

    //         if (thumbnailContext) {
    //             thumbnailContext.drawImage(
    //                 canvas,
    //                 0,
    //                 0,
    //                 thumbnailCanvas.width,
    //                 thumbnailCanvas.height
    //             );

    //             coverUrl = thumbnailCanvas.toDataURL(
    //                 'image/jpeg',
    //                 0.68
    //             );
    //         }
    //     } catch {
    //         // Thumbnail is optional; the rendered video remains valid.
    //     }
    // }

    try {
        for (let frame = 0; frame < totalFrames; frame++) {
            if (frame === 0) {
                try {
                    const thumbnailCanvas = document.createElement('canvas');
                    thumbnailCanvas.width = 320;
                    thumbnailCanvas.height = 180;

                    const thumbnailContext = thumbnailCanvas.getContext('2d');

                    if (thumbnailContext) {
                        thumbnailContext.drawImage(
                            canvas,
                            0,
                            0,
                            thumbnailCanvas.width,
                            thumbnailCanvas.height
                        );

                        coverUrl = thumbnailCanvas.toDataURL(
                            'image/jpeg',
                            0.68
                        );
                    }
                } catch {
                    // Thumbnail is optional; the rendered video remains valid.
                }
            }
            if (signal?.aborted) {
                throw new DOMException('Export cancelled by user.', 'AbortError');
            }

            const frameStartedAt = performance.now();

            const currentSec = Math.min(
                totalDurationSec,
                frame * frameDurationSec
            );

            // Clear canvas
            ctx.fillStyle = '#090c10';
            ctx.fillRect(0, 0, width, height);

            // Seek active videos & draw frames
            for (const track of orderedTracks) {
                if (track.muted) continue;

                const activeClips = project.clips.filter(
                    (c) =>
                        c.trackId === track.id &&
                        currentSec >= c.startSec &&
                        currentSec <= c.startSec + c.durationSec
                );

                for (const clip of activeClips) {
                    const asset = assetMap.get(clip.assetId);
                    if (!asset) continue;
                    const localTime = clip.inPointSec + (currentSec - clip.startSec);

                    const transitionCfg = clip.transition ?? DEFAULT_TRANSITION_CONFIG;
                    const { opacity: effectiveOpacity, dipBlackAlpha } = computeEffectiveClipOpacity(
                        clip.opacity,
                        clip.startSec,
                        clip.durationSec,
                        currentSec,
                        transitionCfg
                    );

                    if (asset.type === 'video') {
                        const vid = videoMap.get(asset.id);
                        if (vid) {
                            const targetTime = Math.min(Math.max(0, localTime), vid.duration || localTime);
                            if (Math.abs(vid.currentTime - targetTime) > 0.02) {
                                vid.currentTime = targetTime;
                                await waitForEvent(vid, 'seeked');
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
                            if (isUpscaled) {
                                ctx.filter = 'contrast(1.05) saturate(1.04)';
                            }
                            ctx.drawImage(vid, rect.x, rect.y, rect.width, rect.height);
                            ctx.restore();
                        }
                    } else if (asset.type === 'image') {
                        const img = imageMap.get(asset.id);
                        if (img) {
                            const rect = getClipStageRect(
                                clip,
                                img.naturalWidth || width,
                                img.naturalHeight || height,
                                width,
                                height
                            );
                            ctx.save();
                            ctx.globalAlpha = effectiveOpacity;
                            if (isUpscaled) {
                                ctx.filter = 'contrast(1.05) saturate(1.04)';
                            }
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

            // Update audio gains & playback
            for (const [assetId, aud] of audioMap.entries()) {
                const gainNode = gainMap.get(assetId);
                const activeClip = project.clips.find((c) => {
                    const tr = trackMap.get(c.trackId);
                    return (
                        c.assetId === assetId &&
                        !tr?.muted &&
                        currentSec >= c.startSec &&
                        currentSec <= c.startSec + c.durationSec
                    );
                });

                if (activeClip && gainNode) {
                    gainNode.gain.value = Math.min(2, Math.max(0, activeClip.volume));
                    const targetAudioTime = activeClip.inPointSec + (currentSec - activeClip.startSec);
                    if (Math.abs(aud.currentTime - targetAudioTime) > 0.12) {
                        aud.currentTime = Math.max(0, targetAudioTime);
                    }
                    if (aud.paused) {
                        void aud.play().catch(() => { });
                    }
                } else {
                    if (gainNode) gainNode.gain.value = 0;
                    if (!aud.paused) aud.pause();
                }
            }

            const pct = Math.min(95, 5 + Math.round((frame / Math.max(1, totalFrames)) * 90));
            onProgress({
                phase: 'rendering',
                percent: pct,
                message: `Rendering frame ${frame} / ${totalFrames} (${width}×${height})...`,
            });

            // Explicitly submit the completed frame to the recorder.
            if (supportsManualFrameCapture) {
                videoTrack?.requestFrame();
            }

            // Pace capture near the requested FPS. If rendering itself
            // takes longer, do not introduce an additional delay.
            const elapsedMs = performance.now() - frameStartedAt;
            const remainingMs = Math.max(
                0,
                frameDurationSec * 1000 - elapsedMs
            );

            await new Promise<void>((resolve) => {
                window.setTimeout(resolve, remainingMs);
            });
        }

        onProgress({
            phase: 'finalizing',
            percent: 97,
            message: 'Finalizing video file...',
        });

        // Give the recorder time to encode the final submitted frame.
        await new Promise<void>((resolve) => {
            window.setTimeout(resolve, 150);
        });

        recorder.stop();

        // recordingDone resolves on the recorder stop event, after its
        // final dataavailable event has delivered the last chunk.
        const finalBlob = await recordingDone;

        const safeName =
            project.name.replace(/[^a-z0-9-_]+/gi, '_') ||
            'vertex_export';

        const exportId = crypto.randomUUID();

        const fileName =
            `${safeName}_${width}x${height}_${fps}fps.${chosen.extension}`;

        // Save the actual rendered video in OPFS.
        await saveMediaFile(
            EXPORTS_OPFS_PROJECT_ID,
            exportId,
            finalBlob
        );

        // Keep the export history bounded and remove files evicted
        // from the 25-entry history.
        const previousHistory = loadExportHistory();

        const updatedHistory = recordExportEntry({
            id: exportId,
            projectId: project.id,
            projectName: project.name,
            fileName,
            resolution: `${width}x${height}`,
            fps,
            upscalePreset: project.exportPreferences.upscalePreset,
            sizeBytes: finalBlob.size,
            durationSec: totalDurationSec,
            mimeType: finalBlob.type || chosen.mimeType,
            coverUrl,
        });

        const retainedIds = new Set(
            updatedHistory.map((entry) => entry.id)
        );

        for (const previous of previousHistory) {
            if (!retainedIds.has(previous.id)) {
                await deleteMediaFile(
                    EXPORTS_OPFS_PROJECT_ID,
                    previous.id
                );
            }
        }

        // Download the same persisted Blob to the user's device.
        const downloadUrl = URL.createObjectURL(finalBlob);

        try {
            const link = document.createElement('a');
            link.href = downloadUrl;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            link.remove();
        } finally {
            window.setTimeout(
                () => URL.revokeObjectURL(downloadUrl),
                10_000
            );
        }

        onProgress({ phase: 'done', percent: 100, message: 'Export complete!' });
    } finally {
        audioMap.forEach((a) => a.pause());
        if (recorder.state !== 'inactive') {
            try {
                recorder.stop();
            } catch {
                // Ignore if already stopped
            }
        }
        await audioCtx.close().catch(() => { });
        urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
    }
}