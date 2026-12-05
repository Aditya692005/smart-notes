import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

// YouTube's player script, loaded once, the first time a video is shown
let apiPromise;
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error("The YouTube player couldn't be loaded"));
    };
    document.head.append(script);
  });
  return apiPromise;
}

const PLAYING = 1;

// An embedded YouTube video the page can control: ref.current.seekTo(seconds) jumps
// there and plays. onTime(seconds) is called twice a second while it plays (to
// highlight the line being spoken). startAt: where to start (e.g. from a ?t= link).
const YouTubePlayer = forwardRef(function YouTubePlayer({ videoId, startAt, onTime }, ref) {
  const wrapperRef = useRef(null);
  const playerRef = useRef(null); // set once the player is ready
  const pendingSeek = useRef(null); // a jump asked for before it was ready
  const onTimeRef = useRef(onTime);
  const startRef = useRef(startAt);
  const [error, setError] = useState("");

  useEffect(() => {
    onTimeRef.current = onTime;
  }, [onTime]);

  useImperativeHandle(ref, () => ({
    seekTo(seconds) {
      const player = playerRef.current;
      if (!player) {
        pendingSeek.current = seconds;
        return;
      }
      player.seekTo(seconds, true);
      player.playVideo();
    },
  }));

  useEffect(() => {
    let cancelled = false;
    let timer;
    let player;
    // The player replaces the element it's given; give it one React doesn't manage
    const host = document.createElement("div");
    const wrapper = wrapperRef.current;
    wrapper.append(host);

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        player = new YT.Player(host, {
          videoId,
          width: "100%",
          height: "100%",
          host: "https://www.youtube-nocookie.com", // no tracking cookies until played
          playerVars: { rel: 0, start: Math.floor(startRef.current ?? 0) },
          events: {
            onReady: () => {
              playerRef.current = player;
              if (pendingSeek.current != null) {
                player.seekTo(pendingSeek.current, true);
                player.playVideo();
                pendingSeek.current = null;
              }
            },
          },
        });
        timer = setInterval(() => {
          const ready = playerRef.current;
          if (ready?.getPlayerState?.() === PLAYING) onTimeRef.current?.(ready.getCurrentTime());
        }, 500);
      })
      .catch((err) => !cancelled && setError(err.message));

    return () => {
      cancelled = true;
      clearInterval(timer);
      playerRef.current = null;
      player?.destroy?.();
      wrapper.replaceChildren();
    };
  }, [videoId]);

  if (error) return <div className="alert alert-warning small">{error}</div>;
  return <div ref={wrapperRef} className="ratio ratio-16x9 rounded overflow-hidden bg-dark" />;
});

export default YouTubePlayer;
