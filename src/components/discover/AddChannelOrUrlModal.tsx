import { Headphones, Plus, Rss, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { extractYouTubeVideoId } from '../../lib/discover/video-knowledge-catalog';

export type AddModalTabId = 'follow_channel' | 'paste_url';

interface AddChannelOrUrlModalProps {
  open: boolean;
  initialTab?: AddModalTabId;
  followedChannels: ReadonlyArray<{ id: string; title: string }>;
  onFollowChannel: (input: string, customTitle?: string) => Promise<void>;
  onRemoveChannel: (channelId: string) => Promise<void>;
  onLookupVideoUrl: (videoId: string) => void;
  onClose: () => void;
}

export function AddChannelOrUrlModal({
  open,
  initialTab = 'follow_channel',
  followedChannels,
  onFollowChannel,
  onRemoveChannel,
  onLookupVideoUrl,
  onClose,
}: AddChannelOrUrlModalProps) {
  const [tab, setTab] = useState<AddModalTabId>(initialTab);
  const [channelInput, setChannelInput] = useState('');
  const [channelNameInput, setChannelNameInput] = useState('');
  const [submittingChannel, setSubmittingChannel] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);

  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);

  if (!open) return null;

  async function handleFollowSubmit(e: FormEvent) {
    e.preventDefault();
    setChannelError(null);
    setSubmittingChannel(true);
    try {
      await onFollowChannel(channelInput, channelNameInput);
      setChannelInput('');
      setChannelNameInput('');
      onClose();
    } catch (err) {
      setChannelError(
        err instanceof Error ? err.message : 'Enter a valid YouTube @handle, URL, or channel ID.',
      );
    } finally {
      setSubmittingChannel(false);
    }
  }

  function handleUrlLookupSubmit(e: FormEvent) {
    e.preventDefault();
    setUrlError(null);
    const videoId = extractYouTubeVideoId(urlInput);
    if (!videoId) {
      setUrlError(
        'Enter a valid YouTube URL (youtube.com/watch?v=... or youtu.be/...) or 11-character ID.',
      );
      return;
    }
    setUrlInput('');
    onClose();
    onLookupVideoUrl(videoId);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add Channel or URL"
      className="fixed inset-0 z-50 flex items-end justify-center bg-overlay p-0 md:items-center md:p-4"
    >
      <div className="flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] md:rounded-2xl md:pb-0">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
          <h2 className="text-sm font-bold text-text-primary sm:text-base">
            Add Channel or Official Audio Lookup
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Channel or URL dialog"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Modal Tabs */}
        <div className="flex gap-2 border-b border-line px-4 py-2.5 sm:px-5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'follow_channel'}
            onClick={() => setTab('follow_channel')}
            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition md:min-h-9 ${
              tab === 'follow_channel'
                ? 'bg-accent text-on-accent'
                : 'border border-line bg-canvas text-text-secondary hover:bg-tint-strong'
            }`}
          >
            <Rss className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Follow @Handle / Channel</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'paste_url'}
            onClick={() => setTab('paste_url')}
            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition md:min-h-9 ${
              tab === 'paste_url'
                ? 'bg-accent text-on-accent'
                : 'border border-line bg-canvas text-text-secondary hover:bg-tint-strong'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Paste YouTube URL (Lookup)</span>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {tab === 'follow_channel' ? (
            <div className="space-y-4">
              <form onSubmit={(e) => void handleFollowSubmit(e)} className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-text-primary">
                    YouTube Channel @Handle, ID, or Atom RSS URL
                  </label>
                  <input
                    type="text"
                    aria-label="YouTube handle, channel ID, or URL"
                    value={channelInput}
                    onChange={(e) => setChannelInput(e.target.value)}
                    placeholder="@whoisalastair, UC... channel ID, or https://www.youtube.com/..."
                    className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-text-primary">
                    Custom Label (Optional)
                  </label>
                  <input
                    type="text"
                    aria-label="Channel label (optional)"
                    value={channelNameInput}
                    onChange={(e) => setChannelNameInput(e.target.value)}
                    placeholder="Creator display name"
                    className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
                  />
                </div>

                {channelError ? (
                  <p className="rounded-xl border border-warn-border bg-warn-bg px-3 py-2 text-xs text-warn-text">
                    {channelError}
                  </p>
                ) : null}

                <button
                  type="submit"
                  disabled={submittingChannel}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent transition hover:bg-accent-hover disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>{submittingChannel ? 'Following…' : 'Follow Channel'}</span>
                </button>
              </form>

              {followedChannels.length > 0 ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <p className="text-xs font-semibold text-text-secondary">
                    Followed Channels ({followedChannels.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {followedChannels.map((ch) => (
                      <span
                        key={ch.id}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-canvas pl-3 pr-1.5 text-[11px] font-medium text-text-secondary"
                      >
                        <span>{ch.title}</span>
                        <button
                          type="button"
                          onClick={() => void onRemoveChannel(ch.id)}
                          aria-label={`Remove ${ch.title}`}
                          className="flex h-6 w-6 items-center justify-center rounded-full text-text-secondary hover:bg-tint-strong hover:text-text-primary"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <form onSubmit={handleUrlLookupSubmit} className="space-y-3">
              <p className="text-xs leading-relaxed text-text-secondary">
                Paste any YouTube video URL or 11-character video ID. BookTape fetches metadata only
                and checks Apple iTunes Search and Archive.org for a matching official podcast or
                audio feed you can download offline.
              </p>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-text-primary">
                  YouTube URL or Video ID
                </label>
                <input
                  type="text"
                  aria-label="YouTube URL or Video ID"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                  className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-xs text-text-primary placeholder:text-text-secondary focus:border-accent focus:outline-none"
                />
              </div>

              {urlError ? (
                <p className="rounded-xl border border-warn-border bg-warn-bg px-3 py-2 text-xs text-warn-text">
                  {urlError}
                </p>
              ) : null}

              <button
                type="submit"
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
              >
                <Headphones className="h-4 w-4" aria-hidden="true" />
                <span>Find Official Audio</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
