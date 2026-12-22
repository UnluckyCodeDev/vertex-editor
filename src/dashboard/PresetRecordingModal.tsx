import React, { useEffect, useState } from 'react';

import {
  RecordingModal,
  type RecordingKind,
} from './RecordingModal';

import { MultiRecordingModal } from './MultiRecordingModal';

interface RecordedSource {
  kind: RecordingKind;
  file: File;
}

interface PresetRecordingModalProps {
  open: boolean;
  onClose: () => void;
  onCreateProject: (files: File[]) => void | Promise<void>;
}

type RecordingMode = 'separate' | 'simultaneous';

const OPTIONS: Array<{
  kind: RecordingKind;
  label: string;
  description: string;
}> = [
  {
    kind: 'screen',
    label: 'Screen',
    description: 'Capture a screen, window or browser tab.',
  },
  {
    kind: 'camera',
    label: 'Camera',
    description: 'Capture camera video without microphone audio.',
  },
  {
    kind: 'audio',
    label: 'Audio',
    description: 'Capture microphone audio independently.',
  },
];

export const PresetRecordingModal: React.FC<
  PresetRecordingModalProps
> = ({
  open,
  onClose,
  onCreateProject,
}) => {
  const [selected, setSelected] = useState<
    Record<RecordingKind, boolean>
  >({
    screen: false,
    camera: false,
    audio: false,
  });

  const [mode, setMode] = useState<RecordingMode>('separate');

  const [capturedFiles, setCapturedFiles] = useState<
    Partial<Record<RecordingKind, File>>
  >({});

  const [recordingKind, setRecordingKind] =
    useState<RecordingKind | null>(null);

  const [simultaneousOpen, setSimultaneousOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    setSelected({
      screen: false,
      camera: false,
      audio: false,
    });

    setMode('separate');
    setCapturedFiles({});
    setRecordingKind(null);
    setSimultaneousOpen(false);
    setSaving(false);
    setError(null);
  }, [open]);

  const selectedOptions = OPTIONS.filter(
    (option) => selected[option.kind]
  );

  const allRecorded =
    selectedOptions.length > 0 &&
    selectedOptions.every(
      (option) => Boolean(capturedFiles[option.kind])
    );

  const handleToggle = (
    kind: RecordingKind,
    checked: boolean
  ) => {
    setSelected((previous) => ({
      ...previous,
      [kind]: checked,
    }));

    if (!checked) {
      setCapturedFiles((previous) => {
        const next = { ...previous };
        delete next[kind];
        return next;
      });
    }
  };

  const handleModeChange = (nextMode: RecordingMode) => {
    if (nextMode === mode) return;

    setMode(nextMode);
    setCapturedFiles({});
    setError(null);
  };

  const handleCreateProject = async () => {
    if (!allRecorded || saving) return;

    const files = selectedOptions
      .map((option) => capturedFiles[option.kind])
      .filter((file): file is File => file instanceof File);

    if (files.length === 0) return;

    setSaving(true);
    setError(null);

    try {
      await onCreateProject(files);
      onClose();
    } catch (creationError) {
      setError(
        creationError instanceof Error
          ? creationError.message
          : 'Failed to create the recording project.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSimultaneousRecorded = (sources: RecordedSource[]) => {
    setCapturedFiles((previous) => {
      const next = { ...previous };

      for (const source of sources) {
        next[source.kind] = source.file;
      }

      return next;
    });
  };

  if (!open) return null;

  const activeKind = recordingKind;

  return (
    <>
      {activeKind === null && !simultaneousOpen && (
        <div
          className="dashboard-modal-backdrop"
          role="presentation"
          onClick={onClose}
        >
          <div
            className="dashboard-modal dashboard-preset-recording-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="preset-recording-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3
              id="preset-recording-title"
              className="dashboard-confirm-title"
            >
              New Recording Project
            </h3>

            <p className="dashboard-confirm-body">
              Select what you want to capture. Screen and camera
              recordings are kept separate from microphone audio.
            </p>

            <div className="dashboard-preset-recording-options">
              {OPTIONS.map((option) => (
                <label
                  key={option.kind}
                  className="dashboard-preset-recording-choice"
                >
                  <input
                    type="checkbox"
                    checked={selected[option.kind]}
                    disabled={saving}
                    onChange={(event) =>
                      handleToggle(option.kind, event.target.checked)
                    }
                  />

                  <span className="dashboard-preset-recording-choice-copy">
                    <strong>{option.label}</strong>
                    <span>{option.description}</span>
                  </span>
                </label>
              ))}
            </div>

            <div className="dashboard-preset-recording-mode">
              <strong>Recording method</strong>

              <label>
                <input
                  type="radio"
                  name="preset-recording-mode"
                  checked={mode === 'separate'}
                  onChange={() => handleModeChange('separate')}
                />
                Record separately
              </label>

              <label>
                <input
                  type="radio"
                  name="preset-recording-mode"
                  checked={mode === 'simultaneous'}
                  onChange={() => handleModeChange('simultaneous')}
                />
                Record simultaneously
              </label>
            </div>

            {selectedOptions.length > 0 && (
              <div className="dashboard-preset-recording-list">
                <h4>Selected sources</h4>

                {selectedOptions.map((option) => {
                  const file = capturedFiles[option.kind];

                  return (
                    <div
                      key={option.kind}
                      className="dashboard-preset-recording-row"
                    >
                      <div>
                        <strong>{option.label}</strong>
                        <span>
                          {file
                            ? `Recorded: ${file.name}`
                            : 'Not recorded yet'}
                        </span>
                      </div>

                      {mode === 'separate' && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={saving}
                          onClick={() => setRecordingKind(option.kind)}
                        >
                          {file ? 'Record again' : 'Record'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {error && (
              <div className="dashboard-recording-error" role="alert">
                {error}
              </div>
            )}

            <div className="dashboard-confirm-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={saving}
                onClick={onClose}
              >
                Cancel
              </button>

              {mode === 'simultaneous' && selectedOptions.length > 0 &&
                !allRecorded && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setSimultaneousOpen(true)}
                  >
                    Start selected together
                  </button>
                )}

              <button
                type="button"
                className="btn-primary btn-sm"
                disabled={!allRecorded || saving}
                onClick={() => void handleCreateProject()}
              >
                {saving ? 'Creating...' : 'Create and open project'}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeKind !== null && (
        <RecordingModal
          open={true}
          kind={activeKind}
          includeAudio={activeKind !== 'camera'}
          onClose={() => setRecordingKind(null)}
          onRecorded={(file) => {
            setCapturedFiles((previous) => ({
              ...previous,
              [activeKind]: file,
            }));
          }}
        />
      )}

      {simultaneousOpen && (
        <MultiRecordingModal
          open={true}
          kinds={selectedOptions.map((option) => option.kind)}
          onClose={() => setSimultaneousOpen(false)}
          onRecorded={handleSimultaneousRecorded}
        />
      )}
    </>
  );
};