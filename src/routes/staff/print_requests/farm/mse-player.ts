import type { Attachment } from 'svelte/attachments';

const CODECS = ['avc1.640029', 'avc1.64002A', 'avc1.640033', 'hvc1.1.6.L153.B0', 'mp4a.40.2'];
const KEPT_SECONDS = 15;
const MAX_DELAY_SECONDS = 3;
const TARGET_DELAY_SECONDS = 0.5;

declare global {
  interface Window {
    ManagedMediaSource?: typeof MediaSource;
  }
}

/** Plays the MSE stream of go2rtc: the page sends its codecs, then gets the type and MP4 parts. */
export function mseStream(url: string, onClose: () => void): Attachment<HTMLVideoElement> {
  return (video) => {
    const Source = window.ManagedMediaSource ?? MediaSource;
    const source = new Source();
    const socket = new WebSocket(url);
    const parts: ArrayBuffer[] = [];
    let buffer: SourceBuffer | undefined;
    let detached = false;

    function trimAndFollow() {
      if (!buffer || buffer.updating || buffer.buffered.length === 0) return;
      const end = buffer.buffered.end(buffer.buffered.length - 1);
      if (end - video.currentTime > MAX_DELAY_SECONDS) {
        video.currentTime = end - TARGET_DELAY_SECONDS;
      }
      const start = buffer.buffered.start(0);
      if (end - start > KEPT_SECONDS * 2) buffer.remove(start, end - KEPT_SECONDS);
    }

    function appendNext() {
      if (!buffer || buffer.updating || source.readyState !== 'open') return;
      const part = parts.shift();
      if (part) buffer.appendBuffer(part);
      else trimAndFollow();
    }

    socket.binaryType = 'arraybuffer';
    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
      if (typeof data !== 'string') {
        parts.push(data);
        return appendNext();
      }
      const message: { type: string; value: string } = JSON.parse(data);
      if (message.type === 'error') return socket.close();
      if (message.type !== 'mse') return;
      buffer = source.addSourceBuffer(message.value);
      buffer.mode = 'segments';
      buffer.addEventListener('updateend', appendNext);
    };
    socket.onclose = () => {
      if (!detached) onClose();
    };

    const opened = Promise.withResolvers<void>();
    source.addEventListener('sourceopen', () => opened.resolve(), { once: true });
    socket.onopen = async () => {
      await opened.promise;
      const supported = CODECS.filter((codec) =>
        Source.isTypeSupported(`video/mp4; codecs="${codec}"`),
      );
      socket.send(JSON.stringify({ type: 'mse', value: supported.join() }));
    };

    const objectUrl = URL.createObjectURL(source);
    video.disableRemotePlayback = true;
    video.src = objectUrl;

    return () => {
      detached = true;
      socket.close();
      video.removeAttribute('src');
      URL.revokeObjectURL(objectUrl);
    };
  };
}
