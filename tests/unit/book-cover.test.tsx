import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BookCover } from '../../src/components/library/BookCover';

describe('BookCover matte archival fallback thumbnails', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders distinct matte archival fallback thumbnails and category indicators when no cover image exists', () => {
    const { rerender } = render(
      <BookCover coverSource={null} coverMimeType={null} mediaCategory="audiobook" title="Odyssey" />,
    );
    const bookEl = screen.getByLabelText('Audiobook default thumbnail');
    expect(bookEl.dataset.category).toBe('audiobook');
    expect(bookEl.className).toContain('bg-surface-hover');
    expect(bookEl).toHaveTextContent('Audiobook');

    rerender(
      <BookCover
        coverSource={null}
        coverMimeType={null}
        mediaCategory="video_knowledge"
        title="Philosophy Essay"
      />,
    );
    const vkEl = screen.getByLabelText('Knowledge default thumbnail');
    expect(vkEl.dataset.category).toBe('video_knowledge');
    expect(vkEl.className).toContain('bg-surface-hover');
    expect(vkEl).toHaveTextContent('Knowledge');

    rerender(
      <BookCover
        coverSource={null}
        coverMimeType={null}
        mediaCategory="podcast_audio"
        title="Tech Talk"
      />,
    );
    const audioPodEl = screen.getByLabelText('Podcast default thumbnail');
    expect(audioPodEl.dataset.category).toBe('podcast_audio');
    expect(audioPodEl.className).toContain('bg-surface-hover');
    expect(audioPodEl).toHaveTextContent('Podcast');

    rerender(
      <BookCover
        coverSource={null}
        coverMimeType={null}
        mediaCategory="podcast_video"
        title="Video Show"
      />,
    );
    const videoPodEl = screen.getByLabelText('Video default thumbnail');
    expect(videoPodEl.dataset.category).toBe('podcast_video');
    expect(videoPodEl.className).toContain('bg-surface-hover');
    expect(videoPodEl).toHaveTextContent('Video');
  });
});
