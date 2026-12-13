import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BookCover } from '../../src/components/library/BookCover';

describe('BookCover pastel genre fallback thumbnails', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders distinct pastel thumbnails and genre indicators when no cover image exists', () => {
    const { rerender } = render(
      <BookCover coverSource={null} coverMimeType={null} mediaCategory="audiobook" title="Odyssey" />,
    );
    const bookEl = screen.getByLabelText('Audiobook default thumbnail');
    expect(bookEl.dataset.genre).toBe('audiobook');
    expect(bookEl.className).toContain('bg-gradient-to-br');
    expect(bookEl).toHaveTextContent('Audiobook');

    rerender(
      <BookCover coverSource={null} coverMimeType={null} mediaCategory="music" title="Blonde" />,
    );
    const musicEl = screen.getByLabelText('Music default thumbnail');
    expect(musicEl.dataset.genre).toBe('music');
    expect(musicEl.className).toContain('bg-gradient-to-br');
    expect(musicEl).toHaveTextContent('Music');

    rerender(
      <BookCover
        coverSource={null}
        coverMimeType={null}
        mediaCategory="podcast_audio"
        title="Tech Talk"
      />,
    );
    const audioPodEl = screen.getByLabelText('Podcast default thumbnail');
    expect(audioPodEl.dataset.genre).toBe('podcast_audio');
    expect(audioPodEl.className).toContain('bg-gradient-to-br');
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
    expect(videoPodEl.dataset.genre).toBe('podcast_video');
    expect(videoPodEl.className).toContain('bg-gradient-to-br');
    expect(videoPodEl).toHaveTextContent('Video');
  });
});
