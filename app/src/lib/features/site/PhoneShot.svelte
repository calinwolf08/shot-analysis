<script lang="ts">
  /** An app screenshot in a phone frame, with a caption under it. */
  let {
    src,
    alt,
    caption,
    eager = false,
  }: { src: string; alt: string; caption: string; eager?: boolean } = $props();
</script>

<figure class="phone-shot">
  <div class="frame">
    <img
      {src}
      {alt}
      width="390"
      height="844"
      loading={eager ? "eager" : "lazy"}
      decoding="async"
    />
  </div>
  <figcaption>{caption}</figcaption>
</figure>

<style>
  .phone-shot {
    margin: 0;
    display: grid;
    justify-items: center;
    gap: var(--sc-space-3);
    max-width: 300px;
    width: 100%;
    justify-self: center;
  }
  .frame {
    width: 100%;
    padding: 8px;
    border-radius: 36px;
    background: #000;
    border: 1px solid var(--sc-border);
    box-shadow: 0 24px 60px rgb(0 0 0 / 0.45);
  }
  img {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 28px;
  }
  figcaption {
    font-size: 0.9rem;
    color: var(--sc-text-dim);
    text-align: center;
    max-width: 26em;
  }
</style>
