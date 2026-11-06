import { useEffect, useRef, useState } from "react";

const defaultTrack = "/audio/yunliu.m4a";

export function BackgroundMusic() {
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (localUrl) return () => URL.revokeObjectURL(localUrl);
  }, [localUrl]);

  function restoreDefault() {
    if (fileInput.current) fileInput.current.value = "";
    setLocalUrl(null);
    setFailed(false);
  }

  return (
    <fieldset className="background-music">
      <legend>背景音乐</legend>
      {!localUrl && <span>《云流》 · みかん箱／Foxtail-Grass Studio</span>}
      <audio
        aria-label="背景音乐"
        src={localUrl ?? defaultTrack}
        controls
        loop
        preload="none"
        onError={() => setFailed(true)}
      />
      {failed && <p role="status">这首音乐未能播放，请选择其他音频或带音轨的 MP4。</p>}
      <label>
        选择音乐文件
        <input
          type="file"
          accept="audio/*,video/mp4,.mp4,.m4a"
          ref={fileInput}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (!file) return;
            setFailed(false);
            setLocalUrl(URL.createObjectURL(file));
          }}
        />
      </label>
      {localUrl && <button type="button" onClick={restoreDefault}>恢复《云流》</button>}
    </fieldset>
  );
}
