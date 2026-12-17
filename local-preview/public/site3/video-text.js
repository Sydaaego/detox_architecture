const media = new URL("./video-text/", import.meta.url);
const poster = new URL("amazon-canopy.webp", media);
const clip = new URL("amazon-canopy.mp4", media);
const mask = new URL("word-mask.svg", media);

class HilingVideoText extends HTMLElement {
  connectedCallback() {
    if (this.cleanup) return;
    if (!this.shadowRoot) this.build();
    const shadow = this.shadowRoot;
    const video = shadow.querySelector("video");
    const control = shadow.querySelector("button");
    const surface = shadow.querySelector(".video-text-fill");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const events = new AbortController();
    const options = {signal: events.signal};
    if (!CSS.supports("mask-image", "url(example.svg)") &&
        !CSS.supports("-webkit-mask-image", "url(example.svg)")) return;

    control.hidden = false;
    let inView = false;
    let userPaused = false;
    const reflectPlayback = () => {
      control.textContent = video.paused ? "Воспроизвести видео" : "Пауза видео";
    };
    const play = async () => {
      if (!video.src) video.src = clip.href;
      try {
        await video.play();
      } catch {
        reflectPlayback();
      }
    };
    const synchronize = () => {
      if (!inView || document.hidden || reduced.matches ||
          userPaused || navigator.connection?.saveData) {
        video.pause();
      } else {
        void play();
      }
    };

    control.addEventListener("click", () => {
      userPaused = !video.paused;
      if (userPaused) video.pause();
      else void play();
    }, options);
    video.addEventListener("playing", () => {
      surface.classList.add("is-playing");
      reflectPlayback();
    }, options);
    video.addEventListener("pause", reflectPlayback, options);
    video.addEventListener("error", () => {
      surface.classList.remove("is-playing");
      control.hidden = true;
    }, options);
    document.addEventListener("visibilitychange", synchronize, options);
    reduced.addEventListener("change", () => {
      if (reduced.matches) surface.classList.remove("is-playing");
      synchronize();
    }, options);

    const visiblePortion = 0.35;
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= visiblePortion;
      synchronize();
    }, {threshold: visiblePortion});
    observer.observe(surface);
    if (location.hash === "#video-text") {
      requestAnimationFrame(() => this.isConnected && this.scrollIntoView({block: "start"}));
    }
    this.cleanup = () => {
      events.abort();
      observer.disconnect();
      video.pause();
      reflectPlayback();
      this.cleanup = null;
    };
  }

  disconnectedCallback() {
    this.cleanup?.();
  }

  build() {
    const shadow = this.attachShadow({mode: "open"});
    shadow.innerHTML = `
      <style>
        :host {display:block; position:relative; z-index:2; scroll-margin-top:12px}
        section {box-sizing:border-box; max-width:1120px; padding:clamp(34px,6.6vw,78px) 20px; margin:auto; text-align:center; color:#0f3023}
        .video-text-frame {position:relative; max-width:920px; aspect-ratio:672/144; margin:auto}
        h2 {display:grid; place-items:center; position:absolute; inset:0; margin:0; font:900 clamp(36px,12vw,135px)/1 Arial,sans-serif; letter-spacing:-.05em}
        .video-text-fill {position:absolute; inset:0; display:none; overflow:hidden;
          background-image:var(--poster); background-size:cover; background-position:center 58%;
          -webkit-mask:var(--mask) center / 100% 100% no-repeat; mask:var(--mask) center / 100% 100% no-repeat}
        @supports ((mask-image:url(example.svg)) or (-webkit-mask-image:url(example.svg))) {
          h2 {opacity:0}
          .video-text-fill {display:block}
        }
        video {display:block; width:100%; height:100%; object-fit:cover; object-position:center 58%; opacity:0}
        .is-playing video {opacity:1}
        button {min-height:44px; margin-top:12px; padding:8px 15px; border:1px solid #90ab99; border-radius:999px;
          color:#16472f; font:700 13px/1.2 system-ui,sans-serif; background:#fffefa; cursor:pointer}
        button:hover {background:#e5f4eb}
        button:focus-visible {outline:2px solid #0f6742; outline-offset:3px}
      </style>
      <section aria-labelledby="video-text-title">
        <div class="video-text-frame">
          <h2 id="video-text-title">Хилинг</h2>
          <div class="video-text-fill" aria-hidden="true">
            <video muted playsinline loop preload="none" tabindex="-1"></video>
          </div>
        </div>
        <button type="button" hidden>Воспроизвести видео</button>
      </section>
    `;
    const surface = shadow.querySelector(".video-text-fill");
    surface.style.setProperty("--mask", 'url("' + mask.href + '")');
    surface.style.setProperty("--poster", 'url("' + poster.href + '")');
    const video = shadow.querySelector("video");
    video.muted = true;
    video.defaultMuted = true;
    video.poster = poster.href;
  }
}

customElements.define("hiling-video-text", HilingVideoText);
